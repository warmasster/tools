package main

// Encuadre en el PC. El móvil manda la imagen entera de la cámara, tal cual sale del
// codificador, y aquí se recorta, se acerca, se gira, se refleja y se retoca. Antes lo
// hacía la página (geometry y paintFrame), y en un móvil flojo se comía los fotogramas.
//
// Un giro de 0, 90, 180 o 270 con o sin espejo es siempre lo mismo: cambiar filas por
// columnas (o no) y recorrer cada eje hacia delante o hacia atrás. Así que cada eje de
// la salida se lleva a uno de la cámara con una recta (axis), y lo del espejo y las
// medias vueltas sale gratis al leer. Corre 30 veces por segundo al lado de un juego:
// va en un solo hilo y trabaja de 8 en 8 píxeles metidos en un uint64.

import (
	"encoding/binary"
	"image"
	"math"
	"math/bits"
	"sync"
)

// axis lleva un punto de la salida a la cámara: v = a + b*p. Las coordenadas son
// continuas (el píxel i va de i a i+1 y su centro es i+0,5).
type axis struct{ a, b float64 }

func (x axis) half() axis               { return axis{x.a / 2, x.b} }     // el mismo eje en los planos de color
func (x axis) shrunk() axis             { return axis{x.a / 2, x.b / 2} } // con la imagen de la cámara a la mitad
func (x axis) from(start int) axis      { return axis{x.a + x.b*float64(start), x.b} }
func (x axis) index(p int) float64      { return x.a + x.b*(float64(p)+0.5) - 0.5 }
func roundEven(v float64) int           { return 2 * int(math.Round(v/2)) }
func clampTo(v, lo, hi float64) float64 { return math.Max(lo, math.Min(hi, v)) }

// evenSpan ajusta un tramo a píxeles pares dentro de n (al menos dos).
func evenSpan(lo, hi float64, n int) (int, int) {
	a := roundEven(clampTo(lo, 0, float64(n-2)))
	return a, max(roundEven(clampTo(hi, 0, float64(n))), a+2)
}

