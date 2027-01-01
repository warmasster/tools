package ocr

import (
	"errors"
	"image"
	"image/color"
	"os"
	"slices"
	"strings"
	"testing"
)

// Estas pruebas leen de verdad, con el lector de este Windows, imágenes escritas aquí mismo.

func hayLector(t *testing.T) {
	t.Helper()
	l, err := Languages()
	if err != nil {
		t.Skip("este Windows no puede leer textos: ", err)
	}
	if os.Getenv("GITHUB_ACTIONS") != "" && !slices.ContainsFunc(l, func(x Language) bool { return strings.HasPrefix(strings.ToLower(x.Tag), "es") }) {
		t.Skip("este Windows no lee español: ", l)
	}
}

func sinHuecos(s string) string { return strings.Join(strings.Fields(s), "") }

func TestLeeTextos(t *testing.T) {
	hayLector(t)
	oscuro := color.RGBA{16, 18, 22, 255}
	for _, c := range []struct {
		texto string
		l     letra
	}{
		{"Partida terminada", letra{"Segoe UI", 16, 400, negro, blanco, 6, false}},
		{"Vida: 85/100", letra{"Segoe UI", 22, 600, blanco, oscuro, 3, false}},
		{"Vida: 85/100", letra{"Segoe UI", 14, 400, blanco, oscuro, 3, false}},
		{"1234", letra{"Consolas", 22, 700, color.RGBA{255, 220, 60, 255}, oscuro, 2, false}},
		{"99", letra{"Arial", 22, 700, color.RGBA{230, 60, 60, 255}, color.RGBA{40, 60, 90, 255}, 10, false}},
		{"Aceptar y continuar", letra{"Verdana", 13, 400, negro, color.RGBA{225, 225, 225, 255}, 5, true}},
	} {
		r, err := Read(escribe(t, c.texto, c.l), "")
		if err != nil {
			t.Fatal(err)
		}
		if sinHuecos(r.String()) != sinHuecos(c.texto) {
			t.Errorf("%q con %s de %d: lee %q", c.texto, c.l.fuente, c.l.alto, r)
		}
	}
}

// Una cifra suelta es lo que peor lleva el lector de Windows, y lo que más se quiere leer.
func TestLeeCifrasSueltas(t *testing.T) {
	hayLector(t)
	mal := 0
	for _, s := range []string{"7", "5", "8", "3", "0", "12", "100", "-5"} {
		for _, l := range []letra{{"Segoe UI", 22, 400, negro, blanco, 4, false}, {"Arial", 22, 700, blanco, negro, 6, false}, {"Verdana", 16, 700, blanco, color.RGBA{16, 18, 22, 255}, 3, true}} {
			r, err := Read(escribe(t, s, l), "")
			if err != nil {
				t.Fatal(err)
			}
			if r.String() != s {
				mal++
				t.Logf("%q con %s: lee %q", s, l.fuente, r)
			}
		}
	}
	if mal > 3 {
		t.Errorf("%d de 24 mal", mal)
	}
}

func TestRenglonesYSitio(t *testing.T) {
	hayLector(t)
	a, b := escribe(t, "Primera línea", letra{"Segoe UI", 20, 400, negro, blanco, 10, false}), escribe(t, "Segunda", letra{"Segoe UI", 20, 400, negro, blanco, 10, false})
	img := image.NewRGBA(image.Rect(100, 50, 100+400, 50+a.Rect.Dy()+b.Rect.Dy()+20))
	for i := range img.Pix {
		img.Pix[i] = 255
	}
	pon := func(src *image.RGBA, x, y int) {
		for j := 0; j < src.Rect.Dy(); j++ {
			copy(img.Pix[img.PixOffset(x, y+j):], src.Pix[j*src.Stride:j*src.Stride+src.Rect.Dx()*4])
		}
	}
	pon(a, 110, 60)
	pon(b, 260, 60+a.Rect.Dy())
	r, err := Read(img, "es-ES")
	if err != nil {
		t.Fatal(err)
	}
	if len(r.Lines) != 2 || r.Lines[1].Text != "Segunda" {
		t.Fatalf("lee %q", r)
	}
	// El sitio va contado como la imagen de partida, que no empieza en 0, 0.
	w := r.Lines[1].Words[0].Rect
	if caja := image.Rect(255, 55+a.Rect.Dy(), 265+b.Rect.Dx(), 65+a.Rect.Dy()+b.Rect.Dy()); !w.In(caja) || w.Dx() < 40 {
		t.Errorf("«Segunda» sale en %v y está en %v", w, caja)
	}
}

