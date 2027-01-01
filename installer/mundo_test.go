package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

// Las pruebas no tocan nada del PC: ni el registro, ni el menú Inicio, ni el escritorio, ni la
// papelera, ni los navegadores, ni internet. Aquí se pone uno de mentira de cada cosa.
// (La prueba completa de e2e_test.go sí instala de verdad: solo con TURBOSETUP_E2E.)
func TestMain(m *testing.M) {
	if os.Getenv("TURBOSETUP_FALSO") != "" { // se ha lanzado a sí misma como «programa abierto»
		fmt.Println("hecho")
		fmt.Fprintln(os.Stderr, "una queja")
		time.Sleep(20 * time.Second)
		return
	}
	if os.Getenv("TURBOSETUP_E2E") != "" {
		os.Exit(m.Run())
	}
	base, err := os.MkdirTemp("", "turbosetup-pruebas")
	if err != nil {
		panic(err)
	}
	for k, v := range map[string]string{"LOCALAPPDATA": "Local", "APPDATA": "Roaming", "USERPROFILE": "Casa"} {
		os.MkdirAll(filepath.Join(base, v), 0o755)
		os.Setenv(k, filepath.Join(base, v))
	}
	os.Setenv("TURBOSETUP_BASE", "http://127.0.0.1:1")
	apiGitHub = "http://127.0.0.1:1"
	startMenuDir, desktopDir = filepath.Join(base, "Inicio"), filepath.Join(base, "Escritorio")
	reg = &registroFalso{}
	no := func(que string) { panic("una prueba ha intentado " + que + " de verdad") }
	ejecuta = func(exe string, a ...string) (string, string, error) { no("lanzar " + exe); return "", "", nil }
	lanza = func(exe string, a ...string) error { no("abrir " + exe); return nil }
	creaAcceso = func(lnk, _, _ string) error { no("crear " + lnk); return nil }
	avisoWindows = func(_, t string, _ uint32) { no("avisar: " + t) }
	preguntaWindows = func(_, t string) bool { no("preguntar: " + t); return false }
	aPapelera = func(p []string) error { no("tirar " + strings.Join(p, ", ")); return nil }
	enseñaGlobo = func(t, _ string) bool { no("enseñar un aviso: " + t); return false }
	borraLuego = func(r string) { no("borrar " + r) }
	pideCierre = func(ventana) error { no("cerrar una ventana"); return nil }
	ventanasTurbo = func() []ventana { return nil }
	hayProceso = func(string) bool { return false }
	otherSetupRunning = func() bool { return false }
	navegadoresPC = func() []navegador { return nil }
	sePuedeAvisar = func() bool { return true }
	esperaAlEntrar, esperaReintento, ritmoVentanas = 0, 0, time.Millisecond
	esperaProceso = func(uint32, time.Duration) {}
	n := m.Run()
	os.RemoveAll(base)
	os.Exit(n)
}

func nadie(Progreso) {}

// ---------- un registro en memoria ----------

type registroFalso struct {
	mu     sync.Mutex
	claves map[string]map[string]any
	falla  error // al escribir
	noLee  error // al mirar qué hay
}

