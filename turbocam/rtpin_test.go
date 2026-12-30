package main

import (
	"bytes"
	"fmt"
	"image"
	"math"
	"math/rand"
	"slices"
	"testing"
	"time"

	"github.com/pion/rtp/codecs"
)

// ---------- un móvil de mentira ----------

// rtpSender parte fotogramas en paquetes, como un móvil, y los recuerda para reenviarlos.
type rtpSender struct {
	vp8  bool
	seq  uint16
	ts   uint32
	ssrc uint32
	n    byte
	sent map[uint16]rtpPacket
	h264 codecs.H264Payloader
	pv8  codecs.VP8Payloader
}

func newRTPSender(vp8 bool, seq uint16) *rtpSender {
	return &rtpSender{vp8: vp8, seq: seq, ts: 0xfffffff0 - 3000*3, ssrc: 77, sent: map[uint16]rtpPacket{}, pv8: codecs.VP8Payloader{EnablePictureID: true}}
}

func annexB(nals ...[]byte) []byte {
	var b []byte
	for _, n := range nals {
		b = append(append(b, 0, 0, 0, 1), n...)
	}
	return b
}

var (
	testSPS = []byte{0x67, 0x42, 0xe0, 0x1f, 0xda, 0x01}
	testPPS = []byte{0x68, 0xce, 0x3c, 0x80}
)

// slice: un trozo de imagen inventado (idr o no) del tamaño pedido.
func (s *rtpSender) slice(idr bool, size int) []byte {
	s.n++
	b := make([]byte, size)
	for i := range b {
		b[i] = byte(i)*7 + s.n | 1 // sin ceros seguidos: no se confunde con un código de inicio
	}
	b[0] = 0x41
	if idr {
		b[0] = 0x65
	}
	b[1] = 0x88
	return b
}

// frame devuelve un fotograma (tal como debe salir) y sus paquetes.
func (s *rtpSender) frame(key bool, size int) ([]byte, []rtpPacket) {
	var data []byte
	if s.vp8 {
		data = s.slice(false, size)
		data[0] = 1
		if key {
			data[0] = 0
		}
	} else if key {
		data = annexB(testSPS, testPPS, s.slice(true, size))
	} else {
		data = annexB(s.slice(false, size))
	}
	return data, s.pack(data)
}

func (s *rtpSender) pack(data []byte) []rtpPacket {
	s.ts += 3000
	var pay [][]byte
	if s.vp8 {
		pay = s.pv8.Payload(1100, data)
	} else {
		pay = s.h264.Payload(1100, data)
	}
	var out []rtpPacket
	for i, b := range pay {
		out = append(out, s.packet(b, i == len(pay)-1))
	}
	return out
}

func (s *rtpSender) packet(b []byte, marker bool) rtpPacket {
	p := rtpPacket{ssrc: s.ssrc, seq: s.seq, ts: s.ts, marker: marker, vp8: s.vp8, cvo: -1, payload: b}
	s.sent[s.seq] = p
	s.seq++
	return p
}

type rtpRig struct {
	t   *testing.T
	r   *rtpReceiver
	now time.Time
}

func newRTPRig(t *testing.T) *rtpRig {
	r := newRTPReceiver()
	r.netRTT = 40 * time.Millisecond
	return &rtpRig{t: t, r: r, now: time.Unix(1000, 0)}
}

func (g *rtpRig) push(ps ...rtpPacket) (out []rtpFrame) {
	for _, p := range ps {
		g.r.push(g.now, p)
		out = append(out, g.r.frames(g.now)...)
	}
	return out
}

func (g *rtpRig) pass(d time.Duration) []rtpFrame {
	g.now = g.now.Add(d)
	return g.r.frames(g.now)
}

func (g *rtpRig) want(got []rtpFrame, want ...[]byte) {
	g.t.Helper()
	if len(got) != len(want) {
		g.t.Fatalf("han salido %d fotogramas y tenían que salir %d", len(got), len(want))
	}
	for i := range got {
		if !bytes.Equal(got[i].data, want[i]) {
			g.t.Fatalf("el fotograma %d no es el que se mandó (%d bytes de %d)", i, len(got[i].data), len(want[i]))
		}
	}
}

