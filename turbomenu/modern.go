package main

// Menú nuevo de Windows 11 (el que sale sin pulsar «Mostrar más opciones»).
//
// Windows solo lo enseña para programas con identidad de paquete, así que se registra un
// paquete «sparse» que apunta a la carpeta de TurboMENU.exe, firmado con un certificado
// propio creado en este PC (CN=TurboMENU) en el que solo confía este usuario. Es opcional
// y se activa desde la ventana de inicio. El Explorador lanza TurboMENU.exe como servidor
// COM (-TurboMenuCom) para preguntarle qué opciones enseñar.

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"turbomenu/internal/lock"
	"turbomenu/internal/win11menu"
)

const modernPkgName = "Turbo.TurboMENU"

func modernPackage(exe, thumb string) win11menu.Package {
	return win11menu.Package{
		Name:        modernPkgName,
		Publisher:   "CN=TurboMENU",
		DisplayName: "TurboMENU",
		Description: "Acciones rápidas en el clic derecho",
		Version:     version + ".0",
		AppID:       "TurboMENU",
		ExePath:     exe,
		CertThumb:   thumb,
	}
}

// sitioDe dice dónde se ha pulsado. Una mezcla de archivos y carpetas vale para lo que sirva
// para los dos.
func sitioDe(s win11menu.Selection) sitio {
	if s.Background {
		return enFondo
	}
	var en sitio
	for i, p := range s.Paths {
		switch {
		case len(p) <= 3 && len(p) >= 2 && p[1] == ':':
			en |= enUnidades
		case s.Dirs[i]:
			en |= enCarpetas
		default:
			en |= enArchivos
		}
	}
	return en
}

// saleEn: la acción vale para todo lo elegido.
func (a accion) saleEn(s win11menu.Selection) bool {
	en := sitioDe(s)
	if en == 0 || a.En&en != en {
		return false
	}
	if a.Exts == nil {
		return true
	}
	exts := a.Exts()
	return !slices.ContainsFunc(s.Paths, func(p string) bool { return !slices.Contains(exts, lowerExt(p)) })
}

// modernMenu es el mismo menú que el clásico: sale de la misma lista.
func modernMenu(exe string) win11menu.Menu {
	return win11menu.Menu{
		Title:  "Turbo",
		Icon:   iconFor("turbo", exe),
		Reload: func() []win11menu.Command { return modernCommands(exe) },
	}
}

// modernCommands se pide cada vez que se abre el menú: un cambio en «Tu menú» se ve ya.
func modernCommands(exe string) []win11menu.Command {
	p, _ := readMenuPrefs()
	send := detectDeps().TurboSEND != ""
	var out []win11menu.Command
	for _, a := range p.ordena() {
		a := a
		if a.Needs == "turbosend" && !send {
			continue
		}
		c := win11menu.Command{ID: a.ID, Title: a.Title, Icon: iconFor(a.ID, exe)}
		c.Show = func(s win11menu.Selection) bool { return !slices.Contains(p.Fuera, a.ID) && a.saleEn(s) }
		c.Group = func(s win11menu.Selection) int {
			for _, b := range menuPara(sitioDe(s), p, send) {
				if b.ID == a.ID {
					return b.Grupo
				}
			}
			return a.Grupo
		}
		if a.ID == "lock" {
			c.TitleFor = func(s win11menu.Selection) string {
				if sitioDe(s) != enUnidades {
					return a.Title
				}
				if lock.CanEject(s.Paths[0]) == nil {
					return tituloExpulsar
				}
				return tituloUsando
			}
		}
		out = append(out, c)
	}
	return out
}

// serveModern atiende al Explorador. Cada acción se abre en un TurboMENU normal (que a su
// vez reutiliza la ventana preparada si la hay), con todas las rutas de una vez.
func serveModern() {
	exe, _ := os.Executable()
	win11menu.Serve(modernMenu(exe), win11menu.ServeOptions{Idle: 90 * time.Second}, func(action string, sel win11menu.Selection) {
		args := []string{action}
		paths := sel.Paths
		if strings.Join(paths, "") != "" && len(strings.Join(paths, `" "`)) > 24000 {
			// Demasiadas rutas para la línea de órdenes: van en un archivo.
			f, err := os.CreateTemp("", "TurboMENU-sel-*.txt")
			if err == nil {
				f.WriteString(strings.Join(paths, "\n"))
				f.Close()
				paths = []string{"@" + f.Name()}
			}
		}
		args = append(args, paths...)
		allowForeground(-1)
		cmd := exec.Command(exe, args...)
		cmd.Dir = filepath.Dir(exe)
		if cmd.Start() == nil {
			go cmd.Wait()
		}
	})
}

// enableModernMenu crea el certificado, confía en él (solo este usuario) y registra el paquete.
func enableModernMenu(exe string) error {
	if enPruebas() {
		return nil
	}
	had, _ := win11menu.FindCert("CN=TurboMENU")
	thumb, err := win11menu.EnsureCert("CN=TurboMENU")
	if err != nil {
		return errors.New("No se pudo crear el certificado de TurboMENU: " + err.Error())
	}
	if err := win11menu.TrustCert(thumb); err != nil {
		return errors.New("No se pudo confiar en el certificado: " + err.Error())
	}
	if err := win11menu.Register(modernPackage(exe, thumb)); err != nil {
		if had == "" {
			// Recién creado y sin usar: no dejar un certificado de confianza suelto. Si
			// ya existía, lo usa el paquete que sigue instalado: se deja.
			win11menu.RemoveCert(thumb)
		}
		return errors.New("Windows no ha aceptado el menú nuevo: " + err.Error())
	}
	// El paquete ya sale también en «Mostrar más opciones»: fuera el clásico para no duplicar
	// (menos en las unidades, que el paquete no las enseña).
	return registerMenu(exe, true)
}

func disableModernMenu() {
	if enPruebas() {
		return
	}
	win11menu.Unregister(modernPkgName)
	if thumb, err := win11menu.FindCert("CN=TurboMENU"); err == nil && thumb != "" {
		win11menu.RemoveCert(thumb)
	}
}

func registerModernMenu(exe string) {
	if getSettings().Modern {
		if enableModernMenu(exe) != nil {
			updateSettings(func(s *Settings) { s.Modern = false })
		}
	}
}

func unregisterModernMenu() {
	if getSettings().Modern {
		disableModernMenu()
	}
}

func modernMenuInstalled() bool { return getSettings().Modern }

// SetModernMenu activa o quita la entrada en el menú nuevo de Windows 11.
func (a *App) SetModernMenu(on bool) error {
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	if on {
		if err := enableModernMenu(exe); err != nil {
			registerMenu(exe, false) // que al menos quede el clásico
			return err
		}
		return updateSettings(func(s *Settings) { s.Modern = true })
	}
	disableModernMenu()
	updateSettings(func(s *Settings) { s.Modern = false })
	return registerMenu(exe, false)
}
