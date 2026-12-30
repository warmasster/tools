package main

// Receptor de vídeo por WebRTC: de paquetes RTP sueltos a imágenes que salen a su hora.
//
// Tres piezas:
//
//   - rtpReceiver ordena los paquetes, pide los que faltan y suelta cada fotograma en
//     cuanto está entero (sin esperar a que empiece el siguiente).
//   - playout dice a qué hora hay que enseñar cada fotograma: con las marcas de tiempo
//     del móvil y el menor retraso que tape el baile de la red (casi nada si va limpia).
//   - frameHolder guarda las imágenes ya decodificadas hasta su hora.
//
// Las dos primeras no miran el reloj ni la red: la hora entra como parámetro y lo que
// hay que pedir al móvil sale como resultado. Así se pueden probar con cualquier red.

import (
	"errors"
	"fmt"
	"image"
	"math"
	"net"
	"slices"
	"sync"
	"sync/atomic"
	"time"

	"github.com/pion/interceptor"
	"github.com/pion/interceptor/pkg/report"
	"github.com/pion/interceptor/pkg/twcc"
	"github.com/pion/rtcp"
	"github.com/pion/rtp"
	"github.com/pion/webrtc/v4"
)

const (
	rtpRing    = 2048 // paquetes que se recuerdan (a 8 Mb/s, unos 2,5 s de vídeo)
	rtpMaxJump = 1500 // un salto de numeración mayor es que el flujo ha empezado de nuevo
	// Si se pierde de golpe más que esto (un corte de la red), reenviarlo todo tarda más
	// que un fotograma clave: ni se pide.
	rtpMaxHoles = 150

	cvoURI = "urn:3gpp:video-orientation"
)

// ---------- paquetes a fotogramas ----------

// rtpPacket es lo que hace falta saber de un paquete.
type rtpPacket struct {
	ssrc    uint32
	seq     uint16
	ts      uint32
	marker  bool // el último de su fotograma
	vp8     bool // si no, H.264
	rtx     bool // es un reenvío (lo que se pidió por NACK)
	cvo     int  // orientación que trae (-1: ninguna)
	payload []byte
}

// rtpFrame es un fotograma entero, listo para decodificar.
type rtpFrame struct {
	data []byte // H.264 en Annex B, o un fotograma VP8
	vp8  bool
	key  bool
	gap  bool // se ha perdido algo justo antes (siempre con key: se retoma en un clave)
	ts   uint32
	// Lo que hay que hacerle a la imagen para verla derecha: girarla rot grados en el
	// sentido de las agujas del reloj (0, 90, 180 o 270) y, después, espejarla.
	rot    int
	mirror bool
}

type rtpSlot struct {
	seq    int64 // 0: vacío
	ts     uint32
	marker bool
	vp8    bool
	key    bool // aquí empieza un fotograma clave
	sps    bool // y trae su SPS
	cvo    int
	buf    []byte // vacío: paquete de relleno (sonda del ancho de banda)
}

// rtpHole es un paquete que falta.
type rtpHole struct {
	seq     int64
	seen    time.Time // cuándo se vio que faltaba
	askedAt time.Time // la primera vez que se pidió
	lastAsk time.Time
	asks    int
	guess   bool // no se sabe si falta: puede que aún no lo haya mandado
}

// rtpRecovery: lo que tardó en llegar uno que se pidió, y cuándo fue.
type rtpRecovery struct {
	took time.Duration
	at   time.Time
}

// rtpStats son las cuentas del flujo, para enseñarlas y para el registro.
type rtpStats struct {
	Packets   uint64  `json:"packets"`
	Lost      uint64  `json:"lost"`      // paquetes que se han perdido por el camino…
	Recovered uint64  `json:"recovered"` // …y los que han llegado al volver a pedirlos
	Nacks     uint64  `json:"nacks"`     // veces que se ha pedido un paquete
	Frames    uint64  `json:"frames"`
	Skips     uint64  `json:"skips"`   // veces que se ha dado algo por perdido y se ha esperado a un clave
	Plis      uint64  `json:"plis"`    // claves pedidos
	Freezes   uint64  `json:"freezes"` // congelaciones que se han visto
	FreezeMs  uint64  `json:"freezeMs"`
	RTT       float64 `json:"rtt"`    // ms: ida y vuelta (lo que tarda en llegar un reenvío)
	Jitter    float64 `json:"jitter"` // ms: baile de la red (lo que se retrasa el 95 % peor)
	Delay     float64 `json:"delay"`  // ms que se añaden para que el movimiento salga parejo
	Rot       int     `json:"rot"`    // grados que hay que girar la imagen
	Mirror    bool    `json:"mirror"`
}

