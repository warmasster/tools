package main

// «Pegar como archivo»: lo copiado (captura, texto o enlace) se guarda como archivo en
// la carpeta y queda seleccionado con el nombre listo para cambiarlo. Sin ventanas.

import (
	"bytes"
	"encoding/binary"
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"time"
	"unicode/utf16"
	"unsafe"

	"golang.org/x/sys/windows"
)

var (
	procOpenClipboard      = user32.NewProc("OpenClipboard")
	procCloseClipboard     = user32.NewProc("CloseClipboard")
	procGetClipboardData   = user32.NewProc("GetClipboardData")
	procIsClipboardFormat  = user32.NewProc("IsClipboardFormatAvailable")
	procRegisterClipFormat = user32.NewProc("RegisterClipboardFormatW")
	procGlobalLock         = kernel32.NewProc("GlobalLock")
	procGlobalUnlock       = kernel32.NewProc("GlobalUnlock")
	procGlobalSize         = kernel32.NewProc("GlobalSize")
	procGlobalAlloc        = kernel32.NewProc("GlobalAlloc")
	procEmptyClipboard     = user32.NewProc("EmptyClipboard")
	procSetClipboardData   = user32.NewProc("SetClipboardData")
	procMessageBox         = user32.NewProc("MessageBoxW")
	procMessageBeep        = user32.NewProc("MessageBeep")
)

const (
	cfUnicodeText = 13
	cfDIB         = 8
	cfDIBV5       = 17
	cfHDROP       = 15
)

func msgBox(title, text string, icon uint32) {
	t, _ := windows.UTF16PtrFromString(title)
	m, _ := windows.UTF16PtrFromString(text)
	procMessageBox.Call(0, uintptr(unsafe.Pointer(m)), uintptr(unsafe.Pointer(t)), uintptr(icon|0x00040000)) // MB_TOPMOST
}

func pasteAsFile(dir string) {
	p, err := pasteInto(dir)
	if err != nil {
		msgBox("Pegar como archivo", err.Error(), 0x40)
		return
	}
	if isDesktop(filepath.Dir(p)) {
		return // en el escritorio aparece solo; abrir una ventana sería un estorbo
	}
	selectInExplorer(p, true)
}

// PasteInto hace lo mismo desde la ventana de inicio y da el archivo creado.
func (a *App) PasteInto(dir string) (string, error) { return pasteInto(dir) }