func bothCodecs(t *testing.T, f func(t *testing.T, vp8 bool)) {
	t.Run("H264", func(t *testing.T) { f(t, false) })
	t.Run("VP8", func(t *testing.T) { f(t, true) })
}

// ---------- paquetes a fotogramas ----------

// Un fotograma sale con su último paquete, sin esperar a que empiece el siguiente.
func TestRTPSaleEnCuantoEstaEntero(t *testing.T) {
	bothCodecs(t, func(t *testing.T, vp8 bool) {
		g, s := newRTPRig(t), newRTPSender(vp8, 65533) // la numeración da la vuelta enseguida
		for i := range 40 {
			data, ps := s.frame(i == 0, 200+i*300)
			g.want(g.push(ps[:len(ps)-1]...))
			got := g.push(ps[len(ps)-1])
			g.want(got, data)
			if got[0].key != (i == 0) || got[0].vp8 != vp8 || got[0].gap {
				t.Fatalf("fotograma %d: clave=%v vp8=%v hueco=%v", i, got[0].key, got[0].vp8, got[0].gap)
			}
			g.pass(33 * time.Millisecond)
		}
		if q := g.r.asks(g.now); len(q) > 0 || g.r.wantKey(g.now) {
			t.Errorf("no faltaba nada y ha pedido %v", q)
		}
	})
}

func TestRTPDesordenRepetidosYRelleno(t *testing.T) {
	bothCodecs(t, func(t *testing.T, vp8 bool) {
		g, s := newRTPRig(t), newRTPSender(vp8, 65530)
		rnd := rand.New(rand.NewSource(1))
		var want [][]byte
		var got []rtpFrame
		for i := range 60 {
			data, ps := s.frame(i == 0, 5000)
			want = append(want, data)
			// Chrome manda paquetes vacíos detrás de un fotograma para sondear la red.
			for range i % 3 {
				ps = append(ps, s.packet(nil, false))
			}
			rnd.Shuffle(len(ps), func(a, b int) { ps[a], ps[b] = ps[b], ps[a] })
			got = append(got, g.push(ps...)...)
			got = append(got, g.push(ps[rnd.Intn(len(ps))])...) // repetido
			g.pass(time.Millisecond)
		}
		g.want(got, want...)
		if g.r.wantKey(g.now) {
			t.Error("ha pedido un clave sin haber perdido nada")
		}
	})
}

func TestRTPPideLoQueFalta(t *testing.T) {
	g, s := newRTPRig(t), newRTPSender(false, 100)
	k, ps := s.frame(true, 3000)
	g.want(g.push(ps...), k)
	a, pa := s.frame(false, 4000)
	b, pb := s.frame(false, 4000)
	lost := pa[1]
	g.want(g.push(pa[0], pa[2]))
	if q := g.r.asks(g.now); len(q) != 0 {
		t.Fatalf("puede venir desordenado: aún no hay que pedirlo (%v)", q)
	}
	g.pass(3 * time.Millisecond)
	if q := g.r.asks(g.now); !slices.Equal(q, []uint16{lost.seq}) {
		t.Fatalf("a los 3 ms tenía que haber pedido el %d y ha pedido %v", lost.seq, q)
	}
	// El resto llega; nada sale todavía, y no se pide sin parar.
	g.want(g.push(append(pa[3:], pb...)...))
	n := 0
	for range 10 {
		g.pass(4 * time.Millisecond)
		n += len(g.r.asks(g.now))
	}
	if n != 1 && n != 2 {
		t.Fatalf("en una ida y vuelta (40 ms) lo ha vuelto a pedir %d veces", n)
	}
	lost.rtx = true
	g.want(g.push(lost), a, b)
	if g.r.stats.Lost != 1 || g.r.stats.Recovered != 1 || g.r.wantKey(g.now) {
		t.Errorf("cuentas: %+v", g.r.stats)
	}
	if q := g.r.asks(g.now.Add(time.Second)); len(q) > 0 {
		t.Errorf("ya no faltaba nada y ha pedido %v", q)
	}
}

