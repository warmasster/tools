package main

import (
	"math"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"golang.org/x/sys/windows"

	"turbomon/internal/parts"
	"turbomon/internal/sensors"
	"turbomon/internal/stability"
)

// «Que no arranque con Windows» solo quita el programa que se ha pulsado.
func TestStartupMatchesOnlyThatProgram(t *testing.T) {
	for _, c := range []struct {
		cmd, exe, path string
		want           bool
	}{
		{`"C:\Program Files (x86)\Steam\steam.exe" -silent`, "steam.exe", "", true},
		{`C:\Program Files (x86)\Steam\steam.exe -silent`, "steam.exe", "", true},
		{`"C:\Program Files (x86)\Epic Games\Launcher\Portal\Binaries\Win32\EpicGamesLauncher.exe" -silent`, "launcher.exe", "", false},
		{`C:\Users\f\AppData\Local\Discord\Update.exe --processStart Discord.exe`, "discord.exe", "", true},
		{`C:\Users\f\AppData\Local\Discord\Update.exe --processStart Discord.exe`, "update.exe", "", false},
		{`C:\Users\f\AppData\Local\Discord\Update.exe --processStart Discord.exe`, "discord.exe", `C:\Users\f\AppData\Local\Discord\app-1.0.9\Discord.exe`, true},
		{`"C:\Juegos\Uno\launcher.exe"`, "launcher.exe", `C:\Juegos\Uno\launcher.exe`, true},
		{`"C:\Juegos\Uno\launcher.exe"`, "launcher.exe", `D:\Otro\launcher.exe`, false},
		{`"C:\Juegos\Uno\launcher.exe"`, "launcher.exe", `C:\Juegos\Unos\launcher.exe`, false},
		{`"C:\Cosas\abre.exe" "C:\Juegos\launcher.exe"`, "launcher.exe", "", false},
		{`%SystemRoot%\system32\SecurityHealthSystray.exe`, "securityhealthsystray.exe", "", true},
		{``, "x.exe", "", false},
	} {
		if got := launches(c.cmd, c.exe, c.path); got != c.want {
			t.Errorf("%s con %s (%s): %v", c.cmd, c.exe, c.path, got)
		}
	}
}

// Un tope de FPS se ve aunque no sea una cifra redonda; unos FPS que bailan no lo son.
func TestCapOf(t *testing.T) {
	for _, c := range []struct {
		mean, sd float64
		want     int
	}{{143.8, 1.2, 144}, {141, 1.5, 141}, {138.1, .8, 138}, {157.6, 2, 158}, {48, .5, 48}, {97, 9, 0}, {131, 4.5, 0}, {12, .1, 0}, {60.4, 2, 60}} {
		if got := capOf(c.mean, c.sd); got != c.want {
			t.Errorf("media %.1f, baile %.1f: %d y no %d", c.mean, c.sd, got, c.want)
		}
	}
	win := func(v ...float64) []float64 {
		out := []float64{}
		for len(out) < 10 {
			out = append(out, v...)
		}
		return out[:10]
	}
	for _, c := range []struct {
		what         string
		fps          []float64
		known        int
		gpu, maxCore float64
		want         int
	}{
		{"tope a 138", win(138, 138.4, 137.8), 0, 60, 50, 138},
		{"igual de quieto, con la gráfica llena", win(138, 138.4, 137.8), 0, 99, 50, 0},
		{"igual de quieto, con un hilo al máximo", win(138, 138.4, 137.8), 0, 60, 98, 0},
		{"tope ya visto, ahora con la gráfica llena", win(138, 136, 139), 138, 97, 95, 138},
		{"sincronización a 60", win(60, 59, 61), 0, 99, 50, 60},
		{"sin tope", win(120, 90, 150), 0, 60, 50, 0},
	} {
		if got := liveCap(c.fps, c.known, c.gpu, c.maxCore); got != c.want {
			t.Errorf("%s: %d y no %d", c.what, got, c.want)
		}
	}
}

func TestLimitOfOddCap(t *testing.T) {
	c := &liveSession{}
	for i := 0; i < 60; i++ {
		v := 138 + math.Sin(float64(i))
		c.fpsSec.add(v)
		c.fpsSq += v * v
	}
	if k, cp := limitOf(SessionRecord{GPU: Stat{Avg: 70}, MaxCore: 95}, c); k != "cap" || cp != 138 {
		t.Errorf("tope de 138: %q %d", k, cp)
	}
	if k, _ := limitOf(SessionRecord{GPU: Stat{Avg: 98}}, c); k != "gpu" {
		t.Errorf("con la gráfica al 98 %%: %q", k)
	}
}

func tempData(t *testing.T) {
	t.Helper()
	t.Setenv("TURBOMON_DIR", t.TempDir())
}

