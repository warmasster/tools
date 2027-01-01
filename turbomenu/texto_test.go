package main

import (
	"bytes"
	"errors"
	"image"
	"image/color"
	"image/draw"
	"image/png"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"golang.org/x/image/font"
	"golang.org/x/image/font/gofont/goregular"
	"golang.org/x/image/font/opentype"
	"golang.org/x/image/math/fixed"

	"turbomenu/internal/docs"
	"turbomenu/internal/ocr"
)

// escrito es un PNG con esos renglones, en letra grande.
func escrito(t *testing.T, renglones ...string) []byte {
	t.Helper()
	letra, err := opentype.Parse(goregular.TTF)
	if err != nil {
		t.Fatal(err)
	}
	cara, err := opentype.NewFace(letra, &opentype.FaceOptions{Size: 48, DPI: 72})
	if err != nil {
		t.Fatal(err)
	}
	defer cara.Close()
	m := image.NewGray(image.Rect(0, 0, 900, 70*len(renglones)+50))
	draw.Draw(m, m.Bounds(), image.White, image.Point{}, draw.Src)
	for i, r := range renglones {
		d := font.Drawer{Dst: m, Src: image.Black, Face: cara, Dot: fixed.P(40, 70*i+70)}
		d.DrawString(r)
	}
	var b bytes.Buffer
	if err := png.Encode(&b, m); err != nil {
		t.Fatal(err)
	}
	return b.Bytes()
}

func lectorDePrueba(t *testing.T, langs []ocr.Language, lee func(*image.RGBA, string) (ocr.Text, error)) {
	a, b := lectorIdiomas, lectorLee
	lectorIdiomas = func() ([]ocr.Language, error) {
		if len(langs) == 0 {
			return nil, ocr.ErrNoLanguages
		}
		return langs, nil
	}
	lectorLee = lee
	t.Cleanup(func() { lectorIdiomas, lectorLee = a, b })
}

func leido(s string) ocr.Text { return ocr.Text{Lines: []ocr.Line{{Text: s}}} }

func lisa(t *testing.T, c color.Color) []byte {
	t.Helper()
	m := image.NewNRGBA(image.Rect(0, 0, 40, 30))
	draw.Draw(m, m.Bounds(), image.NewUniform(c), image.Point{}, draw.Src)
	var b bytes.Buffer
	png.Encode(&b, m)
	return b.Bytes()
}

func TestCopiarElTextoDeVarios(t *testing.T) {
	lectorDePrueba(t, []ocr.Language{{Tag: "en-US", Name: "Inglés"}, {Tag: "es-MX", Name: "Español"}}, func(m *image.RGBA, lang string) (ocr.Text, error) {
		switch m.RGBAAt(3, 3) {
		case color.RGBA{255, 0, 0, 255}:
			return leido("rojo " + lang), nil
		case color.RGBA{0, 0, 255, 255}:
			return leido("  azul  "), nil
		}
		return ocr.Text{}, nil // en blanco: no hay nada escrito
	})
	d := t.TempDir()
	ps := []string{
		escribe(t, filepath.Join(d, "1.png"), lisa(t, color.RGBA{255, 0, 0, 255})),
		escribe(t, filepath.Join(d, "2.png"), lisa(t, color.Transparent)),
		escribe(t, filepath.Join(d, "rota.png"), []byte("esto no es una foto")),
		escribe(t, filepath.Join(d, "3.png"), lisa(t, color.RGBA{0, 0, 255, 255})),
		escribe(t, filepath.Join(d, "nota.txt"), []byte("x")),
	}
	a := NewApp(&Job{Action: "text", Paths: ps}, false)
	v, err := a.ReadText("es-ES")
	if err != nil {
		t.Fatal(err)
	}
	if v.Text != "rojo es-MX\n\nazul" || v.Pages != 3 || v.Empty != 1 || v.Lang != "es-MX" || len(v.Langs) != 2 {
		t.Errorf("%+v", v)
	}
	if len(v.Failed) != 2 || !strings.HasPrefix(v.Failed[0], "rota.png: ") || v.Failed[1] != "nota.txt: no es una foto ni un PDF" {
		t.Errorf("lo que no se ha podido leer: %q", v.Failed)
	}
	// Uno solo y no se puede: se dice por qué, no «no hay texto».
	if _, err := NewApp(&Job{Action: "text", Paths: ps[2:3]}, false).ReadText(""); err == nil || !strings.HasPrefix(err.Error(), "rota.png: ") {
		t.Errorf("una foto rota: %v", err)
	}
}

func TestCopiarElTextoSinIdioma(t *testing.T) {
	lectorDePrueba(t, nil, nil)
	p := escribe(t, filepath.Join(t.TempDir(), "1.png"), lisa(t, color.White))
	v, err := NewApp(&Job{Action: "text", Paths: []string{p}}, false).ReadText("")
	if err != nil || !v.NoLang {
		t.Errorf("sin idiomas tiene que explicarlo la ventana: %+v %v", v, err)
	}
	lectorIdiomas = func() ([]ocr.Language, error) { return nil, errors.New("este Windows no trae el lector de textos") }
	if _, err := NewApp(&Job{Action: "text", Paths: []string{p}}, false).ReadText(""); err == nil || !strings.Contains(err.Error(), "no trae el lector") {
		t.Errorf("%v", err)
	}
}

