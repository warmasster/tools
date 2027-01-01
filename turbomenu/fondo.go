package main

// «Seguir en segundo plano»: la ventana se esconde en la barra de tareas y el trabajo sigue.
// Su icono enseña cuánto lleva, al acabar sale un aviso de Windows (al pulsarlo vuelve la
// ventana con el resultado) y los trabajos pesados de varias ventanas van de uno en uno.

import (
	"context"
	"os"
	"runtime"
	"sync"
	"sync/atomic"
	"syscall"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

// Finished avisa de que ha terminado lo que seguía en segundo plano. No le quita el foco a nadie.
func (a *App) Finished(title, text string) {
	if a.hwnd == 0 {
		return
	}
	flashWindow(a.hwnd)
	avisaWindows(title, text, func() { bringToFront(a.hwnd) })
}

// Seen: la ventana vuelve a estar a la vista; el aviso sobra.
func (a *App) Seen() { quitaAviso() }

// ---------- la cola ----------

// nombreTurno es el mismo para todas las ventanas de TurboMENU de este usuario.
var nombreTurno = func() string { return `Local\TurboMENU.trabajo.` + userTag() }

// pesado: un trabajo que usa todo el PC un buen rato. Unas pocas fotos no esperan a nadie.
func pesado(files []FileInfo) bool {
	var total int64
	for _, f := range files {
		if f.Kind != "image" {
			return true
		}
		total += f.Size
	}
	return len(files) > 40 || total > 300<<20
}

// pideTurno espera a que no haya otro trabajo pesado en marcha, aquí o en otra ventana. Si hay
// que esperar llama a enCola. Devuelve cómo soltar el turno.
func pideTurno(ctx context.Context, enCola func()) (func(), error) {
	name, err := windows.UTF16PtrFromString(nombreTurno())
	if err != nil {
		return func() {}, nil
	}
	dado, suelta, libre := make(chan error, 1), make(chan struct{}), make(chan struct{})
	go func() {
		// El turno es de este hilo: si el programa muere, Windows se lo da al siguiente.
		runtime.LockOSThread()
		defer runtime.UnlockOSThread()
		h, _, _ := procCreateMutex.Call(0, 0, uintptr(unsafe.Pointer(name)))
		if h == 0 {
			close(libre)
			dado <- nil // sin cola se trabaja igual
			return
		}
		turno := windows.Handle(h)
		defer windows.CloseHandle(turno)
		corta, err := windows.CreateEvent(nil, 1, 0, nil)
		if err != nil {
			close(libre)
			dado <- nil
			return
		}
		defer windows.CloseHandle(corta)
		para := make(chan struct{})
		defer close(para)
		go func() {
			select {
			case <-ctx.Done():
				windows.SetEvent(corta)
			case <-para:
			}
		}()
		r, _ := windows.WaitForSingleObject(turno, 0)
		if r == uint32(windows.WAIT_TIMEOUT) {
			enCola()
			r, _ = windows.WaitForMultipleObjects([]windows.Handle{turno, corta}, false, windows.INFINITE)
		}
		if r != windows.WAIT_OBJECT_0 && r != windows.WAIT_ABANDONED {
			dado <- context.Canceled
			return
		}
		dado <- nil
		<-suelta
		windows.ReleaseMutex(turno)
		close(libre)
	}()
	if err := <-dado; err != nil {
		return func() {}, err
	}
	var una sync.Once
	return func() { una.Do(func() { close(suelta); <-libre }) }, nil
}

// ---------- el avance en la barra de tareas ----------

// barra pinta el avance en el icono de la ventana. Con nil no hace nada.
type barra struct {
	ch    chan float64
	fuera chan struct{}
}

const barraEspera = -1 // aún no se sabe cuánto falta

func nuevaBarra(hwnd uintptr) *barra {
	if hwnd == 0 || enPruebas() || testMode {
		return nil
	}
	b := &barra{ch: make(chan float64, 1), fuera: make(chan struct{})}
	go b.pinta(hwnd)
	return b
}

// pon cambia el avance (0..1). Nunca espera: si llega otro antes de pintarlo, vale el último.
func (b *barra) pon(f float64) {
	if b == nil {
		return
	}
	for {
		select {
		case b.ch <- f:
			return
		default:
		}
		select {
		case <-b.ch:
		default:
		}
	}
}

// fin la deja como estaba.
func (b *barra) fin() {
	if b != nil {
		close(b.fuera)
	}
}

var (
	clsidTaskbar = windows.GUID{Data1: 0x56FDF344, Data2: 0xFD6D, Data3: 0x11D0, Data4: [8]byte{0x95, 0x8A, 0x00, 0x60, 0x97, 0xC9, 0xA0, 0x90}}
	iidTaskbar3  = windows.GUID{Data1: 0xEA1AFB91, Data2: 0x9E28, Data3: 0x4B86, Data4: [8]byte{0x90, 0xE9, 0x9E, 0x9F, 0x8A, 0x5E, 0xEF, 0xAF}}

	procCoCreateInstance = windows.NewLazySystemDLL("ole32.dll").NewProc("CoCreateInstance")
)

// ITaskbarList3, por posición.
const (
	tbRelease  = 2
	tbInit     = 3
	tbValor    = 9
	tbEstado   = 10
	tbSinNada  = 0
	tbEspera   = 1
	tbNormal   = 2
	tbMaximo   = 1000
	clsctxProc = 1
)

func (b *barra) pinta(hwnd uintptr) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	if err := windows.CoInitializeEx(0, windows.COINIT_APARTMENTTHREADED); err != nil {
		return
	}
	defer windows.CoUninitialize()
	var tb *struct{ v *[32]uintptr }
	r, _, _ := procCoCreateInstance.Call(uintptr(unsafe.Pointer(&clsidTaskbar)), 0, clsctxProc, uintptr(unsafe.Pointer(&iidTaskbar3)), uintptr(unsafe.Pointer(&tb)))
	if r != 0 || tb == nil {
		return
	}
	llama := func(i int, args ...uintptr) {
		syscall.SyscallN(tb.v[i], append([]uintptr{uintptr(unsafe.Pointer(tb))}, args...)...)
	}
	defer llama(tbRelease)
	llama(tbInit)
	estado := -1
	pon := func(e int) {
		if e != estado {
			estado = e
			llama(tbEstado, hwnd, uintptr(e))
		}
	}
	for {
		select {
		case <-b.fuera:
			pon(tbSinNada)
			return
		case f := <-b.ch:
			if f < 0 {
				pon(tbEspera)
				continue
			}
			pon(tbNormal)
			llama(tbValor, hwnd, uintptr(min(f, 1)*tbMaximo), tbMaximo)
		}
	}
}

