package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"math/rand"
	"runtime"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/pion/webrtc/v4"
)

// notes es una conexión de mentira que apunta lo que se le manda.
type notes struct {
	mu     sync.Mutex
	log    []map[string]any
	closed bool
	broken bool
}

func (f *notes) send(m any) error {
	b, _ := json.Marshal(m)
	var x map[string]any
	json.Unmarshal(b, &x)
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.broken {
		return errors.New("caída")
	}
	f.log = append(f.log, x)
	return nil
}

func (f *notes) close() { f.mu.Lock(); f.closed = true; f.mu.Unlock() }

// take da los avisos de WebRTC que han llegado desde la última vez: «rtcok 1».
func (f *notes) take() string {
	f.mu.Lock()
	defer f.mu.Unlock()
	var out []string
	for _, m := range f.log {
		switch t := m["t"].(string); t {
		case "rtcok", "rtcshaky":
			out = append(out, fmt.Sprint(t, " ", m["k"]))
		case "rtcoff":
			out = append(out, t)
		}
	}
	f.log = nil
	return strings.Join(out, ", ")
}

// livePhone: un móvil de mentira que ya manda por WebRTC.
func livePhone(t *testing.T, e *Engine, id, session string, base transport) (*phone, *rtcPeer) {
	t.Helper()
	p, err := e.addPhone(id, "x", "", "lan", session, base)
	if err != nil {
		t.Fatal(err)
	}
	on := true
	e.onMessage(p, phoneMsg{T: "state", Visible: &on, Live: &on})
	pc, err := webrtc.NewPeerConnection(webrtc.Configuration{})
	if err != nil {
		t.Fatal(err)
	}
	peer := &rtcPeer{pc: pc}
	peer.lastRx.Store(time.Now().UnixNano())
	t.Cleanup(peer.close)
	p.mu.Lock()
	p.rtc = peer
	p.mu.Unlock()
	e.rtcUp(p)
	return p, peer
}

// ago pone el reloj del móvil como si llevara d mandando y sin que llegue nada.
func ago(p *phone, peer *rtcPeer, d time.Duration) {
	at := time.Now().Add(-d)
	p.mu.Lock()
	p.onAt, p.askedAt = at, at
	p.mu.Unlock()
	peer.lastRx.Store(at.UnixNano())
}

// Los avisos de cómo va WebRTC salen por los dos caminos y van numerados: uno viejo que
// llega el último haría tirar una conexión que ya iba bien. Y no se pierden aunque la
// conexión de siempre esté caída.
func TestRTCNewsAreNumbered(t *testing.T) {
	r := newRig(t)
	base, dc := &notes{}, &notes{}
	p, peer := livePhone(t, r.e, "movilavisos", "sesion0005", base)
	if got := base.take(); got != "rtcok 1" {
		t.Errorf("al empezar: %q", got)
	}
	p.t.setDC(dc)
	ago(p, peer, 1500*time.Millisecond)
	r.e.rtcPulse()
	if a, b := base.take(), dc.take(); a != "rtcshaky 2" || b != a {
		t.Errorf("sin vídeo: %q por la de siempre y %q por la directa", a, b)
	}
	r.e.rtcUp(p)
	if got := base.take(); got != "rtcok 3" {
		t.Errorf("al volver: %q", got)
	}

	// Ahora sin la conexión de siempre: por la directa, y otra vez al reengancharse.
	p.t.setDC(dc)
	r.e.detach(p, base)
	ago(p, peer, 1500*time.Millisecond)
	r.e.rtcPulse()
	if got := dc.take(); got != "rtcshaky 4" {
		t.Errorf("sin la conexión de siempre el aviso se pierde: %q", got)
	}
	back := &notes{}
	if q, _ := r.e.addPhone("movilavisos", "x", "", "lan", "sesion0005", back); q != p {
		t.Fatal("al volver no se ha reenganchado")
	}
	if got := back.take(); got != "rtcshaky 4" {
		t.Errorf("al reengancharse no se le dice cómo está: %q", got)
	}
}

// Al volver de segundo plano o del reposo, lo primero tarda un poco: no es un corte.
func TestRTCPulseGivesTime(t *testing.T) {
	r := newRig(t)
	base := &notes{}
	p, peer := livePhone(t, r.e, "movilvuelve", "sesion0006", base)
	ago(p, peer, 5*time.Second)
	on, off := true, false
	r.e.onMessage(p, phoneMsg{T: "state", Visible: &off, Live: &off})
	r.e.rtcPulse()
	r.e.onMessage(p, phoneMsg{T: "state", Visible: &on, Live: &on})
	r.e.rtcPulse()
	if !p.rtcLive.Load() {
		t.Error("recién vuelto de segundo plano ya lo da por caído")
	}
	ago(p, peer, 5*time.Second)
	p.mu.Lock()
	p.askedAt = time.Now()
	p.mu.Unlock()
	r.e.rtcPulse()
	if !p.rtcLive.Load() {
		t.Error("recién pedidos 30 fotogramas ya lo da por caído")
	}
	ago(p, peer, 1500*time.Millisecond)
	r.e.rtcPulse()
	if p.rtcLive.Load() {
		t.Error("con segundo y medio sin vídeo lo sigue dando por bueno")
	}
}

