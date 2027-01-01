package qr

import (
	"errors"
	"math/bits"
	"strings"
	"unicode/utf8"
)

var errRead = errors.New("no se puede leer el QR")

// Cuántos códigos de corrección lleva cada bloque y cuántos bloques hay, según el nivel
// (L, M, Q, H) y la versión (el tamaño). Vienen en la norma ISO 18004.
var eccPerBlock = [4][41]int{
	{0, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30},
	{0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28},
	{0, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30},
	{0, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30},
}

var eccBlocks = [4][41]int{
	{0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25},
	{0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49},
	{0, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68},
	{0, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81},
}

// decodeGrid descifra la cuadrícula (true, oscuro) de un QR de size casillas de lado.
func decodeGrid(grid []bool, size int) (string, error) {
	version := (size - 17) / 4
	level, mask, ok := formatInfo(grid, size)
	if !ok {
		return "", errRead
	}
	raw := codewords(grid, size, version, mask)
	data, ok := repair(raw, level, version)
	if !ok {
		return "", errRead
	}
	return text(data, version)
}

// formatInfo lee el nivel de corrección (0 a 3: L, M, Q, H) y la máscara. Van dos veces;
// vale la combinación que menos se aparte de alguna de las dos.
func formatInfo(grid []bool, size int) (level, mask int, ok bool) {
	at := func(x, y int) uint32 {
		if grid[y*size+x] {
			return 1
		}
		return 0
	}
	var a, b uint32
	for i := 0; i <= 5; i++ {
		a |= at(8, i) << i
	}
	a |= at(8, 7)<<6 | at(8, 8)<<7 | at(7, 8)<<8
	for i := 9; i < 15; i++ {
		a |= at(14-i, 8) << i
	}
	for i := 0; i < 8; i++ {
		b |= at(size-1-i, 8) << i
	}
	for i := 8; i < 15; i++ {
		b |= at(8, size-15+i) << i
	}
	best := 4 // con cuatro fallos o más ya no se sabe cuál es
	for d := uint32(0); d < 32; d++ {
		rem := d
		for i := 0; i < 10; i++ {
			rem = rem<<1 ^ (rem>>9)*0x537
		}
		code := (d<<10 | rem) ^ 0x5412
		if n := min(bits.OnesCount32(a^code), bits.OnesCount32(b^code)); n < best {
			best, ok = n, true
			level, mask = [4]int{1, 0, 3, 2}[d>>3], int(d&7)
		}
	}
	return level, mask, ok
}

// alignments da las filas (y columnas) donde caen los cuadraditos de alineación.
func alignments(version int) []int {
	if version == 1 {
		return nil
	}
	n := version/7 + 2
	step := 26
	if version != 32 {
		step = (version*4 + n*2 + 1) / (n*2 - 2) * 2
	}
	out := make([]int, n)
	out[0] = 6
	for i, p := n-1, version*4+10; i > 0; i, p = i-1, p-step {
		out[i] = p
	}
	return out
}

// reserved marca las casillas que no llevan datos.
func reserved(size, version int) []bool {
	r := make([]bool, size*size)
	fill := func(x0, y0, w, h int) {
		for y := max(0, y0); y < min(size, y0+h); y++ {
			for x := max(0, x0); x < min(size, x0+w); x++ {
				r[y*size+x] = true
			}
		}
	}
	fill(0, 0, 9, 9)
	fill(size-8, 0, 8, 9)
	fill(0, size-8, 9, 8)
	fill(6, 0, 1, size)
	fill(0, 6, size, 1)
	al := alignments(version)
	for i, y := range al {
		for j, x := range al {
			corner := (i == 0 && j == 0) || (i == 0 && j == len(al)-1) || (i == len(al)-1 && j == 0)
			if !corner {
				fill(x-2, y-2, 5, 5)
			}
		}
	}
	if version >= 7 {
		fill(size-11, 0, 3, 6)
		fill(0, size-11, 6, 3)
	}
	return r
}

