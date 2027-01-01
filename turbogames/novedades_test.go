package main

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"turbogames/internal/steam"
	"turbogames/internal/steamworks"
)

// Lo que se espera a que Steam entre: qué se le dice a la persona en cada caso.
func TestLoginWait(t *testing.T) {
	t0 := time.Unix(1790000000, 0)
	type at struct {
		sec            int
		running, ready bool
		want           waitStep
	}
	for name, steps := range map[string][]at{
		"entra a la primera":      {{1, true, false, waitMore}, {5, true, true, waitMore}, {20, true, true, waitMore}},
		"pide la contraseña":      {{2, true, true, waitMore}, {40, true, true, waitPassword}, {50, true, true, waitMore}, {250, true, true, waitTooLong}},
		"se está poniendo al día": {{5, true, false, waitMore}, {25, true, false, waitUpdating}, {60, true, false, waitMore}, {70, false, false, waitMore}, {80, true, false, waitMore}, {400, true, true, waitMore}, {435, true, true, waitPassword}},
		"se cierra":               {{5, true, true, waitMore}, {10, false, false, waitMore}, {49, false, false, waitMore}, {51, false, false, waitClosed}},
	} {
		w := loginWait{start: t0, askAfter: 30 * time.Second}
		for _, s := range steps {
			if got := w.step(t0.Add(time.Duration(s.sec)*time.Second), s.running, s.ready); got != s.want {
				t.Errorf("%s, a los %d s: %v en vez de %v", name, s.sec, got, s.want)
			}
		}
	}
}

func TestPrefStore(t *testing.T) {
	p := filepath.Join(t.TempDir(), "preferidos.json")
	a := &App{prefs: loadPrefStore(p)}
	if err := a.SetGameAccount(730, "Mi_Cuenta"); err != nil {
		t.Fatal(err)
	}
	if err := a.SetAccountOrder([]string{"B", "a", "b", ""}); err != nil {
		t.Fatal(err)
	}
	// tres ratos distintos y una segunda partida la misma tarde
	const day = 86400
	s := a.prefs
	if prev := s.played(map[uint32]int64{730: 10 * day}); len(prev) != 0 {
		t.Fatalf("%v", prev)
	}
	s.played(map[uint32]int64{730: 12 * day})
	if prev := s.played(map[uint32]int64{730: 12*day + 3600}); prev[730] != 10*day {
		t.Fatalf("la misma tarde: %v", prev)
	}
	if prev := s.played(map[uint32]int64{730: 14 * day}); prev[730] != 12*day+3600 {
		t.Fatalf("%v", prev)
	}

	b := &App{prefs: loadPrefStore(p)}
	if got := b.prefs.account(730); got != "mi_cuenta" {
		t.Fatalf("cuenta %q", got)
	}
	accs := []Account{{Key: "a"}, {Key: "b"}, {Key: "nueva"}}
	b.orderAccounts(accs)
	if accs[0].Order != 2 || accs[1].Order != 1 || accs[2].Order != 3 {
		t.Fatalf("%+v", accs)
	}
	if prev := b.prefs.played(nil); len(prev) != 0 {
		t.Fatal(prev)
	}
	_ = b.SetGameAccount(730, "")
	if got := loadPrefStore(p).account(730); got != "" {
		t.Fatalf("sigue con %q", got)
	}
}

