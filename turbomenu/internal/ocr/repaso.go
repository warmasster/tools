package ocr

import (
	"image"
	"math"
	"strings"
	"unicode"
)

// El lector de Windows está hecho para páginas: una cifra suelta no la ve, y la barra de
// «85/100» la toma a veces por un 1. Aquí se repasa lo que ha leído mirando los trazos.

// tinta es cuánto se aparta del fondo cada punto de la imagen: 0, fondo; 1, letra.
type tinta struct {
	d    []float64
	w, h int
	caja image.Rectangle // lo que ocupa lo escrito
	de   image.Rectangle // la imagen de partida
}

const trazo = 0.45 // a partir de aquí es letra

func tintaDe(img *image.RGBA) tinta {
	b := img.Bounds()
	t := tinta{w: b.Dx(), h: b.Dy(), de: b}
	t.d = make([]float64, t.w*t.h)
	var cuenta [256]int
	for y := 0; y < t.h; y++ {
		o := img.PixOffset(b.Min.X, b.Min.Y+y)
		for x := 0; x < t.w; x++ {
			v := (299*int(img.Pix[o]) + 587*int(img.Pix[o+1]) + 114*int(img.Pix[o+2]) + 500) / 1000
			t.d[y*t.w+x] = float64(v)
			cuenta[v]++
			o += 4
		}
	}
	fondo := 0
	for i, n := range cuenta {
		if n > cuenta[fondo] {
			fondo = i
		}
	}
	lejos := 0.0
	for i, v := range t.d {
		t.d[i] = math.Abs(v - float64(fondo))
		lejos = max(lejos, t.d[i])
	}
	if lejos < 12 { // liso
		return t
	}
	for i := range t.d {
		t.d[i] /= lejos
		if t.d[i] >= trazo {
			t.caja = t.caja.Union(image.Rect(i%t.w, i/t.w, i%t.w+1, i/t.w+1))
		}
	}
	return t
}

func (t tinta) en(x, y int) float64 {
	if x < 0 || y < 0 || x >= t.w || y >= t.h {
		return 0
	}
	return t.d[y*t.w+x]
}

const (
	altoCopia = 48
	copias    = 3
	hueco     = altoCopia * 7 / 10
)

// hoja prepara una imagen en blanco para poner n copias de lo escrito, a altoCopia de alto.
// Devuelve también lo que ocupa cada una.
func (t tinta) hoja(n, delante, tope int) (g gris, ancho int, ok bool) {
	c := t.caja
	if c.Dx() < 2 || c.Dy() < 2 || c.Dy() > 300 {
		return gris{}, 0, false
	}
	g = gris{escala: float64(altoCopia) / float64(max(5, c.Dy())), margen: 32, tam: t.de}
	ancho = max(1, int(float64(c.Dx())*g.escala))
	g.w, g.h = delante+n*ancho+(n-1)*hueco+2*g.margen, altoCopia+2*g.margen
	if g.w > tope {
		return gris{}, 0, false
	}
	g.pix = make([]byte, g.w*g.h)
	for i := range g.pix {
		g.pix[i] = 255
	}
	return g, ancho, true
}

// pinta pone lo escrito en negro sobre blanco a partir de la columna x.
func (t tinta) pinta(g gris, x, ancho int) {
	c := t.caja
	for j := 0; j < altoCopia; j++ {
		fy := (float64(j)+.5)/g.escala - .5 + float64(c.Min.Y)
		y0 := int(math.Floor(fy))
		ty := fy - float64(y0)
		for i := 0; i < ancho; i++ {
			fx := (float64(i)+.5)/g.escala - .5 + float64(c.Min.X)
			x0 := int(math.Floor(fx))
			tx := fx - float64(x0)
			v := (t.en(x0, y0)*(1-tx)+t.en(x0+1, y0)*tx)*(1-ty) + (t.en(x0, y0+1)*(1-tx)+t.en(x0+1, y0+1)*tx)*ty
			g.pix[(j+g.margen)*g.w+x+i] = byte(255 - 255*v)
		}
	}
}

// copia pone lo escrito tres veces seguidas: con eso el lector ya ve un renglón y se anima.
func (t tinta) copia(tope int) (gris, bool) {
	g, ancho, ok := t.hoja(copias, 0, tope)
	for n := 0; ok && n < copias; n++ {
		t.pinta(g, g.margen+n*(ancho+hueco), ancho)
	}
	return g, ok
}

