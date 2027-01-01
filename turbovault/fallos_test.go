package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"turbovault/internal/gen"
	"turbovault/internal/vault"
)

func openVault(t *testing.T) *Agent {
	t.Helper()
	a := newTestAgent(t)
	must(t, a, app(), "create", map[string]string{"master": testMaster}, nil)
	t.Cleanup(func() { a.lockNow("manual") })
	return a
}

func put(t *testing.T, a *Agent, it vault.Item, s vault.Secret) vault.Item {
	t.Helper()
	var out vault.Item
	must(t, a, app(), "save", map[string]any{"item": it, "secret": s}, &out)
	return out
}

func copies(t *testing.T, dir string) []string {
	t.Helper()
	es, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	out := []string{}
	for _, e := range es {
		out = append(out, e.Name())
	}
	return out
}

// Usar la bóveda no gasta copias; cambiar algo, sí.
func TestCopiasSoloSiCambia(t *testing.T) {
	a := openVault(t)
	it := put(t, a, vault.Item{Title: "Uno"}, vault.Secret{Password: "x"})
	dir := t.TempDir()
	must(t, a, app(), "addBackupTarget", map[string]any{"path": dir, "keep": 3}, nil)
	first := copies(t, dir)
	if len(first) != 1 {
		t.Fatalf("copias al añadir: %v", first)
	}
	for i := 0; i < 4; i++ {
		must(t, a, app(), "copy", map[string]string{"id": it.ID, "field": "password"}, nil)
		a.lockNow("manual")
		a.runBackups(false) // cerrada tampoco
		if err := a.unlock(testMaster); err != nil {
			t.Fatal(err)
		}
		a.runBackups(false)
	}
	if got := copies(t, dir); !reflect.DeepEqual(got, first) {
		t.Fatalf("usarla ha hecho copias: %v", got)
	}
	time.Sleep(1100 * time.Millisecond) // el nombre va por segundos
	must(t, a, app(), "fav", map[string]any{"id": it.ID, "on": true}, nil)
	a.runBackups(false)
	if got := copies(t, dir); len(got) != 2 {
		t.Fatalf("un cambio de verdad tiene que hacer copia: %v", got)
	}
}

// La limpieza no toca las copias hechas a mano ni las de otro PC.
func TestLimpiezaSoloLasSuyas(t *testing.T) {
	a := openVault(t)
	dir := t.TempDir()
	manual, err := a.backupTo(dir, 0)
	if err != nil {
		t.Fatal(err)
	}
	other := filepath.Join(dir, "TurboVAULT-2020-01-01_10-00-00_auto-ffffff.tvault")
	old := filepath.Join(dir, "TurboVAULT-2020-01-01_10-00-00.tvault")
	os.WriteFile(other, []byte("x"), 0o600)
	os.WriteFile(old, []byte("x"), 0o600)
	for i := 0; i < 5; i++ { // cinco automáticas de hoy, con límite de 1
		name := fmt.Sprintf("%s%s%s", backupPrefix, time.Now().Add(-time.Duration(i+1)*time.Minute).Format(backupTime), autoSuffix())
		os.WriteFile(filepath.Join(dir, name), []byte("x"), 0o600)
	}
	if _, err := a.writeBackup(dir, []byte("nueva"), 1); err != nil {
		t.Fatal(err)
	}
	for _, f := range []string{manual, other, old} {
		if _, err := os.Stat(f); err != nil {
			t.Errorf("se ha borrado %s", filepath.Base(f))
		}
	}
	auto := 0
	for _, n := range copies(t, dir) {
		if strings.HasSuffix(n, autoSuffix()) {
			auto++
		}
	}
	if auto < 1 || auto > 3 { // la última y, si justo ha cambiado el día, la de otra semana o mes
		t.Errorf("automáticas que quedan: %d", auto)
	}
}