func pasteInto(dir string) (string, error) {
	dir = strings.Trim(dir, `"`)
	if len(dir) == 2 && dir[1] == ':' { // la raíz de una unidad llega como «E:»
		dir += `\`
	}
	if st, err := os.Stat(dir); err != nil || !st.IsDir() {
		return "", errors.New("No se encuentra la carpeta.")
	}
	data, ext, base, err := leePortapapeles()
	if err != nil {
		return "", err
	}
	name := fmt.Sprintf("%s %s.%s", base, time.Now().Format("02-01-2006 15.04"), ext)
	// Nombre libre reservado al crear: dos pegados a la vez no se pisan.
	p, f, err := createExclusive(dir, cleanFileName(name))
	if err == nil {
		_, err = f.Write(data)
		if cerr := f.Close(); err == nil {
			err = cerr
		}
		if err != nil {
			os.Remove(p)
		}
	}
	if err != nil {
		return "", errors.New("No se ha podido guardar en esa carpeta: " + seguido(porQueNo(err)) + ".")
	}
	notifyCreated(p)
	return p, nil
}

func isDesktop(dir string) bool {
	d, err := windows.KnownFolderPath(windows.FOLDERID_Desktop, 0)
	return err == nil && strings.EqualFold(filepath.Clean(d), filepath.Clean(dir))
}

func notifyCreated(p string) {
	pp, _ := windows.UTF16PtrFromString(p)
	procSHChangeNotify.Call(0x00000002, 0x0005|0x1000, uintptr(unsafe.Pointer(pp)), 0) // SHCNE_CREATE
}

func clipBytes(format uintptr) []byte {
	h, _, _ := procGetClipboardData.Call(format)
	if h == 0 {
		return nil
	}
	ptr, _, _ := procGlobalLock.Call(h)
	if ptr == 0 {
		return nil
	}
	defer procGlobalUnlock.Call(h)
	n, _, _ := procGlobalSize.Call(h)
	out := make([]byte, n)
	copy(out, unsafe.Slice((*byte)(*(*unsafe.Pointer)(unsafe.Pointer(&ptr))), n))
	return out
}

func hasFormat(f uintptr) bool {
	r, _, _ := procIsClipboardFormat.Call(f)
	return r != 0
}

// leePortapapeles es readClipboard; las pruebas ponen otro: lo copiado de verdad no se toca.
var leePortapapeles = readClipboard

// readClipboard devuelve el contenido a guardar, su extensión y el nombre base.
func readClipboard() ([]byte, string, string, error) {
	runtime.LockOSThread() // el portapapeles es del hilo que lo abre
	defer runtime.UnlockOSThread()
	var opened bool
	for i := 0; i < 10; i++ { // otro programa puede tenerlo abierto un instante
		if r, _, _ := procOpenClipboard.Call(0); r != 0 {
			opened = true
			break
		}
		time.Sleep(30 * time.Millisecond)
	}
	if !opened {
		return nil, "", "", errors.New("No se pudo leer lo copiado. Vuelve a intentarlo.")
	}
	defer procCloseClipboard.Call()

	pngName, _ := windows.UTF16PtrFromString("PNG")
	cfPNG, _, _ := procRegisterClipFormat.Call(uintptr(unsafe.Pointer(pngName)))
	if cfPNG != 0 && hasFormat(cfPNG) {
		if b := clipBytes(cfPNG); len(b) > 8 && bytes.HasPrefix(b, []byte("\x89PNG")) {
			return b, "png", "Captura", nil
		}
	}
	for _, f := range []uintptr{cfDIBV5, cfDIB} {
		if hasFormat(f) {
			if b := clipBytes(f); len(b) > 40 {
				if img, err := dibToImage(b); err == nil {
					var buf bytes.Buffer
					enc := png.Encoder{CompressionLevel: png.BestSpeed}
					if enc.Encode(&buf, img) == nil {
						return buf.Bytes(), "png", "Captura", nil
					}
				}
			}
		}
	}
	if hasFormat(cfUnicodeText) {
		b := clipBytes(cfUnicodeText)
		u := make([]uint16, len(b)/2)
		for i := range u {
			u[i] = binary.LittleEndian.Uint16(b[i*2:])
		}
		for i, c := range u {
			if c == 0 {
				u = u[:i]
				break
			}
		}
		text := string(utf16.Decode(u))
		t := strings.TrimSpace(text)
		if t == "" {
			return nil, "", "", errors.New("Lo copiado está vacío.")
		}
		if link := asURL(t); link != nil {
			body := "[InternetShortcut]\r\nURL=" + link.String() + "\r\n"
			host := strings.TrimPrefix(link.Hostname(), "www.")
			return []byte(body), "url", "Enlace " + host, nil
		}
		text = strings.ReplaceAll(strings.ReplaceAll(text, "\r\n", "\n"), "\n", "\r\n")
		return []byte(text), "txt", "Texto", nil
	}
	if hasFormat(cfHDROP) {
		return nil, "", "", errors.New("Lo copiado son archivos: para eso usa «Pegar» normal.")
	}
	return nil, "", "", errors.New("No hay nada copiado que se pueda guardar como archivo.\n\nCopia una captura, un texto o un enlace y vuelve a probar.")
}

// dropFiles es una lista de archivos como la quiere el portapapeles (DROPFILES).
func dropFiles(paths []string) []byte {
	var b bytes.Buffer
	binary.Write(&b, binary.LittleEndian, [5]uint32{20, 0, 0, 0, 1}) // dónde empieza la lista, sin punto, en Unicode
	for _, p := range paths {
		binary.Write(&b, binary.LittleEndian, append(utf16.Encode([]rune(p)), 0))
	}
	b.Write([]byte{0, 0})
	return b.Bytes()
}

// CopyFiles deja esos archivos copiados, como «Copiar» en el Explorador: luego se pegan en una
// carpeta o en un chat.
func (a *App) CopyFiles(paths []string) error {
	for _, p := range paths {
		if _, err := os.Stat(p); err != nil {
			return errors.New("«" + filepath.Base(p) + "» ya no está ahí")
		}
	}
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	no := errors.New("Otro programa está usando lo copiado. Vuelve a intentarlo")
	ok := false
	for i := 0; i < 10 && !ok; i++ {
		if r, _, _ := procOpenClipboard.Call(a.hwnd); r != 0 {
			ok = true
		} else {
			time.Sleep(30 * time.Millisecond)
		}
	}
	if !ok {
		return no
	}
	defer procCloseClipboard.Call()
	procEmptyClipboard.Call()
	data := dropFiles(paths)
	h, _, _ := procGlobalAlloc.Call(0x2, uintptr(len(data))) // GMEM_MOVEABLE
	if h == 0 {
		return no
	}
	ptr, _, _ := procGlobalLock.Call(h)
	if ptr == 0 {
		return no
	}
	copy(unsafe.Slice((*byte)(*(*unsafe.Pointer)(unsafe.Pointer(&ptr))), len(data)), data)
	procGlobalUnlock.Call(h)
	if r, _, _ := procSetClipboardData.Call(cfHDROP, h); r == 0 {
		return no
	}
	return nil
}

func asURL(t string) *url.URL {
	if strings.ContainsAny(t, " \n\t") || len(t) > 4000 {
		return nil
	}
	u, err := url.Parse(t)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return nil
	}
	return u
}

// dibToImage convierte un DIB del portapapeles (32 o 24 bits) en imagen.
func dibToImage(b []byte) (image.Image, error) {
	hdr := binary.LittleEndian.Uint32(b[0:])
	w := int(int32(binary.LittleEndian.Uint32(b[4:])))
	h := int(int32(binary.LittleEndian.Uint32(b[8:])))
	bpp := int(binary.LittleEndian.Uint16(b[14:]))
	comp := binary.LittleEndian.Uint32(b[16:])
	clrUsed := int(binary.LittleEndian.Uint32(b[32:]))
	if w <= 0 || h == 0 || w > 30000 || (bpp != 32 && bpp != 24) {
		return nil, errors.New("formato de imagen no soportado")
	}
	topDown := h < 0
	if topDown {
		h = -h
	}
	off := int(hdr)
	if comp == 3 && hdr == 40 { // BI_BITFIELDS: tres máscaras detrás de la cabecera
		off += 12
	}
	off += clrUsed * 4
	stride := ((w*bpp + 31) / 32) * 4
	if off+stride*h > len(b) {
		return nil, errors.New("imagen incompleta")
	}
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	// Muchas apps ponen el canal alfa a 0 en capturas opacas: si todo es 0, es opaca.
	alphaUsed := false
	if bpp == 32 {
		for y := 0; y < h && !alphaUsed; y++ {
			row := b[off+y*stride:]
			for x := 0; x < w; x++ {
				if row[x*4+3] != 0 {
					alphaUsed = true
					break
				}
			}
		}
	}
	for y := 0; y < h; y++ {
		sy := y
		if !topDown {
			sy = h - 1 - y
		}
		row := b[off+sy*stride:]
		for x := 0; x < w; x++ {
			var c color.NRGBA
			if bpp == 32 {
				p := row[x*4:]
				c = color.NRGBA{p[2], p[1], p[0], 255}
				if alphaUsed {
					c.A = p[3]
				}
			} else {
				p := row[x*3:]
				c = color.NRGBA{p[2], p[1], p[0], 255}
			}
			img.SetNRGBA(x, y, c)
		}
	}
	return img, nil
}

var _ = procMessageBeep
