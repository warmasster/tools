package qr

import (
	"fmt"
	"math"
	"math/rand"
	"os"
	"strconv"
	"strings"
	"testing"
	"time"
)

// testdata/muestras.txt son QR hechos con otro programa (rsc.io/qr): el tamaño y el texto
// en una línea y, en la siguiente, las casillas de cuatro en cuatro.
type sample struct {
	size int
	text string
	grid []bool
}

func samples(t *testing.T) []sample {
	t.Helper()
	b, err := os.ReadFile("testdata/muestras.txt")
	if err != nil {
		t.Fatal(err)
	}
	l := strings.Split(strings.TrimSpace(strings.ReplaceAll(string(b), "\r", "")), "\n")
	var out []sample
	for i := 0; i+1 < len(l); i += 2 {
		n, q, _ := strings.Cut(l[i], " ")
		var s sample
		s.size, _ = strconv.Atoi(n)
		if s.text, err = strconv.Unquote(q); err != nil {
			t.Fatal(err)
		}
		row := (s.size + 3) / 4
		for y := 0; y < s.size; y++ {
			for x := 0; x < s.size; x++ {
				v, _ := strconv.ParseUint(l[i+1][y*row+x/4:y*row+x/4+1], 16, 8)
				s.grid = append(s.grid, v>>(3-x%4)&1 == 1)
			}
		}
		out = append(out, s)
	}
	if len(out) < 5 {
		t.Fatal("faltan muestras")
	}
	return out
}

// screen es una pantalla con «texto» alrededor.
type screen struct {
	w, h int
	px   []byte
}

func newScreen(w, h int, paper, ink byte) *screen {
	s := &screen{w, h, make([]byte, w*h)}
	r := rand.New(rand.NewSource(7))
	for i := range s.px {
		s.px[i] = paper
		if i/w%18 < 9 && r.Intn(4) == 0 {
			s.px[i] = ink
		}
	}
	return s
}

// draw pone el QR con su margen, con las casillas de scale puntos (pueden no ser enteros,
// como con la pantalla al 125 o al 150 %) y los bordes suavizados.
func (s *screen) draw(q sample, ox, oy int, scale float64, paper, ink byte) {
	side := int(float64(q.size+8) * scale)
	for y := 0; y < side; y++ {
		for x := 0; x < side; x++ {
			dark := 0
			for i := 0; i < 16; i++ {
				mx := int((float64(x)+float64(i%4)/4+0.125)/scale) - 4
				my := int((float64(y)+float64(i/4)/4+0.125)/scale) - 4
				if mx >= 0 && my >= 0 && mx < q.size && my < q.size && q.grid[my*q.size+mx] {
					dark++
				}
			}
			s.px[(oy+y)*s.w+ox+x] = byte((int(paper)*(16-dark) + int(ink)*dark) / 16)
		}
	}
}

func TestScreen(t *testing.T) {
	for _, q := range samples(t) {
		for _, scale := range []float64{2, 2.5, 3, 3.75, 4, 6.25, 9.4, 14} {
			for _, c := range []struct {
				name                     string
				paper, ink, qpaper, qink byte
			}{{"normal", 250, 30, 255, 0}, {"invertido", 20, 210, 25, 235}, {"gris sobre gris", 250, 30, 245, 170}, {"en una página oscura", 24, 200, 255, 20}} {
				side := int(float64(q.size+8)*scale) + 160
				s := newScreen(side+90, side, c.paper, c.ink)
				s.draw(q, 101, 53, scale, c.qpaper, c.qink)
				if got := Decode(s.px, s.w, s.h); len(got) != 1 || got[0] != q.text {
					t.Errorf("lado %d, casillas de %v, %s: %q", q.size, scale, c.name, got)
				}
			}
		}
	}
}

func TestSeveralAndTurned(t *testing.T) {
	l := samples(t)
	s := newScreen(900, 700, 255, 40)
	s.draw(l[0], 20, 30, 4, 255, 0)
	s.draw(l[1], 400, 60, 5, 255, 0)
	s.draw(l[3], 500, 300, 5, 255, 0)
	if got := Decode(s.px, s.w, s.h); len(got) != 3 {
		t.Errorf("había 3: %q", got)
	}
	// Girado.
	for _, deg := range []float64{90, 180, 270, 6, -11} {
		one := newScreen(500, 500, 255, 255)
		one.draw(l[0], 130, 130, 5, 255, 0)
		r := newScreen(500, 500, 255, 255)
		c, sn := math.Cos(deg*math.Pi/180), math.Sin(deg*math.Pi/180)
		for y := 0; y < 500; y++ {
			for x := 0; x < 500; x++ {
				dx, dy := float64(x)-250, float64(y)-250
				ux, uy := int(math.Round(dx*c+dy*sn+250)), int(math.Round(-dx*sn+dy*c+250))
				if ux >= 0 && uy >= 0 && ux < 500 && uy < 500 {
					r.px[y*500+x] = one.px[uy*500+ux]
				}
			}
		}
		if got := Decode(r.px, 500, 500); len(got) != 1 || got[0] != l[0].text {
			t.Errorf("girado %v°: %q", deg, got)
		}
	}
}

