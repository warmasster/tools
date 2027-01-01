package main

// Código QR del enlace, hecho aquí: texto como bytes y corrección media (aguanta un 15 %
// tapado). Se dibuja siempre oscuro sobre blanco, con su margen, sea cual sea el aspecto:
// al revés, muchos móviles no lo leen.

import (
	"errors"
	"fmt"
	"strings"
)

// Para la corrección media, por versión (1 a 40): bytes de corrección por bloque y bloques.
var (
	qrEcc    = [41]int{0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28}
	qrBlocks = [41]int{0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49}
)

// qrRaw: módulos para datos de una versión, sin contar los dibujos fijos.
func qrRaw(v int) int {
	n := (16*v+128)*v + 64
	if v >= 2 {
		a := v/7 + 2
		n -= (25*a-10)*a - 55
		if v >= 7 {
			n -= 36
		}
	}
	return n
}

func qrDataBytes(v int) int { return qrRaw(v)/8 - qrEcc[v]*qrBlocks[v] }

type qrCode struct {
	size        int
	dark, fixed [][]bool
}

func (q *qrCode) set(x, y int, on bool) { q.dark[y][x], q.fixed[y][x] = on, true }

// qrEncode hace el QR de un texto.
func qrEncode(text string) (*qrCode, error) {
	data := []byte(text)
	v := 0
	for i := 1; i <= 40; i++ {
		if 4+qrLenBits(i)+8*len(data) <= 8*qrDataBytes(i) {
			v = i
			break
		}
	}
	if v == 0 {
		return nil, errors.New("el enlace es demasiado largo para un QR")
	}
	// Datos: tipo, cuántos, los bytes y relleno.
	var bits []bool
	put := func(n, ln int) {
		for i := ln - 1; i >= 0; i-- {
			bits = append(bits, n>>i&1 == 1)
		}
	}
	put(4, 4)
	put(len(data), qrLenBits(v))
	for _, b := range data {
		put(int(b), 8)
	}
	total := 8 * qrDataBytes(v)
	put(0, min(4, total-len(bits)))
	put(0, (8-len(bits)%8)%8)
	for pad := 0xEC; len(bits) < total; pad ^= 0xEC ^ 0x11 {
		put(pad, 8)
	}
	words := make([]byte, len(bits)/8)
	for i, on := range bits {
		if on {
			words[i/8] |= 0x80 >> (i % 8)
		}
	}

	q := &qrCode{size: 17 + 4*v}
	q.dark, q.fixed = qrGrid(q.size), qrGrid(q.size)
	q.patterns(v)
	q.place(qrInterleave(words, v))
	best, bestP := 0, 1<<30
	for m := range 8 {
		q.mask(m)
		q.format(m)
		if p := q.penalty(); p < bestP {
			best, bestP = m, p
		}
		q.mask(m) // dos veces lo deja como estaba
	}
	q.mask(best)
	q.format(best)
	return q, nil
}

func qrLenBits(v int) int {
	if v < 10 {
		return 8
	}
	return 16
}

func qrGrid(n int) [][]bool {
	g := make([][]bool, n)
	for i := range g {
		g[i] = make([]bool, n)
	}
	return g
}

// ---------- corrección de errores ----------

func gfMul(x, y byte) byte {
	z := 0
	for i := 7; i >= 0; i-- {
		z = z<<1 ^ z>>7*0x11D
		z ^= int(y) >> i & 1 * int(x)
	}
	return byte(z)
}

func qrInterleave(data []byte, v int) []byte {
	nb, ecc, raw := qrBlocks[v], qrEcc[v], qrRaw(v)/8
	div := make([]byte, ecc) // polinomio con el que se divide
	div[ecc-1] = 1
	root := byte(1)
	for range ecc {
		for j := range div {
			div[j] = gfMul(div[j], root)
			if j+1 < ecc {
				div[j] ^= div[j+1]
			}
		}
		root = gfMul(root, 2)
	}
	short := nb - raw%nb // los primeros bloques llevan un byte menos
	shortLen := raw/nb - ecc
	var blocks, eccs [][]byte
	for i, k := 0, 0; i < nb; i++ {
		n := shortLen
		if i >= short {
			n++
		}
		b := data[k : k+n]
		k += n
		rem := make([]byte, ecc)
		for _, x := range b {
			f := x ^ rem[0]
			copy(rem, rem[1:])
			rem[ecc-1] = 0
			for j := range rem {
				rem[j] ^= gfMul(div[j], f)
			}
		}
		blocks, eccs = append(blocks, b), append(eccs, rem)
	}
	out := make([]byte, 0, raw)
	for i := 0; i <= shortLen; i++ {
		for _, b := range blocks {
			if i < len(b) {
				out = append(out, b[i])
			}
		}
	}
	for i := range ecc {
		for _, e := range eccs {
			out = append(out, e[i])
		}
	}
	return out
}

// ---------- dibujo ----------