func (s rtpStats) String() string {
	return fmt.Sprintf("paquetes %d perdidos %d recuperados %d pedidos %d fotogramas %d saltos %d claves pedidos %d congelaciones %d (%d ms) rtt %.0f baile %.0f retraso añadido %.0f giro %d espejo %v",
		s.Packets, s.Lost, s.Recovered, s.Nacks, s.Frames, s.Skips, s.Plis, s.Freezes, s.FreezeMs, s.RTT, s.Jitter, s.Delay, s.Rot, s.Mirror)
}

// rtpReceiver junta los paquetes de una pista en fotogramas. No es seguro entre hilos.
type rtpReceiver struct {
	ring  []rtpSlot
	any   bool
	ssrc  uint32
	next  int64 // primer paquete del fotograma que toca
	top   int64 // el número más alto que ha llegado
	fresh bool  // aún no ha salido nada: puede llegar uno anterior al primero
	holes []rtpHole

	jump    bool // el anterior venía de un salto enorme…
	jumpSeq uint16

	born    time.Time // cuándo llegó el primero
	needKey bool
	gap     bool
	pliAt   time.Time
	pliN    int    // claves pedidos seguidos sin que llegue ninguno
	params  []byte // los últimos SPS y PPS (Annex B)
	cvo     int    // la última orientación: vale hasta que llegue otra

	netRTT  time.Duration // lo que dice ICE
	rec     [15]rtpRecovery
	recN    int
	reorder time.Duration // lo que se adelantan unos paquetes a otros
	lastAt  time.Time
	pktGap  float64 // ms entre paquetes de un mismo fotograma (media)

	stats rtpStats
}

func newRTPReceiver() *rtpReceiver {
	return &rtpReceiver{ring: make([]rtpSlot, rtpRing), needKey: true, reorder: minReorder}
}

const minReorder = 2 * time.Millisecond

func (r *rtpReceiver) at(seq int64) *rtpSlot {
	if s := &r.ring[seq&(rtpRing-1)]; s.seq == seq {
		return s
	}
	return nil
}

// restart empieza de cero en este paquete.
func (r *rtpReceiver) restart(now time.Time, p rtpPacket) {
	for i := range r.ring {
		r.ring[i].seq = 0
	}
	if p.ssrc != r.ssrc {
		r.params = nil
		r.cvo = 0
	}
	r.gap = r.any
	r.any, r.fresh, r.needKey = true, true, true
	r.ssrc, r.born = p.ssrc, now
	r.next = 1<<32 | int64(p.seq)
	r.top = r.next
	r.holes = r.holes[:0]
	r.jump = false
}

// push mete un paquete. payload se copia: se puede reutilizar.
func (r *rtpReceiver) push(now time.Time, p rtpPacket) {
	r.stats.Packets++
	if !r.any || p.ssrc != r.ssrc {
		r.restart(now, p)
	}
	d := int64(int16(p.seq - uint16(r.top)))
	if d > rtpMaxJump || d < -rtpMaxJump {
		// Uno solo puede ser un paquete perdido por ahí; dos seguidos, que ha empezado
		// otro flujo con el mismo número (o que ha estado mucho rato sin red).
		if !r.jump || p.seq != r.jumpSeq {
			r.jump, r.jumpSeq = true, p.seq+1
			return
		}
		r.restart(now, p)
		d = 0
	}
	r.jump = false
	seq := r.top + d
	if seq < r.next {
		if !r.fresh || p.rtx || r.next-seq > 64 {
			return // llega tarde: ya se ha seguido sin él
		}
		// El primero no era el primero.
		for s := seq + 1; s < r.next; s++ {
			r.holes = append(r.holes, rtpHole{seq: s, seen: now})
		}
		slices.SortFunc(r.holes, func(a, b rtpHole) int { return int(a.seq - b.seq) })
		r.next = seq
	}
	if r.at(seq) != nil {
		return // repetido
	}
	if seq > r.top {
		for s := r.top + 1; s < seq; s++ {
			if n := len(r.holes); n > 0 && r.holes[n-1].seq == s {
				// Se sospechaba de él y era verdad.
				h := &r.holes[n-1]
				if h.guess && h.asks > 0 {
					r.stats.Lost++
				}
				h.guess, h.seen = false, now
				continue
			}
			r.holes = append(r.holes, rtpHole{seq: s, seen: now})
		}
	}
	r.arrived(now, seq, p.rtx)
	if last := r.at(r.top); last != nil && seq == r.top+1 && last.ts == p.ts && !r.lastAt.IsZero() {
		r.pktGap += (float64(now.Sub(r.lastAt).Microseconds())/1000 - r.pktGap) / 32
	}
	if seq >= r.top {
		r.top, r.lastAt = seq, now
	}
	s := &r.ring[seq&(rtpRing-1)]
	s.seq, s.ts, s.marker, s.vp8, s.cvo = seq, p.ts, p.marker, p.vp8, p.cvo
	s.buf = append(s.buf[:0], p.payload...)
	if p.vp8 {
		s.key, s.sps = vp8KeyStart(p.payload), false
	} else {
		s.key, s.sps = h264KeyStart(p.payload)
	}
	// Se ha perdido un trozo grande, o lo de dentro ya no cabe.
	if len(r.holes) > rtpMaxHoles || r.top-r.next >= rtpRing-64 {
		for _, h := range r.holes {
			if h.asks == 0 {
				r.stats.Lost++
			}
		}
		r.holes = r.holes[:0]
		r.next = r.top
		r.giveUp()
	}
}