// Uno que solo llegaba desordenado no cuenta como perdido, y se aprende la lección.
func TestRTPAprendeElDesorden(t *testing.T) {
	g, s := newRTPRig(t), newRTPSender(false, 100)
	_, ps := s.frame(true, 3000)
	g.push(ps...)
	_, ps = s.frame(false, 4000)
	g.push(ps[0], ps[2])
	g.pass(9 * time.Millisecond)
	g.r.asks(g.now)
	g.push(ps[1])
	if g.r.stats.Lost != 0 {
		t.Errorf("no se había perdido: %+v", g.r.stats)
	}
	g.push(ps[3:]...)
	_, ps = s.frame(false, 4000)
	g.push(append(ps[:1:1], ps[2:]...)...)
	g.pass(8 * time.Millisecond)
	if q := g.r.asks(g.now); len(q) > 0 {
		t.Errorf("en esta red hay desorden de 9 ms y a los 8 ya ha pedido %v", q)
	}
}

// Si se pierde el último paquete, se nota antes de que empiece el fotograma siguiente.
func TestRTPUltimoPaquetePerdido(t *testing.T) {
	g, s := newRTPRig(t), newRTPSender(false, 100)
	_, ps := s.frame(true, 3000)
	g.push(ps...)
	data, ps := s.frame(false, 4000)
	last := ps[len(ps)-1]
	g.push(ps[:len(ps)-1]...)
	var asked time.Duration
	for d := time.Duration(0); d < 30*time.Millisecond && asked == 0; d += 2 * time.Millisecond {
		if q := g.r.asks(g.now); slices.Equal(q, []uint16{last.seq}) {
			asked = d
		}
		g.pass(2 * time.Millisecond)
	}
	if asked == 0 || asked > 15*time.Millisecond {
		t.Fatalf("lo ha pedido a los %v", asked)
	}
	last.rtx = true
	g.want(g.push(last), data)
}

func TestRTPSeRindeYPideUnClave(t *testing.T) {
	bothCodecs(t, func(t *testing.T, vp8 bool) {
		g, s := newRTPRig(t), newRTPSender(vp8, 100)
		k, ps := s.frame(true, 3000)
		g.want(g.push(ps...), k)
		_, ps = s.frame(false, 4000)
		g.push(append(ps[:1], ps[2:]...)...)
		patience, plis, first := g.r.patience(), 0, time.Duration(0)
		start := g.now
		for g.now.Sub(start) < 1500*time.Millisecond {
			_, ps = s.frame(false, 2000)
			g.want(g.push(ps...)) // dependen del que falta: no valen
			if g.r.asks(g.now); g.r.wantKey(g.now) {
				if plis++; plis == 1 {
					first = g.now.Sub(start)
				}
			}
			g.want(g.pass(20 * time.Millisecond))
		}
		if first < patience || first > patience+25*time.Millisecond {
			t.Errorf("tenía que rendirse a los %v y ha sido a los %v", patience, first)
		}
		if plis < 2 || plis > 4 {
			t.Errorf("%d claves pedidos en segundo y medio", plis)
		}
		if g.r.stats.Skips != 1 {
			t.Errorf("saltos: %d", g.r.stats.Skips)
		}
		k, ps = s.frame(true, 5000)
		got := g.push(ps...)
		g.want(got, k)
		if !got[0].key || !got[0].gap {
			t.Error("tenía que ser un clave tras un hueco")
		}
		a, ps := s.frame(false, 1000)
		got = g.push(ps...)
		g.want(got, a)
		if got[0].gap || g.r.wantKey(g.now.Add(5*time.Second)) {
			t.Error("ya iba todo bien")
		}
	})
}

// Si detrás del hueco ya hay un clave entero, se sigue por él sin esperar a nada.
func TestRTPClaveEnteroDetrasDelHueco(t *testing.T) {
	bothCodecs(t, func(t *testing.T, vp8 bool) {
		g, s := newRTPRig(t), newRTPSender(vp8, 100)
		_, ps := s.frame(true, 3000)
		g.push(ps...)
		_, ps = s.frame(false, 4000)
		g.want(g.push(ps[0], ps[2]))
		k, ps := s.frame(true, 4000)
		g.want(g.push(ps...), k)
		if g.r.wantKey(g.now) {
			t.Error("ya lo tenía")
		}
	})
}

