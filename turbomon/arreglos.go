package main

// Lo que ha cambiado TurboMON en Windows y cómo deshacerlo. Cada arreglo se
// apunta en arreglos.json antes de hacerlo: si algo se corta a medias, se sabe
// cómo estaba. Lo hace la ventana, sin permiso de administrador.

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	"turbomon/internal/checks"
)

// sistema es a quién se le leen y se le cambian las cosas (las pruebas ponen uno de mentira).
var sistema checks.Sistema = checks.Windows{}

var arreglosMu sync.Mutex

func arreglosPath() string { return filepath.Join(dataDir(), "arreglos.json") }

func leeArreglos() []checks.Arreglo {
	var l []checks.Arreglo
	_ = loadJSON(arreglosPath(), &l)
	return l
}

// cambiaArreglos guarda la lista que devuelva f.
func cambiaArreglos(f func([]checks.Arreglo) []checks.Arreglo) error {
	arreglosMu.Lock()
	defer arreglosMu.Unlock()
	l := f(leeArreglos())
	if l == nil {
		l = []checks.Arreglo{}
	}
	if len(l) > 100 {
		l = l[len(l)-100:]
	}
	return saveJSON(arreglosPath(), l)
}

func apuntaArreglo(a checks.Arreglo) error {
	return cambiaArreglos(func(l []checks.Arreglo) []checks.Arreglo {
		for i := range l {
			if l[i].ID == a.ID {
				l[i] = a
				return l
			}
		}
		// Si se quitó a mano y ahora se arregla otra vez, el de antes sobra: deshacer este
		// ya deja lo mismo, y los dos a la vez se estorbarían.
		return append(slices.DeleteFunc(l, func(v checks.Arreglo) bool { return repetido(v, a) }), a)
	})
}

// repetido: el arreglo nuevo parte de lo mismo que partía el viejo, en todo lo que tocó.
func repetido(viejo, nuevo checks.Arreglo) bool {
	for _, v := range viejo.Cambios {
		if !slices.ContainsFunc(nuevo.Cambios, func(n checks.Cambio) bool { return n.Clave == v.Clave && n.Antes == v.Antes }) {
			return false
		}
	}
	return true
}

func olvidaArreglo(id string) error {
	return cambiaArreglos(func(l []checks.Arreglo) []checks.Arreglo {
		out := l[:0]
		for _, a := range l {
			if a.ID != id {
				out = append(out, a)
			}
		}
		return out
	})
}

// ArregloView es un arreglo como lo enseña la ventana.
type ArregloView struct {
	ID    string `json:"id"`
	Check string `json:"check"`
	Title string `json:"title"`
	Text  string `json:"text"`
	At    int64  `json:"at"`
	State string `json:"state"`         // puesto, cambiado o nosabe
	Now   string `json:"now,omitempty"` // cómo está ahora, si no está como lo dejó
}

// Arreglos: lo que TurboMON ha cambiado y sigue cambiado, lo último primero.
func (a *App) Arreglos() []ArregloView {
	arreglosMu.Lock()
	l := leeArreglos()
	arreglosMu.Unlock()
	out := []ArregloView{}
	visto := map[string]string{} // clave → cómo la encontró un arreglo posterior
	for i := len(l) - 1; i >= 0; i-- {
		x := l[i]
		st, now := x.Mira(sistema)
		if st == checks.Cambiado && tapado(x, visto) {
			st, now = checks.Puesto, "" // lo de encima también es de TurboMON
		}
		for _, c := range x.Cambios {
			visto[c.Clave] = c.Antes
		}
		if st == checks.Vuelto {
			continue // ya no hay nada que deshacer
		}
		out = append(out, ArregloView{ID: x.ID, Check: x.Check, Title: x.Title, Text: x.Text, At: x.At, State: st, Now: now})
	}
	return out
}

// tapado: todo lo que cambió este arreglo lo cambió después otro, partiendo de como lo dejó este.
func tapado(x checks.Arreglo, visto map[string]string) bool {
	for _, c := range x.Cambios {
		if v, ok := visto[c.Clave]; !ok || v != c.Despues {
			return false
		}
	}
	return true
}

// Resultado es lo que devuelven los arreglos: la revisión hecha otra vez y lo que haya que contar o preguntar.
type Resultado struct {
	checks.Report
	Hecho    *ArregloView `json:"hecho,omitempty"`    // el arreglo recién hecho, para poder deshacerlo
	Prueba   *PruebaView  `json:"prueba,omitempty"`   // una pantalla cambiada que espera un «sí»
	Pregunta string       `json:"pregunta,omitempty"` // no se ha hecho nada: antes hay que decir que sí a esto
}

// PruebaView es la cuenta atrás de «¿Se ve bien?».
type PruebaView struct {
	Title string `json:"title"`
	Text  string `json:"text"`
	Secs  int    `json:"secs"`
	Undo  bool   `json:"undo"` // se está deshaciendo un arreglo
}

// planPrestado: durante una partida el plan de energía es el del modo Turbo o el del ahorro.
// Lo que se apunte o se cambie entonces se pierde al cerrar el juego.
func planPrestado() bool {
	for _, p := range []string{planBackupPath(), govMarker()} {
		if _, err := os.Stat(p); err == nil {
			return true
		}
	}
	return false
}

