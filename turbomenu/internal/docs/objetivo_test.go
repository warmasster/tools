package docs

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/binary"
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/gif"
	"image/jpeg"
	"image/png"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"golang.org/x/image/font"
	"golang.org/x/image/font/gofont/goregular"
	"golang.org/x/image/font/opentype"
	"golang.org/x/image/math/fixed"

	"turbomenu/internal/media"
)

// captura dibuja una pantalla con letras de verdad: lo que un JPG estropea antes.
func captura(w, h int) *image.NRGBA {
	m := synthGraphic(w, h)
	f, _ := opentype.Parse(goregular.TTF)
	face, _ := opentype.NewFace(f, &opentype.FaceOptions{Size: 15, DPI: 96, Hinting: font.HintingFull})
	for y := 60; y < h; y++ {
		for x := 210; x < w-10; x++ {
			m.SetNRGBA(x, y, color.NRGBA{250, 250, 252, 255})
		}
	}
	for i := 0; i < (h-90)/28; i++ {
		src := image.Image(image.Black)
		if i%5 == 0 {
			src = image.NewUniform(color.NRGBA{200, 30, 30, 255})
		}
		d := font.Drawer{Dst: m, Src: src, Face: face, Dot: fixed.P(230, 90+i*28)}
		d.DrawString(fmt.Sprintf("Línea %d de texto normal y corriente, con números %d, para ver si se lee bien al reducirla.", i, i*7919%100003))
	}
	return m
}

func guardaPNG(t *testing.T, name string, m image.Image) string {
	t.Helper()
	var b bytes.Buffer
	if err := png.Encode(&b, m); err != nil {
		t.Fatal(err)
	}
	return guarda(t, name, b.Bytes())
}

func guardaJPG(t *testing.T, name string, m image.Image, q int) string {
	t.Helper()
	var b bytes.Buffer
	if err := jpeg.Encode(&b, m, &jpeg.Options{Quality: q}); err != nil {
		t.Fatal(err)
	}
	return guarda(t, name, b.Bytes())
}

func guarda(t *testing.T, name string, b []byte) string {
	t.Helper()
	p := filepath.Join(t.TempDir(), name)
	if err := os.WriteFile(p, b, 0o644); err != nil {
		t.Fatal(err)
	}
	return p
}

// motor es el de verdad si está a mano; si no, nil (esos formatos no se prueban).
func motor() Codec {
	if dir := os.Getenv("TURBOMENU_FFMPEG_DIR"); dir != "" && !testing.Short() {
		if ff, _ := media.Find(dir); ff != "" {
			return media.Stills{FFmpeg: ff}
		}
	}
	return nil
}

// La nota baja cuando de verdad se ve peor, y una captura no se juzga como una foto.
func TestNotas(t *testing.T) {
	ctx := context.Background()
	nota := func(m image.Image, pct, q int) float64 {
		f, err := newFitter(ctx, guardaPNG(t, "a.png", m), FitOptions{Target: 1}, nil)
		if err != nil {
			t.Fatal(err)
		}
		data, seen, w, h, err := f.encode(ctx, "jpeg", pct, q, false, true)
		if err != nil {
			t.Fatal(err)
		}
		return f.result("jpeg", data, seen, w, h, q, false).Score
	}
	foto, cap := synthPhoto(1600, 1100, false), captura(1280, 800)
	last := 1.01
	for _, q := range []int{95, 80, 50, 25, 10} {
		n := nota(foto, 100, q)
		t.Logf("foto calidad %d: %.3f", q, n)
		if n >= last {
			t.Errorf("con calidad %d la nota no baja: %.3f", q, n)
		}
		last = n
	}
	if n := nota(foto, 100, 92); lookOf(n) > LookAlmost {
		t.Errorf("una foto a calidad 92 sale como %d (%.3f)", lookOf(n), n)
	}
	if n := nota(cap, 50, 95); lookOf(n) < LookWorse {
		t.Errorf("unas letras a la mitad de tamaño «se ven igual» (%.3f)", n)
	}
	if n := nota(cap, 100, 15); lookOf(n) < LookWorse {
		t.Errorf("unas letras en JPG malo «se ven igual» (%.3f)", n)
	}
	if n := nota(cap, 100, 95); lookOf(n) > LookSame {
		t.Errorf("unas letras en JPG bueno salen mal (%.3f)", n)
	}
	f, _ := newFitter(ctx, guardaPNG(t, "c.png", cap), FitOptions{Target: 1}, nil)
	g, _ := newFitter(ctx, guardaPNG(t, "f.png", foto), FitOptions{Target: 1}, nil)
	if !f.sharp || g.sharp {
		t.Errorf("captura = dibujo: %v; foto = dibujo: %v", f.sharp, g.sharp)
	}
}

