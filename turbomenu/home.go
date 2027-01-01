package main

// Ventana de inicio (TurboMENU.exe sin argumentos) y utilidades comunes.

import (
	"errors"
	"os"
	"time"
)

type HomeInfo struct {
	Installed bool   `json:"installed"`
	Modern    bool   `json:"modern"` // también en el menú nuevo de Windows 11
	Prewarm   bool   `json:"prewarm"`
	IdleMins  int    `json:"idleMins"` // minutos que se queda preparado tras cerrar
	Version   string `json:"version"`
	Exe       string `json:"exe"`
	Deps      Deps   `json:"deps"`
}

func (a *App) HomeInfo() HomeInfo {
	exe, _ := os.Executable()
	s := getSettings()
	return HomeInfo{Installed: menuInstalled(exe) || modernMenuInstalled(), Modern: modernMenuInstalled(), Prewarm: s.Prewarm, IdleMins: s.IdleMins,
		Version: version, Exe: exe, Deps: detectDeps()}
}

func (a *App) InstallMenu() error {
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	if getSettings().Modern {
		registerModernMenu(exe)
		if getSettings().Modern {
			return registerMenu(exe, true)
		}
	}
	return registerMenu(exe, false)
}

// UninstallMenu quita «Turbo» de los dos menús. También apaga el ajuste del menú nuevo: si
// no, seguía saliendo como puesto y volvía solo al actualizar.
func (a *App) UninstallMenu() error {
	unregisterMenu()
	if !getSettings().Modern {
		return nil
	}
	unregisterModernMenu()
	return updateSettings(func(s *Settings) { s.Modern = false })
}

func (a *App) SetPrewarm(on bool) error {
	if err := updateSettings(func(s *Settings) { s.Prewarm = on }); err != nil {
		return err // sin guardar no se toca el arranque: la ventana deja el interruptor como estaba
	}
	setPrewarm(on)
	return nil
}

// SetIdleMins elige cuánto se queda preparado tras cerrar una ventana (para reabrir al instante).
func (a *App) SetIdleMins(m int) error {
	switch m {
	case 5, 15, 30, 60:
	default:
		return errors.New("Valor no válido")
	}
	return updateSettings(func(s *Settings) { s.IdleMins = m })
}

// SetJob cambia el trabajo de la ventana (p. ej. «Enviar» con el archivo ya reducido, o
// "drop" con lo que se acaba de soltar encima).
func (a *App) SetJob(action string, paths []string) (JobView, error) {
	if action != "drop" && (!validAction(action) || action == "quit") {
		return JobView{}, errors.New("Acción desconocida")
	}
	a.mu.Lock()
	x, y := int32(0), int32(0)
	if a.job != nil {
		x, y = a.job.X, a.job.Y
	}
	a.job = &Job{Action: action, Paths: paths, X: x, Y: y, Time: time.Now().UnixMilli()}
	a.gen++
	a.mu.Unlock()
	a.stopQR()
	return a.GetJob(), nil
}
