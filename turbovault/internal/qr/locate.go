package qr

import (
	"math"
	"sort"
)

// finder es uno de los tres cuadrados grandes de las esquinas: su centro y lo que mide
// una casilla.
type finder struct {
	x, y, module float64
	hits         int
}

// ratio dice si cinco tramos seguidos (oscuro, claro, oscuro, claro, oscuro) guardan la
// proporción 1:1:3:1:1 de los cuadrados de las esquinas.
func ratio(r [5]int) bool {
	total := 0
	for _, n := range r {
		if n == 0 {
			return false
		}
		total += n
	}
	if total < 7 {
		return false
	}
	m := float64(total) / 7
	tol := m*0.5 + 0.35
	near := func(n int, want float64) bool { return math.Abs(float64(n)-want*m) <= tol*math.Max(1, want*0.7) }
	return near(r[0], 1) && near(r[1], 1) && near(r[2], 3) && near(r[3], 1) && near(r[4], 1)
}

func center(end int, r [5]int) float64 {
	return float64(end-r[4]-r[3]) - float64(r[2])/2
}

// cross mide los cinco tramos que pasan por (x, y) en la dirección (dx, dy) y devuelve
// dónde cae el centro y cuánto miden en total.
func (b *bitmap) cross(x, y, dx, dy, limit int) (float64, int, bool) {
	var r [5]int
	at := func(i int) bool { return b.dark(x+dx*i, y+dy*i) }
	inside := func(i int) bool {
		px, py := x+dx*i, y+dy*i
		return px >= 0 && py >= 0 && px < b.w && py < b.h
	}
	if !at(0) {
		return 0, 0, false
	}
	// El tramo del medio también tiene tope: con una raya larguísima se iría el tiempo en
	// recorrerla una y otra vez.
	i := 0
	for ; inside(i) && at(i) && r[2] <= 2*limit; i-- {
		r[2]++
	}
	for ; inside(i) && !at(i) && r[1] <= limit; i-- {
		r[1]++
	}
	for ; inside(i) && at(i) && r[0] <= limit; i-- {
		r[0]++
	}
	i = 1
	for ; inside(i) && at(i) && r[2] <= 2*limit; i++ {
		r[2]++
	}
	for ; inside(i) && !at(i) && r[3] <= limit; i++ {
		r[3]++
	}
	for ; inside(i) && at(i) && r[4] <= limit; i++ {
		r[4]++
	}
	if !ratio(r) {
		return 0, 0, false
	}
	total := 0
	for _, n := range r {
		total += n
	}
	return float64(x*dx+y*dy) + center(i, r), total, true
}

// spots son las esquinas encontradas, apuntadas también por zonas: en una pantalla con una
// foto o con ruido salen miles, y mirarlas todas para cada una tardaba minutos.
type spots struct {
	all  []finder
	cols int
	zone [][]int32
}

const zoneSide = 32

func newSpots(w, h int) *spots {
	cols := w/zoneSide + 1
	return &spots{cols: cols, zone: make([][]int32, cols*(h/zoneSide+1))}
}

// near son las que pueden estar cerca de (x, y), en el orden en que se encontraron.
func (s *spots) near(x, y float64) []int32 {
	if z := int(y)/zoneSide*s.cols + int(x)/zoneSide; x >= 0 && y >= 0 && z < len(s.zone) {
		return s.zone[z]
	}
	return nil
}

func (s *spots) add(f finder) {
	n, r := int32(len(s.all)), f.module*2+1
	s.all = append(s.all, f)
	for zy := max(0, int(f.y-r)/zoneSide); zy <= int(f.y+r)/zoneSide && zy*s.cols < len(s.zone); zy++ {
		for zx := max(0, int(f.x-r)/zoneSide); zx <= int(f.x+r)/zoneSide && zx < s.cols; zx++ {
			s.zone[zy*s.cols+zx] = append(s.zone[zy*s.cols+zx], n)
		}
	}
}

// finders recorre la imagen fila a fila buscando esquinas de QR.
func (b *bitmap) finders() []finder {
	out := newSpots(b.w, b.h)
	for y := 0; y < b.h; y++ {
		var r [5]int // los últimos cinco tramos; el último es el que se está midiendo
		n := 0
		prev := false
		for x := 0; x <= b.w; x++ {
			d := x < b.w && b.dark(x, y)
			if d == prev && x < b.w {
				n++
				continue
			}
			if x > 0 || d {
				r[0], r[1], r[2], r[3], r[4] = r[1], r[2], r[3], r[4], n
				if prev && ratio(r) {
					b.addFinder(out, x, y, r)
				}
			}
			n, prev = 1, d
		}
	}
	// Un cuadrado de verdad sale en varias filas.
	keep := out.all[:0]
	for _, f := range out.all {
		if f.hits >= 2 {
			keep = append(keep, f)
		}
	}
	sort.SliceStable(keep, func(i, j int) bool { return keep[i].hits > keep[j].hits })
	if len(keep) > maxFinders {
		keep = keep[:maxFinders]
	}
	return keep
}

