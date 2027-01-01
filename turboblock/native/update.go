package main

// Actualización de las listas en la extensión ya instalada: descarga lo que haya
// caducado (peticiones condicionales, casi siempre 304), recompila y escribe en
// rules/ de cada carpeta desde la que Chrome tiene cargado TurboBLOCK. La
// extensión, al ver una huella nueva, se recarga sola.

import (
	"context"
	"errors"
	"net"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

type UpdateResult struct {
	Changed bool     `json:"changed"`
	Build   string   `json:"build,omitempty"`
	Built   string   `json:"built,omitempty"`
	Dirs    []string `json:"dirs,omitempty"`
	Error   string   `json:"error,omitempty"`
	// Stale: listas que no se han podido comprobar (sin Internet, servidor caído): se
	// sigue con las guardadas. Why dice qué ha pasado con la primera y StaleSince, de
	// cuándo es la más vieja de ellas.
	Stale      []string `json:"stale,omitempty"`
	Why        string   `json:"why,omitempty"`
	StaleSince string   `json:"staleSince,omitempty"`
}

var updateMu sync.Mutex

// extensionDirs: la copia instalada y las carpetas desde las que está cargada en
// los navegadores (p. ej. la del repositorio, en desarrollo).
func extensionDirs() []string {
	var out []string
	seen := map[string]bool{}
	for _, d := range append([]string{ExtensionDir()}, chromeExtensionPaths()...) {
		d = filepath.Clean(d)
		k := strings.ToLower(d)
		if seen[k] {
			continue
		}
		seen[k] = true
		if _, err := os.Stat(filepath.Join(d, "content", "scriptlets.js")); err == nil {
			out = append(out, d)
		}
	}
	return out
}

// plainError cuenta en llano por qué no se ha podido bajar una lista: «dial tcp: lookup
// easylist.to: no such host» no le dice nada a nadie.
func plainError(err error) string {
	var dns *net.DNSError
	var op *net.OpError
	var ne net.Error
	switch {
	case errors.As(err, &dns), errors.As(err, &op) && op.Op == "dial":
		return "no hay conexión a Internet"
	case errors.Is(err, context.DeadlineExceeded), errors.As(err, &ne) && ne.Timeout():
		return "el servidor de las listas tarda demasiado en contestar"
	case errors.Is(err, errNoList):
		return "falta descargar las listas y no se ha podido"
	}
	return err.Error()
}

func updateAll(ctx context.Context, force bool, _ string) UpdateResult {
	updateMu.Lock()
	defer updateMu.Unlock()
	dirs := extensionDirs()
	if len(dirs) == 0 {
		return UpdateResult{Error: "no encuentro la extensión instalada; vuelve a abrir TurboBLOCK.exe"}
	}
	o := CompileOptions{Fetch: FetchOptions{CacheDir: ListsDir(), Force: force}}
	var res UpdateResult
	var since time.Time
	o.Stale = func(lt ListText) {
		res.Stale = append(res.Stale, lt.Source.Title)
		if res.Why == "" {
			res.Why = plainError(lt.Stale)
		}
		if since.IsZero() || lt.Fetched.Before(since) {
			since = lt.Fetched
			res.StaleSince = since.UTC().Format("2006-01-02T15:04:05Z")
		}
	}
	for _, d := range dirs {
		meta, changed, err := compileTo(ctx, d, o)
		if err != nil {
			logf("actualizar %s: %v", d, err)
			if res.Error == "" {
				res.Error = plainError(err)
			}
			res.Stale, res.Why, res.StaleSince, since = nil, "", "", time.Time{}
			continue
		}
		// Ya descargado: el resto de carpetas solo recompilan.
		o.Fetch.Offline = true
		o.Stale = nil
		res.Build = meta.Build
		res.Built = meta.Built.Format("2006-01-02T15:04:05Z")
		if changed {
			res.Changed = true
			res.Dirs = append(res.Dirs, d)
			logf("listas actualizadas en %s (huella %s)", d, meta.Build)
		}
	}
	if res.Build != "" {
		res.Error = ""
	}
	return res
}
