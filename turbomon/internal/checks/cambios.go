package checks

// Lo que cambia TurboMON en Windows: cada arreglo apunta cómo estaba antes y
// cómo lo ha dejado, para poder deshacerlo. Leer y escribir pasa por Sistema:
// el de verdad es Windows{} y las pruebas usan uno de mentira.

import (
	"encoding/hex"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"

	"turbomon/internal/parts"
	"turbomon/internal/sensors"
)

// Sistema lee y cambia Windows. Cada cosa tiene una clave y su valor va en texto:
//
//	plan                          el plan de energía activo (GUID)
//	cpumax:<plan>                 máximo del procesador enchufado en ese plan (%)
//	reg:<ruta>|<nombre>           un número del registro del usuario («» = no está)
//	arranque:<raíz>|<ruta>|<nombre>  si un programa arranca con Windows (hexadecimal, «» = sin tocar)
//	raton                         umbrales y aceleración («6 10 1»)
//	pantalla:<aparato>|<ruta>     «1920x1080@60»
type Sistema interface {
	Lee(clave string) (string, error)
	Pon(clave, valor string) error
	// Prueba cambia una pantalla sin guardarlo: si el PC se reinicia, vuelve sola.
	// Con valor «» vuelve a lo que Windows tenga guardado.
	Prueba(clave, valor string) error
	// Meta dice qué hay que cambiar para un arreglo (con Antes sin rellenar).
	Meta(fix string) (Arreglo, error)
}

// Cambio es una cosa que se ha cambiado.
type Cambio struct {
	Clave   string `json:"clave"`
	Antes   string `json:"antes"`
	Despues string `json:"despues"`
}

// Arreglo es un cambio hecho por TurboMON, con lo necesario para deshacerlo.
type Arreglo struct {
	ID      string   `json:"id"`
	Fix     string   `json:"fix"`   // qué arreglo es
	Check   string   `json:"check"` // la ficha de la revisión a la que pertenece
	Title   string   `json:"title"`
	Text    string   `json:"text"` // «60 Hz → 165 Hz»
	At      int64    `json:"at"`
	Cambios []Cambio `json:"cambios"`
}

// Cómo está ahora lo que cambió un arreglo.
const (
	Puesto   = "puesto"   // sigue como lo dejó TurboMON
	Vuelto   = "vuelto"   // ya está como antes del arreglo
	Cambiado = "cambiado" // alguien lo ha cambiado después
	NoSeSabe = "nosabe"   // ahora no se puede mirar (la pantalla no está enchufada…)
)

// DePantalla dice si el arreglo cambia una pantalla (se prueba 15 s antes de dejarlo).
func (a Arreglo) DePantalla() bool {
	return len(a.Cambios) == 1 && strings.HasPrefix(a.Cambios[0].Clave, "pantalla:")
}

// Prepara apunta cómo está todo antes de un arreglo, sin cambiar nada.
func Prepara(s Sistema, fix string) (Arreglo, error) {
	a, err := s.Meta(fix)
	if err != nil {
		return a, err
	}
	a.Fix, a.At = fix, time.Now().Unix()
	a.ID = fmt.Sprintf("%d-%s", time.Now().UnixNano(), fix)
	for i := range a.Cambios {
		c := &a.Cambios[i]
		if c.Antes, err = s.Lee(c.Clave); err != nil {
			return a, fmt.Errorf("no se ha cambiado nada: no se puede ver cómo está ahora (%w)", err)
		}
	}
	if a.Text == "" && len(a.Cambios) > 0 {
		c := a.Cambios[len(a.Cambios)-1]
		a.Text = Resume(c.Clave, c.Antes, c.Despues)
	}
	return a, nil
}

// Aplica hace el arreglo. Si algo falla a medias, deja lo que ya había cambiado como estaba.
func (a *Arreglo) Aplica(s Sistema) error {
	for i := range a.Cambios {
		c := &a.Cambios[i]
		if err := s.Pon(c.Clave, c.Despues); err != nil {
			for j := i - 1; j >= 0; j-- {
				s.Pon(a.Cambios[j].Clave, a.Cambios[j].Antes)
			}
			return err
		}
	}
	a.Relee(s)
	return nil
}

// Relee apunta cómo ha quedado de verdad (Windows puede redondear: 144 Hz se queda en 143).
func (a *Arreglo) Relee(s Sistema) {
	for i := range a.Cambios {
		if v, err := s.Lee(a.Cambios[i].Clave); err == nil && v != a.Cambios[i].Antes {
			a.Cambios[i].Despues = v
		}
	}
}

