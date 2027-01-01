// Package qr lee códigos QR de una imagen: una captura de la pantalla, un archivo o algo
// pegado. Está pensado para los que enseñan las webs al activar el 2FA: limpios, casi
// siempre rectos, de cualquier tamaño y también en claro sobre oscuro.
//
// Cómo va: se pasa la imagen a dos colores, se buscan los tres cuadrados de las esquinas
// (locate.go), se mira el color de cada casilla y se descifra lo que dicen, corrigiendo
// los fallos (decode.go). No guarda nada ni usa la red.
package qr

import "time"

// maxTime es lo más que se busca en una imagen: un QR a la vista sale en mucho menos, y quien
// ha pulsado el botón está esperando.
const maxTime = 8 * time.Second

// maxFinders limita los candidatos a esquina: una pantalla llena de texto da muchos.
const maxFinders = 90

// Decode devuelve los textos de los QR que encuentra en una imagen en grises (un byte por
// punto, 0 negro), sin repetir.
func Decode(pix []byte, w, h int) []string {
	if w < 21 || h < 21 || len(pix) < w*h {
		return nil
	}
	var out []string
	seen := map[string]bool{}
	until := time.Now().Add(maxTime)
	// Lo normal es blanco y negro. Si no sale nada, se compara cada punto con los de
	// alrededor: así valen los de poco contraste y los que tienen el fondo desigual.
	for _, side := range []int{0, 48, 160} {
		im := binarize(pix, w, h, side)
		im.until = until
		for _, inverted := range []bool{false, true} {
			im.inverted = inverted
			for _, s := range im.read() {
				if !seen[s] {
					seen[s] = true
					out = append(out, s)
				}
			}
		}
		im.wipe()
		if len(out) > 0 || time.Now().After(until) {
			break
		}
	}
	return out
}

// bitmap es la imagen en dos colores: 1, oscuro.
type bitmap struct {
	w, h     int
	px       []byte
	inverted bool
	until    time.Time // hasta cuándo se puede seguir probando
}

func (b *bitmap) wipe() { clear(b.px) }

func (b *bitmap) dark(x, y int) bool {
	if x < 0 || y < 0 || x >= b.w || y >= b.h {
		return false
	}
	return (b.px[y*b.w+x] == 1) != b.inverted
}

// binarize separa claro y oscuro: por la mitad (side 0) o comparando con la media de un
// cuadrado de lado side alrededor de cada punto.
func binarize(pix []byte, w, h, side int) *bitmap {
	b := &bitmap{w: w, h: h, px: make([]byte, w*h)}
	if side == 0 {
		for i, p := range pix[:w*h] {
			if p < 128 {
				b.px[i] = 1
			}
		}
		return b
	}
	// Suma de todo lo que hay por encima y a la izquierda de cada punto.
	sum := make([]uint32, (w+1)*(h+1))
	for y := 0; y < h; y++ {
		row := uint32(0)
		for x := 0; x < w; x++ {
			row += uint32(pix[y*w+x])
			sum[(y+1)*(w+1)+x+1] = sum[y*(w+1)+x+1] + row
		}
	}
	r := side / 2
	for y := 0; y < h; y++ {
		y0, y1 := max(0, y-r), min(h, y+r)
		for x := 0; x < w; x++ {
			x0, x1 := max(0, x-r), min(w, x+r)
			total := sum[y1*(w+1)+x1] - sum[y0*(w+1)+x1] - sum[y1*(w+1)+x0] + sum[y0*(w+1)+x0]
			if uint32(pix[y*w+x])*uint32((x1-x0)*(y1-y0)) < total {
				b.px[y*w+x] = 1
			}
		}
	}
	return b
}

// read busca los QR de la imagen y los lee.
func (b *bitmap) read() []string {
	found := b.finders()
	used := make([]bool, len(found))
	var out []string
	for n, t := range triples(found) {
		if used[t.i] || used[t.j] || used[t.k] {
			continue
		}
		if time.Now().After(b.until) {
			break
		}
		if s, ok := b.readAt(found[t.i], found[t.j], found[t.k], n < 30); ok {
			used[t.i], used[t.j], used[t.k] = true, true, true
			out = append(out, s)
		}
	}
	return out
}