// Un clave a medias al que se le pierde un trozo para siempre no deja el vídeo parado.
func TestRTPClaveRoto(t *testing.T) {
	bothCodecs(t, func(t *testing.T, vp8 bool) {
		for _, miss := range []int{0, 1, 3} {
			g, s := newRTPRig(t), newRTPSender(vp8, 100)
			_, ps := s.frame(true, 3000)
			g.push(ps...)
			_, ps = s.frame(false, 4000)
			g.push(append(ps[:1], ps[2:]...)...)
			g.pass(time.Second)
			if !g.r.wantKey(g.now) {
				t.Fatal("no ha pedido el primero")
			}
			_, ps = s.frame(true, 5000)
			g.want(g.push(append(slices.Clone(ps[:miss]), ps[miss+1:]...)...))
			asked := false
			for range 60 {
				_, ps = s.frame(false, 1000)
				g.want(g.push(ps...))
				g.r.asks(g.now)
				asked = asked || g.r.wantKey(g.now)
				g.pass(33 * time.Millisecond)
			}
			if !asked {
				t.Fatalf("sin el paquete %d del clave, no ha pedido otro", miss)
			}
			k, ps := s.frame(true, 5000)
			g.want(g.push(ps...), k)
		}
	})
}

// Hay codificadores que mandan el SPS y el PPS una vez, o en paquetes aparte.
func TestRTPParametrosPerdidos(t *testing.T) {
	g, s := newRTPRig(t), newRTPSender(false, 100)
	idr := s.slice(true, 3000)
	bare := s.pack(annexB(idr))
	g.want(g.push(bare...)) // sin SPS no se puede empezar
	g.pass(50 * time.Millisecond)
	if !g.r.wantKey(g.now) {
		t.Fatal("sin SPS tenía que pedir un clave")
	}
	k, ps := s.frame(true, 2000)
	g.want(g.push(ps...), k)
	idr = s.slice(true, 3000)
	got := g.push(s.pack(annexB(idr))...)
	g.want(got, annexB(testSPS, testPPS, idr))
	if !got[0].key {
		t.Error("era un clave")
	}
	// El SPS y el PPS en paquetes sueltos, y perdidos: se espera a que lleguen.
	s.ts += 3000
	sps, pps := s.packet(testSPS, false), s.packet(testPPS, false)
	idr = s.slice(true, 900)
	last := s.packet(idr, true)
	g.want(g.push(last))
	g.pass(5 * time.Millisecond)
	if q := g.r.asks(g.now); len(q) != 2 {
		t.Fatalf("faltan el SPS y el PPS: ha pedido %v", q)
	}
	sps.rtx, pps.rtx = true, true
	g.want(g.push(pps, sps), annexB(testSPS, testPPS, idr))
}

func TestRTPEmpiezaOtroFlujo(t *testing.T) {
	bothCodecs(t, func(t *testing.T, vp8 bool) {
		g, s := newRTPRig(t), newRTPSender(vp8, 100)
		k, ps := s.frame(true, 3000)
		g.want(g.push(ps...), k)
		// Otro SSRC con la numeración por cualquier sitio.
		s.ssrc, s.seq, s.ts = 99, 40000, 5
		k, ps = s.frame(true, 3000)
		got := g.push(ps...)
		g.want(got, k)
		if !got[0].gap {
			t.Error("tras cambiar de flujo hay un hueco")
		}
		// El mismo SSRC, pero con un salto enorme (mucho rato sin red).
		s.seq += 20000
		_, ps = s.frame(false, 3000)
		g.want(g.push(ps...))
		g.pass(50 * time.Millisecond)
		if !g.r.wantKey(g.now) {
			t.Error("tras el salto tenía que pedir un clave")
		}
		k, ps = s.frame(true, 3000)
		g.want(g.push(ps...), k)
		// Uno suelto con un número absurdo no rompe nada.
		odd := ps[0]
		odd.seq += 30000
		g.push(odd)
		a, ps := s.frame(false, 3000)
		g.want(g.push(ps...), a)
	})
}

