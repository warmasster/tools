package main

// Entrada «Turbo» del menú contextual clásico (registro de HKCU, no necesita
// administrador). En Windows 11 sale en «Mostrar más opciones» y con Mayús+clic derecho.

import (
	"crypto/sha256"
	"embed"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"

	"golang.org/x/sys/windows/registry"
)

const classesKey = `Software\Classes\`
const verbName = "TurboMENU"

// raizMenu es dónde cuelga el menú. Las pruebas ponen otra: nunca se toca el registro de verdad.
var raizMenu = registry.CURRENT_USER

// enPruebas: el QA está mirando. Ni registro, ni avisos de Windows, ni salir a la red.
func enPruebas() bool { return os.Getenv("TURBOQA") != "" }

func registroIntocable() bool { return enPruebas() && raizMenu == registry.CURRENT_USER }

type menuVerb struct {
	ID        string // acción (y nombre del icono)
	Title     string
	Arg       string // %1 para elementos, %V para el fondo de una carpeta
	AppliesTo string // condición AQS opcional
	Flags     uint32 // línea antes o después
}

const (
	lineaAntes   = 0x20 // ECF_SEPARATORBEFORE
	lineaDespues = 0x40 // ECF_SEPARATORAFTER
)

func appliesToExts(exts []string) string {
	parts := make([]string, len(exts))
	for i, e := range exts {
		parts[i] = "System.FileExtension:=." + e
	}
	return strings.Join(parts, " OR ")
}

func appliesToDrives(roots []string) string {
	parts := make([]string, len(roots))
	for i, r := range roots {
		parts[i] = `System.ItemPathDisplay:="` + r + `"`
	}
	return strings.Join(parts, " OR ")
}

// sitiosClasico: la clave del registro de cada sitio.
var sitiosClasico = []struct {
	root string
	en   sitio
}{
	{`*`, enArchivos}, {`Directory`, enCarpetas}, {`Directory\Background`, enFondo}, {`DesktopBackground`, enFondo}, {`Drive`, enUnidades},
}

// menuLayout: dónde va cada submenú y qué lleva. fijas son las unidades que no se expulsan.
func menuLayout(p menuPrefs, turbosend bool, fijas []string) map[string][]menuVerb {
	out := map[string][]menuVerb{}
	for _, s := range sitiosClasico {
		list := menuPara(s.en, p, turbosend)
		var verbs []menuVerb
		for i, a := range list {
			v := menuVerb{ID: a.ID, Title: a.Title, Arg: "%1"}
			if s.en == enFondo {
				v.Arg = "%V"
			}
			if a.Exts != nil {
				v.AppliesTo = appliesToExts(a.Exts())
			}
			if i > 0 && list[i-1].Grupo != a.Grupo {
				// La línea va con una que salga siempre: si se esconde, la línea se va con ella.
				if a.Exts != nil && list[i-1].Exts == nil {
					verbs[len(verbs)-1].Flags |= lineaDespues
				} else {
					v.Flags |= lineaAntes
				}
			}
			if s.en == enUnidades && a.ID == "lock" {
				v.Title = tituloExpulsar
				if len(fijas) > 0 {
					otra := v
					otra.Title, otra.AppliesTo = tituloUsando, appliesToDrives(fijas)
					v.AppliesTo = "NOT (" + otra.AppliesTo + ")"
					verbs = append(verbs, otra)
				}
			}
			verbs = append(verbs, v)
		}
		if len(verbs) > 0 {
			out[s.root] = verbs
		}
	}
	return out
}

func iconDir() string { return filepath.Join(cacheDir(), "icons") }

//go:embed menuicons/*.ico
var menuIcons embed.FS

// writeMenuIcons deja los iconos del menú en disco (el registro necesita rutas).
func writeMenuIcons() {
	os.MkdirAll(iconDir(), 0o755)
	ents, _ := menuIcons.ReadDir("menuicons")
	for _, e := range ents {
		b, _ := menuIcons.ReadFile("menuicons/" + e.Name())
		dst := filepath.Join(iconDir(), e.Name())
		if old, err := os.ReadFile(dst); err == nil && string(old) == string(b) {
			continue
		}
		os.WriteFile(dst, b, 0o644)
	}
}

// menuQueToca es el menú clásico que tiene que haber ahora mismo. Con el menú nuevo de
// Windows 11 puesto solo lleva las unidades, que son lo único que el nuevo no enseña.
func menuQueToca(soloUnidades bool) map[string][]menuVerb {
	p, _ := readMenuPrefs()
	l := menuLayout(p, detectDeps().TurboSEND != "", unidadesFijas())
	if soloUnidades {
		for root := range l {
			if root != `Drive` {
				delete(l, root)
			}
		}
	}
	return l
}

// selloMenu resume una lista: si el que hay escrito es otro, hay que rehacerla.
func selloMenu(exe string, verbs []menuVerb) string {
	return fmt.Sprintf("%x", sha256.Sum256([]byte(fmt.Sprintf("%s|%+v", exe, verbs))))[:16]
}

const valorSello = "Lista"

// registerMenu escribe (o reescribe) todas las entradas.
func registerMenu(exe string, soloUnidades bool) error {
	if registroIntocable() {
		return nil
	}
	writeMenuIcons()
	layout := menuQueToca(soloUnidades)
	for _, s := range sitiosClasico {
		base := classesKey + s.root + `\shell\` + verbName
		deleteTree(raizMenu, base)
		if len(layout[s.root]) == 0 {
			continue
		}
		if err := writeVerbs(base, exe, layout[s.root]); err != nil {
			return fmt.Errorf("no se pudo escribir en el registro: %w", err)
		}
	}
	shellChanged()
	return nil
}

func writeVerbs(base, exe string, verbs []menuVerb) error {
	k, _, err := registry.CreateKey(raizMenu, base, registry.ALL_ACCESS)
	if err != nil {
		return err
	}
	defer k.Close()
	k.SetStringValue("MUIVerb", "Turbo")
	k.SetStringValue("Icon", iconFor("turbo", exe))
	k.SetStringValue("SubCommands", "")
	for i, v := range verbs {
		key := fmt.Sprintf(`%s\shell\%02d%s`, base, i+1, v.ID)
		vk, _, err := registry.CreateKey(raizMenu, key, registry.ALL_ACCESS)
		if err != nil {
			return err
		}
		vk.SetStringValue("MUIVerb", v.Title)
		vk.SetStringValue("Icon", iconFor(v.ID, exe))
		vk.SetStringValue("MultiSelectModel", "Player")
		if v.AppliesTo != "" {
			vk.SetStringValue("AppliesTo", v.AppliesTo)
		}
		if v.Flags != 0 {
			vk.SetDWordValue("CommandFlags", v.Flags)
		}
		vk.Close()
		ck, _, err := registry.CreateKey(raizMenu, key+`\command`, registry.ALL_ACCESS)
		if err != nil {
			return err
		}
		ck.SetStringValue("", fmt.Sprintf(`"%s" %s "%s"`, exe, v.ID, v.Arg))
		ck.Close()
	}
	// Lo último: un menú a medias no lleva sello y se rehace.
	return k.SetStringValue(valorSello, selloMenu(exe, verbs))
}

func unregisterMenu() {
	if registroIntocable() {
		return
	}
	for _, s := range sitiosClasico {
		deleteTree(raizMenu, classesKey+s.root+`\shell\`+verbName)
	}
	shellChanged()
}

// menuInstalled dice si hay alguna entrada que apunte a este ejecutable.
func menuInstalled(exe string) bool {
	for _, s := range sitiosClasico {
		base := classesKey + s.root + `\shell\` + verbName + `\shell`
		k, err := registry.OpenKey(raizMenu, base, registry.ENUMERATE_SUB_KEYS)
		if err != nil {
			continue
		}
		names, _ := k.ReadSubKeyNames(-1)
		k.Close()
		for _, n := range names {
			ck, err := registry.OpenKey(raizMenu, base+`\`+n+`\command`, registry.QUERY_VALUE)
			if err != nil {
				continue
			}
			v, _, _ := ck.GetStringValue("")
			ck.Close()
			if strings.Contains(strings.ToLower(v), strings.ToLower(exe)) {
				return true
			}
		}
	}
	return false
}

// syncMenu rehace el menú si ha cambiado algo (TurboSEND instalado o quitado, otro disco, una
// versión con más acciones…). Se llama en segundo plano cada vez que se abre una ventana.
func syncMenu() {
	exe, err := os.Executable()
	if err != nil || registroIntocable() || !menuInstalled(exe) {
		return // no lo registramos si nadie lo instaló (p. ej. al probar el .exe suelto)
	}
	if solo := getSettings().Modern; !menuAlDia(exe, menuQueToca(solo)) {
		registerMenu(exe, solo)
	}
}

func menuAlDia(exe string, layout map[string][]menuVerb) bool {
	for _, s := range sitiosClasico {
		want, has := "", ""
		if v := layout[s.root]; len(v) > 0 {
			want = selloMenu(exe, v)
		}
		if k, err := registry.OpenKey(raizMenu, classesKey+s.root+`\shell\`+verbName, registry.QUERY_VALUE); err == nil {
			if has, _, err = k.GetStringValue(valorSello); err != nil {
				has = "?" // de una versión sin sello
			}
			k.Close()
		}
		if want != has {
			return false
		}
	}
	return true
}

func iconFor(id, exe string) string {
	p := filepath.Join(iconDir(), id+".ico")
	if _, err := os.Stat(p); err == nil {
		return p
	}
	return exe + ",0"
}

func deleteTree(root registry.Key, path string) {
	k, err := registry.OpenKey(root, path, registry.ENUMERATE_SUB_KEYS)
	if err == nil {
		names, _ := k.ReadSubKeyNames(-1)
		k.Close()
		for _, n := range names {
			deleteTree(root, path+`\`+n)
		}
	}
	registry.DeleteKey(root, path)
}

func shellChanged() {
	procSHChangeNotify.Call(0x08000000, 0, 0, 0) // SHCNE_ASSOCCHANGED
}

// ---------- órdenes de TurboSETUP ----------

func cliSetup() int {
	exe, err := os.Executable()
	if err != nil {
		return 1
	}
	// Al actualizar, el TurboMENU viejo que queda preparado en segundo plano seguiría
	// atendiendo el clic derecho hasta 15 min: se cierra para que entre el nuevo.
	quitIdle()
	if getSettings().Modern {
		registerModernMenu(exe) // si falla, vuelve al clásico
	}
	if err := registerMenu(exe, getSettings().Modern); err != nil {
		fmt.Fprintln(os.Stderr, err)
		return 1
	}
	setPrewarm(getSettings().Prewarm)
	if getSettings().Prewarm {
		// Se cerró el preparado viejo: el nuevo queda listo ya, no al volver a iniciar sesión.
		// (Sin salida estándar: no retiene la tubería de quien lanzó «setup».)
		if cmd := exec.Command(exe, "--idle"); cmd.Start() == nil {
			cmd.Process.Release()
		}
	}
	fmt.Println("TurboMENU instalado: busca «Turbo» en el clic derecho.")
	return 0
}

func cliUninstall() int {
	unregisterMenu()
	// Siempre, aunque el ajuste diga que está apagado: si un intento de activarlo
	// falló a medias, o se borraron los ajustes, quedarían el paquete y el certificado.
	disableModernMenu()
	setPrewarm(false)
	// Cierra cualquier TurboMENU preparado en segundo plano.
	quitIdle()
	os.RemoveAll(cacheDir())
	fmt.Println("TurboMENU desinstalado.")
	return 0
}

const runKey = `Software\Microsoft\Windows\CurrentVersion\Run`

// setPrewarm activa o quita el arranque oculto al iniciar sesión.
func setPrewarm(on bool) {
	if enPruebas() {
		return
	}
	k, _, err := registry.CreateKey(registry.CURRENT_USER, runKey, registry.SET_VALUE)
	if err != nil {
		return
	}
	defer k.Close()
	if !on {
		k.DeleteValue("TurboMENU")
		return
	}
	exe, _ := os.Executable()
	k.SetStringValue("TurboMENU", fmt.Sprintf(`"%s" --idle`, exe))
}
