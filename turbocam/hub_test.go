package main

import (
	"encoding/binary"
	"math"
	"math/rand/v2"
	"net/http"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

// Con el tope puesto a la mitad de lo que llega tiene que pasar uno de cada dos, aunque
// lleguen con unos milisegundos de baile. Mirando solo si había pasado el tiempo entero se
// tiraba casi siempre el que tocaba y la vista previa iba a 10 por segundo y a tirones.
func TestPaceKeepsRhythm(t *testing.T) {
	for _, fps := range []float64{20, 25, 30, 60} {
		var p pace
		t0 := time.Now()
		var out []float64
		for i := range int(fps * 20) {
			at := float64(i)*1000/fps + rand.Float64()*6
			if p.ok(t0.Add(time.Duration(at*float64(time.Millisecond))), time.Second/15) {
				out = append(out, at)
			}
		}
		worst := 0.0
		for i := 1; i < len(out); i++ {
			worst = max(worst, out[i]-out[i-1])
		}
		if n := float64(len(out)) / 20; n < 12.4 || n > 15.5 {
			t.Errorf("a %.0f por segundo pasan %.1f, quería unos 15", fps, n)
		}
		if worst > 107 {
			t.Errorf("a %.0f por segundo hay un hueco de %.0f ms", fps, worst)
		}
	}
}

// La ventana recibe todas las imágenes, enteras y en orden; y si deja de pintar no se le
// acumulan: al volver ve la última.
func TestRawPreview(t *testing.T) {
	r := newRig(t)
	pv, err := startPreview(r.e)
	if err != nil {
		t.Fatal(err)
	}
	defer pv.Close()
	base := strings.Replace(pv.Base(), "http", "ws", 1) + "/raw?k="
	if _, resp, err := websocket.DefaultDialer.Dial(base+"otro", nil); err == nil || resp == nil || resp.StatusCode != http.StatusNotFound {
		t.Error("deja mirar sin el código")
	}
	c, _, err := websocket.DefaultDialer.Dial(base+pv.token, http.Header{"Origin": {"http://wails.localhost"}})
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	waitFor(t, "que se sepa que miran", r.e.rawOut.watching)
	read := func() uint8 {
		c.SetReadDeadline(time.Now().Add(3 * time.Second))
		_, b, err := c.ReadMessage()
		if err != nil {
			t.Fatal(err)
		}
		w, h := int(binary.LittleEndian.Uint32(b)), int(binary.LittleEndian.Uint32(b[4:]))
		if w != 320 || h != 180 || len(b) != 8+w*h*3/2 {
			t.Fatalf("imagen de %dx%d en %d bytes", w, h, len(b))
		}
		if b[8] != b[8+w*h-1] || b[8+w*h] != 90 || b[8+w*h+1] != 160 {
			t.Fatalf("la imagen no es la que era: Y %d…%d, color %d %d", b[8], b[8+w*h-1], b[8+w*h], b[8+w*h+1])
		}
		return b[8]
	}
	for i := range uint8(40) {
		r.e.publishOut(nil, solid(320, 180, i, 90, 160), false)
		if got := read(); got != i {
			t.Fatalf("llega la %d y tocaba la %d", got, i)
		}
		c.WriteMessage(websocket.TextMessage, []byte("1"))
	}
	// Sin contestar: dos de camino y ninguna más.
	time.Sleep(50 * time.Millisecond)
	for i := range uint8(30) {
		r.e.publishOut(nil, solid(320, 180, 100+i, 90, 160), false)
		time.Sleep(2 * time.Millisecond)
	}
	got := []uint8{read(), read()}
	c.WriteMessage(websocket.TextMessage, []byte("1"))
	if got = append(got, read()); got[2] != 129 || !slices.IsSorted(got) {
		t.Errorf("tras un parón llegan %v: la tercera tenía que ser la última (129)", got)
	}
	c.Close()
	waitFor(t, "que se sepa que ya no miran", func() bool { return !r.e.rawOut.watching() })
}

// Lo que el móvil le quita a la exposición con poca luz lo devuelve el PC, poco a poco y
// sin tocar lo que haya puesto el usuario.
func TestExposureGain(t *testing.T) {
	r := newRig(t)
	p := &phone{}
	user := Adjust{Brightness: 1.2, Contrast: 1.1, Saturation: 0}
	if got := p.lit(user); got != user {
		t.Errorf("sin bajar la exposición no hay nada que devolver: %+v", got)
	}
	ev := -0.5
	r.e.onMessage(p, phoneMsg{T: "state", EV: &ev})
	last := 1.2
	for range 60 {
		a := p.lit(user)
		if a.Brightness < last || a.Brightness > last*1.05 || a.Contrast != 1.1 || a.Saturation != 0 {
			t.Fatalf("de %.3f a %+v", last, a)
		}
		last = a.Brightness
	}
	if want := 1.2 * evGain(ev); math.Abs(last-want) > 0.001 || math.Abs(evGain(ev)-1.19) > 0.01 {
		t.Errorf("brillo %.3f, quería %.3f", last, want)
	}
	for _, x := range []float64{0, 3, math.NaN()} {
		if evGain(x) != 1 {
			t.Errorf("con %v no hay que tocar nada", x)
		}
	}
	if g := evGain(math.Inf(-1)); g > 2 {
		t.Errorf("un móvil raro no puede quemar la imagen: %v", g)
	}
	// Los ajustes de un móvil que aún no ha dicho nada están a cero: siguen igual de color.
	p2 := &phone{gain: 1.4, gainTo: 1.4}
	if a := p2.lit(Adjust{}); fxSat(a) != 1 || a.Brightness != 1.4 {
		t.Errorf("ajustes vacíos: %+v", a)
	}
}