func (r *rtpReceiver) isHole(seq int64) bool {
	return slices.ContainsFunc(r.holes, func(h rtpHole) bool { return h.seq == seq })
}

// arrived: ha llegado uno que quizá se echaba en falta. De paso se aprende cuánto tarda
// un reenvío y cuánto se desordenan los paquetes en esta red.
func (r *rtpReceiver) arrived(now time.Time, seq int64, rtx bool) {
	i := slices.IndexFunc(r.holes, func(h rtpHole) bool { return h.seq == seq })
	if i < 0 {
		return
	}
	h := r.holes[i]
	r.holes = slices.Delete(r.holes, i, i+1)
	if h.guess && !rtx {
		return // no se había perdido: venía de camino
	}
	if !rtx {
		if late := now.Sub(h.seen) + time.Millisecond; late > r.reorder {
			r.reorder = min(late, 20*time.Millisecond)
		}
		if h.asks > 0 && r.stats.Lost > 0 {
			r.stats.Lost--
		}
		return
	}
	if h.guess || h.asks == 0 {
		r.stats.Lost++
	}
	r.stats.Recovered++
	if h.asks == 0 {
		return // el móvil lo ha repetido por su cuenta
	}
	// Desde la primera vez que se pidió: alguno habrá necesitado dos intentos, pero con
	// la mediana de los últimos da igual.
	r.rec[r.recN%len(r.rec)] = rtpRecovery{took: now.Sub(h.askedAt), at: now}
	r.recN++
}

// rtt es lo que tarda en llegar un paquete que se pide: lo que han tardado los de los
// últimos segundos (con un atasco sube, pero luego hay que olvidarlo) o lo que diga ICE.
func (r *rtpReceiver) rtt() time.Duration {
	var v []time.Duration
	for _, x := range r.rec[:min(r.recN, len(r.rec))] {
		if r.lastAt.Sub(x.at) < 4*time.Second {
			v = append(v, x.took)
		}
	}
	if len(v) >= 3 {
		slices.Sort(v)
		return max(v[len(v)/2], time.Millisecond)
	}
	if r.netRTT > 0 {
		return r.netRTT
	}
	return 60 * time.Millisecond
}

// patience es lo que se espera a un paquete antes de seguir sin él. Seguir sin él cuesta
// un fotograma clave entero (pedirlo, comprimirlo y que llegue: varias idas y vueltas),
// así que merece la pena darle tiempo a tres o cuatro reenvíos.
func (r *rtpReceiver) patience() time.Duration {
	return min(max(r.rtt()*4+80*time.Millisecond, 160*time.Millisecond), 800*time.Millisecond)
}

// giveUp: algo se ha perdido del todo y lo que viene detrás depende de ello.
func (r *rtpReceiver) giveUp() {
	if !r.needKey {
		r.stats.Skips++
	}
	r.needKey, r.gap = true, true
}

// frames saca los fotogramas que ya están enteros, en orden. Hay que llamarla después de
// cada paquete y también si pasa el tiempo sin que llegue ninguno (ver wait).
func (r *rtpReceiver) frames(now time.Time) []rtpFrame {
	var out []rtpFrame
	for r.any {
		r.holes = slices.DeleteFunc(r.holes, func(h rtpHole) bool { return h.seq < r.next })
		for r.next <= r.top { // el relleno no es de ningún fotograma
			if s := r.at(r.next); s == nil || len(s.buf) > 0 {
				break
			}
			r.next++
		}
		if r.next > r.top {
			break
		}
		if r.needKey {
			k := r.keyStart(r.next)
			if k < 0 {
				// Nada de esto sirve. Se sigue desde lo primero que falte (y aún se espere):
				// puede ser el principio de un clave.
				wait := r.patience()
				r.holes = slices.DeleteFunc(r.holes, func(h rtpHole) bool { return now.Sub(h.seen) >= wait })
				r.next = r.top + 1
				if len(r.holes) > 0 {
					r.next = min(r.next, r.holes[0].seq)
				}
				break
			}
			r.next = k
		}
		if end := r.frameEnd(r.next); end > 0 {
			f, ok := r.build(r.next, end)
			r.next = end
			if !ok {
				r.giveUp()
				continue
			}
			if len(f.data) > 0 {
				r.needKey, r.gap, r.fresh, r.pliN = false, false, false, 0
				r.reorder -= (r.reorder - minReorder) / 512 // se olvida poco a poco
				r.stats.Frames++
				out = append(out, f)
			}
			continue
		}
		h := slices.IndexFunc(r.holes, func(h rtpHole) bool { return h.seq >= r.next && !h.guess })
		if h < 0 {
			break // no falta nada: es que no ha llegado aún
		}
		// Si detrás ya hay un clave entero, no hay nada que esperar.
		if k := r.keyStart(r.holes[h].seq + 1); k > 0 && r.frameEnd(k) > 0 {
			r.giveUp()
			r.next = k
			continue
		}
		if now.Sub(r.holes[h].seen) < r.patience() {
			break
		}
		r.next = r.holes[h].seq + 1
		r.giveUp()
	}
	r.holes = slices.DeleteFunc(r.holes, func(h rtpHole) bool { return h.seq < r.next })
	return out
}

