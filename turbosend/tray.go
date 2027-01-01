package main

// Icono junto al reloj. Está cuando TurboSEND sigue funcionando con la ventana cerrada:
// desde él se abre, se crea un chat o se sale del todo.

import (
	_ "embed"
	"encoding/binary"
	"os"
	"runtime"
	"sync"
	"sync/atomic"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

//go:embed build/windows/icon.ico
var icoApp []byte

var (
	shell32                   = windows.NewLazySystemDLL("shell32.dll")
	procShellNotifyIcon       = shell32.NewProc("Shell_NotifyIconW")
	procRegisterClassEx       = user32.NewProc("RegisterClassExW")
	procCreateWindowEx        = user32.NewProc("CreateWindowExW")
	procDefWindowProc         = user32.NewProc("DefWindowProcW")
	procGetMessage            = user32.NewProc("GetMessageW")
	procTranslateMessage      = user32.NewProc("TranslateMessage")
	procDispatchMessage       = user32.NewProc("DispatchMessageW")
	procPostMessage           = user32.NewProc("PostMessageW")
	procPostQuitMessage       = user32.NewProc("PostQuitMessage")
	procDestroyWindow         = user32.NewProc("DestroyWindow")
	procRegisterWindowMessage = user32.NewProc("RegisterWindowMessageW")
	procCreatePopupMenu       = user32.NewProc("CreatePopupMenu")
	procAppendMenu            = user32.NewProc("AppendMenuW")
	procTrackPopupMenu        = user32.NewProc("TrackPopupMenu")
	procDestroyMenu           = user32.NewProc("DestroyMenu")
	procSetForegroundWindow   = user32.NewProc("SetForegroundWindow")
	procGetCursorPos          = user32.NewProc("GetCursorPos")
	procCreateIconFromRes     = user32.NewProc("CreateIconFromResourceEx")
	procDestroyIcon           = user32.NewProc("DestroyIcon")
	procGetSystemMetrics      = user32.NewProc("GetSystemMetrics")
)

const (
	wmDestroy          = 0x0002
	wmClose            = 0x0010
	wmContextMenu      = 0x007B
	wmLButtonDblClk    = 0x0203
	wmApp              = 0x8000
	msgTray            = wmApp + 1
	msgRefresh         = wmApp + 2
	msgBalloon         = wmApp + 3
	ninSelect          = 0x0400
	ninKeySelect       = 0x0401
	ninBalloonClick    = 0x0405
	nimAdd             = 0
	nimModify          = 1
	nimDelete          = 2
	nimSetVersion      = 4
	nifMessage         = 0x01
	nifIcon            = 0x02
	nifTip             = 0x04
	nifInfo            = 0x10
	nifShowTip         = 0x80
	niifInfo           = 0x01
	niifNoSound        = 0x10
	notifyIconVersion4 = 4
	mfString           = 0x0000
	mfSeparator        = 0x0800
	tpmReturnCmd       = 0x0100
	tpmRightButton     = 0x0002
	tpmNoNotify        = 0x0080
	smCxSmIcon         = 49
)

type notifyIconData struct {
	Size            uint32
	Wnd             uintptr
	ID              uint32
	Flags           uint32
	CallbackMessage uint32
	Icon            uintptr
	Tip             [128]uint16
	State           uint32
	StateMask       uint32
	Info            [256]uint16
	Version         uint32
	InfoTitle       [64]uint16
	InfoFlags       uint32
	GuidItem        windows.GUID
	BalloonIcon     uintptr
}

type wndClassEx struct {
	Size       uint32
	Style      uint32
	WndProc    uintptr
	ClsExtra   int32
	WndExtra   int32
	Instance   windows.Handle
	Icon       uintptr
	Cursor     uintptr
	Background uintptr
	MenuName   *uint16
	ClassName  *uint16
	IconSm     uintptr
}

type msgT struct {
	Hwnd    uintptr
	Message uint32
	WParam  uintptr
	LParam  uintptr
	Time    uint32
	Pt      struct{ X, Y int32 }
	Private uint32
}

// trayHace es lo que se puede pedir desde el icono.
type trayHace struct {
	abrir, nuevo, salir func()
	globo               func() // se ha pulsado el último aviso
}

type globo struct {
	titulo, texto string
	callado       bool
}

type tray struct {
	hace       trayHace
	hwnd       uintptr
	icon       uintptr
	taskbarMsg uint32
	done       chan struct{}
	closing    atomic.Bool
	falta      atomic.Bool // Windows no ha dejado ponerlo: se vuelve a probar
	mu         sync.Mutex
	tip        string
	globos     []globo
}

// enPruebas: el QA abre la app entera sin pantalla. Ahí no se toca nada de Windows que
// sea del usuario: ni la bandeja, ni el registro, ni el portapapeles, ni sus avisos.
func enPruebas() bool { return os.Getenv("TURBOQA") != "" }

// iconFromICO elige del .ico la imagen más cercana al tamaño pedido.
func iconFromICO(ico []byte, size int) uintptr {
	data := imageFromICO(ico, size)
	if data == nil {
		return 0
	}
	h, _, _ := procCreateIconFromRes.Call(uintptr(unsafe.Pointer(&data[0])), uintptr(len(data)), 1, 0x00030000, uintptr(size), uintptr(size), 0)
	return h
}

func imageFromICO(ico []byte, size int) []byte {
	if len(ico) < 6 {
		return nil
	}
	n := int(binary.LittleEndian.Uint16(ico[4:6]))
	best, bestDiff := -1, 1<<30
	for i := 0; i < n && 6+16*(i+1) <= len(ico); i++ {
		w := int(ico[6+16*i])
		if w == 0 {
			w = 256
		}
		d := w - size
		if d < 0 {
			d = -d*4 + 1 // mejor uno más grande que uno más pequeño
		}
		if d < bestDiff {
			best, bestDiff = i, d
		}
	}
	if best < 0 {
		return nil
	}
	e := ico[6+16*best:]
	ln, off := int(binary.LittleEndian.Uint32(e[8:12])), int(binary.LittleEndian.Uint32(e[12:16]))
	if ln <= 0 || off+ln > len(ico) {
		return nil
	}
	return ico[off : off+ln]
}

var (
	trayCallback = windows.NewCallback(trayWndProc)
	trayActual   atomic.Pointer[tray]
)

func startTray(hace trayHace, tip string) *tray {
	t := &tray{hace: hace, tip: tip, done: make(chan struct{})}
	ready := make(chan struct{})
	go t.run(ready)
	<-ready
	if t.hwnd == 0 {
		return nil
	}
	return t
}

func (t *tray) run(ready chan struct{}) {
	runtime.LockOSThread()
	defer close(t.done)
	trayActual.Store(t)
	size, _, _ := procGetSystemMetrics.Call(smCxSmIcon)
	if size == 0 {
		size = 16
	}
	t.icon = iconFromICO(icoApp, int(size))
	tbName, _ := windows.UTF16PtrFromString("TaskbarCreated")
	m, _, _ := procRegisterWindowMessage.Call(uintptr(unsafe.Pointer(tbName)))
	t.taskbarMsg = uint32(m)

	cls, _ := windows.UTF16PtrFromString("TurboSENDTray")
	var inst windows.Handle
	windows.GetModuleHandleEx(0, nil, &inst)
	wc := wndClassEx{WndProc: trayCallback, Instance: inst, ClassName: cls}
	wc.Size = uint32(unsafe.Sizeof(wc))
	procRegisterClassEx.Call(uintptr(unsafe.Pointer(&wc)))
	title, _ := windows.UTF16PtrFromString("TurboSEND junto al reloj")
	hwnd, _, _ := procCreateWindowEx.Call(0, uintptr(unsafe.Pointer(cls)), uintptr(unsafe.Pointer(title)), 0, 0, 0, 0, 0, 0, 0, uintptr(inst), 0)
	t.hwnd = hwnd
	if hwnd == 0 {
		close(ready)
		return
	}
	t.addIcon()
	close(ready)

	var msg msgT
	for {
		r, _, _ := procGetMessage.Call(uintptr(unsafe.Pointer(&msg)), 0, 0, 0)
		if int32(r) <= 0 {
			break
		}
		procTranslateMessage.Call(uintptr(unsafe.Pointer(&msg)))
		procDispatchMessage.Call(uintptr(unsafe.Pointer(&msg)))
	}
}

func setText(dst []uint16, s string) {
	u, _ := windows.UTF16FromString(s)
	if len(u) > len(dst) {
		u = append(u[:len(dst)-1:len(dst)-1], 0)
	}
	copy(dst, u)
}

func (t *tray) baseData(flags uint32) notifyIconData {
	d := notifyIconData{Wnd: t.hwnd, ID: 1, Flags: flags, Icon: t.icon, CallbackMessage: msgTray}
	d.Size = uint32(unsafe.Sizeof(d))
	t.mu.Lock()
	setText(d.Tip[:], t.tip)
	t.mu.Unlock()
	return d
}

// addIcon pone el icono. Con el PC recién encendido Windows a veces no contesta a tiempo; sin
// él, con la ventana escondida no habría forma de volver, así que se insiste (setTip).
func (t *tray) addIcon() {
	d := t.baseData(nifMessage | nifIcon | nifTip | nifShowTip)
	r, _, _ := procShellNotifyIcon.Call(nimAdd, uintptr(unsafe.Pointer(&d)))
	t.falta.Store(r == 0)
	if r == 0 {
		return
	}
	d.Version = notifyIconVersion4
	procShellNotifyIcon.Call(nimSetVersion, uintptr(unsafe.Pointer(&d)))
}

// setTip cambia el texto que sale al pasar por encima.
func (t *tray) setTip(s string) {
	if t == nil {
		return
	}
	t.mu.Lock()
	same := t.tip == s
	t.tip = s
	t.mu.Unlock()
	if !same || t.falta.Load() {
		procPostMessage.Call(t.hwnd, msgRefresh, 0, 0)
	}
}

// avisa enseña un aviso junto al icono (si los de Windows con botones no se pueden usar).
func (t *tray) avisa(g globo) {
	if t == nil {
		return
	}
	t.mu.Lock()
	t.globos = append(t.globos, g)
	t.mu.Unlock()
	procPostMessage.Call(t.hwnd, msgBalloon, 0, 0)
}

func (t *tray) enseñaGlobos() {
	t.mu.Lock()
	list := t.globos
	t.globos = nil
	t.mu.Unlock()
	for _, g := range list {
		d := t.baseData(nifInfo)
		setText(d.InfoTitle[:], g.titulo)
		setText(d.Info[:], g.texto)
		d.InfoFlags = niifInfo
		if g.callado {
			d.InfoFlags |= niifNoSound
		}
		procShellNotifyIcon.Call(nimModify, uintptr(unsafe.Pointer(&d)))
	}
}

func (t *tray) close() {
	if t == nil {
		return
	}
	t.closing.Store(true)
	procPostMessage.Call(t.hwnd, wmClose, 0, 0)
	select {
	case <-t.done:
	case <-time.After(3 * time.Second):
	}
}

const (
	cmdAbrir = iota + 100
	cmdNuevo
	cmdSalir
)

func (t *tray) menu() {
	h, _, _ := procCreatePopupMenu.Call()
	if h == 0 {
		return
	}
	defer procDestroyMenu.Call(h)
	add := func(flags uintptr, id uintptr, text string) {
		p, _ := windows.UTF16PtrFromString(text)
		procAppendMenu.Call(h, flags, id, uintptr(unsafe.Pointer(p)))
	}
	add(mfString, cmdAbrir, "Abrir")
	add(mfString, cmdNuevo, "Nuevo chat")
	add(mfSeparator, 0, "")
	add(mfString, cmdSalir, "Salir")
	var pt struct{ X, Y int32 }
	procGetCursorPos.Call(uintptr(unsafe.Pointer(&pt)))
	procSetForegroundWindow.Call(t.hwnd) // si no, el menú no se cierra al pulsar fuera
	cmd, _, _ := procTrackPopupMenu.Call(h, tpmReturnCmd|tpmRightButton|tpmNoNotify, uintptr(pt.X), uintptr(pt.Y), 0, t.hwnd, 0)
	procPostMessage.Call(t.hwnd, 0, 0, 0)
	switch cmd {
	case cmdAbrir:
		go t.hace.abrir()
	case cmdNuevo:
		go t.hace.nuevo()
	case cmdSalir:
		go t.hace.salir()
	}
}

func trayWndProc(hwnd, msg, wparam, lparam uintptr) uintptr {
	t := trayActual.Load()
	if t == nil {
		r, _, _ := procDefWindowProc.Call(hwnd, msg, wparam, lparam)
		return r
	}
	switch uint32(msg) {
	case msgTray:
		switch uint32(lparam & 0xffff) {
		case wmContextMenu:
			t.menu()
		case ninSelect, ninKeySelect, wmLButtonDblClk:
			go t.hace.abrir()
		case ninBalloonClick:
			go t.hace.globo()
		}
		return 0
	case msgRefresh:
		d := t.baseData(nifIcon | nifTip | nifShowTip)
		if r, _, _ := procShellNotifyIcon.Call(nimModify, uintptr(unsafe.Pointer(&d))); r == 0 {
			procShellNotifyIcon.Call(nimDelete, uintptr(unsafe.Pointer(&d))) // por si estaba a medias
			t.addIcon()
		}
		return 0
	case msgBalloon:
		t.enseñaGlobos()
		return 0
	case wmClose:
		if t.closing.Load() { // otro programa puede mandar WM_CLOSE a cualquier ventana
			procDestroyWindow.Call(hwnd)
		}
		return 0
	case wmDestroy:
		d := t.baseData(0)
		procShellNotifyIcon.Call(nimDelete, uintptr(unsafe.Pointer(&d)))
		procDestroyIcon.Call(t.icon)
		procPostQuitMessage.Call(0)
		return 0
	}
	if t.taskbarMsg != 0 && uint32(msg) == t.taskbarMsg {
		t.addIcon() // el Explorador se ha reiniciado
		return 0
	}
	r, _, _ := procDefWindowProc.Call(hwnd, msg, wparam, lparam)
	return r
}
