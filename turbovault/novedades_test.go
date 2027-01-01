package main

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"turbovault/internal/totp"
	"turbovault/internal/vault"
)

const testOTP = "otpauth://totp/Tienda:ana?secret=JBSWY3DPEHPK3PXP&issuer=Tienda"

func getItem(t *testing.T, a *Agent, id string) (vault.Item, vault.Secret) {
	t.Helper()
	it, s, err := a.v.Get(id)
	if err != nil {
		t.Fatal(err)
	}
	return it, s
}

func copied() string {
	clipMu.Lock()
	defer clipMu.Unlock()
	return clipText
}

// ---------- buscar ----------

func TestBuscarEnNotasYCampos(t *testing.T) {
	a := openVault(t)
	n := put(t, a, vault.Item{Title: "Banco"}, vault.Secret{Password: "x", Notes: "El PIN del cajón es 4821, avisar a Begoña"})
	f := put(t, a, vault.Item{Title: "Gimnasio"}, vault.Secret{Password: "x", Fields: []vault.Field{{Name: "Número de socio", Value: "99887", Hidden: true}}})
	put(t, a, vault.Item{Title: "Begoña"}, vault.Secret{Password: "x", Notes: "begona"})
	find := func(q string) []Found {
		var out []Found
		must(t, a, app(), "find", map[string]string{"q": q}, &out)
		return out
	}
	if got := find("BEGONA"); !reflect.DeepEqual(got, []Found{{n.ID, "encontrado en las notas"}}) {
		t.Errorf("en las notas, y sin repetir la que ya sale por su nombre: %+v", got)
	}
	if got := find("numero socio"); !reflect.DeepEqual(got, []Found{{f.ID, "encontrado en el campo «Número de socio»"}}) {
		t.Errorf("en el nombre del campo: %+v", got)
	}
	if got := find("99887"); len(got) != 0 {
		t.Errorf("lo escondido en un campo no se busca: %+v", got)
	}
	if got := find("4821"); len(got) != 1 {
		t.Errorf("en la ventana sí se busca un número de una nota: %+v", got)
	}

	// Desde el navegador, ni números ni trozos de palabra: no se puede ir adivinando.
	b := ext()
	pairExt(t, a, b)
	search := func(q string) []MatchItem {
		var out []MatchItem
		must(t, a, b, "search", map[string]string{"q": q}, &out)
		return out
	}
	for _, q := range []string{"4821", "48", "goña", "del cajon es 4"} {
		if got := search(q); len(got) != 0 && got[0].Where != "" {
			t.Errorf("el navegador encuentra %q en una nota: %+v", q, got)
		}
	}
	if got := search("cajón"); len(got) != 1 || got[0].ID != n.ID || got[0].Where != "encontrado en las notas" {
		t.Errorf("una palabra entera sí: %+v", got)
	}
	if got := search("GIMNASIO"); len(got) != 1 || got[0].Where != "" {
		t.Errorf("por el nombre: %+v", got)
	}
}

// ---------- varias a la vez, etiquetas y volver atrás ----------

func TestVariasALaVez(t *testing.T) {
	a := openVault(t)
	x := put(t, a, vault.Item{Title: "x", Tags: []string{" Casa ", "casa", ""}}, vault.Secret{Password: "1"})
	y := put(t, a, vault.Item{Title: "y"}, vault.Secret{Password: "2"})
	if !reflect.DeepEqual(x.Tags, []string{"Casa"}) {
		t.Errorf("etiquetas sin limpiar: %q", x.Tags)
	}
	ids := []string{x.ID, y.ID}
	run := func(do, tag string, want int) {
		t.Helper()
		var n int
		must(t, a, app(), "bulk", map[string]any{"do": do, "ids": ids, "tag": tag}, &n)
		if n != want {
			t.Errorf("%s: %d, y eran %d", do, n, want)
		}
	}
	run("fav", "", 2)
	run("tag", "Casa", 1) // una ya la tenía
	if it, _ := getItem(t, a, y.ID); !it.Fav || len(it.Tags) != 1 {
		t.Errorf("%+v", it)
	}
	run("delete", "", 2)
	run("untrash", "", 2)
	run("delete", "", 2)
	run("purge", "", 2)
	if _, err := do(t, a, app(), "bulk", map[string]any{"do": "otra", "ids": ids}); code(err) != "invalid" {
		t.Error("orden rara:", err)
	}
	if _, err := do(t, a, ext(), "bulk", map[string]any{"do": "purge", "ids": ids}); err == nil {
		t.Error("el navegador puede borrar")
	}
}

