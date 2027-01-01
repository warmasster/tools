package main

import (
	"bytes"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"image"
	"image/color"
	"image/png"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"golang.org/x/sys/windows"

	"turbomon/internal/fps"
	"turbomon/internal/lab"
	"turbomon/internal/sensors"
	"turbomon/internal/stutter"
)

// datosDe pone los datos guardados por una versión anterior en una carpeta temporal.
func datosDe(t *testing.T, v string) {
	t.Helper()
	tempData(t)
	olvidaMemoria(t)
	l, _ := os.ReadDir(filepath.Join("testdata", v))
	if len(l) == 0 {
		t.Fatalf("no hay muestra de la %s", v)
	}
	for _, f := range l {
		b, err := os.ReadFile(filepath.Join("testdata", v, f.Name()))
		if err != nil {
			t.Fatal(err)
		}
		os.WriteFile(filepath.Join(dataDir(), f.Name()), b, 0o600)
	}
}

// olvidaMemoria hace que ajustes y perfiles se vuelvan a leer del disco.
func olvidaMemoria(t *testing.T) {
	t.Helper()
	limpia := func() {
		setMu.Lock()
		set = nil
		setMu.Unlock()
		profMu.Lock()
		profiles = nil
		profMu.Unlock()
	}
	limpia()
	t.Cleanup(limpia)
}

func agentePrueba() *Agent {
	a := &Agent{procs: map[uint32]procInfo{}, net: newNetState()}
	a.st = &sessionTracker{a: a}
	return a
}

// ---------- lo guardado por versiones anteriores ----------

func TestLeeLoDeAntes(t *testing.T) {
	datosDe(t, "1.0")
	s := getSettings()
	o := s.Overlay
	if !o.On || o.Corner != "bd" || o.Scale != 120 || o.Opacity != 70 || !o.Ping || o.CPUTemp || !s.TurboMode || s.TurboPrio || !s.WifiNoScan {
		t.Errorf("se pierden ajustes: %+v", s)
	}
	if o.Free || o.Combo != "Ctrl+Alt+O" || o.ModeCombo != "" || s.Summary != "mal" || s.Warn || s.Segments || s.NoStartup {
		t.Errorf("lo nuevo no viene como de serie: %+v", s)
	}
	l := readSessions(true)
	if len(l) != 2 || l[0].Game != "Carreras" || l[0].FPSAvg != 98.4 || len(l[0].Series.FPS) != 3 || l[1].Cap != 60 || l[0].Note != "" || l[0].Segments != nil {
		t.Errorf("%+v", l)
	}
	p, ok := getProfile("CARRERAS.exe")
	if !ok || !p.LockCursor || p.Priority != "high" || !p.GPUHigh || p.Kind != "" || p.Overlay != nil {
		t.Errorf("%+v", p)
	}
}

// Una nota solo cambia la nota: lo que esta versión no entienda se queda.
func TestNotaNoTocaLoDemas(t *testing.T) {
	datosDe(t, "1.0")
	f, _ := os.OpenFile(sessionsPath(), os.O_APPEND|os.O_WRONLY, 0o600)
	f.WriteString(`{"id":"x","game":"Futuro","exe":"f.exe","start":1767300000,"secs":90,"cosaNueva":{"a":[1,2]}}` + "\n" + `{"otra":"línea"}` + "\n")
	f.Close()
	if err := noteSession("x", "con DLSS"); err != nil {
		t.Fatal(err)
	}
	if r, ok := findSession("x"); !ok || r.Note != "con DLSS" {
		t.Errorf("%+v", r)
	}
	b, _ := os.ReadFile(sessionsPath())
	if !bytes.Contains(b, []byte(`"cosaNueva":{"a":[1,2]}`)) || !bytes.Contains(b, []byte(`{"otra":"línea"}`)) || len(readSessions(false)) != 3 {
		t.Errorf("se ha perdido algo:\n%s", b)
	}
	if err := noteSession("x", ""); err != nil {
		t.Fatal(err)
	}
	if b, _ := os.ReadFile(sessionsPath()); bytes.Contains(b, []byte(`"note"`)) {
		t.Error("la nota no se quita")
	}
	if noteSession("no-existe", "a") == nil {
		t.Error("dice que ha apuntado en una partida que no está")
	}
}

