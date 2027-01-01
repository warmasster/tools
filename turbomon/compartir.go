package main

// Compartir una partida: la imagen la dibuja la ventana y aquí se copia o se guarda; los
// datos salen en un CSV que abre Excel. Nunca llevan el usuario, rutas ni el nombre del .exe.

import (
	"bytes"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"image"
	"image/draw"
	"image/png"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
	"unsafe"

	"github.com/wailsapp/wails/v2/pkg/runtime"
	"golang.org/x/sys/windows"
)

var (
	procOpenClipboard    = user32.NewProc("OpenClipboard")
	procCloseClipboard   = user32.NewProc("CloseClipboard")
	procEmptyClipboard   = user32.NewProc("EmptyClipboard")
	procSetClipboardData = user32.NewProc("SetClipboardData")
	procRegisterFormat   = user32.NewProc("RegisterClipboardFormatW")
	procGlobalAlloc      = kernel32.NewProc("GlobalAlloc")
	procGlobalLock       = kernel32.NewProc("GlobalLock")
	procGlobalUnlock     = kernel32.NewProc("GlobalUnlock")
	procGlobalFree       = kernel32.NewProc("GlobalFree")
	procMoveMemory       = kernel32.NewProc("RtlMoveMemory")
)

// leePNG entiende lo que da canvas.toDataURL().
func leePNG(dataURL string) ([]byte, image.Image, error) {
	_, b64, ok := strings.Cut(dataURL, "base64,")
	b, err := base64.StdEncoding.DecodeString(b64)
	if !ok || err != nil {
		return nil, nil, errors.New("la imagen no ha llegado bien. Vuelve a probar")
	}
	im, err := png.Decode(bytes.NewReader(b))
	if err != nil {
		return nil, nil, errors.New("la imagen no ha llegado bien. Vuelve a probar")
	}
	return b, im, nil
}

// aDIB la pasa al formato de imagen del portapapeles (CF_DIB): cabecera y filas BGRA de abajo arriba.
func aDIB(im image.Image) []byte {
	r := im.Bounds()
	w, h := r.Dx(), r.Dy()
	px := image.NewRGBA(image.Rect(0, 0, w, h))
	draw.Draw(px, px.Bounds(), im, r.Min, draw.Src)
	var b bytes.Buffer
	binary.Write(&b, binary.LittleEndian, struct {
		Size              uint32
		W, H              int32
		Planes, Bits      uint16
		Compression, Len  uint32
		XPpm, YPpm        int32
		ClrUsed, ClrImpor uint32
	}{40, int32(w), int32(h), 1, 32, 0, uint32(w * h * 4), 3780, 3780, 0, 0})
	for y := h - 1; y >= 0; y-- {
		row := px.Pix[y*px.Stride : y*px.Stride+w*4]
		for x := 0; x < len(row); x += 4 {
			b.Write([]byte{row[x+2], row[x+1], row[x], 255})
		}
	}
	return b.Bytes()
}

func ponEnPortapapeles(formato uintptr, b []byte) error {
	h, _, err := procGlobalAlloc.Call(0x0002, uintptr(len(b))) // GMEM_MOVEABLE
	if h == 0 {
		return err
	}
	p, _, err := procGlobalLock.Call(h)
	if p == 0 {
		procGlobalFree.Call(h)
		return err
	}
	procMoveMemory.Call(p, uintptr(unsafe.Pointer(&b[0])), uintptr(len(b)))
	procGlobalUnlock.Call(h)
	if r, _, err := procSetClipboardData.Call(formato, h); r == 0 {
		procGlobalFree.Call(h)
		return err
	}
	return nil // ahora es de Windows: no se libera
}

// CopyImage copia la imagen de una partida (para pegarla en un chat).
func (a *App) CopyImage(dataURL string) error {
	raw, im, err := leePNG(dataURL)
	if err != nil {
		return err
	}
	ok := false
	for i := 0; i < 20 && !ok; i++ { // otro programa puede tenerlo abierto un instante
		r, _, _ := procOpenClipboard.Call(0)
		if ok = r != 0; !ok {
			time.Sleep(25 * time.Millisecond)
		}
	}
	if !ok {
		return errors.New("otro programa está usando el portapapeles. Vuelve a probar")
	}
	defer procCloseClipboard.Call()
	procEmptyClipboard.Call()
	n, _ := windows.UTF16PtrFromString("PNG")
	if f, _, _ := procRegisterFormat.Call(uintptr(unsafe.Pointer(n))); f != 0 {
		ponEnPortapapeles(f, raw)
	}
	if ponEnPortapapeles(8, aDIB(im)) != nil { // CF_DIB
		return errors.New("Windows no ha dejado copiar la imagen. Prueba a guardarla")
	}
	return nil
}

// preguntaDonde abre la ventana de guardar («» si se cancela). Las pruebas ponen otra.
var preguntaDonde = func(a *App, nombre, tipo, ext string) (string, error) {
	return runtime.SaveFileDialog(a.ctx, runtime.SaveDialogOptions{
		Title: "Guardar partida", DefaultFilename: nombre + ext, CanCreateDirectories: true,
		Filters: []runtime.FileFilter{{DisplayName: tipo, Pattern: "*" + ext}},
	})
}

