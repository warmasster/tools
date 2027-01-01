package main

// Un aviso de Windows y nada más: se pone el icono junto al reloj, se enseña el aviso, se
// espera a que se pulse o se vaya, y se quita todo.

import (
	"os"
	"runtime"
	"unsafe"

	"golang.org/x/sys/windows"
)

const (
	wmDestroy          = 0x0002
	wmTimer            = 0x0113
	wmLButtonUp        = 0x0202
	msgGlobo           = 0x8000 + 1
	ninSelect          = 0x0400
	ninBalloonHide     = 0x0403
	ninBalloonTimeout  = 0x0404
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
	niifUser           = 0x04
	niifLargeIcon      = 0x20
	notifyIconVersion4 = 4
	topeGloboMs        = 120_000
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

var (
	procShellNotifyIcon  = shell32.NewProc("Shell_NotifyIconW")
	procExtractIconEx    = shell32.NewProc("ExtractIconExW")
	procEstadoAvisos     = shell32.NewProc("SHQueryUserNotificationState")
	procRegisterClassEx  = user32.NewProc("RegisterClassExW")
	procCreateWindowEx   = user32.NewProc("CreateWindowExW")
	procDestroyWindow    = user32.NewProc("DestroyWindow")
	procDefWindowProc    = user32.NewProc("DefWindowProcW")
	procGetMessage       = user32.NewProc("GetMessageW")
	procTranslateMessage = user32.NewProc("TranslateMessage")
	procDispatchMessage  = user32.NewProc("DispatchMessageW")
	procPostQuitMessage  = user32.NewProc("PostQuitMessage")
	procSetTimer         = user32.NewProc("SetTimer")
)

// sinMolestar: false si hay un juego, un vídeo o una presentación a pantalla completa, o
// Windows está en «No molestar».
func sinMolestar() bool {
	const aceptaAvisos = 5
	var estado int32
	r, _, _ := procEstadoAvisos.Call(uintptr(unsafe.Pointer(&estado)))
	return r != 0 || estado == aceptaAvisos
}

func ponTexto(dst []uint16, s string) {
	u, _ := windows.UTF16FromString(s)
	if len(u) > len(dst) {
		u = append(u[:len(dst)-1:len(dst)-1], 0)
	}
	copy(dst, u)
}

func globo(titulo, texto string) (pulsado bool) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()

	var hwnd uintptr
	proc := windows.NewCallback(func(h uintptr, msg uint32, w, l uintptr) uintptr {
		switch msg {
		case msgGlobo:
			switch uint32(l & 0xFFFF) {
			case ninBalloonClick, ninSelect, wmLButtonUp:
				pulsado = true
				procDestroyWindow.Call(h)
			case ninBalloonTimeout, ninBalloonHide:
				procDestroyWindow.Call(h)
			}
			return 0
		case wmTimer:
			procDestroyWindow.Call(h)
			return 0
		case wmDestroy:
			procPostQuitMessage.Call(0)
			return 0
		}
		r, _, _ := procDefWindowProc.Call(h, uintptr(msg), w, l)
		return r
	})
	clase, _ := windows.UTF16PtrFromString("TurboSETUPAviso")
	nombre, _ := windows.UTF16PtrFromString("TurboSETUP")
	var inst windows.Handle
	windows.GetModuleHandleEx(0, nil, &inst)
	wc := wndClassEx{WndProc: proc, Instance: inst, ClassName: clase}
	wc.Size = uint32(unsafe.Sizeof(wc))
	procRegisterClassEx.Call(uintptr(unsafe.Pointer(&wc)))
	hwnd, _, _ = procCreateWindowEx.Call(0, uintptr(unsafe.Pointer(clase)), uintptr(unsafe.Pointer(nombre)), 0, 0, 0, 0, 0, 0, 0, uintptr(inst), 0)
	if hwnd == 0 {
		return false
	}

	var grande, chico uintptr
	if self, err := os.Executable(); err == nil {
		p, _ := windows.UTF16PtrFromString(self)
		procExtractIconEx.Call(uintptr(unsafe.Pointer(p)), 0, uintptr(unsafe.Pointer(&grande)), uintptr(unsafe.Pointer(&chico)), 1)
	}
	d := notifyIconData{Wnd: hwnd, ID: 1, Flags: nifMessage | nifIcon | nifTip | nifShowTip, CallbackMessage: msgGlobo, Icon: chico}
	d.Size = uint32(unsafe.Sizeof(d))
	ponTexto(d.Tip[:], "TurboSETUP")
	if r, _, _ := procShellNotifyIcon.Call(nimAdd, uintptr(unsafe.Pointer(&d))); r == 0 {
		procDestroyWindow.Call(hwnd)
		return false
	}
	d.Version = notifyIconVersion4
	procShellNotifyIcon.Call(nimSetVersion, uintptr(unsafe.Pointer(&d)))
	d.Flags, d.InfoFlags, d.BalloonIcon = nifInfo, niifUser|niifLargeIcon, grande
	ponTexto(d.InfoTitle[:], titulo)
	ponTexto(d.Info[:], texto)
	procShellNotifyIcon.Call(nimModify, uintptr(unsafe.Pointer(&d)))
	procSetTimer.Call(hwnd, 1, topeGloboMs, 0)

	var m msgT
	for {
		if r, _, _ := procGetMessage.Call(uintptr(unsafe.Pointer(&m)), 0, 0, 0); int32(r) <= 0 {
			break
		}
		procTranslateMessage.Call(uintptr(unsafe.Pointer(&m)))
		procDispatchMessage.Call(uintptr(unsafe.Pointer(&m)))
	}
	procShellNotifyIcon.Call(nimDelete, uintptr(unsafe.Pointer(&d)))
	return pulsado
}