// «Esto no es un juego» esconde sus partidas y deja de contarlo; no borra nada.
func TestNoEsUnJuego(t *testing.T) {
	datosDe(t, "1.0")
	p, _ := getProfile("puzles.exe")
	p.Kind = notAGame
	if err := setProfile("puzles.exe", p); err != nil {
		t.Fatal(err)
	}
	if l := visibles(readSessions(false)); len(l) != 1 || l[0].Game != "Carreras" {
		t.Errorf("%+v", l)
	}
	if len(readSessions(false)) != 2 {
		t.Error("se han borrado")
	}
	p.Kind = ""
	setProfile("puzles.exe", p)
	if len(visibles(readSessions(false))) != 2 {
		t.Error("no vuelven")
	}
	p2, _ := getProfile("puzles.exe")
	if !p2.Borderless {
		t.Error("se han perdido sus otros ajustes")
	}
}

func TestLoQueDiceElUsuarioManda(t *testing.T) {
	st := fps.Stats{Presenting: true, FPS: 60}
	if !isGame(procInfo{exe: "raro.exe", forced: true}, 0, st) {
		t.Error("ha dicho que es un juego y no cuenta")
	}
	if isGame(procInfo{exe: "raro.exe", forced: true}, 0, fps.Stats{}) {
		t.Error("cuenta sin dibujar nada")
	}
	if isGame(procInfo{exe: "x.exe", inGames: true, excluded: true}, 0, st) {
		t.Error("ha dicho que no lo es y cuenta")
	}
	l := eligeAbiertos([]procInfo{{path: `C:\a\Zeta.exe`, exe: "Zeta.exe", game: "Zeta"}, {path: `C:\b\alfa.exe`, exe: "alfa.exe", game: "alfa", inGames: true},
		{path: `C:\c\zeta.exe`, exe: "zeta.exe", game: "Zeta"}, {exe: "sinruta.exe"}, {path: `C:\Windows\explorer.exe`, exe: "explorer.exe", game: "Explorador"}})
	if len(l) != 2 || l[0].Name != "alfa" || !l[0].Game || l[1].Exe != "zeta.exe" || l[1].Game {
		t.Errorf("%+v", l)
	}
	if eligeAbiertos(nil) == nil {
		t.Error("la lista vacía llega como null")
	}
}

// ---------- atajos ----------

func TestLeeCombo(t *testing.T) {
	for _, c := range []struct{ s, want string }{
		{"Ctrl+Alt+O", "Ctrl+Alt+O"}, {"Mayús+Ctrl+F9", "Ctrl+Mayús+F9"}, {"F9", "F9"}, {"Insert", "Insert"}, {"Ctrl+Num 5", "Ctrl+Num 5"}, {"Ctrl+Inicio", "Ctrl+Inicio"}, {"Alt+Mayús+3", "Alt+Mayús+3"},
		{"Supr", ""}, {"Num 5", ""}, {"Mayús+Inicio", ""}, // solas, dejarían de funcionar en todos los programas
		{"O", ""}, {"Ctrl+C", ""}, {"Alt+F4", ""}, {"F12", ""}, {"Win+O", ""}, {"", ""}, {"Ctrl+Alt+Ñ", ""}, {"Ctrl+Alt+\n", ""},
	} {
		_, vk, got, err := leeCombo(c.s)
		if got != c.want || (err == nil) != (c.want != "") || err == nil && vk == 0 {
			t.Errorf("%q: %q, %v", c.s, got, err)
		}
	}
}

