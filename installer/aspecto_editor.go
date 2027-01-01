package main

// La pantalla «Aspecto»: guarda cómo se ven las Turbo. Las demás solo leen el archivo (aspecto.go).

import (
	"encoding/json"
	"errors"
	"os"
	"sort"
	"strings"
	"syscall"
	"unsafe"
)

// EstiloMio es un aspecto guardado con nombre.
type EstiloMio struct {
	Nombre  string          `json:"nombre"`
	Ajustes json.RawMessage `json:"ajustes"`
}

// archivoAspecto es lo mismo que leen las herramientas y, además, los estilos con nombre.
type archivoAspecto struct {
	Aspectos
	Mios []EstiloMio `json:"mios"`
}

// AspectoVista es lo que recibe la pantalla.
type AspectoVista struct {
	archivoAspecto
	Letras []string `json:"letras"`
	Aviso  string   `json:"aviso"`
}

// Aspecto lee lo guardado y las letras que hay en Windows.
func (a *App) Aspecto() AspectoVista {
	v := AspectoVista{Letras: letrasInstaladas()}
	if err := loadJSON(aspectoRuta(), &v.archivoAspecto); err != nil && !errors.Is(err, os.ErrNotExist) {
		v.Aviso = avisoDatos()
	}
	if v.Mios == nil {
		v.Mios = []EstiloMio{}
	}
	if v.Cada == nil {
		v.Cada = map[string]*Aspecto{}
	}
	return v
}

// GuardaAspecto guarda lo elegido. Solo entra lo que vale: colores, números y nombres de letra.
func (a *App) GuardaAspecto(n archivoAspecto) error {
	if aspectoRuta() == "" {
		return errors.New("Windows no dice dónde guardar los ajustes")
	}
	if n.Todas != nil {
		l := n.Todas.limpio()
		n.Todas = &l
	}
	for id, x := range n.Cada {
		if x == nil {
			delete(n.Cada, id)
			continue
		}
		l := x.limpio()
		n.Cada[id] = &l
	}
	if n.Mios == nil {
		n.Mios = []EstiloMio{}
	}
	if len(n.Mios) > 60 {
		return errors.New("Hay demasiados estilos guardados: borra alguno")
	}
	return saveJSON(aspectoRuta(), n)
}

// letrasInstaladas son los nombres de las letras de Windows, en orden y sin las verticales («@…»).
func letrasInstaladas() []string {
	type logFont struct {
		Alto, Ancho, Angulo, Orienta, Peso       int32
		Cursiva, Subrayada, Tachada, Juego       byte
		Precision, Recorte, Calidad, PasoFamilia byte
		Nombre                                   [32]uint16
	}
	user, gdi := syscall.NewLazyDLL("user32.dll"), syscall.NewLazyDLL("gdi32.dll")
	dc, _, _ := user.NewProc("GetDC").Call(0)
	if dc == 0 {
		return []string{}
	}
	defer user.NewProc("ReleaseDC").Call(0, dc)
	vistas := map[string]bool{}
	const simbolos = 2 // Wingdings y parecidas: no son para leer
	cb := syscall.NewCallback(func(lf *logFont, _, _, _ uintptr) uintptr {
		if n := syscall.UTF16ToString(lf.Nombre[:]); lf.Juego != simbolos && aspectoLetra.MatchString(n) {
			vistas[n] = true
		}
		return 1
	})
	lf := logFont{Juego: 1} // DEFAULT_CHARSET: todas
	gdi.NewProc("EnumFontFamiliesExW").Call(dc, uintptr(unsafe.Pointer(&lf)), cb, 0, 0)
	l := make([]string, 0, len(vistas))
	for n := range vistas {
		l = append(l, n)
	}
	sort.Slice(l, func(i, j int) bool { return strings.ToLower(l[i]) < strings.ToLower(l[j]) })
	return l
}