// Mira dice cómo está ahora lo que cambió el arreglo y, si otro lo ha cambiado, cómo.
func (a Arreglo) Mira(s Sistema) (estado, ahora string) {
	igual, antes := true, true
	for _, c := range a.Cambios {
		v, err := s.Lee(c.Clave)
		if err != nil {
			return NoSeSabe, err.Error()
		}
		if v != c.Despues {
			igual = false
			ahora = Valor(c.Clave, v)
		}
		if v != c.Antes {
			antes = false
		}
	}
	switch {
	case antes:
		return Vuelto, ""
	case igual:
		return Puesto, ""
	}
	return Cambiado, ahora
}

// Deshaz deja todo como estaba antes del arreglo. Si no puede con algo, lo demás se queda
// como estaba al empezar a deshacer.
func (a Arreglo) Deshaz(s Sistema) error {
	hecho := map[string]string{}
	for i := len(a.Cambios) - 1; i >= 0; i-- {
		c := a.Cambios[i]
		v, err := s.Lee(c.Clave)
		if err == nil && v != c.Antes {
			err = s.Pon(c.Clave, c.Antes)
		}
		if err != nil {
			for k, x := range hecho {
				s.Pon(k, x)
			}
			return err
		}
		hecho[c.Clave] = v
	}
	return nil
}

// ---------- en palabras ----------

// Valor dice un valor en palabras.
func Valor(clave, v string) string {
	tipo, resto, _ := strings.Cut(clave, ":")
	switch tipo {
	case "plan":
		if g, err := windows.GUIDFromString(v); err == nil {
			if n := planName(g); n != "" {
				return "«" + n + "»"
			}
		}
		return "otro plan"
	case "cpumax":
		return v + " %"
	case "raton":
		if v == ratonQuieto {
			return "desactivada"
		}
		return "activada"
	case "arranque":
		if apagado(v) {
			return "no arranca con Windows"
		}
		return "arranca con Windows"
	case "pantalla":
		w, h, hz, ok := leeModo(v)
		if !ok {
			return "otra"
		}
		return fmt.Sprintf("%d×%d a %d Hz", w, h, hz)
	case "reg":
		on := v != "0"
		if strings.Contains(resto, "HistoricalCaptureEnabled") {
			return map[bool]string{true: "grabando siempre", false: "sin grabar"}[on && v != ""]
		}
		return map[bool]string{true: "activado", false: "desactivado"}[on]
	}
	return v
}

// Resume dice un cambio en corto: «60 Hz → 165 Hz».
func Resume(clave, antes, despues string) string {
	if strings.HasPrefix(clave, "pantalla:") {
		w, h, hz, ok := leeModo(antes)
		w2, h2, hz2, ok2 := leeModo(despues)
		if ok && ok2 && w == w2 && h == h2 {
			return fmt.Sprintf("%d Hz → %d Hz", hz, hz2)
		}
		if ok && ok2 && hz == hz2 {
			return fmt.Sprintf("%d×%d → %d×%d", w, h, w2, h2)
		}
	}
	return Valor(clave, antes) + " → " + Valor(clave, despues)
}

func modo(w, h, hz int) string { return fmt.Sprintf("%dx%d@%d", w, h, hz) }

func leeModo(v string) (w, h, hz int, ok bool) {
	n, err := fmt.Sscanf(v, "%dx%d@%d", &w, &h, &hz)
	return w, h, hz, err == nil && n == 3 && w > 0 && h > 0 && hz > 0
}

const ratonQuieto = "0 0 0"

// Apagado es como deja el Administrador de tareas un programa que no arranca con Windows.
const Apagado = "030000000000000000000000"

func apagado(v string) bool {
	b, err := hex.DecodeString(v)
	return err == nil && len(b) > 0 && b[0]&1 == 1
}

// ---------- Windows de verdad ----------

// Windows es el Sistema de verdad.
type Windows struct{}

func quePantalla(clave string) (Monitor, error) {
	dev, path, _ := strings.Cut(strings.TrimPrefix(clave, "pantalla:"), "|")
	ms := Monitors()
	for _, m := range ms { // la misma pantalla, aunque Windows le haya cambiado el número
		if path != "" && m.Path == path {
			return m, nil
		}
	}
	for _, m := range ms {
		if path == "" && m.Device == dev {
			return m, nil
		}
	}
	return Monitor{}, errors.New("esa pantalla no está conectada")
}

