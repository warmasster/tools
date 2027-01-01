package main

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func copia(allow string, stats int) []byte {
	return []byte(fmt.Sprintf(`{"app":"TurboBLOCK","version":"1.1.4","saved":"2026-12-31T10:00:00Z","settings":{"allow":[%q],"popupAllow":["foro.example"],"userFilters":"! nota\n||uno.com^\n\nweb.com##.x"},"statsTotal":{"ads":%d}}`, allow, stats))
}

func TestCopiaSoloSiCambianLosAjustes(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "copias")
	if l := listCopias(dir); l == nil || len(l) != 0 {
		t.Fatalf("sin carpeta tiene que salir una lista vacía, no nil: %#v", l)
	}
	at := time.Date(2026, 12, 31, 10, 0, 0, 0, time.Local)
	save := func(raw []byte, after time.Duration) bool {
		t.Helper()
		ok, err := saveCopia(dir, raw, at.Add(after))
		if err != nil {
			t.Fatal(err)
		}
		return ok
	}
	if !save(copia("a.example", 1), 0) {
		t.Error("la primera se guarda")
	}
	if save(copia("a.example", 999), time.Hour) {
		t.Error("si solo cambian las estadísticas no hace falta otra copia")
	}
	if !save(copia("b.example", 1), 2*time.Hour) {
		t.Error("si cambian los ajustes, sí")
	}
	l := listCopias(dir)
	if len(l) != 2 || l[0].Name != "turboblock-20261231-120000.json" || l[0].Webs != 2 || l[0].Filters != 2 {
		t.Errorf("lista de copias (la más nueva primero): %+v", l)
	}
	if m, _ := filepath.Glob(filepath.Join(dir, "*.tmp")); len(m) > 0 {
		t.Errorf("quedan temporales: %v", m)
	}
}

func TestCopiaQueNoVale(t *testing.T) {
	dir := t.TempDir()
	for _, raw := range []string{``, `hola`, `{}`, `{"app":"Otra","settings":{}}`, `{"app":"TurboBLOCK"}`, `{"app":"TurboBLOCK","settings":{"allow":"no es una lista"}}`} {
		if ok, err := saveCopia(dir, []byte(raw), time.Now()); ok || err == nil {
			t.Errorf("%q no se tenía que guardar", raw)
		}
	}
	// Una estropeada en la carpeta no estorba a las buenas.
	os.WriteFile(filepath.Join(dir, "turboblock-20260101-000000.json"), []byte(`{"app":"Turbo`), 0o600)
	if ok, err := saveCopia(dir, copia("a.example", 1), time.Now()); !ok || err != nil {
		t.Fatalf("no se guarda: %v", err)
	}
	if l := listCopias(dir); len(l) != 1 {
		t.Errorf("salen %d copias y solo una se entiende", len(l))
	}
}

func TestCopiasViejas(t *testing.T) {
	dir := t.TempDir()
	at := time.Date(2026, 12, 1, 8, 0, 0, 0, time.Local)
	for d := 0; d < 20; d++ {
		for h := 0; h < 3; h++ {
			if _, err := saveCopia(dir, copia(fmt.Sprintf("d%dh%d.example", d, h), 1), at.AddDate(0, 0, d).Add(time.Duration(h)*time.Hour)); err != nil {
				t.Fatal(err)
			}
		}
	}
	names := copiaNames(dir)
	if len(names) != copiasNewest+copiasDays {
		t.Fatalf("quedan %d copias: %v", len(names), names)
	}
	if names[0] != "turboblock-20261220-100000.json" || names[copiasNewest-1] != "turboblock-20261219-090000.json" {
		t.Errorf("las últimas se guardan todas: %v", names[:copiasNewest])
	}
	days := map[string]bool{}
	for _, n := range names[copiasNewest:] {
		if days[n[:19]] {
			t.Errorf("de los días anteriores, una por día: %v", names[copiasNewest:])
		}
		days[n[:19]] = true
	}
}

func TestCopiaPorTrozos(t *testing.T) {
	dir := t.TempDir()
	// Eñes y emojis que caen justo en el corte.
	big := `{"app":"TurboBLOCK","settings":{"userFilters":"` + strings.Repeat("ñ🙂a", copiaPart/3) + `"}}`
	if _, err := saveCopia(dir, []byte(big), time.Now()); err != nil {
		t.Fatal(err)
	}
	name, got, parts := copiaNames(dir)[0], "", 0
	for from := 0; ; parts++ {
		s, next, err := copiaChunk(dir, name, from)
		if err != nil {
			t.Fatal(err)
		}
		if len(s) > copiaPart || !strings.HasPrefix(big[from:], s) {
			t.Fatalf("trozo %d mal: %d bytes", parts, len(s))
		}
		if got += s; next == 0 {
			break
		}
		from = next
	}
	if got != big || parts < 2 {
		t.Errorf("no sale entera: %d bytes de %d en %d trozos", len(got), len(big), parts+1)
	}
	for _, bad := range []string{"", "..", `..\secreto.json`, "../turboblock-20260101-000000.json", "otra.json", "turboblock-20260101-000000.json.tmp"} {
		if _, _, err := copiaChunk(dir, bad, 0); err == nil {
			t.Errorf("%q se sale de las copias", bad)
		}
	}
	if _, _, err := copiaChunk(dir, name, len(big)+1); err == nil {
		t.Error("más allá del final no hay nada que leer")
	}
}
