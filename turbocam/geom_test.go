package main

import (
	"bytes"
	"encoding/json"
	"image"
	"math"
	"math/rand"
	"os/exec"
	"slices"
	"sync"
	"syscall"
	"testing"
)

// coords pinta en cada píxel dónde está: la luz lleva la x (o la y) y el color, las dos.
// Así, en la imagen que sale se lee de qué punto de la cámara viene cada píxel. Hasta
// 236 de lado, para que quepa en un byte.
func coords(w, h int, vertical bool) *image.YCbCr {
	m := newYUV(w, h)
	for y := range h {
		for x := range w {
			m.Y[y*m.YStride+x] = byte(8 + x)
			if vertical {
				m.Y[y*m.YStride+x] = byte(8 + y)
			}
		}
	}
	for y := range h / 2 {
		for x := range w / 2 {
			m.Cb[y*m.CStride+x] = byte(8 + 2*x)
			m.Cr[y*m.CStride+x] = byte(8 + 2*y)
		}
	}
	return m
}

func isBlack(m *image.YCbCr, x, y int) bool {
	c := y/2*m.CStride + x/2
	return m.Y[y*m.YStride+x] == blackY && m.Cb[c] == blackC && m.Cr[c] == blackC
}

// bars cuenta los píxeles negros de cada extremo de una línea de n.
func bars(n int, black func(i int) bool) (a, b int) {
	for a < n && black(a) {
		a++
	}
	for b < n && black(n-1-b) {
		b++
	}
	return
}

type viewCase struct {
	W       int      `json:"w"`
	H       int      `json:"h"`
	VW      int      `json:"vw"` // la cámara, ya derecha: lo que veía la página
	VH      int      `json:"vh"`
	Native  bool     `json:"native"`
	Adjust  Adjust   `json:"adjust"`
	Pts     [][2]int `json:"pts"`
	sw, sh  int      // lo que llega descomprimido
	rot     int
	middleX int // hasta dónde llegan en Pts la fila y la columna del centro
	middleY int
}

// phoneView pregunta al JavaScript del móvil qué punto de la cámara enseña cada píxel.
func phoneView(t *testing.T, cases []viewCase) [][]*[2]float64 {
	t.Helper()
	node, err := exec.LookPath("node")
	if err != nil {
		t.Skip("hace falta node para comparar con el JavaScript del móvil")
	}
	in, _ := json.Marshal(cases)
	cmd := exec.Command(node, "testdata/encuadre.mjs")
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	cmd.Stdin = bytes.NewReader(in)
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	b, err := cmd.Output()
	if err != nil {
		t.Fatalf("node: %v\n%s", err, stderr.String())
	}
	var out [][]*[2]float64
	if err := json.Unmarshal(b, &out); err != nil || len(out) != len(cases) {
		t.Fatalf("respuesta de node: %v (%d de %d)", err, len(out), len(cases))
	}
	return out
}

