package main

import (
	"context"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"golang.org/x/sys/windows"
)

// Pruebas de lo que se arregló en el repaso de diciembre de 2026. Nada de esto toca la
// papelera, las Descargas ni el historial de verdad.

const mb = 1 << 20

func envejece(t *testing.T, root string, dias int) {
	t.Helper()
	old := time.Now().Add(-time.Duration(dias) * 24 * time.Hour)
	var dirs []string
	_ = filepath.WalkDir(root, func(p string, d os.DirEntry, err error) error {
		if d.IsDir() {
			dirs = append(dirs, p)
		} else if err := os.Chtimes(p, old, old); err != nil {
			t.Fatal(err)
		}
		return nil
	})
	for i := len(dirs) - 1; i >= 0; i-- {
		if err := os.Chtimes(dirs[i], old, old); err != nil {
			t.Fatal(err)
		}
	}
}

func grupo(t *testing.T, dir, id string) *Candidate {
	t.Helper()
	tr, err := walkScan(context.Background(), dir, &Progress{})
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range findCandidates(tr, func(n *Node) int64 { return n.Size }) {
		if c.ID == id {
			return c
		}
	}
	return nil
}

func nombres(c *Candidate) string {
	if c == nil {
		return ""
	}
	var out []string
	for _, i := range c.Items {
		out = append(out, i.Name)
	}
	return strings.Join(out, ", ")
}

// Una carpeta de datos aparte para el historial.
func datosAparte(t *testing.T) {
	t.Helper()
	t.Setenv("APPDATA", t.TempDir())
}

func TestNodeModulesDeProgramas(t *testing.T) {
	dir := t.TempDir()
	for _, p := range []string{
		`Program Files\nodejs\node_modules\npm\index.js`,
		`Users\yo\AppData\Local\Programs\Editor\resources\app\node_modules\lib\a.js`,
		`Portátiles\Editor\resources\app\node_modules\lib\a.js`,
		`Portátiles\Otro\node_modules\lib\a.js`, // sin package.json al lado
		`web\node_modules\lib\a.js`,
	} {
		writeFile(t, filepath.Join(dir, p), 2*mb)
	}
	// Los programas hechos con Electron sí tienen un package.json al lado.
	for _, p := range []string{`Portátiles\Editor\resources\app`, `Program Files\nodejs`, `web`, `Portátiles\Otro\node_modules\lib`} {
		writeFile(t, filepath.Join(dir, p, "package.json"), 10)
	}
	envejece(t, dir, 90)
	c := grupo(t, dir, "node")
	if c == nil || len(c.Items) != 1 || c.Items[0].Path != filepath.Join(dir, "web", "node_modules") {
		t.Fatalf("propone %+v", c)
	}
}

func TestInstaladoresDeDescargas(t *testing.T) {
	dir := t.TempDir()
	viejo := downloadsDir
	downloadsDir = func() string { return strings.ToLower(dir) }
	defer func() { downloadsDir = viejo }()
	for _, p := range []string{`uno.exe`, `Programas\dos.msi`, `Programas\tres.zip`, `Emulador\emu.exe`, `Emulador\datos\rom.bin`, `Juego\juego.exe`, `Juego\datos.pak`} {
		writeFile(t, filepath.Join(dir, p), 2*mb)
	}
	envejece(t, dir, 30)
	writeFile(t, filepath.Join(dir, "nuevo.exe"), 2*mb)
	if n := nombres(grupo(t, dir, "instaladores")); n != "uno.exe, dos.msi" && n != "dos.msi, uno.exe" {
		t.Fatalf("propone: %s", n)
	}
}