func TestAtajosDeVersionesAnteriores(t *testing.T) {
	var s Settings
	json.Unmarshal([]byte(`{"overlay":{"hotkey":true,"hotkeyKey":"P","scale":100}}`), &s)
	s.normalize()
	if s.Overlay.Combo != "Ctrl+Alt+P" || s.Overlay.Key != "P" {
		t.Errorf("la letra elegida se pierde: %+v", s.Overlay)
	}
	s.Overlay.Combo, s.Overlay.ModeCombo, s.SegCombo = "F9", "F9", "F9"
	s.normalize()
	if s.Overlay.Combo != "F9" || s.Overlay.ModeCombo != "" || s.SegCombo == "F9" || s.Overlay.Key == "" {
		t.Errorf("dos atajos iguales: %+v %s", s.Overlay, s.SegCombo)
	}
	s.Overlay.Combo, s.Overlay.Key = "\n", "\n"
	s.normalize()
	if s.Overlay.Combo != "Ctrl+Alt+O" {
		t.Errorf("uno estropeado: %q", s.Overlay.Combo)
	}
}

// ---------- overlay ----------

func TestSitioDelOverlay(t *testing.T) {
	mon := rect{Left: 100, Top: 0, Right: 2020, Bottom: 1080}
	for _, c := range []struct {
		ov   ovContent
		x, y int
	}{
		{ovContent{corner: "ti"}, 110, 10}, {ovContent{corner: "td"}, 2020 - 10 - 200, 10}, {ovContent{corner: "bi"}, 110, 1080 - 10 - 90}, {ovContent{corner: "bd"}, 1810, 980},
		{ovContent{corner: "bd", free: true, x: 50, y: 0}, 110 + (1920-20-200)/2, 10}, {ovContent{free: true, x: 100, y: 100}, 1810, 980},
	} {
		if x, y := sitio(mon, 200, 90, 10, c.ov); x != c.x || y != c.y {
			t.Errorf("%+v: %d,%d y no %d,%d", c.ov, x, y, c.x, c.y)
		}
	}
	if x, y := sitio(rect{0, 0, 300, 200}, 900, 900, 10, ovContent{corner: "bd"}); x != 10 || y != 10 {
		t.Errorf("más grande que la pantalla: %d,%d", x, y)
	}
}

func TestOverlayPorJuego(t *testing.T) {
	datosDe(t, "1.0")
	gen := getSettings().Overlay
	if o, si := overlayDe(gen, "carreras.exe"); !si || o != gen {
		t.Errorf("como siempre: %+v %v", o, si)
	}
	p, _ := getProfile("carreras.exe")
	p.Overlay = &GameOverlay{Mode: "mine", OverlaySettings: OverlaySettings{FPSOnly: true, Corner: "ti", Scale: 0}}
	setProfile("carreras.exe", p)
	if o, si := overlayDe(gen, "Carreras.exe"); !si || !o.FPSOnly || o.Corner != "ti" || !o.On || o.Scale != 120 || o.Opacity != 70 {
		t.Errorf("a mi manera: %+v %v", o, si)
	}
	p.Overlay.Mode = "never"
	setProfile("carreras.exe", p)
	if _, si := overlayDe(gen, "carreras.exe"); si {
		t.Error("nunca, y sale")
	}
	// Lo que se guarda y se vuelve a leer es lo mismo.
	olvidaMemoria(t)
	if q, _ := getProfile("carreras.exe"); q.Overlay == nil || q.Overlay.Mode != "never" || !q.Overlay.FPSOnly {
		t.Errorf("%+v", q.Overlay)
	}
}

// Una línea suelta sale aunque el overlay esté quitado, y en el sitio de siempre.
func TestNotaEnElOverlay(t *testing.T) {
	n := notaOv{text: "Hola", color: colMid}
	c := ponNota(ovContent{}, OverlaySettings{Corner: "bd", Scale: 100, Opacity: 80}, 7, n)
	if !c.show || c.corner != "bd" || c.opacity != 80 || len(c.lines) != 1 || c.lines[0].segs[0].text != "Hola" {
		t.Errorf("%+v", c)
	}
	if c := ponNota(ovContent{}, OverlaySettings{}, 7, notaOv{}); c.show {
		t.Error("sin nada que decir, sale igual")
	}
}

// ---------- avisos dentro del juego ----------

