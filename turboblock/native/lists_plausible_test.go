package main

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
	"testing"
)

func TestPlausibleList(t *testing.T) {
	good := "[Adblock Plus 2.0]\n! Title: Prueba\n" + strings.Repeat("||anuncio.example^\n", 500)
	if err := plausibleList(good, nil, false); err != nil {
		t.Errorf("una lista normal debería valer: %v", err)
	}
	if plausibleList("", []byte(good), true) == nil {
		t.Error("una lista vacía no debería sustituir a la buena")
	}
	if plausibleList("error code: 1015", []byte(good), true) == nil {
		t.Error("un error de CDN con 200 no debería sustituir a 500 filtros")
	}
	if plausibleList("! Title: x\n! solo comentarios\n", nil, false) == nil {
		t.Error("una lista sin filtros no vale")
	}
	if err := plausibleList("! Title: x\n!#include parte.txt\n", nil, false); err != nil {
		t.Errorf("una lista hecha de !#include sí vale: %v", err)
	}
	shrunk := strings.Repeat("||a.example^\n", 450)
	if err := plausibleList(shrunk, []byte(good), true); err != nil {
		t.Errorf("perder un 10 %% es normal: %v", err)
	}
}

// uBlock Origin estrena la lista de cada año con su cabecera y sin filtros: eso no puede
// parar la actualización de todas las demás. Una parte que tenía filtros y llega vacía es
// otra cosa: se sigue con la que había.
func TestNewPartWithoutRules(t *testing.T) {
	head := "! Title: uBlock filters (2027)\n! License: x\n! New filters from January 2027 to ->\n"
	var mu sync.Mutex
	files := map[string]string{
		"/f/filters.txt":      "! Title: x\n||uno.example^\n!#include filters-2026.txt\n!#include filters-2027.txt\n",
		"/f/filters-2026.txt": "! Title: 2026\n" + strings.Repeat("||dos.example^\n", 200),
		"/f/filters-2027.txt": head,
	}
	set := func(name, body string) { mu.Lock(); files[name] = body; mu.Unlock() }
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		if code, ok := strings.CutPrefix(files[r.URL.Path], "código "); ok {
			n, _ := strconv.Atoi(code)
			w.WriteHeader(n)
			return
		}
		w.Write([]byte(files[r.URL.Path]))
	}))
	defer srv.Close()
	o := FetchOptions{CacheDir: t.TempDir(), Force: true}
	get := func() (string, error) {
		text, _, _, err := fetchCached(context.Background(), o, "x", srv.URL+"/f/filters.txt", 0)
		return text, err
	}

	text, err := get()
	if err != nil || strings.Count(text, "||dos.example^") != 200 {
		t.Fatalf("una parte nueva sin filtros para la actualización: %v", err)
	}
	set("/f/filters-2027.txt", head+"||tres.example^\n")
	if text, err = get(); err != nil || !strings.Contains(text, "||tres.example^") {
		t.Errorf("al llegar su primer filtro no se coge: %v", err)
	}
	set("/f/filters-2026.txt", "! Title: 2026\n")
	if text, err = get(); err != nil || strings.Count(text, "||dos.example^") != 200 {
		t.Errorf("una parte que se queda vacía sustituye a la buena: %v", err)
	}

	// Sin nada en la caché: una respuesta vacía o que no es una lista sí es un error.
	for _, body := range []string{"", "! solo un comentario\n"} {
		set("/f/filters-2027.txt", body)
		o.CacheDir = t.TempDir()
		if _, err := get(); err == nil {
			t.Errorf("%q no es una lista nueva: debería fallar", body)
		}
	}
	// Una parte anunciada que aún no existe (404) no para las demás; si el servidor está
	// caído, sí: compilar sin ella quitaría reglas.
	for code, ok := range map[int]bool{http.StatusNotFound: true, http.StatusServiceUnavailable: false} {
		set("/f/filters-2027.txt", "código "+strconv.Itoa(code))
		o.CacheDir = t.TempDir()
		if text, err := get(); (err == nil) != ok || ok && strings.Count(text, "||uno.example^") != 1 {
			t.Errorf("con un %d en una parte: %v", code, err)
		}
	}
	set("/f/filters-2027.txt", head)
	// Y la lista principal sin filtros tampoco vale, aunque traiga su cabecera.
	set("/f/filters.txt", "! Title: x\n")
	o.CacheDir = t.TempDir()
	if _, err := get(); err == nil {
		t.Error("la lista principal ha llegado vacía y se da por buena")
	}
}
