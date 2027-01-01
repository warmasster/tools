package main

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"turbogames/internal/steam"
	"turbogames/internal/steamworks"
	"turbogames/internal/vault"
)

// Quitar mods de uno en uno no gasta las copias automáticas: con la primera basta mientras
// tenga todo lo que hay ahora.
func TestAutoBackupOncePerSpree(t *testing.T) {
	a := testApp(t, nil, nil)
	have := []uint64{1, 2, 3, 4, 5, 6, 7, 8}
	first, err := a.autoBackup(55, have)
	if err != nil {
		t.Fatal(err)
	}
	for len(have) > 1 {
		have = have[1:]
		p, err := a.autoBackup(55, have)
		if err != nil || p.ID != first.ID {
			t.Fatalf("otra copia con %d mods (%v)", len(have), err)
		}
	}
	// con uno nuevo que no está en la copia, sí hace falta otra
	if p, _ := a.autoBackup(55, []uint64{1, 99}); p.ID == first.ID {
		t.Fatal("falta el mod nuevo en la copia")
	}
	// y cada juego tiene las suyas
	if p, _ := a.autoBackup(66, []uint64{1}); p.ID == first.ID || p.AppID != 66 {
		t.Fatal("ha usado la copia de otro juego")
	}
	// pasado un rato, se hace una nueva
	a.presets.mu.Lock()
	for _, p := range a.presets.items {
		p.Created -= 3600
	}
	a.presets.mu.Unlock()
	if p, _ := a.autoBackup(55, []uint64{1, 2}); p.ID == first.ID {
		t.Fatal("una copia de hace una hora no vale")
	}
}

// Si la copia no llega al disco, se dice (y no se queda como si existiera).
func TestAutoBackupFailureIsReported(t *testing.T) {
	a := testApp(t, nil, nil)
	stop := filepath.Join(t.TempDir(), "archivo")
	if err := os.WriteFile(stop, nil, 0o644); err != nil {
		t.Fatal(err)
	}
	a.presets.path = filepath.Join(stop, "presets.json")
	if _, err := a.autoBackup(55, []uint64{1, 2}); err == nil {
		t.Fatal("no avisa")
	}
	if n := len(a.Presets()); n != 0 {
		t.Fatalf("queda una copia que no está guardada (%d)", n)
	}
	if _, err := a.autoBackup(55, []uint64{1, 2}); err == nil {
		t.Fatal("la segunda vez dice que está")
	}
}

// Un código con algo escrito detrás, o partido por el chat, se tiene que entender.
func TestCodeWithTextAfter(t *testing.T) {
	bad := 0
	for n := 1; n <= 20; n++ {
		p := Preset{AppID: 294100, Game: "RimWorld", Name: "Prueba " + strings.Repeat("ñ", n), Notes: strings.Repeat("nota ", n)}
		for i := 0; i < n; i++ {
			p.Mods = append(p.Mods, PresetMod{ID: uint64(818773962 + i*7919)})
		}
		code := encodeCode(p, codeNotes)
		old := strings.TrimSuffix(code, ".") // como los hacían las versiones anteriores
		for _, c := range []string{code, old} {
			for _, after := range []string{"", " ok", "\ngracias", " a", " ab", " abc", " pásamelo mañana", " https://steam.com/x", "\n\n¡listo!", "\r\nTGP1:roto", " _-_"} {
				for _, cut := range []int{0, 7, 30} {
					s := c
					if cut > 0 {
						s = c[:cut] + "\r\n  " + c[cut:]
					}
					d, ok := decodeCode("toma: " + s + after)
					if !ok || d.Name != p.Name || len(d.IDs) != n {
						bad++
						t.Errorf("n=%d corte=%d detrás=%q: ok=%v %+v", n, cut, after, ok, d.IDs)
					}
				}
			}
		}
	}
	if _, ok := decodeCode("TGP1:esto-no-es-un-codigo de verdad"); ok || bad > 0 {
		t.Errorf("fallan %d", bad)
	}
}

// Una colección con colecciones dentro se abre entera, aunque se incluyan entre ellas.
func TestNestedCollections(t *testing.T) {
	fake := map[uint64]steamworks.Item{}
	for _, id := range []uint64{1001, 1002, 1003, 1004} {
		fake[id] = steamworks.Item{AppID: 294100, Title: fmt.Sprint("Mod ", id)}
	}
	for _, id := range []uint64{900001, 900002, 900003} {
		fake[id] = steamworks.Item{AppID: 294100, Title: fmt.Sprint("Colección ", id)}
	}
	a := testApp(t, fake, map[uint64][]uint64{
		900001: {1001, 900002, 1004},
		900002: {1002, 900003, 1001},
		900003: {1003, 900001},
	})
	d, err := a.ParsePreset("https://steamcommunity.com/sharedfiles/filedetails/?id=900001")
	if err != nil {
		t.Fatal(err)
	}
	var got []uint64
	for _, m := range d.Preset.Mods {
		got = append(got, m.ID)
	}
	if fmt.Sprint(got) != "[1001 1002 1003 1004]" || d.Preset.Name != "Colección 900001" || d.Preset.Source != "coleccion" {
		t.Fatalf("%v %q %q", got, d.Preset.Name, d.Preset.Source)
	}
	if _, err := a.ParsePreset("900004"); err == nil {
		t.Log("un número suelto que no existe se cuenta como mod que falta")
	}
}

