package main

import (
	"errors"
	"fmt"
	"hash/crc32"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"turbogames/internal/steam"
)

// appConSteam hace un programa con un Steam de mentira: dos cuentas, «uno» (dentro) y «dos».
func appConSteam(t *testing.T) (*App, *steam.Fake, string) {
	t.Helper()
	dir := t.TempDir()
	t.Setenv("APPDATA", t.TempDir())
	escribe(t, filepath.Join(dir, "steam.exe"), "MZ")
	users := filepath.Join(dir, "config", "loginusers.vdf")
	escribe(t, users, "\"users\"\n{\n\t\""+steam.SteamID64(11)+"\"\n\t{\n\t\t\"AccountName\"\t\t\"uno\"\n\t\t\"AutoLogin\"\t\t\"1\"\n\t\t\"Timestamp\"\t\t\"2\"\n\t}\n\t\""+steam.SteamID64(22)+"\"\n\t{\n\t\t\"AccountName\"\t\t\"dos\"\n\t\t\"AutoLogin\"\t\t\"0\"\n\t\t\"Timestamp\"\t\t\"1\"\n\t}\n}\n")
	f := &steam.Fake{Status: steam.Status{Running: true, PID: 1, ActiveUser: 11, AutoLogin: "uno"}}
	f.OnOpen = func(f *steam.Fake) { f.ActiveUser = map[string]uint32{"uno": 11, "dos": 22}[f.AutoLogin] }
	t.Cleanup(f.Use(filepath.Join(dir, "local.vdf")))
	a := testApp(t, nil, nil)
	a.settings = defaultSettings()
	a.metas = loadMetaStore(filepath.Join(dir, "cuentas.json"))
	a.in = &steam.Install{Dir: dir, Exe: filepath.Join(dir, "steam.exe"), BackupDir: filepath.Join(dir, "copias")}
	return a, f, users
}

