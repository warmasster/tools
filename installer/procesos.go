package main

// Saber si una herramienta está abierta y pedirle que se cierre, como al pulsar su X.
// Nunca se cierra nada a la fuerza: puede haber un envío o una conversión a medias.

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

// ventana es una ventana a la vista de una herramienta Turbo.
type ventana struct {
	Mango uintptr
	PID   uint32
	Exe   string
}

// Las clases de sus ventanas. Los programas de la bandeja (TurboVAULT, TurboMON) tienen
// otra y no cuentan: no son algo que el usuario tenga abierto.
var clasesVentana = map[string]bool{
	"wailsWindow": true, "EnviadorV2Window": true, "TurboCAMWindow": true,
	"TurboMENUWindow": true, "TurboVAULTWindow": true, "TurboMONWindow": true,
}

// Se cambian en las pruebas, para no mirar ni tocar nada del PC.
var (
	ventanasTurbo  = buscaVentanas
	pideCierre     = mandaCerrar
	esperaProceso  = procesoAcaba
	hayProceso     = procesoEn
	ritmoVentanas  = 250 * time.Millisecond
	graciaAlCerrar = 10 * time.Second
)

var (
	user32                  = windows.NewLazySystemDLL("user32.dll")
	procIsWindowVisible     = user32.NewProc("IsWindowVisible")
	procPostMessage         = user32.NewProc("PostMessageW")
	errVentanaAdministrador = errors.New("la ventana es de un programa abierto como administrador")
)

func buscaVentanas() []ventana {
	var out []ventana
	cb := windows.NewCallback(func(h windows.HWND, _ uintptr) uintptr {
		if r, _, _ := procIsWindowVisible.Call(uintptr(h)); r == 0 {
			return 1
		}
		var clase [64]uint16
		n, err := windows.GetClassName(h, &clase[0], int32(len(clase)))
		if err != nil || !clasesVentana[windows.UTF16ToString(clase[:n])] {
			return 1
		}
		var pid uint32
		windows.GetWindowThreadProcessId(h, &pid)
		if exe := rutaProceso(pid); exe != "" {
			out = append(out, ventana{uintptr(h), pid, exe})
		}
		return 1
	})
	windows.EnumWindows(cb, nil)
	return out
}

// rutaProceso: el .exe de un proceso ("" si no se puede saber). Si después de abrirlo se
// le ha cambiado el nombre al archivo (.old al actualizar), sale el nombre nuevo.
func rutaProceso(pid uint32) string {
	h, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, pid)
	if err != nil {
		return ""
	}
	defer windows.CloseHandle(h)
	buf := make([]uint16, 1024)
	n := uint32(len(buf))
	if windows.QueryFullProcessImageName(h, 0, &buf[0], &n) != nil {
		return ""
	}
	return windows.UTF16ToString(buf[:n])
}

func mandaCerrar(v ventana) error {
	const wmClose = 0x0010
	r, _, err := procPostMessage.Call(v.Mango, wmClose, 0, 0)
	if r == 0 && errors.Is(err, windows.ERROR_ACCESS_DENIED) {
		return errVentanaAdministrador
	}
	return nil
}

func procesoAcaba(pid uint32, d time.Duration) {
	h, err := windows.OpenProcess(windows.SYNCHRONIZE, false, pid)
	if err != nil {
		return
	}
	defer windows.CloseHandle(h)
	windows.WaitForSingleObject(h, uint32(d.Milliseconds()))
}

// procesoEn dice si hay algún programa en marcha de esa carpeta, con ventana o sin ella.
func procesoEn(dir string) bool {
	snap, err := windows.CreateToolhelp32Snapshot(windows.TH32CS_SNAPPROCESS, 0)
	if err != nil {
		return true // sin saberlo, mejor no tocar sus ajustes
	}
	defer windows.CloseHandle(snap)
	var e windows.ProcessEntry32
	e.Size = uint32(unsafe.Sizeof(e))
	for err = windows.Process32First(snap, &e); err == nil; err = windows.Process32Next(snap, &e) {
		if strings.HasPrefix(strings.ToLower(windows.UTF16ToString(e.ExeFile[:])), "turbo") && enCarpeta(rutaProceso(e.ProcessID), dir) {
			return true
		}
	}
	return false
}

func enCarpeta(exe, dir string) bool {
	return exe != "" && dir != "" && strings.EqualFold(filepath.Dir(exe), filepath.Clean(dir))
}

func ventanasDe(todas []ventana, dir string) []ventana {
	var out []ventana
	for _, v := range todas {
		if enCarpeta(v.Exe, dir) {
			out = append(out, v)
		}
	}
	return out
}

// sigueLaVieja: tiene abierta la versión de antes de actualizar.
func sigueLaVieja(todas []ventana, dir string) bool {
	for _, v := range ventanasDe(todas, dir) {
		if strings.HasSuffix(strings.ToLower(v.Exe), ".old") {
			return true
		}
	}
	return false
}

// esperaCerrada espera a que la herramienta no tenga ventanas. Con pide, le manda cerrar
// una vez a cada una; si pregunta algo («hay un envío a medias»), se espera a que se conteste.
func esperaCerrada(ctx context.Context, dir string, pide bool, onProgress progressFunc) error {
	pedidas := map[uintptr]bool{}
	pids := map[uint32]bool{}
	fase := "espera"
	if pide {
		fase = "cierra"
	}
	for {
		vs := ventanasDe(ventanasTurbo(), dir)
		if len(vs) == 0 {
			break
		}
		for _, v := range vs {
			pids[v.PID] = true
			if pide && !pedidas[v.Mango] {
				pedidas[v.Mango] = true
				if errors.Is(pideCierre(v), errVentanaAdministrador) {
					fase = "admin"
				}
			}
		}
		onProgress(Progreso{Fase: fase})
		select {
		case <-ctx.Done():
			return context.Canceled
		case <-time.After(ritmoVentanas):
		}
	}
	// TurboMENU se queda preparado sin ventana; los demás terminan enseguida.
	if !strings.EqualFold(filepath.Base(dir), "TurboMENU") {
		for pid := range pids {
			esperaProceso(pid, graciaAlCerrar)
		}
	}
	return ctx.Err()
}

// otherSetupRunning dice si hay otro TurboSETUP abierto (por ejemplo instalando),
// para no limpiar descargas o carpetas que esté usando.
var otherSetupRunning = func() bool {
	snap, err := windows.CreateToolhelp32Snapshot(windows.TH32CS_SNAPPROCESS, 0)
	if err != nil {
		return true // sin saberlo, mejor no tocar nada
	}
	defer windows.CloseHandle(snap)
	self := uint32(os.Getpid())
	var e windows.ProcessEntry32
	e.Size = uint32(unsafe.Sizeof(e))
	for err = windows.Process32First(snap, &e); err == nil; err = windows.Process32Next(snap, &e) {
		// «TurboSETUP (1).exe» también: así lo llama el navegador si se baja dos veces.
		if n := strings.ToLower(windows.UTF16ToString(e.ExeFile[:])); e.ProcessID != self && strings.HasPrefix(n, "turbosetup") {
			return true
		}
	}
	return false
}

func waitForProcess(pid int) { procesoAcaba(uint32(pid), 15*time.Second) }

// abiertoPorOtro: Windows no deja tocar un archivo porque alguien lo está usando.
func abiertoPorOtro(err error) bool {
	return errors.Is(err, winEnUso) || errors.Is(err, os.ErrPermission) || errors.Is(err, syscall.ERROR_ACCESS_DENIED)
}
