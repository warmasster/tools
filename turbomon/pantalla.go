package main

// Cambiar los hercios o la resolución sin riesgo: el cambio se pone sin
// guardarlo en Windows y, si en 15 s nadie dice que se ve bien, vuelve solo.
//
// Mientras se espera hay un apunte en disco y un proceso aparte que lo vigila
// («TurboMON.exe --vigila-pantalla»): si la ventana se cierra o el programa
// muere por el camino, vuelve igual. Y si se va la luz, Windows arranca con lo
// de antes, porque lo nuevo no estaba guardado.

import (
	"encoding/json"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"syscall"
	"time"

	"golang.org/x/sys/windows"

	"turbomon/internal/checks"
)

var (
	durPrueba   = 15 * time.Second
	cortesia    = time.Second // para el «sí» que llega con la cuenta ya en cero
	espPantalla = 300 * time.Millisecond
	lanzaVigia  = vigiaDeVerdad // las pruebas ponen otro
)

// pruebaPantalla es lo que se apunta en disco mientras se espera la respuesta.
type pruebaPantalla struct {
	Arreglo checks.Arreglo `json:"arreglo"`
	Undo    bool           `json:"undo"`   // se está deshaciendo: se va hacia «antes»
	Hasta   int64          `json:"hasta"`  // unix en ms
	Vuelve  string         `json:"vuelve"` // el modo al que se vuelve si nadie contesta
}

func pruebaPath() string { return filepath.Join(dataDir(), "pantalla-a-prueba.json") }

// quitaPrueba borra el apunte. Insiste un poco: si el que vigila lo está leyendo justo
// entonces, Windows no deja borrarlo, y la pantalla volvería atrás después de un «sí».
func quitaPrueba() {
	for i := 0; i < 40; i++ {
		if err := os.Remove(pruebaPath()); err == nil || os.IsNotExist(err) {
			return
		}
		time.Sleep(25 * time.Millisecond)
	}
	logf("pantalla: no se ha podido borrar el apunte")
}

func leePrueba() (pruebaPantalla, bool) {
	var p pruebaPantalla
	b, err := os.ReadFile(pruebaPath())
	if err != nil || json.Unmarshal(b, &p) != nil || len(p.Arreglo.Cambios) != 1 {
		return p, false
	}
	return p, true
}

// aSolas hace f sin que otro TurboMON (la ventana, el que vigila o el agente) resuelva lo mismo a la vez.
func aSolas(f func()) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	n, _ := windows.UTF16PtrFromString(`Local\TurboMON.Pantalla` + testEnv("TURBOMON_DIR"))
	if h, _ := windows.CreateMutex(nil, false, n); h != 0 {
		defer windows.CloseHandle(h)
		if r, _ := windows.WaitForSingleObject(h, 5000); r == windows.WAIT_OBJECT_0 || r == windows.WAIT_ABANDONED {
			defer windows.ReleaseMutex(h)
		}
	}
	f()
}

// empiezaPrueba cambia la pantalla y deja en marcha la cuenta atrás.
func empiezaPrueba(x checks.Arreglo, undo bool) (*PruebaView, error) {
	c := x.Cambios[0]
	ahora, err := sistema.Lee(c.Clave)
	if err != nil {
		return nil, err
	}
	destino := c.Despues
	if undo {
		destino = c.Antes
	}
	// Hay pantallas que tardan unos segundos en cambiar: mientras, se apunta con margen, y la
	// cuenta atrás empieza cuando ya se ve algo.
	p := pruebaPantalla{Arreglo: x, Undo: undo, Hasta: time.Now().Add(durPrueba + 30*time.Second).UnixMilli(), Vuelve: ahora}
	aSolas(func() {
		if _, hay := leePrueba(); hay {
			err = errors.New("ya hay un cambio de pantalla esperando a que digas si se ve bien")
			return
		}
		b, _ := json.Marshal(p)
		if err = escribeSeguro(pruebaPath(), b); err != nil {
			err = errors.New("no se ha cambiado nada: no se ha podido apuntar cómo estaba la pantalla (" + err.Error() + ")")
			return
		}
		if err = lanzaVigia(); err != nil {
			quitaPrueba()
			err = errors.New("no se ha cambiado nada: no se ha podido preparar la vuelta atrás (" + err.Error() + ")")
			return
		}
		if err = sistema.Prueba(c.Clave, destino); err != nil {
			quitaPrueba()
			return
		}
		fin := p
		fin.Hasta = time.Now().Add(durPrueba + cortesia).UnixMilli()
		if b, _ := json.Marshal(fin); escribeSeguro(pruebaPath(), b) == nil {
			p = fin
		}
	})
	if err != nil {
		return nil, err
	}
	time.AfterFunc(time.Until(time.UnixMilli(p.Hasta))+5*time.Millisecond, func() { vuelvePantalla(true) })
	return &PruebaView{Title: x.Title, Text: checks.Resume(c.Clave, ahora, destino), Secs: int(durPrueba / time.Second), Undo: undo}, nil
}

