package main

// Arrancar con Windows y el permiso de los FPS, desde Ajustes. Con el permiso, TurboMON
// arranca por una tarea programada (y como el agente ya es administrador, puede cambiarla
// sin volver a preguntar). Sin él, por la lista de arranque del usuario.

import (
	"errors"
	"net/http"
	"time"

	"golang.org/x/sys/windows/registry"
)

const (
	esperaCorta = 3 * time.Second
	esperaLarga = 20 * time.Second
)

// Lo que toca Windows; las pruebas ponen otros.
var (
	hayTarea    = taskInstalled
	creaTarea   = createTask
	borraTarea  = deleteTask
	ponArranque = ponArranqueDeVerdad
)

// ponArranqueDeVerdad pone o quita TurboMON de la lista de arranque. Al ponerlo quita
// también la marca de «desactivado» del Administrador de tareas, si la hubiera.
func ponArranqueDeVerdad(on bool) {
	setRunKey(on)
	if k, err := registry.OpenKey(registry.CURRENT_USER, `Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run`, registry.SET_VALUE); err == nil && on {
		k.DeleteValue(runValue)
		k.Close()
	}
}

// arrancaConWindows pone o quita el arranque. Es del agente.
func (a *Agent) arrancaConWindows(on bool) error {
	prev := getSettings()
	s := prev
	s.NoStartup = !on
	if err := saveSettings(s); err != nil {
		useSettings(prev)
		return errors.New("No se ha podido guardar: " + err.Error())
	}
	var err error
	if hayTarea() {
		if a.elevated {
			err = creaTarea() // la misma tarea, con o sin «al iniciar sesión»
		} else {
			err = errors.New("hace falta permiso de administrador: vuelve a pulsar «Activar FPS» y prueba otra vez")
		}
	} else {
		ponArranque(on)
	}
	if err != nil {
		saveSettings(prev)
		return errors.New("No se ha podido cambiar: " + err.Error())
	}
	return nil
}

// quitaPermiso borra la tarea: a partir de ahora TurboMON arranca sin permiso (y sin FPS).
func (a *Agent) quitaPermiso() error {
	if !hayTarea() {
		return nil
	}
	if !a.elevated {
		return errors.New("TurboMON no está usando el permiso ahora mismo. Ciérralo del todo, ábrelo y vuelve a probar")
	}
	if err := borraTarea(); err != nil {
		return errors.New("Windows no ha dejado quitar el permiso: " + err.Error())
	}
	ponArranque(!getSettings().NoStartup)
	return nil
}

func (a *Agent) hStartup(w http.ResponseWriter, r *http.Request) {
	if r.Method != "POST" {
		http.Error(w, "método", 405)
		return
	}
	var err error
	if q := r.URL.Query(); q.Get("drop") == "1" {
		err = a.quitaPermiso()
	} else {
		err = a.arrancaConWindows(q.Get("on") == "1")
	}
	if err != nil {
		http.Error(w, err.Error(), 500)
		return
	}
	writeJSON(w, getSettings())
}

// ---------- lo que llama la ventana ----------

// Startup dice si TurboMON arranca con Windows (de verdad: puede haberse quitado desde el
// Administrador de tareas).
func (a *App) Startup() bool {
	if hayTarea() {
		var s Settings
		return agentCall("GET", "/settings", nil, &s, esperaCorta) != nil || !s.NoStartup
	}
	k, err := registry.OpenKey(registry.CURRENT_USER, runKey, registry.QUERY_VALUE)
	if err != nil {
		return false
	}
	defer k.Close()
	if _, _, err := k.GetStringValue(runValue); err != nil {
		return false
	}
	return startupEntry{root: registry.CURRENT_USER, approved: `Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run`, name: runValue}.enabled()
}

// SetStartup pone o quita el arranque con Windows.
func (a *App) SetStartup(on bool) error {
	q := "0"
	if on {
		q = "1"
	}
	_, err := a.raw("POST", "/startup?on="+q, nil, esperaLarga)
	return err
}

// DropFPS quita el permiso de administrador: TurboMON se reinicia y deja de medir los FPS.
func (a *App) DropFPS() error {
	if _, err := a.raw("POST", "/startup?drop=1", nil, esperaLarga); err != nil {
		return err
	}
	stopAgent()
	return ensureAgent()
}