// TestViewFrameLikePhone: el PC encuadra igual que lo hacía el móvil (con su propio
// JavaScript), con todos los giros, espejos, zoom, encuadres y tamaños.
func TestViewFrameLikePhone(t *testing.T) {
	rnd := rand.New(rand.NewSource(1))
	pick := func(v ...float64) float64 { return v[rnd.Intn(len(v))] }
	even := func(lo, hi int) int { return (lo + rnd.Intn(hi-lo+1)) &^ 1 }
	cams := [][2]int{{160, 90}, {90, 160}, {160, 120}, {120, 160}, {234, 130}, {200, 200}}
	outs := [][2]int{{160, 90}, {90, 160}, {320, 180}, {80, 44}, {240, 134}, {100, 100}}
	var cases []viewCase
	for i := range 3000 {
		a := defaultAdjust()
		a.Rotate = 90 * rnd.Intn(4)
		a.Mirror = rnd.Intn(2) == 0
		a.Zoom = pick(1, 1, 1.05, 1.5, 2, 3.3, 5)
		a.PanX, a.PanY = pick(0, -1, 1, 2*rnd.Float64()-1), pick(0, -1, 1, 2*rnd.Float64()-1)
		if rnd.Intn(3) == 0 {
			a.Fit = "contain"
		}
		c := viewCase{Adjust: a, Native: rnd.Intn(4) == 0, rot: 90 * rnd.Intn(4)}
		cam, out := cams[rnd.Intn(len(cams))], outs[rnd.Intn(len(outs))]
		if i%3 == 0 { // y tamaños cualquiera
			cam, out = [2]int{even(16, 236), even(16, 236)}, [2]int{even(16, 400), even(16, 400)}
		}
		c.sw, c.sh, c.W, c.H = cam[0], cam[1], out[0], out[1]
		c.VW, c.VH = c.sw, c.sh
		if c.rot%180 != 0 {
			c.VW, c.VH = c.sh, c.sw
		}
		for x := range c.W {
			c.Pts = append(c.Pts, [2]int{x, c.H / 2})
		}
		c.middleX = len(c.Pts)
		for y := range c.H {
			c.Pts = append(c.Pts, [2]int{c.W / 2, y})
		}
		c.middleY = len(c.Pts)
		for range 60 {
			c.Pts = append(c.Pts, [2]int{rnd.Intn(c.W), rnd.Intn(c.H)})
		}
		cases = append(cases, c)
	}
	phone := phoneView(t, cases)
	var worst, worstC float64
	checked := 0
	for i, c := range cases {
		want := phone[i]
		if want == nil {
			t.Fatalf("caso %d: el móvil no pinta nada: %+v", i, c.Adjust)
		}
		mx := viewFrame(coords(c.sw, c.sh, false), c.rot, c.Adjust, !c.Native, c.W, c.H)
		my := viewFrame(coords(c.sw, c.sh, true), c.rot, c.Adjust, !c.Native, c.W, c.H)
		if mx.Rect != image.Rect(0, 0, c.W, c.H) {
			t.Fatalf("caso %d: sale de %v, quería %dx%d", i, mx.Rect, c.W, c.H)
		}
		// Bandas negras: del mismo ancho, ±1.
		check := func(what string, n int, got, js func(i int) bool) {
			a0, b0 := bars(n, got)
			a1, b1 := bars(n, js)
			if max(a0-a1, a1-a0, b0-b1, b1-b0) > 1 {
				t.Fatalf("caso %d (%dx%d rot %d → %dx%d, %+v): bandas %s de %d y %d, en el móvil %d y %d",
					i, c.sw, c.sh, c.rot, c.W, c.H, c.Adjust, what, a0, b0, a1, b1)
			}
		}
		check("a los lados", c.W, func(x int) bool { return isBlack(mx, x, c.H/2) }, func(x int) bool { return want[x] == nil })
		check("arriba y abajo", c.H, func(y int) bool { return isBlack(mx, c.W/2, y) }, func(y int) bool { return want[c.middleX+y] == nil })
		// Se admite un píxel, de la salida o de la cámara: el que más abulte.
		rw, rh := float64(c.VW), float64(c.VH)
		if c.Adjust.Rotate%180 != 0 {
			rw, rh = rh, rw
		}
		s := max(float64(c.W)/rw, float64(c.H)/rh)
		if c.Adjust.Fit == "contain" {
			s = min(float64(c.W)/rw, float64(c.H)/rh)
		}
		if !c.Native {
			s *= c.Adjust.Zoom
		}
		tol := max(1, 1/s)
		for k, p := range c.Pts {
			if want[k] == nil || isBlack(mx, p[0], p[1]) {
				continue
			}
			// De la cámara derecha a lo que llega sin girar.
			x, y := want[k][0], want[k][1]
			switch c.rot {
			case 90:
				x, y = y, float64(c.sh)-x
			case 180:
				x, y = float64(c.sw)-x, float64(c.sh)-y
			case 270:
				x, y = float64(c.sw)-y, x
			}
			at, co := p[1]*mx.YStride+p[0], p[1]/2*mx.CStride+p[0]/2
			// En los bordes, el centro del primer píxel es lo más que se puede leer.
			lim := func(v, half, size float64) float64 { return clampTo(v, half, size-half) }
			ex := math.Abs(float64(mx.Y[at]) - 8 + 0.5 - lim(x, 0.5, float64(c.sw)))
			ey := math.Abs(float64(my.Y[at]) - 8 + 0.5 - lim(y, 0.5, float64(c.sh)))
			worst = max(worst, max(ex, ey)/tol)
			checked++
			if max(ex, ey) > tol+0.75 { // 0,5 del redondeo del byte y 0,25 del ancho entero de drawImage
				t.Fatalf("caso %d (%dx%d rot %d → %dx%d nativo %v, %+v): en %v se ve la cámara en %d,%d y el móvil enseñaba %.1f,%.1f",
					i, c.sw, c.sh, c.rot, c.W, c.H, c.Native, c.Adjust, p, mx.Y[at]-8, my.Y[at]-8, x, y)
			}
			// El color, en el centro de su bloque de 2x2 (el punto está a ±0,5 píxeles).
			cx := math.Abs(float64(mx.Cb[co]) - 8 + 1 - lim(x, 1, float64(c.sw)))
			cy := math.Abs(float64(mx.Cr[co]) - 8 + 1 - lim(y, 1, float64(c.sh)))
			worstC = max(worstC, max(cx, cy)/tol)
			if max(cx, cy) > 2*tol+1 {
				t.Fatalf("caso %d (%dx%d rot %d → %dx%d, %+v): en %v el color viene de %d,%d y el móvil enseñaba %.1f,%.1f",
					i, c.sw, c.sh, c.rot, c.W, c.H, c.Adjust, p, mx.Cb[co]-8, mx.Cr[co]-8, x, y)
			}
		}
	}
	t.Logf("%d puntos; lo peor, %.2f píxeles en la luz y %.2f en el color", checked, worst, worstC)
	if checked < 200000 {
		t.Fatalf("solo se han comparado %d puntos", checked)
	}
}

