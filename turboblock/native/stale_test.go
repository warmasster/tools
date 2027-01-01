package main

import (
	"context"
	"errors"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// swapCategories deja solo unas listas mientras dura una prueba.
func swapCategories(t *testing.T, c ...Category) {
	old := categories
	categories = c
	t.Cleanup(func() { categories = old })
}

// Sin Internet se sigue con las listas guardadas, pero hay que decirlo: contestar «al día»
// con listas de hace un mes es mentira.
func TestListasSinComprobar(t *testing.T) {
	up := true
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !up {
			w.WriteHeader(http.StatusServiceUnavailable)
			return
		}
		w.Write([]byte("! Title: x\n||anuncio.example^\n"))
	}))
	defer srv.Close()
	swapCategories(t, Category{ID: "ads", Sources: []Source{{ID: "una", Title: "Lista Una", URL: srv.URL + "/una.txt"}}})
	o := FetchOptions{CacheDir: t.TempDir(), Force: true}
	get := func() *ListText {
		t.Helper()
		lists, _, err := fetchAll(context.Background(), o, t.TempDir())
		if err != nil {
			t.Fatal(err)
		}
		return lists["una"]
	}
	if lt := get(); lt.Stale != nil {
		t.Fatalf("recién bajada no puede estar sin comprobar: %v", lt.Stale)
	}
	up = false
	lt := get()
	if lt.Stale == nil || !strings.Contains(lt.Stale.Error(), "503") || !strings.Contains(lt.Text, "anuncio.example") {
		t.Errorf("con el servidor caído: se sigue con la guardada y se dice por qué: %v", lt.Stale)
	}
	srv.Close()
	if lt = get(); lt.Stale == nil || plainError(lt.Stale) != "no hay conexión a Internet" {
		t.Errorf("sin red: %v", lt.Stale)
	}
	// Y sin haberla bajado nunca, no hay nada con lo que seguir.
	o.CacheDir = t.TempDir()
	if _, _, err := fetchAll(context.Background(), o, t.TempDir()); err == nil {
		t.Error("sin lista guardada tiene que fallar")
	}
}

// Una lista añadida al catálogo que aún no se ha podido bajar no puede parar las demás.
func TestListaOpcional(t *testing.T) {
	ready := false
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/nueva.txt" && !ready {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		w.Write([]byte("! Title: x\n||" + strings.TrimSuffix(r.URL.Path[1:], ".txt") + ".example^\n"))
	}))
	defer srv.Close()
	swapCategories(t, Category{ID: "cookies", Sources: []Source{
		{ID: "vieja", Title: "Vieja", URL: srv.URL + "/vieja.txt"},
		{ID: "nueva", Title: "Nueva", URL: srv.URL + "/nueva.txt", Optional: true},
	}})
	o := FetchOptions{CacheDir: t.TempDir(), Force: true}
	lists, _, err := fetchAll(context.Background(), o, t.TempDir())
	if err != nil || lists["vieja"] == nil || lists["nueva"] != nil {
		t.Fatalf("tenía que seguir con la vieja: %v %v", lists, err)
	}
	if _, err := compileLists(lists, lib(t)); err != nil {
		t.Errorf("con una lista de menos no compila: %v", err)
	}
	ready = true
	if lists, _, err = fetchAll(context.Background(), o, t.TempDir()); err != nil || lists["nueva"] == nil {
		t.Errorf("cuando ya está, se coge: %v", err)
	}
	// Cancelar no es «la lista no está».
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	o.CacheDir = t.TempDir()
	if _, _, err := fetchAll(ctx, o, t.TempDir()); err == nil {
		t.Error("cancelado tiene que dar error")
	}
}

func TestErroresEnLlano(t *testing.T) {
	for want, err := range map[string]error{
		"no hay conexión a Internet":                             &net.OpError{Op: "dial", Err: errors.New("connectex: ...")},
		"el servidor de las listas tarda demasiado en contestar": context.DeadlineExceeded,
		"falta descargar las listas y no se ha podido":           errNoList,
		"el servidor respondió 503":                              errors.New("el servidor respondió 503"),
	} {
		if got := plainError(err); got != want {
			t.Errorf("%v: %q", err, got)
		}
	}
}