func TestVolverALaDeAntes(t *testing.T) {
	a := openVault(t)
	it := put(t, a, vault.Item{Title: "x"}, vault.Secret{Password: "la-primera"})
	it.Title = "x"
	put(t, a, it, vault.Secret{Password: "la-segunda"})
	_, s := getItem(t, a, it.ID)
	if len(s.History) != 1 {
		t.Fatalf("historial: %+v", s.History)
	}
	args := map[string]any{"id": it.ID, "index": 0, "until": s.History[0].Until}
	must(t, a, app(), "revert", args, nil)
	_, s = getItem(t, a, it.ID)
	if s.Password != "la-primera" || len(s.History) != 1 || s.History[0].Password != "la-segunda" {
		t.Errorf("%+v", s)
	}
	args["until"] = int64(1)
	if _, err := do(t, a, app(), "revert", args); code(err) != "stale" {
		t.Error("con un historial que ha cambiado:", err)
	}
}

// ---------- códigos ----------

func TestCodigos(t *testing.T) {
	a := openVault(t)
	it := put(t, a, vault.Item{Title: "Tienda"}, vault.Secret{Password: "x", TOTP: testOTP})
	put(t, a, vault.Item{Title: "Sin 2FA"}, vault.Secret{Password: "x"})
	now := time.Unix(1_800_000_003, 0)
	rows, err := a.codes(now)
	k, _ := totp.Parse(testOTP)
	if err != nil || len(rows) != 1 || rows[0] != (CodeRow{it.ID, k.CodeAt(now), k.CodeAt(now.Add(30 * time.Second)), 27, 30}) {
		t.Fatalf("%+v %v", rows, err)
	}
	must(t, a, app(), "copy", map[string]string{"id": it.ID, "field": "totp:next"}, nil)
	if c := copied(); c != nextCode(k, time.Now()) && c != k.CodeAt(time.Now()) {
		t.Errorf("no ha copiado el siguiente: %q", c)
	}
	var test TOTPTest
	must(t, a, app(), "testTotp", map[string]string{"secret": testOTP}, &test)
	if test.Issuer != "Tienda" || test.Account != "ana" || len(test.Code) != 6 {
		t.Errorf("%+v", test)
	}
}

func TestCodigosDeRecuperacion(t *testing.T) {
	a := openVault(t)
	it := put(t, a, vault.Item{Title: "Tienda"}, vault.Secret{Password: "x", Recovery: []vault.RecoveryCode{{Code: " aaaa-1111 "}, {Code: "bbbb-2222"}, {Code: "aaaa-1111"}, {Code: ""}}})
	_, s := getItem(t, a, it.ID)
	if len(s.Recovery) != 2 {
		t.Fatalf("sin limpiar: %+v", s.Recovery)
	}
	var out struct{ Left, ClearIn int }
	must(t, a, app(), "recovery", map[string]any{"id": it.ID, "code": "aaaa-1111", "used": true}, &out)
	if out.Left != 1 || out.ClearIn == 0 || copied() != "aaaa-1111" {
		t.Errorf("%+v %q", out, copied())
	}
	must(t, a, app(), "recovery", map[string]any{"id": it.ID, "code": "aaaa-1111", "used": false}, &out)
	if out.Left != 2 {
		t.Errorf("al desmarcarlo: %+v", out)
	}
	old := clipSet
	clipSet = func(string, bool) (uint32, error) { return 0, errors.New("ocupado") }
	_, err := do(t, a, app(), "recovery", map[string]any{"id": it.ID, "code": "bbbb-2222", "used": true})
	clipSet = old
	if _, s = getItem(t, a, it.ID); err == nil || s.Recovery[1].Used {
		t.Errorf("no se ha copiado y lo da por gastado: %+v %v", s.Recovery, err)
	}
	// Al exportar no se pierden.
	path := filepath.Join(t.TempDir(), "sale.csv")
	must(t, a, app(), "export", map[string]string{"path": path, "master": testMaster}, nil)
	if b, _ := os.ReadFile(path); !strings.Contains(string(b), "bbbb-2222") {
		t.Error("el CSV no lleva los códigos de recuperación")
	}
}