// Tras un corte se pierde medio segundo de golpe: ni se pide.
func TestRTPCorteDeRed(t *testing.T) {
	g, s := newRTPRig(t), newRTPSender(false, 100)
	_, ps := s.frame(true, 3000)
	g.push(ps...)
	for range 30 {
		s.frame(false, 9000)
	}
	g.pass(time.Second)
	_, ps = s.frame(false, 9000)
	g.want(g.push(ps...))
	if q := g.r.asks(g.now.Add(5 * time.Millisecond)); len(q) > 5 {
		t.Errorf("ha pedido %d paquetes", len(q))
	}
	if !g.r.wantKey(g.now) {
		t.Error("tenía que pedir un clave ya")
	}
	k, ps := s.frame(true, 3000)
	g.want(g.push(ps...), k)
}

// La orientación llega en el último paquete, solo en los claves o cuando cambia, y vale
// hasta la siguiente.
func TestRTPOrientacion(t *testing.T) {
	g, s := newRTPRig(t), newRTPSender(false, 100)
	steps := []struct {
		cvo, rot int
		mirror   bool
	}{{0, 0, false}, {-1, 0, false}, {1, 90, false}, {-1, 90, false}, {-1, 90, false}, {3, 270, false}, {2, 180, false}, {5, 90, true}, {-1, 90, true}, {8, 0, false}, {-1, 0, false}}
	for i, st := range steps {
		_, ps := s.frame(i == 0, 3000)
		ps[len(ps)-1].cvo = st.cvo
		got := g.push(ps...)
		if len(got) != 1 || got[0].rot != st.rot || got[0].mirror != st.mirror {
			t.Fatalf("paso %d: %+v", i, got)
		}
	}
}

// checkHoles: todo lo que falta entre next y top tiene que estar apuntado; si no, se
// esperaría para siempre a algo que nadie ha pedido.
func checkHoles(t *testing.T, r *rtpReceiver) {
	t.Helper()
	for i := r.next; i <= r.top; i++ {
		if r.at(i) == nil && !r.isHole(i) {
			t.Fatalf("falta el %d (de %d a %d) y no consta", i, r.next, r.top)
		}
	}
	if !slices.IsSortedFunc(r.holes, func(a, b rtpHole) int { return int(a.seq - b.seq) }) {
		t.Fatal("los huecos han perdido el orden")
	}
}

type rtpSimResult struct {
	sent, got [][]byte
	frames    []rtpFrame
	worst     time.Duration // lo que más ha tardado uno en salir
	stall     time.Duration // lo que más se ha estado sin que saliera ninguno
	r         *rtpReceiver
}

// rtpSim: 20 s de vídeo por una red con pérdidas en los dos sentidos, baile y desorden, y
// un móvil que reenvía lo que se le pide y da un clave cuando se lo piden.
func rtpSim(t *testing.T, vp8 bool, loss float64, seed int64) (o rtpSimResult) {
	type event struct {
		at  time.Time
		p   rtpPacket
		q   []uint16 // petición que llega al móvil…
		key bool     // …o de un fotograma clave
	}
	rnd := rand.New(rand.NewSource(seed))
	s := newRTPSender(vp8, 65000)
	r := newRTPReceiver()
	r.netRTT = 60 * time.Millisecond
	o.r = r
	t0 := time.Unix(5000, 0)
	last := t0
	var queue []event
	send := func(now time.Time, p rtpPacket) {
		// El primer fotograma llega: si se pierde el primer paquete de todos, no hay forma
		// de saber que falta y es normal pedir un clave.
		if now == t0 || rnd.Float64() >= loss {
			queue = append(queue, event{at: now.Add(30*time.Millisecond + time.Duration(rnd.ExpFloat64()*float64(4*time.Millisecond))), p: p})
		}
	}
	born := map[uint32]time.Time{}
	key := true
	const frames = 600
	for now, end := t0, t0.Add(frames*33*time.Millisecond+time.Second); now.Before(end); now = now.Add(time.Millisecond) {
		if ms := now.Sub(t0).Milliseconds(); ms%33 == 0 && ms/33 < frames {
			size := 2000 + rnd.Intn(9000)
			if key {
				size *= 3
			}
			data, ps := s.frame(key, size)
			key = false
			o.sent = append(o.sent, data)
			born[s.ts] = now
			for _, p := range ps {
				send(now, p)
			}
		}
		for i := 0; i < len(queue); {
			ev := queue[i]
			if ev.at.After(now) {
				i++
				continue
			}
			queue = slices.Delete(queue, i, i+1)
			key = key || ev.key
			for _, q := range ev.q {
				if p, ok := s.sent[q]; ok {
					p.rtx = true
					send(now, p)
				}
			}
			if ev.q == nil && !ev.key {
				r.push(now, ev.p)
			}
		}
		for _, f := range r.frames(now) {
			o.got = append(o.got, f.data)
			o.frames = append(o.frames, f)
			o.worst = max(o.worst, now.Sub(born[f.ts]))
			o.stall = max(o.stall, now.Sub(last))
			last = now
		}
		checkHoles(t, r)
		if q := r.asks(now); len(q) > 0 && rnd.Float64() >= loss {
			queue = append(queue, event{at: now.Add(30 * time.Millisecond), q: q})
		}
		if r.wantKey(now) && rnd.Float64() >= loss {
			queue = append(queue, event{at: now.Add(30 * time.Millisecond), key: true})
		}
	}
	return o
}

