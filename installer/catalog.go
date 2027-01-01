package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
)

// El catálogo (manifest.json) está en la Release "apps" de GitHub, junto con la
// última versión de cada .exe. Además, cada versión de cada herramienta tiene su
// propia Release (turbocam-v1.0.6), que no se toca una vez publicada: de ahí se
// baja el .exe. Todo lo genera GitHub Actions (.github/scripts/release.ps1).
const (
	repo       = "warmasster/tools"
	releaseTag = "apps"
)

// downloadBase se puede cambiar con TURBOSETUP_BASE para probar con un servidor local.
func downloadBase() string {
	if b := strings.TrimRight(os.Getenv("TURBOSETUP_BASE"), "/"); b != "" {
		return b
	}
	return "https://github.com/" + repo + "/releases/download/" + releaseTag
}

// releaseBase: la carpeta de descargas de la Release de una versión. Con
// TURBOSETUP_BASE, una subcarpeta del servidor de prueba (dist\turbocam-v1.0.6\).
func releaseBase(tag string) string {
	if b := strings.TrimRight(os.Getenv("TURBOSETUP_BASE"), "/"); b != "" {
		return b + "/" + tag
	}
	return "https://github.com/" + repo + "/releases/download/" + tag
}

type Asset struct {
	Version string `json:"version"`
	// Asset: nombre del .exe instalado (y en la Release, para los TurboSETUP viejos).
	Asset  string `json:"asset"`
	Size   int64  `json:"size"`
	SHA256 string `json:"sha256"`
	// Download: copia del mismo .exe con la versión en el nombre (TurboSEND-2.1.2.exe).
	// Se sube antes que el catálogo y no se sustituye nunca, así que lo que anuncia el
	// catálogo siempre está entero aunque se esté publicando otra versión.
	// Ya no lo genera release.ps1 (lo sustituye Release), pero se sigue entendiendo.
	Download string `json:"download,omitempty"`
	// Release: etiqueta de la Release de esta versión (turbocam-v1.0.6), donde está
	// el .exe con su nombre de siempre. Como esa Release no cambia nunca, lo que
	// anuncia el catálogo siempre está entero aunque se esté publicando otra versión.
	Release string `json:"release,omitempty"`
	// Novedades: qué trae cada una de las últimas versiones, la más nueva primero. Los
	// catálogos de antes no lo llevan: entonces se le pregunta a GitHub.
	Novedades []Novedad `json:"novedades,omitempty"`
}

// Novedad: lo que trae una versión, contado para quien la usa.
type Novedad struct {
	Version string   `json:"version"`
	Cambios []string `json:"cambios"`
}

// remoteName: el archivo que se pide.
func (a Asset) remoteName() string {
	if a.Release != "" {
		return a.Release + "/" + a.Asset
	}
	if a.Download != "" {
		return a.Download
	}
	return a.Asset
}

// remoteURL: de dónde se baja el archivo.
func (a Asset) remoteURL() string {
	if a.Release != "" {
		return releaseBase(a.Release) + "/" + a.Asset
	}
	return downloadBase() + "/" + a.remoteName()
}

// pinned: el archivo pedido es de una versión concreta; si ya no está, es que el
// catálogo leído es viejo.
func (a Asset) pinned() bool { return a.Release != "" || a.Download != "" }

type Tool struct {
	Asset
	ID      string `json:"id"`
	Name    string `json:"name"`
	Summary string `json:"summary"`
	// "app": se instala y se abre (acceso directo en el menú Inicio).
	// "setup": el .exe es su propio instalador (TurboDL); se ejecuta con "setup".
	Kind string `json:"kind"`
	// Open: una herramienta "setup" que además tiene ventana (TurboVAULT,
	// TurboMENU): se puede abrir desde aquí.
	Open bool   `json:"open,omitempty"`
	Dir  string `json:"dir"`
	// Anterior: la versión de antes de esta, para poder volver a ella.
	Anterior *Asset `json:"anterior,omitempty"`
}

type Manifest struct {
	Updated string `json:"updated"`
	Setup   Asset  `json:"setup"`
	Tools   []Tool `json:"tools"`
}

func (m *Manifest) find(id string) *Tool {
	if m == nil {
		return nil
	}
	for i := range m.Tools {
		if m.Tools[i].ID == id {
			return &m.Tools[i]
		}
	}
	return nil
}

var httpClient = &http.Client{
	Transport: &http.Transport{
		Proxy:                 http.ProxyFromEnvironment,
		TLSHandshakeTimeout:   15 * time.Second,
		ResponseHeaderTimeout: 30 * time.Second,
	},
	// GitHub redirige las descargas a su almacén: se sigue, pero nunca de https a http.
	CheckRedirect: func(req *http.Request, via []*http.Request) error {
		if len(via) >= 10 {
			return errors.New("demasiadas redirecciones")
		}
		if via[0].URL.Scheme == "https" && req.URL.Scheme != "https" {
			return errors.New("redirección insegura (sin https)")
		}
		return nil
	},
}

var errNoEsCatalogo = errors.New("La lista de GitHub no se entiende. Prueba dentro de un rato.")