// Los juegos de un disco que no está no salen como «sin instalar», sino como «away».
func TestAwayDisk(t *testing.T) {
	dir := steamGrande(t, 20)
	escribe(t, filepath.Join(dir, "config", "libraryfolders.vdf"), fmt.Sprintf(
		"\"libraryfolders\"\n{\n\t\"0\"\n\t{\n\t\t\"path\"\t\t\"%s\"\n\t}\n\t\"1\"\n\t{\n\t\t\"path\"\t\t\"%s\"\n\t\t\"apps\"\n\t\t{\n\t\t\t\"%d\"\t\t\"100\"\n\t\t}\n\t}\n}\n",
		strings.ReplaceAll(dir, `\`, `\\`), strings.ReplaceAll(filepath.Join(dir, "disco-quitado"), `\`, `\\`), granAppID(3)))
	_ = saveJSON(filepath.Join(dataDir(), "ajustes.json"), Settings{SteamDir: dir})
	g, err := NewApp().Games()
	if err != nil {
		t.Fatal(err)
	}
	away := 0
	for _, x := range g.Games {
		if x.State == "away" {
			away++
			if x.AppID != granAppID(3) || x.Installed || !strings.HasSuffix(x.Library, "disco-quitado") {
				t.Errorf("%+v", x)
			}
		}
	}
	if away != 1 {
		t.Fatalf("%d en un disco quitado", away)
	}
}

func TestModsReady(t *testing.T) {
	dir := steamGrande(t, 5)
	a := &App{in: &steam.Install{Dir: dir}}
	r, err := a.ModsReady(granAppID(0), []uint64{2500000000, 2500000013, 77, 77})
	if err != nil || r.Total != 3 || r.Ready != 2 || len(r.Waiting) != 1 || r.Waiting[0] != 77 {
		t.Fatalf("%+v %v", r, err)
	}
}

// Los que necesita un mod, y los que necesitan esos, sin repetir ni dar vueltas.
func TestModNeeds(t *testing.T) {
	a := testApp(t, map[uint64]steamworks.Item{}, nil)
	a.wcache.put([]steamworks.Item{
		{ID: 1, Title: "Uno", Children: []uint64{2, 3}}, {ID: 2, Title: "Dos", Children: []uint64{3, 4}},
		{ID: 3, Title: "Tres"}, {ID: 4, Title: "Cuatro", Children: []uint64{1}},
	}, true)
	var got []string
	for _, m := range a.ModNeeds(5, []uint64{1}) {
		got = append(got, m.Title)
	}
	if strings.Join(got, " ") != "Dos Tres Cuatro" {
		t.Fatal(got)
	}
	if r := a.ModNeeds(5, []uint64{3}); r == nil || len(r) != 0 {
		t.Fatalf("%v", r)
	}
}

func TestParseServerLists(t *testing.T) {
	fake := map[uint64]steamworks.Item{
		2392709985: {AppID: zomboid, Title: "Tsar's Common Library"}, 2282429356: {AppID: zomboid, Title: "Autotsar"},
		111111: {AppID: 294100, Title: "Harmony"}, 222222: {AppID: 294100, Title: "HugsLib"},
	}
	for name, c := range map[string]struct {
		text string
		app  uint32
		n    int
	}{
		"línea de servidor":      {"Mods=tsarslib;autotsar\nWorkshopItems=2392709985;2282429356\nMap=Muldraugh, KY", zomboid, 2},
		"con espacios":           {"workshopitems = 2392709985; 2282429356 ;", zomboid, 2},
		"números con comas":      {"111111, 222222", 294100, 2},
		"números con espacios":   {"111111 222222 111111", 294100, 2},
		"números con punto coma": {"111111;222222;", 294100, 2},
		"uno por línea":          {"111111\n222222", 294100, 2},
	} {
		d, err := testApp(t, fake, nil).ParsePreset(c.text)
		if err != nil || d.Preset.AppID != c.app || len(d.Preset.Mods) != c.n {
			t.Errorf("%s: %+v %v", name, d.Preset, err)
		}
	}
	if d, err := testApp(t, fake, nil).ParsePreset("quedamos a las 22, somos 14"); err == nil {
		t.Errorf("no hay mods ahí: %+v", d)
	}
}

func TestPresetServerList(t *testing.T) {
	dir := steamGrande(t, 5)
	a := testApp(t, nil, nil)
	a.in = &steam.Install{Dir: dir}
	ws := filepath.Join(dir, "steamapps", "workshop")
	escribe(t, filepath.Join(ws, "appworkshop_108600.acf"), "\"AppWorkshop\"\n{\n\t\"appid\"\t\t\"108600\"\n\t\"WorkshopItemsInstalled\"\n\t{\n\t\t\"555001\"\n\t\t{\n\t\t\t\"size\"\t\t\"1\"\n\t\t\t\"timeupdated\"\t\t\"1\"\n\t\t}\n\t}\n}\n")
	mods := filepath.Join(ws, "content", "108600", "555001", "mods")
	escribe(t, filepath.Join(mods, "Uno", "mod.info"), "name=Uno\r\nid=uno_b41\r\n")
	escribe(t, filepath.Join(mods, "Dos", "42", "mod.info"), "\ufeffid = dos\nid=dos\n")
	p, err := a.SavePreset(Preset{AppID: zomboid, Game: "Project Zomboid", Name: "Servidor", Mods: []PresetMod{{ID: 555001, Title: "Pack"}, {ID: 555002, Title: "Sin bajar"}}})
	if err != nil {
		t.Fatal(err)
	}
	l, err := a.PresetServerList(p.ID)
	if err != nil || l.Text != "WorkshopItems=555001;555002\nMods=dos;uno_b41\n" || len(l.Missing) != 1 || l.Missing[0] != "Sin bajar" {
		t.Fatalf("%+v %v", l, err)
	}
	q, _ := a.SavePreset(Preset{AppID: 294100, Game: "RimWorld", Name: "Otro", Mods: []PresetMod{{ID: 1}, {ID: 2}}})
	if l, _ = a.PresetServerList(q.ID); l.Text != "1;2" || len(l.Missing) != 0 {
		t.Fatalf("%+v", l)
	}
}

// Deshacer un borrado deja el preset igual que estaba, también después de reabrir.
func TestRestorePreset(t *testing.T) {
	a := testApp(t, nil, nil)
	p, err := a.SavePreset(Preset{AppID: 5, Game: "Juego", Name: "El mío", Auto: true, Source: "copia", Tags: []string{"coop"}, Mods: []PresetMod{{ID: 9, Title: "Nueve"}}})
	if err != nil {
		t.Fatal(err)
	}
	p.Created, p.Updated = 100, 200
	if err := a.DeletePreset(p.ID); err != nil {
		t.Fatal(err)
	}
	if err := a.RestorePreset(p); err != nil {
		t.Fatal(err)
	}
	got := loadPresetStore(a.presets.path).items
	if len(got) != 1 || fmt.Sprintf("%+v", *got[0]) != fmt.Sprintf("%+v", p) {
		t.Fatalf("%+v", got)
	}
	if err := a.RestorePreset(p); err != nil || len(a.Presets()) != 1 {
		t.Fatal("recuperarlo dos veces no lo repite")
	}
}

func TestSteamURLs(t *testing.T) {
	for u, ok := range map[string]bool{
		"steam://uninstall/730": true, "steam://open/downloads": true, "steam://install/730": true,
		"steam://uninstall/730/x": false, "steam://exit": false, "steam://run/730//-x": false, "steam://uninstall/": false,
	} {
		if steamURLRe.MatchString(u) != ok {
			t.Error(u)
		}
	}
}

// Lo que se guarda al llegar los datos de los mods se junta en una sola escritura.
func TestWsCacheSavesOnce(t *testing.T) {
	p := filepath.Join(t.TempDir(), "workshop.json")
	c := loadWsCache(p)
	c.put([]steamworks.Item{{ID: 1, Title: "Uno", Description: "[b]Hola[/b] a todos"}}, true)
	c.save()
	c.save()
	if _, err := os.Stat(p); err == nil {
		t.Fatal("no espera")
	}
	c.flush()
	e, ok := loadWsCache(p).get(1)
	if !ok || e.Item.Title != "Uno" || e.sum != "Hola a todos" {
		t.Fatalf("%+v", e)
	}
}