func TestReducirFotoAUnPeso(t *testing.T) {
	ctx := context.Background()
	codec := motor()
	for _, c := range []struct {
		name string
		m    image.Image
	}{{"foto.png", synthPhoto(2000, 1400, false)}, {"captura.png", captura(1600, 900)}, {"logo.png", synthPhoto(900, 700, true)}} {
		p := guardaPNG(t, c.name, c.m)
		for _, target := range []int64{800 << 10, 150 << 10, 40 << 10} {
			formats, err := FitFormats(p, codec)
			if err != nil {
				t.Fatal(err)
			}
			if formats[0] != "png" {
				t.Fatalf("%s: el primero tiene que ser el suyo: %v", c.name, formats)
			}
			var all []*Fit
			if err := FitImages(ctx, p, FitOptions{Target: target}, codec, formats, func(f *Fit) { all = append(all, f) }); err != nil {
				t.Fatal(err)
			}
			for _, f := range all {
				if f.Reached != (f.Size() <= target) {
					t.Errorf("%s a %d KB en %s: dice que cabe=%v y pesa %d", c.name, target>>10, f.Name(), f.Reached, f.Size())
				}
				if !f.Reached {
					t.Errorf("%s a %d KB en %s: no ha llegado (%d KB)", c.name, target>>10, f.Name(), f.Size()>>10)
				}
				if f.Format == "jpeg" && f.LosesAlpha != (c.name == "logo.png") {
					t.Errorf("%s: aviso de transparencia = %v", c.name, f.LosesAlpha)
				}
				if f.Format == "avif" && c.name == "logo.png" {
					t.Error("AVIF no se ofrece con transparencia")
				}
				if f.Format == "png" && f.Lossless {
					d, err := decodeNative(f.Data, "png")
					if err != nil || !samePixels(d.img, cleanTransparent(toNRGBA(c.m))) {
						t.Errorf("%s: dice que no pierde nada y ha cambiado (%v)", c.name, err)
					}
				}
			}
			Rank(all)
			t.Logf("%s a %d KB: %s", c.name, target>>10, resumen(all))
			if c.name == "foto.png" && target < 1<<20 && all[0].Format == "png" {
				t.Errorf("para una foto a %d KB elige un PNG", target>>10)
			}
			if c.name == "logo.png" && all[0].LosesAlpha && slices.ContainsFunc(all, func(f *Fit) bool { return !f.LosesAlpha && f.Look() <= LookWorse }) {
				t.Error("elige quitar el fondo transparente habiendo otra opción buena")
			}
		}
	}
}

func resumen(all []*Fit) string {
	var s []string
	for _, f := range all {
		s = append(s, fmt.Sprintf("%s %d KB %.3f [%d] %s", f.Name(), f.Size()>>10, f.Score, f.Look(), f.Detail()))
	}
	return strings.Join(s, " | ")
}

// Lo que no pierde nada gana siempre, aunque otro formato pese menos.
func TestSinPerdidaVaPrimero(t *testing.T) {
	p := guardaPNG(t, "captura.png", captura(1280, 800))
	r, err := FitImage(context.Background(), p, FitOptions{Target: 400 << 10}, nil)
	if err != nil {
		t.Fatal(err)
	}
	if !r.Lossless || r.Look() != LookExact || !r.Reached {
		t.Fatalf("cabía sin perder nada: %+v", r.Detail())
	}
	jpg := &Fit{Format: "jpeg", Data: make([]byte, 10), Score: 0.999, Reached: true}
	all := []*Fit{jpg, r}
	Rank(all)
	if all[0] != r {
		t.Error("va delante uno que pierde calidad")
	}
}