// fetchManifest lee el catálogo de GitHub. Los errores ya vienen contados en llano.
func fetchManifest(ctx context.Context) (*Manifest, error) { return pideManifest(ctx, 45*time.Second) }

func pideManifest(ctx context.Context, plazo time.Duration) (*Manifest, error) {
	// Con plazo: una conexión que se queda colgada no deja la ventana esperando.
	ctx, cancel := context.WithTimeout(ctx, plazo)
	defer cancel()
	raw, err := pide(ctx, downloadBase()+"/manifest.json", 4<<20)
	if err != nil {
		return nil, err
	}
	var m Manifest
	if err := json.Unmarshal(raw, &m); err != nil {
		if bytes.HasPrefix(bytes.TrimSpace(raw), []byte("<")) {
			return nil, errPideEntrar // una página web: la del wifi de un hotel o un bar
		}
		return nil, claro(err, errNoEsCatalogo.Error())
	}
	m.clean()
	return &m, nil
}

// pide lee una dirección entera (hasta tope bytes).
func pide(ctx context.Context, url string, tope int64) ([]byte, error) {
	req, err := httpNewRequest(ctx, url)
	if err != nil {
		return nil, err
	}
	resp, err := httpClient.Do(req)
	if err != nil {
		return nil, explica(err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return nil, errServidor(resp.StatusCode)
	}
	raw, err := io.ReadAll(io.LimitReader(resp.Body, tope))
	if err != nil {
		return nil, explica(err)
	}
	return raw, nil
}

// ---------- el último catálogo leído ----------

// catalogoGuardado se queda junto a las herramientas: sin internet, la lista sale igual,
// con sus nombres y sus botones.
type catalogoGuardado struct {
	Leido    int64     `json:"leido"` // segundos
	Catalogo *Manifest `json:"catalogo"`
}

func rutaCatalogo() string { return filepath.Join(rootDir(), "catalogo.json") }

func guardaCatalogo(m *Manifest, leido time.Time) {
	if _, err := os.Stat(rootDir()); err != nil {
		return // sin nada instalado no se deja ni la carpeta
	}
	_ = guardaCache(rutaCatalogo(), catalogoGuardado{leido.Unix(), m})
}

func leeCatalogo() (*Manifest, time.Time) {
	var g catalogoGuardado
	if leeCache(rutaCatalogo(), &g) != nil || g.Catalogo == nil || len(g.Catalogo.Tools) == 0 {
		return nil, time.Time{}
	}
	g.Catalogo.clean()
	return g.Catalogo, time.Unix(g.Leido, 0)
}

// safeName: ids y nombres de archivo del catálogo acaban en rutas y en el
// registro, así que solo se aceptan letras, números, punto, guion y guion bajo.
var safeName = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`)

// clean descarta lo que no tenga una forma válida (nunca debería pasar con el
// manifest que genera release.ps1, pero así un dato raro no llega a disco).
func (m *Manifest) clean() {
	if !safeName.MatchString(m.Setup.Asset) {
		m.Setup = Asset{}
	}
	m.Setup.cleanDownload()
	tools := m.Tools[:0]
	for _, t := range m.Tools {
		if safeName.MatchString(t.ID) && safeName.MatchString(t.Name) && safeName.MatchString(t.Asset.Asset) &&
			!strings.Contains(t.Name, "..") && !strings.Contains(t.Asset.Asset, "..") {
			t.Asset.cleanDownload()
			// Volver atrás solo vale con una Release concreta y con el mismo programa.
			if p := t.Anterior; p != nil {
				p.cleanDownload()
				if p.Release == "" || p.Asset != t.Asset.Asset || len(p.SHA256) != 64 || !newer(t.Version, p.Version) {
					t.Anterior = nil
				}
			}
			tools = append(tools, t)
		}
	}
	m.Tools = tools
}

// cleanDownload: un nombre versionado o una etiqueta raros se ignoran y se usa el
// archivo de siempre de la Release "apps".
func (a *Asset) cleanDownload() {
	if a.Download != "" && (!safeName.MatchString(a.Download) || strings.Contains(a.Download, "..")) {
		a.Download = ""
	}
	if a.Release != "" && (!safeName.MatchString(a.Release) || strings.Contains(a.Release, "..")) {
		a.Release = ""
	}
}

// newer dice si la versión a es más nueva que b ("1.10.0" > "1.9.2").
func newer(a, b string) bool {
	pa, pb := strings.Split(strings.TrimPrefix(a, "v"), "."), strings.Split(strings.TrimPrefix(b, "v"), ".")
	for i := 0; i < len(pa) || i < len(pb); i++ {
		var x, y int
		if i < len(pa) {
			x, _ = strconv.Atoi(pa[i])
		}
		if i < len(pb) {
			y, _ = strconv.Atoi(pb[i])
		}
		if x != y {
			return x > y
		}
	}
	return false
}

// ---------- lo que ve la ventana ----------

type ToolView struct {
	ID               string `json:"id"`
	Name             string `json:"name"`
	Summary          string `json:"summary"`
	Kind             string `json:"kind"`
	Open             bool   `json:"open"`
	Version          string `json:"version"`
	Size             int64  `json:"size"`
	Available        bool   `json:"available"`
	Installed        bool   `json:"installed"`
	InstalledVersion string `json:"installedVersion"`
	Update           bool   `json:"update"`
	// Broken: está registrada pero falta su .exe (lo borraron a mano o un antivirus).
	Broken bool `json:"broken"`
	// Half: se cortó mientras se instalaba. Hay que terminarla.
	Half bool `json:"half"`
	// Restart: sigue abierta la versión de antes de actualizar.
	Restart bool `json:"restart"`
	// Skipped: hay una versión nueva, pero se volvió a la de antes a propósito.
	Skipped bool `json:"skipped"`
	// Prev: la versión a la que se puede volver ("" si a ninguna).
	Prev string `json:"prev"`
	// Extension: además va en el navegador.
	Extension bool `json:"extension"`
	// Asks: al instalarse enseña una ventana suya y espera a que se conteste.
	Asks bool `json:"asks"`
	// Help: cómo se usa (su README).
	Help string `json:"help"`
	// Notes: la Release de la versión del catálogo, con sus novedades.
	Notes string `json:"notes,omitempty"`
}

type CatalogView struct {
	Tools []ToolView `json:"tools"`
	// Error: por qué no se ha podido mirar en GitHub. La lista sale igual, con lo último
	// que se leyó.
	Error string `json:"error"`
	// Checked: cuándo se leyó de verdad el catálogo que se enseña (segundos; 0 = nunca).
	Checked     int64  `json:"checked"`
	Version     string `json:"version"`
	SetupLatest string `json:"setupLatest"`
	SetupUpdate bool   `json:"setupUpdate"`
	Root        string `json:"root"`
	Repo        string `json:"repo"`
}

// conVentana: las que se instalan solas y además se pueden abrir. Es para cuando no hay
// ningún catálogo que lo diga (la primera vez sin internet).
var conVentana = map[string]bool{"turbomenu": true, "turbovault": true, "turbocam": true, "turbomon": true}

// preguntan: al instalarse enseñan sus pasos para el navegador o piden permiso de
// administrador, así que se quedan esperando a que alguien conteste.
var preguntan = map[string]bool{"turbodl": true, "turboblock": true, "turbovault": true, "turbocam": true, "turbomon": true}

func buildView(m *Manifest, fetchErr error) *CatalogView {
	v := &CatalogView{Tools: []ToolView{}, Version: version, Root: rootDir(), Repo: "https://github.com/" + repo}
	if fetchErr != nil {
		v.Error = fetchErr.Error()
	}
	puestas := entradas()
	abiertas := ventanasTurbo()
	pon := func(tv *ToolView, in Installed) {
		tv.Installed, tv.InstalledVersion = true, in.Version
		tv.Broken, tv.Half = in.Missing, in.AMedias != "" && !in.Missing
		if in.Exe != "" {
			tv.Restart = !tv.Broken && sigueLaVieja(abiertas, filepath.Dir(in.Exe))
		}
	}
	vistas := map[string]bool{}
	if m != nil {
		v.SetupLatest = m.Setup.Version
		v.SetupUpdate = m.Setup.Asset != "" && newer(m.Setup.Version, version)
		for _, t := range m.Tools {
			tv := ToolView{
				ID: t.ID, Name: t.Name, Summary: t.Summary, Kind: t.Kind, Open: t.Open,
				Version: t.Version, Size: t.Size, Available: true,
				Extension: extensiones[t.ID] != "", Asks: preguntan[t.ID],
				Help: "https://github.com/" + repo + "/tree/main/" + t.Dir + "#readme",
			}
			if t.Release != "" {
				tv.Notes = "https://github.com/" + repo + "/releases/tag/" + t.Release
			}
			if in, ok := puestas[t.ID]; ok {
				pon(&tv, in)
				if newer(t.Version, in.Version) {
					tv.Skipped = in.Saltada != "" && !newer(t.Version, in.Saltada)
					tv.Update = !tv.Skipped
				}
				if t.Anterior != nil && newer(in.Version, t.Anterior.Version) {
					tv.Prev = t.Anterior.Version
				}
			}
			vistas[t.ID] = true
			v.Tools = append(v.Tools, tv)
		}
	}
	// Las puestas que no están en el catálogo (o sin haberlo leído nunca), por nombre: que
	// se puedan abrir, reparar y quitar.
	var sueltas []ToolView
	for id, in := range puestas {
		if vistas[id] {
			continue
		}
		tv := ToolView{ID: id, Name: in.nombre(id), Kind: in.Kind, Open: conVentana[id],
			Extension: extensiones[id] != "", Asks: preguntan[id], Help: "https://github.com/" + repo + "#readme"}
		pon(&tv, in)
		sueltas = append(sueltas, tv)
	}
	sort.Slice(sueltas, func(i, j int) bool { return sueltas[i].Name < sueltas[j].Name })
	v.Tools = append(v.Tools, sueltas...)
	return v
}
