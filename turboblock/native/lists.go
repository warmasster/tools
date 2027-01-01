package main

// Catálogo de listas de filtros y su descarga (con caché y peticiones condicionales).

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"
)

// Category agrupa listas que el usuario activa o desactiva juntas. Cada una se
// compila a su propio ruleset de declarativeNetRequest y su propia hoja de estilos.
type Category struct {
	ID      string
	Name    string
	Default bool // activada al instalar
	Hidden  bool // siempre activa, no sale en la interfaz (excepciones que arreglan webs)
	Sources []Source
	// DedupeAgainst: no repetir filtros que ya estén en esa categoría (la lista de
	// molestias de Fanboy incluye entera la de avisos de cookies).
	DedupeAgainst string
}

type Source struct {
	ID    string
	Title string
	URL   string
	// Trusted: listas de uBlock Origin, las únicas que pueden usar scriptlets "trusted-*".
	Trusted bool
	// Local: lista propia que va dentro de la extensión (ruta relativa a ella) en vez
	// de descargarse.
	Local string
	// HostsOnly: solo los filtros de dominio entero. La lista de URLhaus tiene
	// decenas de miles de URLs sueltas que gastarían el cupo de reglas de Chrome.
	HostsOnly bool
	// Optional: lista añadida al catálogo cuando ya había gente usando las demás. Mientras
	// no se haya podido bajar ni una vez se compila sin ella, en vez de parar las otras.
	Optional bool
}

var categories = []Category{
	{ID: "base", Name: "Arreglos", Default: true, Hidden: true, Sources: []Source{
		{ID: "ubo-unbreak", Title: "uBlock filters – Unbreak", URL: "https://ublockorigin.github.io/uAssets/filters/unbreak.txt", Trusted: true},
	}},
	{ID: "ads", Name: "Anuncios", Default: true, Sources: []Source{
		{ID: "easylist", Title: "EasyList", URL: "https://easylist.to/easylist/easylist.txt"},
		{ID: "easylist-es", Title: "EasyList Spanish", URL: "https://easylist-downloads.adblockplus.org/easylistspanish.txt"},
		{ID: "ubo-filters", Title: "uBlock filters", URL: "https://ublockorigin.github.io/uAssets/filters/filters.txt", Trusted: true},
		{ID: "ubo-quick", Title: "uBlock filters – Quick fixes", URL: "https://ublockorigin.github.io/uAssets/filters/quick-fixes.txt", Trusted: true},
		{ID: "turboblock", Title: "TurboBLOCK – Vídeo y extras", Local: "filters/turboblock.txt", Trusted: true},
		{ID: "pgl", Title: "Peter Lowe's Ad and tracking server list", URL: "https://pgl.yoyo.org/adservers/serverlist.php?hostformat=adblockplus&showintro=0&mimetype=plaintext"},
	}},
	{ID: "privacy", Name: "Rastreadores", Default: true, Sources: []Source{
		{ID: "easyprivacy", Title: "EasyPrivacy", URL: "https://easylist.to/easylist/easyprivacy.txt"},
		{ID: "ubo-privacy", Title: "uBlock filters – Privacy", URL: "https://ublockorigin.github.io/uAssets/filters/privacy.txt", Trusted: true},
	}},
	{ID: "malware", Name: "Malware y estafas", Default: true, Sources: []Source{
		{ID: "ubo-badware", Title: "uBlock filters – Badware risks", URL: "https://ublockorigin.github.io/uAssets/filters/badware.txt", Trusted: true},
		{ID: "urlhaus", Title: "Online Malicious URL Blocklist", URL: "https://malware-filter.gitlab.io/malware-filter/urlhaus-filter-online.txt", Trusted: false, HostsOnly: true},
	}},
	{ID: "cookies", Name: "Avisos de cookies", Default: false, Sources: []Source{
		{ID: "easylist-cookie", Title: "EasyList Cookie", URL: "https://secure.fanboy.co.nz/fanboy-cookiemonster.txt"},
		// La que contesta que no: pulsa «Rechazar» o guarda la respuesta por ti.
		{ID: "ubo-cookies", Title: "uBlock filters – Cookie notices", URL: "https://ublockorigin.github.io/uAssets/filters/annoyances-cookies.txt", Trusted: true, Optional: true},
	}},
	{ID: "annoyances", Name: "Molestias", Default: false, DedupeAgainst: "cookies", Sources: []Source{
		{ID: "fanboy-annoyance", Title: "Fanboy's Annoyance List", URL: "https://easylist.to/easylist/fanboy-annoyance.txt"},
		{ID: "ubo-annoyances", Title: "uBlock filters – Annoyances", URL: "https://ublockorigin.github.io/uAssets/filters/annoyances-others.txt", Trusted: true},
	}},
}

