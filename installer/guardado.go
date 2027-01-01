package main

// Guardado a prueba de fallos. Este archivo es igual en todas las herramientas (lo
// comprueba el QA): si se cambia aquí, hay que copiarlo a las demás.
//
// Reglas:
//   - Se escribe en un temporal, se fuerza al disco y se cambia de golpe: si se va la
//     luz queda entero lo de antes o lo de ahora, nunca medio archivo.
//   - Lo anterior se queda en «archivo.bak».
//   - Un archivo dañado se aparta («.dañado-fecha») y se recupera el .bak.
//   - Uno que existe pero ahora no se deja leer (antivirus, OneDrive, otro programa) no
//     está vacío: no se guarda encima sin dejar antes una copia aparte.

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

var (
	// errDañado: el archivo estaba dañado, se ha apartado y no había copia que valiera.
	errDañado = errors.New("el archivo estaba dañado")
	// errNoLeido: el archivo está pero ahora no se puede leer.
	errNoLeido = errors.New("ahora mismo no se puede leer")

	guardaMu    sync.Mutex
	sinLeer     = map[string]bool{} // archivos que no se dejaron leer: no se pisan a ciegas
	avisosDatos []string
)

// leeConPaciencia lee un archivo aunque otro programa lo tenga cogido un momento.
func leeConPaciencia(path string) ([]byte, error) {
	for i := 0; ; i++ {
		b, err := os.ReadFile(path)
		if err == nil || errors.Is(err, os.ErrNotExist) || i >= 10 {
			return b, err
		}
		time.Sleep(80 * time.Millisecond)
	}
}

func sello() string { return time.Now().Format("20060102-150405") }

// aparta cambia de nombre (o copia, si copia es true) un archivo sin pisar nada.
func aparta(path, motivo string, copia bool) string {
	for i := 0; i < 50; i++ {
		dst := path + "." + motivo + "-" + sello()
		if i > 0 {
			dst += fmt.Sprintf("-%d", i)
		}
		if _, err := os.Lstat(dst); err == nil {
			continue
		}
		if !copia {
			if os.Rename(path, dst) == nil {
				return dst
			}
			return ""
		}
		b, err := os.ReadFile(path)
		if err != nil || os.WriteFile(dst, b, 0o600) != nil {
			return ""
		}
		return dst
	}
	return ""
}

// loadJSON lee path en v. Devuelve nil si se ha leído (también si ha salido de la copia
// .bak), os.ErrNotExist si no hay nada guardado, errDañado o errNoLeido.
func loadJSON(path string, v any) error {
	guardaMu.Lock()
	defer guardaMu.Unlock()
	b, err := leeConPaciencia(path)
	if errors.Is(err, os.ErrNotExist) {
		return os.ErrNotExist
	}
	if err != nil {
		sinLeer[path] = true
		avisosDatos = append(avisosDatos, fmt.Sprintf("No se ha podido leer «%s» (%v). Lo guardado sigue en su sitio: cierra el programa y vuelve a abrirlo.", filepath.Base(path), err))
		return errNoLeido
	}
	delete(sinLeer, path)
	b = bytes.TrimPrefix(b, []byte("\xef\xbb\xbf")) // el Bloc de notas la pone al guardar
	if json.Valid(b) {
		if json.Unmarshal(b, v) != nil {
			// Se entiende casi todo, pero algún dato es de otro tipo (otra versión): se sigue
			// con lo que vale y queda una copia de lo que había.
			aparta(path, "anterior", true)
		}
		return nil
	}
	lugar := aparta(path, "dañado", false)
	bak, err := os.ReadFile(path + ".bak")
	if err == nil && json.Valid(bak) {
		json.Unmarshal(bak, v)
		_ = escribeSeguro(path, bak)
		avisosDatos = append(avisosDatos, fmt.Sprintf("«%s» estaba dañado. Se ha recuperado la copia anterior.", filepath.Base(path)))
		return nil
	}
	if lugar == "" {
		sinLeer[path] = true // no se ha podido apartar: al guardar se hará una copia antes
	}
	avisosDatos = append(avisosDatos, fmt.Sprintf("«%s» estaba dañado y no había una copia. No se ha borrado: está en %s", filepath.Base(path), filepath.Dir(path)))
	return errDañado
}

