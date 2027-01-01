package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"errors"
	"image"
	"image/jpeg"
	"image/png"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	goruntime "runtime"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
	"unicode/utf16"
	"unicode/utf8"
	"unsafe"

	"golang.org/x/sys/windows"
)

// Ver qué es un archivo antes de borrarlo: la miniatura la hace Windows (la misma del
// Explorador), y también dice las medidas y lo que dura. Lo que solo está en la nube no se mira:
// habría que bajarlo.

type Preview struct {
	ID     int32  `json:"id"`
	Kind   string `json:"kind"` // "imagen", "video", "audio", "pdf", "texto" o "" (no hay nada que enseñar)
	Img    string `json:"img,omitempty"`
	Text   string `json:"text,omitempty"`
	More   bool   `json:"more,omitempty"` // el texto sigue
	Width  int    `json:"width,omitempty"`
	Height int    `json:"height,omitempty"`
	Secs   int    `json:"secs,omitempty"`
	Pages  int    `json:"pages,omitempty"`
	Cloud  bool   `json:"cloud,omitempty"`
	Path   string `json:"path"`
	MTime  uint32 `json:"mtime"`
	Size   int64  `json:"size"`
}

const (
	previewSmall = 520 // el doble de lo que mide en el panel, por las pantallas con el texto agrandado
	previewBig   = 1600
	textSmall    = 2 << 10
	textBig      = 256 << 10
)

// Preview da la vista previa de un archivo; big, para verlo en grande.
func (a *App) Preview(id int32, big bool) (*Preview, error) {
	a.mu.RLock()
	t, err := a.treeFor(id)
	if err != nil {
		a.mu.RUnlock()
		return nil, err
	}
	n := &t.Nodes[id]
	path, ext, cat := t.pathOf(id), t.exts[n.Ext], categoryOf(t.exts[n.Ext])
	p := &Preview{ID: id, Path: path, MTime: n.MTime, Size: n.Size, Cloud: n.Flags&fCloud != 0}
	dir := n.dir()
	a.mu.RUnlock()
	if dir || p.Cloud || p.Size == 0 {
		return p, nil
	}
	// Lo que se pidió antes ya no hace falta: se ha pasado a otro archivo.
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	a.viewMu.Lock()
	if a.viewCancel != nil {
		a.viewCancel()
	}
	a.viewCancel = cancel
	a.viewMu.Unlock()

	attr, err := windows.GetFileAttributes(ptr(longPath(path)))
	if err != nil {
		return nil, errors.New("Ese archivo ya no está ahí")
	}
	if attr&(attrRecallOnData|attrRecallOnOpen|windows.FILE_ATTRIBUTE_OFFLINE) != 0 {
		p.Cloud = true
		return p, nil
	}
	size, text := previewSmall, textSmall
	if big {
		size, text = previewBig, textBig
	}
	switch {
	case ext == "pdf":
		p.Kind = "pdf"
		p.Img = thumb(path, size)
		if p.Img == "" || big {
			if img, pages := pdfPage(ctx, path, size); img != "" {
				p.Img, p.Pages = img, pages
			}
		}
	case cat == 1, cat == 2, cat == 3:
		p.Kind = map[uint8]string{1: "video", 2: "imagen", 3: "audio"}[cat]
		if ext != "ts" || !looksText(path) { // un .ts puede ser vídeo o código
			p.Img = thumb(path, size)
			if p.Img == "" {
				p.Img = webImage(path, ext, p.Size)
			}
			p.Width, p.Height, p.Secs = mediaInfo(path)
			if p.Img != "" && p.Width > 0 && turned(p) { // las fotos giradas dicen sus medidas sin girar
				p.Width, p.Height = p.Height, p.Width
			}
			break
		}
		fallthrough
	default:
		p.Kind = ""
		if s, more, ok := readText(path, text); ok && !binaryExt[ext] {
			p.Kind, p.Text, p.More = "texto", s, more
		} else if cat == 7 { // un documento de Word o un diseño: lo que sepa Windows
			if p.Img = thumb(path, size); p.Img != "" {
				p.Kind = "imagen"
			}
		}
	}
	if p.Kind != "" && p.Img == "" && p.Text == "" && p.Kind != "audio" && p.Secs == 0 && p.Width == 0 {
		p.Kind = ""
	}
	return p, nil
}

// Las que Windows no sabe dibujar pero la ventana sí (los dibujos .svg, sobre todo).
var webImages = map[string]string{"svg": "image/svg+xml", "webp": "image/webp", "avif": "image/avif", "png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg", "gif": "image/gif", "bmp": "image/bmp", "ico": "image/x-icon"}