// viewFrame devuelve lo que se ve de src en una imagen de w x h con los retoques de a.
//
// rot son los grados (en sentido horario) que hay que girar lo que llega para verlo
// derecho; van antes que el giro que elige el usuario. digitalZoom: acercar aquí (si no,
// el zoom lo ha hecho ya la cámara). Si no hay nada que hacer devuelve la misma src, así
// que ni src ni lo que sale se pueden modificar después: los leen a la vez el
// compositor, la vista previa y las fotos (por eso la salida es siempre memoria nueva).
func viewFrame(src *image.YCbCr, rot int, a Adjust, digitalZoom bool, w, h int) *image.YCbCr {
	w, h = max(w&^1, 2), max(h&^1, 2)
	sw, sh := src.Rect.Dx()&^1, src.Rect.Dy()&^1
	if sw < 4 || sh < 4 {
		dst := newYUV(w, h)
		fillBlack(dst, dst.Rect)
		return dst
	}
	// Los dos giros son alrededor del centro: se suman.
	turn := (((rot+a.Rotate)%360 + 360) % 360) / 90
	rw, rh := float64(sw), float64(sh) // la cámara ya girada
	if turn&1 == 1 {
		rw, rh = rh, rw
	}
	fw, fh := float64(w), float64(h)
	s := math.Max(fw/rw, fh/rh) // píxeles de salida por píxel de la cámara
	if a.Fit == "contain" {
		s = math.Min(fw/rw, fh/rh)
	}
	if digitalZoom && a.Zoom > 0 {
		s *= a.Zoom
	}
	// Centro de la cámara en la salida: el encuadre mueve lo que sobra por cada lado.
	cx := fw/2 - clampTo(a.PanX, -1, 1)*math.Max(0, (rw*s-fw)/2)
	cy := fh/2 - clampTo(a.PanY, -1, 1)*math.Max(0, (rh*s-fh)/2)
	bx, by := 1/s, 1/s
	if (turn == 1 || turn == 2) != a.Mirror { // el espejo va después de girar
		bx = -bx
	}
	if turn >= 2 {
		by = -by
	}
	ax, ay := axis{rw/2 - bx*cx, bx}, axis{rh/2 - by*cy, by}
	if math.Abs(s-1) < 1e-9 {
		// A tamaño real no se interpola: se copia desde un píxel par (el color va a la
		// mitad). Se mueve como mucho un píxel y la imagen queda igual de nítida.
		ax = axis{float64(roundEven(ax.a)), math.Copysign(1, bx)}
		ay = axis{float64(roundEven(ay.a)), math.Copysign(1, by)}
	}
	// Lo que ocupa la imagen en la salida; el resto son bandas negras.
	x0, x1 := evenSpan(cx-rw*s/2, cx+rw*s/2, w)
	y0, y1 := evenSpan(cy-rh*s/2, cy+rh*s/2, h)
	r := image.Rect(x0, y0, x1, y1)

	ly, lc, color := fxTables(a)
	if !color && turn == 0 && r == src.Rect && ax == (axis{0, 1}) && ay == (axis{0, 1}) {
		return src
	}
	dst := newYUV(w, h)
	fillBlack(dst, image.Rect(0, 0, w, r.Min.Y))
	fillBlack(dst, image.Rect(0, r.Max.Y, w, h))
	fillBlack(dst, image.Rect(0, r.Min.Y, r.Min.X, r.Max.Y))
	fillBlack(dst, image.Rect(r.Max.X, r.Min.Y, w, r.Max.Y))
	sc := viewScratch.Get().(*scratch)
	defer viewScratch.Put(sc)
	rc := image.Rect(r.Min.X/2, r.Min.Y/2, r.Max.X/2, r.Max.Y/2)
	y, cb, cr := planes(src)
	sc.draw(dst.Y[r.Min.Y*dst.YStride+r.Min.X:], dst.YStride, r.Dx(), r.Dy(), y, ax.from(r.Min.X), ay.from(r.Min.Y), turn&1 == 1)
	co := rc.Min.Y*dst.CStride + rc.Min.X
	cax, cay := ax.half().from(rc.Min.X), ay.half().from(rc.Min.Y)
	sc.draw(dst.Cb[co:], dst.CStride, rc.Dx(), rc.Dy(), cb, cax, cay, turn&1 == 1)
	sc.draw(dst.Cr[co:], dst.CStride, rc.Dx(), rc.Dy(), cr, cax, cay, turn&1 == 1)
	if color {
		// Solo la imagen: las bandas se quedan negras, como en el lienzo del móvil.
		lut(dst.Y[r.Min.Y*dst.YStride+r.Min.X:], dst.YStride, r.Dx(), r.Dy(), &ly)
		lut(dst.Cb[co:], dst.CStride, rc.Dx(), rc.Dy(), &lc)
		lut(dst.Cr[co:], dst.CStride, rc.Dx(), rc.Dy(), &lc)
	}
	return dst
}

// scratch son los búferes de paso. No salen de viewFrame, así que se reutilizan.
type scratch struct{ half, a, b []byte }

var viewScratch = sync.Pool{New: func() any { return new(scratch) }}

func grow(p *[]byte, n int) []byte {
	if cap(*p) < n {
		*p = make([]byte, n)
	}
	return (*p)[:n]
}

// draw pinta un plano de w x h en out. ax y ay llevan cada eje de la salida al suyo de
// la cámara; con swap, las columnas de la salida son filas de la cámara (giro de 90).
func (sc *scratch) draw(out []byte, stride, w, h int, src plane, ax, ay axis, swap bool) {
	if src.w < 2 || src.h < 2 {
		return
	}
	// Al reducir más del doble, interpolar se salta píxeles y salen dientes de sierra:
	// antes se pasa a la mitad (haciendo la media de cada 2x2) las veces que haga falta.
	for math.Abs(ax.b) > 2.001 && src.w >= 4 && src.h >= 4 {
		src = halvePlane(grow(&sc.half, (src.w+1)/2*((src.h+1)/2)), src)
		ax, ay = ax.shrunk(), ay.shrunk()
	}
	if !swap && copyPlane(out, stride, w, h, src, ax, ay) {
		return
	}
	// Interpolar entre dos filas va de 8 en 8 píxeles; a lo ancho habría que ir de uno en
	// uno. Así que se escala siempre por filas, se cambian filas por columnas y se vuelve
	// a escalar por filas. Con un giro de 90 ya está; si no, se cambian otra vez. Por
	// tiras, para que los búferes de paso quepan en la caché.
	const strip = 64
	for y := 0; y < h; y += strip {
		n := min(strip, h-y)
		to, by := out[y*stride:], ay.from(y)
		if swap {
			t, tn, tax := sc.mixTurn(w, src.pix, src.stride, src.h, src.w, ax, by, n)
			mixPlane(to, stride, w, n, t, w, tn, tax)
			continue
		}
		t, tn, tax := sc.mixTurn(n, src.pix, src.stride, src.h, src.w, by, ax, w)
		m := grow(&sc.a, w*n)
		mixPlane(m, n, n, w, t, n, tn, tax)
		transpose(to, stride, m, n, w, n)
	}
}

