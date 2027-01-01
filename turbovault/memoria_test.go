package main

import (
	"bytes"
	"testing"
	"unsafe"

	"golang.org/x/sys/windows"
)

var (
	memGrande [24 << 20]byte
	memTexto  = []byte("esto tiene que seguir igual")
)

// enRAM son los bytes del programa que están ahora mismo en la memoria.
func enRAM(t *testing.T) uintptr {
	t.Helper()
	var c struct {
		cb, fallos       uint32
		pico, ahora      uintptr
		_, _, _, _, _, _ uintptr
	}
	c.cb = uint32(unsafe.Sizeof(c))
	r, _, err := windows.NewLazySystemDLL("kernel32.dll").NewProc("K32GetProcessMemoryInfo").Call(uintptr(windows.CurrentProcess()), uintptr(unsafe.Pointer(&c)), uintptr(c.cb))
	if r == 0 {
		t.Fatal(err)
	}
	return c.ahora
}

// Soltar la zona de datos baja la memoria de verdad y no cambia nada de lo que hay en ella.
func TestSueltaDatos(t *testing.T) {
	for i := range memGrande {
		memGrande[i] = byte(i * 7)
	}
	antes := enRAM(t)
	n, err := sueltaDatos()
	if err != nil {
		t.Fatal(err)
	}
	despues := enRAM(t)
	if n < uint32(len(memGrande)) {
		t.Errorf("la zona mide %d: no es la de los datos", n)
	}
	if despues+16<<20 > antes {
		t.Errorf("no se ha soltado: de %d a %d MB", antes>>20, despues>>20)
	}
	t.Logf("de %d a %d MB", antes>>20, despues>>20)
	for i := range memGrande {
		if memGrande[i] != byte(i*7) {
			t.Fatalf("ha cambiado el byte %d", i)
		}
	}
	if !bytes.Equal(memTexto, []byte("esto tiene que seguir igual")) {
		t.Error("ha cambiado una variable")
	}
}
