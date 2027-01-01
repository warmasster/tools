package main

import (
	"encoding/binary"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"turbogames/internal/steam"
	"turbogames/internal/steamworks"
)

// Un Steam inventado y grande, para medir y para que nada se vuelva lento sin que se note:
// 8 cuentas, 600 juegos jugados, 150 instalados, 900 mods y un appinfo.vdf con miles de fichas.
const (
	granCuentas = 8
	granJuegos  = 600
	granMods    = 900
)

func granAppID(i int) uint32   { return uint32(2000000 + i*10) }
func granSteamID(i int) string { return steam.SteamID64(uint32(1000 + i)) }
func escribe(t testing.TB, p, s string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(p, []byte(s), 0o644); err != nil {
		t.Fatal(err)
	}
}

// steamGrande crea la carpeta de Steam en una temporal, y deja los datos de TurboGAMES en otra.
func steamGrande(t testing.TB, fichas int) string {
	t.Helper()
	dir := t.TempDir()
	t.Setenv("APPDATA", t.TempDir())
	t.Setenv("LOCALAPPDATA", t.TempDir())
	escribe(t, filepath.Join(dir, "steam.exe"), "MZ")
	steam.StatusHook = func() steam.Status { return steam.Status{Running: true, PID: 1, ActiveUser: 1000} }
	antes := webDetailsFn
	webDetailsFn = func([]uint64) ([]steamworks.Item, error) { return nil, errors.New("sin Internet") }
	t.Cleanup(func() { steam.StatusHook, webDetailsFn = nil, antes })
	var b strings.Builder
	b.WriteString("\"users\"\n{\n")
	for i := 0; i < granCuentas; i++ {
		fmt.Fprintf(&b, "\t\"%s\"\n\t{\n\t\t\"AccountName\"\t\t\"cuenta_%d\"\n\t\t\"PersonaName\"\t\t\"Jugador %d\"\n\t\t\"RememberPassword\"\t\t\"1\"\n\t\t\"Timestamp\"\t\t\"%d\"\n\t}\n", granSteamID(i), i, i, 1790000000-i*86400)
	}
	b.WriteString("}\n")
	escribe(t, filepath.Join(dir, "config", "loginusers.vdf"), b.String())
	escribe(t, filepath.Join(dir, "config", "libraryfolders.vdf"), fmt.Sprintf("\"libraryfolders\"\n{\n\t\"0\"\n\t{\n\t\t\"path\"\t\t\"%s\"\n\t}\n}\n", strings.ReplaceAll(dir, `\`, `\\`)))
	for i := 0; i < granCuentas; i++ {
		b.Reset()
		b.WriteString("\"UserLocalConfigStore\"\n{\n\t\"friends\"\n\t{\n")
		for k := 0; k < 400; k++ { // los amigos y demás, que no nos interesan pero están en el archivo
			fmt.Fprintf(&b, "\t\t\"%d\"\n\t\t{\n\t\t\t\"name\"\t\t\"amigo %d\"\n\t\t\t\"avatar\"\t\t\"%040d\"\n\t\t}\n", 5000+k, k, k)
		}
		b.WriteString("\t}\n\t\"Software\"\n\t{\n\t\t\"Valve\"\n\t\t{\n\t\t\t\"Steam\"\n\t\t\t{\n\t\t\t\t\"apps\"\n\t\t\t\t{\n")
		for g := 0; g < granJuegos; g++ {
			if (g+i)%3 == 0 {
				fmt.Fprintf(&b, "\t\t\t\t\t\"%d\"\n\t\t\t\t\t{\n\t\t\t\t\t\t\"LastPlayed\"\t\t\"%d\"\n\t\t\t\t\t\t\"Playtime\"\t\t\"%d\"\n\t\t\t\t\t}\n", granAppID(g), 1789000000-g*3600-i, g+10)
			}
		}
		b.WriteString("\t\t\t\t}\n\t\t\t}\n\t\t}\n\t}\n}\n")
		escribe(t, filepath.Join(dir, "userdata", fmt.Sprint(1000+i), "config", "localconfig.vdf"), b.String())
	}
	for g := 0; g < granJuegos; g += 4 {
		_ = os.MkdirAll(filepath.Join(dir, "steamapps", "common", fmt.Sprintf("Juego %d", g)), 0o755)
		escribe(t, filepath.Join(dir, "steamapps", fmt.Sprintf("appmanifest_%d.acf", granAppID(g))), fmt.Sprintf("\"AppState\"\n{\n\t\"appid\"\t\t\"%d\"\n\t\"name\"\t\t\"Juego %d\"\n\t\"StateFlags\"\t\t\"4\"\n\t\"installdir\"\t\t\"Juego %d\"\n\t\"SizeOnDisk\"\t\t\"%d\"\n\t\"LastOwner\"\t\t\"%s\"\n}\n", granAppID(g), g, g, int64(g+1)*1e8, granSteamID(0)))
	}
	b.Reset()
	fmt.Fprintf(&b, "\"AppWorkshop\"\n{\n\t\"appid\"\t\t\"%d\"\n\t\"SizeOnDisk\"\t\t\"9000000\"\n\t\"WorkshopItemsInstalled\"\n\t{\n", granAppID(0))
	for k := 0; k < granMods; k++ {
		id := 2500000000 + k*13
		fmt.Fprintf(&b, "\t\t\"%d\"\n\t\t{\n\t\t\t\"size\"\t\t\"10000\"\n\t\t\t\"timeupdated\"\t\t\"1780000000\"\n\t\t}\n", id)
		_ = os.MkdirAll(filepath.Join(dir, "steamapps", "workshop", "content", fmt.Sprint(granAppID(0)), fmt.Sprint(id)), 0o755)
	}
	b.WriteString("\t}\n}\n")
	escribe(t, filepath.Join(dir, "steamapps", "workshop", fmt.Sprintf("appworkshop_%d.acf", granAppID(0))), b.String())
	if err := os.MkdirAll(filepath.Join(dir, "appcache"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "appcache", "appinfo.vdf"), granAppInfo(fichas), 0o644); err != nil {
		t.Fatal(err)
	}
	return dir
}

// granAppInfo hace un appinfo.vdf de la versión 29, con fichas de unos 12 KB como las de verdad
// (lo que ocupa son los depósitos, los idiomas y las versiones, que no miramos).
func granAppInfo(fichas int) []byte {
	keys := []string{"appinfo", "appid", "common", "name", "type", "clienticon", "workshop_visible", "extended", "depots", "manifests", "public", "gid", "size", "config"}
	at := map[string]uint32{}
	for i, k := range keys {
		at[k] = uint32(i)
	}
	u32 := func(b []byte, v uint32) []byte { return binary.LittleEndian.AppendUint32(b, v) }
	obj := func(b []byte, k string) []byte { return u32(append(b, 0), at[k]) }
	str := func(b []byte, k, v string) []byte { return append(append(u32(append(b, 1), at[k]), v...), 0) }
	b := u32(u32(nil, 0x07564429), 1)
	b = append(b, make([]byte, 8)...) // aquí irá la posición de las cadenas
	for i := 0; i < fichas; i++ {
		kv := obj(nil, "appinfo")
		kv = u32(u32(append(kv, 2), at["appid"]), granAppID(i))
		kv = obj(kv, "common")
		kv = str(kv, "name", fmt.Sprintf("Juego %d", i))
		kv = str(kv, "type", "Game")
		kv = str(kv, "clienticon", strings.Repeat("a", 40))
		kv = str(kv, "workshop_visible", "1")
		kv = append(kv, 8)
		kv = obj(kv, "extended")
		kv = append(kv, 8)
		kv = obj(kv, "depots")
		for d := 0; d < 60; d++ {
			kv = obj(kv, "manifests")
			kv = obj(kv, "public")
			kv = str(kv, "gid", fmt.Sprintf("%019d", d))
			kv = str(kv, "size", strings.Repeat("7", 120))
			kv = append(kv, 8, 8)
		}
		kv = append(kv, 8, 8, 8)
		b = u32(b, granAppID(i))
		b = u32(b, uint32(60+len(kv)))
		b = append(b, make([]byte, 60)...)
		b = append(b, kv...)
	}
	b = u32(b, 0)
	binary.LittleEndian.PutUint64(b[8:], uint64(len(b)))
	b = u32(b, uint32(len(keys)))
	for _, k := range keys {
		b = append(append(b, k...), 0)
	}
	return b
}

func TestArranque(t *testing.T) {
	dir := steamGrande(t, 1000)
	_ = saveJSON(filepath.Join(dataDir(), "ajustes.json"), Settings{SteamDir: dir})
	t0 := time.Now()
	medir := func(q string) { t.Logf("%-30s %v", q, time.Since(t0).Round(time.Millisecond)); t0 = time.Now() }
	a := NewApp()
	medir("NewApp")
	d := a.Init()
	medir(fmt.Sprintf("Init la primera vez (%d cuentas)", len(d.Accounts)))
	if len(d.Accounts) != granCuentas || d.Games != nil {
		t.Fatalf("la primera vez: %d cuentas, juegos %v", len(d.Accounts), d.Games)
	}
	accs, err := a.Accounts()
	medir(fmt.Sprintf("Accounts %v", err))
	if len(accs) != granCuentas || accs[0].Recent == nil {
		t.Fatalf("%d cuentas: %+v", len(accs), accs[0])
	}
	g, err := a.Games()
	medir(fmt.Sprintf("Games (%d) %v", len(g.Games), err))
	if err != nil || len(g.Games) < granJuegos {
		t.Fatalf("%d juegos: %v", len(g.Games), err)
	}
	_, _ = a.Games()
	medir("Games otra vez")
	alias := "Principal"
	if err := a.UpdateAccount("cuenta_3", MetaPatch{Alias: &alias}); err != nil {
		t.Fatal(err)
	}
	_ = a.SetGameAccount(granAppID(1), "cuenta_2")
	_ = a.SetAccountOrder([]string{"cuenta_5", "cuenta_1"})

	// la segunda vez que se abre, todo sale de lo guardado, sin leer los archivos de Steam
	t0 = time.Now()
	b := NewApp()
	medir("NewApp la segunda vez")
	d = b.Init()
	took := time.Since(t0)
	medir("Init la segunda vez")
	if len(d.Accounts) != granCuentas || d.Games == nil || len(d.Games.Games) != len(g.Games) {
		t.Fatalf("no sale lo de la última vez: %d cuentas, juegos %v", len(d.Accounts), d.Games != nil)
	}
	if took > 2*time.Second {
		t.Errorf("Init tarda %v", took)
	}
	for _, acc := range d.Accounts {
		switch {
		case acc.Key == "cuenta_3" && acc.Alias != alias, acc.Key == "cuenta_5" && acc.Order != 1, acc.Key == "cuenta_0" && (!acc.Active || acc.Order != 3):
			t.Errorf("%+v", acc)
		}
	}
	for _, x := range d.Games.Games {
		if want := map[bool]string{true: "cuenta_2"}[x.AppID == granAppID(1)]; x.Account != want {
			t.Errorf("%d: cuenta %q", x.AppID, x.Account)
		}
	}
	a = b
	m, err := a.Mods(granAppID(0), false)
	medir(fmt.Sprintf("Mods (%d) %v", len(m.Mods), err))
}