// La lista de cookies contesta que no por ti. La muestra lleva las mismas formas que usa
// la de uBlock Origin, escritas a mano.
func TestCookiesRechazar(t *testing.T) {
	c := categoryByID("cookies")
	var src Source
	for _, s := range c.Sources {
		if s.ID == "ubo-cookies" {
			src = s
		}
	}
	if !src.Trusted || !src.Optional {
		t.Fatalf("la lista tiene que ser de confianza (para pulsar) y opcional: %+v", src)
	}
	text := strings.Join([]string{
		`web.example##+js(trusted-click-element, #aviso .rechazar)`,
		`web.example##+js(trusted-click-element, 'button.ajustes, button.guardar', , 500)`,
		`otra.example##+js(trusted-click-element, caja-cookies >>> button.no, !cookie:respuesta, 300)`,
		`tercera.example##+js(set-cookie, cookies_ok, no)`,
		`cuarta.example##+js(trusted-set-local-storage-item, consent, '{"ads":false}')`,
	}, "\n")
	out, err := compileLists(map[string]*ListText{src.ID: {Source: src, Text: text}}, lib(t))
	if err != nil {
		t.Fatal(err)
	}
	js := ""
	for n, raw := range out.Files {
		if strings.HasPrefix(n, "cookies.sl") {
			js += string(raw)
		}
	}
	for _, want := range []string{
		`["trusted-click-element","#aviso .rechazar"]`,
		`["trusted-click-element","button.ajustes, button.guardar","","500"]`,
		`["trusted-click-element","caja-cookies >>> button.no","!cookie:respuesta","300"]`,
		`["set-cookie","cookies_ok","no"]`, `"trusted-set-local-storage-item","consent"`,
		`R['trusted-click-element']`,
	} {
		if !strings.Contains(js, want) {
			t.Errorf("falta %s", want)
		}
	}
}

// Una expresión regular no se puede pasar a minúsculas: \W es justo lo contrario que \w.
func TestRegexConMayusculas(t *testing.T) {
	r := rules(t, compileText(t, "ads", `/ads\Wbanner\D+\S/$image`+"\n"), "ads")
	if len(r) != 1 || r[0].Condition.RegexFilter != `ads\Wbanner\D+\S` {
		t.Errorf("la regex ha cambiado: %+v", r)
	}
}

// Los rastreadores van un punto por debajo de los anuncios: así «Esta web se ve mal» puede
// dejarlos pasar en una web sin abrir también los anuncios.
func TestPrioridadRastreadores(t *testing.T) {
	for cat, want := range map[string]int{"ads": prioBlock, "privacy": prioTracker} {
		if r := rules(t, compileText(t, cat, "||x.example^\n"), cat); len(r) != 1 || r[0].Priority != want {
			t.Errorf("%s: prioridad %+v, y tenía que ser %d", cat, r, want)
		}
	}
	if prioTracker >= prioBlock {
		t.Error("los rastreadores tienen que ir por debajo")
	}
}

// La caché de una versión anterior (sin nada nuevo dentro) se sigue leyendo.
func TestCacheDeAntes(t *testing.T) {
	dir := t.TempDir()
	os.WriteFile(filepath.Join(dir, "una.txt"), []byte("||a.example^\n"), 0o644)
	os.WriteFile(filepath.Join(dir, "una.json"), []byte(`{"url":"http://127.0.0.1:1/una.txt","fetched":"`+time.Now().Add(-time.Hour).UTC().Format(time.RFC3339)+`","expiresHours":96}`), 0o644)
	swapCategories(t, Category{ID: "ads", Sources: []Source{{ID: "una", Title: "Una", URL: "http://127.0.0.1:1/una.txt"}}})
	lists, _, err := fetchAll(context.Background(), FetchOptions{CacheDir: dir}, dir)
	if err != nil || lists["una"].Stale != nil || lists["una"].Text != "||a.example^\n" {
		t.Errorf("no la lee: %+v %v", lists["una"], err)
	}
}