// Una página abierta de una versión anterior no entiende «rtcshaky»: se le cierra WebRTC,
// que eso sí lo entiende, y sigue por la conexión de siempre.
func TestRTCPulseOldPage(t *testing.T) {
	r := newRig(t)
	base := &notes{}
	p, peer := livePhone(t, r.e, "movilantiguo", "", base)
	base.take()
	ago(p, peer, 2*time.Second)
	r.e.rtcPulse()
	if got := base.take(); got != "" || !p.rtcLive.Load() {
		t.Errorf("a los 2 s: %q", got)
	}
	ago(p, peer, 4*time.Second)
	r.e.rtcPulse()
	if got := base.take(); got != "rtcoff" || p.rtcLive.Load() {
		t.Errorf("a los 4 s: %q", got)
	}
}

// La conexión vieja se cierra a la vez que entra la nueva de la misma página: el móvil no
// puede quedarse conectado a algo que el PC ya ha dado de baja.
func TestReturnWhileLeaving(t *testing.T) {
	r := newRig(t)
	// El orden malo, paso a paso: se cae la vieja, entra la nueva y se da de baja al móvil.
	a, b := &notes{}, &notes{}
	p, err := r.e.addPhone("movilcruce", "x", "", "lan", "sesion0007", a)
	if err != nil {
		t.Fatal(err)
	}
	p.t.dropBase(a)
	if q, _ := r.e.addPhone("movilcruce", "x", "", "lan", "sesion0007", b); q != p {
		t.Fatal("no se ha reenganchado")
	}
	r.e.removeGone(p)
	if n := len(r.e.State().Phones); n != 1 || b.closed {
		t.Errorf("se da de baja a un móvil que acaba de volver: quedan %d, cerrada=%v", n, b.closed)
	}
	r.e.removePhone(p)

	// Y a la vez, muchas veces.
	lost := 0
	for range 800 {
		a, b := &notes{}, &notes{}
		p, err := r.e.addPhone("movilcruce", "x", "", "lan", "sesion0007", a)
		if err != nil {
			t.Fatal(err)
		}
		var wg sync.WaitGroup
		var p2 *phone
		wg.Go(func() { r.e.detach(p, a) })
		wg.Go(func() {
			for range rand.Intn(400) {
				runtime.Gosched()
			}
			p2, _ = r.e.addPhone("movilcruce", "x", "", "lan", "sesion0007", b)
		})
		wg.Wait()
		r.e.mu.Lock()
		listed := r.e.phones["movilcruce"] == p2
		r.e.mu.Unlock()
		b.mu.Lock()
		if !listed && !b.closed {
			lost++
		}
		b.mu.Unlock()
		r.e.removePhone(p2)
		r.e.removePhone(p)
	}
	if lost > 0 {
		t.Errorf("%d de 800 veces queda conectado y sin estar en la lista", lost)
	}
}

// Dos cambios a la vez: el móvil se queda con el último, no con el que se mandó más tarde.
func TestConfigsAtOnce(t *testing.T) {
	r := newRig(t)
	base := &notes{}
	if _, err := r.e.addPhone("movilcambios", "x", "", "lan", "sesion0008", base); err != nil {
		t.Fatal(err)
	}
	var last map[string]any // lo que cree el móvil: como applyConfig en phone.js
	read := func() any {
		base.mu.Lock()
		defer base.mu.Unlock()
		for _, m := range base.log {
			if m["t"] == "config" && (last == nil || m["n"].(float64) > last["n"].(float64)) {
				last = m
			}
		}
		base.log = nil
		return last["frozen"]
	}
	wrong := 0
	for range 3000 {
		var wg sync.WaitGroup
		wg.Go(func() { r.e.SetFrozen(true) })
		wg.Go(func() { r.e.SetFrozen(false) })
		wg.Wait()
		r.e.mu.Lock()
		now := r.e.frozen
		r.e.mu.Unlock()
		r.e.SetFrozen(!now)
		if read() != !now {
			wrong++
		}
	}
	if wrong > 0 {
		t.Errorf("%d de 3000 cambios no le llegan al móvil", wrong)
	}
}

// Si la cola se llena se tira entera, y lo siguiente depende de lo tirado: hay que
// esperar a un fotograma clave en vez de enseñar una imagen rota.
func TestQueueOverflowNeedsKey(t *testing.T) {
	e := &Engine{}
	p := &phone{wake: make(chan struct{}, 1)}
	for i := range maxH264Queue + 1 {
		e.queueFrame(p, videoChunk{kind: frameKindH264, seq: uint32(i), rtc: true, data: []byte{1}})
	}
	if len(p.vq) != 1 || !p.vq[0].gap {
		t.Errorf("quedan %d y el primero dice hueco=%v", len(p.vq), len(p.vq) > 0 && p.vq[0].gap)
	}
}
