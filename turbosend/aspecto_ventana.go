//go:build windows

package main

// Lo que necesita una ventana para salir ya con su aspecto. Este archivo es igual en
// todas las herramientas con ventana (lo comprueba el QA): si se cambia aquí, hay que
// copiarlo a las demás.

import (
	"net/http"
	"strconv"
	"syscall"
	"unsafe"

	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/windows"
)

// aspectoServir contesta a «aspecto.css» con lo elegido en TurboSETUP. La página lo pide
// al abrirse y cada vez que se vuelve a su ventana (comun.js).
func aspectoServir(id string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path != "/aspecto.css" {
				next.ServeHTTP(w, r)
				return
			}
			a, err := aspectoDe(id)
			if err != nil { // que la página se quede como estaba
				http.Error(w, err.Error(), http.StatusServiceUnavailable)
				return
			}
			b := a.css()
			w.Header().Set("Content-Type", "text/css; charset=utf-8")
			w.Header().Set("Cache-Control", "no-store")
			w.Header().Set("Content-Length", strconv.Itoa(len(b)))
			w.Write([]byte(b))
		})
	}
}

// aspectoAplicar pone el fondo, la barra de Windows y el tamaño antes de abrir la ventana:
// así no se ve un fogonazo oscuro con un aspecto claro.
func aspectoAplicar(id string, o *options.App) *options.App {
	a, _ := aspectoDe(id)
	if a.Claro && o.Windows != nil {
		o.Windows.Theme = windows.Light
	}
	if n, err := strconv.ParseUint(trimHex(a.Colores["--bg"]), 16, 32); err == nil {
		o.BackgroundColour = &options.RGBA{R: uint8(n >> 16), G: uint8(n >> 8), B: uint8(n), A: 255}
	}
	if a.Zoom == 0 || a.Zoom == 1 || o.Windows == nil {
		return o
	}
	o.Windows.ZoomFactor = a.Zoom
	ancho, alto := areaTrabajo()
	crece := func(n, tope int) int { return max(min(int(float64(n)*a.Zoom), tope), min(n, tope)) }
	o.MinWidth, o.MinHeight = crece(o.MinWidth, ancho), crece(o.MinHeight, alto)
	o.Width, o.Height = max(crece(o.Width, ancho), o.MinWidth), max(crece(o.Height, alto), o.MinHeight)
	return o
}

// aspectoMedida pasa una medida de la página a la de la ventana.
func aspectoMedida(id string, n int) int {
	if a, _ := aspectoDe(id); a.Zoom > 0 {
		return int(float64(n)*a.Zoom + .5)
	}
	return n
}

func trimHex(s string) string {
	if s != "" && s[0] == '#' {
		return s[1:]
	}
	return s
}

// areaTrabajo es lo que mide la pantalla principal sin la barra de tareas, en la medida que usa Wails.
func areaTrabajo() (ancho, alto int) {
	var r struct{ L, T, R, B int32 }
	u := syscall.NewLazyDLL("user32.dll")
	const obtener = 0x30 // SPI_GETWORKAREA
	if ok, _, _ := u.NewProc("SystemParametersInfoW").Call(obtener, 0, uintptr(unsafe.Pointer(&r)), 0); ok == 0 || r.R <= r.L || r.B <= r.T {
		return 1280, 720
	}
	ppp := 96
	if p := u.NewProc("GetDpiForSystem"); p.Find() == nil {
		if d, _, _ := p.Call(); d >= 96 {
			ppp = int(d)
		}
	}
	return int(r.R-r.L) * 96 / ppp, int(r.B-r.T) * 96 / ppp
}