func TestAvisosEnElJuego(t *testing.T) {
	mal := &sensors.Snapshot{Full: true, DiskBusy: 95}
	mal.GPUs = []sensors.GPU{{Temp: 90, VRAMUsed: 8 << 30}}
	mal.GPUs[0].VRAM, mal.GPUs[0].Dedicated = 8<<30, true
	ctx := stutter.Context{Limited: true, Procs: []stutter.Proc{{Name: "copias.exe", ReadMB: 120}}}
	cuenta := func(s Settings, snap *sensors.Snapshot, ctx stutter.Context, segs int) (l []string) {
		v := vigia{}
		for i := 0; i < segs; i++ {
			if x := v.mira(s, snap, ctx); x != "" {
				l = append(l, x)
			}
		}
		return l
	}
	s := defaultSettings()
	if l := cuenta(s, mal, ctx, 300); len(l) != 0 {
		t.Errorf("vienen encendidos: %v", l)
	}
	s.Warn = true
	if l := cuenta(s, mal, ctx, 300); len(l) != 4 { // uno por causa, y ni uno más en toda la partida
		t.Errorf("%d avisos: %v", len(l), l)
	}
	if l := cuenta(s, mal, ctx, avisoSegs-1); len(l) != 0 {
		t.Errorf("avisa de un momento suelto: %v", l)
	}
	s.WarnVRAM, s.WarnTemp, s.WarnCPU = false, false, false
	if l := cuenta(s, mal, ctx, 300); len(l) != 1 || !strings.Contains(l[0], "copias") {
		t.Errorf("solo el del disco: %v", l)
	}
	bien := &sensors.Snapshot{Full: true}
	bien.GPUs = []sensors.GPU{{Temp: 70, VRAMUsed: 4 << 30}}
	bien.GPUs[0].VRAM, bien.GPUs[0].Dedicated = 8<<30, true
	if l := cuenta(s, bien, stutter.Context{}, 300); len(l) != 0 {
		t.Errorf("todo va bien y avisa: %v", l)
	}
}

// ---------- resumen al cerrar ----------

func TestResumen(t *testing.T) {
	base := SessionRecord{ID: "n", Game: "Carreras", Exe: "c.exe", Secs: 4310, FPSAvg: 120, Limit: "gpu"}
	otra := func(id string, f float64) SessionRecord {
		return SessionRecord{ID: id, Exe: "c.exe", Secs: 1000, FPSAvg: f}
	}
	antes := []SessionRecord{base, otra("a", 100), otra("b", 98), otra("c", 102), {ID: "d", Exe: "otro.exe", Secs: 999, FPSAvg: 10}, {ID: "e", Exe: "c.exe", Secs: 60, FPSAvg: 1}}
	ti, tx, mal := resumen(base, antes)
	if ti != "Carreras, 1 h 11 min" || tx != "120 FPS, un 20 % mejor que las últimas veces. Limita la gráfica." || mal {
		t.Errorf("%q %q %v", ti, tx, mal)
	}
	if _, tx, mal := resumen(base, nil); mal || strings.Contains(tx, "veces") {
		t.Errorf("la primera partida: %q %v", tx, mal)
	}
	if _, tx, _ := resumen(base, antes[:2]); !strings.Contains(tx, "20 % mejor que la última vez.") {
		t.Errorf("con una sola de antes: %q", tx)
	}
	peor := base
	peor.FPSAvg = 70
	if _, tx, mal := resumen(peor, antes); !mal || !strings.Contains(tx, "30 % peor") {
		t.Errorf("%q %v", tx, mal)
	}
	peor.Limit = "cap" // con un límite puesto, menos FPS no es que vaya mal
	if _, tx, mal := resumen(peor, antes); mal {
		t.Errorf("%q", tx)
	}
	malas := base
	malas.Stutter = &stutter.Report{Secs: 900, PerMin: 3.4, Suspects: []stutter.Suspect{{Kind: "proc", Name: "copias.exe"}}}
	malas.GPUTemp.Max, malas.Throttle, malas.OnIGPU = 91, 40, true
	if _, tx, mal := resumen(malas, antes); !mal || strings.Count(tx, ". ") > 2 || len(tx) > 230 {
		t.Errorf("no cabe en un aviso: %q", tx)
	}
}

