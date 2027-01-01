package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func nombres(t *testing.T, dir string) string {
	t.Helper()
	l, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	var out []string
	for _, f := range l {
		out = append(out, f.Name())
	}
	return strings.Join(out, " ")
}

// El mismo enlace dos veces a la vez: cada una en su archivo, las dos enteras.
func TestSameURLTwice(t *testing.T) {
	srv := newTestServer(4 << 20)
	srv.rate = 2 << 20
	url, dir := srv.listen(t), t.TempDir()
	var wg sync.WaitGroup
	start := func() {
		defer wg.Done()
		p, err, _ := run(t, Request{URL: url, Dir: dir, Connections: 2}, nil)
		if err != nil {
			t.Error(err)
			return
		}
		if fileHash(t, p) != srv.hash(1) {
			t.Errorf("%s no es igual", p)
		}
	}
	wg.Add(2)
	go start()
	time.Sleep(400 * time.Millisecond) // la primera ya ha guardado su estado
	go start()
	wg.Wait()
	if l := nombres(t, dir); l != "prueba (1).bin prueba.bin" {
		t.Errorf("carpeta: %s", l)
	}
}

// Una que no se puede bajar por partes, pausada: al seguir empieza de cero, con su nombre y
// sin dejar lo anterior.
func TestPauseNoRange(t *testing.T) {
	srv := newTestServer(2 << 20)
	srv.noRange, srv.rate = true, 1<<20
	u, dir := srv.listen(t), t.TempDir()
	d := NewDownload(Request{URL: u, Dir: dir})
	var part string
	d.OnInfo = func(i Info) { part = i.PartPath }
	go func() { time.Sleep(300 * time.Millisecond); d.Pause() }()
	if _, err := d.Run(context.Background()); !errors.Is(err, ErrPaused) {
		t.Fatalf("debería quedar en pausa: %v", err)
	}
	srv.rate = 0
	p, err, _ := run(t, Request{URL: u, Dir: dir, Filename: "prueba.bin", PartPath: part}, nil)
	if err != nil {
		t.Fatal(err)
	}
	if fileHash(t, p) != srv.hash(1) || nombres(t, dir) != "prueba.bin" {
		t.Errorf("queda %s", nombres(t, dir))
	}
}

// El servidor pide esperar en el primer contacto.
func TestBusyAtStart(t *testing.T) {
	srv := newTestServer(1 << 20)
	srv.busyUntil.Store(time.Now().Add(1500 * time.Millisecond).UnixNano())
	var mu sync.Mutex
	var avisos []string
	p, err, _ := run(t, Request{URL: srv.listen(t), Dir: t.TempDir()}, func(d *Download) {
		d.OnNotice = func(s string) { mu.Lock(); avisos = append(avisos, s); mu.Unlock() }
	})
	if err != nil {
		t.Fatal(err)
	}
	if fileHash(t, p) != srv.hash(1) {
		t.Error("no es igual")
	}
	mu.Lock()
	defer mu.Unlock()
	if len(avisos) != 2 || !strings.Contains(avisos[0], "esperar") || avisos[1] != "" {
		t.Errorf("avisos: %q", avisos)
	}
}

// Si pide esperar una hora, no se queda colgada: lo dice.
func TestBusyTooLong(t *testing.T) {
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Retry-After", "3600")
		w.WriteHeader(503)
	}))
	defer s.Close()
	_, err, _ := run(t, Request{URL: s.URL + "/x.bin", Dir: t.TempDir()}, nil)
	if err == nil || !strings.Contains(errorText(err), "pide esperar (503)") {
		t.Errorf("sale %v", err)
	}
}

// Acepta partes pero no dice cuánto pesa, y un archivo vacío (que contesta 416 al pedir una
// parte): se bajan enteros con una conexión.
func TestUnknownTotal(t *testing.T) {
	var con atomic.Int32
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		vacio := strings.HasPrefix(r.URL.Path, "/vacio")
		if r.Header.Get("Range") == "" {
			if !vacio {
				io.WriteString(w, "contenido entero")
			}
			return
		}
		con.Add(1)
		if vacio {
			w.Header().Set("Content-Range", "bytes */0")
			w.WriteHeader(416)
			return
		}
		w.Header().Set("Content-Range", "bytes 0-3/*")
		w.WriteHeader(206)
		io.WriteString(w, "cont")
	}))
	defer s.Close()
	for ruta, quiere := range map[string]string{"/raro.txt": "contenido entero", "/vacio.txt": ""} {
		dir := t.TempDir()
		p, err, _ := run(t, Request{URL: s.URL + ruta, Dir: dir}, nil)
		if err != nil {
			t.Errorf("%s: %v", ruta, err)
			continue
		}
		b, _ := os.ReadFile(p)
		if string(b) != quiere || strings.Contains(nombres(t, dir), " ") {
			t.Errorf("%s: sale %q; carpeta: %s", ruta, b, nombres(t, dir))
		}
	}
	if con.Load() != 2 {
		t.Errorf("peticiones por partes: %d", con.Load())
	}
}

