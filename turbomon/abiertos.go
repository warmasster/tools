package main

// Los programas abiertos, para «¿Falta un juego?». Solo se miran cuando se abre esa lista.

import (
	"sort"
	"strings"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
)

var (
	procEnumWindows  = user32.NewProc("EnumWindows")
	procDwmAttribute = windows.NewLazySystemDLL("dwmapi.dll").NewProc("DwmGetWindowAttribute")
)

// Abierto es un programa con alguna ventana a la vista.
type Abierto struct {
	Exe  string `json:"exe"`
	Name string `json:"name"`
	Game bool   `json:"game"` // TurboMON ya lo cuenta como juego
}

var abiertosPids map[uint32]bool

var abiertosCallback = syscall.NewCallback(func(hwnd, _ uintptr) uintptr {
	if v, _, _ := procIsWindowVisible.Call(hwnd); v == 0 {
		return 1
	}
	var tapada uint32
	procDwmAttribute.Call(hwnd, 14, uintptr(unsafe.Pointer(&tapada)), 4) // DWMWA_CLOAKED: las de la tienda que no están abiertas
	var r rect
	procGetWindowRect.Call(hwnd, uintptr(unsafe.Pointer(&r)))
	ic, _, _ := procIsIconicW.Call(hwnd)
	if tapada != 0 || ic == 0 && (r.Right-r.Left < 200 || r.Bottom-r.Top < 150) {
		return 1
	}
	var pid uint32
	procGetWindowThreadPID.Call(hwnd, uintptr(unsafe.Pointer(&pid)))
	abiertosPids[pid] = true
	return 1
})

// OpenPrograms: los programas abiertos entre los que elegir un juego que TurboMON no ve.
func (a *App) OpenPrograms() []Abierto {
	a.abiertosMu.Lock()
	defer a.abiertosMu.Unlock()
	profMu.Lock()
	profiles = nil // quien los guarda es el agente: se vuelven a leer
	profMu.Unlock()
	abiertosPids = map[uint32]bool{}
	procEnumWindows.Call(abiertosCallback, 0)
	var ps []procInfo
	for pid := range abiertosPids {
		ps = append(ps, newProcInfo(pid))
	}
	return eligeAbiertos(ps)
}

func eligeAbiertos(ps []procInfo) []Abierto {
	out := []Abierto{}
	visto := map[string]bool{}
	for _, p := range ps {
		k := strings.ToLower(p.exe)
		if p.path == "" || visto[k] || protectedExe[k] {
			continue
		}
		visto[k] = true
		out = append(out, Abierto{Exe: k, Name: p.game, Game: p.forced || p.inGames && !p.excluded})
	}
	sort.Slice(out, func(i, j int) bool { return strings.ToLower(out[i].Name) < strings.ToLower(out[j].Name) })
	return out
}
