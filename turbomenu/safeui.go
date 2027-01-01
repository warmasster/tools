package main

// «¿Es seguro?» y «¿De dónde salió?» para la interfaz.

import (
	"errors"
	"os"
	"strings"
	"sync"
	"time"

	"turbomenu/internal/safe"
)

// StartSafe analiza el archivo y va mandando resultados con el evento "safe".
func (a *App) StartSafe(path string) {
	ctx, fin := a.newTask("safe")
	gen := a.generacion()
	// La huella solo sale a CIRCL si lo has aceptado.
	opt := safe.Options{NoKnown: getSettings().KnownLookup != "yes"}
	if k := vtKey(); k != "" {
		opt.VT = safe.NewVTClient(k)
	}
	var last time.Time
	opt.OnProgress = func(done, total int64) {
		if time.Since(last) > 150*time.Millisecond && a.actual(gen) {
			last = time.Now()
			a.emit("safe-progress", map[string]int64{"done": done, "total": total})
		}
	}
	go func() {
		defer fin()
		safe.Analyze(ctx, path, opt, func(u safe.Update) {
			if a.actual(gen) && ctx.Err() == nil {
				a.emit("safe", u)
			}
		})
	}()
}

// SetVTKey guarda la clave gratuita de VirusTotal (vacía = quitarla).
func (a *App) SetVTKey(key string) error {
	key = strings.TrimSpace(key)
	if key != "" && !safe.ValidVTKey(key) {
		return errors.New("Esa clave no parece válida: son 64 letras y números")
	}
	return setVTKey(key)
}

// SetKnownLookup guarda si se puede consultar la huella en CIRCL ("yes" o "no").
func (a *App) SetKnownLookup(v string) error {
	if v != "yes" && v != "no" {
		v = ""
	}
	return updateSettings(func(s *Settings) { s.KnownLookup = v })
}

// VTUpload sube el archivo a VirusTotal (el usuario ya ha dado permiso) y espera el análisis.
func (a *App) VTUpload(path string) (*safe.VTReport, error) {
	k := vtKey()
	if k == "" {
		return nil, errors.New("Falta la clave de VirusTotal")
	}
	ctx, fin := a.newTask("vt")
	defer fin()
	return safe.NewVTClient(k).UploadAndWait(ctx, path, func(u safe.VTUpload) { a.emit("vt-upload", u) })
}

// GetOrigin lee de dónde se descargó el archivo.
func (a *App) GetOrigin(path string) (*safe.Origin, error) { return safe.ReadOrigin(path) }

// marcas son las que se han quitado en esta ventana, por si se deshace.
var marcas sync.Map // ruta → []byte

// RemoveMark quita la marca de «descargado de internet». Se guarda para poder devolverla: es lo
// único que dice de dónde salió el archivo.
func (a *App) RemoveMark(path string) error {
	raw, err := os.ReadFile(path + ":Zone.Identifier")
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return errors.New("No se puede leer la marca: el archivo está en uso o no hay permiso")
	}
	err = mismaFecha(path, func() error { return safe.Unblock(path) })
	if err == nil && len(raw) > 0 {
		marcas.Store(path, raw)
	}
	return err
}

// RestoreMark devuelve la marca quitada, tal como estaba.
func (a *App) RestoreMark(path string) error {
	raw, ok := marcas.Load(path)
	if !ok {
		return errors.New("No hay nada que deshacer")
	}
	if _, err := os.Stat(path); err != nil {
		return errors.New("El archivo ya no está ahí")
	}
	if mismaFecha(path, func() error { return os.WriteFile(path+":Zone.Identifier", raw.([]byte), 0o644) }) != nil {
		return errors.New("No se ha podido devolver: el archivo está en uso o no hay permiso")
	}
	marcas.Delete(path)
	return nil
}

// mismaFecha hace f sin que el archivo parezca modificado.
func mismaFecha(path string, f func() error) error {
	st, serr := os.Stat(path)
	err := f()
	if serr == nil && err == nil {
		os.Chtimes(path, time.Time{}, st.ModTime())
	}
	return err
}
