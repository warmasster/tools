package main

// Los atajos de teclado: «Ctrl+Alt+O», «F9», «Ctrl+Mayús+Inicio»… Se guardan
// tal como se leen. Uno pone y quita el overlay, otro (opcional) pasa de «Solo
// FPS» a «Completo» y otro (opcional) empieza y acaba un tramo.

import (
	"errors"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

const (
	modAlt      = 0x0001
	modCtrl     = 0x0002
	modShift    = 0x0004
	modNoRepeat = 0x4000

	comboOverlay = "Ctrl+Alt+O"
	comboTramo   = "Ctrl+Alt+T"
)

// teclas que se pueden usar solas: casi nadie las usa para otra cosa.
var teclasSueltas = map[string]uint32{"Insert": 0x2D, "Pausa": 0x13, "Bloq Despl": 0x91}

// y las que necesitan Ctrl o Alt: con un atajo solo dejarían de funcionar en todos los programas.
var teclasConCompania = map[string]uint32{"Supr": 0x2E, "Inicio": 0x24, "Fin": 0x23, "RePág": 0x21, "AvPág": 0x22}

func init() {
	for i := 1; i <= 24; i++ {
		teclasSueltas[fmt.Sprintf("F%d", i)] = uint32(0x6F + i)
	}
	for i := 0; i <= 9; i++ {
		teclasConCompania[fmt.Sprintf("Num %d", i)] = uint32(0x60 + i)
	}
}

// leeCombo entiende un atajo y lo devuelve escrito siempre igual.
func leeCombo(s string) (mods, vk uint32, canon string, err error) {
	parts := strings.Split(s, "+")
	key := parts[len(parts)-1]
	for _, m := range parts[:len(parts)-1] {
		switch m {
		case "Ctrl":
			mods |= modCtrl
		case "Alt":
			mods |= modAlt
		case "Mayús":
			mods |= modShift
		default:
			return 0, 0, "", errors.New("ese atajo no vale")
		}
	}
	n := 0
	for _, m := range []struct {
		bit  uint32
		name string
	}{{modCtrl, "Ctrl"}, {modAlt, "Alt"}, {modShift, "Mayús"}} {
		if mods&m.bit != 0 {
			canon += m.name + "+"
			n++
		}
	}
	canon += key
	if v, ok := teclasSueltas[key]; ok {
		if key == "F4" && mods&modAlt != 0 {
			return 0, 0, "", errors.New("Alt+F4 cierra los juegos: elige otro")
		}
		if key == "F12" && mods == 0 {
			return 0, 0, "", errors.New("Windows se guarda F12 para él: ponle Ctrl o Alt")
		}
		return mods, v, canon, nil
	}
	if v, ok := teclasConCompania[key]; ok {
		if mods&(modCtrl|modAlt) == 0 {
			return 0, 0, "", errors.New("esa tecla necesita Ctrl o Alt delante: si no, dejaría de funcionar en los demás programas")
		}
		return mods, v, canon, nil
	}
	if len(key) == 1 && (key[0] >= 'A' && key[0] <= 'Z' || key[0] >= '0' && key[0] <= '9') {
		if n < 2 {
			return 0, 0, "", errors.New("con una letra o un número hacen falta dos de Ctrl, Alt y Mayús: si no, dejarías de poder usarla en los demás programas")
		}
		return mods, uint32(key[0]), canon, nil
	}
	return 0, 0, "", errors.New("esa tecla no se puede usar en un atajo")
}

var (
	procMapVirtualKey     = user32.NewProc("MapVirtualKeyExW")
	procToUnicodeEx       = user32.NewProc("ToUnicodeEx")
	procGetKeyboardLayout = user32.NewProc("GetKeyboardLayout")
)

// escribeConAltGr dice qué escribe esa tecla con Alt Gr en el teclado que se está usando
// («» si nada). Para Windows, Alt Gr es lo mismo que Ctrl+Alt: un atajo así se come la @ o el €.
func escribeConAltGr(vk uint32, mayus bool) string {
	hwnd, _, _ := procGetForegroundWindow.Call()
	hilo, _, _ := procGetWindowThreadPID.Call(hwnd, 0)
	hkl, _, _ := procGetKeyboardLayout.Call(hilo)
	sc, _, _ := procMapVirtualKey.Call(uintptr(vk), 0, hkl)
	var teclas [256]byte
	teclas[0x11], teclas[0x12] = 0x80, 0x80 // Ctrl y Alt
	if mayus {
		teclas[0x10] = 0x80
	}
	var out [8]uint16
	n, _, _ := procToUnicodeEx.Call(uintptr(vk), sc, uintptr(unsafe.Pointer(&teclas[0])), uintptr(unsafe.Pointer(&out[0])), uintptr(len(out)), 4, hkl) // 4: sin tocar el estado del teclado
	if int32(n) == 0 || out[0] <= ' ' {
		return ""
	}
	return windows.UTF16ToString(out[:1])
}

// atajo es cada uno de los que se le piden a Windows (id es su número).
type atajo struct {
	id     uintptr
	quiere func(Settings) string
	hace   func(*Agent)
}

var atajos = []atajo{
	{1, func(s Settings) string {
		if s.Overlay.Hotkey {
			return s.Overlay.Combo
		}
		return ""
	}, (*Agent).toggleOverlay},
	{2, func(s Settings) string { return s.Overlay.ModeCombo }, (*Agent).toggleMode},
	{3, func(s Settings) string {
		if s.Segments {
			return s.SegCombo
		}
		return ""
	}, (*Agent).marcaTramo},
}

// ordenaAtajos deja los atajos guardados en condiciones (los de versiones anteriores solo
// guardaban una letra) y sin repetir.
func (s *Settings) ordenaAtajos() {
	o := &s.Overlay
	if _, _, c, err := leeCombo(o.Combo); err == nil {
		o.Combo = c
	} else {
		if !slices.Contains(hotkeyKeys, o.Key) {
			o.Key = hotkeyKeys[0]
		}
		o.Combo = "Ctrl+Alt+" + o.Key
	}
	// La letra se sigue apuntando para que una versión anterior encuentre algo que entienda.
	if k, ok := strings.CutPrefix(o.Combo, "Ctrl+Alt+"); ok && slices.Contains(hotkeyKeys, k) {
		o.Key = k
	} else if !slices.Contains(hotkeyKeys, o.Key) {
		o.Key = hotkeyKeys[0]
	}
	if _, _, c, err := leeCombo(o.ModeCombo); err == nil && c != o.Combo {
		o.ModeCombo = c
	} else {
		o.ModeCombo = ""
	}
	if _, _, c, err := leeCombo(s.SegCombo); err == nil && c != o.Combo && c != o.ModeCombo {
		s.SegCombo = c
	} else {
		s.SegCombo = comboTramo
		for i := 0; s.SegCombo == o.Combo || s.SegCombo == o.ModeCombo; i++ {
			s.SegCombo = "Ctrl+Alt+F" + strconv.Itoa(6+i)
		}
	}
}

// pausaAtajos los suelta mientras se teclea uno nuevo en la ventana (si no, se los quedaría Windows).
func (a *Agent) pausaAtajos(on bool) {
	a.mu.Lock()
	if on {
		a.atajosOff = time.Now().Add(15 * time.Second)
	} else {
		a.atajosOff = time.Time{}
	}
	a.mu.Unlock()
	a.ui.refresh()
}

func (a *Agent) atajosEnPausa() bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	return time.Now().Before(a.atajosOff)
}
