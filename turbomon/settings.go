package main

import (
	"os"
	"path/filepath"
	"sync"
)

// dataDir: %LOCALAPPDATA%\TurboMON (ajustes, partidas, registro). TURBOMON_DIR lo cambia (pruebas).
func dataDir() string {
	if d := os.Getenv("TURBOMON_DIR"); d != "" {
		return d
	}
	base, err := os.UserCacheDir()
	if err != nil {
		base = os.TempDir()
	}
	return filepath.Join(base, "TurboMON")
}

// OverlaySettings: qué enseña el overlay y dónde.
type OverlaySettings struct {
	On       bool   `json:"on"`
	FPSOnly  bool   `json:"fpsOnly"`  // solo el contador de FPS
	Corner   string `json:"corner"`   // ti, td, bi, bd (arriba/abajo, izquierda/derecha)
	Scale    int    `json:"scale"`    // % (75-200)
	Opacity  int    `json:"opacity"`  // % (40-100)
	GameOnly bool   `json:"gameOnly"` // solo con un juego delante
	Low1     bool   `json:"low1"`
	FrameMs  bool   `json:"frameMs"`
	CPU      bool   `json:"cpu"`
	CPUTemp  bool   `json:"cpuTemp"`
	GPU      bool   `json:"gpu"`
	GPUTemp  bool   `json:"gpuTemp"`
	RAM      bool   `json:"ram"`
	VRAM     bool   `json:"vram"`
	Clock    bool   `json:"clock"`
	Power    bool   `json:"power"`
	Ping     bool   `json:"ping"`
	Hotkey   bool   `json:"hotkey"`    // el atajo de poner y quitar el overlay
	Key      string `json:"hotkeyKey"` // la letra que entendían las versiones hasta la 1.1

	Free      bool    `json:"free"`      // en cualquier sitio, no en una esquina
	X         float64 `json:"x"`         // % del hueco: 0 a la izquierda, 100 a la derecha
	Y         float64 `json:"y"`         // 0 arriba, 100 abajo
	Combo     string  `json:"combo"`     // el atajo entero (ver atajos.go)
	ModeCombo string  `json:"modeCombo"` // el de «Solo FPS / Completo» («» = ninguno)
}

// Settings son los ajustes de TurboMON.
type Settings struct {
	Overlay      OverlaySettings `json:"overlay"`
	Sessions     bool            `json:"sessions"`     // guardar las partidas
	TurboMode    bool            `json:"turboMode"`    // modo juego Turbo
	TurboPlan    bool            `json:"turboPlan"`    // · plan de energía al máximo durante la partida
	TurboPrio    bool            `json:"turboPrio"`    // · más prioridad para el juego
	TurboStandby bool            `json:"turboStandby"` // · soltar la memoria en espera si queda poca
	WifiNoScan   bool            `json:"wifiNoScan"`   // apagar la búsqueda de redes wifi mientras se juega
	Governor     bool            `json:"governor"`     // ahorro inteligente: bajar la frecuencia si sobra (experimental)
	Welcomed     bool            `json:"welcomed"`

	Summary  string `json:"summary"`  // aviso al cerrar el juego: no, mal (solo si algo ha ido mal) o siempre
	Warn     bool   `json:"warn"`     // avisar dentro del juego de lo que lo está frenando
	WarnVRAM bool   `json:"warnVram"` // · memoria de la gráfica llena
	WarnTemp bool   `json:"warnTemp"` // · gráfica muy caliente
	WarnCPU  bool   `json:"warnCpu"`  // · procesador frenado
	WarnDisk bool   `json:"warnDisk"` // · otro programa usando el disco
	Segments bool   `json:"segments"` // medir tramos con una tecla
	SegCombo string `json:"segCombo"`

	NoStartup bool `json:"noStartup"` // no arrancar con Windows
}

func defaultSettings() Settings {
	return Settings{
		Overlay: OverlaySettings{
			Corner: "ti", Scale: 100, Opacity: 88, Low1: true, CPU: true, CPUTemp: true,
			GPU: true, GPUTemp: true, RAM: true, VRAM: true, Hotkey: true, Key: hotkeyKeys[0],
		},
		Sessions: true, TurboPlan: true, TurboPrio: true, TurboStandby: true,
		Summary: "mal", WarnVRAM: true, WarnTemp: true, WarnCPU: true, WarnDisk: true,
	}
}

var (
	setMu sync.Mutex
	set   *Settings
)

func settingsPath() string { return filepath.Join(dataDir(), "ajustes.json") }

func getSettings() Settings {
	setMu.Lock()
	defer setMu.Unlock()
	if set == nil {
		s := defaultSettings()
		_ = loadJSON(settingsPath(), &s)
		s.normalize()
		set = &s
	}
	return *set
}

// hotkeyKeys son las letras entre las que se elegía el atajo hasta la 1.1 (la primera, la de siempre).
var hotkeyKeys = []string{"O", "P", "F", "M"}

func (s *Settings) normalize() {
	s.ordenaAtajos()
	switch s.Summary {
	case "no", "mal", "siempre":
	default:
		s.Summary = "mal"
	}
	s.Overlay.normalize()
}

func (o *OverlaySettings) normalize() {
	o.X, o.Y = min(max(o.X, 0), 100), min(max(o.Y, 0), 100)
	switch o.Corner {
	case "ti", "td", "bi", "bd":
	default:
		o.Corner = "ti"
	}
	if o.Scale < 75 || o.Scale > 200 {
		o.Scale = 100
	}
	if o.Opacity < 40 || o.Opacity > 100 {
		o.Opacity = 88
	}
}

// useSettings los pone en marcha sin guardarlos.
func useSettings(s Settings) {
	setMu.Lock()
	set = &s
	setMu.Unlock()
}

func saveSettings(s Settings) error {
	s.normalize()
	useSettings(s)
	return guardaOAvisa(settingsPath(), s)
}

func updateSettings(f func(*Settings)) Settings {
	s := getSettings()
	f(&s)
	saveSettings(s)
	return getSettings()
}