// ---------- tramos ----------

func TestTramos(t *testing.T) {
	tempData(t)
	a := agentePrueba()
	a.marcaTramo()
	if n := a.notaAhora(); !strings.Contains(n.text, "abre un juego") || !n.pedida {
		t.Errorf("sin juego: %+v", n)
	}
	c := &liveSession{secs: 100, stut: stutter.New(fps.Freq(), fps.Now())}
	a.st.cur = c
	a.marcaTramo()
	if c.tramo == nil {
		t.Fatal("no empieza")
	}
	seg := make([]float32, 50) // 50 fotogramas de 20 ms: un segundo a 50 FPS
	for i := range seg {
		seg[i] = 20
	}
	for i := 0; i < 21; i++ { // el primero es de antes de pulsar la tecla
		c.tramo.suma(seg, nil)
	}
	if n := a.notaOverlay(); !strings.Contains(n.text, "0:20") && n.text == "" {
		t.Errorf("mientras mide: %+v", n)
	}
	a.marcaTramo()
	if len(c.tramos) != 1 || c.tramos[0].N != 1 || c.tramos[0].At != 100 || c.tramos[0].Secs != 20 || c.tramos[0].FPSAvg != 50 {
		t.Fatalf("%+v", c.tramos)
	}
	if n := a.notaAhora(); !strings.HasPrefix(n.text, "Tramo 1: 20 s, 50 FPS") {
		t.Errorf("%q", n.text)
	}
	a.marcaTramo()
	c.tramo.suma(seg, nil)
	c.tramo.suma(seg, nil)
	a.marcaTramo()
	if len(c.tramos) != 1 || c.tramo != nil {
		t.Errorf("guarda uno de un segundo: %+v", c.tramos)
	}
}

func TestDuracion(t *testing.T) {
	for s, want := range map[int]string{45: "45 s", 130: "2 min", 3600: "1 h", 4310: "1 h 11 min"} {
		if got := duracion(s); got != want {
			t.Errorf("%d: %q", s, got)
		}
	}
}

// ---------- pausas ----------

func TestSumaGov(t *testing.T) {
	a := &GovStat{Secs: 100, CapSecs: 50, AvgCap: 3000, MaxMHz: 4700, MHzOn: 3000, MHzOff: 4600, WattsOn: 40, WattsOff: 60}
	b := &GovStat{Secs: 300, CapSecs: 150, AvgCap: 3400, MaxMHz: 4600, MHzOn: 3400, MHzOff: 4400, WattsOn: 0, WattsOff: 70}
	s := sumaGov(a, b)
	if s.Secs != 400 || s.CapSecs != 200 || s.AvgCap != 3300 || s.MaxMHz != 4700 || s.MHzOn != 3300 || s.MHzOff != 4450 || s.WattsOn != 40 || s.WattsOff != 67.5 {
		t.Errorf("%+v", s)
	}
	if sumaGov(nil, b) != b || sumaGov(a, nil) != a || sumaGov(nil, nil) != nil {
		t.Error("con uno solo")
	}
}

// Mientras el juego siga abierto la partida es la misma; con otro juego delante, se aparca.
func TestPartidaAparcada(t *testing.T) {
	tempData(t)
	olvidaMemoria(t)
	a := agentePrueba()
	yo := windows.GetCurrentProcessId()
	partida := func(pid uint32, juego string) *liveSession {
		c := &liveSession{pid: pid, born: procBorn(pid), game: juego, exe: juego + ".exe", start: time.Now(), lastFg: time.Now(), secs: 700, monitors: 1,
			stut: stutter.New(fps.Freq(), fps.Now()), gpuSeen: map[string]int{}}
		f := make([]float32, 200)
		for i := range f {
			f[i] = 10
		}
		c.hist.Add(f)
		return c
	}
	c := partida(yo, "Uno")
	if !c.vivo() {
		t.Fatal("este proceso está vivo y dice que no")
	}
	a.st.cur = c
	a.st.aparca()
	if a.st.cur != nil || !c.pausada || a.st.active() {
		t.Fatal("no se aparca")
	}
	a.st.revisaAparcadas(yo)
	if a.st.cur != c || len(a.st.aparcadas) != 0 {
		t.Fatal("al volver al juego no sigue la misma partida")
	}
	c.born++ // el número es de otro programa: el juego se cerró
	if c.vivo() {
		t.Error("toma por el juego a otro programa con su mismo número")
	}
	c.born--
	a.st.aparca()
	a.st.cur = partida(yo, "Dos")
	a.st.cierraTodo()
	if l := readSessions(false); len(l) != 2 || len(a.st.aparcadas) != 0 || a.st.cur != nil {
		t.Errorf("al cerrar se pierde alguna: %+v", l)
	}
}