// mixTurn escala por filas (rows de salida, por el eje v) solo las columnas de la cámara
// que hacen falta para cols píxeles del eje u, y cambia filas por columnas. Devuelve ese
// plano (de rows de ancho), cuántas filas tiene y el eje u ya contado desde la primera.
func (sc *scratch) mixTurn(rows int, pix []byte, stride, sh, sw int, v, u axis, cols int) ([]byte, int, axis) {
	i0, _ := split(u.index(0), sw)
	i1, _ := split(u.index(cols-1), sw)
	lo, n := min(i0, i1), max(i0, i1)-min(i0, i1)+2
	m := grow(&sc.a, n*rows)
	mixPlane(m, n, n, rows, pix[lo:], stride, sh, v)
	t := grow(&sc.b, n*rows)
	transpose(t, rows, m, n, rows, n)
	return t, n, axis{u.a - float64(lo), u.b}
}

// mixPlane escala por filas: cada fila de out sale de mezclar dos de las n de src.
func mixPlane(out []byte, stride, w, h int, src []byte, sstride, n int, v axis) {
	for y := range h {
		i, f := split(v.index(y), n)
		dst, a := out[y*stride:][:w], src[i*sstride:][:w]
		if f == 0 {
			copy(dst, a)
		} else {
			mixRows(dst, a, src[(i+1)*sstride:][:w], uint64(f))
		}
	}
}

// copyPlane copia a tamaño real, del derecho o del revés. Devuelve false si no se puede
// (hay que escalar).
func copyPlane(out []byte, stride, w, h int, src plane, ax, ay axis) bool {
	x0, y0 := ax.index(0), ay.index(0)
	if math.Abs(ax.b) != 1 || x0 != math.Trunc(x0) || y0 != math.Trunc(y0) {
		return false
	}
	x, y, dy := int(x0), int(y0), int(ay.b)
	left, last := x, y+dy*(h-1)
	if ax.b < 0 {
		left = x - (w - 1)
	}
	if left < 0 || left+w > src.w || min(y, last) < 0 || max(y, last) >= src.h {
		return false
	}
	for i := range h {
		dst, row := out[i*stride:][:w], src.pix[(y+dy*i)*src.stride+left:][:w]
		if ax.b > 0 {
			copy(dst, row)
		} else {
			copyReversed(dst, row)
		}
	}
	return true
}

// split parte una posición en su píxel y el peso (de 0 a 256) del siguiente, siempre
// dentro de un eje de n píxeles.
func split(v float64, n int) (int, uint32) {
	if !(v > 0) {
		return 0, 0
	}
	if v >= float64(n-1) {
		return n - 2, 256
	}
	i := int(v)
	return i, uint32((v-float64(i))*256 + 0.5)
}

const (
	evenBytes = 0x00ff00ff00ff00ff
	oddBytes  = 0xff00ff00ff00ff00
)

// mixRows mezcla dos filas: a*(256-f) + b*f, de 8 en 8 píxeles.
func mixRows(dst, a, b []byte, f uint64) {
	n := len(dst)
	a, b = a[:n], b[:n]
	g := 256 - f
	x := 0
	for ; x+8 <= n; x += 8 {
		p, q := binary.LittleEndian.Uint64(a[x:]), binary.LittleEndian.Uint64(b[x:])
		even := (p&evenBytes)*g + (q&evenBytes)*f + 0x0080008000800080
		odd := (p>>8&evenBytes)*g + (q>>8&evenBytes)*f + 0x0080008000800080
		binary.LittleEndian.PutUint64(dst[x:], even>>8&evenBytes|odd&oddBytes)
	}
	for ; x < n; x++ {
		dst[x] = uint8((uint64(a[x])*g + uint64(b[x])*f + 128) >> 8)
	}
}