// ---------- salud ----------

func TestSaludDeCasaEIgnoradas(t *testing.T) {
	a := openVault(t)
	put(t, a, vault.Item{Title: "Router", URLs: []string{"http://192.168.1.1"}}, vault.Secret{Password: "Kx9#mQ2$vLp7@wRt"})
	put(t, a, vault.Item{Title: "Impresora", URLs: []string{"http://impresora.local"}}, vault.Secret{Password: "Hj4%nB8&cXz1!sDf"})
	w := put(t, a, vault.Item{Title: "Foro", URLs: []string{"http://foro.example"}}, vault.Secret{Password: "Yt6(gM3)kWq5=pLn"})
	read := func() Health {
		var h Health
		must(t, a, app(), "health", nil, &h)
		return h
	}
	h := read()
	if len(h.Insecure) != 1 || h.Insecure[0].ID != w.ID {
		t.Fatalf("las de casa no cuentan: %+v", h.Insecure)
	}
	before := h.Score
	must(t, a, app(), "ignore", map[string]any{"ids": []string{w.ID}, "kinds": []string{"insecure"}, "on": true}, nil)
	h = read()
	if len(h.Insecure) != 0 || h.Score <= before || !reflect.DeepEqual(h.Ignored, []string{w.ID}) {
		t.Errorf("ignorada: %+v (%d antes)", h, before)
	}
	must(t, a, app(), "ignore", map[string]any{"ids": []string{w.ID}, "kinds": []string{"insecure"}, "on": false}, nil)
	if h = read(); len(h.Insecure) != 1 {
		t.Error("no vuelve a avisar")
	}
}

func TestSaludTarjetas(t *testing.T) {
	a := openVault(t)
	now := time.Now()
	card := func(title string, months int) vault.Item {
		d := time.Date(now.Year(), now.Month()+time.Month(months), 1, 0, 0, 0, 0, time.UTC)
		return put(t, a, vault.Item{Title: title, Type: vault.TypeCard}, vault.Secret{Card: &vault.Card{Number: "4111111111111111", ExpMonth: d.Format("01"), ExpYear: d.Format("2006")}})
	}
	card("caducada", -1)
	soon := card("pronto", 2)
	card("lejos", 3)
	var h Health
	must(t, a, app(), "health", nil, &h)
	if len(h.Cards) != 2 || h.Cards[0].Title != "caducada" || !strings.HasPrefix(h.Cards[0].Note, "Caducó") || h.Cards[1].ID != soon.ID || !strings.HasPrefix(h.Cards[1].Note, "Caduca en") {
		t.Errorf("%+v", h.Cards)
	}
}

