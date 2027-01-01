package main

import (
	"golang.org/x/sys/windows/registry"
)

// Registro es lo poco del registro de Windows que usa TurboSETUP, siempre en la parte
// del usuario (HKCU). Va detrás de una interfaz para que las pruebas usen uno en memoria
// y no toquen nunca el del PC.
type Registro interface {
	Claves(ruta string) ([]string, error) // las que hay dentro
	Texto(ruta, nombre string) string     // "" si no está
	Bytes(ruta, nombre string) []byte
	Pon(ruta, nombre string, valor any) error // string o uint32
	Quita(ruta, nombre string)
	Borra(ruta string) // la clave con todo lo de dentro
}

var reg Registro = registroWindows{}

type registroWindows struct{}

func (registroWindows) Claves(ruta string) ([]string, error) {
	k, err := registry.OpenKey(registry.CURRENT_USER, ruta, registry.ENUMERATE_SUB_KEYS)
	if err != nil {
		return nil, err
	}
	defer k.Close()
	return k.ReadSubKeyNames(-1)
}

func (registroWindows) Texto(ruta, nombre string) string {
	k, err := registry.OpenKey(registry.CURRENT_USER, ruta, registry.QUERY_VALUE)
	if err != nil {
		return ""
	}
	defer k.Close()
	v, _, _ := k.GetStringValue(nombre)
	return v
}

func (registroWindows) Bytes(ruta, nombre string) []byte {
	k, err := registry.OpenKey(registry.CURRENT_USER, ruta, registry.QUERY_VALUE)
	if err != nil {
		return nil
	}
	defer k.Close()
	v, _, _ := k.GetBinaryValue(nombre)
	return v
}

func (registroWindows) Pon(ruta, nombre string, valor any) error {
	k, _, err := registry.CreateKey(registry.CURRENT_USER, ruta, registry.SET_VALUE)
	if err != nil {
		return err
	}
	defer k.Close()
	if n, ok := valor.(uint32); ok {
		return k.SetDWordValue(nombre, n)
	}
	return k.SetStringValue(nombre, valor.(string))
}

func (registroWindows) Quita(ruta, nombre string) {
	if k, err := registry.OpenKey(registry.CURRENT_USER, ruta, registry.SET_VALUE); err == nil {
		k.DeleteValue(nombre)
		k.Close()
	}
}

func (r registroWindows) Borra(ruta string) {
	dentro, _ := r.Claves(ruta)
	for _, s := range dentro {
		r.Borra(ruta + `\` + s)
	}
	registry.DeleteKey(registry.CURRENT_USER, ruta)
}