// frameEnd dice dónde acaba (el primer número de después) el fotograma que empieza en
// seq, o 0 si no está entero.
func (r *rtpReceiver) frameEnd(seq int64) int64 {
	first := r.at(seq)
	if first == nil {
		return 0
	}
	for i := seq; i <= r.top; i++ {
		s := r.at(i)
		if s == nil {
			return 0
		}
		if s.ts != first.ts {
			return i // no han marcado el último, pero ya ha empezado otro
		}
		if s.marker {
			return i + 1
		}
	}
	return 0
}

// keyStart busca, de from en adelante, el principio de un fotograma clave (-1: no hay).
func (r *rtpReceiver) keyStart(from int64) int64 {
	for i := from; i <= r.top; i++ {
		s := r.at(i)
		if s == nil || !s.key {
			continue
		}
		b := i
		for b > from { // delante del SPS puede ir algo más (AUD, SEI)
			q := r.at(b - 1)
			if q == nil || q.ts != s.ts || len(q.buf) == 0 {
				break
			}
			if q.sps {
				s = q
			}
			b--
		}
		// Un IDR sin su SPS solo vale con el de antes si consta que no lo traía: si falta el
		// paquete de delante, iría ahí, y puede ser otro (otro tamaño de imagen).
		if !s.vp8 && !s.sps && (r.at(b-1) == nil || len(r.params) == 0) {
			continue
		}
		return b
	}
	return -1
}

// build junta los paquetes [from, end) de un fotograma. ok: se puede decodificar.
func (r *rtpReceiver) build(from, end int64) (f rtpFrame, ok bool) {
	size := 0
	for i := from; i < end; i++ {
		s := r.at(i)
		size += len(s.buf) + 8
		if s.cvo >= 0 {
			// Solo la trae el último paquete, y solo en los claves o cuando cambia.
			r.cvo = s.cvo
		}
	}
	first := r.at(from)
	f.ts, f.vp8, f.gap = first.ts, first.vp8, r.gap
	f.rot, f.mirror = cvoRotation(r.cvo)
	r.stats.Rot, r.stats.Mirror = f.rot, f.mirror
	if f.vp8 {
		f.data = make([]byte, 0, size)
		for i := from; i < end; i++ {
			s := r.at(i)
			b, start := vp8Payload(s.buf)
			if b == nil || i == from && !start {
				return f, false
			}
			f.data = append(f.data, b...)
		}
		f.key = len(f.data) > 0 && f.data[0]&1 == 0
		return f, f.key || !r.needKey
	}
	a := h264Joiner{out: make([]byte, 0, size+len(r.params))}
	for i := from; i < end; i++ {
		if !a.add(r.at(i).buf) {
			return f, false
		}
	}
	if len(a.params) > 0 && a.sps {
		r.params = append(r.params[:0], a.params...)
	}
	if !a.pic {
		return f, true // solo parámetros: ya están guardados, no hay imagen
	}
	f.key = a.idr
	if f.key && !a.sps {
		// Hay codificadores que solo mandan el SPS y el PPS al empezar: se ponen delante
		// los últimos, que el decodificador puede venir de otro sitio.
		if len(r.params) == 0 {
			return f, false
		}
		a.out = append(slices.Clone(r.params), a.out...)
	}
	f.data = a.out
	return f, f.key || !r.needKey
}

// cvoRotation lee la orientación (3GPP TS 26.114, 7.4.5): los dos bits de abajo dicen
// cuántos cuartos de vuelta hacia la izquierda tiene la imagen, que son los que hay que
// darle hacia la derecha para verla derecha. El siguiente, que hay que espejarla.
func cvoRotation(b int) (deg int, mirror bool) {
	return (b & 3) * 90, b&4 != 0
}