func lee(t *testing.T, p string) string {
	t.Helper()
	b, err := os.ReadFile(p)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func TestSwitchTo(t *testing.T) {
	a, f, users := appConSteam(t)
	r, err := a.SwitchTo(SwitchRequest{Name: "dos", AppID: 7})
	if err != nil || !r.OK || r.Already || f.ActiveUser != 22 {
		t.Fatalf("%+v %v %+v", r, err, f.Status)
	}
	if len(f.Opened) != 1 || !strings.Contains(strings.Join(f.Opened[0], " "), "steam://rungameid/7") {
		t.Fatalf("no abre el juego: %v", f.Opened)
	}
	if got := lee(t, users); !strings.Contains(got, "\"AutoLogin\"\t\t\"1\"") || strings.Index(got, "\"AutoLogin\"\t\t\"1\"") < strings.Index(got, "dos") {
		t.Fatalf("la de entrar sola no es la pedida:\n%s", got)
	}
	// otra vez con la misma: no se cierra nada
	if r, err := a.SwitchTo(SwitchRequest{Name: "dos"}); err != nil || !r.Already || len(f.Opened) != 1 {
		t.Fatalf("%+v %v %v", r, err, f.Opened)
	}
}

// Falle lo que falle a medias, la persona tiene que poder seguir entrando en Steam como antes.
func TestSwitchFailures(t *testing.T) {
	for name, c := range map[string]struct {
		prep   func(f *steam.Fake, users, backups string)
		want   string // lo que se le dice
		closed bool   // si Steam puede quedarse cerrado
		ready  bool   // si se queda lista la cuenta nueva
	}{
		"Steam no se cierra": {prep: func(f *steam.Fake, _, _ string) { f.CloseErr = steam.ErrRunning }, want: "Ciérralo tú"},
		"el registro no deja": {prep: func(f *steam.Fake, _, _ string) { f.AutoErr = errors.New("Access is denied.") },
			want: "vuelve a abrirse con la cuenta de antes"},
		"la lista está estropeada": {prep: func(_ *steam.Fake, users, _ string) { os.WriteFile(users, []byte("\"users\"\n{\n\t\"7656"), 0o644) },
			want: "estropeada"},
		"la lista es de solo lectura": {prep: func(_ *steam.Fake, users, _ string) { os.Chmod(users, 0o444) }, want: "solo lectura"},
		"no se puede hacer la copia": {prep: func(_ *steam.Fake, _, backups string) { os.WriteFile(backups, nil, 0o644) },
			want: "no se ha tocado nada"},
		"Steam no se abre": {prep: func(f *steam.Fake, _, _ string) { f.OpenErr = errors.New("x") }, want: "Ábrelo tú", closed: true, ready: true},
	} {
		t.Run(name, func(t *testing.T) {
			a, f, users := appConSteam(t)
			c.prep(f, users, a.in.BackupDir)
			t.Cleanup(func() { os.Chmod(users, 0o644) })
			before := lee(t, users)
			_, err := a.SwitchTo(SwitchRequest{Name: "dos"})
			if err == nil || !strings.Contains(err.Error(), c.want) {
				t.Fatalf("dice: %v", err)
			}
			if f.Running == c.closed {
				t.Errorf("Steam abierto: %v", f.Running)
			}
			if c.ready {
				if f.AutoLogin != "dos" {
					t.Errorf("no ha quedado lista: %q", f.AutoLogin)
				}
			} else if f.AutoLogin != "uno" || lee(t, users) != before {
				t.Errorf("ha quedado a medias: %q\n%s", f.AutoLogin, lee(t, users))
			}
			if ents, _ := filepath.Glob(filepath.Join(filepath.Dir(users), ".*.tmp")); len(ents) > 0 {
				t.Errorf("deja restos: %v", ents)
			}
			if a.busySwitching() {
				t.Error("se queda «cambiando de cuenta»")
			}
		})
	}
}

// Con mods cambiándose, no se cierra Steam.
func TestSwitchWaitsForMods(t *testing.T) {
	a, f, _ := appConSteam(t)
	old := modsIdleWait
	modsIdleWait = 300 * time.Millisecond
	defer func() { modsIdleWait = old }()
	a.modsMu.Lock()
	if _, err := a.SwitchTo(SwitchRequest{Name: "dos"}); err != errModsBusy || f.ActiveUser != 11 {
		t.Fatalf("%v %+v", err, f.Status)
	}
	if _, err := a.PlayGame(7, ""); err != errModsBusy {
		t.Fatal(err)
	}
	if err := a.ForgetAccount("dos", ForgetOptions{Steam: true}); err != errModsBusy {
		t.Fatal(err)
	}
	a.modsMu.Unlock()
}

func TestForgetAllOrNothing(t *testing.T) {
	a, f, users := appConSteam(t)
	local := steam.LocalVDF()
	// «uno» tiene sesión guardada, pero ese archivo no se puede escribir
	escribe(t, local, "\"MachineUserConfigStore\"\n{\n\t\"Software\"\n\t{\n\t\t\"Valve\"\n\t\t{\n\t\t\t\"Steam\"\n\t\t\t{\n\t\t\t\t\"ConnectCache\"\n\t\t\t\t{\n\t\t\t\t\t\""+fmt.Sprintf("%x1", crc32.ChecksumIEEE([]byte("uno")))+"\"\t\t\"cifrado\"\n\t\t\t\t}\n\t\t\t}\n\t\t}\n\t}\n}\n")
	os.Chmod(local, 0o444)
	defer os.Chmod(local, 0o644)
	before := lee(t, users)
	if err := a.ForgetAccount("uno", ForgetOptions{Steam: true}); err == nil {
		t.Fatal("no avisa")
	}
	if lee(t, users) != before || !f.Running {
		t.Fatalf("a medias (Steam abierto: %v):\n%s", f.Running, lee(t, users))
	}
	os.Chmod(local, 0o644)
	if err := a.ForgetAccount("uno", ForgetOptions{Steam: true}); err != nil {
		t.Fatal(err)
	}
	if strings.Contains(lee(t, users), "uno") || strings.Contains(lee(t, local), "cifrado") || !f.Running {
		t.Fatal("no la ha olvidado")
	}
}

func TestDownloading(t *testing.T) {
	a, f, _ := appConSteam(t)
	apps := filepath.Join(a.in.Dir, "steamapps")
	put := func(id, flags string, old bool) {
		p := filepath.Join(apps, "appmanifest_"+id+".acf")
		escribe(t, p, "\"AppState\"\n{\n\t\"appid\"\t\t\""+id+"\"\n\t\"name\"\t\t\"Juego "+id+"\"\n\t\"StateFlags\"\t\t\""+flags+"\"\n}\n")
		if old {
			at := time.Now().Add(-48 * time.Hour)
			os.Chtimes(p, at, at)
		}
	}
	if l := a.Downloading(); l == nil || len(l) != 0 {
		t.Fatalf("%#v", l)
	}
	put("10", "4", false)    // instalado
	put("20", "1026", false) // bajando
	put("30", "1538", false) // en pausa
	put("40", "1026", true)  // a medias desde hace días
	put("50", "1026", true)  // lo mismo, pero con archivos recién escritos
	escribe(t, filepath.Join(apps, "downloading", "state_50_51.patch"), "x")
	if got := strings.Join(a.Downloading(), ","); got != "Juego 20,Juego 50" {
		t.Fatal(got)
	}
	f.Running = false
	if l := a.Downloading(); len(l) != 0 {
		t.Fatalf("con Steam cerrado no baja nada: %v", l)
	}
}