func TestRepasoDePeorAMejor(t *testing.T) {
	a := openVault(t)
	good := "Kx9#mQ2$vLp7@wRt"
	weak := put(t, a, vault.Item{Title: "Débil"}, vault.Secret{Password: "1234"})
	r1 := put(t, a, vault.Item{Title: "Repe 1"}, vault.Secret{Password: good})
	put(t, a, vault.Item{Title: "Repe 2"}, vault.Secret{Password: good})
	leak := put(t, a, vault.Item{Title: "Filtrada"}, vault.Secret{Password: "Hj4%nB8&cXz1!sDf"})
	half := put(t, a, vault.Item{Title: "A medias"}, vault.Secret{Password: "Yt6(gM3)kWq5=pLn"})
	put(t, a, vault.Item{Title: "Bien"}, vault.Secret{Password: "Pw2]dF7[zRk9+vJb"})
	a.mu.Lock()
	a.breachAt, a.breached = 1, map[string]int{leak.ID: 40}
	a.mu.Unlock()
	must(t, a, app(), "pending", map[string]string{"id": half.ID, "password": "La-Nueva-88"}, nil)
	order := func() string {
		var h Health
		must(t, a, app(), "health", nil, &h)
		var l []string
		for _, f := range h.Fix {
			l = append(l, f.Title)
		}
		return strings.Join(l, " > ")
	}
	if got := order(); got != "A medias > Filtrada > Repe 1 > Repe 2 > Débil" {
		t.Fatal(got)
	}
	// Mientras no se confirma, la de siempre sigue siendo la buena; al confirmar, la nueva.
	it, s := getItem(t, a, half.ID)
	if s.Password != "Yt6(gM3)kWq5=pLn" || pendingOf(&s) != "La-Nueva-88" {
		t.Fatalf("%+v", s)
	}
	s.Password = pendingOf(&s)
	put(t, a, it, s)
	if _, s = getItem(t, a, half.ID); s.Password != "La-Nueva-88" || pendingOf(&s) != "" || len(s.History) != 1 {
		t.Errorf("al confirmar: %+v", s)
	}
	must(t, a, app(), "pending", map[string]string{"id": weak.ID, "password": "otra"}, nil)
	must(t, a, app(), "pending", map[string]string{"id": weak.ID, "password": ""}, nil)
	if _, s = getItem(t, a, weak.ID); len(s.Fields) != 0 {
		t.Errorf("al saltarla queda rastro: %+v", s.Fields)
	}
	must(t, a, app(), "ignore", map[string]any{"ids": []string{r1.ID}, "kinds": []string{"reused"}, "on": true}, nil)
	if got := order(); got != "Filtrada > Débil" {
		t.Error("sin la ignorada, la otra ya no está repetida:", got)
	}
}

// ---------- importar ----------

func TestImportarEligiendo(t *testing.T) {
	a := openVault(t)
	put(t, a, vault.Item{Title: "Tienda", URLs: []string{"https://tienda.example"}, Username: "ana"}, vault.Secret{Password: "igual"})
	put(t, a, vault.Item{Title: "Foro", URLs: []string{"https://foro.example"}, Username: "ana"}, vault.Secret{Password: "la-mia"})
	path := filepath.Join(t.TempDir(), "sale.csv")
	csv := "name,url,username,password\nTienda,https://tienda.example,ana,igual\nForo,https://foro.example,ana,otra-clave\nNueva,https://nueva.example,luis,secreta-1\nSolo nombre,,,\n,,,\n"
	os.WriteFile(path, []byte(csv), 0o600)
	raw, err := do(t, a, app(), "importPlan", map[string]string{"path": path})
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(raw), "secreta-1") || strings.Contains(string(raw), "otra-clave") {
		t.Fatal("la vista previa lleva las contraseñas: " + string(raw))
	}
	var p ImportPlan
	json.Unmarshal(raw, &p)
	if p.Dupes != 1 || p.Skipped != 1 || len(p.Left) != 1 || len(p.Rows) != 2 || !p.Rows[0].Other || p.Rows[1].Other || p.Rows[1].Host != "nueva.example" {
		t.Fatalf("%+v", p)
	}
	if items, _ := a.v.Items(false); len(items) != 2 {
		t.Fatal("mirar el archivo ya ha importado")
	}
	var r ImportResult
	must(t, a, app(), "import", map[string]any{"path": path, "mark": p.Mark, "pick": []int{1, 1, 99, -1}}, &r)
	if r.Added != 1 {
		t.Fatalf("%+v", r)
	}
	if saved, _ := filepath.Glob(filepath.Join(filepath.Dir(vaultPath()), "boveda.antes-de-importar-*.tvault")); len(saved) != 1 {
		t.Errorf("sin copia de antes: %v", saved)
	}
	os.WriteFile(path, []byte(csv+"Otra,https://otra.example,x,y\n"), 0o600)
	if _, err := do(t, a, app(), "import", map[string]any{"path": path, "mark": p.Mark, "pick": []int{0}}); code(err) != "stale" {
		t.Error("el archivo ha cambiado y lo importa:", err)
	}
	if _, err := do(t, a, app(), "importPlan", map[string]string{"path": path + ".no"}); code(err) != "invalid" {
		t.Error(err)
	}
}