// Con un 3 % de pérdidas tiene que salir todo, en orden y sin pedir claves.
func TestRTPRedMala(t *testing.T) {
	bothCodecs(t, func(t *testing.T, vp8 bool) {
		for seed := range int64(4) {
			o := rtpSim(t, vp8, 0.03, seed)
			if len(o.got) != len(o.sent) || o.r.stats.Plis > 0 {
				t.Fatalf("han salido %d de %d: %v", len(o.got), len(o.sent), o.r.stats)
			}
			for i := range o.got {
				if !bytes.Equal(o.got[i], o.sent[i]) {
					t.Fatalf("el %d no es el que tocaba", i)
				}
			}
			if o.worst > 400*time.Millisecond {
				t.Errorf("el que más ha tardado: %v", o.worst)
			}
			t.Log(o.r.stats, "el peor", o.worst)
		}
	})
}

// Con un 25 % es imposible que salga todo, pero nunca se queda parado y lo que sale está
// entero, en orden y sin depender de nada que falte.
func TestRTPRedImposible(t *testing.T) {
	bothCodecs(t, func(t *testing.T, vp8 bool) {
		for seed := range int64(4) {
			o := rtpSim(t, vp8, 0.25, seed)
			at := -1
			for i, f := range o.frames {
				k := at + 1
				for k < len(o.sent) && !bytes.Equal(o.sent[k], f.data) {
					k++
				}
				if k == len(o.sent) {
					t.Fatalf("el %d no es ninguno de los que faltaban por salir", i)
				}
				if k != at+1 && (!f.key || !f.gap) {
					t.Fatalf("se ha saltado %d y no sigue en un clave", k-at-1)
				}
				at = k
			}
			if o.stall > 5*time.Second || len(o.got) < len(o.sent)/5 {
				t.Errorf("han salido %d de %d, con un parón de %v: %v", len(o.got), len(o.sent), o.stall, o.r.stats)
			}
			t.Log(o.r.stats, "parón", o.stall)
		}
	})
}

func TestRTPPaquetesBasura(t *testing.T) {
	rnd := rand.New(rand.NewSource(9))
	r := newRTPReceiver()
	now := time.Unix(1, 0)
	for i := range 50000 {
		b := make([]byte, rnd.Intn(12))
		rnd.Read(b)
		r.push(now, rtpPacket{ssrc: 1, seq: uint16(i + rnd.Intn(4)), ts: uint32(i / 3), marker: rnd.Intn(3) == 0, vp8: i%7 == 0, cvo: rnd.Intn(300) - 1, payload: b})
		r.frames(now)
		checkHoles(t, r)
		r.asks(now)
		r.wantKey(now)
		now = now.Add(r.wait(now) / 4)
	}
}

// ---------- la hora de cada fotograma ----------

type shown struct{ lag, gap []float64 }