// Con casillas estropeadas (un logo encima, una mancha) lo arregla; con demasiadas, dice
// que no en lugar de dar un texto que no es.
func TestDamaged(t *testing.T) {
	for _, q := range samples(t) {
		// El de lado 25 se hizo con la corrección más alta, y el de 37 con la media.
		blot := map[int]int{21: 4, 25: 6, 37: 7, 65: 12, 77: 9}[q.size]
		g := append([]bool(nil), q.grid...)
		at := q.size/2 - blot/2
		for y := at; y < at+blot; y++ {
			for x := at; x < at+blot; x++ {
				g[y*q.size+x] = true
			}
		}
		if s, err := decodeGrid(g, q.size); err != nil || s != q.text {
			t.Errorf("lado %d con un logo de %d: %q %v", q.size, blot, s, err)
		}
		for i := range g {
			if i%3 == 0 && !reserved(q.size, (q.size-17)/4)[i] {
				g[i] = !g[i]
			}
		}
		if s, err := decodeGrid(g, q.size); err == nil {
			t.Errorf("lado %d hecho polvo: se inventa %q", q.size, s)
		}
	}
}

func TestNothing(t *testing.T) {
	s := newScreen(1280, 720, 250, 20)
	if got := Decode(s.px, s.w, s.h); len(got) != 0 {
		t.Errorf("ve %q donde no hay nada", got)
	}
	if Decode(nil, 100, 100) != nil || Decode([]byte{1}, 1, 1) != nil {
		t.Error("con una imagen vacía")
	}
	r := rand.New(rand.NewSource(3))
	for i := 0; i < 300; i++ { // datos al azar: nada de cuelgues
		b := make([]byte, r.Intn(60))
		r.Read(b)
		text(b, 1+r.Intn(40))
	}
	for v := 1; v <= 40; v++ {
		n := 17 + 4*v
		g := make([]bool, n*n)
		for i := range g {
			g[i] = r.Intn(2) == 0
		}
		decodeGrid(g, n)
	}
}

// Los sitios de los cuadraditos y cuánto cabe en cada tamaño, comprobados con la norma.
func TestTables(t *testing.T) {
	for v, want := range map[int]string{1: "[]", 2: "[6 18]", 7: "[6 22 38]", 14: "[6 26 46 66]", 32: "[6 34 60 86 112 138]", 40: "[6 30 58 86 114 142 170]"} {
		if got := fmt.Sprint(alignments(v)); got != want {
			t.Errorf("versión %d: %s, y son %s", v, got, want)
		}
	}
	for v, want := range map[int]int{1: 26, 2: 44, 6: 172, 7: 196, 15: 655, 40: 3706} {
		n := 17 + 4*v
		if got := len(codewords(make([]bool, n*n), n, v, 0)); got != want {
			t.Errorf("versión %d: caben %d, y son %d", v, got, want)
		}
	}
}

// Una pantalla 4K llena de ruido (una foto, un juego, un vídeo) o de rayas no puede dejar la
// ventana esperando; y si en medio hay un QR, se encuentra igual.
func TestNoSeEternizaConRuido(t *testing.T) {
	const w, h = 3840, 2160
	r := rand.New(rand.NewSource(5))
	for name, f := range map[string]func(x, y int) byte{
		"ruido": func(_, _ int) byte { return byte(r.Intn(256)) },
		"rayas": func(x, _ int) byte { return []byte{0, 255, 0, 0, 0, 255, 0, 255, 255}[x%9] },
		"esquinas de QR por todas partes": func(x, y int) byte {
			cx, cy := x/2%9, y/2%9
			if cx > 6 || cy > 6 || max(cx-3, 3-cx, cy-3, 3-cy) == 2 {
				return 255
			}
			return 0
		},
	} {
		s := &screen{w, h, make([]byte, w*h)}
		for i := range s.px {
			s.px[i] = f(i%w, i/w)
		}
		start := time.Now()
		Decode(s.px, w, h)
		took := time.Since(start)
		t.Logf("%s: %v", name, took.Round(time.Millisecond))
		if took > maxTime+4*time.Second {
			t.Errorf("%s: tarda %v", name, took)
		}
	}
	q := samples(t)[0]
	s := &screen{w, h, make([]byte, w*h)}
	for i := range s.px {
		s.px[i] = byte(r.Intn(256))
	}
	s.draw(q, 1700, 900, 4, 255, 0)
	if got := Decode(s.px, w, h); len(got) != 1 || got[0] != q.text {
		t.Errorf("con ruido alrededor: %q", got)
	}
}