var errPlanPrestado = errors.New("ahora manda el plan de energía de la partida. Cierra el juego y vuelve a probar")

func tocaPlan(cs []checks.Cambio) bool {
	for _, c := range cs {
		if c.Clave == "plan" || strings.HasPrefix(c.Clave, "cpumax:") {
			return true
		}
	}
	return false
}

// arregla hace un arreglo. Los de pantalla se quedan a prueba 15 s.
func arregla(fix string) (checks.Arreglo, *PruebaView, error) {
	x, err := checks.Prepara(sistema, fix)
	if err != nil {
		return x, nil, err
	}
	if tocaPlan(x.Cambios) && planPrestado() {
		return x, nil, errPlanPrestado
	}
	if x.DePantalla() {
		p, err := empiezaPrueba(x, false)
		return x, p, err
	}
	if err := apuntaArreglo(x); err != nil {
		return x, nil, fmt.Errorf("no se ha cambiado nada: no se ha podido apuntar cómo estaba, y sin eso no se podría deshacer (%w)", err)
	}
	if err := x.Aplica(sistema); err != nil {
		olvidaArreglo(x.ID)
		return x, nil, err
	}
	return x, nil, apuntaArreglo(x) // con lo que haya quedado de verdad
}

// deshaz vuelve a como estaba antes de un arreglo. Si alguien lo ha cambiado después, no
// toca nada y devuelve qué hay que preguntar (a no ser que force sea true).
func deshaz(id string, force bool) (pregunta string, p *PruebaView, err error) {
	arreglosMu.Lock()
	l := leeArreglos()
	arreglosMu.Unlock()
	i := -1
	for k := range l {
		if l[k].ID == id {
			i = k
		}
	}
	if i < 0 {
		return "", nil, errors.New("ese arreglo ya no está en la lista")
	}
	x := l[i]
	for k := len(l) - 1; k > i; k-- { // lo último que se tocó, lo primero que se deshace
		if comparten(l[k], x) {
			if st, _ := l[k].Mira(sistema); st != checks.Vuelto {
				return "", nil, fmt.Errorf("deshaz antes «%s»: se cambió después y toca lo mismo", l[k].Title)
			}
		}
	}
	if tocaPlan(x.Cambios) && planPrestado() {
		return "", nil, errPlanPrestado
	}
	st, now := x.Mira(sistema)
	switch {
	case st == checks.Vuelto:
		return "", nil, olvidaArreglo(id)
	case st == checks.NoSeSabe:
		return "", nil, errors.New("no se puede deshacer ahora: " + now)
	case st == checks.Cambiado && !force:
		c := x.Cambios[len(x.Cambios)-1]
		return fmt.Sprintf("Después del arreglo alguien lo ha cambiado (ahora: %s). ¿Lo dejo como estaba antes de TurboMON (%s)?", now, checks.Valor(c.Clave, c.Antes)), nil, nil
	}
	if x.DePantalla() {
		p, err := empiezaPrueba(x, true)
		return "", p, err
	}
	if err := x.Deshaz(sistema); err != nil {
		return "", nil, fmt.Errorf("no se ha podido deshacer: %w", err)
	}
	return "", nil, olvidaArreglo(id)
}

func comparten(a, b checks.Arreglo) bool {
	for _, x := range a.Cambios {
		for _, y := range b.Cambios {
			if x.Clave == y.Clave {
				return true
			}
		}
	}
	return false
}

// ---------- lo que llama la ventana ----------

func (a *App) report() checks.Report {
	if a.revisa != nil {
		return a.revisa()
	}
	return checks.Run(a.comps())
}

func (a *App) hecho(id string) *ArregloView {
	for _, x := range a.Arreglos() {
		if x.ID == id {
			return &x
		}
	}
	return nil
}

// sinRevisar: con una pregunta o una cuenta atrás en marcha no se gasta tiempo en revisar.
var sinRevisar = checks.Report{Results: []checks.Result{}}

// Fix arregla una comprobación y vuelve a revisar.
func (a *App) Fix(id string) (Resultado, error) {
	x, p, err := arregla(id)
	if err != nil || p != nil {
		return Resultado{Report: sinRevisar, Prueba: p}, err
	}
	return Resultado{Report: a.report(), Hecho: a.hecho(x.ID)}, nil
}

// UndoFix deshace un arreglo. Con force, aunque alguien lo haya cambiado después.
func (a *App) UndoFix(id string, force bool) (Resultado, error) {
	q, p, err := deshaz(id, force)
	if err != nil || q != "" || p != nil {
		return Resultado{Report: sinRevisar, Pregunta: q, Prueba: p}, err
	}
	return Resultado{Report: a.report()}, nil
}

// KeepScreen contesta a «¿Se ve bien?»: true lo deja así, false vuelve a como estaba.
func (a *App) KeepScreen(ok bool) (Resultado, error) {
	id, err := contestaPrueba(ok)
	time.Sleep(espPantalla) // la pantalla tarda un poco en dar los hercios nuevos
	r := Resultado{Report: a.report()}
	if err == nil && ok && id != "" {
		r.Hecho = a.hecho(id)
	}
	return r, err
}