func masked(mask, x, y int) bool {
	switch mask {
	case 0:
		return (x+y)%2 == 0
	case 1:
		return y%2 == 0
	case 2:
		return x%3 == 0
	case 3:
		return (x+y)%3 == 0
	case 4:
		return (x/3+y/2)%2 == 0
	case 5:
		return x*y%2+x*y%3 == 0
	case 6:
		return (x*y%2+x*y%3)%2 == 0
	}
	return ((x+y)%2+x*y%3)%2 == 0
}

// codewords recorre la cuadrícula en zigzag, de dos en dos columnas desde la derecha, y
// saca los bytes sin la máscara.
func codewords(grid []bool, size, version, mask int) []byte {
	skip := reserved(size, version)
	var out []byte
	var cur byte
	n := 0
	up := true
	for right := size - 1; right >= 1; right -= 2 {
		if right == 6 { // la columna de casillas alternas no cuenta
			right = 5
		}
		for v := 0; v < size; v++ {
			y := v
			if up {
				y = size - 1 - v
			}
			for x := right; x >= right-1; x-- {
				if skip[y*size+x] {
					continue
				}
				cur <<= 1
				if grid[y*size+x] != masked(mask, x, y) {
					cur |= 1
				}
				if n++; n == 8 {
					out, cur, n = append(out, cur), 0, 0
				}
			}
		}
		up = !up
	}
	return out
}

// repair separa los bloques, que van intercalados, corrige cada uno y junta los datos.
func repair(raw []byte, level, version int) ([]byte, bool) {
	blocks, ecc := eccBlocks[level][version], eccPerBlock[level][version]
	short := len(raw) / blocks // los primeros bloques pueden tener un dato menos
	nShort := blocks - len(raw)%blocks
	if short <= ecc {
		return nil, false
	}
	b := make([][]byte, blocks)
	k := 0
	for i := 0; i <= short; i++ {
		for j := range b {
			if i == short-ecc && j < nShort {
				continue // a este le falta ese dato
			}
			b[j] = append(b[j], raw[k])
			k++
		}
	}
	var out []byte
	for _, c := range b {
		if !correct(c, ecc) {
			return nil, false
		}
		out = append(out, c[:len(c)-ecc]...)
	}
	return out, true
}

// ---------- corrección de errores (Reed-Solomon) ----------

var gfExp [512]byte
var gfLog [256]int

func init() {
	x := 1
	for i := 0; i < 255; i++ {
		gfExp[i], gfExp[i+255] = byte(x), byte(x)
		gfLog[x] = i
		if x <<= 1; x > 255 {
			x ^= 0x11D
		}
	}
}

func mul(a, b byte) byte {
	if a == 0 || b == 0 {
		return 0
	}
	return gfExp[gfLog[a]+gfLog[b]]
}

func inv(a byte) byte { return gfExp[255-gfLog[a]] }

// correct arregla en su sitio un bloque con ecc códigos de corrección al final. Devuelve
// falso si tiene más fallos de los que se pueden arreglar.
func correct(c []byte, ecc int) bool {
	syndromes := func() ([]byte, bool) {
		s := make([]byte, ecc)
		clean := true
		for i := range s {
			var v byte
			for _, x := range c {
				v = mul(v, gfExp[i]) ^ x
			}
			s[i] = v
			clean = clean && v == 0
		}
		return s, clean
	}
	s, clean := syndromes()
	if clean {
		return true
	}
	// Berlekamp-Massey: el polinomio (de menor a mayor grado) que dice dónde están los
	// fallos.
	loc, prev := []byte{1}, []byte{1}
	n, shift, last := 0, 1, byte(1)
	for i := 0; i < ecc; i++ {
		d := s[i]
		for j := 1; j <= n && j < len(loc); j++ {
			d ^= mul(loc[j], s[i-j])
		}
		if d == 0 {
			shift++
			continue
		}
		k := mul(d, inv(last))
		next := append([]byte(nil), loc...)
		for len(next) < len(prev)+shift {
			next = append(next, 0)
		}
		for j, p := range prev {
			next[j+shift] ^= mul(k, p)
		}
		if 2*n <= i {
			prev, last, n, shift = loc, d, i+1-n, 1
		} else {
			shift++
		}
		loc = next
	}
	if n*2 > ecc {
		return false
	}
	eval := func(p []byte, x byte) byte {
		var v byte
		for i := len(p) - 1; i >= 0; i-- {
			v = mul(v, x) ^ p[i]
		}
		return v
	}
	// Forney: cuánto se ha apartado cada uno.
	omega := make([]byte, ecc)
	for i := range omega {
		for j := 0; j <= i && j < len(loc); j++ {
			omega[i] ^= mul(loc[j], s[i-j])
		}
	}
	fixed := 0
	for i := range c {
		pos := len(c) - 1 - i
		xi := gfExp[(255-pos%255)%255]
		if eval(loc, xi) != 0 {
			continue
		}
		var der byte
		for j := 1; j < len(loc); j += 2 {
			der ^= mul(loc[j], pow(xi, j-1))
		}
		if der == 0 {
			return false
		}
		c[i] ^= mul(gfExp[pos%255], mul(eval(omega, xi), inv(der)))
		fixed++
	}
	if fixed != n {
		return false
	}
	_, clean = syndromes()
	return clean
}

