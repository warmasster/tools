package main

import (
	"encoding/binary"
	"errors"
	"time"

	"golang.org/x/sys/windows"
)

// Este archivo es el mismo en todas las herramientas que se quedan junto al reloj.
//
// La biblioteca de cifrado de Go guarda 32 MB para un modo que aquí no se usa. En el .exe no
// ocupan, pero al poco de arrancar Windows los tiene enteros en la RAM, y ahí se quedan
// mientras el programa esté en marcha. No se borra nada: lo que haga falta vuelve solo.

// sueltaMemoria los devuelve al minuto de arrancar y otra vez más tarde, por si han vuelto.
// Bloquea: se llama con go.
func sueltaMemoria() {
	for _, d := range []time.Duration{time.Minute, 9 * time.Minute} {
		time.Sleep(d)
		_, _ = sueltaDatos()
	}
}

// sueltaDatos saca de la RAM la zona de datos del propio programa y dice cuánto mide.
// VirtualUnlock sobre algo que no está bloqueado es la forma que da Windows de hacerlo.
func sueltaDatos() (uint32, error) {
	var h windows.Handle
	if err := windows.GetModuleHandleEx(0, nil, &h); err != nil {
		return 0, err
	}
	defer windows.FreeLibrary(h)
	cab := make([]byte, 4096) // la cabecera del .exe, que dice dónde está cada zona
	var n uintptr
	if err := windows.ReadProcessMemory(windows.CurrentProcess(), uintptr(h), &cab[0], uintptr(len(cab)), &n); err != nil {
		return 0, err
	}
	le := binary.LittleEndian
	pe := int(le.Uint32(cab[0x3c:]))
	if pe < 0 || pe+24 > len(cab) {
		return 0, errors.New("cabecera que no se entiende")
	}
	zona := pe + 24 + int(le.Uint16(cab[pe+20:]))
	for i := 0; i < int(le.Uint16(cab[pe+6:])); i, zona = i+1, zona+40 {
		if zona+40 > len(cab) {
			break
		}
		if string(cab[zona:zona+6]) != ".data\x00" {
			continue
		}
		mide, donde := le.Uint32(cab[zona+8:]), le.Uint32(cab[zona+12:])
		err := windows.VirtualUnlock(uintptr(h)+uintptr(donde), uintptr(mide))
		if err == windows.ERROR_NOT_LOCKED { // lo normal: no estaba bloqueada, y sale igual
			err = nil
		}
		return mide, err
	}
	return 0, errors.New("no se encuentra la zona de datos")
}
