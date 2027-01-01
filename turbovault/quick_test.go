package main

import (
	"strings"
	"testing"
	"time"
	"unicode/utf16"

	"turbovault/internal/vault"
)

// fakeDesk es un Windows de mentira: aquí no se registra ningún atajo ni se pulsa nada.
type fakeDesk struct {
	busy     map[hotkey]bool
	set      hotkey
	front    frontWindow
	typed    strings.Builder
	onType   func(n int) // para cambiar de ventana a medias
	held     int         // vueltas con una tecla apretada
	focused  int
	failType bool
}

func (d *fakeDesk) Hotkey(h hotkey) error {
	d.set = hotkey{}
	if h.Key != 0 && d.busy[h] {
		return errBusyKey
	}
	d.set = h
	return nil
}
func (d *fakeDesk) Front() frontWindow { return d.front }
func (d *fakeDesk) Focus(frontWindow)  { d.focused++ }
func (d *fakeDesk) KeysUp() bool       { d.held--; return d.held < 0 }
func (d *fakeDesk) Type(u []uint16) error {
	if d.failType {
		return errBusyKey
	}
	d.typed.WriteString(string(utf16.Decode(u)))
	if d.onType != nil {
		d.onType(d.typed.Len())
	}
	return nil
}
func (d *fakeDesk) Tab() error          { d.typed.WriteString("⇥"); return nil }
func (d *fakeDesk) Sleep(time.Duration) {}

func TestAtajos(t *testing.T) {
	for in, want := range map[string]hotkey{
		"ctrl+shift+space": {modCtrl | modShift, 0x20},
		"Win+Alt+V":        {modWin | modAlt, 'V'},
		"ctrl+shift+9":     {modCtrl | modShift, '9'},
		"ctrl+f12":         {modCtrl, 0x7B},
		"ctrl+alt+space":   {modCtrl | modAlt, 0x20},
	} {
		if got, err := parseHotkey(in); err != nil || got != want {
			t.Errorf("%s: %+v %v", in, got, err)
		}
	}
	for _, in := range []string{"", "ctrl", "ctrl+c", "shift+a", "f5", "a", "ctrl+alt+e", "ctrl+alt+shift+2", "ctrl+ctrl+a", "ctrl+shift+a+b", "ctrl+shift+intro", "ctrl+shift+f13", "ctrl+shift+ñ"} {
		if got, err := parseHotkey(in); err == nil {
			t.Errorf("%q vale: %+v", in, got)
		}
	}
	if defaultSettings().QuickKey != defaultQuickKey {
		t.Error("de fábrica")
	}
	s := Settings{QuickKey: "ctrl+c"}
	s.sanitize()
	if s.QuickKey != defaultQuickKey {
		t.Error("un atajo peligroso puesto a mano en el archivo:", s.QuickKey)
	}
}

func TestAtajoOcupado(t *testing.T) {
	a := newTestAgent(t)
	def, _ := parseHotkey(defaultQuickKey)
	other, _ := parseHotkey("ctrl+shift+k")
	d := &fakeDesk{busy: map[hotkey]bool{def: true}}
	a.startQuick(d)
	if !a.settingsForUI().QuickBusy {
		t.Error("no dice que está ocupado")
	}
	var s SettingsUI
	must(t, a, app(), "setSettings", map[string]string{"quickKey": "ctrl+shift+k"}, &s)
	if s.QuickBusy || s.QuickKey != "ctrl+shift+k" || d.set != other {
		t.Errorf("%+v %+v", s, d.set)
	}
	// Uno ocupado no se guarda y se queda el de antes.
	if _, err := do(t, a, app(), "setSettings", map[string]string{"quickKey": defaultQuickKey}); code(err) != "busy" {
		t.Error(err)
	}
	if getSettings().QuickKey != "ctrl+shift+k" || d.set != other || a.settingsForUI().QuickBusy {
		t.Errorf("se ha perdido el de antes: %+v", d.set)
	}
	if _, err := do(t, a, app(), "setSettings", map[string]string{"quickKey": "ctrl+c"}); code(err) != "invalid" {
		t.Error(err)
	}
	must(t, a, app(), "setSettings", map[string]string{"quickKey": ""}, &s)
	if s.QuickKey != "" || d.set != (hotkey{}) {
		t.Errorf("apagado: %+v %+v", s.QuickKey, d.set)
	}
	if _, err := do(t, a, ext(), "setSettings", map[string]string{"quickKey": ""}); err == nil {
		t.Error("el navegador puede cambiarlo")
	}
}

