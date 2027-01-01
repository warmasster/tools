package main

import (
	"os"
	"path/filepath"
)

// Settings son los ajustes (en %APPDATA%\TurboGAMES\ajustes.json).
type Settings struct {
	SteamDir    string `json:"steamDir"`    // vacío = buscarlo solo
	StartSilent bool   `json:"startSilent"` // abrir Steam minimizado en la bandeja
	LockMinutes int    `json:"lockMinutes"` // cerrar la bóveda tras estos minutos sin usarla
	ClipSeconds int    `json:"clipSeconds"` // borrar del portapapeles lo copiado de la bóveda
	AfterSwitch string `json:"afterSwitch"` // "nada" o "minimizar"
	// ConfirmSwitch: preguntar antes de cerrar Steam para cambiar de cuenta
	ConfirmSwitch bool `json:"confirmSwitch"`
	// WorkshopManual: no conectar con Steam solo por abrir los mods de un juego
	// (mientras está conectado, los amigos ven «jugando a…»)
	WorkshopManual bool `json:"workshopManual"`
	// TaskbarAccounts: las tres últimas cuentas, con clic derecho en el icono de la barra de tareas
	TaskbarAccounts bool `json:"taskbarAccounts"`
}

func defaultSettings() Settings {
	return Settings{LockMinutes: 5, ClipSeconds: 20, AfterSwitch: "nada", ConfirmSwitch: true}
}

func (s *Settings) normalize() {
	switch s.LockMinutes {
	case 1, 5, 15, 60:
	default:
		s.LockMinutes = 5
	}
	switch s.ClipSeconds {
	case 10, 20, 45, 90:
	default:
		s.ClipSeconds = 20
	}
	if s.AfterSwitch != "minimizar" {
		s.AfterSwitch = "nada"
	}
}

func dataDir() string {
	base, err := os.UserConfigDir()
	if err != nil {
		base = os.TempDir()
	}
	d := filepath.Join(base, "TurboGAMES")
	_ = os.MkdirAll(d, 0o755)
	return d
}
