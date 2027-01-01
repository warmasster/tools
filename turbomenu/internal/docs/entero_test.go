package docs

import (
	"bytes"
	"context"
	"encoding/binary"
	"image"
	"image/color"
	"image/png"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"golang.org/x/image/tiff"
)

// Lo que trae más de una imagen no se reduce a la primera sin decirlo.
func TestNoSePierdenPaginasNiMovimiento(t *testing.T) {
	m := image.NewNRGBA(image.Rect(0, 0, 300, 200))
	for i := range m.Pix {
		m.Pix[i] = uint8(i*7) | uint8(i>>9) | 255*uint8(i%4/3)
	}
	var p, f bytes.Buffer
	png.Encode(&p, m)
	tiff.Encode(&f, m, nil)
	quieto := p.Bytes()
	// El aviso de que se mueve va detrás de la cabecera (8 + 25 bytes).
	mueve := appendPNGChunk(append([]byte{}, quieto[:33]...), "acTL", []byte{0, 0, 0, 5, 0, 0, 0, 0})
	mueve = append(mueve, quieto[33:]...)

	// Otra página detrás: la misma tabla copiada al final (o marcada como miniatura).
	le := binary.LittleEndian
	hoja := f.Bytes()
	first := int(le.Uint32(hoja[4:]))
	n := int(le.Uint16(hoja[first:]))
	end := first + 2 + n*12
	otra := func(mini bool) []byte {
		b := append([]byte{}, hoja...)
		if len(b)%2 == 1 {
			b = append(b, 0)
		}
		le.PutUint32(b[end:], uint32(len(b)))
		k := n
		if mini {
			k++
		}
		b = le.AppendUint16(b, uint16(k))
		if mini {
			b = le.AppendUint16(b, 254)
			b = le.AppendUint16(b, 4)
			b = le.AppendUint32(b, 1)
			b = le.AppendUint32(b, 1)
		}
		b = append(b, hoja[first+2:end]...)
		return append(b, 0, 0, 0, 0)
	}
	pegatina := append([]byte("RIFF\x00\x00\x00\x00WEBPVP8X\x0a\x00\x00\x00\x02\x00\x00\x00"), 99, 0, 0, 99, 0, 0)
	for _, c := range []struct {
		format, want string
		data         []byte
	}{
		{"png", "", quieto}, {"png", "Se mueve", mueve},
		{"tiff", "", hoja}, {"tiff", "2 páginas", otra(false)}, {"tiff", "", otra(true)},
		{"webp", "Se mueve", pegatina}, {"avif", "Se mueve", []byte("\x00\x00\x00\x20ftypavis\x00\x00")}, {"avif", "", []byte("\x00\x00\x00\x20ftypavif\x00\x00")},
		{"jpeg", "", []byte{0xFF, 0xD8, 0xFF}}, {"tiff", "", []byte("II*\x00")},
	} {
		var d decoded
		d.moreThanOne(c.data, c.format)
		if c.want == "" && d.more+d.left != "" || !strings.Contains(d.more, c.want) || c.want != "" && d.left == "" {
			t.Errorf("%s de %d bytes: %q %q", c.format, len(c.data), d.more, d.left)
		}
	}
	// Y no se guarda nada a medias por ningún camino.
	dir := t.TempDir()
	for name, data := range map[string][]byte{"hojas.tif": otra(false), "pegatina.png": mueve} {
		src := filepath.Join(dir, name)
		os.WriteFile(src, data, 0o644)
		if OnlyFirst(src) == "" {
			t.Errorf("%s: no avisa", name)
		}
		if _, err := FitImage(context.Background(), src, FitOptions{Target: 2000}, nil); err == nil {
			t.Errorf("%s: se ha reducido a un peso", name)
		}
		if _, err := ReduceImage(context.Background(), src, ImageOptions{Quality: 30}, nil); err == nil {
			t.Errorf("%s: se ha reducido por calidad", name)
		}
	}
	if es, _ := os.ReadDir(dir); len(es) != 2 {
		t.Errorf("deja restos: %v", es)
	}
	// Al convertirla o leer lo que pone: se dice lo que falta y se leen todas las hojas.
	hojas := filepath.Join(dir, "hojas.tif")
	if s := KeepsFirst(hojas, "pdf"); s != "Tenía 2 páginas: aquí solo está la primera." {
		t.Errorf("al convertir: %q", s)
	}
	n = 0
	if err := EachPage(context.Background(), hojas, func(page, pages int, img *image.RGBA) error {
		n++
		if page != n || pages != 2 || img.Bounds().Dx() != 300 {
			t.Errorf("hoja %d de %d: %v", page, pages, img.Bounds())
		}
		return nil
	}); err != nil || n != 2 {
		t.Errorf("se leen %d hojas: %v", n, err)
	}
}

// Un PNG de 16 bits se guarda con 8: se ve igual, pero no se puede decir que no pierde nada.
func TestDieciseisBits(t *testing.T) {
	m := image.NewNRGBA64(image.Rect(0, 0, 400, 300))
	for y := range 300 {
		for x := range 400 {
			m.SetNRGBA64(x, y, color.NRGBA64{uint16(x * 163), uint16(y * 217), uint16(x * y), 0xffff})
		}
	}
	src := filepath.Join(t.TempDir(), "raw.png")
	var b bytes.Buffer
	png.Encode(&b, m)
	os.WriteFile(src, b.Bytes(), 0o644)
	r, err := FitImage(context.Background(), src, FitOptions{Target: int64(b.Len()), Format: "png"}, nil)
	if err != nil || r.Look() != LookSame || r.Detail() != "" {
		t.Errorf("%v %v %q", err, r.Look(), r.Detail())
	}
}
