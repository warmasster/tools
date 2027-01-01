package main

// Programas que arrancan con Windows: saber si uno lo hace y desactivarlo como
// el Administrador de tareas (no se borra nada: se marca como desactivado en
// «StartupApproved» y se puede deshacer en Revisión o volver a activar desde allí).

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"golang.org/x/sys/windows/registry"

	"turbomon/internal/checks"
)

type startupEntry struct {
	root     registry.Key
	approved string
	name     string
}

var (
	reExeEnd  = regexp.MustCompile(`(?i)\.exe(\s|"|$)`)
	reProcess = regexp.MustCompile(`(?i)--?process-?start(?:-and-wait)?[ =]+(?:"([^"]+)"|(\S+))`)
)

// cmdProgram saca de una línea de arranque la ruta del programa que lanza.
func cmdProgram(cmd string) string {
	cmd = strings.TrimSpace(cmd)
	if s, err := registry.ExpandString(cmd); err == nil {
		cmd = strings.TrimSpace(s)
	}
	if strings.HasPrefix(cmd, `"`) {
		prog, _, _ := strings.Cut(cmd[1:], `"`)
		return prog
	}
	// Sin comillas la ruta puede llevar espacios: llega hasta el primer «.exe».
	if m := reExeEnd.FindStringIndex(cmd); m != nil {
		return cmd[:m[0]+4]
	}
	prog, _, _ := strings.Cut(cmd, " ")
	return prog
}

// launches dice si esa línea de arranque lanza justo ese programa. path es su ruta completa,
// si se sabe: con ella, dos «launcher.exe» de carpetas distintas no se confunden.
func launches(cmd, exe, path string) bool {
	prog := cmdProgram(cmd)
	name := strings.ToLower(filepath.Base(prog))
	// Los que arrancan a través de su actualizador: «Update.exe --processStart Discord.exe».
	if m := reProcess.FindStringSubmatch(cmd); m != nil {
		prog, name = filepath.Join(filepath.Dir(prog), "x.exe"), strings.ToLower(filepath.Base(m[1]+m[2]))
	}
	if name != strings.ToLower(exe) {
		return false
	}
	if path == "" || !filepath.IsAbs(prog) {
		return true
	}
	// La misma carpeta, o una dentro de la otra (las que cambian con cada versión).
	a, b := strings.ToLower(filepath.Dir(prog))+`\`, strings.ToLower(filepath.Dir(path))+`\`
	return strings.HasPrefix(a, b) || strings.HasPrefix(b, a)
}

// theftPath es la última ruta con la que se vio ese programa («» si no se sabe).
func theftPath(exe string) string {
	for _, t := range readThefts(60) {
		if strings.EqualFold(t.Exe, exe) && t.Path != "" {
			return t.Path
		}
	}
	return ""
}

func startupEntriesFor(exe string) []startupEntry {
	path := theftPath(exe)
	var out []startupEntry
	for _, s := range []struct {
		root     registry.Key
		run      string
		approved string
	}{
		{registry.CURRENT_USER, `Software\Microsoft\Windows\CurrentVersion\Run`, `Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run`},
		{registry.LOCAL_MACHINE, `Software\Microsoft\Windows\CurrentVersion\Run`, `Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run`},
		{registry.LOCAL_MACHINE, `Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Run`, `Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run32`},
	} {
		k, err := registry.OpenKey(s.root, s.run, registry.QUERY_VALUE)
		if err != nil {
			continue
		}
		names, _ := k.ReadValueNames(-1)
		for _, n := range names {
			v, _, _ := k.GetStringValue(n)
			if launches(v, exe, path) {
				out = append(out, startupEntry{root: s.root, approved: s.approved, name: n})
			}
		}
		k.Close()
	}
	for _, s := range []struct {
		root registry.Key
		base string
	}{{registry.CURRENT_USER, os.Getenv("APPDATA")}, {registry.LOCAL_MACHINE, os.Getenv("ProgramData")}} {
		dir := filepath.Join(s.base, `Microsoft\Windows\Start Menu\Programs\Startup`)
		ents, _ := os.ReadDir(dir)
		for _, e := range ents {
			cmd := ""
			switch strings.ToLower(filepath.Ext(e.Name())) {
			case ".exe":
				cmd = `"` + filepath.Join(dir, e.Name()) + `"`
			case ".lnk":
				target, args := shortcutTarget(filepath.Join(dir, e.Name()))
				cmd = `"` + target + `" ` + args
			}
			if cmd != "" && launches(cmd, exe, path) {
				out = append(out, startupEntry{root: s.root, approved: `Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\StartupFolder`, name: e.Name()})
			}
		}
	}
	return out
}

// clave es cómo la llaman los arreglos (ver internal/checks/cambios.go).
func (e startupEntry) clave() string {
	root := "HKCU"
	if e.root == registry.LOCAL_MACHINE {
		root = "HKLM"
	}
	return "arranque:" + root + "|" + e.approved + "|" + e.name
}

func (e startupEntry) enabled() bool {
	v, err := sistema.Lee(e.clave())
	return err != nil || checks.Valor(e.clave(), v) == checks.Valor(e.clave(), "")
}

// startupEnabled dice si el programa arranca solo con Windows.
func startupEnabled(exe string) bool {
	for _, e := range startupEntriesFor(exe) {
		if e.enabled() {
			return true
		}
	}
	return false
}

// disableStartup lo desactiva (los de todos los usuarios necesitan permiso de
// administrador). Si alguno se queda sin quitar, el error dice cuál.
func disableStartup(exe string) error {
	entries := startupEntriesFor(exe)
	if len(entries) == 0 {
		return errors.New("ese programa no arranca con Windows desde las listas normales (puede ser un servicio o una tarea programada)")
	}
	return disableEntries(exe, entries)
}

func disableEntries(exe string, entries []startupEntry) error {
	name := strings.TrimSuffix(exe, filepath.Ext(exe))
	x := checks.Arreglo{ID: fmt.Sprintf("%d-arranque", time.Now().UnixNano()), Fix: "arranque:" + exe, Title: name, Text: "Ya no arranca con Windows", At: time.Now().Unix()}
	for _, e := range entries {
		if v, err := sistema.Lee(e.clave()); err == nil && e.enabled() {
			x.Cambios = append(x.Cambios, checks.Cambio{Clave: e.clave(), Antes: v, Despues: checks.Apagado})
		}
	}
	if len(x.Cambios) == 0 {
		return nil
	}
	if err := apuntaArreglo(x); err != nil {
		return fmt.Errorf("no se ha cambiado nada: no se ha podido apuntar cómo estaba (%w)", err)
	}
	var left []string
	hechos := x.Cambios[:0]
	for _, c := range x.Cambios {
		if sistema.Pon(c.Clave, c.Despues) != nil {
			n := c.Clave[strings.LastIndex(c.Clave, "|")+1:]
			left = append(left, "«"+strings.TrimSuffix(n, ".lnk")+"»")
			continue
		}
		hechos = append(hechos, c)
	}
	if x.Cambios = hechos; len(hechos) == 0 {
		olvidaArreglo(x.ID)
	} else {
		apuntaArreglo(x)
	}
	if len(left) > 0 {
		return errors.New("seguirá arrancando " + strings.Join(left, " y ") + ": arranca para todos los usuarios y hace falta ser administrador. Quítalo en el Administrador de tareas > Aplicaciones de arranque")
	}
	return nil
}
