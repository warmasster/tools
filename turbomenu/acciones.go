package main

// Las acciones de «Turbo», en una sola lista. De aquí salen el menú clásico, el nuevo de
// Windows 11, «Tu menú» y lo que ofrece la ventana al soltarle un archivo: mismo orden,
// mismos nombres y mismas reglas en todas partes.

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"strings"
	"sync"

	"github.com/wailsapp/wails/v2/pkg/runtime"
	"golang.org/x/sys/windows"

	"turbomenu/internal/lock"
)

// sitio es dónde se ha pulsado con el botón derecho.
type sitio uint8

const (
	enArchivos sitio = 1 << iota
	enCarpetas
	enFondo // el hueco de una carpeta o del escritorio
	enUnidades
)

type accion struct {
	ID    string // es también el nombre del icono y lo que recibe TurboMENU.exe
	Title string
	Sub   string // una frase corta para la ventana de inicio
	En    sitio
	Grupo int             // entre un grupo y el siguiente va una línea
	Exts  func() []string // solo con estas extensiones; nil = con cualquiera
	Needs string          // sin esta herramienta no sale
}

var acciones = []accion{
	{ID: "reduce", Title: "Reducir tamaño", Sub: "Para que quepa en un chat o un correo", En: enArchivos | enCarpetas, Grupo: 1},
	{ID: "convert", Title: "Convertir", Sub: "A otro formato", En: enArchivos, Grupo: 1, Exts: convertibleExts},
	{ID: "text", Title: "Copiar el texto", Sub: "De una foto o un PDF escaneado", En: enArchivos, Grupo: 1, Exts: textExts},
	{ID: "send", Title: "Enviar con TurboSEND", Sub: "A un chat, sin límite de tamaño", En: enArchivos | enCarpetas, Grupo: 2, Needs: "turbosend"},
	{ID: "qr", Title: "Pasar al móvil", Sub: "Con un código QR", En: enArchivos | enCarpetas, Grupo: 2},
	{ID: "safe", Title: "¿Es seguro?", Sub: "Antivirus, firma y de dónde viene", En: enArchivos, Grupo: 3},
	{ID: "lock", Title: "¿Qué lo bloquea?", Sub: "Si no te deja borrarlo o moverlo", En: enArchivos | enCarpetas | enUnidades, Grupo: 3},
	{ID: "origin", Title: "¿De dónde salió?", Sub: "La web de la que se descargó", En: enArchivos, Grupo: 3},
	{ID: "rename", Title: "Cambiar nombres", Sub: "De muchos a la vez", En: enArchivos | enCarpetas, Grupo: 4},
	{ID: "folder", Title: "Nueva carpeta con esto", Sub: "Mete dentro lo que elijas", En: enArchivos | enCarpetas, Grupo: 4},
	{ID: "paste", Title: "Pegar como archivo", Sub: "Lo que tengas copiado", En: enFondo, Grupo: 5},
	{ID: "receive", Title: "Recibir del móvil", Sub: "Fotos, archivos y textos", En: enFondo, Grupo: 5},
}

// Títulos de «¿Qué lo bloquea?» en una unidad entera.
const (
	tituloExpulsar = "¿Qué lo bloquea? (para expulsar)"
	tituloUsando   = "¿Qué lo está usando?" // discos que no se expulsan
)

// extsDe da, ordenadas, las extensiones de esos tipos.
func extsDe(kinds ...string) []string {
	var out []string
	for e, k := range kindByExt {
		if slices.Contains(kinds, k) {
			out = append(out, e)
		}
	}
	sort.Strings(out)
	return out
}

// convertibleExts son las que «Convertir» sabe tratar; textExts, las de «Copiar el texto».
func convertibleExts() []string { return extsDe("video", "audio", "image", "pdf", "doc") }
func textExts() []string        { return extsDe("image", "pdf") }

// ---------- «Tu menú» ----------

// menuPrefs es menu.json: el orden elegido y lo apagado. Va aparte de settings.json para que
// una versión anterior, que no lo conoce, no lo borre al guardar.
type menuPrefs struct {
	Orden []string `json:"orden"`
	Fuera []string `json:"fuera"`
}

var menuMu sync.Mutex

func menuFile() string { return filepath.Join(dataDir(), "menu.json") }

func readMenuPrefs() (menuPrefs, error) {
	menuMu.Lock()
	defer menuMu.Unlock()
	var p menuPrefs
	err := loadJSON(menuFile(), &p)
	return p, err
}

// ordena pone las acciones como las ha dejado el usuario. Las que no están en su lista (una
// versión nueva trae más) van detrás de la que tienen delante de fábrica.
func (p menuPrefs) ordena() []accion {
	var ids []string
	de := map[string]accion{}
	for _, a := range acciones {
		de[a.ID] = a
	}
	for _, id := range p.Orden {
		if _, ok := de[id]; ok && !slices.Contains(ids, id) {
			ids = append(ids, id)
		}
	}
	for i, a := range acciones {
		if slices.Contains(ids, a.ID) {
			continue
		}
		at := 0
		if i > 0 {
			at = slices.Index(ids, acciones[i-1].ID) + 1
		}
		ids = slices.Insert(ids, at, a.ID)
	}
	out := make([]accion, len(ids))
	for i, id := range ids {
		out[i] = de[id]
	}
	return out
}