// La ventana pregunta cómo va la partida mientras se cierra el juego: cada uno coge los dos
// candados, y en otro orden se quedarían esperándose para siempre.
func TestVentanaAbiertaAlCerrarElJuego(t *testing.T) {
	tempData(t)
	olvidaMemoria(t)
	a := agentePrueba()
	a.hist, a.lastPoll = map[string][]float32{}, time.Now()
	a.st.cur = &liveSession{game: "Uno", exe: "uno.exe"}
	fin := make(chan bool, 2)
	go func() {
		for i := 0; i < 3000; i++ {
			a.st.mu.Lock() // lo que hace sessionNet al acabar la partida
			a.procInfo(0xFFFFFFF0)
			a.st.mu.Unlock()
		}
		fin <- true
	}()
	go func() {
		for i := 0; i < 3000; i++ {
			a.hLive(httptest.NewRecorder(), httptest.NewRequest("GET", "/live", nil))
		}
		fin <- true
	}()
	for i := 0; i < 2; i++ {
		select {
		case <-fin:
		case <-time.After(60 * time.Second):
			t.Fatal("se quedan esperándose")
		}
	}
}

// Con el ahorro inteligente, el que baja el procesador es TurboMON: no es que vaya frenado.
func TestFrenadoPorElAhorro(t *testing.T) {
	snap := &sensors.Snapshot{Full: true}
	snap.CPU.PerfCap = 60
	c := &liveSession{}
	if !c.frenado(snap) {
		t.Error("frenado de verdad y no lo ve")
	}
	c.gov = &govRun{}
	if !c.frenado(snap) {
		t.Error("el ahorro está puesto pero sin tope: frena otra cosa")
	}
	c.gov.cap = 3000
	if c.frenado(snap) {
		t.Error("cuenta como frenado lo que hace el ahorro")
	}
	if (&liveSession{}).frenado(nil) {
		t.Error("sin lectura no se sabe")
	}
}

// Casi ningún servidor de juegos contesta al ping: eso no es perder paquetes.
func TestServidorQueNoContesta(t *testing.T) {
	a := agentePrueba()
	for i := 0; i < 60; i++ {
		a.net.inetPing.Add(20, true)
	}
	for i := 0; i < 4; i++ {
		a.net.gamePing.Add(0, false)
	}
	a.net.noICMP = true
	p, _ := a.sessionNet(&liveSession{})
	if p == nil || p.Loss != 0 || p.Inet != 20 {
		t.Fatalf("%+v", p)
	}
	r := SessionRecord{ID: "n", Game: "Online", Exe: "o.exe", Secs: 3000, FPSAvg: 120, Ping: &PingStat{NoICMP: true, Loss: 100}}
	if _, tx, mal := resumen(r, nil); mal {
		t.Errorf("dice que ha ido mal: %s", tx)
	}
}

