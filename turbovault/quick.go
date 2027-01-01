package main

// Buscador rápido: con un atajo de teclado sale una ventanita sobre cualquier programa, se
// busca y se copia. También puede escribir el usuario y la contraseña en el programa de
// delante: solo si es la misma ventana que se ha enseñado por su nombre.
//
// Lo que toca Windows (el atajo, la ventana de delante, las pulsaciones) va detrás de
// desktop: en las pruebas es uno de mentira.

import (
	"errors"
	"strconv"
	"strings"
	"time"
	"unicode/utf16"

	"turbovault/internal/ipc"
	"turbovault/internal/vault"
)

const defaultQuickKey = "ctrl+shift+space"

// frontWindow es la ventana que estaba delante al pulsar el atajo.
type frontWindow struct {
	Hwnd  uintptr
	PID   uint32
	Title string
	App   string // el nombre del .exe
	Admin bool   // abierta como administrador: Windows no deja escribirle
}

func (w frontWindow) same(o frontWindow) bool { return w.Hwnd == o.Hwnd && w.PID == o.PID }

type desktop interface {
	Hotkey(h hotkey) error // el valor vacío lo quita
	Front() frontWindow
	Focus(w frontWindow)
	KeysUp() bool              // no hay Ctrl, Alt, Mayús ni Windows apretadas
	Type(units []uint16) error // letras sueltas (UTF-16)
	Tab() error
	Sleep(d time.Duration)
}

// ---------- el atajo ----------

type hotkey struct{ Mods, Key uint32 }

const (
	modAlt   = 1
	modCtrl  = 2
	modShift = 4
	modWin   = 8
)

var errHotkey = errCode("invalid", "Ese atajo no vale. Usa dos teclas de Ctrl, Alt, Mayús o Windows y una letra, un número, Espacio o F1–F12.")

var errAltGr = errCode("invalid", "Ctrl + Alt con una letra o un número es lo mismo que la tecla AltGr (la de @ y €), y estorbaría al escribir. Prueba con Ctrl + Mayús.")

// parseHotkey entiende «ctrl+shift+space». No deja atajos que estorbarían al escribir:
// los de una sola tecla de control (Ctrl+C) ni Ctrl+Alt con una letra o un número, que en
// un teclado español es AltGr (@, €, #…).
func parseHotkey(s string) (hotkey, error) {
	var h hotkey
	n := 0
	for _, p := range strings.Split(strings.ToLower(s), "+") {
		m := map[string]uint32{"alt": modAlt, "ctrl": modCtrl, "shift": modShift, "win": modWin}[p]
		switch {
		case m != 0:
			if h.Mods&m == 0 {
				n++
			}
			h.Mods |= m
			continue
		case h.Key != 0:
			return hotkey{}, errHotkey
		case p == "space":
			h.Key = 0x20
		case len(p) == 1 && (p[0] >= 'a' && p[0] <= 'z' || p[0] >= '0' && p[0] <= '9'):
			h.Key = uint32(strings.ToUpper(p)[0])
		case len(p) > 1 && p[0] == 'f':
			f, err := strconv.Atoi(p[1:])
			if err != nil || f < 1 || f > 12 {
				return hotkey{}, errHotkey
			}
			h.Key = 0x70 + uint32(f) - 1
		default:
			return hotkey{}, errHotkey
		}
	}
	letter := h.Key >= '0' && h.Key <= 'Z'
	fkey := h.Key >= 0x70
	switch {
	case h.Key == 0,
		n < 2 && !(fkey && n == 1):
		return hotkey{}, errHotkey
	case letter && h.Mods&(modCtrl|modAlt) == modCtrl|modAlt:
		return hotkey{}, errAltGr
	}
	return h, nil
}

// SettingsUI son los ajustes que ve la ventana.
type SettingsUI struct {
	Settings
	QuickBusy bool `json:"quickBusy"` // otro programa tiene ya el atajo
}

func (a *Agent) settingsForUI() SettingsUI {
	s := getSettings()
	s.Fails, s.WaitUntil = 0, 0
	a.mu.Lock()
	defer a.mu.Unlock()
	return SettingsUI{s, a.quickBusy}
}

// startQuick pone el atajo guardado. Si lo tiene otro programa, se dice en Ajustes.
func (a *Agent) startQuick(d desktop) {
	a.desk = d
	key := getSettings().QuickKey
	if key == "" {
		return
	}
	h, err := parseHotkey(key)
	if err == nil {
		err = d.Hotkey(h)
	}
	a.mu.Lock()
	a.quickBusy = err != nil
	a.mu.Unlock()
	if err != nil {
		logf("el atajo del buscador rápido está ocupado")
	}
}