func TestCopiarElTextoSeCancela(t *testing.T) {
	var a *App
	lectorDePrueba(t, []ocr.Language{{Tag: "es-ES"}}, func(*image.RGBA, string) (ocr.Text, error) { a.Cancel("text"); return leido("uno"), nil })
	d := t.TempDir()
	a = NewApp(&Job{Action: "text", Paths: []string{
		escribe(t, filepath.Join(d, "1.png"), lisa(t, color.White)), escribe(t, filepath.Join(d, "2.png"), lisa(t, color.Black))}}, false)
	v, err := a.ReadText("")
	if err != nil || !v.Canceled || v.Pages != 1 || v.Text != "uno" {
		t.Errorf("%+v %v", v, err)
	}
}

func TestGuardarElTexto(t *testing.T) {
	d := t.TempDir()
	a := NewApp(&Job{Action: "text", Paths: []string{filepath.Join(d, "Factura luz.pdf")}}, false)
	for _, want := range []string{"Factura luz.txt", "Factura luz (2).txt"} { // sin pisar el anterior
		p, err := a.SaveText("uno\ndos\r\ntres ñ")
		if err != nil || filepath.Base(p) != want {
			t.Fatalf("%q %v", p, err)
		}
		if b, _ := os.ReadFile(p); string(b) != "uno\r\ndos\r\ntres ñ" {
			t.Errorf("%q", b)
		}
	}
}

func TestIdiomaParaLeer(t *testing.T) {
	ls := []ocr.Language{{Tag: "en-US"}, {Tag: "es-ES"}, {Tag: "es-MX"}}
	for _, c := range []struct {
		want []string
		tag  string
	}{{[]string{"", "es-MX"}, "es-MX"}, {[]string{"es-AR"}, "es-ES"}, {[]string{"fr-FR", "es-ES"}, "es-ES"}, {[]string{"de-DE"}, "en-US"}, {nil, "en-US"}} {
		if g := eligeIdioma(ls, c.want); g != c.tag {
			t.Errorf("%q → %s, quiero %s", c.want, g, c.tag)
		}
	}
	if eligeIdioma(nil, nil) != "" {
		t.Error("sin idiomas no hay ninguno")
	}
}

// De punta a punta con el lector de este Windows: una captura y un PDF escaneado de dos páginas.
func TestLeerDeVerdad(t *testing.T) {
	idiomas, err := ocr.Languages()
	if err != nil {
		t.Skip("este Windows no puede leer textos: ", err)
	}
	if os.Getenv("GITHUB_ACTIONS") != "" && !slices.ContainsFunc(idiomas, func(l ocr.Language) bool { return strings.HasPrefix(strings.ToLower(l.Tag), "es") }) {
		t.Skip("este Windows no lee español: ", idiomas)
	}
	d := t.TempDir()
	f1 := escribe(t, filepath.Join(d, "a.png"), escrito(t, "Total 1234", "Gracias por venir"))
	f2 := escribe(t, filepath.Join(d, "b.png"), escrito(t, "Segunda hoja"))
	junto := func(s string) string { return strings.ToLower(strings.Join(strings.Fields(s), "")) }
	v, err := NewApp(&Job{Action: "text", Paths: []string{f1}}, false).ReadText("")
	if err != nil || !strings.Contains(junto(v.Text), "1234") || !strings.Contains(junto(v.Text), "graciasporvenir") {
		t.Errorf("la captura: %+v %v", v, err)
	}
	r, err := docs.ImagesToPDF(t.Context(), []string{f1, f2}, docs.PDFOptions{}, nil)
	if err != nil {
		t.Fatal(err)
	}
	antes, _ := os.ReadDir(d)
	v, err = NewApp(&Job{Action: "text", Paths: []string{r.Out}}, false).ReadText("")
	if err != nil {
		if os.Getenv("GITHUB_ACTIONS") != "" {
			t.Skip("aquí Windows no abre los PDF: ", err)
		}
		t.Fatal(err)
	}
	if v.Pages != 2 || !strings.Contains(junto(v.Text), "graciasporvenir") || !strings.HasSuffix(junto(v.Text), "segundahoja") {
		t.Errorf("el PDF: %+v", v)
	}
	if despues, _ := os.ReadDir(d); len(despues) != len(antes) {
		t.Errorf("deja cosas junto al PDF: antes %d, ahora %d", len(antes), len(despues))
	}
}

func TestListaDelPortapapeles(t *testing.T) {
	b := dropFiles([]string{`C:\ñ.txt`, `C:\b`})
	if b[0] != 20 || b[16] != 1 {
		t.Errorf("cabecera: % x", b[:20])
	}
	var u []uint16
	for i := 20; i < len(b); i += 2 {
		u = append(u, uint16(b[i])|uint16(b[i+1])<<8)
	}
	want := append([]uint16{}, 'C', ':', '\\', 'ñ', '.', 't', 'x', 't', 0, 'C', ':', '\\', 'b', 0, 0)
	if !slices.Equal(u, want) {
		t.Errorf("%v", u)
	}
}

func TestPegarDesdeElInicio(t *testing.T) {
	antes := leePortapapeles
	defer func() { leePortapapeles = antes }()
	leePortapapeles = func() ([]byte, string, string, error) { return []byte("hola"), "txt", "Texto", nil }
	d := t.TempDir()
	a := &App{}
	p, err := a.PasteInto(d)
	if b, _ := os.ReadFile(p); err != nil || string(b) != "hola" || filepath.Dir(p) != d || !strings.HasPrefix(filepath.Base(p), "Texto ") {
		t.Errorf("%q %q %v", p, b, err)
	}
	if _, err := a.PasteInto(filepath.Join(d, "no está")); err == nil {
		t.Error("una carpeta que no existe")
	}
	leePortapapeles = func() ([]byte, string, string, error) { return nil, "", "", errors.New("Lo copiado está vacío.") }
	if _, err := a.PasteInto(d); err == nil || err.Error() != "Lo copiado está vacío." {
		t.Errorf("%v", err)
	}
}
