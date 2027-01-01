package docs

// Cuánto se nota un cambio en una imagen. Se compara el resultado con el original tal
// como se ven en una pantalla: por trocitos, dando más peso a donde hay algo que mirar.
// Así una captura con letras no saca buena nota solo por tener mucho fondo liso.

import (
	"image"
	"math"
	"runtime"
	"slices"
	"sync/atomic"
)

// Look dice en llano cómo queda algo frente al original.
type Look int

const (
	LookExact  Look = iota // no se ha perdido nada
	LookSame               // se ve igual
	LookAlmost             // casi igual
	LookWorse              // se nota
	LookBad                // se nota mucho
)

// lookOf traduce una nota (0 a 1) a palabras. Los límites salen de comparar fotos y
// capturas a distintas calidades (ver TestNotas).
func lookOf(score float64) Look {
	switch {
	case score >= 0.98:
		return LookSame
	case score >= 0.95:
		return LookAlmost
	case score >= 0.88:
		return LookWorse
	}
	return LookBad
}

// viewSide es el lado mayor al que se comparan: lo que cabe en una pantalla grande.
const viewSide = 2048

// hilos limita cuántos se usan a la vez (0 = todos los que haya).
var hilos atomic.Int32

// SetThreads limita los hilos de todo el paquete: lo que se calcula por detrás, sin que
// nadie lo haya pedido aún, no se come el PC. 0 = sin límite.
func SetThreads(n int) { hilos.Store(int32(n)) }

func workers() int {
	w := runtime.GOMAXPROCS(0)
	if n := int(hilos.Load()); n > 0 {
		w = min(w, n)
	}
	return max(w, 1)
}

// viewPlanes es una imagen preparada para comparar: brillo a tamaño de pantalla y color a la mitad.
type viewPlanes struct {
	w, h   int
	y      []uint8
	cw, ch int
	cb, cr []uint8 // nil en blanco y negro
	small  *viewPlanes
}

// planesAt prepara img a w × h.
func planesAt(img image.Image, w, h int) *viewPlanes {
	img = resizeImage(img, w, h)
	v := &viewPlanes{w: w, h: h, cw: (w + 1) / 2, ch: (h + 1) / 2, y: make([]uint8, w*h)}
	switch m := img.(type) {
	case *image.Gray:
		for y := range h {
			copy(v.y[y*w:(y+1)*w], m.Pix[y*m.Stride:])
		}
		return v
	case *image.YCbCr:
		for y := range h {
			copy(v.y[y*w:(y+1)*w], m.Y[y*m.YStride:])
		}
		cw, ch := chromaSize(m)
		v.cb = make([]uint8, v.cw*v.ch)
		v.cr = make([]uint8, v.cw*v.ch)
		for y := range v.ch {
			sy := min(y*ch/v.ch, ch-1)
			for x := range v.cw {
				o := sy*m.CStride + min(x*cw/v.cw, cw-1)
				v.cb[y*v.cw+x], v.cr[y*v.cw+x] = m.Cb[o], m.Cr[o]
			}
		}
		return v
	}
	// Lo transparente se ve sobre blanco (lo normal en un chat o una web).
	m := toNRGBA(flatten(toNRGBA(img)))
	v.cb = make([]uint8, v.cw*v.ch)
	v.cr = make([]uint8, v.cw*v.ch)
	parallel(v.ch, func(lo, hi int) {
		for cy := lo; cy < hi; cy++ {
			for cx := range v.cw {
				var r, g, b, n int
				for y := cy * 2; y < min(cy*2+2, h); y++ {
					for x := cx * 2; x < min(cx*2+2, w); x++ {
						o := y*m.Stride + x*4
						pr, pg, pb := int(m.Pix[o]), int(m.Pix[o+1]), int(m.Pix[o+2])
						v.y[y*w+x] = uint8((299*pr + 587*pg + 114*pb + 500) / 1000)
						r, g, b, n = r+pr, g+pg, b+pb, n+1
					}
				}
				if n == 0 {
					continue
				}
				o := cy*v.cw + cx
				v.cb[o] = clampU8((-169*r-331*g+500*b)/n/1000 + 128)
				v.cr[o] = clampU8((500*r-419*g-81*b)/n/1000 + 128)
			}
		}
	})
	return v
}

func clampU8(v int) uint8 { return uint8(min(max(v, 0), 255)) }

// similar da una nota de 0 a 1 a lo que se parecen a (el original) y b. Se mira de cerca y
// a la mitad de tamaño: el puntillo de una imagen de pocos colores se funde con la
// distancia, y una letra borrosa no.
func similar(a, b *viewPlanes) float64 {
	if a.w != b.w || a.h != b.h {
		return 0
	}
	s := structure(a, b)
	if a.w >= 64 && a.h >= 64 {
		s = (s + structure(a.half(), b.half())) / 2
	}
	return min(max(s-colorLoss(a, b), 0), 1)
}

