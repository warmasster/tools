package main

// Las llamadas a Windows del buscador rápido (ver quick.go).

import (
	"path/filepath"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"

	"turbovault/internal/winsec"
)

var (
	procRegisterHotKey   = user32.NewProc("RegisterHotKey")
	procUnregisterHotKey = user32.NewProc("UnregisterHotKey")
	procSendMessage      = user32.NewProc("SendMessageW")
	procGetWindowText    = user32.NewProc("GetWindowTextW")
	procGetClassName     = user32.NewProc("GetClassNameW")
	procGetAsyncKeyState = user32.NewProc("GetAsyncKeyState")
	procSendInput        = user32.NewProc("SendInput")
)

const (
	wmHotkey    = 0x0312
	msgHotkey   = wmApp + 4
	modNoRepeat = 0x4000
	quickHotID  = 1
)

func allowForeground(pid uint32) { procAllowSetFg.Call(uintptr(pid)) }

// realDesktop usa el hilo de la bandeja: Windows avisa del atajo al hilo que lo pidió.
type realDesktop struct{ t *tray }

func (d realDesktop) Hotkey(h hotkey) error {
	if d.t == nil || d.t.hwnd == 0 {
		return errBusyKey
	}
	d.t.mu.Lock()
	d.t.want = h
	d.t.mu.Unlock()
	if r, _, _ := procSendMessage.Call(d.t.hwnd, msgHotkey, 0, 0); r == 0 {
		return errBusyKey
	}
	return nil
}

// applyHotkey corre en el hilo de la bandeja.
func (t *tray) applyHotkey() uintptr {
	t.mu.Lock()
	h := t.want
	t.mu.Unlock()
	procUnregisterHotKey.Call(t.hwnd, quickHotID)
	if h.Key == 0 {
		return 1
	}
	r, _, _ := procRegisterHotKey.Call(t.hwnd, quickHotID, uintptr(h.Mods|modNoRepeat), uintptr(h.Key))
	return r
}

func windowString(p *windows.LazyProc, h uintptr) string {
	b := make([]uint16, 256)
	n, _, _ := p.Call(h, uintptr(unsafe.Pointer(&b[0])), uintptr(len(b)))
	return windows.UTF16ToString(b[:min(int(n), len(b))])
}

func (d realDesktop) Front() frontWindow {
	h, _, _ := procGetForegroundWindow.Call()
	if h == 0 {
		return frontWindow{}
	}
	switch windowString(procGetClassName, h) { // el escritorio y la barra de tareas
	case "Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd":
		return frontWindow{}
	}
	w := frontWindow{Hwnd: h, Title: windowString(procGetWindowText, h)}
	procGetWindowThreadPID.Call(h, uintptr(unsafe.Pointer(&w.PID)))
	if p, err := winsec.ProcessPath(w.PID); err == nil {
		w.App = filepath.Base(p)
	}
	w.Admin = higher(w.PID)
	return w
}

// higher dice si ese proceso tiene más permisos que este (abierto como administrador). Si
// no se puede ni mirar, es que sí.
func higher(pid uint32) bool {
	me := windows.GetCurrentProcessToken().IsElevated()
	if me {
		return false
	}
	h, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, pid)
	if err != nil {
		return true
	}
	defer windows.CloseHandle(h)
	var tok windows.Token
	if err := windows.OpenProcessToken(h, windows.TOKEN_QUERY, &tok); err != nil {
		return true
	}
	defer tok.Close()
	return tok.IsElevated()
}

func (d realDesktop) Focus(w frontWindow) {
	if fg, _, _ := procGetForegroundWindow.Call(); fg != w.Hwnd {
		procSetForegroundWindow.Call(w.Hwnd)
	}
}

func (d realDesktop) KeysUp() bool {
	for _, k := range []uintptr{0x10, 0x11, 0x12, 0x5B, 0x5C, 0x0D} { // Mayús, Ctrl, Alt, Windows e Intro
		if r, _, _ := procGetAsyncKeyState.Call(k); r&0x8000 != 0 {
			return false
		}
	}
	return true
}

// keyInput es la estructura INPUT de Windows para el teclado (64 bits).
type keyInput struct {
	Type  uint32
	_     uint32
	Vk    uint16
	Scan  uint16
	Flags uint32
	Time  uint32
	_     uint32
	Extra uintptr
	_     [8]byte
}

func sendKeys(in []keyInput) error {
	defer clear(in)
	n, _, err := procSendInput.Call(uintptr(len(in)), uintptr(unsafe.Pointer(&in[0])), unsafe.Sizeof(in[0]))
	if int(n) != len(in) {
		return err
	}
	return nil
}

func (d realDesktop) Type(units []uint16) error {
	in := make([]keyInput, 0, 2*len(units))
	for _, u := range units {
		in = append(in, keyInput{Type: 1, Scan: u, Flags: 4}, keyInput{Type: 1, Scan: u, Flags: 4 | 2}) // la letra, y soltarla
	}
	return sendKeys(in)
}

func (d realDesktop) Tab() error {
	return sendKeys([]keyInput{{Type: 1, Vk: 9}, {Type: 1, Vk: 9, Flags: 2}})
}

func (d realDesktop) Sleep(t time.Duration) { time.Sleep(t) }

// raise pone la ventana delante sin el truco de Alt si no hace falta: Alt abriría el menú
// del programa donde se va a escribir.
func raise(h uintptr) {
	if h == 0 {
		return
	}
	procShowWindow.Call(h, 5)
	procSetForegroundWindow.Call(h)
	time.Sleep(30 * time.Millisecond)
	if fg, _, _ := procGetForegroundWindow.Call(); fg != h {
		bringToFront(h)
	}
}