// Lo que se da por repetido se pierde con el archivo: solo si no trae nada que falte.
func TestImportarNoDaPorRepetido(t *testing.T) {
	a := openVault(t)
	put(t, a, vault.Item{Title: "Google", URLs: []string{"https://accounts.google.com"}, Username: "ana"},
		vault.Secret{Password: "x", Notes: "El PIN es 12345", Fields: []vault.Field{{Name: "PIN", Value: "1234"}}})
	put(t, a, vault.Item{Title: "Visa", Type: vault.TypeCard}, vault.Secret{Card: &vault.Card{Number: "4111111111111111", Holder: "Ana"}})
	login := func(uri, notes, field string) string {
		return fmt.Sprintf(`{"type":1,"name":"Google","notes":%q,"fields":[{"name":"PIN","value":%q}],"login":{"uris":[{"uri":"https://accounts.google.com"},{"uri":%q}],"username":"ana","password":"x"}}`, notes, field, uri)
	}
	card := func(holder, year string) string {
		return fmt.Sprintf(`{"type":3,"name":"Visa","card":{"cardholderName":%q,"number":"4111111111111111","expMonth":"8","expYear":%q}}`, holder, year)
	}
	for _, c := range []struct {
		what, item string
		dupe       bool
	}{
		{"todo igual", login("https://accounts.google.com/otra", "El PIN es 12345", "1234"), true},
		{"otra web, aunque su nombre esté dentro de la que hay", login("https://google.com", "", "1234"), false},
		{"otra nota, aunque esté dentro de la que hay", login("https://accounts.google.com", "PIN es 1234", "1234"), false},
		{"otro campo, aunque empiece igual", login("https://accounts.google.com", "", "12"), false},
		{"la tarjeta con su caducidad", card("ANA", "2030"), false},
		{"la tarjeta con otro titular", card("Luis", "2030"), false},
	} {
		path := filepath.Join(t.TempDir(), "bw.json")
		os.WriteFile(path, []byte(`{"encrypted":false,"items":[`+c.item+`]}`), 0o600)
		var p ImportPlan
		must(t, a, app(), "importPlan", map[string]string{"path": path}, &p)
		if (p.Dupes == 1) != c.dupe || (len(p.Rows) == 1) == c.dupe {
			t.Errorf("%s: %+v", c.what, p)
		}
		if !c.dupe && (len(p.Rows) != 1 || !p.Rows[0].More || p.Rows[0].Other) {
			t.Errorf("%s: no dice que ya está y trae algo más: %+v", c.what, p.Rows)
		}
	}
}