// trasPalabra pone lo escrito detrás de la palabra «Número»: así lee lo que ni repetido
// entiende («-5», «45%»). desde es la columna donde empieza lo nuestro.
func (t tinta) trasPalabra(tope int) (g gris, desde int, ok bool) {
	p := numero()
	antes := p.Rect.Dx() + altoCopia/2
	g, ancho, ok := t.hoja(1, antes, tope)
	if !ok || p.Rect.Dy() != altoCopia {
		return g, 0, false
	}
	for y := 0; y < altoCopia; y++ {
		copy(g.pix[(y+g.margen)*g.w+g.margen:], p.Pix[y*p.Stride:y*p.Stride+p.Rect.Dx()])
	}
	desde = g.margen + antes
	t.pinta(g, desde, ancho)
	// El sitio de cada palabra, en columnas de esta misma imagen: hace falta para separarlas.
	g.escala, g.margen, g.tam = 1, 0, image.Rect(0, 0, g.w, g.h)
	return g, desde, true
}

// una deshace las tres copias: «100 100 100» y «777» son 100 y 7. Vale con que coincidan
// dos. «» si no se entiende.
func una(s string) string {
	f := strings.Fields(s)
	if len(f) == 0 {
		return ""
	}
	tercio := func(n int, trozo func(a, b int) string) string {
		if n == 0 || n%copias != 0 {
			return ""
		}
		a, b, c := trozo(0, n/3), trozo(n/3, 2*n/3), trozo(2*n/3, n)
		if a == b || a == c {
			return a
		}
		if b == c {
			return b
		}
		return ""
	}
	if r := tercio(len(f), func(a, b int) string { return strings.Join(f[a:b], " ") }); r != "" {
		return r
	}
	rs := []rune(strings.Join(f, ""))
	return tercio(len(rs), func(a, b int) string { return string(rs[a:b]) })
}

func cifras(s string) (n int) {
	for _, r := range s {
		if unicode.IsDigit(r) {
			n++
		}
	}
	return
}

// pocas: tan poco texto que merece la pena mirarlo otra vez.
func pocas(ls []Line) bool {
	return len(ls) == 0 || len(ls) == 1 && len([]rune(strings.Join(strings.Fields(ls[0].Text), ""))) <= 8
}

// relee vuelve a mirar una imagen en la que casi no se ha leído nada: primero repetida y, si
// ni así, detrás de una palabra.
func (l *lector) relee(motor obj, t tinta, ls []Line) ([]Line, error) {
	was, s := Text{Lines: ls}.String(), ""
	if g, ok := t.copia(l.tope); ok {
		otra, err := l.lee(motor, g)
		if err != nil {
			return ls, err
		}
		s = una(Text{Lines: otra}.String())
	}
	if s == "" && cifras(was) == 0 {
		if g, desde, ok := t.trasPalabra(l.tope); ok {
			otra, err := l.lee(motor, g)
			if err != nil {
				return ls, err
			}
			s = detras(otra, desde)
		}
	}
	if s == "" || was != "" && cifras(s) <= cifras(was) {
		return ls, nil
	}
	if s == "o" || s == "O" || s == "e" { // un redondel solo (o rayado por dentro) es un cero, no una letra
		s = "0"
	}
	return []Line{{Text: s, Words: []Word{{Text: s, Rect: t.caja.Add(t.de.Min)}}}}, nil
}

// detras junta lo leído a partir de una columna.
func detras(ls []Line, desde int) string {
	var ws []string
	for _, l := range ls {
		for _, w := range l.Words {
			if (w.Rect.Min.X+w.Rect.Max.X)/2 >= desde {
				ws = append(ws, w.Text)
			}
		}
	}
	return strings.Join(ws, " ")
}

// corrige arregla los signos que el lector confunde con cifras, mirando cómo son.
func (t tinta) corrige(ls []Line) {
	for i := range ls {
		cambia := false
		for j, w := range ls[i].Words {
			if s := t.signos(w); s != w.Text {
				ls[i].Words[j].Text, cambia = s, true
			}
		}
		if ws := pega(ls[i].Words); len(ws) < len(ls[i].Words) {
			ls[i].Words, cambia = ws, true
		}
		if cambia {
			ws := make([]string, len(ls[i].Words))
			for j, w := range ls[i].Words {
				ws[j] = w.Text
			}
			ls[i].Text = strings.Join(ws, " ")
		}
	}
}