func TestTemporalesRecientes(t *testing.T) {
	dir := t.TempDir()
	tmp := filepath.Join(dir, "Temp")
	writeFile(t, filepath.Join(tmp, "viejo", "a.tmp"), 3*mb)
	envejece(t, tmp, 5)
	writeFile(t, filepath.Join(tmp, "zip", "informe.docx"), 3*mb) // extraído ahora, con su fecha de hace meses
	os.Chtimes(filepath.Join(tmp, "zip", "informe.docx"), time.Now().Add(-90*24*time.Hour), time.Now().Add(-90*24*time.Hour))
	t.Setenv("TEMP", tmp)
	c := grupo(t, dir, "temp")
	if c == nil || len(c.targets) != 1 || c.Size != 3*mb || c.minAge != 48*time.Hour {
		t.Fatalf("%+v", c)
	}
	// Y justo antes de borrar se vuelve a mirar: lo creado hace un momento cuenta aunque su fecha sea vieja.
	if !touchedSince(filepath.Join(tmp, "viejo"), time.Now().Add(-48*time.Hour)) {
		t.Error("no ve que se ha creado ahora")
	}
	if touchedSince(filepath.Join(tmp, "viejo"), time.Now().Add(time.Hour)) {
		t.Error("lo da por reciente siempre")
	}
}

func TestMasDe30Sitios(t *testing.T) {
	dir := t.TempDir()
	for i := 0; i < 35; i++ {
		p := filepath.Join(dir, "web"+strconv.Itoa(i))
		writeFile(t, filepath.Join(p, "node_modules", "a.js"), 100_000)
		writeFile(t, filepath.Join(p, "package.json"), 10)
	}
	envejece(t, dir, 90)
	if c := grupo(t, dir, "node"); c == nil || len(c.Where) != 30 || c.WhereMore != 5 || len(c.Items) != 35 {
		t.Fatal("no cuenta los 35")
	}
}

func TestEnlaceDuroNoLibera(t *testing.T) {
	dir := t.TempDir()
	a, b := filepath.Join(dir, "a.bin"), filepath.Join(dir, "b.bin")
	writeFile(t, a, 5*mb)
	if err := os.Link(a, b); err != nil {
		t.Skip(err)
	}
	fuera := filepath.Join(t.TempDir(), "fuera.bin")
	writeFile(t, filepath.Join(dir, "c.bin"), 3*mb)
	if err := os.Link(filepath.Join(dir, "c.bin"), fuera); err != nil {
		t.Skip(err)
	}
	if fileLinks(a) != 2 || fileLinks(filepath.Join(dir, "nada")) != 1 {
		t.Fatal("no cuenta bien los nombres")
	}
	app := appDePrueba(t, dir)
	borra := func(n string) *DeleteResult {
		t.Helper()
		r, err := app.deleteIDs([]int32{app.tree.findPath(n)}, true, true)
		if err != nil {
			t.Fatal(err)
		}
		return r
	}
	if r := borra("a.bin"); r.Freed != 0 || r.Linked != 1 || r.Deleted != 1 {
		t.Errorf("el primer nombre: %+v", r)
	}
	if r := borra("b.bin"); r.Freed != 5*mb || r.Linked != 0 {
		t.Errorf("el último nombre: %+v", r)
	}
	if r := borra("c.bin"); r.Freed != 0 || r.Linked != 1 {
		t.Errorf("con otro nombre fuera de lo analizado: %+v", r)
	}
}

// appDePrueba: como testApp, pero sirve para borrar (los avisos a la ventana no van a ningún sitio).
func appDePrueba(t *testing.T, dir string) *App {
	t.Helper()
	viejo := emite
	emite = func(context.Context, string, ...any) {}
	t.Cleanup(func() { emite = viejo })
	a := testApp(t, dir)
	a.ctx = context.Background()
	a.info = ScanInfo{Root: dir, When: time.Now().Unix(), Dirs: a.tree.countDirs()}
	return a
}