func webImage(path, ext string, size int64) string {
	if webImages[ext] == "" || size > 12<<20 {
		return ""
	}
	b, err := os.ReadFile(longPath(path))
	if err != nil || ext != "svg" && ext != "avif" && !strings.HasPrefix(http.DetectContentType(b), "image/") {
		return "" // no se puede leer, o por dentro no es una imagen
	}
	return "data:" + webImages[ext] + ";base64," + base64.StdEncoding.EncodeToString(b)
}

// turned mira si la miniatura está de pie y las medidas tumbadas, o al revés.
func turned(p *Preview) bool {
	b, err := base64.StdEncoding.DecodeString(p.Img[strings.IndexByte(p.Img, ',')+1:])
	if err != nil {
		return false
	}
	c, _, err := image.DecodeConfig(bytes.NewReader(b))
	return err == nil && p.Kind == "imagen" && (c.Width > c.Height) != (p.Width > p.Height) && c.Width != c.Height && p.Width != p.Height
}

// ---------- texto ----------

var binaryExt = map[string]bool{"exe": true, "dll": true, "zip": true, "rar": true, "7z": true, "iso": true, "bin": true, "dat": true, "sys": true}

// readText lee el principio de un archivo si es texto.
func readText(path string, limit int) (text string, more, ok bool) {
	f, err := os.Open(longPath(path))
	if err != nil {
		return "", false, false
	}
	defer f.Close()
	b := make([]byte, limit+1)
	n := 0
	for n < len(b) {
		k, err := f.Read(b[n:])
		n += k
		if err != nil {
			break
		}
	}
	b = b[:n]
	if more = n > limit; more {
		b = b[:limit]
	}
	switch {
	case bytes.HasPrefix(b, []byte{0xFF, 0xFE}), bytes.HasPrefix(b, []byte{0xFE, 0xFF}):
		u := make([]uint16, 0, len(b)/2)
		hi, lo := 1, 0
		if b[0] == 0xFE {
			hi, lo = 0, 1
		}
		for i := 2; i+1 < len(b); i += 2 {
			u = append(u, uint16(b[i+hi])<<8|uint16(b[i+lo]))
		}
		text = string(utf16.Decode(u))
	case bytes.IndexByte(b, 0) >= 0:
		return "", false, false
	default:
		b = bytes.TrimPrefix(b, []byte("\xEF\xBB\xBF"))
		cut := b
		for i := 0; i < 3 && more && !utf8.Valid(cut); i++ { // una letra partida por el corte
			cut = cut[:len(cut)-1]
		}
		if utf8.Valid(cut) {
			text = string(cut)
			break
		}
		r := make([]rune, len(b)) // el juego de letras de Windows de siempre
		for i, c := range b {
			r[i] = rune(c)
			if c >= 0x80 && c < 0xA0 {
				r[i] = cp1252[c-0x80]
			}
		}
		text = string(r)
	}
	odd := 0
	for _, r := range text {
		if r < 32 && r != '\n' && r != '\r' && r != '\t' || r == utf8.RuneError {
			odd++
		}
	}
	return text, more, odd*50 <= len(text)
}

func looksText(path string) bool {
	_, _, ok := readText(path, 1024)
	return ok
}

var cp1252 = [32]rune{'€', '�', '‚', 'ƒ', '„', '…', '†', '‡', 'ˆ', '‰', 'Š', '‹', 'Œ', '�', 'Ž', '�', '�', '‘', '’', '“', '”', '•', '–', '—', '˜', '™', 'š', '›', 'œ', '�', 'ž', 'Ÿ'}

// ---------- miniaturas ----------

var (
	procSHCreateItem     = shell32.NewProc("SHCreateItemFromParsingName")
	procSHPropertyStore  = shell32.NewProc("SHGetPropertyStoreFromParsingName")
	procSHDefExtractIcon = shell32.NewProc("SHDefExtractIconW")

	gdi32            = windows.NewLazySystemDLL("gdi32.dll")
	procGetObjectW   = gdi32.NewProc("GetObjectW")
	procGetDIBits    = gdi32.NewProc("GetDIBits")
	procDeleteObject = gdi32.NewProc("DeleteObject")

	user32          = windows.NewLazySystemDLL("user32.dll")
	procGetDC       = user32.NewProc("GetDC")
	procReleaseDC   = user32.NewProc("ReleaseDC")
	procGetIconInfo = user32.NewProc("GetIconInfo")
	procDestroyIcon = user32.NewProc("DestroyIcon")

	iidImageFactory  = windows.GUID{Data1: 0xbcc18b79, Data2: 0xba16, Data3: 0x442f, Data4: [8]byte{0x80, 0xc4, 0x8a, 0x59, 0xc3, 0x0c, 0x46, 0x3b}}
	iidPropertyStore = windows.GUID{Data1: 0x886d8eeb, Data2: 0x8cf2, Data3: 0x4446, Data4: [8]byte{0x8d, 0x02, 0xcd, 0xba, 0x1d, 0xbd, 0xcf, 0x99}}
)