// saveJSON guarda v en path y deja lo que había en path.bak.
func saveJSON(path string, v any) error {
	b, err := json.MarshalIndent(v, "", " ")
	if err != nil {
		return err
	}
	return guardaBytes(path, b)
}

// guardaBytes es saveJSON para algo que ya es JSON.
func guardaBytes(path string, b []byte) error {
	guardaMu.Lock()
	defer guardaMu.Unlock()
	if sinLeer[path] {
		if _, err := os.Lstat(path); err == nil && aparta(path, "sin-leer", true) == "" {
			return errors.New("no se ha guardado: el archivo de antes no se puede leer y no se quiere perder (" + path + ")")
		}
		delete(sinLeer, path)
	}
	old, err := os.ReadFile(path)
	if err == nil && bytes.Equal(old, b) {
		return nil // no ha cambiado nada
	}
	if err == nil && json.Valid(old) {
		_ = os.WriteFile(path+".bak", old, 0o600)
	}
	return escribeSeguro(path, b)
}

// escribeSeguro cambia el contenido de path de golpe, forzándolo antes al disco.
func escribeSeguro(path string, b []byte) error {
	_ = os.MkdirAll(filepath.Dir(path), 0o755)         // que falte la carpeta no es motivo para perder nada
	tmp := fmt.Sprintf("%s.%d.tmp", path, os.Getpid()) // uno por proceso: dos ventanas no se mezclan
	f, err := os.OpenFile(tmp, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o600)
	if err != nil {
		return err
	}
	_, err = f.Write(b)
	if err == nil {
		err = f.Sync() // sin esto, NTFS puede dejar el archivo vacío si se va la luz
	}
	if e := f.Close(); err == nil {
		err = e
	}
	for i := 0; err == nil; i++ {
		// El antivirus o el buscador de Windows lo pueden tener cogido un instante.
		if err = os.Rename(tmp, path); err == nil {
			return nil
		}
		if i < 15 {
			time.Sleep(40 * time.Millisecond)
			err = nil
		}
	}
	os.Remove(tmp)
	return err
}

// guardaOAvisa guarda y, si no se puede (disco lleno, sin permiso), lo deja apuntado para
// contárselo al usuario. Para cuando no hay nadie esperando el error.
func guardaOAvisa(path string, v any) error {
	err := saveJSON(path, v)
	avisaFallo(path, err)
	return err
}

var yaAvisado = map[string]bool{} // no repetir el mismo aviso mientras siga fallando

func avisaFallo(path string, err error) {
	guardaMu.Lock()
	defer guardaMu.Unlock()
	if err == nil {
		delete(yaAvisado, path)
		return
	}
	if !yaAvisado[path] {
		yaAvisado[path] = true
		avisosDatos = append(avisosDatos, fmt.Sprintf("No se ha podido guardar «%s»: %v", filepath.Base(path), err))
	}
}

// vigilaAvisos enseña lo que haya que contar de los archivos, mientras dure ctx.
func vigilaAvisos(ctx context.Context, enseña func(string)) {
	for t := time.NewTimer(1500 * time.Millisecond); ; t.Reset(5 * time.Second) {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			if a := avisoDatos(); a != "" {
				enseña(a)
			}
		}
	}
}

// avisoDatos devuelve lo que hay que contarle al usuario de sus archivos ("" si nada).
func avisoDatos() string {
	guardaMu.Lock()
	defer guardaMu.Unlock()
	t := strings.Join(avisosDatos, "\n\n")
	avisosDatos = nil
	return t
}

// leeCache y guardaCache son para lo que se puede volver a calcular o a bajar: sin copia
// ni avisos, pero también de golpe.
func leeCache(path string, v any) error {
	b, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	return json.Unmarshal(b, v)
}

func guardaCache(path string, v any) error {
	b, err := json.Marshal(v)
	if err != nil {
		return err
	}
	return escribeSeguro(path, b)
}