func TestBorrarLoQueYaNoEsta(t *testing.T) {
	dir := t.TempDir()
	writeFile(t, filepath.Join(dir, "x", "a.txt"), 100)
	writeFile(t, filepath.Join(dir, "b.txt"), 100)
	a := appDePrueba(t, dir)
	id := a.tree.findPath(`x\a.txt`)
	refreshSubtree(a.tree, a.tree.findPath("x")) // «Volver a leer»: los números cambian
	r, err := a.Delete([]int32{id}, true)
	if err != nil || len(r.Failed) != 1 || r.Failed[0].Path != filepath.Join(dir, "x", "a.txt") {
		t.Fatalf("%+v %v", r, err)
	}
	if _, err := os.Stat(filepath.Join(dir, "x", "a.txt")); err != nil {
		t.Fatal("lo ha borrado")
	}
	r, err = a.Delete([]int32{id, a.tree.findPath("b.txt")}, true)
	if err != nil || r.Deleted != 1 || len(r.Failed) != 1 {
		t.Fatalf("%+v %v", r, err)
	}
	// Por la ruta se encuentra el número nuevo; lo que no está, -1.
	l, err := a.Relocate([]int32{id, id, id}, []string{filepath.Join(dir, "x", "a.txt"), filepath.Join(dir, "b.txt"), `Z:\otra cosa`})
	if err != nil || len(l) != 3 || l[0].ID != a.tree.findPath(`x\a.txt`) || l[1].ID != none || l[2].ID != none {
		t.Fatalf("%+v %v", l, err)
	}
}

func TestOcultosFueraEnTodasPartes(t *testing.T) {
	dir := t.TempDir()
	writeFile(t, filepath.Join(dir, "visto.bin"), 10)
	writeFile(t, filepath.Join(dir, "oculto.bin"), 1000)
	writeFile(t, filepath.Join(dir, "carpeta", "dentro.mkv"), 500)
	for _, n := range []string{"oculto.bin", "carpeta"} {
		p, _ := windows.UTF16PtrFromString(filepath.Join(dir, n))
		if err := windows.SetFileAttributes(p, windows.FILE_ATTRIBUTE_HIDDEN); err != nil {
			t.Fatal(err)
		}
	}
	a := testApp(t, dir)
	n := func() int { l, _ := a.TopFiles(a.tree.Root, -1, "", 0); return len(l) }
	if n() != 3 {
		t.Fatalf("con ocultos: %d", n())
	}
	if l, _ := a.TopFiles(a.tree.Root, -1, "mkv", 0); len(l) != 1 || l[0].Name != "dentro.mkv" {
		t.Fatalf("por extensión: %+v", l)
	}
	a.settings.ShowHidden = false
	if n() != 1 {
		t.Fatalf("sin ocultos: %d", n())
	}
	id := a.tree.findPath(`carpeta\dentro.mkv`)
	if l, _ := a.Relocate([]int32{id}, []string{filepath.Join(dir, "carpeta", "dentro.mkv")}); l[0].ID != none {
		t.Error("lo marcado dentro de una carpeta oculta sigue marcado")
	}
	if l, _ := a.Relocate([]int32{id}, []string{filepath.Join(dir, "carpeta", "dentro.mkv")}); len(l) != 1 {
		t.Error("tiene que contestar uno por ruta")
	}
}

func TestBuscarAlReves(t *testing.T) {
	dir := t.TempDir()
	for _, n := range []string{"b.txt", "a.txt", "c.txt"} {
		writeFile(t, filepath.Join(dir, n), 10)
	}
	a := testApp(t, dir)
	r, err := a.Find(FindQuery{Text: ".txt", Cat: -1, Sort: "name", Reverse: true})
	if err != nil || len(r.Items) != 3 || r.Items[0].Name != "c.txt" || r.Items[2].Name != "a.txt" {
		t.Fatalf("%+v %v", r, err)
	}
}

// ---------- qué ha crecido ----------

func foto(root string, hace time.Duration, dirs map[string]int64) *Snapshot {
	return &Snapshot{Root: root, Time: time.Now().Add(-hace).Unix(), Dirs: dirs, Min: snapMinSize}
}