// ---------- el aviso de Windows ----------

var (
	procShellNotifyIcon  = shell32.NewProc("Shell_NotifyIconW")
	procExtractIconEx    = shell32.NewProc("ExtractIconExW")
	procDestroyIcon      = user32.NewProc("DestroyIcon")
	procRegisterClassEx  = user32.NewProc("RegisterClassExW")
	procCreateWindowEx   = user32.NewProc("CreateWindowExW")
	procDefWindowProc    = user32.NewProc("DefWindowProcW")
	procDestroyWindow    = user32.NewProc("DestroyWindow")
	procGetMessage       = user32.NewProc("GetMessageW")
	procDispatchMessage  = user32.NewProc("DispatchMessageW")
	procPostMessage      = user32.NewProc("PostMessageW")
	procPostQuitMessage  = user32.NewProc("PostQuitMessage")
	procSetTimer         = user32.NewProc("SetTimer")
	procGetModuleHandleW = kernel32.NewProc("GetModuleHandleW")
)

// notifyIcon es NOTIFYICONDATAW.
type notifyIcon struct {
	Size        uint32
	Hwnd        uintptr
	ID          uint32
	Flags       uint32
	Callback    uint32
	Icon        uintptr
	Tip         [128]uint16
	State       uint32
	StateMask   uint32
	Info        [256]uint16
	Version     uint32
	InfoTitle   [64]uint16
	InfoFlags   uint32
	GUID        windows.GUID
	BalloonIcon uintptr
}

const (
	avisoClase   = "TurboMENUAviso"
	wmAviso      = 0x0400 + 20 // lo que nos manda el icono del aviso
	wmTimer      = 0x0113
	wmCerrar     = 0x0010
	wmDestruida  = 0x0002
	wmClicIcono  = 0x0202
	globoCerrado = 0x0400 + 4 // NIN_BALLOONTIMEOUT
	globoPulsado = 0x0400 + 5 // NIN_BALLOONUSERCLICK
	avisoMaximo  = 60 * time.Second
)

var (
	avisoMu    sync.Mutex     // un aviso cada vez
	avisoVivo  atomic.Uintptr // su ventana
	avisoClic  atomic.Value   // func()
	avisoUnico sync.Once

	// shellNotify habla con Windows; las pruebas ponen otro.
	shellNotify = func(op uintptr, n *notifyIcon) {
		procShellNotifyIcon.Call(op, uintptr(unsafe.Pointer(n)))
	}
)