func TestAccountOf(t *testing.T) {
	users := []steam.LoginUser{{SteamID: steam.SteamID64(11), AccountName: "uno"}, {SteamID: steam.SteamID64(22), AccountName: "Dos"}}
	for id, want := range map[uint32]string{11: "uno", 22: "Dos", 33: ""} {
		if got := accountOf(users, id); got != want {
			t.Errorf("%d: %q", id, got)
		}
	}
}

// Olvidar una cuenta sin borrar lo de la bóveda la oculta: si se quitara, su contraseña se
// quedaría guardada sin que nada la enseñara.
func TestForgetKeepsWayToSecrets(t *testing.T) {
	dir := t.TempDir()
	a := testApp(t, nil, nil)
	a.settings = defaultSettings()
	a.metas = loadMetaStore(filepath.Join(dir, "cuentas.json"))
	a.vault = vault.Open(filepath.Join(dir, "boveda.dat"))
	if err := a.vault.Create("maestra-de-prueba"); err != nil {
		t.Fatal(err)
	}
	for _, n := range []string{"con_clave", "sin_clave"} {
		if _, err := a.AddManualAccount(n); err != nil {
			t.Fatal(err)
		}
	}
	if err := a.VaultSet("con_clave", vault.Entry{Password: "x1"}); err != nil {
		t.Fatal(err)
	}
	for _, n := range []string{"con_clave", "sin_clave"} {
		if err := a.ForgetAccount(n, ForgetOptions{}); err != nil {
			t.Fatal(err)
		}
	}
	if m, ok := a.metas.get("con_clave"); !ok || !m.Hidden {
		t.Errorf("la que tiene contraseña guardada ha desaparecido: %+v", m)
	}
	if _, ok := a.metas.get("sin_clave"); ok {
		t.Error("la que no tenía nada sigue")
	}
	if err := a.ForgetAccount("con_clave", ForgetOptions{Vault: true}); err != nil {
		t.Fatal(err)
	}
	if _, ok := a.metas.get("con_clave"); ok {
		t.Error("borrando también lo de la bóveda tiene que irse del todo")
	}
}

func TestTagLimitsAreSaid(t *testing.T) {
	a := testApp(t, nil, nil)
	a.mstore = loadModStore(filepath.Join(t.TempDir(), "mods.json"))
	long := "una-etiqueta-demasiado-larga-para-caber"
	if _, err := a.SetModTags([]uint64{1}, []string{long}, nil); err == nil {
		t.Error("mod: una larga se pierde sin decirlo")
	}
	if _, err := a.SetGameTags(1, []string{"bien", long}); err == nil {
		t.Error("juego: una larga se pierde sin decirlo")
	}
	if _, err := a.SavePreset(Preset{AppID: 1, Name: "p", Tags: []string{long}, Mods: []PresetMod{{ID: 9}}}); err == nil {
		t.Error("preset: una larga se pierde sin decirlo")
	}
	eight := []string{"a", "b", "c", "d", "e", "f", "g", "h"}
	if _, err := a.SetModTags([]uint64{1}, eight, nil); err != nil {
		t.Fatal(err)
	}
	if _, err := a.SetModTags([]uint64{1}, []string{"nueve"}, nil); err == nil {
		t.Error("la novena se pierde sin decirlo")
	}
	if _, err := a.SetModTags([]uint64{1, 2}, []string{"nueve"}, nil); err == nil {
		t.Error("varios a la vez: la novena se pierde sin decirlo")
	}
	if _, ok := a.mstore.Tags["2"]; ok {
		t.Error("dice que no ha cambiado nada y ha cambiado uno")
	}
	if out, err := a.SetModTags([]uint64{1}, []string{"nueve"}, []string{"a"}); err != nil || len(out["1"]) != 8 {
		t.Errorf("cambiar una por otra: %v %v", out, err)
	}
	// un preset que llega con etiquetas de más se recorta, no se rechaza
	d, err := a.ParsePreset(encodeCode(Preset{AppID: 1, Name: "p", Tags: append(eight, "i", long), Mods: []PresetMod{{ID: 900001}}}, codeNotes))
	if err != nil || len(d.Preset.Tags) != 8 {
		t.Errorf("recibido: %v %v", d.Preset.Tags, err)
	}
}

// En el archivo van las notas enteras; en el texto para un chat, hasta 500 letras.
func TestPresetNotesInFile(t *testing.T) {
	a := testApp(t, nil, nil)
	p, err := a.SavePreset(Preset{AppID: 1, Name: "p", Notes: strings.Repeat("ñ", 900), Mods: []PresetMod{{ID: 9}}})
	if err != nil {
		t.Fatal(err)
	}
	for notes, want := range map[int]int{codeNotes: 500, 4000: 900} {
		text, _ := a.presetText(p.ID, true, notes)
		d, ok := decodeCode(text)
		if !ok || len([]rune(d.Notes)) != want {
			t.Errorf("%d: %d letras", notes, len([]rune(d.Notes)))
		}
	}
}