func TestHistorialNoSePisaEnseguida(t *testing.T) {
	datosAparte(t)
	const root = `X:\`
	paso := func(hace time.Duration, n int64) *Snapshot {
		t.Helper()
		p, err := rememberScan(foto(root, hace, map[string]int64{"a": n}))
		if err != nil {
			t.Fatal(err)
		}
		return p
	}
	if p := paso(30*24*time.Hour, 1); p != nil {
		t.Fatalf("no había nada: %+v", p)
	}
	if p := paso(time.Hour, 2); p == nil || p.Dirs["a"] != 1 {
		t.Fatalf("se compara con el de hace un mes: %+v", p)
	}
	for i := 0; i < 3; i++ { // otra vez al momento, y otra (reiniciar en modo turbo)
		if p := paso(50*time.Minute, 3); p == nil || p.Dirs["a"] != 1 {
			t.Fatalf("se ha perdido el de hace un mes: %+v", p)
		}
	}
	// Al día siguiente, se compara con el último.
	s := foto(root, 0, map[string]int64{"a": 4})
	s.Time += 24 * 3600
	if p, _ := rememberScan(s); p == nil || p.Dirs["a"] != 3 {
		t.Fatalf("un día después: %+v", p)
	}
}

func TestHistorialViejoSeLee(t *testing.T) {
	datosAparte(t)
	const root = `Y:\`
	if err := escribeSeguro(snapPath(root), []byte(`{"root":"Y:\\","time":1700000000,"total":5,"dirs":{"cosas":100000000,"cosas\\dentro":90000000}}`)); err != nil {
		t.Fatal(err)
	}
	p, err := rememberScan(foto(root, 0, map[string]int64{}))
	if err != nil || p == nil || p.min() != 32*mb || p.realPath(`cosas\dentro`) != `cosas\dentro` {
		t.Fatalf("%+v %v", p, err)
	}
}

func TestCrecidoCasiVaciaYPequeña(t *testing.T) {
	dir := t.TempDir()
	writeFile(t, filepath.Join(dir, "Llena", "a.bin"), 5*mb)
	writeFile(t, filepath.Join(dir, "Ya estaba", "a.bin"), 90*mb)
	writeFile(t, filepath.Join(dir, "Muy pequeña antes", "a.bin"), 60*mb)
	tr, err := walkScan(context.Background(), dir, &Progress{})
	if err != nil {
		t.Fatal(err)
	}
	prev := foto(dir, 0, map[string]int64{"llena": 200 * mb, "ya estaba": 20 * mb, "se va": 40 * mb, `se va\y esta`: 1})
	prev.Names = map[string]string{"se va": "Se va"}
	alloc := func(n *Node) int64 { return n.Alloc }
	g := growth(tr, prev, alloc, mb, func(rel string) bool { return rel == "muy pequeña antes" })
	by := map[string]Growth{}
	for _, x := range g {
		by[x.Path] = x
	}
	if x := by["llena"]; x.Gone || x.ID == none || x.Delta/mb != -195 {
		t.Errorf("la que se vacía: %+v", x)
	}
	if x := by["ya estaba"]; x.New || x.Delta/mb != 70 {
		t.Errorf("la que ya estaba: %+v", x)
	}
	if x := by["muy pequeña antes"]; x.New || x.Delta/mb != 60 {
		t.Errorf("la que era muy pequeña: %+v", x)
	}
	if x := by["Se va"]; !x.Gone {
		t.Errorf("la que ya no existe, con su nombre: %+v", g)
	}
	if s := makeSnapshot(tr); s.Names["llena"] != "" || s.Names["ya estaba"] != "Ya estaba" || s.realPath("ya estaba") != "Ya estaba" {
		t.Errorf("nombres guardados: %v", s.Names)
	}
}

func TestExistedBefore(t *testing.T) {
	d := t.TempDir()
	now := time.Now().Unix()
	if existedBefore(d, now-3600) || !existedBefore(d, now+3600) || existedBefore(filepath.Join(d, "nada"), now+3600) {
		t.Fatal("la fecha de creación no cuadra")
	}
}

func TestEncenderElHistorialGuardaElAnalisis(t *testing.T) {
	datosAparte(t)
	dir := t.TempDir()
	writeFile(t, filepath.Join(dir, "a", "a.bin"), 20*mb)
	a := testApp(t, dir)
	a.info = ScanInfo{Root: dir, Mode: "walk", When: time.Now().Unix()}
	a.settings.History = false
	s := a.settings
	s.History = true
	if _, err := a.SaveSettings(s); err != nil {
		t.Fatal(err)
	}
	if p := loadSnapshot(a.tree.RootPath); p == nil || p.Dirs["a"] < 20*mb || p.Mode != "walk" {
		t.Fatalf("%+v", p)
	}
}

func TestAjustesQueNoSePuedenGuardar(t *testing.T) {
	datosAparte(t)
	if err := os.MkdirAll(filepath.Join(dataDir(), "ajustes.json", "x"), 0o755); err != nil {
		t.Fatal(err)
	}
	a := &App{settings: defaultSettings()}
	s := a.settings
	s.Measure = "size"
	if _, err := a.SaveSettings(s); err == nil || a.getSettings().Measure != "alloc" {
		t.Fatalf("err=%v, medida=%s", err, a.getSettings().Measure)
	}
}

func TestPodarPorUnidad(t *testing.T) {
	dir := t.TempDir()
	for i, n := range []string{"viejo", "medio", "nuevo"} {
		for _, x := range []string{".json", "-antes.json"} {
			p := filepath.Join(dir, n+x)
			writeFile(t, p, 10)
			ts := time.Now().Add(time.Duration(i-5) * time.Hour)
			os.Chtimes(p, ts, ts)
		}
	}
	pruneSnapshots(dir, 2)
	if ents, _ := os.ReadDir(dir); len(ents) != 4 || ents[0].Name() != "medio-antes.json" {
		t.Fatalf("quedan %v", ents)
	}
}

func TestContarCarpetas(t *testing.T) {
	dir := t.TempDir()
	writeFile(t, filepath.Join(dir, "a", "b", "c.txt"), 10)
	a := appDePrueba(t, dir)
	if a.info.Dirs != 2 {
		t.Fatalf("hay %d", a.info.Dirs)
	}
	if _, err := a.Delete([]int32{a.tree.findPath("a")}, true); err != nil || a.info.Dirs != 0 {
		t.Fatalf("quedan %d (%v)", a.info.Dirs, err)
	}
}

func TestErroresDeLaPapelera(t *testing.T) {
	if s := shFileError(0x79).Error(); !strings.Contains(s, "demasiado larga") {
		t.Error(s)
	}
	if s := shFileError(0x402).Error(); !strings.Contains(s, "0x402") {
		t.Error(s)
	}
}

func TestAnalizarParaLosDuplicados(t *testing.T) {
	dir := t.TempDir()
	for _, n := range []string{"a.bin", "b.bin", "c.bin"} {
		writeFile(t, filepath.Join(dir, n), 0)
		if err := os.Truncate(filepath.Join(dir, n), 300*mb); err != nil {
			t.Fatal(err)
		}
	}
	a := appDePrueba(t, dir)
	o := DupeOpts{Scope: a.tree.Root, MinSize: 1}
	if err := a.StartDupes(o); err != nil {
		t.Fatal(err)
	}
	if err := a.StartDupes(o); err == nil {
		t.Error("deja empezar dos a la vez")
	}
	start := time.Now()
	a.stopDupes()
	if time.Since(start) > 4*time.Second {
		t.Error("no se para")
	}
	if err := a.StartDupes(o); err != nil {
		t.Errorf("no deja empezar otra: %v", err)
	}
	a.stopDupes()
}