func categoryByID(id string) *Category {
	for i := range categories {
		if categories[i].ID == id {
			return &categories[i]
		}
	}
	return nil
}

// ListText es el contenido de una lista ya descargada (con sus !#include resueltos).
type ListText struct {
	Source  Source
	Text    string
	Version string    // "! Version:" o "! Last modified:" de la cabecera
	Fetched time.Time // última vez que se comprobó en el servidor
	Stale   error     // por qué no se ha podido comprobar esta vez (se usa la guardada)
}

// cacheMeta se guarda junto a cada archivo de la caché.
type cacheMeta struct {
	URL          string    `json:"url"`
	ETag         string    `json:"etag,omitempty"`
	LastModified string    `json:"lastModified,omitempty"`
	Fetched      time.Time `json:"fetched"`
	Expires      float64   `json:"expiresHours"`
}

var httpClient = &http.Client{
	Timeout: 90 * time.Second,
	// Las listas se piden por https: una redirección a http dejaría a cualquiera en
	// la red cambiar los filtros.
	CheckRedirect: func(req *http.Request, via []*http.Request) error {
		if len(via) >= 10 {
			return errors.New("demasiadas redirecciones")
		}
		if req.URL.Scheme != "https" {
			return errors.New("redirección sin https")
		}
		return nil
	},
}

// FetchOptions controla cuándo se vuelve a pedir una lista al servidor.
type FetchOptions struct {
	CacheDir string
	Force    bool // pedirlas aunque no hayan caducado (sigue siendo condicional)
	Offline  bool // solo caché

	stale *error // aquí se deja el motivo cuando se sigue con la guardada
}

func (o FetchOptions) keep(err error) {
	if o.stale != nil && *o.stale == nil {
		*o.stale = err
	}
}

// errNoList: no hay copia guardada de la lista y no se ha podido bajar.
var errNoList = errors.New("no está en la caché y no se puede descargar")

// fetchAll descarga (o lee de la caché) todas las listas. changed dice si alguna
// ha cambiado respecto a la caché. Si alguna lista no está disponible devuelve
// error: compilar sin ella quitaría reglas.
func fetchAll(ctx context.Context, o FetchOptions, extDir string) (map[string]*ListText, bool, error) {
	out := map[string]*ListText{}
	changed := false
	for _, c := range categories {
		for _, s := range c.Sources {
			if s.Local != "" {
				raw, err := os.ReadFile(filepath.Join(extDir, filepath.FromSlash(s.Local)))
				if err != nil {
					return nil, false, fmt.Errorf("%s: %w", s.Title, err)
				}
				out[s.ID] = &ListText{Source: s, Text: string(raw), Version: listVersion(string(raw)), Fetched: time.Now()}
				continue
			}
			lt, ch, err := fetchList(ctx, o, s)
			if err != nil && s.Optional && ctx.Err() == nil {
				continue
			}
			if err != nil {
				return nil, false, fmt.Errorf("%s: %w", s.Title, err)
			}
			changed = changed || ch
			out[s.ID] = lt
		}
	}
	return out, changed, nil
}

func fetchList(ctx context.Context, o FetchOptions, s Source) (*ListText, bool, error) {
	var stale error
	o.stale = &stale
	text, fetched, changed, err := fetchCached(ctx, o, s.ID, s.URL, 0)
	if err != nil {
		return nil, false, err
	}
	lt := &ListText{Source: s, Text: text, Version: listVersion(text), Fetched: fetched, Stale: stale}
	return lt, changed, nil
}

var includeRe = regexp.MustCompile(`(?m)^!#include +(\S+)\s*$`)

// includeNameRe y maxIncludes: lo que se acepta en un !#include de una lista.
var includeNameRe = regexp.MustCompile(`^[A-Za-z0-9._-]{1,100}$`)

const maxIncludes = 20

