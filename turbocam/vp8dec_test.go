package main

import (
	"crypto/md5"
	"encoding/binary"
	"fmt"
	"hash"
	"image"
	"math/rand"
	"os"
	"runtime"
	"testing"
)

// readIVF saca los fotogramas de un .ivf: 32 bytes de cabecera y, delante de cada uno,
// su tamaño (4 bytes) y su hora (8).
func readIVF(t testing.TB, name string) [][]byte {
	t.Helper()
	b, err := os.ReadFile(name)
	if err != nil {
		t.Fatal(err)
	}
	var out [][]byte
	for b = b[32:]; len(b) > 12; {
		n := 12 + int(binary.LittleEndian.Uint32(b))
		out = append(out, b[12:n])
		b = b[n:]
	}
	return out
}

func openVP8(t testing.TB) *mfDecoder {
	t.Helper()
	runtime.LockOSThread()
	t.Cleanup(runtime.UnlockOSThread)
	comInitThread()
	d, err := newVP8Decoder()
	if err != nil {
		t.Skipf("sin decodificador VP8 en este Windows: %v", err) // el de GitHub Actions no trae la extensión
	}
	t.Cleanup(d.close)
	return d
}

func sumYUV(h hash.Hash, m *image.YCbCr) {
	w := m.Rect.Dx()
	for i, p := range [][]byte{m.Y, m.Cb, m.Cr} {
		n, stride := w, m.YStride
		if i > 0 {
			n, stride = w/2, m.CStride
		}
		for y := 0; y+n <= len(p); y += stride {
			h.Write(p[y : y+n])
		}
	}
}

// TestVP8Decode: 30 fotogramas de libvpx (tres claves, el resto intermedios) que cambian
// de tamaño dos veces a mitad del flujo. Tiene que salir uno por cada uno que entra, al
// momento, y con la imagen idéntica a la del decodificador de libvpx.
func TestVP8Decode(t *testing.T) {
	d := openVP8(t)
	aus := readIVF(t, "testdata/vp8.ivf")
	if len(aus) != 30 {
		t.Fatalf("%d fotogramas en la muestra", len(aus))
	}
	want := []struct {
		w, h int
		md5  string
	}{
		{640, 360, "2779688afce946b127b8410510132976"},
		{480, 270, "1250abfac5cdce82d492adebfc6e3ae3"},
		{270, 480, "b9388e00f3038a5629f1a6f83638f043"},
	}
	for k, s := range want {
		sum := md5.New()
		for i, au := range aus[10*k : 10*k+10] {
			if vp8IsKey(au) != (i == 0) {
				t.Fatalf("fotograma %d: vp8IsKey dice %v", 10*k+i, i != 0)
			}
			imgs, err := d.decode(au)
			if err != nil {
				t.Fatalf("fotograma %d: %v", 10*k+i, err)
			}
			if len(imgs) != 1 {
				t.Fatalf("al entrar el fotograma %d salen %d", 10*k+i, len(imgs))
			}
			if m := imgs[0]; m.Rect.Dx() != s.w || m.Rect.Dy() != s.h {
				t.Fatalf("fotograma %d de %v, quería %dx%d (%s)", 10*k+i, m.Rect, s.w, s.h, d.format())
			}
			sumYUV(sum, imgs[0])
		}
		if got := fmt.Sprintf("%x", sum.Sum(nil)); got != s.md5 {
			t.Errorf("a %dx%d la imagen no es la de libvpx", s.w, s.h)
		}
	}
}

// TestVP8Broken: con trozos rotos o que faltan no se cuelga ni se rompe nada, y desde el
// siguiente clave la imagen vuelve a ser la buena.
func TestVP8Broken(t *testing.T) {
	d := openVP8(t)
	aus := readIVF(t, "testdata/vp8.ivf")
	good := md5.New()
	for _, au := range aus[:10] {
		imgs, err := d.decode(au)
		if err != nil || len(imgs) != 1 {
			t.Fatal(len(imgs), err)
		}
		sumYUV(good, imgs[0])
	}
	rnd := rand.New(rand.NewSource(2))
	for round := range 40 {
		d.reset()
		for range 10 {
			b := append([]byte(nil), aus[rnd.Intn(len(aus))]...)
			switch rnd.Intn(4) {
			case 0:
				b = b[:1+rnd.Intn(len(b)-1)] // cortado
			case 1:
				for range 1 + rnd.Intn(20) {
					b[rnd.Intn(len(b))] ^= byte(1 + rnd.Intn(255))
				}
			case 2:
				rnd.Read(b[min(10, len(b)):])
			}
			if vp8IsKey(b) { // que no pida memoria para una imagen de 16383x16383
				copy(b[6:10], aus[0][6:10])
			}
			d.decode(b) // da igual lo que diga
		}
		d.reset()
		sum := md5.New()
		for i, au := range aus[:10] {
			imgs, err := d.decode(au)
			if err != nil || len(imgs) != 1 {
				t.Fatalf("vuelta %d, fotograma %d tras lo roto: %d imágenes, %v", round, i, len(imgs), err)
			}
			sumYUV(sum, imgs[0])
		}
		if string(sum.Sum(nil)) != string(good.Sum(nil)) {
			t.Fatalf("vuelta %d: la imagen no se recupera", round)
		}
	}
}

func TestVP8Key(t *testing.T) {
	if vp8IsKey(nil) || vp8IsKey([]byte{0, 0, 0, 0x9d, 1, 0x2a}) || vp8IsKey([]byte{0x11, 0, 0, 0x9d, 1, 0x2a, 0, 0, 0, 0}) {
		t.Fatal("eso no es un clave de VP8")
	}
}