// Las últimas, una por semana y una por mes.
func TestQueCopiasSobran(t *testing.T) {
	var names []string
	day := time.Date(2026, 6, 28, 12, 0, 0, 0, time.UTC)
	for i := 0; i < 400; i++ {
		names = append(names, backupPrefix+day.AddDate(0, 0, -i).Format(backupTime)+"_auto-aaaaaa.tvault")
	}
	gone := map[string]bool{}
	for _, n := range oldBackups(names, 10) {
		gone[n] = true
	}
	stay := func(d time.Time) bool { return !gone[backupPrefix+d.Format(backupTime)+"_auto-aaaaaa.tvault"] }
	for i := 0; i < 10; i++ {
		if !stay(day.AddDate(0, 0, -i)) {
			t.Errorf("falta una de las últimas (%d)", i)
		}
	}
	if !stay(time.Date(2026, 6, 14, 12, 0, 0, 0, time.UTC)) || !stay(time.Date(2026, 1, 31, 12, 0, 0, 0, time.UTC)) {
		t.Error("falta la de una semana o la de un mes pasado")
	}
	if n := len(names) - len(gone); n < 18 || n > 30 {
		t.Errorf("se quedan %d", n)
	}
	// Al ir limpiando día a día (como pasa de verdad) también queda la de cada mes.
	var live []string
	for i := 399; i >= 0; i-- {
		live = append(live, names[i])
		out := map[string]bool{}
		for _, n := range oldBackups(live, 10) {
			out[n] = true
		}
		next := live[:0]
		for _, n := range live {
			if !out[n] {
				next = append(next, n)
			}
		}
		live = next
	}
	joined := strings.Join(live, " ")
	for _, m := range []string{"2026-05-31", "2026-03-31", "2025-12-31", "2025-08-31"} {
		if !strings.Contains(joined, m) {
			t.Errorf("falta la de %s en %v", m, live)
		}
	}
}