// TestViewFrameUntouched: sin nada que hacer sale la misma imagen, sin copiar.
func TestViewFrameUntouched(t *testing.T) {
	src := coords(160, 90, false)
	if viewFrame(src, 0, defaultAdjust(), true, 160, 90) != src {
		t.Error("sin retoques tiene que devolver la misma imagen")
	}
	back := defaultAdjust()
	back.Rotate = 270 // el usuario deshace el giro de la cámara
	if viewFrame(src, 90, back, true, 160, 90) != src {
		t.Error("90 + 270 es no girar")
	}
	// En los demás casos la que entra no se toca: puede estar leyéndola alguien.
	keep := coords(160, 90, false)
	for _, f := range []func(a *Adjust){
		func(a *Adjust) { a.Mirror = true }, func(a *Adjust) { a.Rotate = 90 }, func(a *Adjust) { a.Rotate = 180 },
		func(a *Adjust) { a.Zoom = 2 }, func(a *Adjust) { a.Brightness = 1.2 },
	} {
		a := defaultAdjust()
		f(&a)
		out := viewFrame(src, 0, a, true, 160, 90)
		if out == src || !bytes.Equal(src.Y, keep.Y) || !bytes.Equal(src.Cb, keep.Cb) || !bytes.Equal(src.Cr, keep.Cr) {
			t.Errorf("%+v ha tocado la imagen de entrada", a)
		}
	}
}

// TestViewFrameExact: a tamaño real, girar y reflejar son copias exactas.
func TestViewFrameExact(t *testing.T) {
	rnd := rand.New(rand.NewSource(3))
	src := newYUV(70, 46) // no es múltiplo de 8: también los bordes de los bloques
	rnd.Read(src.Y)
	rnd.Read(src.Cb)
	rnd.Read(src.Cr)
	for rot := 0; rot < 360; rot += 90 {
		for _, mirror := range []bool{false, true} {
			a := defaultAdjust()
			a.Mirror = mirror
			w, h := 70, 46
			if rot%180 != 0 {
				w, h = h, w
			}
			got := viewFrame(src, rot, a, true, w, h)
			same := func(name string, dst []byte, ds int, from []byte, fs, w, h int) {
				for y := range h {
					for x := range w {
						u := x
						if mirror {
							u = w - 1 - x
						}
						sx, sy := u, y
						switch rot {
						case 90:
							sx, sy = y, w-1-u
						case 180:
							sx, sy = w-1-u, h-1-y
						case 270:
							sx, sy = h-1-y, u
						}
						if dst[y*ds+x] != from[sy*fs+sx] {
							t.Fatalf("giro %d espejo %v, %s en %d,%d", rot, mirror, name, x, y)
						}
					}
				}
			}
			same("Y", got.Y, got.YStride, src.Y, src.YStride, w, h)
			same("Cb", got.Cb, got.CStride, src.Cb, src.CStride, w/2, h/2)
			same("Cr", got.Cr, got.CStride, src.Cr, src.CStride, w/2, h/2)
		}
	}
}