// asks devuelve los paquetes que hay que pedir ahora (NACK).
//
// Cada uno se pide casi al momento y se repite cada media ida y vuelta. El móvil no hace
// caso de una petición si acaba de reenviar ese paquete, así que repetir no manda nada de
// más; y si lo que se perdió fue la petición, se gana media vuelta.
func (r *rtpReceiver) asks(now time.Time) []uint16 {
	if !r.any {
		return nil
	}
	r.guessTail(now)
	every := min(max(r.rtt()*11/20, 8*time.Millisecond), 250*time.Millisecond)
	var out []uint16
	for i := range r.holes {
		h := &r.holes[i]
		if h.asks == 0 && !h.guess && now.Sub(h.seen) < r.reorder || h.asks > 0 && now.Sub(h.lastAsk) < every {
			continue
		}
		if h.guess && h.asks >= 2 {
			continue
		}
		if h.asks == 0 {
			h.askedAt = now
			if !h.guess {
				r.stats.Lost++
			}
		}
		h.lastAsk = now
		h.asks++
		r.stats.Nacks++
		out = append(out, uint16(h.seq))
	}
	return out
}

// guessTail: si se pierde el último paquete de un fotograma no se nota hasta que empieza
// el siguiente, 33 ms después. Cuando un fotograma se queda a medias más de lo normal se
// pide el que tocaría: si aún no lo ha mandado, el móvil no hace caso.
func (r *rtpReceiver) guessTail(now time.Time) {
	last := r.at(r.top)
	if last == nil || last.marker || len(last.buf) == 0 || r.isHole(r.top+1) {
		return
	}
	wait := time.Duration((r.pktGap*4 + 6) * float64(time.Millisecond))
	if now.Sub(r.lastAt) >= min(wait, 40*time.Millisecond) {
		r.holes = append(r.holes, rtpHole{seq: r.top + 1, seen: now, guess: true})
	}
}

// wantKey dice si hay que pedir un fotograma clave ahora (PLI).
func (r *rtpReceiver) wantKey(now time.Time) bool {
	if !r.any || !r.needKey || r.next <= r.top && r.keyStart(r.next) >= 0 {
		return false // no hace falta, o ya está llegando
	}
	if r.fresh && now.Sub(r.born) < 40*time.Millisecond {
		return false // el flujo empieza por un clave: a lo mejor solo viene desordenado
	}
	// Cada clave pesa mucho: si no llega, se insiste, pero cada vez menos.
	wait := min((r.rtt()*2+150*time.Millisecond)<<min(r.pliN, 3), 2*time.Second)
	if !r.pliAt.IsZero() && now.Sub(r.pliAt) < wait {
		return false
	}
	r.pliAt = now
	r.pliN++
	r.stats.Plis++
	return true
}

// wait es cuánto se puede esperar al siguiente paquete sin volver a mirar.
func (r *rtpReceiver) wait(now time.Time) time.Duration {
	if !r.any {
		return time.Second
	}
	if now.Sub(r.lastAt) > time.Second {
		return 50 * time.Millisecond // no llega nada: no hay prisa
	}
	if len(r.holes) > 0 {
		// Los reenvíos van aparte y pion solo los da al pedirle el siguiente paquete.
		return 3 * time.Millisecond
	}
	if last := r.at(r.top); last != nil && !last.marker && len(last.buf) > 0 {
		return 5 * time.Millisecond // fotograma a medias
	}
	if r.needKey {
		return 40 * time.Millisecond
	}
	return time.Second
}

// ---------- H.264 (RFC 6184) y VP8 (RFC 7741) ----------

const (
	nalIDR    = 5
	nalSPS    = 7
	nalPPS    = 8
	nalAUD    = 9
	nalFiller = 12
	nalSTAPA  = 24
	nalFUA    = 28
)

// h264KeyStart: si en este paquete empieza un fotograma clave, y si trae el SPS.
func h264KeyStart(b []byte) (key, sps bool) {
	if len(b) < 2 {
		return false, false
	}
	one := func(t byte, rest []byte) {
		switch t {
		case nalSPS:
			key, sps = true, true
		case nalIDR:
			// Solo el primer trozo (empieza en la macrobloque 0): el primer bit a 1.
			if len(rest) > 0 && rest[0]&0x80 != 0 {
				key = true
			}
		}
	}
	switch t := b[0] & 0x1f; t {
	case nalSTAPA:
		for b = b[1:]; len(b) > 2; {
			n := int(b[0])<<8 | int(b[1])
			if n == 0 || n > len(b)-2 {
				break
			}
			one(b[2]&0x1f, b[3:2+n])
			b = b[2+n:]
		}
	case nalFUA:
		if b[1]&0x80 != 0 {
			one(b[1]&0x1f, b[2:])
		}
	default:
		one(t, b[1:])
	}
	return key, sps
}

// h264Joiner pasa las cargas de los paquetes de un fotograma a Annex B.
type h264Joiner struct {
	out    []byte
	params []byte // los SPS y PPS que trae
	sps    bool
	idr    bool
	pic    bool // lleva imagen, no solo parámetros
	inFU   bool // a mitad de un NAL partido
	skipFU bool // que además no interesa
}