// half es la misma imagen a la mitad (solo el brillo).
func (v *viewPlanes) half() *viewPlanes {
	if v.small != nil {
		return v.small
	}
	h := &viewPlanes{w: v.w / 2, h: v.h / 2, y: make([]uint8, (v.w/2)*(v.h/2))}
	parallel(h.h, func(lo, hi int) {
		for y := lo; y < hi; y++ {
			p, q := v.y[y*2*v.w:], v.y[(y*2+1)*v.w:]
			for x := range h.w {
				h.y[y*h.w+x] = uint8((int(p[x*2]) + int(p[x*2+1]) + int(q[x*2]) + int(q[x*2+1]) + 2) / 4)
			}
		}
	})
	v.small = h
	return h
}

// structure compara el dibujo (bordes, letras, textura) trocito a trocito.
func structure(a, b *viewPlanes) float64 {
	const win, step = 8, 4
	w, h := a.w, a.h
	if w < win || h < win {
		return similarTiny(a, b)
	}
	rows := (h-win)/step + 1
	cols := (w-win)/step + 1
	type acc struct {
		sum, weight float64
		low         []float64 // notas de los trocitos con algo dentro
	}
	parts := make([]acc, rows)
	parallel(rows, func(lo, hi int) {
		for r := lo; r < hi; r++ {
			ac := &parts[r]
			for c := range cols {
				var sa, sb, saa, sbb, sab int
				for y := r * step; y < r*step+win; y++ {
					pa := a.y[y*w+c*step : y*w+c*step+win]
					pb := b.y[y*w+c*step : y*w+c*step+win]
					for i, va := range pa {
						x, z := int(va), int(pb[i])
						sa, sb = sa+x, sb+z
						saa, sbb, sab = saa+x*x, sbb+z*z, sab+x*z
					}
				}
				const n = win * win
				ma, mb := float64(sa)/n, float64(sb)/n
				va := float64(saa)/n - ma*ma
				vb := float64(sbb)/n - mb*mb
				cov := float64(sab)/n - ma*mb
				const c1, c2 = 6.5025, 58.5225
				s := (2*ma*mb + c1) * (2*cov + c2) / ((ma*ma + mb*mb + c1) * (va + vb + c2))
				// Lo liso cuenta poco; los bordes y las letras, mucho.
				wt := 0.03 + math.Log2(1+(va+vb)/40)
				ac.sum += s * wt
				ac.weight += wt
				if va+vb > 20 {
					ac.low = append(ac.low, s)
				}
			}
		}
	})
	var sum, weight float64
	var low []float64
	for _, p := range parts {
		sum += p.sum
		weight += p.weight
		low = append(low, p.low...)
	}
	mean := sum / weight
	// Lo peor también cuenta: una esquina destrozada se ve aunque el resto esté perfecto.
	worst := mean
	if n := len(low) / 20; n > 0 {
		slices.Sort(low)
		var t float64
		for _, v := range low[:n] {
			t += v
		}
		worst = t / float64(n)
	}
	return 0.8*mean + 0.2*max(worst, 0)
}

func similarTiny(a, b *viewPlanes) float64 {
	var d float64
	for i, v := range a.y {
		d += math.Abs(float64(v) - float64(b.y[i]))
	}
	return max(1-d/float64(max(len(a.y), 1))/64, 0)
}

// colorLoss es cuánto se han ido los colores (0 = nada).
func colorLoss(a, b *viewPlanes) float64 {
	if a.cb == nil && b.cb == nil {
		return 0
	}
	at := func(p []uint8, i int) int {
		if p == nil {
			return 128
		}
		return int(p[i])
	}
	const blk = 4
	rows := (a.ch + blk - 1) / blk
	sums := make([]float64, rows)
	counts := make([]int, rows)
	parallel(rows, func(lo, hi int) {
		for r := lo; r < hi; r++ {
			for x0 := 0; x0 < a.cw; x0 += blk {
				var db, dr, n int
				for y := r * blk; y < min(r*blk+blk, a.ch); y++ {
					for x := x0; x < min(x0+blk, a.cw); x++ {
						i := y*a.cw + x
						db += at(a.cb, i) - at(b.cb, i)
						dr += at(a.cr, i) - at(b.cr, i)
						n++
					}
				}
				sums[r] += math.Hypot(float64(db), float64(dr)) / float64(n)
				counts[r]++
			}
		}
	})
	var s float64
	n := 0
	for i := range sums {
		s += sums[i]
		n += counts[i]
	}
	return max(s/float64(max(n, 1))-0.8, 0) * 0.012
}

// sharpGraphic dice si la imagen es más un dibujo o una captura (letras, líneas) que una
// foto: ahí el JPG con el color a media resolución ensucia los bordes.
func sharpGraphic(v *viewPlanes) bool {
	if v.w < 32 || v.h < 32 {
		return true
	}
	flat, hard, n := 0, 0, 0
	for y := 1; y < v.h-1; y += 3 {
		for x := 1; x < v.w-1; x += 3 {
			i := y*v.w + x
			c := int(v.y[i])
			d := max(abs(c-int(v.y[i-1])), abs(c-int(v.y[i+1])), abs(c-int(v.y[i-v.w])), abs(c-int(v.y[i+v.w])))
			n++
			if d <= 1 {
				flat++
			} else if d >= 48 {
				hard++
			}
		}
	}
	return flat*100 >= n*45 && hard*400 >= n
}