func copyReversed(dst, src []byte) {
	n := len(dst)
	src = src[:n]
	x := 0
	for ; x+8 <= n; x += 8 {
		binary.LittleEndian.PutUint64(dst[x:], bits.ReverseBytes64(binary.LittleEndian.Uint64(src[n-8-x:])))
	}
	for ; x < n; x++ {
		dst[x] = src[n-1-x]
	}
}

// halvePlane deja en out src a la mitad (con un lado impar, la última fila o columna
// cuenta doble). out puede ser la misma memoria que src: se escribe siempre por detrás
// de lo que se lee.
func halvePlane(out []byte, src plane) plane {
	w, h := (src.w+1)/2, (src.h+1)/2
	for y := range h {
		a := src.pix[2*y*src.stride:][:src.w]
		b := src.pix[min(2*y+1, src.h-1)*src.stride:][:src.w]
		dst := out[y*w:][:w]
		x := 0
		for ; 2*x+8 <= src.w; x += 4 {
			p, q := binary.LittleEndian.Uint64(a[2*x:]), binary.LittleEndian.Uint64(b[2*x:])
			v := p&evenBytes + p>>8&evenBytes + q&evenBytes + q>>8&evenBytes + 0x0002000200020002
			v = v >> 2 & evenBytes
			v = (v | v>>8) & 0x0000ffff0000ffff
			binary.LittleEndian.PutUint32(dst[x:], uint32(v|v>>16))
		}
		for ; x < w; x++ {
			i, k := 2*x, min(2*x+1, src.w-1)
			dst[x] = uint8((uint32(a[i]) + uint32(a[k]) + uint32(b[i]) + uint32(b[k]) + 2) >> 2)
		}
	}
	return plane{out, w, w, h}
}

// transpose cambia filas por columnas: out (w x h) recibe src (h x w). Va en bloques de
// 8x8 (con cada fila de 8 en un uint64): se intercambian mitades de 4, de 2 y de 1.
func transpose(out []byte, stride int, src []byte, sstride, w, h int) {
	const half, pair = 0x00000000ffffffff, 0x0000ffff0000ffff
	w8, h8 := w&^7, h&^7
	for y := 0; y < h8; y += 8 {
		for x := 0; x < w8; x += 8 {
			at := src[x*sstride+y:][:7*sstride+8]
			a, e := load8(at, 0), load8(at, 4*sstride)
			b, f := load8(at, sstride), load8(at, 5*sstride)
			c, g := load8(at, 2*sstride), load8(at, 6*sstride)
			d, k := load8(at, 3*sstride), load8(at, 7*sstride)
			a, e = a&half|e<<32, a>>32|e&^half
			b, f = b&half|f<<32, b>>32|f&^half
			c, g = c&half|g<<32, c>>32|g&^half
			d, k = d&half|k<<32, d>>32|k&^half
			a, c = a&pair|c&pair<<16, a>>16&pair|c&^pair
			b, d = b&pair|d&pair<<16, b>>16&pair|d&^pair
			e, g = e&pair|g&pair<<16, e>>16&pair|g&^pair
			f, k = f&pair|k&pair<<16, f>>16&pair|k&^pair
			to := out[y*stride+x:][:7*stride+8]
			store8(to, 0, a&evenBytes|b&evenBytes<<8)
			store8(to, stride, a>>8&evenBytes|b&oddBytes)
			store8(to, 2*stride, c&evenBytes|d&evenBytes<<8)
			store8(to, 3*stride, c>>8&evenBytes|d&oddBytes)
			store8(to, 4*stride, e&evenBytes|f&evenBytes<<8)
			store8(to, 5*stride, e>>8&evenBytes|f&oddBytes)
			store8(to, 6*stride, g&evenBytes|k&evenBytes<<8)
			store8(to, 7*stride, g>>8&evenBytes|k&oddBytes)
		}
	}
	// Los bordes que no llenan un bloque.
	for y := range h {
		x := w8
		if y >= h8 {
			x = 0
		}
		for ; x < w; x++ {
			out[y*stride+x] = src[x*sstride+y]
		}
	}
}

func load8(b []byte, i int) uint64     { return binary.LittleEndian.Uint64(b[i:]) }
func store8(b []byte, i int, v uint64) { binary.LittleEndian.PutUint64(b[i:], v) }