// TestViewFrameColor: el color se retoca como en applyFX y las bandas siguen negras.
func TestViewFrameColor(t *testing.T) {
	src := solid(160, 120, 100, 90, 170)
	a := defaultAdjust()
	a.Fit, a.Brightness, a.Contrast, a.Saturation = "contain", 1.3, 0.6, 1.5
	got := viewFrame(src, 0, a, true, 160, 90)
	want := solid(160, 120, 100, 90, 170)
	applyFX(want, a)
	c := 22*got.CStride + 40
	if got.Y[45*got.YStride+80] != want.Y[0] || got.Cb[c] != want.Cb[0] || got.Cr[c] != want.Cr[0] || want.Y[0] == 100 {
		t.Errorf("color: %d %d %d, quería %d %d %d", got.Y[45*got.YStride+80], got.Cb[c], got.Cr[c], want.Y[0], want.Cb[0], want.Cr[0])
	}
	if !isBlack(got, 2, 45) || !isBlack(got, 157, 45) {
		t.Error("las bandas tienen que seguir negras")
	}
	a = defaultAdjust()
	a.Saturation = 0 // blanco y negro
	if got = viewFrame(src, 0, a, true, 160, 120); got.Cb[0] != 128 || got.Cr[0] != 128 || got.Y[0] != 100 {
		t.Errorf("sin color: %d %d %d", got.Y[0], got.Cb[0], got.Cr[0])
	}
}

// TestViewFrameShrink: al reducir mucho, un dibujo muy fino da su gris medio y no un
// dibujo inventado (muaré).
func TestViewFrameShrink(t *testing.T) {
	src := newYUV(1920, 1080)
	for y := range 1080 {
		for x := range 1920 {
			src.Y[y*src.YStride+x] = byte(40 + 170*((x+y)&1))
		}
	}
	for _, sz := range [][2]int{{640, 360}, {480, 270}, {320, 180}, {854, 480}} {
		m := viewFrame(src, 0, defaultAdjust(), true, sz[0], sz[1])
		if lo, hi := slices.Min(m.Y), slices.Max(m.Y); lo < 115 || hi > 135 {
			t.Errorf("a %v salen luces de %d a %d, quería el gris medio (125)", sz, lo, hi)
		}
	}
}

// TestViewFrameRandom: ajustes y tamaños al azar, también sin sentido. No se sale nunca
// de los planos y no deja huecos sin pintar.
func TestViewFrameRandom(t *testing.T) {
	rnd := rand.New(rand.NewSource(5))
	n := 4000
	if testing.Short() {
		n = 1500
	}
	wild := []float64{0, -1, 1, 5, 1e-9, 1e9, -1e9, math.Inf(1), math.Inf(-1), math.NaN()}
	for i := range n {
		sw, sh := 2*(1+rnd.Intn(150)), 2*(1+rnd.Intn(150))
		src := solid(sw, sh, 100, 90, 170)
		num := func(lo, hi float64) float64 {
			if rnd.Intn(12) == 0 {
				return wild[rnd.Intn(len(wild))]
			}
			return lo + rnd.Float64()*(hi-lo)
		}
		a := Adjust{Zoom: num(1, 5), PanX: num(-1, 1), PanY: num(-1, 1), Rotate: rnd.Intn(900) - 450, Mirror: rnd.Intn(2) == 0, Fit: "cover"}
		if rnd.Intn(2) == 0 {
			a.Fit = "contain"
		}
		w, h := rnd.Intn(300), rnd.Intn(300)
		m := viewFrame(src, rnd.Intn(900)-450, a, rnd.Intn(2) == 0, w, h)
		if m.Rect.Dx()&1 != 0 || m.Rect.Dy()&1 != 0 || m.Rect.Dx() != max(w&^1, 2) || m.Rect.Dy() != max(h&^1, 2) {
			t.Fatalf("caso %d: sale de %v, quería %dx%d", i, m.Rect, w, h)
		}
		for k, v := range m.Y {
			if v != 100 && v != blackY {
				t.Fatalf("caso %d (%dx%d → %dx%d, %+v): en %d queda %d", i, sw, sh, w, h, a, k, v)
			}
		}
		for k, v := range m.Cb {
			if v != 90 && v != blackC || m.Cr[k] != 170 && m.Cr[k] != blackC {
				t.Fatalf("caso %d (%dx%d → %dx%d, %+v): en %d queda el color %d %d", i, sw, sh, w, h, a, k, v, m.Cr[k])
			}
		}
	}
}