func (b *bitmap) addFinder(out *spots, end, y int, r [5]int) {
	total := r[0] + r[1] + r[2] + r[3] + r[4]
	cx := center(end, r)
	// Si ya se conoce el de esta zona, no hace falta volver a medirlo entero.
	for _, i := range out.near(cx, float64(y)) {
		f := &out.all[i]
		if math.Abs(f.x-cx) <= f.module && math.Abs(f.y-float64(y)-0.5) <= f.module*2 {
			f.hits++
			return
		}
	}
	cy, th, ok := b.cross(int(cx), y, 0, 1, total)
	if !ok || th*5 < total*3 || total*5 < th*3 {
		return
	}
	cx, tw, ok := b.cross(int(cx), int(cy), 1, 0, total)
	if !ok {
		return
	}
	f := finder{x: cx, y: cy, module: float64(tw+th) / 14, hits: 1}
	for _, i := range out.near(f.x, f.y) {
		g := &out.all[i]
		if math.Hypot(g.x-f.x, g.y-f.y) <= g.module*2 {
			g.hits++
			return
		}
	}
	out.add(f)
}

type triple struct {
	i, j, k int // esquina de arriba a la izquierda, arriba a la derecha y abajo
	bad     float64
}

// triples junta las esquinas de tres en tres: iguales de grandes y en escuadra. Las que
// mejor encajan, primero.
func triples(f []finder) []triple {
	var out []triple
	for i := range f {
		for j := range f {
			if j == i || !alike(f[i], f[j]) {
				continue
			}
			ax, ay := f[j].x-f[i].x, f[j].y-f[i].y
			a := math.Hypot(ax, ay)
			if a < f[i].module*12 { // en el más pequeño están a 14 casillas
				continue
			}
			for k := range f {
				if k == i || k == j || !alike(f[i], f[k]) {
					continue
				}
				bx, by := f[k].x-f[i].x, f[k].y-f[i].y
				if ax*by-ay*bx <= 0 { // en este orden giran como las agujas del reloj
					continue
				}
				c := math.Hypot(bx, by)
				skew := math.Abs(a-c) / math.Max(a, c)
				corner := math.Abs(ax*bx+ay*by) / (a * c)
				if skew > 0.25 || corner > 0.25 {
					continue
				}
				out = append(out, triple{i, j, k, skew + corner + a/(f[i].module*2000)})
			}
		}
	}
	sort.SliceStable(out, func(x, y int) bool { return out[x].bad < out[y].bad })
	if len(out) > 4000 {
		out = out[:4000]
	}
	return out
}

func alike(a, b finder) bool {
	return math.Abs(a.module-b.module) <= 0.35*math.Max(a.module, b.module)
}

// transform pasa de casillas del QR a puntos de la imagen.
type transform [9]float64

func (t *transform) at(x, y float64) (float64, float64) {
	d := t[6]*x + t[7]*y + t[8]
	return (t[0]*x + t[1]*y + t[2]) / d, (t[3]*x + t[4]*y + t[5]) / d
}

// fit calcula la que lleva cuatro casillas a cuatro puntos (vale también para una foto
// algo torcida). ok es falso si los puntos no sirven.
func fit(from, to [4][2]float64) (t transform, ok bool) {
	// Ocho ecuaciones con ocho incógnitas, resueltas por eliminación.
	var m [8][9]float64
	for i := 0; i < 4; i++ {
		x, y, u, v := from[i][0], from[i][1], to[i][0], to[i][1]
		m[2*i] = [9]float64{x, y, 1, 0, 0, 0, -u * x, -u * y, u}
		m[2*i+1] = [9]float64{0, 0, 0, x, y, 1, -v * x, -v * y, v}
	}
	for c := 0; c < 8; c++ {
		p := c
		for r := c + 1; r < 8; r++ {
			if math.Abs(m[r][c]) > math.Abs(m[p][c]) {
				p = r
			}
		}
		if math.Abs(m[p][c]) < 1e-9 {
			return t, false
		}
		m[c], m[p] = m[p], m[c]
		for r := 0; r < 8; r++ {
			if r == c {
				continue
			}
			k := m[r][c] / m[c][c]
			for i := c; i < 9; i++ {
				m[r][i] -= k * m[c][i]
			}
		}
	}
	for i := 0; i < 8; i++ {
		t[i] = m[i][8] / m[i][i]
	}
	t[8] = 1
	return t, true
}