func pow(x byte, n int) byte {
	if n == 0 {
		return 1
	}
	if x == 0 {
		return 0
	}
	return gfExp[gfLog[x]*n%255]
}

// ---------- texto ----------

type bitReader struct {
	b   []byte
	pos int
}

func (r *bitReader) left() int { return len(r.b)*8 - r.pos }

func (r *bitReader) take(n int) (int, bool) {
	if r.left() < n {
		return 0, false
	}
	v := 0
	for ; n > 0; n-- {
		v = v<<1 | int(r.b[r.pos/8]>>(7-r.pos%8)&1)
		r.pos++
	}
	return v, true
}

const alnum = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:"

func text(data []byte, version int) (string, error) {
	r := &bitReader{b: data}
	size := 0 // cuántos bits ocupa la longitud depende del tamaño del QR
	if version >= 27 {
		size = 2
	} else if version >= 10 {
		size = 1
	}
	var out strings.Builder
	for r.left() >= 4 {
		mode, _ := r.take(4)
		switch mode {
		case 0: // fin
			return finish(out.String())
		case 1: // solo cifras, de tres en tres
			n, ok := r.take([3]int{10, 12, 14}[size])
			for ok && n > 0 {
				d := min(n, 3)
				var v int
				if v, ok = r.take([4]int{0, 4, 7, 10}[d]); !ok {
					break
				}
				s := string([]byte{byte('0' + v/100%10), byte('0' + v/10%10), byte('0' + v%10)})
				out.WriteString(s[3-d:])
				n -= d
			}
			if !ok {
				return "", errRead
			}
		case 2: // mayúsculas, cifras y algún signo, de dos en dos
			n, ok := r.take([3]int{9, 11, 13}[size])
			for ok && n > 0 {
				var v int
				if n == 1 {
					if v, ok = r.take(6); ok && v < 45 {
						out.WriteByte(alnum[v])
					}
					n = 0
					continue
				}
				if v, ok = r.take(11); ok && v < 45*45 {
					out.WriteByte(alnum[v/45])
					out.WriteByte(alnum[v%45])
				}
				n -= 2
			}
			if !ok {
				return "", errRead
			}
		case 4: // bytes
			n, ok := r.take([3]int{8, 16, 16}[size])
			if !ok || r.left() < n*8 {
				return "", errRead
			}
			b := make([]byte, n)
			for i := range b {
				v, _ := r.take(8)
				b[i] = byte(v)
			}
			if utf8.Valid(b) {
				out.Write(b)
			} else {
				for _, c := range b {
					out.WriteRune(rune(c))
				}
			}
		case 7: // qué alfabeto usa: siempre se prueba UTF-8 primero
			v, ok := r.take(8)
			if ok && v&0x80 != 0 {
				n := 8
				if v&0x40 != 0 {
					n = 16
				}
				_, ok = r.take(n)
			}
			if !ok {
				return "", errRead
			}
		case 5: // marca de productos
		case 9:
			if _, ok := r.take(8); !ok {
				return "", errRead
			}
		default: // partido en varios QR, japonés…
			return "", errRead
		}
	}
	return finish(out.String())
}

func finish(s string) (string, error) {
	if s == "" {
		return "", errRead
	}
	return s, nil
}