func TestSinTextoYDemasiadoPequena(t *testing.T) {
	lisa := image.NewRGBA(image.Rect(0, 0, 200, 80))
	if _, err := Read(image.NewRGBA(image.Rect(0, 0, 1, 40)), ""); err == nil {
		t.Error("una imagen de un píxel de ancho tenía que dar error")
	}
	if _, err := Read(nil, ""); err == nil {
		t.Error("sin imagen tenía que dar error")
	}
	hayLector(t)
	if r, err := Read(lisa, ""); err != nil || r.String() != "" {
		t.Errorf("de una imagen lisa lee %q (%v)", r, err)
	}
}

func TestMuchasALaVez(t *testing.T) {
	hayLector(t)
	img := escribe(t, "Hola mundo", letra{"Segoe UI", 20, 400, negro, blanco, 8, false})
	res := make(chan string, 20)
	for i := 0; i < cap(res); i++ {
		go func() {
			r, err := Read(img, "")
			if err != nil {
				res <- err.Error()
				return
			}
			res <- r.String()
		}()
	}
	for i := 0; i < cap(res); i++ {
		if s := <-res; s != "Hola mundo" {
			t.Fatalf("lee %q", s)
		}
	}
}

// ------------------------------------------------- lo que no necesita el lector

func TestElegirIdioma(t *testing.T) {
	ls := []Language{{Tag: "en-US"}, {Tag: "es-MX"}, {Tag: "pt-BR"}}
	for pide, sale := range map[string]string{"es-MX": "es-MX", "es-ES": "es-MX", "PT-br": "pt-BR", "fr-FR": "en-US", "": "en-US"} {
		if got := elige(ls, pide); got != sale {
			t.Errorf("con %q elige %s", pide, got)
		}
	}
}

func TestDeshacerLasCopias(t *testing.T) {
	for s, want := range map[string]string{"777": "7", "100 100 100": "100", "7 7 7": "7", "loo 100 100": "100", "1 234 1 234 1 234": "1 234", "100100100": "100",
		"85 100 85 100 85 100": "85 100", "abc": "", "": "", "12 34": "", "5 5": "", "a b c": ""} {
		if got := una(s); got != want {
			t.Errorf("%q: %q, quería %q", s, got, want)
		}
	}
}

// Los signos se reconocen por cómo están dibujados, diga lo que diga el lector.
func TestSignosPorSuDibujo(t *testing.T) {
	for _, l := range []letra{{"Segoe UI", 22, 400, negro, blanco, 4, false}, {"Arial", 22, 700, blanco, color.RGBA{40, 60, 90, 255}, 8, false}, {"Consolas", 18, 700, blanco, negro, 4, false}, {"Verdana", 16, 700, blanco, negro, 3, true}} {
		for _, c := range []struct{ dibujo, leido, sale string }{
			{"85/100", "851100", "85/100"}, {"3/5", "315", "3/5"}, {"81180", "81180", "81180"}, {"311", "311", "311"},
			{"45%", "450/0", "45%"}, {"30/0", "30/0", "30/0"}, {"100/0", "100/0", "100/0"}, {"-5", "5", "-5"}, {"25", "25", "25"},
		} {
			if l.fuente == "Consolas" && c.dibujo == "85/100" {
				continue // ahí la barra toca a las cifras y no se pueden separar
			}
			img := escribe(t, c.dibujo, l)
			tn := tintaDe(img)
			if got := tn.signos(Word{Text: c.leido, Rect: img.Rect}); got != c.sale {
				t.Errorf("%s %d: %q leído %q sale %q", l.fuente, l.alto, c.dibujo, c.leido, got)
			}
		}
	}
}

// «30/0» (sin balas de repuesto, por ejemplo) no se puede convertir en «3%», sea cual sea la letra.
func TestBarraCeroNoEsPorcentaje(t *testing.T) {
	bien, total := 0, 0
	for _, f := range []string{"Segoe UI", "Arial", "Consolas", "Verdana", "Tahoma", "Impact", "Courier New", "Calibri", "Bahnschrift"} {
		for _, alto := range []int{12, 16, 18, 22, 30} {
			for _, peso := range []int{400, 700} {
				signos := func(dibujo, leido string) string {
					img := escribe(t, dibujo, letra{f, alto, peso, blanco, negro, 4, false})
					return tintaDe(img).signos(Word{Text: leido, Rect: img.Rect})
				}
				for _, s := range []string{"30/0", "100/0"} {
					if got := signos(s, s); got != s {
						t.Errorf("%s %d %d: %q sale %q", f, alto, peso, s, got)
					}
				}
				total++
				if signos("45%", "450/0") == "45%" {
					bien++
				}
			}
		}
	}
	if bien < total*3/4 {
		t.Errorf("solo reconoce el %% en %d de %d", bien, total)
	}
}

func TestSinIdiomasLoExplica(t *testing.T) {
	if s := ErrNoLanguages.Error(); !strings.Contains(s, "Configuración") || errors.Unwrap(ErrNoLanguages) != nil {
		t.Errorf("no dice dónde se pone: %s", s)
	}
}