// fetchCached baja una URL con caché y resuelve sus !#include (solo archivos de la
// misma carpeta, como uBlock Origin).
func fetchCached(ctx context.Context, o FetchOptions, id, rawURL string, depth int) (string, time.Time, bool, error) {
	if err := os.MkdirAll(o.CacheDir, 0o755); err != nil {
		return "", time.Time{}, false, err
	}
	txtPath := filepath.Join(o.CacheDir, id+".txt")
	metaPath := filepath.Join(o.CacheDir, id+".json")
	var meta cacheMeta
	if raw, err := os.ReadFile(metaPath); err == nil {
		json.Unmarshal(raw, &meta)
	}
	cached, cacheErr := os.ReadFile(txtPath)
	hasCache := cacheErr == nil && meta.URL == rawURL
	changed := false

	fresh := hasCache && time.Since(meta.Fetched) < time.Duration(meta.Expires*float64(time.Hour))
	if !o.Offline && (!hasCache || o.Force || !fresh) {
		body, newMeta, notModified, err := httpGet(ctx, rawURL, meta, hasCache)
		var bad error
		if err == nil && !notModified {
			// Si lleva días rechazándose por encoger, se acepta: los autores pueden haber
			// recortado la lista de verdad (y no se queda la vieja para siempre).
			bad = plausibleList(body, cached, hasCache && time.Since(meta.Fetched) < 72*time.Hour)
			if bad != nil && depth > 0 && emptyPart(body) && listRules(string(cached)) == 0 {
				bad = nil
			}
		}
		switch {
		case err != nil && hasCache:
			// Sin red: se sigue con lo que hay, y se dice.
			o.keep(err)
		case err != nil:
			return "", time.Time{}, false, err
		case notModified:
			meta.Fetched = time.Now()
			saveJSON(metaPath, meta)
		case bad != nil && hasCache:
			// Vacía, cortada o mucho más pequeña que la anterior: casi seguro un error
			// del servidor. Se sigue con la buena (y se vuelve a pedir la próxima vez).
			o.keep(bad)
		case bad != nil:
			return "", time.Time{}, false, bad
		default:
			if !hasCache || string(cached) != body {
				changed = true
			}
			newMeta.Expires = parseExpires(body)
			if err := writeFileAtomic(txtPath, []byte(body)); err != nil {
				return "", time.Time{}, false, err
			}
			saveJSON(metaPath, newMeta)
			meta = newMeta
			cached = []byte(body)
			hasCache = true
		}
	}
	if !hasCache {
		return "", time.Time{}, false, errNoList
	}

	text := string(cached)
	if depth < 2 && strings.Contains(text, "!#include") {
		base, err := url.Parse(rawURL)
		if err != nil {
			return "", time.Time{}, false, err
		}
		var firstErr error
		includes := 0
		text = includeRe.ReplaceAllStringFunc(text, func(line string) string {
			name := includeRe.FindStringSubmatch(line)[1]
			// Solo archivos de la misma carpeta, con nombre normal (sin «:», que en NTFS
			// crearía un flujo alternativo) y como mucho 20 por lista.
			if !includeNameRe.MatchString(name) || strings.Contains(name, "..") {
				return ""
			}
			if includes++; includes > maxIncludes {
				return ""
			}
			u := *base
			u.Path = path.Join(path.Dir(base.Path), name)
			u.RawQuery = ""
			sub, _, ch, err := fetchCached(ctx, o, id+"~"+strings.TrimSuffix(name, ".txt"), u.String(), depth+1)
			if gone(err) {
				return "" // anunciada pero sin publicar (la del año que empieza): las demás, sí
			}
			if err != nil {
				if firstErr == nil {
					firstErr = fmt.Errorf("%s: %w", name, err)
				}
				return ""
			}
			changed = changed || ch
			return sub
		})
		if firstErr != nil {
			return "", time.Time{}, false, firstErr
		}
	}
	return text, meta.Fetched, changed, nil
}

// listRules cuenta las líneas que son filtros (o !#include), sin comentarios.
func listRules(text string) int {
	n := 0
	for _, l := range strings.Split(text, "\n") {
		l = strings.TrimSpace(l)
		switch {
		case l == "", strings.HasPrefix(l, "[Adblock"),
			// comentario de archivo hosts («# …», «#texto»), pero no ##, #@#, #?#… (cosméticos)
			strings.HasPrefix(l, "#") && !strings.HasPrefix(l, "##") && !strings.HasPrefix(l, "#@") &&
				!strings.HasPrefix(l, "#?") && !strings.HasPrefix(l, "#$") && !strings.HasPrefix(l, "#%"):
		case strings.HasPrefix(l, "!#include"):
			n++
		case strings.HasPrefix(l, "!"):
		default:
			n++
		}
	}
	return n
}

// plausibleList decide si lo descargado parece la lista de verdad: no vacía, no
// cortada en el tope de tamaño y (si checkShrink) no mucho más pequeña que la que había.
func plausibleList(body string, prev []byte, checkShrink bool) error {
	if len(body) >= maxListBytes {
		return errors.New("la lista llegó cortada (demasiado grande)")
	}
	n := listRules(body)
	if n == 0 {
		return errors.New("la lista ha llegado vacía")
	}
	if checkShrink {
		if old := listRules(string(prev)); old >= 100 && n < old*4/10 {
			return fmt.Errorf("la lista nueva tiene %d filtros y la anterior %d: parece un error del servidor", n, old)
		}
	}
	return nil
}