func TestMismaCarpetaDosVeces(t *testing.T) {
	a := openVault(t)
	dir := t.TempDir()
	must(t, a, app(), "addBackupTarget", map[string]any{"path": dir}, nil)
	if _, err := do(t, a, app(), "addBackupTarget", map[string]any{"path": strings.ToUpper(dir) + `\`}); code(err) != "dupe" {
		t.Fatalf("la misma carpeta: %v", err)
	}
	if n := len(getSettings().Backups); n != 1 {
		t.Fatalf("destinos: %d", n)
	}
}

// Un PIN o unas opciones que no dan nada no cambian lo que usan el dado y el navegador.
func TestPINNoSeQuedaDeAjuste(t *testing.T) {
	a := openVault(t)
	must(t, a, app(), "generate", gen.Options{Mode: "pin", Length: 6}, nil)
	do(t, a, app(), "generate", gen.Options{Mode: "random", Length: 20})
	var g struct{ Password string }
	must(t, a, app(), "generate", nil, &g)
	if len(g.Password) != 20 {
		t.Fatalf("después de un PIN sale %q", g.Password)
	}
	must(t, a, app(), "generate", gen.Options{Mode: "random", Length: 32, Lower: true}, nil)
	must(t, a, app(), "generate", nil, &g)
	if len(g.Password) != 32 {
		t.Fatalf("lo elegido para las webs sí se guarda: %q", g.Password)
	}
	s := getSettings()
	s.Gen.Mode = "pin" // quien ya lo tuviera guardado
	s.sanitize()
	if s.Gen.Mode != "random" {
		t.Fatal("un PIN guardado de antes tiene que quitarse")
	}
}

// Si el navegador la cambia mientras se edita, guardar no la pisa sin avisar.
func TestNoPisaLoNuevo(t *testing.T) {
	a := openVault(t)
	now := time.Now()
	a.v.SetNowForTests(func() time.Time { return now })
	it := put(t, a, vault.Item{Title: "Web", URLs: []string{"https://web.es"}}, vault.Secret{Password: "vieja"})
	rev := a.stateFor(nil).Rev
	now = now.Add(time.Minute)
	if _, err := a.saveItem(it, &vault.Secret{Password: "nueva"}, "Chrome"); err != nil {
		t.Fatal(err)
	}
	if a.stateFor(nil).Rev == rev {
		t.Fatal("el estado no dice que ha cambiado")
	}
	args := map[string]any{"item": it, "secret": vault.Secret{Password: "vieja", Notes: "nota"}}
	if _, err := do(t, a, app(), "save", args); code(err) != "stale" {
		t.Fatalf("se guarda encima: %v", err)
	}
	if _, s, _ := a.v.Get(it.ID); s.Password != "nueva" {
		t.Fatalf("se ha pisado: %q", s.Password)
	}
	args["force"] = true
	must(t, a, app(), "save", args, nil)
}

func TestWebMalEscrita(t *testing.T) {
	a := openVault(t)
	for _, u := range []string{"mi banco", "mibanco"} {
		if _, err := do(t, a, app(), "save", map[string]any{"item": vault.Item{Title: "x", URLs: []string{u}}, "secret": vault.Secret{}}); code(err) != "badurl" {
			t.Errorf("«%s»: %v", u, err)
		}
	}
	put(t, a, vault.Item{Title: "Router", URLs: []string{"http://192.168.1.1", "http://router"}}, vault.Secret{})
	// Una que ya estaba guardada así no impide editar lo demás.
	old, err := a.v.Put(vault.Item{Title: "Importada", URLs: []string{"androidapp://com.x"}}, &vault.Secret{})
	if err != nil {
		t.Fatal(err)
	}
	old.Title = "Otra"
	put(t, a, old, vault.Secret{})
}

func TestAciertoBorraFallos(t *testing.T) {
	a := openVault(t)
	for i := 0; i < 2; i++ {
		do(t, a, app(), "verifyMaster", map[string]string{"master": "no es"})
	}
	must(t, a, app(), "verifyMaster", map[string]string{"master": testMaster}, nil)
	if n := getSettings().Fails; n != 0 {
		t.Fatalf("quedan %d fallos", n)
	}
	// Con una copia ajena no: serviría para probar contraseñas sin freno.
	other := filepath.Join(t.TempDir(), "otra.tvault")
	if err := vault.Open(other).Create("otra-maestra-bien-larga-9"); err != nil {
		t.Fatal(err)
	}
	do(t, a, app(), "verifyMaster", map[string]string{"master": "no es"})
	must(t, a, app(), "checkBackup", map[string]string{"path": other, "master": "otra-maestra-bien-larga-9"}, nil)
	if n := getSettings().Fails; n != 1 {
		t.Fatalf("una copia ajena ha dejado los fallos en %d", n)
	}
}

func TestFiltradaSeQuitaAlCambiarla(t *testing.T) {
	bad, bad2 := "password", "otra-filtrada"
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		for _, p := range []string{bad, bad2} {
			if prefix, suffix := pwnedHash(p); strings.HasSuffix(r.URL.Path, prefix) {
				fmt.Fprintf(w, "%s:1234\n", suffix)
			}
		}
	}))
	defer srv.Close()
	old := pwnedURL
	pwnedURL = srv.URL + "/range/"
	defer func() { pwnedURL = old }()
	a := openVault(t)
	it := put(t, a, vault.Item{Title: "Foro"}, vault.Secret{Password: bad})
	var h Health
	must(t, a, app(), "breach", nil, &h)
	if len(h.Breached) != 1 || a.stateFor(nil).Breached != 1 {
		t.Fatalf("no la encuentra: %+v", h.Breached)
	}
	it = put(t, a, it, vault.Secret{Password: "Buena-y-larga-de-verdad-7"})
	must(t, a, app(), "health", nil, &h)
	if len(h.Breached) != 0 {
		t.Fatalf("sigue saliendo: %+v", h.Breached)
	}
	put(t, a, it, vault.Secret{Password: bad2}) // y si la nueva también lo está, se dice sola
	for i := 0; a.stateFor(nil).Breached != 1; i++ {
		if i > 100 {
			t.Fatal("la nueva también está filtrada y no lo dice")
		}
		time.Sleep(20 * time.Millisecond)
	}
}

// Si la bóveda se cierra mientras se consulta, no se queda nada de lo que se iba a mirar.
func TestFiltradasYSeCierra(t *testing.T) {
	a := openVault(t)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, suffix := pwnedHash("password")
		a.lockNow("manual")
		fmt.Fprintf(w, "%s:1234\n", suffix)
	}))
	defer srv.Close()
	old := pwnedURL
	pwnedURL = srv.URL + "/range/"
	defer func() { pwnedURL = old }()
	put(t, a, vault.Item{Title: "Foro"}, vault.Secret{Password: "password"})
	if _, err := do(t, a, app(), "breach", nil); code(err) != "locked" {
		t.Error(err)
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.breached != nil || a.breachAt != 0 {
		t.Error("cerrada, y sigue sabiendo qué contraseñas están filtradas")
	}
}

func TestPapeleraNoVuelveAEmpezar(t *testing.T) {
	a := openVault(t)
	now := time.Now()
	a.v.SetNowForTests(func() time.Time { return now })
	it := put(t, a, vault.Item{Title: "x"}, vault.Secret{})
	must(t, a, app(), "delete", map[string]string{"id": it.ID}, nil)
	one, _, _ := a.v.Get(it.ID)
	now = now.Add(48 * time.Hour)
	must(t, a, app(), "delete", map[string]string{"id": it.ID}, nil)
	if two, _, _ := a.v.Get(it.ID); two.Deleted != one.Deleted {
		t.Fatal("los 30 días han vuelto a empezar")
	}
}

func TestImportarNoPierdeNiBorra(t *testing.T) {
	a := openVault(t)
	path := filepath.Join(t.TempDir(), "bitwarden.csv")
	write := func(rows string) {
		os.WriteFile(path, []byte("folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp\n"+rows), 0o600)
	}
	write(",1,login,Google,,PIN: 1234,0,\"https://google.com,https://youtube.com\",ana,clave,\n" +
		",,note,Wifi,uno,,0,,,,\n,,note,Caja fuerte,dos,,0,,,,\n,,login,Solo 2FA,,,0,,,,JBSWY3DPEHPK3PXP\n,,login,Sin nada,,,0,,,,\n")
	var r ImportResult
	must(t, a, app(), "import", map[string]any{"path": path, "wipe": true}, &r)
	if r.Added != 4 || len(r.Left) != 1 || r.Wiped || r.WipeErr {
		t.Fatalf("%+v", r)
	}
	if _, err := os.Stat(path); err != nil {
		t.Fatal("se ha borrado el archivo con algo dentro que no se ha traído")
	}
	must(t, a, app(), "import", map[string]any{"path": path}, &r)
	if r.Added != 0 || r.Dupes != 4 {
		t.Fatalf("la segunda vez: %+v", r)
	}
	// La misma cuenta con algo nuevo no se salta.
	write(",,login,Google,con una nota nueva,,0,https://google.com,ana,clave,\n")
	must(t, a, app(), "import", map[string]any{"path": path, "wipe": true}, &r)
	if r.Added != 1 || !r.Wiped {
		t.Fatalf("con nota nueva: %+v", r)
	}
	// Si no se puede borrar, se dice.
	write(",,login,Otra,,,0,https://otra.es,ana,clave,\n")
	f, err := os.Open(path) // abierto en otro programa
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	must(t, a, app(), "import", map[string]any{"path": path, "wipe": true}, &r)
	if _, err := os.Stat(path); err == nil && !r.WipeErr {
		t.Fatalf("sigue ahí y no lo dice: %+v", r)
	}
	var info ExportInfo
	must(t, a, app(), "exportInfo", nil, &info)
	if info.Entries != 6 || info.Cards != 0 {
		t.Fatalf("%+v", info)
	}
}

func TestAbrirWeb(t *testing.T) {
	for u, want := range map[string]bool{"https://banco.es": true, "http://192.168.1.1": true, "http://router/": true, "HTTPS://A.ES": true,
		"https://*.banco.es": false, "file:///C:/Windows": false, "javascript:alert(1)": false, "calc.exe": false, "": false} {
		if isWebURL(u) != want {
			t.Errorf("%q: %v", u, !want)
		}
	}
}

// Al cerrarse la bóveda (o el programa), lo copiado no espera a su tiempo.
func TestLoCopiadoSeVaAlCerrar(t *testing.T) {
	a := newTestAgent(t)
	must(t, a, app(), "create", map[string]any{"master": testMaster}, nil)
	oldSet, oldClear := clipSet, clipClear
	defer func() { clipSet, clipClear = oldSet, oldClear }()
	clipSet = func(string, bool) (uint32, error) { return 77, nil }
	var got []uint32
	clipClear = func(s uint32) { got = append(got, s) }
	if _, err := a.copySecret("una"); err != nil {
		t.Fatal(err)
	}
	a.lockNow("salir")
	if len(got) != 1 || got[0] != 77 {
		t.Fatalf("no se ha vaciado el portapapeles antes de salir: %v", got)
	}
	a.lockNow("salir") // ya no hay nada suyo que quitar
	if len(got) != 2 || got[1] != 0 {
		t.Fatalf("toca lo que ha copiado otro: %v", got)
	}
}
