package main

// Lo que se hace con un archivo ya bajado: llevarlo a otra carpeta o mandarlo a la
// Papelera. Nunca se pisa otro archivo ni se borra nada para siempre.

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
)

// enPruebas: lo ha abierto el QA. Ni ventanas, ni la Papelera, ni las Descargas de verdad.
func enPruebas() bool { return os.Getenv("TURBOQA") != "" }

var (
	errGone    = errors.New("El archivo ya no está en su carpeta.")
	errBusy    = errors.New("Lo tiene abierto otro programa. Ciérralo y vuelve a probar.")
	errNoTrash = errors.New("Ese disco no tiene Papelera, así que no se ha borrado. Bórralo tú desde su carpeta.")
	errTrash   = errors.New("Windows no ha podido mandarlo a la Papelera. Bórralo desde su carpeta.")
	errFolder  = errors.New("Windows no deja guardar en esa carpeta. Elige otra.")
)

// regular comprueba que la ruta es un archivo de verdad: ni una carpeta ni un enlace.
func regular(path string) error {
	if !filepath.IsAbs(path) {
		return errGone
	}
	if fi, err := os.Lstat(path); err != nil || !fi.Mode().IsRegular() {
		return errGone
	}
	return nil
}

// moveTo lleva un archivo a otra carpeta y dice dónde ha quedado: si allí hay otro con
// ese nombre, le pone « (1)».
func moveTo(path, dir string) (string, error) {
	if err := regular(path); err != nil {
		return "", err
	}
	if !filepath.IsAbs(dir) {
		return "", errFolder
	}
	dir = filepath.Clean(dir)
	if strings.EqualFold(filepath.Dir(path), dir) {
		return path, nil
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return "", errFolder
	}
	for {
		dst := uniquePath(filepath.Join(dir, filepath.Base(path)))
		err := moveFile(path, dst)
		switch {
		case err == nil:
			return dst, nil
		case errors.Is(err, fs.ErrExist): // alguien ha cogido el nombre justo ahora
			continue
		case diskFull(err):
			return "", errors.New("No cabe: el disco de esa carpeta está lleno. El archivo sigue donde estaba.")
		case fileBusy(err):
			return "", errBusy
		case errors.Is(err, fs.ErrPermission):
			return "", errors.New("Windows no deja moverlo a esa carpeta. El archivo sigue donde estaba.")
		}
		return "", errors.New("No se ha podido mover. El archivo sigue donde estaba.")
	}
}

// trashFile manda un archivo a la Papelera. Si no puede ir a ella, no se toca.
func trashFile(path string) error {
	if err := regular(path); err != nil {
		return err
	}
	if enPruebas() {
		dir := filepath.Join(os.Getenv("TURBOQA"), "Papelera")
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return err
		}
		return os.Rename(path, uniquePath(filepath.Join(dir, filepath.Base(path))))
	}
	return recycle(path)
}

// pickFolder abre la ventana de elegir carpeta; "" si se cierra sin elegir.
func pickFolder(title, initial string) (string, error) {
	dir := os.Getenv("TURBOQA_CARPETA")
	if !enPruebas() {
		for initial != "" && !isDir(initial) { // la de antes ya no está: la más cercana que quede
			up := filepath.Dir(initial)
			if up == initial {
				initial = ""
				break
			}
			initial = up
		}
		var err error
		if dir, err = folderDialog(title, initial); err != nil {
			return "", err
		}
	}
	if dir != "" && !writable(dir) {
		return "", errFolder
	}
	return dir, nil
}

func isDir(p string) bool {
	fi, err := os.Stat(p)
	return err == nil && fi.IsDir()
}

// writable: se puede guardar ahí. Se comprueba al elegir, no cuando ya ha bajado algo.
func writable(dir string) bool {
	f, err := os.CreateTemp(dir, ".turbodl-prueba-*")
	if err != nil {
		return false
	}
	f.Close()
	return os.Remove(f.Name()) == nil
}