func claveRaiz(s string) (registry.Key, string) {
	if r, ok := strings.CutPrefix(s, "HKLM|"); ok {
		return registry.LOCAL_MACHINE, r
	}
	return registry.CURRENT_USER, strings.TrimPrefix(s, "HKCU|")
}

// Lee dice cómo está algo ahora.
func (Windows) Lee(clave string) (string, error) {
	tipo, resto, _ := strings.Cut(clave, ":")
	switch tipo {
	case "plan":
		p, err := ActivePlan()
		return p.GUID.String(), err
	case "cpumax":
		g, err := windows.GUIDFromString(resto)
		if err != nil {
			return "", err
		}
		v, err := processorMaxOf(g)
		if err != nil {
			return "", errors.New("ese plan de energía ya no existe")
		}
		return strconv.Itoa(v), nil
	case "reg":
		path, name, _ := strings.Cut(resto, "|")
		if v, ok := regDword(registry.CURRENT_USER, path, name); ok {
			return strconv.FormatUint(v, 10), nil
		}
		return "", nil
	case "arranque":
		root, r := claveRaiz(resto)
		path, name, _ := strings.Cut(r, "|")
		k, err := registry.OpenKey(root, path, registry.QUERY_VALUE)
		if err != nil {
			return "", nil
		}
		defer k.Close()
		b, _, err := k.GetBinaryValue(name)
		if err != nil {
			return "", nil
		}
		return hex.EncodeToString(b), nil
	case "raton":
		var v [3]int32
		if r, _, e := pSysParams.Call(0x0003, 0, uintptr(unsafe.Pointer(&v[0])), 0); r == 0 { // SPI_GETMOUSE
			return "", e
		}
		return fmt.Sprintf("%d %d %d", v[0], v[1], v[2]), nil
	case "pantalla":
		m, err := quePantalla(clave)
		return modo(m.Width, m.Height, m.Hz), err
	}
	return "", errors.New("no se sabe mirar eso")
}

// Pon cambia algo y lo deja guardado.
func (Windows) Pon(clave, valor string) error {
	tipo, resto, _ := strings.Cut(clave, ":")
	switch tipo {
	case "plan":
		g, err := windows.GUIDFromString(valor)
		if err != nil {
			return err
		}
		if SetPlan(g) != nil {
			return errors.New("Windows no ha dejado cambiar el plan de energía (puede que ese plan ya no exista)")
		}
		return nil
	case "cpumax":
		g, err := windows.GUIDFromString(resto)
		if err != nil {
			return err
		}
		n, err := strconv.Atoi(valor)
		if err != nil || n < 1 || n > 100 {
			return errors.New("ese límite del procesador no vale")
		}
		return setProcessorMax(g, n)
	case "reg":
		path, name, _ := strings.Cut(resto, "|")
		k, _, err := registry.CreateKey(registry.CURRENT_USER, path, registry.SET_VALUE)
		if err != nil {
			return err
		}
		defer k.Close()
		if valor == "" {
			if err := k.DeleteValue(name); err != nil && err != registry.ErrNotExist {
				return err
			}
			return nil
		}
		n, err := strconv.ParseUint(valor, 10, 32)
		if err != nil {
			return err
		}
		return k.SetDWordValue(name, uint32(n))
	case "arranque":
		root, r := claveRaiz(resto)
		path, name, _ := strings.Cut(r, "|")
		k, _, err := registry.CreateKey(root, path, registry.SET_VALUE)
		if err != nil {
			return err
		}
		defer k.Close()
		if valor == "" {
			if err := k.DeleteValue(name); err != nil && err != registry.ErrNotExist {
				return err
			}
			return nil
		}
		b, err := hex.DecodeString(valor)
		if err != nil {
			return err
		}
		return k.SetBinaryValue(name, b)
	case "raton":
		var v [3]int32
		if n, _ := fmt.Sscanf(valor, "%d %d %d", &v[0], &v[1], &v[2]); n != 3 {
			return errors.New("ese ajuste del ratón no vale")
		}
		// SPI_SETMOUSE, guardado en el perfil y avisando a los programas.
		if r, _, e := pSysParams.Call(0x0004, 0, uintptr(unsafe.Pointer(&v[0])), 0x1|0x2); r == 0 {
			return e
		}
		return nil
	case "pantalla":
		return ponPantalla(clave, valor, cdsUpdateReg)
	}
	return errors.New("eso no se puede cambiar desde aquí")
}

