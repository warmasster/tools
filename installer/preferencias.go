package main

import (
	"os"
	"path/filepath"
	"sync"
)

// Lo que se elige en TurboSETUP, en %APPDATA%\Turbo\instalador.json. Se borra al quitar la
// última herramienta.
type preferencias struct {
	SinEscritorio bool  `json:"sinEscritorio,omitempty"` // no poner acceso directo en el escritorio
	AvisosDicho   bool  `json:"avisosDicho,omitempty"`   // ya se ofreció avisar de versiones nuevas
	Mirado        int64 `json:"mirado,omitempty"`        // última vez que se miró sola (segundos)
	// Avisado: cuántas veces se ha avisado ya de cada versión ("turbocam 1.0.9").
	Avisado map[string]int `json:"avisado,omitempty"`
}

var muPrefs sync.Mutex

func carpetaTurbo() string {
	base := os.Getenv("APPDATA")
	if base == "" {
		base, _ = os.UserConfigDir()
	}
	return filepath.Join(base, "Turbo")
}

func rutaPrefs() string { return filepath.Join(carpetaTurbo(), "instalador.json") }

func leePrefs() preferencias {
	muPrefs.Lock()
	defer muPrefs.Unlock()
	var p preferencias
	_ = loadJSON(rutaPrefs(), &p)
	return p
}

func cambiaPrefs(f func(*preferencias)) error {
	muPrefs.Lock()
	defer muPrefs.Unlock()
	var p preferencias
	if err := loadJSON(rutaPrefs(), &p); err == errNoLeido {
		return claro(err, "Windows no deja leer lo que habías elegido en TurboSETUP. Vuelve a intentarlo en un momento.")
	}
	f(&p)
	if err := saveJSON(rutaPrefs(), p); err != nil {
		return explica(err)
	}
	return nil
}

func borraPrefs() {
	muPrefs.Lock()
	defer muPrefs.Unlock()
	for _, x := range []string{"", ".bak"} {
		os.Remove(rutaPrefs() + x)
	}
}