func (a *h264Joiner) nal(b []byte) {
	if len(b) == 0 {
		return
	}
	switch t := b[0] & 0x1f; t {
	case nalAUD, nalFiller:
		return
	case nalSPS, nalPPS:
		a.sps = a.sps || t == nalSPS
		a.params = append(append(a.params, 0, 0, 0, 1), b...)
	default:
		a.kind(t)
	}
	a.out = append(append(a.out, 0, 0, 0, 1), b...)
}

func (a *h264Joiner) kind(t byte) {
	a.idr = a.idr || t == nalIDR
	a.pic = a.pic || t >= 1 && t <= nalIDR
}

// add mete la carga de un paquete. false: no cuadra con lo anterior.
func (a *h264Joiner) add(b []byte) bool {
	if len(b) == 0 {
		return true // relleno
	}
	t := b[0] & 0x1f
	if a.inFU && t != nalFUA {
		return false
	}
	switch {
	case t == nalSTAPA:
		for b = b[1:]; len(b) > 2; {
			n := int(b[0])<<8 | int(b[1])
			if n > len(b)-2 {
				return false
			}
			a.nal(b[2 : 2+n])
			b = b[2+n:]
		}
	case t == nalFUA:
		if len(b) < 3 {
			return false
		}
		start, end := b[1]&0x80 != 0, b[1]&0x40 != 0
		if start == a.inFU {
			return false // falta el principio (o el final del anterior)
		}
		if start {
			nt := b[1] & 0x1f
			a.skipFU = nt == nalFiller
			if nt == nalSPS || nt == nalPPS {
				return false // nadie parte un SPS; si pasa, no se sabría guardar
			}
			if !a.skipFU {
				a.kind(nt)
				a.out = append(a.out, 0, 0, 0, 1, b[0]&0xe0|nt)
			}
		}
		if !a.skipFU {
			a.out = append(a.out, b[2:]...)
		}
		a.inFU = !end
	case t >= 1 && t < nalSTAPA:
		a.nal(b)
	}
	return true
}

// vp8Payload quita el descriptor RTP de delante. start: aquí empieza el fotograma.
func vp8Payload(b []byte) (data []byte, start bool) {
	if len(b) < 2 {
		return nil, false
	}
	start = b[0]&0x17 == 0x10 // S a 1 y partición 0
	n := 1
	if b[0]&0x80 != 0 { // lleva extensiones
		x := b[1]
		n = 2
		if x&0x80 != 0 { // número de imagen, de uno o dos bytes
			if len(b) <= n {
				return nil, false
			}
			if b[n]&0x80 != 0 {
				n++
			}
			n++
		}
		if x&0x40 != 0 {
			n++
		}
		if x&0x30 != 0 {
			n++
		}
	}
	if len(b) <= n {
		return nil, false
	}
	return b[n:], start
}

func vp8KeyStart(b []byte) bool {
	d, start := vp8Payload(b)
	return start && d[0]&1 == 0
}

// ---------- a qué hora se enseña cada fotograma ----------

const (
	playWindow = 360 // fotogramas que se miran (y como mucho, los últimos 6 s)
	playSpan   = 6 * time.Second
	playMax    = 200.0 // ms: el mayor retraso que se añade
	// Llegar unos milisegundos tarde no se nota (un fotograma dura 33): por eso con la red
	// limpia no se añade nada.
	playSlack = 6.0
)

// playout calcula la hora de cada fotograma.
//
// Para cada uno se mira cuánto ha tardado respecto a su marca de tiempo. El que menos ha
// tardado marca el suelo; el retraso que se añade es el que hace falta para que el 95 %
// llegue a tiempo. Sube en cuanto hace falta y baja poco a poco (se vería acelerado).
type playout struct {
	any   bool
	t0    time.Time
	last  uint32
	rtp   int64 // marcas acumuladas desde t0 (90 kHz)
	lag   [playWindow]float64
	when  [playWindow]time.Time
	n     int
	off   float64 // ms que se suman a la marca de tiempo para dar la hora
	floor float64
	p95   float64
	late  int
	tmp   []float64
}

func (p *playout) reset(now time.Time, ts uint32) {
	p.any, p.t0, p.last, p.rtp, p.n, p.late = true, now, ts, 0, 0, 0
	p.off, p.floor, p.p95 = 0, 0, 0
}

func (p *playout) put(now time.Time, lag float64) {
	p.lag[p.n%playWindow], p.when[p.n%playWindow] = lag, now
	p.n++
}