// TestViewFrameParallel: varios móviles a la vez, cada uno con lo suyo, no se mezclan
// (los búferes de paso se reutilizan).
func TestViewFrameParallel(t *testing.T) {
	src := coords(160, 90, false)
	var wg sync.WaitGroup
	for k := range 8 {
		a := defaultAdjust()
		a.Zoom, a.Rotate, a.Mirror = 1+float64(k)/3, 90*k%360, k&4 != 0
		w, h := 100+20*k, 200-20*k
		want := viewFrame(src, 0, a, true, w, h)
		wg.Go(func() {
			for range 200 {
				got := viewFrame(src, 0, a, true, w, h)
				if !bytes.Equal(got.Y, want.Y) || !bytes.Equal(got.Cb, want.Cb) || !bytes.Equal(got.Cr, want.Cr) {
					t.Errorf("%+v: sale otra imagen", a)
					return
				}
			}
		})
	}
	wg.Wait()
}

// BenchmarkViewFrame: lo que cuesta cada caso, en un hilo.
func BenchmarkViewFrame(b *testing.B) {
	for _, c := range []struct {
		name   string
		sw, sh int
		rot    int
		w, h   int
		set    func(a *Adjust)
	}{
		{"720 igual", 1280, 720, 0, 1280, 720, nil},
		{"720 espejo", 1280, 720, 0, 1280, 720, func(a *Adjust) { a.Mirror = true }},
		{"720 color", 1280, 720, 0, 1280, 720, func(a *Adjust) { a.Brightness = 1.1 }},
		{"720 giro 180", 1280, 720, 180, 1280, 720, nil},
		{"720 zoom 1,3", 1280, 720, 0, 1280, 720, func(a *Adjust) { a.Zoom = 1.3 }},
		{"720 zoom, espejo y color", 1280, 720, 0, 1280, 720, func(a *Adjust) { a.Zoom, a.Mirror, a.Brightness = 1.3, true, 1.1 }},
		{"4a3 960x720 a 720", 960, 720, 0, 1280, 720, nil},
		{"360 a 720", 640, 360, 0, 1280, 720, nil},
		{"1080 a 720", 1920, 1080, 0, 1280, 720, nil},
		{"1080 a 360", 1920, 1080, 0, 640, 360, nil},
		{"vertical girado a 720", 1280, 720, 90, 1280, 720, nil},
		{"vertical girado, entero", 1280, 720, 90, 1280, 720, func(a *Adjust) { a.Fit = "contain" }},
		{"giro 90 a 720x1280", 1280, 720, 90, 720, 1280, nil},
		{"720 a 1080", 1280, 720, 0, 1920, 1080, nil},
	} {
		b.Run(c.name, func(b *testing.B) {
			src := newYUV(c.sw, c.sh)
			rand.New(rand.NewSource(1)).Read(src.Y)
			a := defaultAdjust()
			if c.set != nil {
				c.set(&a)
			}
			b.ReportAllocs()
			for b.Loop() {
				viewFrame(src, c.rot, a, true, c.w, c.h)
			}
		})
	}
}
