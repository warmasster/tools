package main

// ¿Está puesta la extensión en el navegador? Se mira en los ajustes de Chrome, Edge y Brave.
// Solo se lee, y si no se entiende lo que hay se dice «no lo sé»: nunca un «está bien» a ojo.

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"golang.org/x/sys/windows/registry"
)

// extensiones: el identificador fijo de cada una.
var extensiones = map[string]string{
	"turbodl":    "loafabaafjgjbfobghcldnkofbjjficn",
	"turboblock": "bdgliednephldclmchggpdnahalgdcif",
	"turbovault": "pchkjmmbookdihnaekobdmkmimknihbo",
}

type navegador struct {
	ID     string
	Nombre string
	Exe    string // "" si no está instalado
	Datos  string // donde guarda sus perfiles
	Pagina string // la de extensiones
	Boton  string // cómo llama a cargar una carpeta
	Lado   string // dónde está «Modo de desarrollador»
}

type defNavegador struct {
	id, nombre, exe, ruta, datos, pagina, boton, lado, progID string
}

var defNavegadores = []defNavegador{
	{"chrome", "Chrome", "chrome.exe", `Google\Chrome\Application\chrome.exe`, `Google\Chrome\User Data`, "chrome://extensions/", "Cargar descomprimida", "arriba a la derecha", "ChromeHTML"},
	{"edge", "Edge", "msedge.exe", `Microsoft\Edge\Application\msedge.exe`, `Microsoft\Edge\User Data`, "edge://extensions/", "Cargar desempaquetada", "en la columna de la izquierda", "MSEdgeHTM"},
	{"brave", "Brave", "brave.exe", `BraveSoftware\Brave-Browser\Application\brave.exe`, `BraveSoftware\Brave-Browser\User Data`, "brave://extensions/", "Cargar descomprimida", "arriba a la derecha", "BraveHTML"},
}

// navegadoresPC se cambia en las pruebas: nunca se leen los perfiles de quien las lanza.
var navegadoresPC = buscaNavegadores

// buscaNavegadores: los instalados, con el que se usa para abrir las webs el primero.
func buscaNavegadores() []navegador {
	const elegido = `Software\Microsoft\Windows\Shell\Associations\UrlAssociations\https\UserChoice`
	progID := reg.Texto(elegido, "ProgId")
	var primero, resto []navegador
	for _, d := range defNavegadores {
		exe := exeNavegador(d)
		if exe == "" {
			continue
		}
		n := navegador{d.id, d.nombre, exe, filepath.Join(os.Getenv("LOCALAPPDATA"), d.datos), d.pagina, d.boton, d.lado}
		if progID != "" && strings.HasPrefix(progID, d.progID) {
			primero = append(primero, n)
		} else {
			resto = append(resto, n)
		}
	}
	return append(primero, resto...)
}

func exeNavegador(d defNavegador) string {
	const rutas = `SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\`
	for _, raiz := range []registry.Key{registry.CURRENT_USER, registry.LOCAL_MACHINE} {
		if k, err := registry.OpenKey(raiz, rutas+d.exe, registry.QUERY_VALUE); err == nil {
			p, _, _ := k.GetStringValue("")
			k.Close()
			if p = strings.Trim(p, `"`); p != "" {
				if _, err := os.Stat(p); err == nil {
					return p
				}
			}
		}
	}
	for _, v := range []string{"ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"} {
		if base := os.Getenv(v); base != "" {
			p := filepath.Join(base, d.ruta)
			if _, err := os.Stat(p); err == nil {
				return p
			}
		}
	}
	return ""
}

// Cómo está una extensión en un navegador.
const (
	extPuesta  = "puesta"
	extApagada = "apagada"
	extFalta   = "falta"
	extNoSe    = "nose"
)

// NavegadorVista es un navegador del PC, con cómo está en él la extensión.
type NavegadorVista struct {
	ID     string `json:"id"`
	Nombre string `json:"nombre"`
	Estado string `json:"estado"`
	Pagina string `json:"pagina"`
	Boton  string `json:"boton"`
	Lado   string `json:"lado"`
}

type ExtensionVista struct {
	ID          string           `json:"id"`     // de la herramienta
	Estado      string           `json:"estado"` // el mejor de todos los navegadores
	Donde       []string         `json:"donde"`  // en cuáles está puesta (o apagada)
	Carpeta     string           `json:"carpeta"`
	Navegadores []NavegadorVista `json:"navegadores"`
}

func extensionVista(id string) ExtensionVista {
	v := ExtensionVista{ID: id, Estado: extNoSe, Donde: []string{}, Navegadores: []NavegadorVista{}, Carpeta: carpetaExtension(id)}
	por := map[string][]string{}
	for _, n := range navegadoresPC() {
		e := miraNavegador(n.Datos, extensiones[id])
		por[e] = append(por[e], n.Nombre)
		v.Navegadores = append(v.Navegadores, NavegadorVista{n.ID, n.Nombre, e, n.Pagina, n.Boton, n.Lado})
	}
	switch {
	case len(por[extPuesta]) > 0:
		v.Estado, v.Donde = extPuesta, por[extPuesta]
	case len(por[extApagada]) > 0:
		v.Estado, v.Donde = extApagada, por[extApagada]
	case len(por[extNoSe]) == 0 && len(por[extFalta]) > 0:
		v.Estado = extFalta // se ha podido mirar en todos y no está en ninguno
	}
	return v
}