// pega junta los ceros que se han quedado sueltos: «85/1 OO» es 85/100.
func pega(ws []Word) []Word {
	var out []Word
	for _, w := range ws {
		if n := len(out); n > 0 && todoCeros(w.Text) {
			a := &out[n-1]
			rs := []rune(a.Text)
			if unicode.IsDigit(rs[len(rs)-1]) && float64(w.Rect.Min.X-a.Rect.Max.X) < .3*float64(max(a.Rect.Dy(), w.Rect.Dy())) {
				a.Text += strings.Repeat("0", len([]rune(w.Text)))
				a.Rect = a.Rect.Union(w.Rect)
				continue
			}
		}
		out = append(out, w)
	}
	return out
}

func todoCeros(s string) bool { return s != "" && strings.Trim(s, "0oO") == "" }

func (t tinta) signos(w Word) string {
	rs := []rune(w.Text)
	if cifras(w.Text) == 0 {
		return w.Text
	}
	r := w.Rect.Sub(t.de.Min).Inset(-1).Intersect(t.caja)
	if r.Empty() {
		return w.Text
	}
	ps := t.piezas(r)
	// «0/0» al final, más estrecho de lo que ocuparían dos cifras y una barra: es un %.
	if n := len(rs); n > 3 && cero(rs[n-1]) && rs[n-2] == '/' && cero(rs[n-3]) && unicode.IsDigit(rs[n-4]) && estrecho(ps, n-3) {
		rs = append(rs[:n-3:n-3], '%')
	}
	if len(ps) == len(rs)+1 && unicode.IsDigit(rs[0]) && t.raya(ps[0], r) {
		rs, ps = append([]rune{'-'}, rs...), ps[:len(rs)+1]
	}
	if len(ps) == len(rs) {
		for i := 1; i+1 < len(rs); i++ {
			if strings.ContainsRune("1lI|", rs[i]) && unicode.IsDigit(rs[i-1]) && unicode.IsDigit(rs[i+1]) && t.tumbada(ps[i]) {
				rs[i] = '/'
			}
		}
	}
	return string(rs)
}

// estrecho: lo que va detrás de las primeras letras no llega a lo que ocupan dos cifras y una
// barra. Medido con diez tipos de letra: un % pasa como mucho de 1,62 veces el alto de las
// cifras, y «0/0» no baja de 1,67. Si las primeras están pegadas no se sabe dónde empieza.
func estrecho(ps []image.Rectangle, primeras int) bool {
	if len(ps) <= primeras {
		return false
	}
	alto := 0
	for _, p := range ps[:primeras] {
		if float64(p.Dx()) > 1.15*float64(p.Dy()) {
			return false
		}
		alto = max(alto, p.Dy())
	}
	return float64(ps[len(ps)-1].Max.X-ps[primeras].Min.X) < 1.65*float64(alto)
}

func cero(r rune) bool { return r == '0' || r == 'o' || r == 'O' }

// piezas separa las letras de un trozo por las columnas en blanco que hay entre ellas.
func (t tinta) piezas(r image.Rectangle) []image.Rectangle {
	var out []image.Rectangle
	for x := r.Min.X; x < r.Max.X; x++ {
		var c image.Rectangle
		for y := r.Min.Y; y < r.Max.Y; y++ {
			if t.en(x, y) >= trazo {
				c = c.Union(image.Rect(x, y, x+1, y+1))
			}
		}
		if c.Empty() {
			continue
		}
		if n := len(out); n > 0 && out[n-1].Max.X == x {
			out[n-1] = out[n-1].Union(c)
		} else {
			out = append(out, c)
		}
	}
	return out
}

// tumbada: es una barra, que arriba cae a la derecha y abajo a la izquierda. Un 1 va recto.
func (t tinta) tumbada(p image.Rectangle) bool {
	medio := func(y0, y1 int) float64 {
		s, n := 0.0, 0.0
		for y := y0; y < y1; y++ {
			for x := p.Min.X; x < p.Max.X; x++ {
				s, n = s+t.en(x, y)*float64(x), n+t.en(x, y)
			}
		}
		return s / max(n, .001)
	}
	k := max(1, p.Dy()/3)
	return p.Dy() >= 6 && medio(p.Min.Y, p.Min.Y+k)-medio(p.Max.Y-k, p.Max.Y) > .13*float64(p.Dy())
}

// raya: es un signo menos, bajito y a media altura.
func (t tinta) raya(p, r image.Rectangle) bool {
	alto := float64(r.Dy())
	return float64(p.Dy()) < .3*alto && p.Dx() > p.Dy() && p.Min.Y > r.Min.Y+int(.3*alto) && p.Max.Y < r.Max.Y-int(.15*alto)
}