type gdiBitmap struct {
	Type, Width, Height, WidthBytes int32
	Planes, BitsPixel               uint16
	Bits                            uintptr
}

type gdiHeader struct {
	Size                   uint32
	Width, Height          int32
	Planes, BitCount       uint16
	Compression, SizeImage uint32
	XPels, YPels           int32
	ClrUsed, ClrImportant  uint32
	palette                [256]uint32 // GetDIBits puede escribir aquí
}

type gdiIcon struct {
	Icon         int32
	X, Y         uint32
	Mask, Colour windows.Handle
}

type propertyKey struct {
	set windows.GUID
	id  uint32
}

type propVariant struct {
	vt    uint16
	_     [3]uint16
	value uint64
	_     uint64
}

// comCall llama al método n de un objeto de Windows.
func comCall(obj unsafe.Pointer, n int, args ...uintptr) uintptr {
	fn := *(*uintptr)(unsafe.Add(*(*unsafe.Pointer)(obj), uintptr(n)*unsafe.Sizeof(uintptr(0))))
	r, _, _ := syscall.SyscallN(fn, append([]uintptr{uintptr(obj)}, args...)...)
	return r
}

// thumb pide a Windows la miniatura de un archivo, como data: («» si no tiene).
func thumb(path string, size int) string {
	var img image.Image
	if !onShell(func() {
		var f unsafe.Pointer
		r, _, _ := procSHCreateItem.Call(uintptr(unsafe.Pointer(ptr(path))), 0, uintptr(unsafe.Pointer(&iidImageFactory)), uintptr(unsafe.Pointer(&f)))
		if int32(r) < 0 || f == nil {
			return
		}
		defer comCall(f, 2)
		const thumbnailOnly = 8 // nada de iconos
		var hbm windows.Handle
		if r := comCall(f, 3, uintptr(uint32(size))|uintptr(uint32(size))<<32, thumbnailOnly, uintptr(unsafe.Pointer(&hbm))); int32(r) < 0 || hbm == 0 {
			return
		}
		defer procDeleteObject.Call(uintptr(hbm))
		if m := bitmapImage(hbm); m != nil {
			img = m
		}
	}) || img == nil {
		return ""
	}
	return dataURI(img)
}

func dataURI(img image.Image) string {
	var b bytes.Buffer
	if m, ok := img.(interface{ Opaque() bool }); ok && m.Opaque() {
		if jpeg.Encode(&b, img, &jpeg.Options{Quality: 86}) != nil {
			return ""
		}
		return "data:image/jpeg;base64," + base64.StdEncoding.EncodeToString(b.Bytes())
	}
	if png.Encode(&b, img) != nil {
		return ""
	}
	return "data:image/png;base64," + base64.StdEncoding.EncodeToString(b.Bytes())
}

// bitmapImage copia una imagen de Windows, con su transparencia bien leída.
func bitmapImage(hbm windows.Handle) image.Image {
	var bm gdiBitmap
	if r, _, _ := procGetObjectW.Call(uintptr(hbm), unsafe.Sizeof(bm), uintptr(unsafe.Pointer(&bm))); r == 0 {
		return nil
	}
	w, h := int(bm.Width), max(int(bm.Height), -int(bm.Height))
	if w <= 0 || h <= 0 || w > 4096 || h > 4096 {
		return nil
	}
	info := gdiHeader{Size: 40, Width: int32(w), Height: -int32(h), Planes: 1, BitCount: 32}
	pix := make([]byte, w*h*4)
	dc, _, _ := procGetDC.Call(0)
	r, _, _ := procGetDIBits.Call(dc, uintptr(hbm), 0, uintptr(h), uintptr(unsafe.Pointer(&pix[0])), uintptr(unsafe.Pointer(&info)), 0)
	procReleaseDC.Call(0, dc)
	if r == 0 {
		return nil
	}
	alpha, premult := false, true
	for i := 0; i < len(pix); i += 4 {
		pix[i], pix[i+2] = pix[i+2], pix[i]
		a := pix[i+3]
		alpha = alpha || a != 0
		premult = premult && pix[i] <= a && pix[i+1] <= a && pix[i+2] <= a
	}
	rect := image.Rect(0, 0, w, h)
	if bm.BitsPixel == 32 && alpha && !premult {
		return &image.NRGBA{Pix: pix, Stride: w * 4, Rect: rect}
	}
	if bm.BitsPixel < 32 || !alpha {
		for i := 3; i < len(pix); i += 4 {
			pix[i] = 255
		}
	}
	return &image.RGBA{Pix: pix, Stride: w * 4, Rect: rect}
}