// avisaWindows enseña una notificación. alPulsar se llama si se pulsa.
func avisaWindows(title, text string, alPulsar func()) {
	if enPruebas() || testMode {
		return
	}
	enseñaAviso(title, text, alPulsar)
}

func enseñaAviso(title, text string, alPulsar func()) {
	quitaAviso()
	listo := make(chan struct{})
	go func() {
		runtime.LockOSThread()
		defer runtime.UnlockOSThread()
		avisoMu.Lock()
		defer avisoMu.Unlock()
		inst, _, _ := procGetModuleHandleW.Call(0)
		clase, _ := windows.UTF16PtrFromString(avisoClase)
		avisoUnico.Do(func() {
			wc := struct {
				Size, Style                        uint32
				Proc                               uintptr
				ClsExtra, WndExtra                 int32
				Instance, Icon, Cursor, Background uintptr
				Menu, Class                        *uint16
				IconSm                             uintptr
			}{Proc: windows.NewCallback(avisoProc), Instance: inst, Class: clase}
			wc.Size = uint32(unsafe.Sizeof(wc))
			procRegisterClassEx.Call(uintptr(unsafe.Pointer(&wc)))
		})
		h, _, _ := procCreateWindowEx.Call(0, uintptr(unsafe.Pointer(clase)), uintptr(unsafe.Pointer(clase)), 0, 0, 0, 0, 0, 0, 0, inst, 0)
		if h == 0 {
			close(listo)
			return
		}
		avisoClic.Store(alPulsar)
		n := &notifyIcon{Hwnd: h, ID: 1, Flags: 0x1 | 0x2 | 0x4 | 0x10, Callback: wmAviso, Icon: propioIcono(), InfoFlags: 0x4 | 0x10 | 0x80} // mensaje, icono, texto y globo; icono propio, sin sonido y sin saltarse «No molestar»
		n.Size = uint32(unsafe.Sizeof(*n))
		pon := func(dst []uint16, s string) {
			u, _ := windows.UTF16FromString(s)
			copy(dst[:len(dst)-1], u)
		}
		pon(n.Tip[:], "TurboMENU")
		pon(n.InfoTitle[:], title)
		pon(n.Info[:], text)
		shellNotify(0, n) // NIM_ADD
		procSetTimer.Call(h, 1, uintptr(avisoMaximo/time.Millisecond), 0)
		avisoVivo.Store(h)
		close(listo)
		var m struct {
			Hwnd    uintptr
			Message uint32
			W, L    uintptr
			Time    uint32
			Pt      point
			_       uint32
		}
		for {
			if r, _, _ := procGetMessage.Call(uintptr(unsafe.Pointer(&m)), 0, 0, 0); int32(r) <= 0 {
				break
			}
			procDispatchMessage.Call(uintptr(unsafe.Pointer(&m)))
		}
		shellNotify(2, n) // NIM_DELETE
		if n.Icon != 0 {
			procDestroyIcon.Call(n.Icon)
		}
	}()
	<-listo
}

// quitaAviso retira el que haya.
func quitaAviso() {
	if h := avisoVivo.Swap(0); h != 0 {
		procPostMessage.Call(h, wmCerrar, 0, 0)
	}
}

func avisoProc(h uintptr, msg uint32, w, l uintptr) uintptr {
	switch msg {
	case wmAviso:
		switch l & 0xFFFF {
		case globoPulsado, wmClicIcono:
			if f, ok := avisoClic.Load().(func()); ok && f != nil {
				go f()
			}
			procDestroyWindow.Call(h)
		case globoCerrado:
			procDestroyWindow.Call(h)
		}
		return 0
	case wmTimer, wmCerrar:
		procDestroyWindow.Call(h)
		return 0
	case wmDestruida:
		avisoVivo.CompareAndSwap(h, 0)
		procPostQuitMessage.Call(0)
		return 0
	}
	r, _, _ := procDefWindowProc.Call(h, uintptr(msg), w, l)
	return r
}

// propioIcono es el de TurboMENU.exe.
func propioIcono() uintptr {
	exe, err := os.Executable()
	if err != nil {
		return 0
	}
	p, err := windows.UTF16PtrFromString(exe)
	if err != nil {
		return 0
	}
	var big uintptr
	procExtractIconEx.Call(uintptr(unsafe.Pointer(p)), 0, uintptr(unsafe.Pointer(&big)), 0, 1)
	return big
}