func TestImportarBitwarden(t *testing.T) {
	a := openVault(t)
	path := filepath.Join(t.TempDir(), "bw.json")
	os.WriteFile(path, []byte(`{"encrypted":false,"items":[
		{"type":3,"name":"Visa","card":{"cardholderName":"ANA","number":"4111111111111111","expMonth":"8","expYear":"2030","code":"123"}},
		{"type":3,"name":"A medias","card":{"cardholderName":"ANA","number":"4111"}},
		{"type":1,"name":"Tienda","login":{"uris":[{"uri":"tienda.example"}],"username":"ana","password":"x"},"passwordHistory":[{"lastUsedDate":"2025-03-01T10:00:00Z","password":"vieja"}]}]}`), 0o600)
	var r ImportResult
	must(t, a, app(), "import", map[string]any{"path": path}, &r)
	items, _ := a.v.Items(false)
	kinds := map[string]string{}
	for _, it := range items {
		_, s := getItem(t, a, it.ID)
		kinds[it.Title] = fmt.Sprintf("%s %v %d", it.Type, s.Card != nil, len(s.Fields)+len(s.History))
	}
	want := map[string]string{"Visa": "card true 0", "A medias": "note false 2", "Tienda": "login false 1"}
	if r.Added != 3 || !reflect.DeepEqual(kinds, want) {
		t.Errorf("%+v %v", r, kinds)
	}
	must(t, a, app(), "import", map[string]any{"path": path}, &r)
	if r.Added != 0 || r.Dupes != 3 {
		t.Errorf("la segunda vez: %+v", r)
	}
}

// ---------- restaurar ----------

func TestElegirQueTraer(t *testing.T) {
	a := openVault(t)
	put(t, a, vault.Item{Title: "Está en las dos"}, vault.Secret{Password: "x"})
	gone := put(t, a, vault.Item{Title: "Se borró"}, vault.Secret{Password: "y"})
	dir := t.TempDir()
	path, err := a.backupTo(dir, 0)
	if err != nil {
		t.Fatal(err)
	}
	must(t, a, app(), "bulk", map[string]any{"do": "delete", "ids": []string{gone.ID}}, nil)
	must(t, a, app(), "bulk", map[string]any{"do": "purge", "ids": []string{gone.ID}}, nil)
	put(t, a, vault.Item{Title: "Solo aquí"}, vault.Secret{Password: "z"})
	args := map[string]any{"path": path, "master": testMaster}
	raw, err := do(t, a, app(), "checkBackup", args)
	if err != nil {
		t.Fatal(err)
	}
	var p RestorePlan
	json.Unmarshal(raw, &p)
	if !p.Compared || len(p.Missing) != 1 || p.Missing[0].Title != "Solo aquí" || len(p.Rows) != 1 || p.Rows[0].Item.Title != "Se borró" || p.Same != 1 {
		t.Fatalf("%s", raw)
	}
	if strings.Contains(string(raw), "\"password\"") {
		t.Error("la comparación lleva contraseñas")
	}
	if _, err := do(t, a, app(), "merge", args); code(err) != "invalid" {
		t.Error("sin elegir nada:", err)
	}
	var done MergeDone
	args["keys"] = []string{p.Rows[0].Key}
	must(t, a, app(), "merge", args, &done)
	if done.Added != 1 || done.Saved == "" {
		t.Errorf("%+v", done)
	}
	if _, err := os.Stat(done.Saved); err != nil {
		t.Error("no está la copia de antes:", err)
	}
	if items, _ := a.v.Items(false); len(items) != 3 {
		t.Errorf("quedan %d", len(items))
	}
	args["master"] = "no-es-esta"
	if _, err := do(t, a, app(), "checkBackup", args); code(err) != "wrong" {
		t.Error(err)
	}
	// Cerrada: se dice qué hay en la copia, sin comparar.
	a.lockNow("manual")
	args["master"] = testMaster
	must(t, a, app(), "checkBackup", args, &p)
	if p.Compared {
		t.Error("compara con la bóveda cerrada")
	}
	if _, err := do(t, a, app(), "merge", args); code(err) != "locked" {
		t.Error("junta con la bóveda cerrada:", err)
	}
}

// ---------- sesión y ajustes ----------