// iconImage saca un icono de un programa, como data:.
func iconImage(file string, n int) string {
	if len(file) < 3 || file[1] != ':' { // de la red no se saca nada: podría no contestar
		return ""
	}
	var img image.Image
	onShell(func() {
		var icon windows.Handle
		r, _, _ := procSHDefExtractIcon.Call(uintptr(unsafe.Pointer(ptr(file))), uintptr(n), 0, uintptr(unsafe.Pointer(&icon)), 0, 48)
		if r != 0 || icon == 0 {
			return
		}
		defer procDestroyIcon.Call(uintptr(icon))
		var ii gdiIcon
		if r, _, _ := procGetIconInfo.Call(uintptr(icon), uintptr(unsafe.Pointer(&ii))); r == 0 {
			return
		}
		defer procDeleteObject.Call(uintptr(ii.Mask))
		if ii.Colour == 0 {
			return
		}
		defer procDeleteObject.Call(uintptr(ii.Colour))
		m := bitmapImage(ii.Colour)
		if m == nil {
			return
		}
		if rgba, ok := m.(*image.RGBA); ok && rgba.Opaque() { // sin transparencia propia: está en la máscara
			if k, ok := bitmapImage(ii.Mask).(*image.RGBA); ok && k.Rect == rgba.Rect {
				for i := 0; i < len(rgba.Pix); i += 4 {
					if k.Pix[i] != 0 {
						copy(rgba.Pix[i:i+4], []byte{0, 0, 0, 0})
					}
				}
			}
		}
		img = m
	})
	if img == nil {
		return ""
	}
	return dataURI(img)
}

var (
	imageSet = windows.GUID{Data1: 0x6444048f, Data2: 0x4c8b, Data3: 0x11d1, Data4: [8]byte{0x8b, 0x70, 0x08, 0x00, 0x36, 0xb1, 0x1a, 0x03}}
	videoSet = windows.GUID{Data1: 0x64440491, Data2: 0x4c8b, Data3: 0x11d1, Data4: [8]byte{0x8b, 0x70, 0x08, 0x00, 0x36, 0xb1, 0x1a, 0x03}}
	audioSet = windows.GUID{Data1: 0x64440490, Data2: 0x4c8b, Data3: 0x11d1, Data4: [8]byte{0x8b, 0x70, 0x08, 0x00, 0x36, 0xb1, 0x1a, 0x03}}
)

// mediaInfo lee las medidas y lo que dura, lo mismo que sale en Propiedades → Detalles.
func mediaInfo(path string) (w, h, secs int) {
	onShell(func() {
		var s unsafe.Pointer
		r, _, _ := procSHPropertyStore.Call(uintptr(unsafe.Pointer(ptr(path))), 0, 0, uintptr(unsafe.Pointer(&iidPropertyStore)), uintptr(unsafe.Pointer(&s)))
		if int32(r) < 0 || s == nil {
			return
		}
		defer comCall(s, 2)
		get := func(set windows.GUID, id uint32) uint64 {
			k, v := propertyKey{set, id}, propVariant{}
			if r := comCall(s, 5, uintptr(unsafe.Pointer(&k)), uintptr(unsafe.Pointer(&v))); int32(r) < 0 {
				return 0
			}
			switch v.vt {
			case 19: // VT_UI4
				return v.value & 0xFFFFFFFF
			case 21: // VT_UI8
				return v.value
			}
			return 0
		}
		w, h = int(get(imageSet, 3)), int(get(imageSet, 4))
		if w == 0 {
			w, h = int(get(videoSet, 3)), int(get(videoSet, 4))
		}
		secs = int((get(audioSet, 3) + 5e6) / 1e7)
	})
	return w, h, secs
}

