// Package ocr lee el texto que hay en una imagen con el lector que trae Windows 10 y 11
// (Windows.Media.Ocr). No necesita internet ni descargar nada: usa los idiomas que ya
// tenga instalados Windows.
//
// No depende de nada más del programa: se puede copiar tal cual a otro.
package ocr

import (
	"errors"
	"image"
	"math"
	"strings"
	"sync"
	"time"
)

// Language es un idioma que este Windows sabe leer.
type Language struct {
	Tag  string `json:"tag"` // es-ES
	Name string `json:"name"`
}

// Word es una palabra y dónde está, en píxeles de la imagen.
type Word struct {
	Text string
	Rect image.Rectangle
}

// Line es un renglón.
type Line struct {
	Text  string
	Words []Word
}

// Text es todo lo leído, de arriba abajo.
type Text struct {
	Lines []Line
}

// String junta los renglones.
func (t Text) String() string {
	ls := make([]string, len(t.Lines))
	for i, l := range t.Lines {
		ls[i] = l.Text
	}
	return strings.Join(ls, "\n")
}

// ErrNoLanguages: Windows trae el lector, pero sin ningún idioma.
var ErrNoLanguages = errors.New("a este Windows le falta el lector de textos de tu idioma. Se añade en Configuración → Hora e idioma → Idioma y región: en los tres puntos de tu idioma, «Opciones de idioma», instala «Reconocimiento óptico de caracteres»")

const plazo = 15 * time.Second

var (
	primera sync.Once
	cola    chan encargo
)

func pide(fn func(*lector) error) error {
	primera.Do(func() {
		cola = make(chan encargo)
		go trabaja(cola)
	})
	e := encargo{fn: fn, error: make(chan error, 1)}
	cola <- e
	return <-e.error
}

// Languages dice qué idiomas sabe leer este Windows. Sin ninguno da ErrNoLanguages.
func Languages() ([]Language, error) {
	var out []Language
	err := pide(func(l *lector) error {
		if err := l.mira(); err != nil { // se puede haber instalado uno con el programa abierto
			return err
		}
		out = append(out, l.idiomas...)
		return nil
	})
	if err == nil && len(out) == 0 {
		err = ErrNoLanguages
	}
	return out, err
}

// Read lee el texto de una imagen. lang es el idioma (es-ES); vacío, el primero que haya.
// Una imagen sin texto no es un error: devuelve un texto vacío.
func Read(img *image.RGBA, lang string) (Text, error) {
	if img == nil || img.Bounds().Dx() < 2 || img.Bounds().Dy() < 2 {
		return Text{}, errors.New("la imagen es demasiado pequeña")
	}
	var out Text
	err := pide(func(l *lector) error {
		if len(l.idiomas) == 0 {
			if err := l.mira(); err != nil {
				return err
			}
		}
		if len(l.idiomas) == 0 {
			return ErrNoLanguages
		}
		motor := l.por[elige(l.idiomas, lang)]
		var err error
		if out.Lines, err = l.lee(motor, prepara(img, l.tope)); err != nil {
			return err
		}
		if len(out.Lines) > 0 && cifras(out.String()) == 0 && !pocas(out.Lines) {
			return nil // un texto normal y corriente: ahí no se equivoca
		}
		t := tintaDe(img)
		if pocas(out.Lines) {
			if out.Lines, err = l.relee(motor, t, out.Lines); err != nil {
				return err
			}
		}
		t.corrige(out.Lines)
		return nil
	})
	return out, err
}

// elige busca un idioma en la lista: el mismo, uno de la misma familia (es-MX vale para
// es-ES) o el primero.
func elige(ls []Language, lang string) string {
	familia := func(t string) string { f, _, _ := strings.Cut(strings.ToLower(t), "-"); return f }
	for _, l := range ls {
		if strings.EqualFold(l.Tag, lang) {
			return l.Tag
		}
	}
	for _, l := range ls {
		if lang != "" && familia(l.Tag) == familia(lang) {
			return l.Tag
		}
	}
	return ls[0].Tag
}

// ------------------------------------------------------- preparar la imagen