// menuPara es lo que sale en un sitio, en orden y sin lo apagado ni lo que no se puede usar.
func menuPara(s sitio, p menuPrefs, turbosend bool) []accion {
	var out []accion
	for _, a := range p.ordena() {
		if a.En&s != s || slices.Contains(p.Fuera, a.ID) || a.Needs == "turbosend" && !turbosend {
			continue
		}
		out = append(out, a)
	}
	// Con las acciones de un grupo desperdigadas las líneas no separan nada: no se ponen.
	visto := map[int]bool{}
	for i, a := range out {
		if i > 0 && out[i-1].Grupo == a.Grupo {
			continue
		}
		if visto[a.Grupo] {
			for j := range out {
				out[j].Grupo = 0
			}
			break
		}
		visto[a.Grupo] = true
	}
	return out
}

// unidadesFijas son las unidades de este PC que no se expulsan (discos internos, de red…).
func unidadesFijas() []string {
	var out []string
	mask, _ := windows.GetLogicalDrives()
	for i := 0; i < 26; i++ {
		if mask&(1<<i) == 0 {
			continue
		}
		if r := string(rune('A'+i)) + `:\`; lock.CanEject(r) != nil {
			out = append(out, r)
		}
	}
	return out
}

// MenuAction es una acción contada para la ventana.
type MenuAction struct {
	ID    string   `json:"id"`
	Title string   `json:"title"`
	Sub   string   `json:"sub"`
	Files bool     `json:"files"`
	Dirs  bool     `json:"dirs"`
	Drive bool     `json:"drive"`
	Back  bool     `json:"back"` // en el hueco de una carpeta
	Exts  []string `json:"exts"` // vacío = cualquiera
	Needs string   `json:"needs"`
	Off   bool     `json:"off"` // no sale en el clic derecho
}

type MenuView struct {
	Actions []MenuAction `json:"actions"`
	Changed bool         `json:"changed"` // no está como viene de fábrica
}

// MenuActions da todas las acciones en el orden elegido.
func (a *App) MenuActions() MenuView {
	p, _ := readMenuPrefs()
	v := MenuView{Actions: []MenuAction{}, Changed: len(p.Orden)+len(p.Fuera) > 0}
	send := detectDeps().TurboSEND != ""
	for _, c := range p.ordena() {
		m := MenuAction{ID: c.ID, Title: c.Title, Sub: c.Sub, Files: c.En&enArchivos != 0, Dirs: c.En&enCarpetas != 0,
			Drive: c.En&enUnidades != 0, Back: c.En&enFondo != 0, Exts: []string{}, Off: slices.Contains(p.Fuera, c.ID)}
		if c.Exts != nil {
			m.Exts = c.Exts()
		}
		if c.Needs == "turbosend" && !send {
			m.Needs = "TurboSEND"
		}
		v.Actions = append(v.Actions, m)
	}
	return v
}

// SetMenuActions guarda el orden y lo apagado, y lo cambia ya en el clic derecho. Sin nada,
// vuelve a como viene de fábrica.
func (a *App) SetMenuActions(orden, fuera []string) error {
	p := menuPrefs{Orden: []string{}, Fuera: []string{}}
	quedan := 0
	for _, c := range acciones {
		if slices.Contains(fuera, c.ID) {
			p.Fuera = append(p.Fuera, c.ID)
		} else {
			quedan++
		}
	}
	if quedan == 0 {
		return errors.New("Deja al menos una. Para quitarlas todas, pulsa «Quitar» en el inicio")
	}
	for _, c := range (menuPrefs{Orden: orden}).ordena() {
		p.Orden = append(p.Orden, c.ID)
	}
	if slices.EqualFunc(p.Orden, acciones, func(id string, c accion) bool { return id == c.ID }) {
		p.Orden = []string{}
	}
	menuMu.Lock()
	var was menuPrefs
	if loadJSON(menuFile(), &was) == errNoLeido {
		menuMu.Unlock()
		return errors.New("Ahora mismo no se puede leer lo que había guardado. Vuelve a probar en un momento")
	}
	b, _ := json.MarshalIndent(p, "", "  ")
	err := guardaBytes(menuFile(), b)
	menuMu.Unlock()
	if err != nil {
		return err
	}
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	// El menú nuevo lee la lista cada vez que se abre; el clásico está escrito en el registro.
	if menuInstalled(exe) {
		return registerMenu(exe, getSettings().Modern)
	}
	return nil
}

// PickFiles pide los archivos para una acción elegida en la ventana de inicio. Vacío = se ha
// cancelado.
func (a *App) PickFiles(action string) []string {
	i := slices.IndexFunc(acciones, func(c accion) bool { return c.ID == action })
	if i < 0 {
		return []string{}
	}
	opt := runtime.OpenDialogOptions{Title: acciones[i].Title + ": elige uno o varios archivos"}
	if acciones[i].Exts != nil {
		exts := acciones[i].Exts()
		opt.Filters = []runtime.FileFilter{{DisplayName: "Los que se pueden usar", Pattern: "*." + strings.Join(exts, ";*.")}}
	}
	ps, err := runtime.OpenMultipleFilesDialog(a.ctx, opt)
	if err != nil || ps == nil {
		return []string{}
	}
	return ps
}