// show dice a qué hora hay que enseñar el fotograma ts, que acaba de llegar entero.
func (p *playout) show(now time.Time, ts uint32) time.Time {
	d := int64(int32(ts - p.last))
	if !p.any || d < 0 || d > 90000*10 {
		p.reset(now, ts)
		p.put(now, 0)
		return now
	}
	p.rtp += d
	p.last = ts
	media := float64(p.rtp) / 90
	lag := float64(now.Sub(p.t0).Microseconds())/1000 - media
	// Si de pronto todos llegan mucho más tarde (otro camino, otra red), el suelo de antes
	// ya no vale; y si llegan mucho antes, menos.
	if lag > p.floor+playMax {
		p.late++
	} else {
		p.late = 0
	}
	if p.late >= 15 || lag < p.off-playMax-50 {
		p.n, p.late = 0, 0
		p.off = lag
	}
	p.put(now, lag)

	v := p.tmp[:0]
	for i := 0; i < min(p.n, playWindow); i++ {
		if now.Sub(p.when[i]) <= playSpan {
			v = append(v, p.lag[i])
		}
	}
	p.tmp = v
	slices.Sort(v)
	p.floor = v[0]
	// Redondeado hacia abajo: uno suelto (el primer clave, que pesa mucho) no cuenta.
	p.p95 = v[int(0.95*float64(len(v)-1))]
	want := min(max(p.p95-playSlack, p.floor), p.floor+playMax)
	if want >= p.off {
		p.off = want
	} else {
		p.off -= min(p.off-want, max(0.3, min(2, (p.off-want)*0.03)))
	}
	at := p.t0.Add(time.Duration((media + p.off) * float64(time.Millisecond)))
	if at.Before(now) {
		return now
	}
	return at
}

// delay: ms que se están añadiendo; jitter: lo que baila la red.
func (p *playout) delay() float64  { return max(0, p.off-p.floor) }
func (p *playout) jitter() float64 { return max(0, p.p95-p.floor) }

// ---------- las imágenes, hasta su hora ----------

type heldFrame struct {
	img   *image.YCbCr
	at    time.Time
	dec   float64 // ms que ha tardado en decodificarse
	codec string
}

// frameQueue son las imágenes que esperan su hora.
type frameQueue struct{ q []heldFrame }

// due saca la que toca enseñar ahora. Si se han juntado varias (tras un corte), solo la
// más nueva: así no se arrastra retraso. next: lo que falta para la siguiente (-1: nada).
func (f *frameQueue) due(now time.Time) (h heldFrame, ok bool, next time.Duration) {
	for i := len(f.q) - 1; i >= 0; i-- {
		if !f.q[i].at.After(now) {
			h, ok = f.q[i], true
			f.q = slices.Delete(f.q, 0, i+1)
			break
		}
	}
	next = -1
	for _, x := range f.q {
		if d := x.at.Sub(now); next < 0 || d < next {
			next = max(d, 0)
		}
	}
	return h, ok, next
}

// frameHolder enseña cada imagen a su hora, en su propio hilo (decodificar la siguiente
// no la retrasa).
type frameHolder struct {
	mu   sync.Mutex
	q    frameQueue
	wake chan struct{}
	quit chan struct{}
}

func newFrameHolder(show func(heldFrame)) *frameHolder {
	h := &frameHolder{wake: make(chan struct{}, 1), quit: make(chan struct{})}
	go func() {
		t := time.NewTimer(time.Hour)
		defer t.Stop()
		for {
			h.mu.Lock()
			f, ok, next := h.q.due(time.Now())
			h.mu.Unlock()
			if ok {
				show(f)
				continue
			}
			if next < 0 {
				next = time.Hour
			}
			t.Reset(next)
			select {
			case <-h.quit:
				return
			case <-h.wake:
			case <-t.C:
			}
		}
	}()
	return h
}

func (h *frameHolder) put(f heldFrame) {
	h.mu.Lock()
	h.q.q = append(h.q.q, f)
	h.mu.Unlock()
	select {
	case h.wake <- struct{}{}:
	default:
	}
}

// clear olvida las que esperaban (el vídeo ha pasado a la conexión de siempre).
func (h *frameHolder) clear() {
	h.mu.Lock()
	h.q.q = nil
	h.mu.Unlock()
}

func (h *frameHolder) close() { close(h.quit) }

// freezeMeter cuenta congelaciones, como las cuentan los navegadores: un hueco de más del
// triple de lo normal o de 150 ms más de lo normal.
type freezeMeter struct {
	last time.Time
	avg  float64
}

func (m *freezeMeter) frame(at time.Time) (frozen float64) {
	if !m.last.IsZero() {
		gap := float64(at.Sub(m.last).Microseconds()) / 1000
		if m.avg > 0 && gap > max(3*m.avg, m.avg+150) {
			frozen = gap
		}
		if m.avg == 0 {
			m.avg = gap
		}
		m.avg += (math.Min(gap, 1000) - m.avg) / 30
	}
	m.last = at
	return frozen
}

// ---------- lo que lo une a la conexión ----------

