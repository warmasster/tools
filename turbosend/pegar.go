package main

// Pegar con Ctrl+V: los archivos copiados del Explorador se mandan desde donde están, y las
// capturas se guardan en una carpeta propia, que se vacía al retirar el envío.

import (
	"encoding/base64"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

// Pegado es algo que espera encima del campo a que se pulse «Enviar».
type Pegado struct {
	Path string `json:"path"`
	Name string `json:"name"`
	Size int64  `json:"size"`
	Dir  bool   `json:"dir"`
}

var (
	procOpenClipboard  = user32.NewProc("OpenClipboard")
	procCloseClipboard = user32.NewProc("CloseClipboard")
	procGetClipboard   = user32.NewProc("GetClipboardData")
	procDragQueryFile  = shell32.NewProc("DragQueryFileW")
)

// rutasCopiadas lee los archivos copiados en el Explorador. Es una variable para que las
// pruebas no toquen el portapapeles.
var rutasCopiadas = func() []string {
	if enPruebas() {
		return nil
	}
	abierto := false
	for range 10 { // otro programa puede tenerlo cogido un momento
		if ok, _, _ := procOpenClipboard.Call(0); ok != 0 {
			abierto = true
			break
		}
		time.Sleep(20 * time.Millisecond)
	}
	if !abierto {
		return nil
	}
	defer procCloseClipboard.Call()
	const cfHdrop = 15
	h, _, _ := procGetClipboard.Call(cfHdrop)
	if h == 0 {
		return nil
	}
	n, _, _ := procDragQueryFile.Call(h, 0xFFFFFFFF, 0, 0)
	var out []string
	for i := range min(n, 5000) {
		ln, _, _ := procDragQueryFile.Call(h, i, 0, 0)
		if ln == 0 {
			continue
		}
		buf := make([]uint16, ln+1)
		procDragQueryFile.Call(h, i, uintptr(unsafe.Pointer(&buf[0])), ln+1)
		out = append(out, windows.UTF16ToString(buf))
	}
	return out
}

func pegadoDe(p string) (Pegado, bool) {
	st, err := os.Stat(p)
	if err != nil {
		return Pegado{}, false
	}
	return Pegado{Path: p, Name: filepath.Base(p), Size: st.Size(), Dir: st.IsDir()}, true
}

// ClipboardFiles son los archivos que hay copiados ahora mismo.
func (a *App) ClipboardFiles() []Pegado {
	out := []Pegado{}
	for _, p := range realPaths(rutasCopiadas()) {
		if v, ok := pegadoDe(p); ok {
			out = append(out, v)
		}
	}
	return out
}

func (a *App) pegadoDir() string { return filepath.Join(a.dir, "pegado") }

// SavePasted guarda una captura (o una imagen copiada de otro programa) para mandarla.
func (a *App) SavePasted(name, data64 string) (Pegado, error) {
	data, err := base64.StdEncoding.DecodeString(data64)
	if err != nil || len(data) == 0 {
		return Pegado{}, errors.New("No se ha podido leer lo que has copiado. Prueba a copiarlo otra vez.")
	}
	ext := strings.ToLower(filepath.Ext(safeComponent(name)))
	if !extFoto[ext] {
		ext = ".png"
	}
	// Una carpeta para cada una: así puede llamarse como toca aunque haya otra igual.
	dir := filepath.Join(a.pegadoDir(), newID())
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return Pegado{}, errors.New("No se ha podido guardar la captura: " + err.Error())
	}
	p := filepath.Join(dir, "Captura "+time.Now().Format("2006-01-02 15.04.05")+ext)
	if err := guardaBytes(p, data); err != nil {
		return Pegado{}, errors.New("No se ha podido guardar la captura: " + err.Error())
	}
	v, _ := pegadoDe(p)
	return v, nil
}

// DropPasted descarta algo pegado que al final no se manda. Solo borra lo que es de aquí.
func (a *App) DropPasted(p string) { a.borraPegado([]string{p}) }

func (a *App) borraPegado(paths []string) {
	base := strings.ToLower(filepath.Clean(a.pegadoDir())) + `\`
	for _, p := range paths {
		p = filepath.Clean(p)
		dir := filepath.Dir(p)
		if strings.HasPrefix(strings.ToLower(p), base) && strings.EqualFold(filepath.Dir(dir), a.pegadoDir()) {
			os.RemoveAll(dir)
		}
	}
}

// SendPasted manda lo pegado.
func (a *App) SendPasted(room string, paths []string) error {
	if paths = realPaths(paths); len(paths) == 0 {
		return errors.New("No hay nada que enviar.")
	}
	go a.sendPaths(room, paths)
	return nil
}

// limpiaPegado borra al arrancar las capturas que no están en ningún envío.
func (a *App) limpiaPegado() {
	entries, err := os.ReadDir(a.pegadoDir())
	list := a.shares.List()
	if err != nil || len(list) == 0 { // sin envíos puede ser que no se hayan podido leer
		return
	}
	usadas := map[string]bool{}
	for _, sh := range list {
		for _, s := range sh.Sources {
			usadas[strings.ToLower(filepath.Dir(s))] = true
		}
	}
	for _, e := range entries {
		dir := filepath.Join(a.pegadoDir(), e.Name())
		st, err := e.Info()
		if err == nil && e.IsDir() && !usadas[strings.ToLower(dir)] && time.Since(st.ModTime()) > 24*time.Hour {
			os.RemoveAll(dir)
		}
	}
}