// carpetaExtension: donde cada herramienta deja su extensión para el navegador.
func carpetaExtension(id string) string {
	nombre := map[string]string{"turbodl": "TurboDL", "turboblock": "TurboBLOCK", "turbovault": "TurboVAULT"}[id]
	base := os.Getenv("LOCALAPPDATA")
	if nombre == "" || base == "" {
		return ""
	}
	return filepath.Join(base, nombre, "extension")
}

// miraNavegador busca la extensión en todos los perfiles de un navegador.
func miraNavegador(datos, extID string) string {
	entries, err := os.ReadDir(datos)
	if errors.Is(err, os.ErrNotExist) {
		return extFalta // instalado, pero sin abrir nunca
	}
	if err != nil {
		return extNoSe
	}
	mejor, perfiles, dudas := extFalta, 0, 0
	for _, e := range entries {
		if !e.IsDir() {
			continue
		}
		dir := filepath.Join(datos, e.Name())
		if _, err := os.Stat(filepath.Join(dir, "Preferences")); err != nil {
			continue // no es un perfil
		}
		perfiles++
		switch miraPerfil(dir, extID) {
		case extPuesta:
			return extPuesta
		case extApagada:
			mejor = extApagada
		case extNoSe:
			dudas++
		}
	}
	if mejor == extFalta && dudas > 0 {
		return extNoSe
	}
	return mejor
}

// miraPerfil lee los dos archivos donde un perfil apunta sus extensiones.
func miraPerfil(dir, extID string) string {
	entendido := false
	for _, f := range []string{"Secure Preferences", "Preferences"} {
		todas, ok := leeExtensiones(filepath.Join(dir, f))
		if !ok {
			continue
		}
		entendido = true
		if raw, esta := todas[extID]; esta {
			return comoEsta(raw)
		}
	}
	if entendido {
		return extFalta
	}
	return extNoSe
}

// comoEsta entiende lo que apunta el navegador de una extensión. Las versiones de antes
// dicen «state» (1 puesta, 0 apagada); las de ahora, los motivos por los que está apagada.
func comoEsta(raw json.RawMessage) string {
	var e struct {
		Path    *string         `json:"path"`
		State   *int            `json:"state"`
		Motivos json.RawMessage `json:"disable_reasons"`
	}
	if json.Unmarshal(raw, &e) != nil || e.Path == nil {
		return extNoSe
	}
	if e.State != nil && *e.State == 0 {
		return extApagada
	}
	if len(e.Motivos) > 0 {
		var n int64
		var lista []int64
		switch {
		case json.Unmarshal(e.Motivos, &n) == nil:
			if n != 0 {
				return extApagada
			}
		case json.Unmarshal(e.Motivos, &lista) == nil:
			if len(lista) > 0 {
				return extApagada
			}
		default:
			return extNoSe
		}
	}
	return extPuesta
}

// Los ajustes de un navegador pueden pesar varios megas: solo se vuelven a leer si cambian.
type leidoAntes struct {
	fecha time.Time
	bytes int64
	todas map[string]json.RawMessage
	ok    bool
}

var (
	muLeidos sync.Mutex
	leidos   = map[string]leidoAntes{}
)

// leeExtensiones saca la lista de extensiones de un archivo de ajustes. false: no está, no
// se deja leer o no tiene la forma de siempre.
func leeExtensiones(path string) (map[string]json.RawMessage, bool) {
	st, err := os.Stat(path)
	if err != nil || st.Size() > 128<<20 {
		return nil, false
	}
	muLeidos.Lock()
	defer muLeidos.Unlock()
	if a, ok := leidos[path]; ok && a.fecha.Equal(st.ModTime()) && a.bytes == st.Size() {
		return a.todas, a.ok
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, false // no se apunta: puede ser un momento
	}
	var prefs struct {
		Extensions struct {
			Settings map[string]json.RawMessage `json:"settings"`
		} `json:"extensions"`
	}
	ok := json.Unmarshal(raw, &prefs) == nil && prefs.Extensions.Settings != nil
	// Se guardan solo las nuestras: lo demás del navegador no hace falta para nada.
	nuestras := map[string]json.RawMessage{}
	for _, id := range extensiones {
		if e, hay := prefs.Extensions.Settings[id]; hay {
			nuestras[id] = append(json.RawMessage(nil), e...)
		}
	}
	leidos[path] = leidoAntes{st.ModTime(), st.Size(), nuestras, ok}
	return nuestras, ok
}

// abreExtensiones abre la página de extensiones de un navegador; si la extensión ya está
// puesta, por su ficha.
func abreExtensiones(id, nav string) error {
	for _, n := range navegadoresPC() {
		if n.ID != nav {
			continue
		}
		pagina := n.Pagina
		if e := miraNavegador(n.Datos, extensiones[id]); e == extPuesta || e == extApagada {
			pagina += "?id=" + extensiones[id]
		}
		if err := lanza(n.Exe, pagina); err != nil {
			return claro(err, "No se ha podido abrir "+n.Nombre+". Ábrelo tú y escribe "+n.Pagina+" en la barra de direcciones.")
		}
		return nil
	}
	return errors.New("Ese navegador ya no está en el PC.")
}