func (q *qrCode) patterns(v int) {
	n := q.size
	for i := range n {
		q.set(6, i, i%2 == 0)
		q.set(i, 6, i%2 == 0)
	}
	for _, c := range [][2]int{{3, 3}, {n - 4, 3}, {3, n - 4}} { // las tres esquinas
		for dy := -4; dy <= 4; dy++ {
			for dx := -4; dx <= 4; dx++ {
				if x, y := c[0]+dx, c[1]+dy; x >= 0 && x < n && y >= 0 && y < n {
					d := max(abs(dx), abs(dy))
					q.set(x, y, d != 2 && d != 4)
				}
			}
		}
	}
	pos := qrAlign(v)
	for i, x := range pos {
		for j, y := range pos {
			if i == 0 && j == 0 || i == 0 && j == len(pos)-1 || i == len(pos)-1 && j == 0 {
				continue // ahí están las esquinas
			}
			for dy := -2; dy <= 2; dy++ {
				for dx := -2; dx <= 2; dx++ {
					q.set(x+dx, y+dy, max(abs(dx), abs(dy)) != 1)
				}
			}
		}
	}
	q.format(0) // reserva el sitio
	if v >= 7 {
		rem := v
		for range 12 {
			rem = rem<<1 ^ rem>>11*0x1F25
		}
		bits := v<<12 | rem
		for i := range 18 {
			on := bits>>i&1 == 1
			a, b := n-11+i%3, i/3
			q.set(a, b, on)
			q.set(b, a, on)
		}
	}
}

func qrAlign(v int) []int {
	if v == 1 {
		return nil
	}
	k := v/7 + 2
	step := 26
	if v != 32 {
		step = (v*4 + k*2 + 1) / (k*2 - 2) * 2
	}
	pos := make([]int, k)
	pos[0] = 6
	for i, p := k-1, 17+4*v-7; i > 0; i, p = i-1, p-step {
		pos[i] = p
	}
	return pos
}

// format escribe qué máscara y qué corrección lleva (la media es 0).
func (q *qrCode) format(mask int) {
	rem := mask
	for range 10 {
		rem = rem<<1 ^ rem>>9*0x537
	}
	bits := (mask<<10 | rem) ^ 0x5412
	on := func(i int) bool { return bits>>i&1 == 1 }
	n := q.size
	for i := range 6 {
		q.set(8, i, on(i))
	}
	q.set(8, 7, on(6))
	q.set(8, 8, on(7))
	q.set(7, 8, on(8))
	for i := 9; i < 15; i++ {
		q.set(14-i, 8, on(i))
	}
	for i := range 8 {
		q.set(n-1-i, 8, on(i))
	}
	for i := 8; i < 15; i++ {
		q.set(8, n-15+i, on(i))
	}
	q.set(8, n-8, true)
}

func (q *qrCode) place(data []byte) {
	i, n := 0, q.size
	for right := n - 1; right >= 1; right -= 2 {
		if right == 6 {
			right = 5
		}
		for k := range n {
			for j := range 2 {
				x, y := right-j, k
				if (right+1)&2 == 0 {
					y = n - 1 - k
				}
				if !q.fixed[y][x] && i < len(data)*8 {
					q.dark[y][x] = data[i/8]>>(7-i%8)&1 == 1
					i++
				}
			}
		}
	}
}

func (q *qrCode) mask(m int) {
	for y := range q.size {
		for x := range q.size {
			if q.fixed[y][x] {
				continue
			}
			var inv bool
			switch m {
			case 0:
				inv = (x+y)%2 == 0
			case 1:
				inv = y%2 == 0
			case 2:
				inv = x%3 == 0
			case 3:
				inv = (x+y)%3 == 0
			case 4:
				inv = (x/3+y/2)%2 == 0
			case 5:
				inv = x*y%2+x*y%3 == 0
			case 6:
				inv = (x*y%2+x*y%3)%2 == 0
			case 7:
				inv = ((x+y)%2+x*y%3)%2 == 0
			}
			q.dark[y][x] = q.dark[y][x] != inv
		}
	}
}

// penalty puntúa lo difícil que es de leer: se queda la máscara con menos.
func (q *qrCode) penalty() int {
	n, p, black := q.size, 0, 0
	for _, turn := range []bool{false, true} {
		at := func(a, b int) bool {
			if turn {
				return q.dark[b][a]
			}
			return q.dark[a][b]
		}
		for a := range n {
			run := 1
			for b := 1; b <= n; b++ {
				if b < n && at(a, b) == at(a, b-1) {
					run++
					continue
				}
				if run >= 5 {
					p += run - 2
				}
				run = 1
			}
			for b := 0; b+11 <= n; b++ { // algo que se parece a una esquina
				var w int
				for k := range 11 {
					w <<= 1
					if at(a, b+k) {
						w |= 1
					}
				}
				if w == 0b10111010000 || w == 0b00001011101 {
					p += 40
				}
			}
		}
	}
	for y := range n {
		for x := range n {
			d := q.dark[y][x]
			if d {
				black++
			}
			if x+1 < n && y+1 < n && d == q.dark[y][x+1] && d == q.dark[y+1][x] && d == q.dark[y+1][x+1] {
				p += 3
			}
		}
	}
	return p + abs(black*20-n*n*10)/(n*n)*10
}

func abs(n int) int {
	if n < 0 {
		return -n
	}
	return n
}

// QR devuelve el código del enlace como dibujo (SVG), con el margen que piden los móviles.
func (a *App) QR(text string) string {
	q, err := qrEncode(text)
	if err != nil {
		return ""
	}
	const margen = 4
	var p strings.Builder
	for y := range q.size {
		for x := 0; x < q.size; x++ {
			if !q.dark[y][x] {
				continue
			}
			n := 1
			for x+n < q.size && q.dark[y][x+n] {
				n++
			}
			fmt.Fprintf(&p, "M%d %dh%dv1h-%dz", x+margen, y+margen, n, n)
			x += n
		}
	}
	t := q.size + 2*margen
	return fmt.Sprintf(`<svg viewBox="0 0 %d %d" shape-rendering="crispEdges" role="img" aria-label="Código QR del enlace"><path fill="#fff" d="M0 0h%dv%dH0z"/><path fill="#111" d="%s"/></svg>`, t, t, t, t, p.String())
}
