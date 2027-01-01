package ocr

import (
	"image"
	"image/color"
	"syscall"
	"testing"
	"unsafe"
)

// Textos de prueba escritos con letras de Windows en una imagen de memoria: no se toca la
// pantalla.
var (
	gdi32  = syscall.NewLazyDLL("gdi32.dll")
	user32 = syscall.NewLazyDLL("user32.dll")
)

type letra struct {
	fuente      string
	alto        int
	peso        int
	tinta       color.RGBA
	fondo       color.RGBA
	margen      int // alrededor de lo escrito
	sinSuavizar bool
}

var negro, blanco = color.RGBA{A: 255}, color.RGBA{255, 255, 255, 255}

func escribe(t testing.TB, texto string, l letra) *image.RGBA {
	t.Helper()
	ref := func(c color.RGBA) uintptr { return uintptr(c.R) | uintptr(c.G)<<8 | uintptr(c.B)<<16 }
	dc, _, _ := gdi32.NewProc("CreateCompatibleDC").Call(0)
	defer gdi32.NewProc("DeleteDC").Call(dc)
	nombre, _ := syscall.UTF16PtrFromString(l.fuente)
	calidad := uintptr(4) // suavizada en grises
	if l.sinSuavizar {
		calidad = 3
	}
	f, _, _ := gdi32.NewProc("CreateFontW").Call(uintptr(-l.alto), 0, 0, 0, uintptr(max(400, l.peso)), 0, 0, 0, 1, 0, 0, calidad, 0, uintptr(unsafe.Pointer(nombre)))
	defer gdi32.NewProc("DeleteObject").Call(f)
	gdi32.NewProc("SelectObject").Call(dc, f)
	type rect struct{ l, t, r, b int32 }
	u, _ := syscall.UTF16FromString(texto)
	var m rect
	m.r = 4000
	dt := user32.NewProc("DrawTextW")
	dt.Call(dc, uintptr(unsafe.Pointer(&u[0])), ^uintptr(0), uintptr(unsafe.Pointer(&m)), 0x400|0x800)
	w, h := int(m.r)+2*l.margen, int(m.b)+2*l.margen
	bi := struct {
		size          uint32
		w, h          int32
		planes, bits  uint16
		comp, img     uint32
		x, y          int32
		used, imp, _p uint32
	}{w: int32(w), h: int32(-h), planes: 1, bits: 32}
	bi.size = 40
	var bits unsafe.Pointer
	bmp, _, _ := gdi32.NewProc("CreateDIBSection").Call(dc, uintptr(unsafe.Pointer(&bi)), 0, uintptr(unsafe.Pointer(&bits)), 0, 0)
	if bmp == 0 {
		t.Fatal("no se puede dibujar")
	}
	defer gdi32.NewProc("DeleteObject").Call(bmp)
	gdi32.NewProc("SelectObject").Call(dc, bmp)
	pix := unsafe.Slice((*byte)(bits), w*h*4)
	for i := 0; i < len(pix); i += 4 {
		pix[i], pix[i+1], pix[i+2] = l.fondo.B, l.fondo.G, l.fondo.R
	}
	gdi32.NewProc("SetBkMode").Call(dc, 1)
	gdi32.NewProc("SetTextColor").Call(dc, ref(l.tinta))
	m = rect{int32(l.margen), int32(l.margen), int32(w), int32(h)}
	dt.Call(dc, uintptr(unsafe.Pointer(&u[0])), ^uintptr(0), uintptr(unsafe.Pointer(&m)), 0x800)
	gdi32.NewProc("GdiFlush").Call()
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for i := 0; i < len(pix); i += 4 {
		img.Pix[i], img.Pix[i+1], img.Pix[i+2], img.Pix[i+3] = pix[i+2], pix[i+1], pix[i], 255
	}
	return img
}