func (r *registroFalso) k(ruta string) string { return strings.ToLower(strings.TrimSuffix(ruta, `\`)) }

func (r *registroFalso) Claves(ruta string) ([]string, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.noLee != nil {
		return nil, r.noLee
	}
	var out []string
	hay := false
	for c := range r.claves {
		if c == r.k(ruta) {
			hay = true
		}
		if resto, ok := strings.CutPrefix(c, r.k(ruta)+`\`); ok {
			hay = true
			if n, _, _ := strings.Cut(resto, `\`); true {
				if n = strings.Replace(n, "turbo.", "Turbo.", 1); !contiene(out, n) {
					out = append(out, n)
				}
			}
		}
	}
	if !hay {
		return nil, os.ErrNotExist
	}
	sort.Strings(out)
	return out, nil
}

func (r *registroFalso) valor(ruta, nombre string) any {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.claves[r.k(ruta)][nombre]
}
func (r *registroFalso) Texto(ruta, nombre string) string {
	s, _ := r.valor(ruta, nombre).(string)
	return s
}
func (r *registroFalso) Bytes(ruta, nombre string) []byte {
	b, _ := r.valor(ruta, nombre).([]byte)
	return b
}
func (r *registroFalso) Pon(ruta, nombre string, v any) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.falla != nil {
		return r.falla
	}
	if r.claves == nil {
		r.claves = map[string]map[string]any{}
	}
	if r.claves[r.k(ruta)] == nil {
		r.claves[r.k(ruta)] = map[string]any{}
	}
	r.claves[r.k(ruta)][nombre] = v
	return nil
}
func (r *registroFalso) Quita(ruta, nombre string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	delete(r.claves[r.k(ruta)], nombre)
}
func (r *registroFalso) Borra(ruta string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	for c := range r.claves {
		if c == r.k(ruta) || strings.HasPrefix(c, r.k(ruta)+`\`) {
			delete(r.claves, c)
		}
	}
}

// ---------- un PC de mentira ----------

type mundo struct {
	t        *testing.T
	base     string
	reg      *registroFalso
	app      *App
	man      Manifest
	exes     map[string][]byte // por ruta en el servidor
	pedidos  []string          // «ruta» o «ruta bytes=…»
	sinRed   atomic.Bool
	portal   atomic.Bool // el wifi de un hotel
	lento    atomic.Bool // no contesta hasta que se corta
	corta    int         // bytes que manda antes de cortar (0 = no corta)
	cortes   int         // cuántas veces
	mu       sync.Mutex
	hechos   []string // lo lanzado: «ejecuta TurboDL.exe setup», «abre TurboCUT.exe»…
	ventanas []ventana
	eventos  []string
	fases    []string
	// setup: lo que contesta cada instalador.
	setup func(exe, orden string) (string, string, error)
	// cierra: qué pasa al pedirle a una ventana que se cierre (por defecto, se cierra).
	cierra func(ventana) error
}

func huella(b []byte) string { h := sha256.Sum256(b); return hex.EncodeToString(h[:]) }

func (m *mundo) asset(nombre, v string) Asset {
	a := Asset{Version: v, Asset: nombre + ".exe", Release: strings.ToLower(nombre) + "-v" + v}
	b := bytes.Repeat([]byte(nombre+" "+v+". "), 3000)
	a.Size, a.SHA256 = int64(len(b)), huella(b)
	m.exes["/"+a.Release+"/"+a.Asset] = b
	return a
}

func nuevoMundo(t *testing.T) *mundo {
	t.Helper()
	m := &mundo{t: t, base: t.TempDir(), reg: &registroFalso{}, exes: map[string][]byte{}}
	for k, v := range map[string]string{"LOCALAPPDATA": "Local", "APPDATA": "Roaming", "USERPROFILE": "Casa"} {
		os.MkdirAll(filepath.Join(m.base, v), 0o755)
		t.Setenv(k, filepath.Join(m.base, v))
	}
	cambia(t, &startMenuDir, filepath.Join(m.base, "Inicio"))
	cambia(t, &desktopDir, filepath.Join(m.base, "Escritorio"))
	os.MkdirAll(startMenuDir, 0o755)
	os.MkdirAll(desktopDir, 0o755)
	cambia[Registro](t, &reg, m.reg)
	m.reg.Pon(uninstallKey+"Otro programa", "DisplayName", "Otro") // en un Windows de verdad siempre hay algo

	apunta := func(s string) { m.mu.Lock(); m.hechos = append(m.hechos, s); m.mu.Unlock() }
	cambia(t, &ejecuta, func(exe string, a ...string) (string, string, error) {
		apunta("ejecuta " + filepath.Base(exe) + " " + strings.Join(a, " "))
		if m.setup != nil && len(a) > 0 {
			return m.setup(filepath.Base(exe), a[0])
		}
		return "", "", nil
	})
	cambia(t, &lanza, func(exe string, a ...string) error {
		apunta(strings.TrimSpace("abre " + filepath.Base(exe) + " " + strings.Join(a, " ")))
		return nil
	})
	cambia(t, &creaAcceso, func(lnk, destino, _ string) error { return os.WriteFile(lnk, []byte(destino), 0o644) })
	cambia(t, &borraLuego, func(r string) { apunta("borra " + filepath.Base(r)); os.RemoveAll(r) })
	cambia(t, &ventanasTurbo, func() []ventana { m.mu.Lock(); defer m.mu.Unlock(); return append([]ventana(nil), m.ventanas...) })
	cambia(t, &pideCierre, func(v ventana) error {
		apunta("pide cerrar " + filepath.Base(v.Exe))
		if m.cierra != nil {
			return m.cierra(v)
		}
		m.cierraVentana(v.Mango)
		return nil
	})
	m.app = NewApp()
	m.app.emite = func(ev string, d any) {
		m.mu.Lock()
		defer m.mu.Unlock()
		if ev == "progress" {
			if f, _ := d.(map[string]any)["fase"].(string); f != "" && (len(m.fases) == 0 || m.fases[len(m.fases)-1] != f) {
				m.fases = append(m.fases, f)
			}
			return
		}
		m.eventos = append(m.eventos, ev)
	}
	m.app.sale = func() { apunta("sale") }

	m.man = Manifest{Setup: m.asset("TurboSETUP", "1.0.0"), Tools: []Tool{
		{ID: "turbosend", Name: "TurboSEND", Kind: "app", Asset: m.asset("TurboSEND", "2.0.0"), Summary: "Envía", Dir: "turbosend"},
		{ID: "turbocut", Name: "TurboCUT", Kind: "app", Asset: m.asset("TurboCUT", "1.0.0"), Summary: "Analiza", Dir: "turbocut"},
		{ID: "turbodl", Name: "TurboDL", Kind: "setup", Asset: m.asset("TurboDL", "1.0.0"), Dir: "turbodl"},
		{ID: "turbovault", Name: "TurboVAULT", Kind: "setup", Open: true, Asset: m.asset("TurboVAULT", "1.0.0"), Summary: "Contraseñas", Dir: "turbovault"},
		{ID: "turbocam", Name: "TurboCAM", Kind: "setup", Open: true, Asset: m.asset("TurboCAM", "1.0.0"), Dir: "turbocam"},
		{ID: "turbomon", Name: "TurboMON", Kind: "setup", Open: true, Asset: m.asset("TurboMON", "1.0.0"), Dir: "turbomon"},
	}}
	srv := httptest.NewServer(http.HandlerFunc(m.sirve))
	t.Cleanup(srv.Close)
	t.Setenv("TURBOSETUP_BASE", srv.URL)
	cambia(t, &apiGitHub, srv.URL+"/api")
	cambia(t, &esperasReconexion, []time.Duration{time.Millisecond, time.Millisecond})
	return m
}

// cambia pone otro valor mientras dura la prueba.
func cambia[T any](t *testing.T, donde *T, valor T) {
	antes := *donde
	*donde = valor
	t.Cleanup(func() { *donde = antes })
}

func (m *mundo) sirve(w http.ResponseWriter, r *http.Request) {
	m.mu.Lock()
	m.pedidos = append(m.pedidos, strings.TrimSpace(r.URL.Path+" "+r.Header.Get("Range")))
	m.mu.Unlock()
	if m.sinRed.Load() {
		panic(http.ErrAbortHandler)
	}
	if m.lento.Load() {
		<-r.Context().Done()
		return
	}
	if m.portal.Load() {
		fmt.Fprint(w, "<html><body>Bienvenido al hotel</body></html>")
		return
	}
	if strings.HasSuffix(r.URL.Path, "manifest.json") {
		m.mu.Lock()
		defer m.mu.Unlock()
		json.NewEncoder(w).Encode(m.man)
		return
	}
	b, ok := m.exes[r.URL.Path]
	if !ok {
		http.NotFound(w, r)
		return
	}
	m.mu.Lock()
	corta := m.corta > 0 && m.cortes > 0
	if corta {
		m.cortes--
	}
	m.mu.Unlock()
	if !corta {
		http.ServeContent(w, r, "x.exe", time.Time{}, bytes.NewReader(b))
		return
	}
	desde := 0
	if s := r.Header.Get("Range"); s != "" {
		fmt.Sscanf(s, "bytes=%d-", &desde)
		w.Header().Set("Content-Range", fmt.Sprintf("bytes %d-%d/%d", desde, len(b)-1, len(b)))
		w.Header().Set("Content-Length", fmt.Sprint(len(b)-desde))
		w.WriteHeader(http.StatusPartialContent)
	} else {
		w.Header().Set("Content-Length", fmt.Sprint(len(b)))
	}
	w.Write(b[desde:min(desde+m.corta, len(b))])
	w.(http.Flusher).Flush()
	panic(http.ErrAbortHandler)
}

func (m *mundo) saca(id, v string) { // publica otra versión
	for i := range m.man.Tools {
		if t := &m.man.Tools[i]; t.ID == id {
			antes := t.Asset
			antes.Novedades = nil
			t.Asset = m.asset(t.Name, v)
			t.Anterior = &antes
		}
	}
}

func (m *mundo) instala(id string) *InstallResult {
	m.t.Helper()
	r, err := m.app.Install(id, true, "")
	if err != nil {
		m.t.Fatalf("instalar %s: %v", id, err)
	}
	if r.Cancelled || r.Offline {
		m.t.Fatalf("instalar %s: %+v", id, r)
	}
	return r
}

func (m *mundo) exe(id string) string { return entradas()[id].Exe }

func (m *mundo) abre(id string) ventana {
	v := ventana{Mango: uintptr(len(m.ventanas) + 1), PID: 1, Exe: m.exe(id)}
	m.mu.Lock()
	m.ventanas = append(m.ventanas, v)
	m.mu.Unlock()
	return v
}

func (m *mundo) cierraVentana(h uintptr) {
	m.mu.Lock()
	defer m.mu.Unlock()
	for i, v := range m.ventanas {
		if v.Mango == h {
			m.ventanas = append(m.ventanas[:i:i], m.ventanas[i+1:]...)
			return
		}
	}
}

func (m *mundo) ficha(id string) ToolView {
	m.t.Helper()
	return m.fichaDe(m.app.Catalog(), id)
}

func (m *mundo) fichaDe(v *CatalogView, id string) ToolView {
	m.t.Helper()
	for _, t := range v.Tools {
		if t.ID == id {
			return t
		}
	}
	m.t.Fatalf("%s no está en la lista", id)
	return ToolView{}
}

func (m *mundo) hizo() string {
	m.mu.Lock()
	defer m.mu.Unlock()
	s := strings.Join(m.hechos, " · ")
	m.hechos = nil
	return s
}

func (m *mundo) escribe(ruta, texto string) string {
	m.t.Helper()
	p := filepath.Join(m.base, filepath.FromSlash(ruta))
	os.MkdirAll(filepath.Dir(p), 0o755)
	if err := os.WriteFile(p, []byte(texto), 0o644); err != nil {
		m.t.Fatal(err)
	}
	return p
}

func existe(p string) bool { _, err := os.Stat(p); return !errors.Is(err, os.ErrNotExist) }

func (m *mundo) igual(tengo, quiero any, que string) {
	m.t.Helper()
	if a, b := fmt.Sprintf("%v", tengo), fmt.Sprintf("%v", quiero); a != b {
		m.t.Errorf("%s: sale %q y se esperaba %q", que, a, b)
	}
}
