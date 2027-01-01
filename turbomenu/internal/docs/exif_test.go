package docs

import (
	"bytes"
	"context"
	"encoding/binary"
	"image"
	"image/color"
	"image/jpeg"
	"os"
	"path/filepath"
	"testing"
	"time"
)

// exifDePrueba: marca, orientación girada, fecha, tabla de la cámara con el ancho y una
// miniatura detrás (la segunda tabla).
func exifDePrueba() []byte {
	le := binary.LittleEndian
	t := []byte("II*\x00\x08\x00\x00\x00")
	ent := func(tag, typ uint16, n, v uint32) {
		t = le.AppendUint16(t, tag)
		t = le.AppendUint16(t, typ)
		t = le.AppendUint32(t, n)
		t = le.AppendUint32(t, v)
	}
	// 4 entradas: 8 + 2 + 48 + 4 = 62
	t = le.AppendUint16(t, 4)
	ent(0x010F, 2, 8, 62)
	ent(0x0112, 3, 1, 6)
	ent(0x0132, 2, 20, 70)
	ent(0x8769, 4, 1, 90)
	t = le.AppendUint32(t, 108) // miniatura
	t = append(t, "CAMARAX\x00"...)
	t = append(t, "2024:08:14 18:30:12\x00"...)
	t = le.AppendUint16(t, 1) // cámara (90)
	ent(0xA002, 4, 1, 900)
	t = le.AppendUint32(t, 0)
	t = le.AppendUint16(t, 1) // miniatura (108)
	ent(0x0201, 4, 1, 126)
	t = le.AppendUint32(t, 0)
	return append(t, bytes.Repeat([]byte("MINI"), 50)...)
}

func fotoConDatos(t *testing.T) string {
	m := image.NewRGBA(image.Rect(0, 0, 900, 700))
	for y := range 700 {
		for x := range 900 {
			m.Set(x, y, color.RGBA{uint8(x * 7), uint8(y * 5), uint8(x ^ y), 255})
		}
	}
	var b bytes.Buffer
	jpeg.Encode(&b, m, &jpeg.Options{Quality: 98})
	p := filepath.Join(t.TempDir(), "foto.jpg")
	os.WriteFile(p, withExif(b.Bytes(), exifDePrueba()), 0o644)
	return p
}

func TestReducirConservaLosDatosDeLaFoto(t *testing.T) {
	p := fotoConDatos(t)
	old := time.Date(2024, 8, 14, 18, 30, 12, 0, time.Local)
	os.Chtimes(p, old, old)
	r, err := ReduceImage(context.Background(), p, ImageOptions{Quality: 60, Scale: 50}, nil)
	if err != nil {
		t.Fatal(err)
	}
	b, _ := os.ReadFile(r.Out)
	if st, _ := os.Stat(r.Out); !st.ModTime().Equal(old) {
		t.Errorf("la fecha del archivo es %v", st.ModTime())
	}
	img, err := jpeg.Decode(bytes.NewReader(b))
	if err != nil {
		t.Fatalf("la foto nueva no se abre: %v", err)
	}
	if s := img.Bounds(); s.Dx() != 350 || s.Dy() != 450 {
		t.Errorf("mide %v: tenía que salir derecha", s)
	}
	e := parseJPEGMeta(b).exif
	if !bytes.Contains(e, []byte("CAMARAX")) || !bytes.Contains(e, []byte("2024:08:14 18:30:12")) {
		t.Errorf("sin fecha o cámara: %q", e)
	}
	if o := exifOrientation(e); o != 1 {
		t.Errorf("orientación %d: saldría girada dos veces", o)
	}
	if w := binary.LittleEndian.Uint32(e[90+2+8:]); w != 350 {
		t.Errorf("dice que mide %d de ancho", w)
	}
	if bytes.Contains(e, []byte("MINI")) || binary.LittleEndian.Uint32(e[58:]) != 0 {
		t.Error("lleva la miniatura vieja")
	}
}

func TestDatosDeHEICyWEBP(t *testing.T) {
	x := exifDePrueba()
	heic := append([]byte("....ftypheic Exif\x00\x00basura Exif\x00\x00"), x...)
	heic = append(heic, "lo que sigue"...)
	if e := exifFor(photoExif(heic, "heic"), 10, 10); !bytes.Contains(e, []byte("CAMARAX")) || bytes.Contains(e, []byte("sigue")) {
		t.Errorf("HEIC: %q", e)
	}
	w := []byte("RIFF\x00\x00\x00\x00WEBPVP8 \x03\x00\x00\x00abc\x00EXIF")
	w = binary.LittleEndian.AppendUint32(w, uint32(len(x)))
	if e := photoExif(append(w, x...), "webp"); !bytes.Equal(e, x) {
		t.Errorf("WEBP: %q", e)
	}
}

// Un bloque roto no puede tirar el programa: se deja fuera y ya está.
func TestDatosRotos(t *testing.T) {
	x := exifDePrueba()
	for i := range x {
		for _, v := range []byte{0, 0xFF, 0x7F} {
			y := append([]byte(nil), x...)
			y[i] = v
			exifFor(y, 10, 10)
			exifFor(y[:i], 10, 10)
		}
	}
	if exifFor(nil, 1, 1) != nil || exifFor([]byte("hola, no soy nada"), 1, 1) != nil {
		t.Error("acepta cualquier cosa")
	}
}