// Prueba cambia una pantalla sin guardarlo en Windows.
func (Windows) Prueba(clave, valor string) error {
	if valor == "" {
		m, err := quePantalla(clave)
		if err != nil {
			return err
		}
		devp, _ := windows.UTF16PtrFromString(m.Device)
		if r, _, _ := pChangeSettings.Call(uintptr(unsafe.Pointer(devp)), 0, 0, 0, 0); int32(r) != 0 {
			return fmt.Errorf("Windows no ha podido cambiar la pantalla (código %d)", int32(r))
		}
		return nil
	}
	return ponPantalla(clave, valor, 0)
}

func ponPantalla(clave, valor string, flags uintptr) error {
	m, err := quePantalla(clave)
	if err != nil {
		return err
	}
	w, h, hz, ok := leeModo(valor)
	if !ok {
		return errors.New("ese modo de pantalla no vale")
	}
	return changeMode(m.Device, w, h, hz, flags)
}

func clavePantalla(m Monitor) string { return "pantalla:" + m.Device + "|" + m.Path }

const (
	regGameBar = `Software\Microsoft\GameBar`
	regGameDVR = `Software\Microsoft\Windows\CurrentVersion\GameDVR`
)

// Meta dice qué cambia cada arreglo.
func (Windows) Meta(fix string) (Arreglo, error) {
	tipo, resto, _ := strings.Cut(fix, ":")
	switch tipo {
	case "hz", "res":
		for _, m := range Monitors() {
			if m.Device != resto {
				continue
			}
			w, h, hz := m.Width, m.Height, m.MaxHz
			a := Arreglo{Check: "monitor_hz:" + m.Device, Title: "Hercios de " + m.Name}
			if tipo == "res" {
				a = Arreglo{Check: "monitor_res:" + m.Device, Title: "Resolución de " + m.Name}
				w, h = m.MaxWidth, m.MaxHeight
				hz = maxHzAt(m.Device, w, h)
			}
			a.Cambios = []Cambio{{Clave: clavePantalla(m), Despues: modo(w, h, hz)}}
			return a, nil
		}
		return Arreglo{}, errors.New("esa pantalla no está conectada")
	case "plan":
		g := PlanBalanced
		if has, _, _ := sensors.Battery(); !has {
			if p, ok := BestPlan(); ok {
				g = p.GUID
			}
		}
		return Arreglo{Check: "power_plan", Title: "Plan de energía", Cambios: []Cambio{{Clave: "plan", Despues: g.String()}}}, nil
	case "cpumax":
		p, err := ActivePlan()
		if err != nil {
			return Arreglo{}, err
		}
		return Arreglo{Check: "cpu_max", Title: "Límite del procesador", Cambios: []Cambio{{Clave: "cpumax:" + p.GUID.String(), Despues: "100"}}}, nil
	case "gamemode":
		return Arreglo{Check: "game_mode", Title: "Modo de juego de Windows", Cambios: []Cambio{
			{Clave: "reg:" + regGameBar + "|AllowAutoGameMode", Despues: "1"},
			{Clave: "reg:" + regGameBar + "|AutoGameModeEnabled", Despues: "1"},
		}}, nil
	case "dvr":
		return Arreglo{Check: "game_dvr", Title: "Grabación en segundo plano (Xbox)", Cambios: []Cambio{
			{Clave: "reg:" + regGameDVR + "|HistoricalCaptureEnabled", Despues: "0"},
		}}, nil
	case "mouse":
		return Arreglo{Check: "mouse_accel", Title: "Aceleración del ratón", Cambios: []Cambio{{Clave: "raton", Despues: ratonQuieto}}}, nil
	}
	return Arreglo{}, errors.New("esto no se puede arreglar desde aquí")
}

// maxHzAt: los hercios más altos que admite una pantalla a esa resolución.
func maxHzAt(device string, w, h int) int {
	devp, _ := windows.UTF16PtrFromString(device)
	best := 0
	for i := uint32(0); i < 2000; i++ {
		dm, ok := parts.EnumMode(devp, i)
		if !ok {
			break
		}
		if int(dm.PelsWidth) == w && int(dm.PelsHeight) == h && dm.DisplayFlags&dmInterlaced == 0 && int(dm.Frequency) > best {
			best = int(dm.Frequency)
		}
	}
	return best
}