// La parte de Windows que hace las miniaturas pide su propio hilo, y con un archivo estropeado
// puede quedarse colgada: pasado un rato se sigue sin ella, con otro hilo.
var (
	shellOnce sync.Once
	shellJobs chan func()
)

const shellWait = 6 * time.Second

func shellThread() {
	goruntime.LockOSThread()
	if windows.CoInitializeEx(0, windows.COINIT_APARTMENTTHREADED|windows.COINIT_DISABLE_OLE1DDE) == nil {
		defer windows.CoUninitialize()
	}
	for f := range shellJobs {
		f()
	}
}

func onShell(f func()) bool {
	shellOnce.Do(func() {
		shellJobs = make(chan func())
		go shellThread()
		go shellThread()
	})
	limit := time.NewTimer(shellWait)
	defer limit.Stop()
	done := make(chan struct{})
	select {
	case shellJobs <- func() { defer close(done); f() }:
	case <-limit.C:
		return false
	}
	select {
	case <-done:
		return true
	case <-limit.C:
		go shellThread() // ese hilo se queda esperando; entra otro en su lugar
		return false
	}
}

// ---------- PDF ----------

// La primera página la dibuja el lector de PDF que lleva Windows dentro. Se le pide por
// PowerShell, sin ventana, y devuelve la imagen sin dejar ningún archivo.
const pdfScript = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Data.Pdf.PdfDocument, Windows.Data.Pdf, ContentType = WindowsRuntime]
$m = [System.WindowsRuntimeSystemExtensions].GetMethods() | ? { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 }
$op = $m | ? { $_.GetParameters()[0].ParameterType.Name -like 'IAsyncOperation*1' } | select -First 1
$act = $m | ? { $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction' } | select -First 1
function Ras($s) { [System.IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($s) }
$fs = New-Object IO.FileStream($env:TURBOCUT_PDF, 'Open', 'Read', 'ReadWrite, Delete')
$t = $op.MakeGenericMethod([Windows.Data.Pdf.PdfDocument]).Invoke($null, @([Windows.Data.Pdf.PdfDocument]::LoadFromStreamAsync((Ras $fs))))
$null = $t.Wait(-1)
$page = $t.Result.GetPage(0)
$o = New-Object Windows.Data.Pdf.PdfPageRenderOptions
$f = [int]$env:TURBOCUT_PDF_MAX / [math]::Max($page.Size.Width, $page.Size.Height)
$o.DestinationWidth = [uint32][math]::Max(1, $page.Size.Width * $f)
$o.DestinationHeight = [uint32][math]::Max(1, $page.Size.Height * $f)
$out = New-Object IO.MemoryStream
$ras = Ras $out
$null = $act.Invoke($null, @($page.RenderToStreamAsync($ras, $o))).Wait(-1)
$null = $ras.FlushAsync()
[Console]::Out.WriteLine($t.Result.PageCount)
[Console]::Out.Write([Convert]::ToBase64String($out.ToArray()))
`

var (
	pdfMu   sync.Mutex
	pdfLast struct { // el último, por si se pide otra vez igual
		key, img string
		pages    int
	}
)

func pdfPage(ctx context.Context, path string, size int) (string, int) {
	st, err := os.Stat(longPath(path))
	if err != nil {
		return "", 0
	}
	key := strings.Join([]string{path, strconv.Itoa(size), st.ModTime().String()}, "|")
	pdfMu.Lock()
	defer pdfMu.Unlock()
	if pdfLast.key == key {
		return pdfLast.img, pdfLast.pages
	}
	if ctx.Err() != nil {
		return "", 0
	}
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	sys, err := windows.GetSystemDirectory()
	if err != nil {
		return "", 0
	}
	cmd := exec.CommandContext(ctx, filepath.Join(sys, `WindowsPowerShell\v1.0\powershell.exe`), "-NoLogo", "-NoProfile", "-NonInteractive", "-Command", pdfScript)
	cmd.Env = append(os.Environ(), "TURBOCUT_PDF="+path, "TURBOCUT_PDF_MAX="+strconv.Itoa(size))
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: windows.CREATE_NO_WINDOW}
	out, err := cmd.Output()
	if err != nil {
		return "", 0
	}
	count, img, ok := strings.Cut(string(out), "\n")
	pages, _ := strconv.Atoi(strings.TrimSpace(count))
	if img = strings.TrimSpace(img); !ok || pages == 0 || img == "" {
		return "", 0
	}
	pdfLast.key, pdfLast.img, pdfLast.pages = key, "data:image/png;base64,"+img, pages
	return pdfLast.img, pages
}