// playRun pasa fotogramas a 30 por segundo por playout; delay dice cuánto tarda cada uno.
func playRun(n int, delay func(i int) float64) (o shown) {
	var p playout
	t0 := time.Unix(100, 0)
	ms := func(v float64) time.Duration { return time.Duration(v * float64(time.Millisecond)) }
	var last, arrived time.Time
	for i := range n {
		taken := t0.Add(ms(float64(i) * 100 / 3))
		at := taken.Add(ms(delay(i)))
		if at.Before(arrived) {
			at = arrived // salen en orden
		}
		arrived = at
		show := p.show(at, uint32(4294900000)+uint32(i*3000))
		if show.Before(last) {
			show = last
		}
		o.lag = append(o.lag, float64(show.Sub(taken).Microseconds())/1000)
		if i > 0 {
			o.gap = append(o.gap, float64(show.Sub(last).Microseconds())/1000)
		}
		last = show
	}
	return o
}

func quantile(v []float64, q float64) float64 {
	v = slices.Clone(v)
	slices.Sort(v)
	return v[int(q*float64(len(v)-1))]
}

func TestPlayoutRedLimpiaNoAnade(t *testing.T) {
	rnd := rand.New(rand.NewSource(1))
	o := playRun(600, func(int) float64 { return 20 + rnd.Float64()*4 })
	if m := quantile(o.lag, 0.5); m > 23 {
		t.Errorf("la red tarda 22 ms y se enseña a los %.0f", m)
	}
}

func TestPlayoutConBaile(t *testing.T) {
	rnd := rand.New(rand.NewSource(1))
	net := func(int) float64 {
		if rnd.Float64() < 0.2 {
			return 20 + 60 + rnd.Float64()*10 // necesitó un reenvío
		}
		return 20 + rnd.Float64()*20
	}
	o := playRun(900, net)
	if g := quantile(o.gap[60:], 0.95); g > 45 {
		t.Errorf("el movimiento va a tirones: huecos de %.0f ms", g)
	}
	if m := quantile(o.lag[60:], 0.5); m > 95 {
		t.Errorf("retraso de más: %.0f ms", m)
	}
}

// Sube en cuanto hace falta y baja solo (y despacio) cuando la red se calma.
func TestPlayoutSubeYBaja(t *testing.T) {
	rnd := rand.New(rand.NewSource(1))
	o := playRun(2000, func(i int) float64 {
		if i > 300 && i < 600 {
			return 20 + rnd.Float64()*80
		}
		return 20 + rnd.Float64()*3
	})
	if m := quantile(o.lag[400:600], 0.5); m < 75 {
		t.Errorf("con baile tenía que esperar más: %.0f ms", m)
	}
	if m := quantile(o.lag[1500:], 0.5); m > 25 {
		t.Errorf("tras el baile se ha quedado con %.0f ms de retraso", m)
	}
	if g := quantile(o.gap[620:], 0); g < 25 {
		t.Errorf("al bajar se acelera demasiado: hueco de %.0f ms", g)
	}
}

// Un corte de dos segundos: lo que estaba en camino llega de golpe y se sigue al día.
func TestPlayoutTrasUnCorteNoAcumula(t *testing.T) {
	o := playRun(600, func(i int) float64 {
		if i >= 200 && i < 260 {
			return 20 + float64(260-i)*100/3
		}
		return 20
	})
	if m := slices.Max(o.lag[262:]); m > 20+playMax+5 {
		t.Errorf("tras el corte va %.0f ms por detrás", m)
	}
	if m := quantile(o.lag[590:], 0.5); m > 40 {
		t.Errorf("a los diez segundos aún va %.0f ms por detrás", m)
	}
}