// Un descanso largo no acaba el experimento del laboratorio: el juego se queda como estaba y
// al volver sigue donde iba.
func TestDescansoConExperimento(t *testing.T) {
	tempData(t)
	olvidaMemoria(t)
	s := defaultSettings()
	s.TurboMode, s.Governor, s.WifiNoScan = false, false, false
	useSettings(s)
	a := agentePrueba()
	yo := windows.GetCurrentProcessId()
	h, err := openGame(yo)
	if err != nil {
		t.Skip(err)
	}
	defer windows.CloseHandle(h)
	antes := readCfg(h).prio
	defer windows.SetPriorityClass(h, antes)
	c := &liveSession{pid: yo, exe: "uno.exe", monitors: 1}
	labMu.Lock()
	err = a.labStart(c, labPlan{Knob: "high", Title: "Prioridad alta", Pairs: 4})
	labMu.Unlock()
	if err != nil {
		t.Fatal(err)
	}
	labCur.order[0] = 1
	labCur.rec.Blocks = append(labCur.rec.Blocks, lab.Block{})
	a.pausa(c)
	if labCur == nil || len(labCur.rec.Blocks) != 1 {
		t.Fatal("el experimento se acaba")
	}
	if p := readCfg(h).prio; p != antes {
		t.Errorf("en el descanso el juego no está como estaba: %x", p)
	}
	a.reanuda(c)
	if p := readCfg(h).prio; p != windows.HIGH_PRIORITY_CLASS {
		t.Errorf("al volver no sigue el bloque: %x", p)
	}
	a.st.cur = c
	a.st.aparca() // otro juego delante: entonces sí
	if labCur != nil || readCfg(h).prio != antes {
		t.Error("con otro juego delante sigue en marcha")
	}
}

func TestSumaHogs(t *testing.T) {
	l := sumaHogs([]NetHog{{"Steam", 100, 1}, {"Chrome", 60, 0}}, []NetHog{{"Chrome", 90, 0}, {"Copias", 5, 90}, {"Otro", 1, 1}})
	if len(l) != 3 || l[0] != (NetHog{"Chrome", 150, 0}) || l[1].Name != "Steam" || l[2].Name != "Copias" {
		t.Errorf("%+v", l)
	}
	if sumaHogs(nil, nil) != nil {
		t.Error("sin nada, nada")
	}
}

// La tecla de «Solo FPS / Completo» cambia lo que se está viendo.
func TestModoDelOverlayDeUnJuego(t *testing.T) {
	datosDe(t, "1.0")
	a := agentePrueba()
	p, _ := getProfile("carreras.exe")
	p.Overlay = &GameOverlay{Mode: "mine", OverlaySettings: OverlaySettings{Corner: "ti"}}
	setProfile("carreras.exe", p)
	gen := getSettings().Overlay.FPSOnly
	a.live.FPS.Exe, a.live.FPS.IsGame = "carreras.exe", true
	a.toggleMode()
	if q, _ := getProfile("carreras.exe"); !q.Overlay.FPSOnly || getSettings().Overlay.FPSOnly != gen {
		t.Errorf("%+v", q.Overlay)
	}
	a.live.FPS.IsGame = false
	a.toggleMode()
	if getSettings().Overlay.FPSOnly == gen {
		t.Error("fuera del juego cambia el de siempre")
	}
}

// ---------- compartir ----------

func TestDatosParaCompartir(t *testing.T) {
	r := SessionRecord{ID: "1", Game: "=Raro; con \"comillas\"", Exe: "secreto.exe", Path: `C:\Users\alguien\Juegos\secreto.exe`, Start: 1767200000, Secs: 100, FPSAvg: 98.4, Low1: 61,
		CPU: Stat{41.5, 77}, Segments: []Tramo{{N: 1, At: 10, Secs: 20, FPSAvg: 50}}, Series: &Series{Step: 5, FPS: []float32{96.5, 99}, CPU: []float32{40}}}
	s := string(partidaCSV(r))
	for _, no := range []string{"secreto", "Users", "alguien"} {
		if strings.Contains(s, no) {
			t.Errorf("sale «%s»:\n%s", no, s)
		}
	}
	for _, si := range []string{"\uFEFFJuego;\"'=Raro; con \"\"comillas\"\"\"\r\n", "FPS de media;98,4\r\n", "Procesador (%);41,5;máximo;77", "1;10;20;50;0;0", "0;96,5;40;;", "5;99;;;"} {
		if !strings.Contains(s, si) {
			t.Errorf("falta «%s»:\n%s", si, s)
		}
	}
	if strings.Contains(s, "\r\n=") || strings.Contains(s, ";=") {
		t.Error("Excel lo tomaría por una fórmula")
	}
	if n := nombreArchivo(r); strings.ContainsAny(n, `<>:"/\|?*`) || !strings.Contains(n, "Raro") {
		t.Errorf("%q", n)
	}
}

