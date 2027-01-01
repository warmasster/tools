package main

import (
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"unsafe"

	"golang.org/x/sys/windows"
)

func TestDiskFullText(t *testing.T) {
	err := &fs.PathError{Op: "write", Path: `C:\x`, Err: windows.ERROR_DISK_FULL}
	if s := errorText(err); !strings.HasPrefix(s, "No queda sitio en el disco") {
		t.Errorf("sale %q", s)
	}
}

// A la Papelera de verdad, pero diciendo que no en el último momento: no se borra nada y se
// comprueba que Windows lo iba a mandar allí y no a borrarlo para siempre.
func TestRecycleAsksFirst(t *testing.T) {
	f := filepath.Join(t.TempDir(), "vacaciones.jpg")
	os.WriteFile(f, []byte("x"), 0o644)
	var veces int
	var allí bool
	err := recycleWith(f, func(toBin bool) bool { veces++; allí = toBin; return false })
	if _, serr := os.Stat(f); serr != nil {
		t.Fatal("lo ha borrado")
	}
	if veces != 1 || !allí {
		t.Errorf("pregunta %d veces; ¿iba a la papelera? %v (%v)", veces, allí, err)
	}
}

// La ventana de elegir carpeta se prepara en la carpeta de antes (aquí no se enseña).
func TestFolderDialogReady(t *testing.T) {
	dir := t.TempDir()
	var abierta string
	err := withCOM(func() error {
		d, err := newFolderDialog("Elige dónde guardar", dir)
		if err != nil {
			return err
		}
		defer d.release()
		var item *comObject
		if err := d.call(13, uintptr(unsafe.Pointer(&item))); err != nil {
			return err
		}
		defer item.release()
		abierta, err = itemPath(item)
		return err
	})
	a, _ := os.Stat(abierta)
	b, _ := os.Stat(dir)
	if err != nil || !os.SameFile(a, b) {
		t.Errorf("se abre en %q y no en %q (%v)", abierta, dir, err)
	}
}