func TestReducirSinLlegar(t *testing.T) {
	p := guardaPNG(t, "foto.png", synthPhoto(1200, 900, false))
	r, err := FitImage(context.Background(), p, FitOptions{Target: 300, Format: "jpeg"}, nil)
	if err != nil {
		t.Fatal(err)
	}
	if r.Reached || r.Size() <= 300 {
		t.Fatalf("300 bytes no caben: %d", r.Size())
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := FitImage(ctx, p, FitOptions{Target: 100 << 10}, nil); !errors.Is(err, ErrCanceled) {
		t.Errorf("cancelada: %v", err)
	}
}

func TestGIFAnimadoAUnPeso(t *testing.T) {
	g := &gif.GIF{}
	for i := range 8 {
		m := synthPhoto(320, 200, false)
		for y := range 200 {
			for x := i * 20; x < i*20+40; x++ {
				m.SetNRGBA(x, y, color.NRGBA{255, 255, 255, 255})
			}
		}
		g.Image = append(g.Image, gifPaletted(m, 90))
		g.Delay = append(g.Delay, 8)
	}
	var b bytes.Buffer
	if err := gif.EncodeAll(&b, g); err != nil {
		t.Fatal(err)
	}
	p := guarda(t, "anim.gif", b.Bytes())
	if !Animated(p) {
		t.Fatal("se mueve")
	}
	target := int64(b.Len() / 4)
	r, err := FitImage(context.Background(), p, FitOptions{Target: target}, nil)
	if err != nil {
		t.Fatal(err)
	}
	out, err := gif.DecodeAll(bytes.NewReader(r.Data))
	if err != nil || len(out.Image) != 8 || !r.Reached {
		t.Fatalf("%v, %d fotogramas, %d de %d", err, len(out.Image), r.Size(), target)
	}
}

// --- documentos ---

func pdfConFotos(t *testing.T) string {
	dir := t.TempDir()
	var ps []string
	for i := range 3 {
		p := filepath.Join(dir, fmt.Sprintf("f%d.jpg", i))
		var b bytes.Buffer
		jpeg.Encode(&b, synthPhoto(1800+i*100, 1300, false), &jpeg.Options{Quality: 95})
		os.WriteFile(p, b.Bytes(), 0o644)
		ps = append(ps, p)
	}
	r, err := ImagesToPDF(context.Background(), ps, PDFOptions{}, nil)
	if err != nil {
		t.Fatal(err)
	}
	return r.Out
}

func TestReducirPDFAUnPeso(t *testing.T) {
	p := pdfConFotos(t)
	size := fileSize(p)
	last := 2.0
	for _, target := range []int64{size * 6 / 10, size / 4, size / 12} {
		r, err := FitPDF(context.Background(), p, DocOptions{Target: target}, nil)
		if err != nil {
			t.Fatal(err)
		}
		t.Logf("de %d KB a %d KB: %d KB, nota %.3f, %s", size>>10, target>>10, r.Size()>>10, r.Score, r.Detail())
		if !r.Reached || r.Size() > target || r.Exact || r.Images != 3 {
			t.Errorf("a %d KB: %+v", target>>10, r.Size())
		}
		if r.Size() < target/3 {
			t.Errorf("se ha pasado bajando: %d KB de %d KB", r.Size()>>10, target>>10)
		}
		if r.Score > last {
			t.Error("con menos peso no puede quedar mejor")
		}
		last = r.Score
		out, err := SaveDoc(p, r)
		if err != nil {
			t.Fatal(err)
		}
		if n := validatePDF(t, out); n != 3 {
			t.Errorf("%d páginas", n)
		}
	}
	r, err := FitPDF(context.Background(), p, DocOptions{Target: 2000}, nil)
	if err != nil || r.Reached {
		t.Fatalf("2 KB no caben: %v", err)
	}
}

func docxConFotos(t *testing.T, firmado bool) string {
	var foto, cap, jpg bytes.Buffer
	png.Encode(&foto, synthPhoto(1500, 1000, false))
	png.Encode(&cap, captura(1000, 600))
	jpeg.Encode(&jpg, synthPhoto(1600, 1200, false), &jpeg.Options{Quality: 95})
	var b bytes.Buffer
	zw := zip.NewWriter(&b)
	add := func(name, s string) {
		w, _ := zw.Create(name)
		io.WriteString(w, s)
	}
	add("[Content_Types].xml", `<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/></Types>`)
	add("word/document.xml", `<w:document>`+strings.Repeat("Hola, esto es el texto. ", 400)+`</w:document>`)
	add("word/_rels/document.xml.rels", `<Relationships><Relationship Id="rId1" Target="media/image1.png"/><Relationship Id="rId2" Target="media/image2.png"/><Relationship Id="rId3" Target="media/image3.jpeg"/><Relationship Id="rId4" Target="media/image11.png"/></Relationships>`)
	add("word/media/image1.png", foto.String())
	add("word/media/image2.png", cap.String())
	add("word/media/image3.jpeg", jpg.String())
	add("word/media/image11.png", foto.String())
	if firmado {
		add("_xmlsignatures/origin.sigs", "x")
	}
	zw.Close()
	return guarda(t, "informe.docx", b.Bytes())
}

func TestReducirOfficeAUnPeso(t *testing.T) {
	ctx := context.Background()
	p := docxConFotos(t, false)
	size := fileSize(p)
	texto := zipTexto(t, p, "word/document.xml")
	for _, target := range []int64{size / 3, size / 12} {
		r, err := FitOffice(ctx, p, DocOptions{Target: target}, nil)
		if err != nil {
			t.Fatal(err)
		}
		t.Logf("de %d KB a %d KB: %d KB, nota %.3f, %s", size>>10, target>>10, r.Size()>>10, r.Score, r.Detail())
		if !r.Reached || r.Size() > target || r.Images != 4 {
			t.Fatalf("a %d KB: %d KB, %d imágenes", target>>10, r.Size()>>10, r.Images)
		}
		out, err := SaveDoc(p, r)
		if err != nil {
			t.Fatal(err)
		}
		if !strings.HasSuffix(out, "informe (reducido).docx") && !strings.HasSuffix(out, "informe (reducido 2).docx") {
			t.Error(out)
		}
		if zipTexto(t, out, "word/document.xml") != texto {
			t.Error("ha cambiado el texto")
		}
		// Cada imagen que se menciona tiene que existir y abrirse.
		zr, err := zip.OpenReader(out)
		if err != nil {
			t.Fatal(err)
		}
		names := map[string]*zip.File{}
		for _, f := range zr.File {
			names[f.Name] = f
		}
		rels := zipTexto(t, out, "word/_rels/document.xml.rels")
		if n := strings.Count(rels, "Target="); n != 4 {
			t.Fatalf("%d relaciones", n)
		}
		for _, s := range strings.Split(rels, `Target="`)[1:] {
			name := "word/" + s[:strings.Index(s, `"`)]
			f := names[name]
			if f == nil {
				t.Fatalf("el documento menciona %s y no está", name)
			}
			rc, _ := f.Open()
			b, _ := io.ReadAll(rc)
			rc.Close()
			if want := map[string]string{".jpg": "jpeg", ".jpeg": "jpeg", ".png": "png"}[filepath.Ext(name)]; sniff(b) != want {
				t.Errorf("%s por dentro es %s", name, sniff(b))
			}
			if _, _, err := image.Decode(bytes.NewReader(b)); err != nil {
				t.Errorf("%s: %v", name, err)
			}
		}
		if strings.Contains(rels, ".jpg") && !strings.Contains(zipTexto(t, out, "[Content_Types].xml"), `Extension="jpg"`) {
			t.Error("hay un .jpg y el documento no sabe qué es")
		}
		zr.Close()
	}
	if _, err := FitOffice(ctx, docxConFotos(t, true), DocOptions{Target: size / 3}, nil); err == nil || !strings.Contains(err.Error(), "firmado") {
		t.Errorf("un documento firmado no se toca: %v", err)
	}
	if _, err := FitOffice(ctx, guarda(t, "roto.docx", []byte("esto no es un zip")), DocOptions{Target: 100}, nil); err == nil {
		t.Error("un documento roto tiene que avisar")
	}
}

func zipTexto(t *testing.T, p, name string) string {
	t.Helper()
	zr, err := zip.OpenReader(p)
	if err != nil {
		t.Fatal(err)
	}
	defer zr.Close()
	f, err := zr.Open(name)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	b, _ := io.ReadAll(f)
	return string(b)
}

// --- datos privados ---

// exifConLugar: cámara, fecha y coordenadas (41° 23' 13.2" N, 2° 10' 12" O).
func exifConLugar() []byte {
	le := binary.LittleEndian
	t := []byte("II*\x00\x08\x00\x00\x00")
	ent := func(tag, typ uint16, n, v uint32) {
		t = le.AppendUint16(t, tag)
		t = le.AppendUint16(t, typ)
		t = le.AppendUint32(t, n)
		t = le.AppendUint32(t, v)
	}
	// 5 entradas: 8 + 2 + 60 + 4 = 74
	t = le.AppendUint16(t, 5)
	ent(0x010F, 2, 8, 74)
	ent(0x0110, 2, 8, 82)
	ent(0x0112, 3, 1, 6)
	ent(0x0132, 2, 20, 90)
	ent(0x8825, 4, 1, 110)
	t = le.AppendUint32(t, 0)
	t = append(t, "CAMARAX\x00MODELO7\x002024:08:14 18:30:12\x00"...)
	// lugar (110): 4 entradas, 110 + 2 + 48 + 4 = 164
	t = le.AppendUint16(t, 4)
	ent(1, 2, 2, uint32('N'))
	ent(2, 5, 3, 164)
	ent(3, 2, 2, uint32('W'))
	ent(4, 5, 3, 188)
	t = le.AppendUint32(t, 0)
	for _, v := range []uint32{41, 1, 23, 1, 132, 10, 2, 1, 10, 1, 12, 1} {
		t = le.AppendUint32(t, v)
	}
	return t
}

func TestDatosPrivados(t *testing.T) {
	var b bytes.Buffer
	jpeg.Encode(&b, synthPhoto(400, 300, false), &jpeg.Options{Quality: 90})
	jpg := withExif(b.Bytes(), exifConLugar())
	// Detrás de la foto, otra entera con sus datos (como hacen algunos móviles).
	jpg = append(jpg, jpg...)
	p := guarda(t, "foto.jpg", jpg)
	d := InspectPrivate(p)
	if !d.Place || d.PlaceText() != "41,387 / -2,170" || d.Camera != "CAMARAX MODELO7" || d.Date != "14/08/2024 18:30" {
		t.Fatalf("%+v %s", d, d.PlaceText())
	}
	r, err := StripPrivate(p)
	if err != nil {
		t.Fatal(err)
	}
	if filepath.Base(r.Out) != "foto (sin datos).jpg" {
		t.Error(r.Out)
	}
	out, _ := os.ReadFile(r.Out)
	if bytes.Contains(out, []byte("CAMARAX")) || bytes.Contains(out, []byte("MODELO7")) {
		t.Error("sigue llevando la cámara")
	}
	d = InspectPrivate(r.Out)
	if d.Any() || d.Date != "14/08/2024 18:30" {
		t.Errorf("limpia: %+v", d)
	}
	if o := parseJPEGMeta(out).orientation; o != 6 {
		t.Errorf("ha perdido el giro: %d", o)
	}
	a, _ := jpeg.Decode(bytes.NewReader(jpg))
	c, err := jpeg.Decode(bytes.NewReader(out))
	if err != nil || !samePixels(a, c) {
		t.Errorf("la imagen ha cambiado: %v", err)
	}
	if src, _ := os.ReadFile(p); !bytes.Equal(src, jpg) {
		t.Error("ha tocado el original")
	}
	// Al reducir, con y sin quitarlos.
	for _, clean := range []bool{false, true} {
		f, err := FitImage(context.Background(), p, FitOptions{Target: 20 << 10, Clean: clean}, nil)
		if err != nil {
			t.Fatal(err)
		}
		if got := readPrivate(photoExif(f.Data, "jpeg")); got.Place == clean || got.Date == "" {
			t.Errorf("quitar=%v: %+v", clean, got)
		}
	}
	// PNG con texto suelto.
	var pb bytes.Buffer
	png.Encode(&pb, synthPhoto(60, 40, false))
	raw := pb.Bytes()
	raw = slices.Concat(raw[:33], appendPNGChunk(appendPNGChunk(nil, "eXIf", exifConLugar()), "tEXt", []byte("Author\x00Yo")), raw[33:])
	p = guarda(t, "foto.png", raw)
	if d := InspectPrivate(p); !d.Place {
		t.Error("el PNG llevaba el lugar")
	}
	if r, err = StripPrivate(p); err != nil {
		t.Fatal(err)
	}
	out, _ = os.ReadFile(r.Out)
	if _, err := png.Decode(bytes.NewReader(out)); err != nil || InspectPrivate(r.Out).Any() || bytes.Contains(out, []byte("Author")) {
		t.Errorf("PNG: %v", err)
	}
	if d := InspectPrivate(guarda(t, "x.jpg", []byte("nada"))); d.Any() {
		t.Error("sin datos no hay nada que quitar")
	}
}

// Los WEBP que pierden calidad salían con los colores apagados al abrirlos.
func TestColoresDeWEBP(t *testing.T) {
	codec := motor()
	if codec == nil {
		t.Skip("define TURBOMENU_FFMPEG_DIR para las pruebas con ffmpeg")
	}
	p := guardaPNG(t, "a.png", synthPhoto(800, 600, false))
	r, err := FitImage(context.Background(), p, FitOptions{Target: 90 << 10, Format: "webp"}, codec)
	if err != nil {
		t.Fatal(err)
	}
	if r.Score < 0.93 {
		t.Errorf("nota %.3f", r.Score)
	}
	p2, err := SaveFit(p, r)
	if err != nil {
		t.Fatal(err)
	}
	d, err := loadImage(context.Background(), p2)
	if err != nil {
		t.Fatal(err)
	}
	src, _ := loadImage(context.Background(), p)
	if n := psnr(src.img, d.img); n < 28 {
		t.Errorf("los colores cambian: %.1f dB", n)
	}
	// Con perfil de color y datos de la foto dentro se tiene que seguir abriendo.
	exif := exifConLugar()
	data := webpWith(r.Data, r.W, r.H, false, []byte("perfil de prueba"), exif)
	if e := photoExif(data, "webp"); !bytes.Equal(e, exif) {
		t.Error("no lleva los datos")
	}
	if string(webpICC(data)) != "perfil de prueba" {
		t.Error("no lleva el perfil")
	}
	if _, err := decodeNative(data, "webp"); err != nil {
		t.Error(err)
	}
	if c := stripPrivate(data, "webp"); readPrivate(photoExif(c, "webp")).Place {
		t.Error("sigue llevando el lugar")
	} else if _, err := decodeNative(c, "webp"); err != nil {
		t.Error(err)
	}
}

func TestSoloAncho(t *testing.T) {
	src := guardaJPG(t, "ancha.jpg", captura(1600, 1000), 90)
	before := fileSize(src)
	ctx := context.Background()
	f, err := FitImage(ctx, src, FitOptions{MaxSide: 800, Format: "jpeg", Target: before - 1, MaxQuality: 85}, nil)
	if err != nil || f.W != 800 || !f.Reached || f.Quality > 85 || f.Look() > LookAlmost {
		t.Errorf("%d × %d, calidad %d, %v (%v)", f.W, f.H, f.Quality, f.Look(), err)
	}
	q := SavingQuality(ctx, src, 100, 100)
	if q < 10 || q >= 100 {
		t.Fatalf("la calidad que ahorra es %d", q)
	}
	if r, err := ReduceImage(ctx, src, ImageOptions{Quality: q, Scale: 100}, nil); err != nil || r.After >= before*9/10 {
		t.Errorf("con %d: %+v %v", q, r, err)
	}
}