func TestImagen(t *testing.T) {
	im := image.NewRGBA(image.Rect(0, 0, 2, 3))
	im.Set(0, 2, color.RGBA{10, 20, 30, 255}) // abajo a la izquierda
	d := aDIB(im)
	if len(d) != 40+2*3*4 || binary.LittleEndian.Uint32(d) != 40 || !bytes.Equal(d[40:44], []byte{30, 20, 10, 255}) {
		t.Errorf("% x", d)
	}
	var b bytes.Buffer
	png.Encode(&b, im)
	url := "data:image/png;base64," + base64.StdEncoding.EncodeToString(b.Bytes())
	if raw, x, err := leePNG(url); err != nil || !bytes.Equal(raw, b.Bytes()) || x.Bounds().Dx() != 2 {
		t.Error(err)
	}
	for _, mala := range []string{"", "data:image/png;base64,AAAA", "data:image/png;base64,%%%", "hola"} {
		if _, _, err := leePNG(mala); err == nil {
			t.Errorf("%q vale", mala)
		}
	}
}

func TestGuardarDondeDigan(t *testing.T) {
	dir := t.TempDir()
	prev := preguntaDonde
	defer func() { preguntaDonde = prev }()
	preguntaDonde = func(_ *App, nombre, _, ext string) (string, error) { return filepath.Join(dir, "mia"), nil }
	n, err := (&App{}).guardaComo("x", "Imagen", ".png", []byte("hola"))
	if err != nil || n != "mia.png" {
		t.Fatalf("%q %v", n, err)
	}
	if b, _ := os.ReadFile(filepath.Join(dir, "mia.png")); string(b) != "hola" {
		t.Errorf("%q", b)
	}
	preguntaDonde = func(*App, string, string, string) (string, error) { return "", nil }
	if n, err := (&App{}).guardaComo("x", "Imagen", ".png", nil); n != "" || err != nil {
		t.Errorf("al cancelar: %q %v", n, err)
	}
}

// ---------- arrancar con Windows y quitar el permiso ----------

func TestArrancarConWindows(t *testing.T) {
	tempData(t)
	olvidaMemoria(t)
	h, c, b, p := hayTarea, creaTarea, borraTarea, ponArranque
	defer func() { hayTarea, creaTarea, borraTarea, ponArranque = h, c, b, p }()
	tarea, hechas, enLista := false, 0, true
	var falla error
	hayTarea = func() bool { return tarea }
	creaTarea = func() error { hechas++; return falla }
	borraTarea = func() error { tarea = falla != nil; return falla }
	ponArranque = func(on bool) { enLista = on }

	a := agentePrueba()
	if err := a.arrancaConWindows(false); err != nil || enLista || !getSettings().NoStartup {
		t.Errorf("sin permiso: %v %v", err, enLista)
	}
	a.arrancaConWindows(true)
	if !enLista || getSettings().NoStartup {
		t.Error("no vuelve a ponerse")
	}
	tarea, a.elevated, enLista = true, true, false
	if err := a.arrancaConWindows(false); err != nil || hechas != 1 || enLista {
		t.Errorf("con permiso cambia la tarea: %v %d", err, hechas)
	}
	falla = errors.New("Windows no deja")
	if a.arrancaConWindows(true) == nil || !getSettings().NoStartup {
		t.Error("si no se puede, se queda como estaba")
	}
	if a.quitaPermiso() == nil {
		t.Error("dice que ha quitado un permiso que sigue")
	}
	falla = nil
	if err := a.quitaPermiso(); err != nil || tarea || enLista {
		t.Errorf("respeta que no arranque con Windows: %v %v", err, enLista)
	}
}