func (a *App) guardaComo(nombre, tipo, ext string, b []byte) (string, error) {
	path, err := preguntaDonde(a, nombre, tipo, ext)
	if err != nil {
		return "", errors.New("no se ha podido abrir la ventana de guardar: " + err.Error())
	}
	if path == "" {
		return "", nil
	}
	if !strings.EqualFold(filepath.Ext(path), ext) {
		path += ext
	}
	if err := escribeSeguro(path, b); err != nil {
		if errors.Is(err, os.ErrPermission) {
			return "", errors.New("no se puede escribir ahí. Si lo tienes abierto en otro programa, ciérralo; si no, elige otra carpeta")
		}
		return "", errors.New("no se ha podido guardar: " + err.Error())
	}
	return filepath.Base(path), nil
}

// SaveImage guarda la imagen de una partida donde diga el usuario. Devuelve el nombre («» = cancelado).
func (a *App) SaveImage(id, dataURL string) (string, error) {
	raw, _, err := leePNG(dataURL)
	if err != nil {
		return "", err
	}
	r, err := a.partida(id)
	if err != nil {
		return "", err
	}
	return a.guardaComo(nombreArchivo(r), "Imagen", ".png", raw)
}

// SaveData guarda los datos de una partida para una hoja de cálculo.
func (a *App) SaveData(id string) (string, error) {
	r, err := a.partida(id)
	if err != nil {
		return "", err
	}
	return a.guardaComo(nombreArchivo(r), "Hoja de cálculo", ".csv", partidaCSV(r))
}

func (a *App) partida(id string) (SessionRecord, error) {
	var r SessionRecord
	raw, err := a.Session(id)
	if err == nil {
		err = json.Unmarshal(raw, &r)
	}
	return r, err
}

func nombreArchivo(r SessionRecord) string {
	n := strings.Map(func(c rune) rune {
		if c < 32 || strings.ContainsRune(`<>:"/\|?*`, c) {
			return -1
		}
		return c
	}, r.Game)
	return strings.TrimSpace(n) + " " + time.Unix(r.Start, 0).Format("2006-01-02 15.04")
}

// partidaCSV: primero el resumen y debajo la gráfica, punto a punto. Con punto y coma y coma
// decimal, que es lo que entiende Excel en español.
func partidaCSV(r SessionRecord) []byte {
	var b strings.Builder
	b.WriteString("\uFEFF") // para que Excel vea bien las tildes
	fila := func(c ...string) {
		for i, s := range c {
			if s != "" && strings.ContainsRune("=+-@", rune(s[0])) && !esNumero(s) {
				s = "'" + s // que Excel no lo tome por una fórmula
			}
			if strings.ContainsAny(s, ";\"\r\n") {
				s = `"` + strings.ReplaceAll(s, `"`, `""`) + `"`
			}
			if i > 0 {
				b.WriteByte(';')
			}
			b.WriteString(s)
		}
		b.WriteString("\r\n")
	}
	num := func(v float64) string {
		return strings.Replace(strconv.FormatFloat(v, 'f', -1, 64), ".", ",", 1)
	}
	dato := func(k string, v float64) {
		if v != 0 {
			fila(k, num(v))
		}
	}
	fila("Juego", r.Game)
	fila("Empezó", time.Unix(r.Start, 0).Format("02/01/2006 15:04"))
	if r.Note != "" {
		fila("Nota", r.Note)
	}
	dato("Duración (s)", float64(r.Secs))
	dato("FPS de media", r.FPSAvg)
	dato("1 % bajo (FPS)", r.Low1)
	dato("0,1 % bajo (FPS)", r.Low01)
	if r.Stutter != nil {
		fila("Tirones", strconv.Itoa(r.Stutter.Hitches))
	}
	for _, x := range []struct {
		n string
		s Stat
	}{{"Procesador (%)", r.CPU}, {"Gráfica (%)", r.GPU}, {"Memoria (GB)", r.RAM}, {"Memoria de la gráfica (GB)", r.VRAM},
		{"Temperatura del procesador (°C)", r.CPUTemp}, {"Temperatura de la gráfica (°C)", r.GPUTemp}} {
		if x.s.Max > 0 {
			fila(x.n, num(x.s.Avg), "máximo", num(x.s.Max))
		}
	}
	if len(r.Segments) > 0 {
		fila()
		fila("Tramo", "Empieza (s)", "Dura (s)", "FPS", "1 % bajo", "Tirones")
		for _, t := range r.Segments {
			fila(strconv.Itoa(t.N), strconv.Itoa(t.At), strconv.Itoa(t.Secs), num(t.FPSAvg), num(t.Low1), strconv.Itoa(t.Hitches))
		}
	}
	if s := r.Series; s != nil && len(s.FPS) > 0 {
		fila()
		fila("Segundo", "FPS", "Procesador (%)", "Gráfica (%)", "Memoria (GB)")
		v := func(l []float32, i int) string {
			if i >= len(l) {
				return ""
			}
			return strings.Replace(strconv.FormatFloat(float64(l[i]), 'f', -1, 32), ".", ",", 1)
		}
		for i := range s.FPS {
			fila(strconv.Itoa(i*s.Step), v(s.FPS, i), v(s.CPU, i), v(s.GPU, i), v(s.RAM, i))
		}
	}
	return []byte(b.String())
}

func esNumero(s string) bool {
	_, err := strconv.ParseFloat(strings.Replace(s, ",", ".", 1), 64)
	return err == nil
}