func TestEscribirEnLaVentana(t *testing.T) {
	a := openVault(t)
	it := put(t, a, vault.Item{Title: "Juego", Username: "ana@correo.example"}, vault.Secret{Password: "ñ-€-😀-clave"})
	game := frontWindow{Hwnd: 7, PID: 70, Title: "Iniciar sesión", App: "juego.exe"}
	d := &fakeDesk{front: game, held: 3}
	a.desk = d
	if _, err := do(t, a, app(), "quickWrite", map[string]string{"id": it.ID, "target": ""}); code(err) != "moved" {
		t.Error("sin haber pulsado el atajo:", err)
	}
	hot := func(w frontWindow) QuickInfo { // como quickOpen, sin abrir la ventana
		a.mu.Lock()
		a.quickN++
		a.quickWin = w
		a.mu.Unlock()
		var q QuickInfo
		must(t, a, app(), "quickInfo", nil, &q)
		return q
	}
	q := hot(game)
	if q.Title != "Iniciar sesión" || q.App != "juego.exe" || q.Target == "" {
		t.Fatalf("%+v", q)
	}
	write := func(target string) error {
		d.typed.Reset()
		_, err := do(t, a, app(), "quickWrite", map[string]string{"id": it.ID, "target": target})
		return err
	}
	if err := write(q.Target); err != nil || d.typed.String() != "ana@correo.example⇥ñ-€-😀-clave" {
		t.Fatalf("%q %v", d.typed.String(), err)
	}
	if _, err := do(t, a, ext(), "quickWrite", map[string]string{"id": it.ID, "target": q.Target}); err == nil {
		t.Error("el navegador puede escribir en otros programas")
	}

	// Otra ventana delante, el mismo programa con otro título, u otra vuelta del atajo: nada.
	for name, w := range map[string]frontWindow{
		"otra ventana":  {Hwnd: 8, PID: 70, Title: game.Title},
		"otro programa": {Hwnd: 7, PID: 71, Title: game.Title},
		"otra pestaña":  {Hwnd: 7, PID: 70, Title: "Chat"},
		"ninguna":       {},
	} {
		d.front = w
		if err := write(q.Target); code(err) != "moved" || d.typed.Len() != 0 {
			t.Errorf("%s: ha escrito %q (%v)", name, d.typed.String(), err)
		}
	}
	d.front = game
	hot(game)
	if err := write(q.Target); code(err) != "moved" || d.typed.Len() != 0 {
		t.Errorf("con el nombre de antes: %v", err)
	}

	// Si a medias aparece otra ventana, para en seco.
	q = hot(game)
	d.onType = func(n int) {
		if n >= 8 {
			d.front = frontWindow{Hwnd: 9, PID: 90, Title: "Aviso"}
		}
	}
	if err := write(q.Target); code(err) != "moved" || d.typed.String() != "ana@corr" {
		t.Errorf("ha seguido: %q %v", d.typed.String(), err)
	}
	d.onType, d.front = nil, game

	d.failType = true
	if err := write(q.Target); code(err) != "moved" {
		t.Error(err)
	}
	d.failType = false

	// Con una tecla apretada no se escribe: saldrían atajos.
	d.held = 1000
	if err := write(q.Target); code(err) != "moved" || d.typed.Len() != 0 {
		t.Errorf("con Ctrl apretado: %q %v", d.typed.String(), err)
	}
	d.held = 0

	admin := game
	admin.Admin = true
	q = hot(admin)
	if err := write(q.Target); code(err) != "admin" || d.typed.Len() != 0 {
		t.Error("como administrador:", err)
	}
}