// gris es la imagen tal como se le da al lector: en grises, con el contraste estirado,
// agrandada si es pequeña y con un margen alrededor. Con letra pequeña o pegada al borde,
// que es lo normal al recortar un trozo de pantalla, el lector no ve nada.
type gris struct {
	pix    []byte
	w, h   int
	escala float64
	margen int
	tam    image.Rectangle // la imagen de partida
}

func (g gris) vuelta(x, y, w, h float64) image.Rectangle {
	m := float64(g.margen)
	r := image.Rect(int(math.Floor((x-m)/g.escala)), int(math.Floor((y-m)/g.escala)),
		int(math.Ceil((x+w-m)/g.escala)), int(math.Ceil((y+h-m)/g.escala)))
	return r.Add(g.tam.Min).Intersect(g.tam)
}

func prepara(img *image.RGBA, tope int) gris {
	b := img.Bounds()
	w, h := b.Dx(), b.Dy()
	src := make([]byte, w*h)
	var cuenta [256]int
	for y := 0; y < h; y++ {
		o := img.PixOffset(b.Min.X, b.Min.Y+y)
		for x := 0; x < w; x++ {
			p := img.Pix[o : o+3 : o+3]
			v := byte((299*int(p[0]) + 587*int(p[1]) + 114*int(p[2]) + 500) / 1000)
			src[y*w+x] = v
			cuenta[v]++
			o += 4
		}
	}
	// El contraste, estirado entre lo más oscuro y lo más claro (sin contar motas sueltas).
	lo, hi, fuera := 0, 255, w*h/400
	for n := cuenta[lo]; n <= fuera && lo < 255; n += cuenta[lo] {
		lo++
	}
	for n := cuenta[hi]; n <= fuera && hi > 0; n += cuenta[hi] {
		hi--
	}
	var mapa [256]byte
	for i := range mapa {
		switch {
		case hi-lo < 12: // casi liso: estirarlo solo sacaría ruido
			mapa[i] = byte(i)
		default:
			mapa[i] = byte(min(255, max(0, (i-lo)*255/(hi-lo))))
		}
	}
	// El fondo es lo que más se repite: de ese color va el margen.
	fondo := 0
	for i, n := range cuenta {
		if n > cuenta[fondo] {
			fondo = i
		}
	}
	g := gris{escala: 1, margen: 24, tam: b}
	if tope <= 0 {
		tope = 2600
	}
	if k := float64(tope-2*g.margen) / float64(max(w, h)); k < 1 {
		g.escala = k
	} else {
		g.escala = min(k, aumento(h))
	}
	W, H := max(1, int(float64(w)*g.escala)), max(1, int(float64(h)*g.escala))
	g.w, g.h = W+2*g.margen, H+2*g.margen
	g.pix = make([]byte, g.w*g.h)
	for i := range g.pix {
		g.pix[i] = mapa[fondo]
	}
	// Bilineal: agrandar a cuadros deja las letras dentadas y las lee peor.
	for y := 0; y < H; y++ {
		fy := (float64(y)+0.5)/g.escala - 0.5
		y0 := max(0, int(math.Floor(fy)))
		y1, ty := min(h-1, y0+1), max(0, fy-float64(y0))
		for x := 0; x < W; x++ {
			fx := (float64(x)+0.5)/g.escala - 0.5
			x0 := max(0, int(math.Floor(fx)))
			x1, tx := min(w-1, x0+1), max(0, fx-float64(x0))
			a := float64(mapa[src[y0*w+x0]])*(1-tx) + float64(mapa[src[y0*w+x1]])*tx
			c := float64(mapa[src[y1*w+x0]])*(1-tx) + float64(mapa[src[y1*w+x1]])*tx
			g.pix[(y+g.margen)*g.w+x+g.margen] = byte(a*(1-ty) + c*ty + 0.5)
		}
	}
	return g
}

// aumento es cuánto se agranda un trozo según lo alto que sea: cuanto más bajo, más
// pequeña es la letra que cabe.
func aumento(h int) float64 {
	switch {
	case h <= 40:
		return 3
	case h <= 120:
		return 2.5
	case h <= 400:
		return 2
	case h <= 900:
		return 1.5
	}
	return 1
}
