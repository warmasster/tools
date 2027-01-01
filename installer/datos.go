package main

// Dónde guarda cada herramienta lo suyo. De aquí salen tres cosas: lo que se puede borrar al
// desinstalar (siempre a la papelera), la copia que se hace antes de volver a una versión
// anterior y lo que viaja a otro PC.

import (
	"bytes"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

// pieza es algo que se puede llevar a otro PC.
type pieza struct {
	ID     string // "ajustes", "chats", "boveda"…
	Nombre string
	Nota   string
	// Archivos, respecto a su primera carpeta y con «/». Solo viaja lo que está aquí.
	Archivos []string
	// Delicada: no va si no se marca.
	Delicada bool
	// Sin: datos de los ajustes que se quedan en este PC (claves, enlaces secretos, cosas
	// que solo valen aquí). Al traer otros ajustes, los de aquí siguen.
	Sin []string
	// Suma: al traerla, lo del archivo se añade a lo que ya hay en vez de cambiarlo.
	Suma bool
}

type datosDe struct {
	Carpetas []string // con %APPDATA% o %LOCALAPPDATA% delante
	Que      string   // qué hay dentro, para la pregunta
	Confirma string   // si no está vacío, borrarlos se pregunta dos veces
	Piezas   []pieza
	// Navegador: sus ajustes no están en el disco sino dentro del navegador.
	Navegador bool
}

var datos = map[string]datosDe{
	"turbosend": {
		Carpetas: []string{`%APPDATA%\EnviadorV2`}, Que: "tus chats y tus ajustes",
		Confirma: "Se van también todos tus chats y los enlaces que hayas compartido dejan de funcionar.",
		Piezas: []pieza{
			{ID: "ajustes", Nombre: "Ajustes", Archivos: []string{"settings.json"}, Sin: []string{"tunnelToken", "tunnelHost"}},
			{ID: "chats", Nombre: "Chats", Nota: "Lo que os habéis escrito. Los archivos enviados no van.", Archivos: []string{"bundles.json", "accesos.json", "entregas.json", "rooms/*.json"}, Delicada: true, Suma: true, Sin: []string{"secreto"}},
		},
	},
	"turbocut": {
		Carpetas: []string{`%APPDATA%\TurboCUT`}, Que: "tus ajustes y los análisis guardados",
		Piezas: []pieza{{ID: "ajustes", Nombre: "Ajustes", Archivos: []string{"ajustes.json"}}},
	},
	"turbogames": {
		Carpetas: []string{`%APPDATA%\TurboGAMES`}, Que: "tus cuentas, tus contraseñas guardadas y tus listas de mods",
		Confirma: "Se van también las contraseñas de tus cuentas de Steam que guardaste en su bóveda.",
		Piezas: []pieza{
			{ID: "ajustes", Nombre: "Ajustes, cuentas y listas de mods", Archivos: []string{"ajustes.json", "cuentas.json", "juegos.json", "mods.json", "presets.json", "preferidos.json"}, Sin: []string{"steamDir"}},
			{ID: "boveda", Nombre: "Contraseñas de Steam", Nota: "Van cifradas. En el otro PC se abren con la misma contraseña maestra.", Archivos: []string{"boveda.dat"}, Delicada: true},
		},
	},
	"turbomenu": {
		Carpetas: []string{`%APPDATA%\TurboMENU`, `%LOCALAPPDATA%\TurboMENU`}, Que: "tus ajustes",
		Piezas: []pieza{{ID: "ajustes", Nombre: "Ajustes", Archivos: []string{"settings.json", "menu.json", "reducir.json"}, Sin: []string{"vtKey", "vtKeyEnc"}}},
	},
	"turbovault": {
		Carpetas: []string{`%APPDATA%\TurboVAULT`, `%LOCALAPPDATA%\TurboVAULT`}, Que: "tu bóveda, con todas tus contraseñas",
		Confirma: "Aquí están TODAS tus contraseñas. Si vacías la papelera y no tienes otra copia de la bóveda, no se pueden recuperar.",
		Piezas: []pieza{
			{ID: "ajustes", Nombre: "Ajustes", Archivos: []string{"ajustes.json"}, Sin: []string{"backups", "backupId", "fails", "waitUntil", "maxRev", "lastBreachAt"}},
			{ID: "boveda", Nombre: "Tu bóveda", Nota: "Va cifrada, tal cual. Se abre con tu contraseña maestra.", Archivos: []string{"boveda.tvault"}, Delicada: true},
		},
	},
	"turbocam": {
		Carpetas: []string{`%APPDATA%\TurboCAM`, `%LOCALAPPDATA%\TurboCAM`}, Que: "tus ajustes, tus móviles y las fotos que hayas hecho con ella",
		Piezas: []pieza{{ID: "ajustes", Nombre: "Ajustes", Nota: "Cada móvil tendrá que volver a leer el código.", Archivos: []string{"settings.json"}, Sin: []string{"token", "cfToken", "cfHost", "nativeAsked"}}},
	},
	"turbomon": {
		Carpetas: []string{`%LOCALAPPDATA%\TurboMON`}, Que: "tus ajustes y el historial de partidas",
		Piezas: []pieza{
			{ID: "ajustes", Nombre: "Ajustes", Archivos: []string{"ajustes.json", "juegos.json"}, Sin: []string{"governor", "wifiNoScan"}},
			{ID: "partidas", Nombre: "Historial de partidas", Nota: "Lo que midió en este PC.", Archivos: []string{"partidas.jsonl"}, Delicada: true},
		},
	},
	"turbodl": {Carpetas: []string{`%LOCALAPPDATA%\TurboDL`}, Que: "lo que guarda en el PC", Navegador: true},
	"turboblock": {
		Carpetas: []string{`%LOCALAPPDATA%\TurboBLOCK`}, Que: "las listas que ha bajado y las copias de tus webs y filtros", Navegador: true,
		Piezas: []pieza{{ID: "copias", Nombre: "Tus webs y filtros", Nota: "En el otro PC se ponen desde TurboBLOCK, en «Copia de seguridad».", Archivos: []string{"copias/*.json"}, Suma: true}},
	},
}

// carpetaReal cambia %APPDATA% por la carpeta de verdad ("" si no se sabe cuál es).
func carpetaReal(c string) string {
	for _, v := range []string{"APPDATA", "LOCALAPPDATA"} {
		if resto, ok := strings.CutPrefix(c, "%"+v+"%"); ok {
			base := os.Getenv(v)
			if base == "" || !filepath.IsAbs(base) || len(resto) < 2 {
				return ""
			}
			return filepath.Join(base, resto)
		}
	}
	return ""
}

// carpetasDe: las que existen de verdad. Un acceso a otra carpeta no cuenta: lo de dentro
// puede ser de otra cosa.
func carpetasDe(id string) []string {
	var out []string
	for _, c := range datos[id].Carpetas {
		p := carpetaReal(c)
		if st, err := os.Lstat(p); p != "" && err == nil && st.Mode().IsDir() {
			out = append(out, p)
		}
	}
	return out
}

func ocupa(dir string) int64 {
	var n int64
	filepath.WalkDir(dir, func(_ string, d fs.DirEntry, err error) error {
		if err == nil && d.Type().IsRegular() {
			if i, err := d.Info(); err == nil {
				n += i.Size()
			}
		}
		return nil
	})
	return n
}

// DatosVista es lo que se queda en el PC al desinstalar una herramienta.
type DatosVista struct {
	Abierta  bool     `json:"abierta"` // tiene alguna ventana
	Que      string   `json:"que"`
	Bytes    int64    `json:"bytes"`
	Carpetas []string `json:"carpetas"` // vacío: no hay nada que borrar
	Confirma string   `json:"confirma"`
}

func datosVista(id string) DatosVista {
	v := DatosVista{Carpetas: []string{}, Que: datos[id].Que, Confirma: datos[id].Confirma}
	if in, ok := entradas()[id]; ok && in.Exe != "" {
		v.Abierta = len(ventanasDe(ventanasTurbo(), filepath.Dir(in.Exe))) > 0
	}
	for _, c := range carpetasDe(id) {
		v.Carpetas = append(v.Carpetas, c)
		v.Bytes += ocupa(c)
	}
	if id == "turbocam" && v.Confirma == "" {
		if n := cuentaArchivos(filepath.Join(carpetaReal(`%APPDATA%\TurboCAM`), "Fotos")); n == 1 {
			v.Confirma = "Hay una foto hecha con TurboCAM que se va también."
		} else if n > 1 {
			v.Confirma = fmt.Sprintf("Hay %d fotos hechas con TurboCAM que se van también.", n)
		}
	}
	return v
}

func cuentaArchivos(dir string) int {
	n := 0
	entries, _ := os.ReadDir(dir)
	for _, e := range entries {
		if e.Type().IsRegular() {
			n++
		}
	}
	return n
}

// aPapelera se cambia en las pruebas.
var aPapelera = toRecycleBin

// tiraDatos manda a la papelera las carpetas de datos de una herramienta ya desinstalada.
func tiraDatos(id string) error {
	dirs := carpetasDe(id)
	if len(dirs) == 0 {
		return nil
	}
	if in, ok := entradas()[id]; ok {
		return errors.New(in.nombre(id) + " sigue instalada, así que sus datos no se han tocado.")
	}
	if err := aPapelera(dirs); err != nil {
		return fmt.Errorf("sus datos siguen en %s. %w", strings.Join(dirs, " y "), err)
	}
	return nil
}

// ---------- copia antes de volver a una versión anterior ----------

// No se copian: se vuelven a bajar o a hacer solos, son solo de ese momento, o pesan y la
// versión de antes no los toca (fotos, lo pegado en un chat, los análisis del disco).
var noSeCopia = map[string]bool{
	"webview": true, "bin": true, "cache": true, "copias": true, "fotos": true, "tmp": true, "extension": true,
	"pegado": true, "historial": true, "precarga": true, "cf-home": true,
	"control.json": true, "agente.json": true, "upnp.json": true,
}

func carpetaCopias() string { return filepath.Join(carpetaTurbo(), "copias") }

// copiaAjustes guarda aparte los ajustes de una herramienta y comprueba que la copia es igual.
// Solo lee los originales. Devuelve "" si no tenía nada guardado (o si lo tiene el navegador).
func copiaAjustes(id, version string) (string, error) {
	dir := carpetaPrincipal(id) // en las otras solo hay lo que se vuelve a hacer solo
	if st, err := os.Lstat(dir); datos[id].Navegador || dir == "" || err != nil || !st.IsDir() {
		return "", nil
	}
	nombre := id
	if in, ok := entradas()[id]; ok {
		nombre = in.nombre(id)
	}
	dst := filepath.Join(carpetaCopias(), nombre+" "+version+" "+sello())
	n := 0
	err := filepath.WalkDir(dir, func(p string, d fs.DirEntry, err error) error {
		if errors.Is(err, os.ErrNotExist) && p != dir {
			return nil // estaba a medio guardar y ya no está
		}
		if err != nil {
			return err
		}
		nom := strings.ToLower(d.Name())
		if p != dir && (noSeCopia[nom] || strings.HasSuffix(nom, ".log") || strings.HasSuffix(nom, ".tmp")) {
			if d.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		if !d.Type().IsRegular() {
			return nil
		}
		rel, err := filepath.Rel(dir, p)
		if err != nil {
			return err
		}
		if err := copiaIgual(p, filepath.Join(dst, rel)); err != nil {
			if _, e := os.Lstat(p); errors.Is(e, os.ErrNotExist) {
				return nil
			}
			return err
		}
		n++
		return nil
	})
	if err != nil {
		os.RemoveAll(dst)
		return "", err
	}
	if n == 0 {
		return "", nil
	}
	if id != "turbovault" && id != "turbogames" { // las que llevan contraseñas no se borran nunca solas
		limpiaCopias(nombre)
	}
	return dst, nil
}

// copiaIgual copia un archivo y lo vuelve a leer para asegurarse de que ha quedado igual.
func copiaIgual(src, dst string) error {
	b, err := leeConPaciencia(src)
	if err != nil {
		return err
	}
	if err := escribeSeguro(dst, b); err != nil {
		return err
	}
	if c, err := os.ReadFile(dst); err != nil || !bytes.Equal(b, c) {
		return errors.New("La copia no ha quedado igual que el original.")
	}
	return nil
}

const copiasPorHerramienta = 5

func limpiaCopias(nombre string) {
	entries, _ := os.ReadDir(carpetaCopias())
	var suyas []string
	for _, e := range entries {
		if e.IsDir() && strings.HasPrefix(e.Name(), nombre+" ") {
			suyas = append(suyas, e.Name())
		}
	}
	// El nombre acaba en la fecha: por ella, no por la versión.
	fecha := func(s string) string { return s[strings.LastIndex(s, " ")+1:] }
	sort.Slice(suyas, func(i, j int) bool { return fecha(suyas[i]) < fecha(suyas[j]) })
	for len(suyas) > copiasPorHerramienta {
		os.RemoveAll(filepath.Join(carpetaCopias(), suyas[0]))
		suyas = suyas[1:]
	}
}