// setQuickKey cambia el atajo (vacío, lo apaga). Si no se puede, se queda el de antes.
func (a *Agent) setQuickKey(key string) error {
	key = strings.ToLower(strings.TrimSpace(key))
	var h hotkey
	if key != "" {
		var err error
		if h, err = parseHotkey(key); err != nil {
			return err
		}
	}
	if a.desk != nil {
		if err := a.desk.Hotkey(h); err != nil {
			busy := true
			if old, e := parseHotkey(getSettings().QuickKey); e == nil {
				busy = a.desk.Hotkey(old) != nil
			}
			a.mu.Lock()
			a.quickBusy = busy && getSettings().QuickKey != ""
			a.mu.Unlock()
			return errCode("busy", "Ese atajo ya lo usa otro programa. Prueba con otro.")
		}
	}
	a.mu.Lock()
	a.quickBusy = false
	a.mu.Unlock()
	updateSettings(func(s *Settings) { s.QuickKey = key })
	return nil
}

// ---------- la ventanita ----------

// quickOpen sale al pulsar el atajo. w es la ventana que estaba delante.
func (a *Agent) quickOpen(w frontWindow) {
	if !a.v.Exists() {
		a.openWindow("")
		return
	}
	a.mu.Lock()
	var open *ipc.Conn
	var pid uint32
	for c, cs := range a.conns {
		if cs.peer.Quick {
			open, pid = c, cs.peer.PID
		}
	}
	if pid == 0 || w.PID != pid { // si ya estaba delante, es para esconderla
		if a.isWindow(w.PID) {
			w = frontWindow{} // en TurboVAULT no hay nada que escribir
		}
		a.quickN++
		a.quickWin = w
	}
	a.mu.Unlock()
	if open == nil {
		a.openWindow("quick")
		return
	}
	allowForeground(pid)
	open.Write(ipc.Message{Event: "quick"})
}

// QuickInfo es en qué ventana se escribiría.
type QuickInfo struct {
	Target string `json:"target"` // vacío: en ninguna
	Title  string `json:"title"`
	App    string `json:"app"`
	Admin  bool   `json:"admin"`
}

func (a *Agent) quickInfo() QuickInfo {
	a.mu.Lock()
	defer a.mu.Unlock()
	w := a.quickWin
	if w.Hwnd == 0 {
		return QuickInfo{}
	}
	return QuickInfo{Target: strconv.Itoa(a.quickN), Title: w.Title, App: w.App, Admin: w.Admin}
}

var errMoved = errCode("moved", "Esa ventana ya no está delante, así que no se ha escrito nada en ella. Vuelve a ella y abre otra vez el buscador.")

// quickWrite escribe el usuario, un tabulador y la contraseña en la ventana que se enseñó
// (target). Antes de cada trozo mira que siga siendo la de delante: si aparece otra, para.
func (a *Agent) quickWrite(id, target string) error {
	if a.desk == nil {
		return errDenied
	}
	it, sec, err := a.v.Get(id)
	if err != nil {
		return err
	}
	if sec.Password == "" {
		return errCode("invalid", "Esta entrada no tiene contraseña que escribir.")
	}
	a.mu.Lock()
	w, n := a.quickWin, strconv.Itoa(a.quickN)
	a.mu.Unlock()
	switch {
	case w.Hwnd == 0 || target == "" || target != n:
		return errMoved
	case w.Admin:
		return errCode("admin", "Ese programa está abierto como administrador y Windows no deja escribirle. Copia la contraseña y pégala tú.")
	}
	if err := typeInto(a.desk, w, it.Username, sec.Password); err != nil {
		return err
	}
	a.v.Touch(id)
	a.event(vault.Event{Kind: "typed", Item: id, Title: it.Title, Origin: w.App, Src: "app"})
	a.broadcast()
	return nil
}

// typeInto espera a que la ventana vuelva a estar delante y se suelten las teclas del
// atajo, y escribe.
func typeInto(d desktop, w frontWindow, user, pass string) error {
	d.Focus(w)
	ready := false
	for i := 0; i < 60 && !ready; i++ { // hasta 3 s
		ready = d.Front().same(w) && d.KeysUp()
		if !ready {
			d.Sleep(50 * time.Millisecond)
		}
	}
	if !ready {
		return errMoved
	}
	if now := d.Front(); now.Title != w.Title { // el mismo navegador, con otra pestaña
		return errMoved
	}
	put := func(s string) error {
		u := utf16.Encode([]rune(s))
		defer clear(u)
		for i := 0; i < len(u); {
			n := min(4, len(u)-i)
			if i+n < len(u) && utf16.IsSurrogate(rune(u[i+n])) && u[i+n] >= 0xDC00 {
				n++ // no partir un símbolo en dos
			}
			if !d.Front().same(w) {
				return errStopped
			}
			if err := d.Type(u[i : i+n]); err != nil {
				return errStopped
			}
			i += n
			d.Sleep(8 * time.Millisecond)
		}
		return nil
	}
	if user != "" {
		if err := put(user); err != nil {
			return err
		}
		if !d.Front().same(w) || d.Tab() != nil {
			return errStopped
		}
		d.Sleep(60 * time.Millisecond)
	}
	return put(pass)
}

var errStopped = errCode("moved", "Se ha parado a medias: ha aparecido otra ventana delante o Windows no ha dejado escribir. Borra lo que haya quedado escrito y prueba a copiar.")

var errBusyKey = errors.New("ocupado")