// Cambios de verdad: otra red (todo llega 400 ms más tarde), el reloj del móvil que se
// adelanta y las marcas de tiempo que empiezan de nuevo.
func TestPlayoutCambiosBruscos(t *testing.T) {
	o := playRun(600, func(i int) float64 {
		if i >= 300 {
			return 420
		}
		return 20
	})
	if m := slices.Max(o.lag[300:]); m > 425 {
		t.Errorf("si la red pasa a tardar 420 ms no hay que esperar más: %.0f", m)
	}
	o = playRun(600, func(i int) float64 {
		if i < 300 {
			return 700
		}
		return 20
	})
	if m := quantile(o.lag[340:], 0.5); m > 25 {
		t.Errorf("si la red mejora de golpe no hay que arrastrar el retraso: %.0f", m)
	}
	var p playout
	now := time.Unix(50, 0)
	for _, ts := range []uint32{1000, 4000, 7000, 3e9, 3e9 + 3000, 10, 3010} {
		now = now.Add(33 * time.Millisecond)
		if d := p.show(now, ts).Sub(now); d > 5*time.Millisecond {
			t.Errorf("marca %d: se retiene %v", ts, d)
		}
	}
}

// ---------- las imágenes, hasta su hora ----------

func TestFrameQueue(t *testing.T) {
	t0 := time.Unix(10, 0)
	at := func(ms int) time.Time { return t0.Add(time.Duration(ms) * time.Millisecond) }
	img := func(n int) *image.YCbCr { return &image.YCbCr{YStride: n} }
	var q frameQueue
	for i := range 4 {
		q.q = append(q.q, heldFrame{img: img(i), at: at(i * 33)})
	}
	if h, ok, next := q.due(at(1)); !ok || h.img.YStride != 0 || next != 32*time.Millisecond {
		t.Fatalf("la primera: %v %v %v", h, ok, next)
	}
	if _, ok, next := q.due(at(20)); ok || next != 13*time.Millisecond {
		t.Fatalf("aún no tocaba ninguna (%v, faltan %v)", ok, next)
	}
	// Se ha hecho tarde: solo la más nueva de las que ya tocaban.
	if h, ok, _ := q.due(at(70)); !ok || h.img.YStride != 2 || len(q.q) != 1 {
		t.Fatalf("tenía que salir la 2: %v %v quedan %d", h, ok, len(q.q))
	}
	// Una posterior con una hora anterior (se ha rehecho la cuenta): la vieja ya no sale.
	q.q = append(q.q, heldFrame{img: img(4), at: at(71)})
	if h, ok, next := q.due(at(72)); !ok || h.img.YStride != 4 || next != -1 {
		t.Fatalf("tenía que salir la 4: %v %v %v", h, ok, next)
	}
}

func TestFrameHolder(t *testing.T) {
	out := make(chan int, 8)
	h := newFrameHolder(func(f heldFrame) { out <- f.img.YStride })
	defer h.close()
	start := time.Now()
	for i := 1; i <= 3; i++ {
		h.put(heldFrame{img: &image.YCbCr{YStride: i}, at: start.Add(time.Duration(i*40) * time.Millisecond)})
	}
	for i := 1; i <= 3; i++ {
		select {
		case n := <-out:
			if d := time.Since(start); n != i || d < time.Duration(i*40)*time.Millisecond {
				t.Fatalf("ha salido la %d a los %v", n, d)
			}
		case <-time.After(5 * time.Second):
			t.Fatal("no sale nada")
		}
	}
}

func TestFreezeMeter(t *testing.T) {
	var m freezeMeter
	at := time.Unix(1, 0)
	total := 0.0
	for i := range 100 {
		gap := 33
		if i == 60 {
			gap = 500
		}
		if i == 80 {
			gap = 90 // un tirón, no una congelación
		}
		at = at.Add(time.Duration(gap) * time.Millisecond)
		total += m.frame(at)
	}
	if math.Abs(total-500) > 1 {
		t.Errorf("congelado %.0f ms", total)
	}
}

func BenchmarkRTPReceiver(b *testing.B) {
	s := newRTPSender(false, 1)
	r := newRTPReceiver()
	now := time.Unix(1, 0)
	var p playout
	for i := range b.N {
		_, ps := s.frame(i == 0, 20000)
		clear(s.sent)
		for _, x := range ps {
			r.push(now, x)
			for _, f := range r.frames(now) {
				p.show(now, f.ts)
			}
			r.asks(now)
			r.wantKey(now)
		}
		now = now.Add(33 * time.Millisecond)
	}
	if r.stats.Frames != uint64(b.N) {
		b.Fatal(fmt.Sprint(r.stats))
	}
}
