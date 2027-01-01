package main

// El aspecto de las Turbo (colores, letra, esquinas, tamaño) se elige en TurboSETUP y se
// guarda en %APPDATA%\Turbo\aspecto.json. Este archivo es igual en todas las herramientas
// (lo comprueba el QA): si se cambia aquí, hay que copiarlo a las demás.
//
// Aquí solo se lee, y solo valen colores, números y nombres de letra: el archivo no puede
// meter CSS suelto. Si no está o no se entiende, se ve como siempre.

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"time"
)

// Aspecto es cómo se ve una herramienta. El valor cero es «como siempre».
type Aspecto struct {
	Claro   bool              `json:"claro"`             // fondo claro: también la barra y los menús de Windows
	Colores map[string]string `json:"colores"`           // «--bg»: «#101216»
	Curva   *float64          `json:"curva,omitempty"`   // esquinas: 0 rectas, 1 como siempre
	Sombra  int               `json:"sombra,omitempty"`  // 0 ninguna, 1 suave, 2 marcada
	Letra   string            `json:"letra,omitempty"`   // una letra instalada en Windows
	Zoom    float64           `json:"zoom,omitempty"`    // 1 = como siempre
	Quieto  bool              `json:"quieto,omitempty"`  // sin animaciones
	Ajustes json.RawMessage   `json:"ajustes,omitempty"` // lo elegido en TurboSETUP, para volver a enseñarlo
}

// Aspectos es el archivo entero: el de todas y el de las que tienen uno propio.
type Aspectos struct {
	Todas *Aspecto            `json:"todas,omitempty"`
	Cada  map[string]*Aspecto `json:"cada,omitempty"`
}

// Los únicos nombres que se pueden cambiar: los de tinta.css.
var aspectoColores = map[string]bool{}

func init() {
	for _, n := range strings.Fields("bg bg2 panel panel2 alto brd brd2 txt vivo muted dim acento acento2 sobre sobre-est ok warn bad rojo bola velo hueco tapa g1 g2 g3 g4 g5 g6") {
		aspectoColores["--"+n] = true
	}
}

var (
	aspectoHex   = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)
	aspectoLetra = regexp.MustCompile(`^[\p{L}\p{N}][\p{L}\p{N} ._+-]{0,63}$`)
)

func aspectoRuta() string {
	if p := os.Getenv("TURBO_ASPECTO"); p != "" { // para las pruebas
		return p
	}
	d, err := os.UserConfigDir()
	if err != nil {
		return ""
	}
	return filepath.Join(d, "Turbo", "aspecto.json")
}

// errAspecto: el archivo está, pero ahora mismo no se deja leer.
var errAspecto = errors.New("no se puede leer el aspecto")

// leeAspectos lee el archivo. Si no está o no se entiende, devuelve vacío: como siempre.
func leeAspectos() (Aspectos, error) {
	var a Aspectos
	for i := 0; ; i++ {
		f, err := os.Open(aspectoRuta())
		if errors.Is(err, os.ErrNotExist) || aspectoRuta() == "" {
			return a, nil
		}
		if err == nil {
			b, err := io.ReadAll(io.LimitReader(f, 1<<20))
			f.Close()
			if err == nil {
				if json.Unmarshal(b, &a) != nil {
					return Aspectos{}, nil
				}
				return a, nil
			}
		}
		if i == 4 { // TurboSETUP lo está cambiando justo ahora, o el antivirus lo mira
			return a, errAspecto
		}
		time.Sleep(25 * time.Millisecond)
	}
}

// aspectoDe devuelve el aspecto de una herramienta: el suyo o, si no tiene, el de todas.
func aspectoDe(id string) (Aspecto, error) {
	t, err := leeAspectos()
	if a := t.Cada[id]; a != nil {
		return a.limpio(), nil
	}
	if t.Todas != nil {
		return t.Todas.limpio(), nil
	}
	return Aspecto{}, err
}

// limpio quita lo que no vale y deja los números dentro de sus límites.
func (a Aspecto) limpio() Aspecto {
	c := make(map[string]string, len(a.Colores))
	for n, v := range a.Colores {
		if aspectoColores[n] && aspectoHex.MatchString(v) {
			c[n] = strings.ToLower(v)
		}
	}
	a.Colores = c
	if a.Curva != nil {
		v := min(max(*a.Curva, 0), 4)
		a.Curva = &v
	}
	a.Sombra = min(max(a.Sombra, 0), 2)
	if !aspectoLetra.MatchString(a.Letra) {
		a.Letra = ""
	}
	if !(a.Zoom >= 0.8 && a.Zoom <= 1.5) { // así tampoco pasa un NaN
		a.Zoom = 1
	}
	return a
}

// css es lo que se añade detrás de los estilos de la herramienta. Vacío si no hay nada cambiado.
func (a Aspecto) css() string {
	var v []string
	if a.Claro {
		v = append(v, "color-scheme: light")
	}
	ns := make([]string, 0, len(a.Colores))
	for n := range a.Colores {
		ns = append(ns, n)
	}
	sort.Strings(ns)
	for _, n := range ns {
		v = append(v, n+": "+a.Colores[n])
	}
	if a.Curva != nil {
		v = append(v, fmt.Sprintf("--curva: %.2f", *a.Curva))
	}
	if s := aspectoSombras[a.Sombra]; s != "" {
		v = append(v, "--sombra: "+s)
	}
	if a.Letra != "" {
		v = append(v, `--letra: "`+a.Letra+`", "Hanken", system-ui, "Segoe UI", sans-serif`)
	}
	s := ""
	if len(v) > 0 {
		s = ":root { " + strings.Join(v, "; ") + "; }\n"
	}
	if a.Quieto {
		s += "*, *::before, *::after { animation-duration: .01ms !important; animation-delay: 0s !important; animation-iteration-count: 1 !important; transition-duration: .01ms !important; transition-delay: 0s !important; }\n"
	}
	return s
}

var aspectoSombras = [3]string{"", "0 8px 28px rgba(0, 0, 0, .28)", "0 14px 48px rgba(0, 0, 0, .5)"}