func TestSeguirAbierta(t *testing.T) {
	a := openVault(t)
	near := time.Now().Add(20 * time.Second)
	a.mu.Lock()
	a.expires = near
	a.mu.Unlock()
	if _, err := do(t, a, ext(), "extend", nil); err == nil {
		t.Error("el navegador puede alargarla")
	}
	must(t, a, app(), "extend", nil, nil)
	a.mu.Lock()
	left := time.Until(a.expires)
	a.mu.Unlock()
	if left < 9*time.Minute {
		t.Errorf("quedan %v", left)
	}
	must(t, a, app(), "setSettings", map[string]any{"sessionFixed": true, "sortBy": "used", "backupQuiet": 5}, nil)
	if s := getSettings(); !s.SessionFixed || s.SortBy != "used" || s.BackupQuiet != 5 {
		t.Errorf("%+v", s)
	}
	if _, err := do(t, a, app(), "extend", nil); code(err) != "denied" {
		t.Error("alarga con el corte fijo:", err)
	}
	must(t, a, app(), "setSettings", map[string]any{"sortBy": "inventado"}, nil)
	if getSettings().SortBy != "name" {
		t.Error("orden que no existe")
	}
}

func TestCuantasCopias(t *testing.T) {
	a := openVault(t)
	var l []TargetStatus
	must(t, a, app(), "addBackupTarget", map[string]any{"path": t.TempDir(), "keep": 10}, &l)
	must(t, a, app(), "setBackupKeep", map[string]any{"id": l[0].ID, "keep": 30}, &l)
	if l[0].Keep != 30 || getSettings().Backups[0].Keep != 30 {
		t.Errorf("%+v", l)
	}
	if _, err := do(t, a, app(), "setBackupKeep", map[string]any{"id": l[0].ID, "keep": 0}); code(err) != "invalid" {
		t.Error(err)
	}
}

// ---------- leer el QR ----------

func TestElegirQR(t *testing.T) {
	const migr = "otpauth-migration://offline?data=abc"
	for _, c := range []struct {
		in   []string
		want string
		err  error
	}{
		{nil, "", errNoQR},
		{[]string{"https://tienda.example"}, "", errOtherQR},
		{[]string{"otpauth://totp/x?secret=1"}, "", errOtherQR},
		{[]string{migr}, "", errMoveQR},
		{[]string{"https://tienda.example", testOTP, testOTP}, testOTP, nil},
		{[]string{testOTP, strings.Replace(testOTP, "JBSW", "JBSX", 1)}, "", errManyQR},
	} {
		if got, err := pickOTP(c.in); got != c.want || err != c.err {
			t.Errorf("%v: %q %v", c.in, got, err)
		}
	}
}

// Con una pantalla de mentira: se lee, y no queda copia de lo que se veía.
func TestQRDeLaPantalla(t *testing.T) {
	old := takeShots
	defer func() { takeShots = old }()
	px := []byte{9, 9, 9, 9}
	takeShots = func() ([]shot, error) { return []shot{{2, 2, px}}, nil }
	a := &App{}
	if _, err := a.ReadScreenQR(); err != errNoQR {
		t.Error(err)
	}
	if !reflect.DeepEqual(px, make([]byte, 4)) {
		t.Error("lo que se veía sigue en memoria")
	}
	takeShots = func() ([]shot, error) { return nil, errors.New("access denied") }
	if _, err := a.ReadScreenQR(); err == nil || strings.Contains(err.Error(), "denied") {
		t.Error(err)
	}
	if _, err := a.ReadImageQR("no es base64", 2, 2); err == nil {
		t.Error("imagen rara")
	}
	if _, err := a.ReadImageQR(base64.StdEncoding.EncodeToString(px), 2, 3); err == nil {
		t.Error("medidas que no cuadran")
	}
	if got := toGray([]byte{0, 0, 0, 0, 255, 255, 255, 0}); got[0] != 0 || got[1] < 250 {
		t.Error(got)
	}
}