// contestaPrueba guarda el cambio que está a prueba (ok) o lo quita. Devuelve qué arreglo era.
func contestaPrueba(ok bool) (id string, err error) {
	if !ok {
		vuelvePantalla(false)
		return "", nil
	}
	aSolas(func() {
		p, hay := leePrueba()
		if !hay || time.Now().UnixMilli() > p.Hasta {
			err = errors.New("se ha acabado el tiempo y la pantalla ha vuelto a como estaba. Vuelve a probar")
			return
		}
		x := p.Arreglo
		c := x.Cambios[0]
		if p.Undo {
			if err = sistema.Pon(c.Clave, c.Antes); err == nil {
				err = olvidaArreglo(x.ID)
			}
		} else {
			if err = apuntaArreglo(x); err != nil {
				err = errors.New("no se ha dejado puesto: no se ha podido apuntar cómo estaba (" + err.Error() + ")")
			} else if err = sistema.Pon(c.Clave, c.Despues); err != nil {
				olvidaArreglo(x.ID)
			} else {
				x.Relee(sistema)
				apuntaArreglo(x)
				id = x.ID
			}
		}
		if err != nil {
			if vuelveA(c.Clave, p.Vuelve) != nil {
				return // el que vigila lo volverá a intentar
			}
		}
		quitaPrueba()
	})
	return id, err
}

func vuelveA(clave, valor string) error {
	if v, err := sistema.Lee(clave); err == nil && v == valor {
		return nil
	}
	if err := sistema.Prueba(clave, valor); err != nil {
		return sistema.Prueba(clave, "") // al menos, lo que Windows tenga guardado
	}
	return nil
}

// vuelvePantalla quita el cambio que esté a prueba. Con soloSiToca, solo si ya se ha acabado el tiempo.
func vuelvePantalla(soloSiToca bool) {
	aSolas(func() {
		p, hay := leePrueba()
		if !hay || soloSiToca && time.Now().UnixMilli() < p.Hasta {
			return
		}
		if err := vuelveA(p.Arreglo.Cambios[0].Clave, p.Vuelve); err != nil {
			logf("pantalla: no ha podido volver a %s: %v", p.Vuelve, err)
			if time.Now().UnixMilli() < p.Hasta+int64(time.Minute/time.Millisecond) {
				return // se vuelve a intentar
			}
		}
		quitaPrueba()
	})
}

// vigilaPantalla es el proceso aparte: espera a que alguien conteste y, si no, vuelve atrás.
func vigilaPantalla() int {
	fin := time.Now().Add(durPrueba + 2*time.Minute) // aunque cambie la hora del PC
	for time.Now().Before(fin) {
		p, hay := leePrueba()
		if !hay {
			if _, err := os.Stat(pruebaPath()); os.IsNotExist(err) {
				return 0
			}
			time.Sleep(50 * time.Millisecond) // está, pero ahora mismo no se deja leer
			continue
		}
		if time.Now().UnixMilli() >= p.Hasta+500 { // medio segundo de cortesía para la ventana
			vuelvePantalla(true)
		}
		time.Sleep(250 * time.Millisecond)
	}
	vuelvePantalla(false)
	return 0
}

func vigiaDeVerdad() error {
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	cmd := exec.Command(exe, "--vigila-pantalla")
	cmd.SysProcAttr = &syscall.SysProcAttr{CreationFlags: windows.DETACHED_PROCESS | windows.CREATE_NEW_PROCESS_GROUP}
	if err := cmd.Start(); err != nil {
		return err
	}
	return cmd.Process.Release()
}
