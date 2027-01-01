package main

// La ventana: cerrarla o esconderla junto al reloj, volver a sacarla, abrirse con Windows
// y acordarse de su sitio y su tamaño.

import (
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"time"
	"unsafe"

	wrt "github.com/wailsapp/wails/v2/pkg/runtime"
	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
)

var (
	procFindWindowEx       = user32.NewProc("FindWindowExW")
	procGetWindowThreadPID = user32.NewProc("GetWindowThreadProcessId")
	procGetWindowPlacement = user32.NewProc("GetWindowPlacement")
	procSetWindowPlacement = user32.NewProc("SetWindowPlacement")
)

// Qué hacer al cerrar la ventana (Settings.OnClose). Vacío: preguntar la primera vez.
const (
	cierraReloj = "tray"
	cierraTodo  = "quit"
)

// findOwnWindow busca la ventana de esa clase que es de este proceso.
func findOwnWindow(class string) uintptr {
	cls, _ := windows.UTF16PtrFromString(class)
	pid := windows.GetCurrentProcessId()
	var prev uintptr
	for i := 0; i < 64; i++ {
		h, _, _ := procFindWindowEx.Call(0, prev, uintptr(unsafe.Pointer(cls)), 0)
		if h == 0 {
			return 0
		}
		var p uint32
		procGetWindowThreadPID.Call(h, uintptr(unsafe.Pointer(&p)))
		if p == pid {
			return h
		}
		prev = h
	}
	return 0
}

// startHidden: se abre solo con Windows, sin sacar la ventana.
func startHidden() bool {
	for _, a := range os.Args[1:] {
		if a == "--tray" {
			return true
		}
	}
	return false
}

// escondida: no se ve en ningún sitio (junto al reloj o minimizada).
func (a *App) escondida() bool {
	return a.hidden.Load() || a.ctx != nil && wrt.WindowIsMinimised(a.ctx)
}

// showWindow saca la ventana, esté escondida, minimizada o detrás de otras.
func (a *App) showWindow() {
	if a.ctx == nil {
		return
	}
	a.hidden.Store(false)
	if wrt.WindowIsMinimised(a.ctx) {
		wrt.WindowUnminimise(a.ctx)
	}
	wrt.WindowShow(a.ctx)
	a.emit("state", a.GetState())
	a.ponBandeja()
}

// hideWindow la esconde: TurboSEND sigue funcionando junto al reloj.
func (a *App) hideWindow() {
	a.guardaVentana()
	a.hidden.Store(true)
	a.ponBandeja()
	wrt.WindowHide(a.ctx)
}

// ponBandeja pone o quita el icono de junto al reloj, según haga falta.
func (a *App) ponBandeja() {
	if enPruebas() || a.ctx == nil {
		return
	}
	a.trayMu.Lock()
	defer a.trayMu.Unlock()
	quiere := (a.hidden.Load() || a.getSettings().OnClose == cierraReloj) && !a.closed.Load()
	switch {
	case quiere && a.tray == nil:
		a.tray = startTray(trayHace{
			abrir: a.showWindow,
			nuevo: func() { a.showWindow(); a.emit("newroom") },
			salir: a.quit,
			globo: func() {
				a.mu.RLock()
				args := a.ultimoGlobo
				a.mu.RUnlock()
				a.avisoPulsado(args)
			},
		}, "TurboSEND")
	case !quiere && a.tray != nil:
		a.tray.close()
		a.tray = nil
	}
}

func (a *App) bandeja() *tray {
	a.trayMu.Lock()
	defer a.trayMu.Unlock()
	return a.tray
}

// quit cierra del todo (si hay algo a medias, antes se pregunta: beforeClose).
func (a *App) quit() {
	a.quitting.Store(true)
	wrt.Quit(a.ctx)
}

// ---------- actualizarse ----------

// elPrograma: cómo está ahora el .exe en su sitio (nil si no se puede saber).
func elPrograma() os.FileInfo {
	p, err := os.Executable()
	if err != nil {
		return nil
	}
	st, err := os.Stat(p)
	if err != nil {
		return nil
	}
	return st
}

// cambiado: en el sitio del programa hay ya otro (TurboSETUP lo cambia aunque esté abierto).
func cambiado(antes, ahora os.FileInfo) bool {
	return antes != nil && ahora != nil && (antes.Size() != ahora.Size() || !antes.ModTime().Equal(ahora.ModTime()))
}

// Actualizado: hay una versión nueva puesta, que se usará al cerrar del todo y volver a abrir.
func (a *App) Actualizado() bool { return cambiado(a.exe, elPrograma()) }