// emptyPart: una parte (!#include) que trae su cabecera y todavía ningún filtro. uBlock
// Origin estrena así la de cada año, y no por eso hay que dejar de actualizar las demás.
func emptyPart(body string) bool {
	return len(body) < maxListBytes && listRules(body) == 0 && titleRe.MatchString(body)
}

var titleRe = regexp.MustCompile(`(?mi)^! *Title: *\S`)

// maxListBytes: tope de tamaño de una lista descargada.
const maxListBytes = 64 << 20

// httpError: el servidor contesta, pero no con la lista.
type httpError struct {
	code   int
	status string
}

func (e httpError) Error() string { return "el servidor respondió " + e.status }

// gone: el servidor dice que ese archivo no existe, que no es lo mismo que estar caído.
func gone(err error) bool {
	var h httpError
	return errors.As(err, &h) && (h.code == http.StatusNotFound || h.code == http.StatusGone)
}

func httpGet(ctx context.Context, rawURL string, prev cacheMeta, conditional bool) (string, cacheMeta, bool, error) {
	req, err := http.NewRequestWithContext(ctx, "GET", rawURL, nil)
	if err != nil {
		return "", cacheMeta{}, false, err
	}
	req.Header.Set("User-Agent", "TurboBLOCK/"+version)
	if conditional {
		if prev.ETag != "" {
			req.Header.Set("If-None-Match", prev.ETag)
		}
		if prev.LastModified != "" {
			req.Header.Set("If-Modified-Since", prev.LastModified)
		}
	}
	resp, err := httpClient.Do(req)
	if err != nil {
		return "", cacheMeta{}, false, err
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusNotModified && conditional {
		return "", cacheMeta{}, true, nil
	}
	if resp.StatusCode != 200 {
		return "", cacheMeta{}, false, httpError{resp.StatusCode, resp.Status}
	}
	raw, err := io.ReadAll(io.LimitReader(resp.Body, maxListBytes))
	if err != nil {
		return "", cacheMeta{}, false, err
	}
	body := strings.TrimPrefix(string(raw), "\ufeff")
	// Una página de error con 200 no es una lista: mejor quedarse con la de antes.
	if strings.HasPrefix(strings.TrimSpace(strings.ToLower(body)), "<!doctype html") || strings.HasPrefix(strings.TrimSpace(strings.ToLower(body)), "<html") {
		return "", cacheMeta{}, false, errors.New("el servidor devolvió una página web en vez de la lista")
	}
	return body, cacheMeta{
		URL:          rawURL,
		ETag:         resp.Header.Get("ETag"),
		LastModified: resp.Header.Get("Last-Modified"),
		Fetched:      time.Now(),
	}, false, nil
}

var expiresRe = regexp.MustCompile(`(?mi)^! *Expires: *(\d+) *(day|days|hour|hours|d|h)\b`)

// parseExpires lee "! Expires: 4 days" de la cabecera (en horas). Entre 6 h y 4 días.
func parseExpires(text string) float64 {
	head := text
	if len(head) > 4096 {
		head = head[:4096]
	}
	h := 24.0
	if m := expiresRe.FindStringSubmatch(head); m != nil {
		n, _ := strconv.Atoi(m[1])
		if strings.HasPrefix(strings.ToLower(m[2]), "d") {
			h = float64(n * 24)
		} else {
			h = float64(n)
		}
	}
	return min(max(h, 6), 96)
}

var versionRe = regexp.MustCompile(`(?mi)^! *(?:Version|Last modified|Updated): *(.+?)\s*$`)

func listVersion(text string) string {
	head := text
	if len(head) > 4096 {
		head = head[:4096]
	}
	if m := versionRe.FindStringSubmatch(head); m != nil {
		return m[1]
	}
	return ""
}

func saveJSON(p string, v any) error {
	raw, err := json.MarshalIndent(v, "", "  ")
	if err != nil {
		return err
	}
	return writeFileAtomic(p, raw)
}

// writeFileAtomic escribe en un temporal y lo renombra encima: nunca queda un
// archivo a medias aunque el proceso muera.
func writeFileAtomic(p string, data []byte) error {
	tmp := p + ".tmp"
	if err := os.WriteFile(tmp, data, 0o644); err != nil {
		return err
	}
	if err := os.Rename(tmp, p); err != nil {
		os.Remove(tmp)
		return err
	}
	return nil
}