// Cerrado a propósito, la ventana no lo vuelve a arrancar por preguntar.
func TestClosedOnPurpose(t *testing.T) {
	tempData(t)
	if closedOnPurpose() {
		t.Fatal("recién instalado, dice que está cerrado")
	}
	setClosed(true)
	if !closedOnPurpose() {
		t.Fatal("no se acuerda de que se ha cerrado")
	}
	if _, err := (&App{}).Live(); err != errClosed {
		t.Errorf("Live: %v", err)
	}
	setClosed(false)
	if closedOnPurpose() {
		t.Fatal("no se quita")
	}
}

// Una prueba parada a medias y sin errores no borra la última completa.
func TestStoppedStabilityKeepsTheLast(t *testing.T) {
	tempData(t)
	full := stability.State{Finished: 100, Cores: []stability.CoreResult{{Items: 9}}}
	keepStability(full)
	keepStability(stability.State{Finished: 200, Stopped: true, Cores: []stability.CoreResult{{Items: 1}}})
	if s := lastStability(); s == nil || s.Finished != 100 {
		t.Fatalf("se ha perdido la completa: %+v", s)
	}
	keepStability(stability.State{Finished: 300, Stopped: true, RAMErrors: 2})
	if s := lastStability(); s.Finished != 300 {
		t.Fatalf("no guarda la que ha encontrado errores: %+v", s)
	}
}

// La velocidad de un disco se recupera al volver a arrancar, aunque haya cambiado de número.
func TestDiskSpeedsAreKept(t *testing.T) {
	tempData(t)
	a, b := parts.Disk{Number: 0, Model: "Uno", Size: 1000}, parts.Disk{Number: 1, Model: "Dos", Size: 2000}
	d := &diskTestState{Results: map[int]parts.SpeedResult{0: {Read: 500, At: 7}, 1: {Read: 3000, At: 8}}}
	d.save([]parts.Disk{a, b})
	b.Number = 2
	e := &diskTestState{Results: map[int]parts.SpeedResult{}}
	e.load([]parts.Disk{a, b, {Number: 1, Model: "Tres", Size: 3000}})
	if len(e.Results) != 2 || e.Results[0].Read != 500 || e.Results[2].Read != 3000 || e.Results[2].At != 8 {
		t.Fatalf("%+v", e.Results)
	}
}

// Los ajustes de un juego que no se pueden guardar no se quedan puestos.
func TestProfileRollback(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("TURBOMON_DIR", dir)
	profMu.Lock()
	old := profiles
	profiles = nil
	profMu.Unlock()
	defer func() { profMu.Lock(); profiles = old; profMu.Unlock() }()
	if err := setProfile("Juego.exe", GameProfile{LockCursor: true}); err != nil {
		t.Fatal(err)
	}
	// Una carpeta con el nombre del archivo: no se puede escribir.
	os.Remove(profilesPath())
	os.MkdirAll(filepath.Join(profilesPath(), "x"), 0o755)
	if err := setProfile("juego.exe", GameProfile{}); err == nil {
		t.Skip("aquí sí se ha podido escribir")
	}
	if p, _ := getProfile("juego.exe"); !p.LockCursor {
		t.Error("se ha quedado puesto lo que no se ha guardado")
	}
}

func TestHasKnob(t *testing.T) {
	p := GameProfile{Priority: "high", Cores: "PCores"}
	if !p.hasKnob("high") || p.hasKnob("gpuhigh") || !p.hasKnob("pcores") || (GameProfile{}).hasKnob("high") {
		t.Errorf("%+v", p)
	}
}

// Los vatios se ven en el overlay aunque no esté puesto nada más del procesador.
func TestOverlayPowerAlone(t *testing.T) {
	snap := &sensors.Snapshot{}
	snap.CPU.PowerW = 88
	c := buildOverlay(snap, FPSView{}, OverlaySettings{On: true, Scale: 100, Power: true}, 0, true, 0, false)
	b := ""
	for _, l := range c.lines {
		for _, s := range l.segs {
			b += s.text + " "
		}
	}
	if !strings.Contains(b, "88 W") {
		t.Errorf("sale «%s»", b)
	}
}

// El modo Turbo sube la prioridad de todos los juegos; lo que uno ganó en el laboratorio va
// encima, y un experimento con ese mismo ajuste compara con el juego sin él.
func TestProfileRemembersHowItWas(t *testing.T) {
	h := windows.CurrentProcess()
	was := readCfg(h)
	defer applyKnob(h, "high", was, false)
	base, ok := applyGameProfile(windows.GetCurrentProcessId(), GameProfile{Priority: "high"})
	if !ok || base.prio != was.prio {
		t.Fatalf("antes tenía %x y dice %x (%v)", was.prio, base.prio, ok)
	}
	if now := readCfg(h); now.prio == was.prio {
		t.Error("no ha puesto la prioridad alta")
	}
	if _, ok := applyGameProfile(windows.GetCurrentProcessId(), GameProfile{LockCursor: true}); ok {
		t.Error("sin nada del laboratorio no hay nada que poner")
	}
}