// rtpInterceptors: lo que pion hace por su cuenta con cada conexión. Los que faltan
// (NACK) los pide rtpReceiver; aquí quedan los informes para el móvil:
//
//   - transport-cc: cuándo ha llegado cada paquete. Con eso el móvil calcula cuánto cabe
//     por la red; cada 50 ms, para que frene antes de llenar la cola del router.
//   - los RTCP de siempre, de los que saca cuánto tarda la ida y vuelta.
func rtpInterceptors(m *webrtc.MediaEngine) (*interceptor.Registry, error) {
	ir := &interceptor.Registry{}
	rr, err := report.NewReceiverInterceptor(report.ReceiverInterval(500 * time.Millisecond))
	if err != nil {
		return nil, err
	}
	ir.Add(rr)
	if err := webrtc.ConfigureSimulcastExtensionHeaders(m); err != nil {
		return nil, err
	}
	if err := webrtc.ConfigureTWCCSenderWithOptions(m, ir, twcc.SendInterval(50*time.Millisecond)); err != nil {
		return nil, err
	}
	// Con esta extensión el móvil manda la imagen como sale del sensor y dice cuánto hay
	// que girarla: se ahorra girarla él.
	return ir, m.RegisterHeaderExtension(webrtc.RTPHeaderExtensionCapability{URI: cvoURI}, webrtc.RTPCodecTypeVideo)
}

// rtpTrack lee una pista: lo que hay entre pion y rtpReceiver.
type rtpTrack struct {
	tr   *webrtc.TrackRemote
	cvo  uint8        // número de la extensión de orientación en esta conexión (0: no la hay)
	rtt  atomic.Int64 // ida y vuelta según ICE (ns)
	quit chan struct{}
	buf  []byte
	pkt  rtp.Packet
	pt   uint8
	vp8  bool
	errs int
}

func newRTPTrack(pc *webrtc.PeerConnection, tr *webrtc.TrackRemote) *rtpTrack {
	t := &rtpTrack{tr: tr, quit: make(chan struct{}), buf: make([]byte, 1600), pt: 255}
	for _, rc := range pc.GetReceivers() {
		if rc.Track() != tr {
			continue
		}
		for _, x := range rc.GetParameters().HeaderExtensions {
			if x.URI == cvoURI {
				t.cvo = uint8(x.ID)
			}
		}
		// Hay que leer los RTCP del móvil aunque no se usen: si no, pion no los ve y en
		// los informes que le devuelve no va la hora con la que calcula el ida y vuelta.
		go func() {
			b := make([]byte, 1600)
			for bad := 0; bad < 20; {
				if _, _, err := rc.Read(b); err != nil {
					bad++ // uno raro no importa; cerrado, fallan todos
				} else {
					bad = 0
				}
			}
		}()
		go func() {
			tick := time.NewTicker(time.Second)
			defer tick.Stop()
			for {
				if d := rc.Transport(); d != nil && d.ICETransport() != nil {
					if st, ok := d.ICETransport().GetSelectedCandidatePairStats(); ok && st.CurrentRoundTripTime > 0 {
						t.rtt.Store(int64(st.CurrentRoundTripTime * float64(time.Second)))
					}
				}
				select {
				case <-t.quit:
					return
				case <-tick.C:
				}
			}
		}()
	}
	return t
}

func (t *rtpTrack) close() { close(t.quit) }

// read espera un paquete como mucho wait. ok: hay paquete; err: la pista se ha cerrado.
func (t *rtpTrack) read(wait time.Duration) (p rtpPacket, ok bool, err error) {
	t.tr.SetReadDeadline(time.Now().Add(wait))
	n, attr, err := t.tr.Read(t.buf)
	if err != nil {
		var ne net.Error
		if errors.As(err, &ne) && ne.Timeout() {
			return p, false, nil
		}
		// Un paquete raro no es motivo para dejarlo; muchos seguidos, sí.
		if t.errs++; t.errs > 20 {
			return p, false, err
		}
		return p, false, nil
	}
	t.errs = 0
	if t.pkt.Unmarshal(t.buf[:n]) != nil {
		return p, false, nil
	}
	if t.pkt.PayloadType != t.pt {
		t.pt = t.pkt.PayloadType
		t.vp8 = t.tr.Codec().MimeType == webrtc.MimeTypeVP8
	}
	p = rtpPacket{ssrc: t.pkt.SSRC, seq: t.pkt.SequenceNumber, ts: t.pkt.Timestamp, marker: t.pkt.Marker,
		vp8: t.vp8, cvo: -1, payload: t.pkt.Payload}
	if attr != nil {
		p.rtx = attr.Get(webrtc.AttributeRtxSsrc) != nil
	}
	if t.cvo != 0 {
		if b := t.pkt.GetExtension(t.cvo); len(b) > 0 {
			p.cvo = int(b[0])
		}
	}
	return p, true, nil
}

// nack pide al móvil los paquetes que faltan.
func (r *rtcPeer) nack(ssrc uint32, seqs []uint16) {
	r.pc.WriteRTCP([]rtcp.Packet{&rtcp.TransportLayerNack{MediaSSRC: ssrc, Nacks: rtcp.NackPairsFromSequenceNumbers(seqs)}})
}