// readAt lee el QR que tiene esas tres esquinas. Con slanted se prueba también como si la
// foto estuviera hecha de lado (cuesta más).
func (b *bitmap) readAt(tl, tr, bl finder, slanted bool) (string, bool) {
	module := (tl.module + tr.module + bl.module) / 3
	side := (math.Hypot(tr.x-tl.x, tr.y-tl.y) + math.Hypot(bl.x-tl.x, bl.y-tl.y)) / 2
	version := int(math.Round((side/module - 10) / 4)) // de centro a centro hay tamaño−7
	for _, v := range []int{version, version - 1, version + 1, version + 2, version - 2} {
		if v < 1 || v > 40 {
			continue
		}
		size := 17 + 4*v
		n := float64(size)
		corners := [4][2]float64{{3.5, 3.5}, {n - 3.5, 3.5}, {3.5, n - 3.5}, {n - 3.5, n - 3.5}}
		last := [2]float64{tr.x + bl.x - tl.x, tr.y + bl.y - tl.y} // la esquina que no tiene cuadrado
		points := [4][2]float64{{tl.x, tl.y}, {tr.x, tr.y}, {bl.x, bl.y}, last}
		t, ok := fit(corners, points)
		if !ok {
			continue
		}
		straight := b.timing(&t, size)
		if !straight && !slanted {
			continue
		}
		if v >= 2 {
			// Con el cuadradito de abajo a la derecha se corrige si está algo torcido.
			if ax, ay, ok := b.alignment(&t, n-6.5, module); ok {
				c2, p2 := corners, points
				c2[3], p2[3] = [2]float64{n - 6.5, n - 6.5}, [2]float64{ax, ay}
				if t2, ok := fit(c2, p2); ok && b.timing(&t2, size) {
					if s, err := decodeGrid(b.sample(&t2, size), size); err == nil {
						return s, true
					}
				}
			}
		}
		if !straight {
			continue
		}
		if s, err := decodeGrid(b.sample(&t, size), size); err == nil {
			return s, true
		}
	}
	return "", false
}

// timing comprueba la fila y la columna de casillas alternas que unen las esquinas: si no
// cuadran, ni es un QR de ese tamaño ni merece la pena seguir.
func (b *bitmap) timing(t *transform, size int) bool {
	bad := 0
	for i := 8; i < size-8; i++ {
		want := i%2 == 0
		x, y := t.at(float64(i)+0.5, 6.5)
		if b.dark(int(math.Floor(x)), int(math.Floor(y))) != want {
			bad++
		}
		x, y = t.at(6.5, float64(i)+0.5)
		if b.dark(int(math.Floor(x)), int(math.Floor(y))) != want {
			bad++
		}
	}
	return bad*4 <= (size-16)*2
}

// alignment busca cerca de su sitio el cuadradito de alineación: una casilla oscura,
// rodeada de claras y otra vuelta de oscuras.
func (b *bitmap) alignment(t *transform, pos, module float64) (float64, float64, bool) {
	cx, cy := t.at(pos, pos)
	// Lo que avanza una casilla en cada dirección, cerca de ahí.
	x1, y1 := t.at(pos+1, pos)
	x2, y2 := t.at(pos, pos+1)
	ux, uy, vx, vy := x1-cx, y1-cy, x2-cx, y2-cy
	step := math.Max(1, module/4)
	best, sx, sy, n := 0, 0.0, 0.0, 0.0
	reach := module * 3.5
	for dy := -reach; dy <= reach; dy += step {
		for dx := -reach; dx <= reach; dx += step {
			score := 0
			for i := -2; i <= 2; i++ {
				for j := -2; j <= 2; j++ {
					ring := max(i, -i, j, -j)
					px, py := cx+dx+float64(i)*ux+float64(j)*vx, cy+dy+float64(i)*uy+float64(j)*vy
					if b.dark(int(math.Floor(px)), int(math.Floor(py))) == (ring != 1) {
						score++
					}
				}
			}
			if score > best {
				best, sx, sy, n = score, 0, 0, 0
			}
			if score == best {
				sx, sy, n = sx+cx+dx, sy+cy+dy, n+1
			}
		}
	}
	if best < 23 || n == 0 {
		return 0, 0, false
	}
	return sx / n, sy / n, true
}

// sample mira el color de cada casilla: el que más sale en cinco puntos de su centro.
func (b *bitmap) sample(t *transform, size int) []bool {
	grid := make([]bool, size*size)
	at := [5][2]float64{{0.5, 0.5}, {0.35, 0.35}, {0.65, 0.35}, {0.35, 0.65}, {0.65, 0.65}}
	for y := 0; y < size; y++ {
		for x := 0; x < size; x++ {
			n := 0
			for _, p := range at {
				px, py := t.at(float64(x)+p[0], float64(y)+p[1])
				if b.dark(int(math.Floor(px)), int(math.Floor(py))) {
					n++
				}
			}
			grid[y*size+x] = n >= 3
		}
	}
	return grid
}