// acabaDeActualizarse: TurboSETUP la ha mandado cerrar, ha puesto la versión nueva y la está
// volviendo a abrir, pero esta seguía junto al reloj. Si no, se volvería a ver la de antes.
// Pasado un rato ya no: reabrir cambia el enlace de Cloudflare y podría haber gente dentro.
func (a *App) acabaDeActualizarse() bool {
	a.mu.RLock()
	hace := time.Since(a.cerrada)
	a.mu.RUnlock()
	return a.hidden.Load() && hace < 2*time.Minute && a.Actualizado() && a.tracker.ActiveCount() == 0
}

// «--tras=PID»: la abre la versión de antes al cerrarse; hay que esperar a que acabe, porque
// solo puede haber una abierta.
const tras = "--tras="

func abreLaNueva() {
	if exe, err := os.Executable(); err == nil {
		exec.Command(exe, tras+strconv.Itoa(os.Getpid())).Start()
	}
}

func esperaALaDeAntes(args []string) {
	for _, x := range args {
		pid, err := strconv.Atoi(strings.TrimPrefix(x, tras))
		if err != nil || !strings.HasPrefix(x, tras) {
			continue
		}
		h, err := windows.OpenProcess(windows.SYNCHRONIZE, false, uint32(pid))
		if err != nil {
			return // ya ha acabado
		}
		windows.WaitForSingleObject(h, 20_000)
		windows.CloseHandle(h)
	}
}

// CloseAs es la respuesta a «¿Qué hago al cerrar?»: se guarda y se hace.
func (a *App) CloseAs(how string) error {
	if how != cierraReloj && how != cierraTodo {
		return nil
	}
	a.mu.Lock()
	a.settings.OnClose = how
	s := a.settings
	a.mu.Unlock()
	if err := saveJSON(filepath.Join(a.dir, "settings.json"), s); err != nil {
		return err
	}
	if how == cierraReloj {
		a.hideWindow()
	} else {
		go a.quit()
	}
	return nil
}

// ---------- abrir con Windows ----------

const claveInicio = `Software\Microsoft\Windows\CurrentVersion\Run`

// ponInicio apunta o quita TurboSEND de lo que se abre con Windows (solo este usuario).
// Es una variable para que las pruebas no toquen el registro.
var ponInicio = func(on bool) error {
	if enPruebas() {
		return nil
	}
	k, _, err := registry.CreateKey(registry.CURRENT_USER, claveInicio, registry.SET_VALUE|registry.QUERY_VALUE)
	if err != nil {
		return err
	}
	defer k.Close()
	if !on {
		if err := k.DeleteValue("TurboSEND"); err != nil && err != registry.ErrNotExist {
			return err
		}
		return nil
	}
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	return k.SetStringValue("TurboSEND", `"`+exe+`" --tray`)
}

// ---------- sitio y tamaño ----------

type rect struct{ L, T, R, B int32 }

type windowPlacement struct {
	Length, Flags, ShowCmd uint32
	Min, Max               struct{ X, Y int32 }
	Normal                 rect
}

// sitio es lo que se guarda en ventana.json.
type sitio struct {
	X, Y, W, H int32
	Max        bool
}

func (a *App) sitioPath() string { return filepath.Join(a.dir, "ventana.json") }

// leeSitio devuelve dónde estaba la ventana (false: nunca se ha guardado o no vale).
func (a *App) leeSitio() (sitio, bool) {
	var s sitio
	if loadJSON(a.sitioPath(), &s) != nil || s.W < 400 || s.H < 300 {
		return s, false
	}
	return s, true
}

// colocaVentana la pone donde estaba, antes de que se vea. Si esa pantalla ya no está,
// Windows la trae a una que sí.
func (a *App) colocaVentana() {
	s, ok := a.leeSitio()
	h := findOwnWindow(windowClass)
	if !ok || h == 0 {
		return
	}
	wp := windowPlacement{Normal: rect{s.X, s.Y, s.X + s.W, s.Y + s.H}}
	wp.Length = uint32(unsafe.Sizeof(wp))
	procSetWindowPlacement.Call(h, uintptr(unsafe.Pointer(&wp))) // ShowCmd 0: sigue escondida
	a.sitio = s
}

func (a *App) guardaVentana() {
	h := findOwnWindow(windowClass)
	if h == 0 || a.hidden.Load() {
		return
	}
	var wp windowPlacement
	wp.Length = uint32(unsafe.Sizeof(wp))
	if ok, _, _ := procGetWindowPlacement.Call(h, uintptr(unsafe.Pointer(&wp))); ok == 0 {
		return
	}
	n := wp.Normal
	s := sitio{X: n.L, Y: n.T, W: n.R - n.L, H: n.B - n.T, Max: wp.ShowCmd == 3 || wp.ShowCmd == 2 && wp.Flags&2 != 0}
	a.mu.Lock()
	same := s == a.sitio
	a.sitio = s
	a.mu.Unlock()
	if !same && s.W >= 400 && s.H >= 300 {
		saveJSON(a.sitioPath(), s)
	}
}