// Los «.turbodl.json» sin su descarga se quitan; lo demás no se toca.
func TestCleanOrphans(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "con [corchetes]")
	os.MkdirAll(dir, 0o755)
	pon := func(nombre, texto string, vieja bool) {
		p := filepath.Join(dir, nombre)
		os.WriteFile(p, []byte(texto), 0o644)
		if vieja {
			hace := time.Now().Add(-time.Hour)
			os.Chtimes(p, hace, hace)
		}
	}
	st := func(nombre string) string {
		return `{"version":1,"url":"http://x/` + nombre + `","finalPath":` + strconv.Quote(filepath.Join(dir, nombre)) + `}`
	}
	pon("suelto.zip"+stateExt, st("suelto.zip"), true)
	pon("reciente.zip"+stateExt, st("reciente.zip"), false)
	pon("amedias.zip"+stateExt, st("amedias.zip"), true)
	pon("amedias.zip"+partExt, "xx", true)
	pon("ajeno"+stateExt, `{"notas":"mías"}`, true)
	cleanOrphans(dir)
	if l := nombres(t, dir); l != "ajeno.turbodl.json amedias.zip.turbodl amedias.zip.turbodl.json reciente.zip.turbodl.json" {
		t.Errorf("queda: %s", l)
	}
	libre := func(string) bool { return true }
	if p := findResumable(dir, "http://x/amedias.zip", libre); filepath.Base(p) != "amedias.zip"+partExt {
		t.Errorf("no encuentra la que está a medias: %q", p)
	}
	if p := findResumable(dir, "http://x/amedias.zip", func(string) bool { return false }); p != "" {
		t.Errorf("coge una que está usando otra: %q", p)
	}
}

func TestErrorText(t *testing.T) {
	u := "http://web.example/peli.mkv?clave=secreta"
	casos := map[string]error{
		"No hay conexión con el servidor":           &url.Error{Op: "Get", URL: u, Err: &net.OpError{Op: "dial", Net: "tcp", Err: errors.New("connectex: refused")}},
		"No se encuentra el servidor":               &url.Error{Op: "Get", URL: u, Err: &net.OpError{Op: "dial", Err: &net.DNSError{Err: "no such host", Name: "web.example"}}},
		"El servidor ha cortado la conexión":        &url.Error{Op: "Get", URL: u, Err: io.ErrUnexpectedEOF},
		"El servidor está saturado":                 &HTTPError{Status: 429},
		"El servidor respondió 500.":                &HTTPError{Status: 500},
		"Windows no deja guardar en esa carpeta":    &fs.PathError{Op: "open", Path: `C:\x`, Err: fs.ErrPermission},
		"No se ha podido guardar el archivo":        fmt.Errorf("no se pudo renombrar: %w", &os.LinkError{Op: "rename", Old: "a", New: "b", Err: errors.New("busy")}),
		"No hay espacio suficiente: hacen falta 1.": errors.New("no hay espacio suficiente: hacen falta 1"),
	}
	for quiere, err := range casos {
		s := errorText(err)
		if !strings.HasPrefix(s, quiere) || strings.Contains(s, "secreta") || strings.Contains(s, "://") {
			t.Errorf("%v → %q", err, s)
		}
		if strings.Contains(logText(err), "secreta") {
			t.Errorf("el registro guarda la clave: %s", logText(err))
		}
	}
}

func TestFilenameFrom(t *testing.T) {
	for enlace, quiere := range map[string]string{
		"http://x/espa%F1a.zip":     "españa.zip",
		"http://x/espa%C3%B1a.zip":  "españa.zip",
		"http://x/al%20100%25.zip":  "al 100%.zip",
		"http://x/":                 "descarga",
		"http://x/a/b.zip?c=/d.zip": "b.zip",
	} {
		if n := filenameFrom(&http.Response{Header: http.Header{}}, enlace); n != quiere {
			t.Errorf("%s → %q", enlace, n)
		}
	}
}
