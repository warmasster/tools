package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"
)

// Todo va en %LOCALAPPDATA%\Programs\Turbo: cada herramienta en su carpeta y,
// al lado, una copia de TurboSETUP para actualizar y desinstalar.
func rootDir() string {
	base := os.Getenv("LOCALAPPDATA")
	if base == "" {
		base, _ = os.UserCacheDir()
	}
	return filepath.Join(base, "Programs", "Turbo")
}

func toolDir(name string) string { return filepath.Join(rootDir(), name) }
func setupPath() string          { return filepath.Join(rootDir(), "TurboSETUP.exe") }

// La caché del navegador interno va en %TEMP%: así la carpeta de instalación
// solo tiene programas y se puede borrar entera sin esperar a WebView2.
func webviewDir() string { return filepath.Join(os.TempDir(), "TurboSETUP-webview") }

const uninstallKey = `Software\Microsoft\Windows\CurrentVersion\Uninstall\`

func regKeyName(id string) string { return uninstallKey + "Turbo." + id }

type Installed struct {
	Name    string
	Version string
	Kind    string
	Exe     string
	Missing bool // registrada, pero su .exe ya no está
	// AMedias: se cortó mientras se instalaba ("nueva") o se actualizaba ("otra").
	AMedias string
	// Saltada: se volvió atrás desde esta versión; no se vuelve a pedir.
	Saltada string
}

func (in Installed) nombre(id string) string {
	if in.Name != "" {
		return in.Name
	}
	return id
}

// Nombres de los valores propios en la entrada de cada herramienta.
const (
	valAMedias = "TurboAMedias"
	valSaltada = "TurboSaltada"
)

// entradas lee las herramientas apuntadas en el registro (las entradas de desinstalación
// de Windows), también las que se quedaron a medias o sin su programa.
func entradas() map[string]Installed {
	out := map[string]Installed{}
	nombres, err := reg.Claves(strings.TrimSuffix(uninstallKey, `\`))
	if err != nil {
		return out
	}
	for _, n := range nombres {
		if !strings.HasPrefix(n, "Turbo.") {
			continue
		}
		k := uninstallKey + n
		in := Installed{
			Name: reg.Texto(k, "DisplayName"), Version: reg.Texto(k, "DisplayVersion"),
			Kind: reg.Texto(k, "TurboKind"), Exe: reg.Texto(k, "DisplayIcon"),
			AMedias: reg.Texto(k, valAMedias), Saltada: reg.Texto(k, valSaltada),
		}
		if in.Exe != "" {
			if _, err := os.Stat(in.Exe); errors.Is(err, os.ErrNotExist) {
				in.Missing = true // la borraron a mano
			}
		}
		out[strings.TrimPrefix(n, "Turbo.")] = in
	}
	return out
}

// listInstalled: las que tienen su programa en su sitio.
func listInstalled() map[string]Installed { return conPrograma(true) }

// brokenInstalls: registradas cuyo .exe ya no existe (lo borraron a mano o se lo
// llevó un antivirus). Pueden seguir dejando cosas puestas: el clic derecho, el
// arranque con Windows o el puente de una extensión.
func brokenInstalls() map[string]Installed { return conPrograma(false) }

func conPrograma(si bool) map[string]Installed {
	out := entradas()
	for id, in := range out {
		if in.Missing == si {
			delete(out, id)
		}
	}
	return out
}

// ---------- poner en su sitio ----------

// replaceFile pone src en dst aunque dst esté abierto: Windows deja renombrar un
// .exe en uso, así que el viejo se aparta a .old y se borra cuando se pueda.
// Devuelve true si el viejo seguía abierto.
func replaceFile(src, dst string) (inUse bool, err error) {
	old := dst + ".old"
	if os.Remove(old) != nil {
		if _, e := os.Stat(old); e == nil {
			// El .old de una actualización anterior sigue abierto: otro nombre.
			old = fmt.Sprintf("%s.%d.old", dst, time.Now().UnixNano())
		}
	}
	if _, err := os.Stat(dst); err == nil {
		if err := os.Rename(dst, old); err != nil {
			return false, err
		}
	}
	if err := os.Rename(src, dst); err != nil {
		os.Rename(old, dst)
		return false, err
	}
	if _, err := os.Stat(old); err == nil {
		inUse = os.Remove(old) != nil
	}
	return inUse, nil
}

type InstallResult struct {
	Message string `json:"message"`
	// Detail: lo que pide algo más (sin permiso de administrador, sin acceso directo…).
	Detail string `json:"detail"`
	// Restart: la versión de antes sigue abierta.
	Restart bool `json:"restart"`
	// Cancelled y Offline no son errores del programa: se paró a propósito o no hay red.
	Cancelled bool `json:"cancelled"`
	Offline   bool `json:"offline"`
}

// comoInstalar: lo que se ha elegido en la ventana.
type comoInstalar struct {
	Escritorio bool // acceso directo en el escritorio; solo cuenta la primera vez
	// Abierta: qué hacer si la herramienta está abierta. "cerrar" le pide que se cierre y
	// luego la vuelve a abrir; "luego" (o nada) la deja, y lo nuevo se usa al reabrirla.
	Abierta string
	Volver  string // la versión que se deja atrás a propósito ("" si no se vuelve atrás)
}

// seCierraSola: su instalador cierra su ventana a la fuerza, así que antes hay que esperar
// a que la cierre quien la tiene abierta.
var seCierraSola = map[string]bool{"turbovault": true}

// parteDe: donde se va dejando la descarga. Lleva un trozo de la huella: si sale otra
// versión, no se sigue con lo que había de la anterior.
func parteDe(exe string, a Asset) string { return exe + "." + strings.ToLower(a.SHA256[:8]) + ".part" }

// prepara deja bajado el .exe de una herramienta, sin tocar nada más. Devuelve "" si el que
// está puesto ya es ese.
func prepara(ctx context.Context, t *Tool, onProgress progressFunc) (string, error) {
	exe := filepath.Join(toolDir(t.Name), t.Asset.Asset)
	if yaEsta(exe, t.Asset) {
		onProgress(Progreso{Done: t.Size, Total: t.Size})
		return "", nil
	}
	if len(t.SHA256) != 64 {
		return "", errSinHuella
	}
	part := parteDe(exe, t.Asset)
	return part, download(ctx, t.Asset, part, onProgress)
}

func installTool(ctx context.Context, t *Tool, como comoInstalar, onProgress progressFunc) (*InstallResult, error) {
	dir := toolDir(t.Name)
	exe := filepath.Join(dir, t.Asset.Asset)
	antes, estaba := entradas()[t.ID]
	part, err := prepara(ctx, t, onProgress)
	if err != nil {
		return nil, err
	}

	// Se baja antes de cerrar nada: así está cerrada lo menos posible.
	reabrir := false
	if len(ventanasDe(ventanasTurbo(), dir)) > 0 && (como.Abierta == "cerrar" || seCierraSola[t.ID]) {
		reabrir = true
		if err := esperaCerrada(ctx, dir, como.Abierta == "cerrar", onProgress); err != nil {
			return nil, err
		}
	}
	if como.Volver != "" {
		onProgress(Progreso{Fase: "copia"})
		if _, err := copiaAjustes(t.ID, antes.Version); err != nil {
			return nil, claro(err, "No se ha podido guardar una copia de sus ajustes, así que se queda la versión que tienes. "+explica(err).Error())
		}
	}
	if ctx.Err() != nil {
		return nil, context.Canceled
	}

	onProgress(Progreso{Fase: "instala"})
	os.Remove(filepath.Join(dir, marcaQuitada))
	enUso := false
	if part != "" {
		if enUso, err = replaceFile(part, exe); err != nil {
			os.Remove(part)
			if abiertoPorOtro(err) {
				return nil, claro(err, "Windows no deja cambiar su programa. Puede ser el antivirus, o que esté abierto. Ciérralo y vuelve a intentarlo.")
			}
			return nil, explica(err)
		}
	}

	res := &InstallResult{Message: t.Name + " " + t.Version + " instalado"}
	switch {
	case como.Volver != "":
		res.Message = t.Name + " ha vuelto a la " + t.Version
	case estaba && antes.AMedias == "" && !antes.Missing && newer(t.Version, antes.Version):
		res.Message = t.Name + " actualizado a la " + t.Version
	}
	if t.Kind == "setup" {
		// Se apunta antes de lanzar su instalador, que puede quedarse esperando a que se
		// conteste su aviso: si se cierra TurboSETUP a mitad, se sabe que está a medias.
		if err := empiezaSetup(t, exe, estaba); err != nil {
			return nil, err
		}
		dice, queja, err := ejecuta(exe, "setup")
		if err != nil {
			deshazSetup(t, dir, antes, estaba)
			motivo := conPunto(mayuscula(queja))
			if motivo == "" {
				motivo = conPunto(mayuscula(dice))
			}
			if motivo == "" {
				motivo = "Su instalador se ha parado sin decir por qué. Vuelve a intentarlo; si sigue igual, reinicia el PC y prueba otra vez."
			}
			return nil, claro(err, motivo)
		}
		if dice != "" && !estaba {
			res.Message = strings.TrimSuffix(ultimaLinea(dice), ".")
		}
		res.Detail = conPunto(mayuscula(traduceQueja(t.ID, queja)))
	}
	if err := writeUninstallEntry(t, exe); err != nil {
		return nil, claro(err, "Se ha bajado, pero Windows no ha dejado apuntarla como instalada. Vuelve a intentarlo.")
	}
	k := regKeyName(t.ID)
	reg.Quita(k, valAMedias)
	if como.Volver != "" {
		reg.Pon(k, valSaltada, como.Volver)
	} else {
		reg.Quita(k, valSaltada)
	}
	if t.Kind != "setup" && creaAcceso(startMenuLink(t.Name), exe, t.Summary) != nil {
		res.Detail = "No se ha podido poner en el menú Inicio, pero la puedes abrir desde aquí."
	}
	// El del escritorio, solo la primera vez: si luego se borra, no vuelve a salir.
	if primera := !estaba || antes.AMedias == "nueva"; primera && como.Escritorio && (t.Kind != "setup" || t.Open) {
		creaAcceso(desktopLink(t.Name), exe, t.Summary)
	}
	ensureSetupCopy()
	refreshTurboMENU(t.ID)

	abiertas := ventanasTurbo()
	if reabrir && len(ventanasDe(abiertas, dir)) == 0 && (t.Kind != "setup" || t.Open) {
		lanza(exe)
	}
	res.Restart = sigueLaVieja(abiertas, dir)
	if enUso && t.Kind != "setup" && !reabrir && len(ventanasDe(abiertas, dir)) == 0 {
		// Está junto al reloj, sin ventana: la ficha no puede enseñar «Reiniciar».
		res.Detail = t.Name + " sigue en marcha junto al reloj con la versión de antes. La nueva se usa al cerrarlo desde su icono y volver a abrirlo."
	}
	return res, nil
}

// empiezaSetup apunta la herramienta antes de lanzar su instalador.
func empiezaSetup(t *Tool, exe string, estaba bool) error {
	marca := "otra"
	if !estaba {
		marca = "nueva"
		if err := writeUninstallEntry(t, exe); err != nil {
			return claro(err, "Se ha bajado, pero Windows no ha dejado apuntarla como instalada. Vuelve a intentarlo.")
		}
	} else if reg.Texto(regKeyName(t.ID), valAMedias) == "nueva" {
		marca = "nueva"
	}
	return reg.Pon(regKeyName(t.ID), valAMedias, marca)
}

// deshazSetup: su instalador ha fallado. Si era nueva no se dejan restos; si no, se queda
// apuntada con la versión que tenía, para poder repetir.
func deshazSetup(t *Tool, dir string, antes Installed, estaba bool) {
	if estaba {
		if antes.AMedias == "" {
			reg.Quita(regKeyName(t.ID), valAMedias)
		}
		return
	}
	cleanupLeftovers(t.ID)
	reg.Borra(regKeyName(t.ID))
	if insideRoot(dir) {
		borraCarpeta(dir)
	}
}

func ultimaLinea(s string) string {
	l := strings.Split(strings.TrimSpace(s), "\n")
	return strings.TrimSpace(l[len(l)-1])
}

// traduceQueja: lo que las herramientas escriben para su registro, dicho para quien instala.
func traduceQueja(id, queja string) string {
	if id == "turbomon" && strings.Contains(queja, "sin permiso de administrador") {
		return "Sin permiso de administrador no puede enseñar los FPS. Si lo quieres, ábrela y dale permiso desde allí."
	}
	if id == "turbocam" && strings.Contains(queja, "cámara nativa") {
		return "Alguna aplicación puede que no vea la cámara. En los ajustes de TurboCAM se puede volver a intentar."
	}
	return ultimaLinea(queja)
}

// refreshTurboMENU avisa a TurboMENU de que ha cambiado lo instalado, para que su
// menú enseñe o quite las opciones que dependen de otras herramientas (TurboSEND).
func refreshTurboMENU(changed string) {
	if changed == "turbomenu" {
		return
	}
	if in, ok := listInstalled()["turbomenu"]; ok && in.Exe != "" {
		ejecuta(in.Exe, "refresh")
	}
}

func writeUninstallEntry(t *Tool, exe string) error {
	var size uint32
	if st, err := os.Stat(exe); err == nil {
		size = uint32(st.Size() / 1024)
	}
	k := regKeyName(t.ID)
	// La primera, comprobando que se deja escribir; las demás van a la misma clave.
	if err := reg.Pon(k, "DisplayName", t.Name); err != nil {
		return err
	}
	for nombre, valor := range map[string]any{
		"DisplayVersion":  t.Version,
		"DisplayIcon":     exe,
		"Publisher":       "Fernando",
		"InstallLocation": filepath.Dir(exe),
		"URLInfoAbout":    "https://github.com/" + repo,
		"InstallDate":     time.Now().Format("20060102"),
		"UninstallString": fmt.Sprintf(`"%s" --uninstall %s`, setupPath(), t.ID),
		"TurboKind":       t.Kind,
		"EstimatedSize":   size,
		"NoModify":        uint32(1),
		"NoRepair":        uint32(1),
	} {
		if err := reg.Pon(k, nombre, valor); err != nil {
			return err
		}
	}
	return nil
}

var muCopiaSetup sync.Mutex

// ensureSetupCopy deja una copia de TurboSETUP en la carpeta de instalación, con su
// acceso directo, para poder actualizar y desinstalar sin volver a descargarlo.
func ensureSetupCopy() {
	muCopiaSetup.Lock() // se pueden instalar dos a la vez
	defer muCopiaSetup.Unlock()
	self, err := os.Executable()
	if err != nil {
		return
	}
	dst := setupPath()
	_, dstErr := os.Stat(dst)
	installed := installedSetupVersion()
	switch {
	case mismaRuta(self, dst):
		setSetupVersion(version)
	case dstErr == nil && installed != "" && newer(installed, version):
		// Es un TurboSETUP más viejo (p. ej. uno que quedó en Descargas): no sustituye
		// a la copia instalada, que es la que usan los «Desinstalar» de Windows.
	default:
		tmp := dst + ".new"
		if err := copyFile(self, tmp); err == nil {
			if _, err := replaceFile(tmp, dst); err != nil {
				os.Remove(tmp)
			} else {
				setSetupVersion(version)
			}
		}
	}
	creaAcceso(startMenuLink("TurboSETUP"), dst, "Instala y actualiza las herramientas Turbo")
}

// La versión de la copia instalada de TurboSETUP se apunta en el registro.
const setupRegKey = `Software\Turbo`

func installedSetupVersion() string { return reg.Texto(setupRegKey, "SetupVersion") }

func setSetupVersion(v string) { reg.Pon(setupRegKey, "SetupVersion", v) }

// apuntaVersion: si el que arranca es el TurboSETUP instalado, se apunta su versión. Se ha
// podido actualizar solo, y sin esto uno viejo de Descargas lo volvería a pisar.
func apuntaVersion() {
	if self, err := os.Executable(); err == nil && mismaRuta(self, setupPath()) && installedSetupVersion() != version {
		setSetupVersion(version)
	}
}

func mismaRuta(a, b string) bool { return strings.EqualFold(filepath.Clean(a), filepath.Clean(b)) }

func copyFile(src, dst string) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.Create(dst)
	if err != nil {
		return err
	}
	if _, err := io.Copy(out, in); err != nil {
		out.Close()
		os.Remove(dst)
		return err
	}
	return out.Close()
}

// ---------- desinstalar ----------

// uninstallTool quita una herramienta. Si está abierta, con cerrar se le pide que se cierre
// y se espera; sin él, no se toca nada. Sus ajustes y archivos se quedan siempre: sinDatos solo
// dice que después se van a borrar, para no contar que siguen ahí.
func uninstallTool(ctx context.Context, id string, cerrar, sinDatos bool, onProgress progressFunc) (string, error) {
	in, ok := entradas()[id]
	if !ok {
		return "", errors.New("Esa herramienta ya no está instalada.")
	}
	name := in.nombre(id)
	dir := ""
	if in.Exe != "" {
		dir = filepath.Dir(in.Exe)
	}
	if len(ventanasDe(ventanasTurbo(), dir)) > 0 {
		if !cerrar {
			return "", claro(winEnUso, name+" está abierto. Ciérralo y vuelve a intentarlo.")
		}
		if err := esperaCerrada(ctx, dir, true, onProgress); err != nil {
			return "", err
		}
	}
	onProgress(Progreso{Fase: "quita"})
	msg := name + " desinstalado"
	switch {
	case in.Missing || in.Exe == "":
		msg = quitaSinPrograma(ctx, id, in, msg, sinDatos)
	case in.Kind == "setup":
		dice, queja, err := ejecuta(in.Exe, "uninstall")
		if err != nil {
			motivo := conPunto(mayuscula(queja))
			if motivo == "" {
				motivo = "Se ha parado sin decir por qué. Vuelve a intentarlo; si sigue igual, reinicia el PC y prueba otra vez."
			}
			return "", claro(err, motivo)
		}
		msg = alDesinstalar(id, msg, dice, sinDatos)
	default:
		// Si está abierto no se puede borrar: mejor avisar antes de tocar nada.
		probe := in.Exe + ".del"
		if err := os.Rename(in.Exe, probe); err != nil {
			if !os.IsNotExist(err) {
				return "", noSeDeja(name, dir, err)
			}
		} else if err := os.Remove(probe); err != nil {
			os.Rename(probe, in.Exe)
			return "", noSeDeja(name, dir, err)
		}
	}
	quitaArranque(name, in.Exe)
	return finishUninstall(id, name, dir, msg), nil
}

// noSeDeja: no se puede borrar el programa de una herramienta que no tiene ninguna ventana.
func noSeDeja(name, dir string, err error) error {
	if hayProceso(dir) {
		return claro(err, name+" sigue en marcha junto al reloj. Ciérralo desde su icono y vuelve a intentarlo.")
	}
	return claro(err, "Windows no deja borrar el programa de "+name+". Puede ser el antivirus. Vuelve a intentarlo en un momento.")
}

// quitaArranque quita lo que la abre con Windows (TurboSEND se apunta ahí y no tiene
// desinstalador), solo si es el programa que se está desinstalando y no otra copia.
func quitaArranque(name, exe string) {
	orden := strings.TrimSpace(reg.Texto(claveRun, name))
	if exe == "" || orden == "" {
		return
	}
	suyo, _, _ := strings.Cut(strings.TrimPrefix(orden, `"`), `"`)
	if strings.EqualFold(orden, exe) || strings.HasPrefix(orden, `"`) && mismaRuta(suyo, exe) {
		reg.Quita(claveRun, name)
		reg.Quita(claveRunAprobado, name)
	}
}

// marcaQuitada se deja en la carpeta de una herramienta desinstalada que no se ha podido
// borrar entera. Al volver a abrir TurboSETUP solo se borran las que la tienen: una carpeta
// sin apuntar y sin marca puede ser de una instalación que se cortó.
const marcaQuitada = "quitada.txt"

// finishUninstall quita accesos directos, la entrada de Windows y la carpeta.
func finishUninstall(id, name, dir, msg string) string {
	os.Remove(startMenuLink(name))
	os.Remove(desktopLink(name))
	reg.Borra(regKeyName(id))
	defer refreshTurboMENU(id)
	if insideRoot(dir) && !borraCarpeta(dir) {
		// Algo sigue abierto (p. ej. Chrome con el puente de una extensión): lo que quede
		// se borra la próxima vez que se abra TurboSETUP.
		quien := "cierra " + name + " si sigue junto al reloj"
		if extensiones[id] != "" {
			quien = "cierra el navegador"
		}
		msg = conPunto(msg) + " Quedan archivos en uso: " + quien + " (o reinicia el PC) y abre TurboSETUP otra vez para que termine de borrarlos"
	}
	if !quedaAlguna() {
		os.Remove(startMenuLink("TurboSETUP"))
	}
	return strings.TrimSuffix(conPunto(msg), ".")
}

// borraCarpeta borra la carpeta de una herramienta. Si no puede entera, la deja marcada.
func borraCarpeta(dir string) bool {
	if os.RemoveAll(dir) == nil {
		return true
	}
	_ = escribeSeguro(filepath.Join(dir, marcaQuitada), []byte("Esta herramienta se ha desinstalado. TurboSETUP borra esta carpeta la próxima vez que se abra.\r\n"))
	return false
}

// quedaAlguna: si no se puede leer el registro se cuenta que sí, porque al que no le queda
// ninguna se le borra la carpeta entera.
func quedaAlguna() bool {
	nombres, err := reg.Claves(strings.TrimSuffix(uninstallKey, `\`))
	if err != nil {
		return !errors.Is(err, os.ErrNotExist)
	}
	return slices.ContainsFunc(nombres, func(n string) bool { return strings.HasPrefix(n, "Turbo.") })
}

// quitaSinPrograma desinstala una herramienta a la que le falta el .exe. Las que se
// instalan solas (clic derecho, extensiones) dejan cosas que solo su programa sabe
// quitar del todo, así que se vuelve a bajar a su sitio y se le pide que se
// desinstale. Sin conexión se quita lo que se conoce del registro.
func quitaSinPrograma(ctx context.Context, id string, in Installed, msg string, sinDatos bool) string {
	if in.Kind != "setup" {
		return msg
	}
	if err := restoreExe(ctx, id, in.Exe); err != nil {
		cleanupLeftovers(id)
		return msg + ". Faltaba su programa y no se ha podido bajar para que se quitara del todo; se ha quitado lo que deja en Windows"
	}
	dice, _, err := ejecuta(in.Exe, "uninstall")
	if err != nil {
		cleanupLeftovers(id)
		return msg
	}
	return alDesinstalar(id, msg, dice, sinDatos)
}

// alDesinstalar: lo que se cuenta al acabar, que es lo que diga ella. Si también se van sus
// datos no, porque suele decir dónde se quedan.
func alDesinstalar(id, msg, dice string, sinDatos bool) string {
	switch {
	case dice != "" && !sinDatos:
		return dice
	case extensiones[id] != "":
		return msg + ". Quita también la extensión en la página de extensiones del navegador"
	}
	return msg
}

// restoreExe vuelve a bajar el .exe de una herramienta a la ruta donde estaba.
func restoreExe(ctx context.Context, id, exe string) error {
	if exe == "" || !insideRoot(filepath.Dir(exe)) {
		return errors.New("ruta desconocida")
	}
	m, err := fetchManifest(ctx)
	if err != nil {
		return err
	}
	t := m.find(id)
	if t == nil || !strings.EqualFold(filepath.Base(exe), t.Asset.Asset) || len(t.SHA256) != 64 {
		return errors.New("no está en el catálogo")
	}
	ctx, cancel := context.WithTimeout(ctx, 10*time.Minute)
	defer cancel()
	part := parteDe(exe, t.Asset)
	if err := download(ctx, t.Asset, part, func(Progreso) {}); err != nil {
		os.Remove(part)
		return err
	}
	if err := os.Rename(part, exe); err != nil {
		os.Remove(part)
		return err
	}
	return nil
}

// Puentes de las extensiones: mismas claves que registran sus instaladores.
var nativeHostKeys = []string{
	`Software\Google\Chrome\NativeMessagingHosts\`,
	`Software\Microsoft\Edge\NativeMessagingHosts\`,
	`Software\BraveSoftware\Brave-Browser\NativeMessagingHosts\`,
	`Software\Chromium\NativeMessagingHosts\`,
	`Software\Vivaldi\NativeMessagingHosts\`,
}

// cleanupLeftovers quita del registro lo que deja cada herramienta «setup» (sin su
// .exe no se puede hacer mejor). Los datos del usuario (bóveda, ajustes) no se tocan.
func cleanupLeftovers(id string) {
	host := map[string]string{"turbodl": "com.turbodl.native", "turboblock": "com.turboblock.native", "turbovault": "com.turbovault.native"}[id]
	if host != "" {
		for _, k := range nativeHostKeys {
			reg.Borra(k + host)
		}
	}
	switch id {
	case "turbovault":
		reg.Quita(claveRun, "TurboVAULT")
	case "turbomon":
		reg.Quita(claveRun, "TurboMON")
	case "turbomenu":
		reg.Quita(claveRun, "TurboMENU")
		for _, root := range []string{`*`, `Directory`, `Directory\Background`} {
			reg.Borra(`Software\Classes\` + root + `\shell\TurboMENU`)
		}
	case "turbocam":
		// La cámara virtual, registrada en HKCU para las apps de 64 y de 32 bits.
		const clsid = `{F5716436-EE88-4461-A891-B532EE167F6C}`
		const videoCategory = `{860BB310-5D01-11D0-BD3B-00A0C911CE86}`
		for _, classes := range []string{`Software\Classes\`, `Software\Classes\WOW6432Node\`} {
			reg.Borra(classes + `CLSID\` + videoCategory + `\Instance\` + clsid)
			reg.Borra(classes + `CLSID\` + clsid)
		}
	}
}

// claveRun: lo que se abre con Windows.
const claveRun = `Software\Microsoft\Windows\CurrentVersion\Run`

// insideRoot: dir es una carpeta de herramienta dentro de Programs\Turbo (nunca la propia raíz).
func insideRoot(dir string) bool {
	if dir == "" {
		return false
	}
	root := strings.ToLower(filepath.Clean(rootDir())) + string(os.PathSeparator)
	return strings.HasPrefix(strings.ToLower(filepath.Clean(dir))+string(os.PathSeparator), root) &&
		!strings.EqualFold(filepath.Clean(dir), filepath.Clean(rootDir()))
}

// removeEverythingLater borra la carpeta Turbo entera cuando este proceso termine
// (se usa al quitar la última herramienta: no deja nada atrás).
func removeEverythingLater() {
	quitaAvisos()
	borraPrefs()
	reg.Borra(setupRegKey)
	root := rootDir()
	if _, err := os.Stat(root); err != nil || hayProgramaSuelto(root) {
		return
	}
	borraLuego(root)
}

// hayProgramaSuelto: hay una herramienta que Windows no tiene apuntada (se cortó al instalarla
// con un TurboSETUP de antes, o se ha limpiado el registro). Puede estar en uso: no se borra.
func hayProgramaSuelto(root string) bool {
	exes, _ := filepath.Glob(filepath.Join(root, "*", "*.exe"))
	return slices.ContainsFunc(exes, func(p string) bool { return !estaQuitada(filepath.Dir(p)) })
}

var borraLuego = func(root string) {
	cmd := exec.Command("cmd")
	hideWindow(cmd)
	// La línea se escribe a mano: exec escaparía las comillas como \" y cmd.exe no
	// entiende eso (la ruta llegaba rota y no se borraba nada).
	cmd.SysProcAttr.CmdLine = fmt.Sprintf(`cmd /d /c "ping -n 4 127.0.0.1 >nul & rmdir /s /q "%s""`, root)
	cmd.Start()
}

// cleanupOldFiles borra lo que dejaron actualizaciones de programas que estaban
// abiertos (.old), descargas cortadas (.part, .new) y carpetas de herramientas
// desinstaladas que no se pudieron borrar al quitarlas.
func cleanupOldFiles() {
	root := rootDir()
	otro := otherSetupRunning()
	if self, err := os.Executable(); err == nil {
		quitaRestosJunto(self, otro)
	}
	pats := []string{"*.old"}
	if !otro { // otro TurboSETUP puede estar descargando o instalando: solo los .old
		pats = append(pats, "*.part", "*.new")
	}
	for _, pat := range pats {
		for _, m := range globBoth(root, pat) {
			os.Remove(m)
		}
	}
	if otro {
		return
	}
	// Sin poder leer las claves de desinstalación no se sabe qué está instalado.
	if _, err := reg.Claves(strings.TrimSuffix(uninstallKey, `\`)); err != nil {
		return
	}
	installed := map[string]bool{}
	for _, in := range entradas() {
		if in.Exe != "" {
			installed[strings.ToLower(filepath.Dir(in.Exe))] = true
			installed[strings.ToLower(filepath.Base(filepath.Dir(in.Exe)))] = true
		}
		if in.Name != "" {
			installed[strings.ToLower(in.Name)] = true // cada herramienta va en Turbo\<Nombre>
		}
	}
	entries, _ := os.ReadDir(root)
	for _, e := range entries {
		dir := filepath.Join(root, e.Name())
		// Se comprueba por ruta y por nombre: una ruta guardada de otra forma (nombre
		// corto 8.3, otra letra de unidad…) no debe hacer pasar por quitada una instalada.
		if !e.IsDir() || installed[strings.ToLower(dir)] || installed[strings.ToLower(e.Name())] {
			continue
		}
		if estaQuitada(dir) {
			os.RemoveAll(dir)
		} else {
			os.Remove(dir) // solo si está vacía: la de una descarga que se canceló
		}
	}
}

// quitaRestosJunto borra lo que dejó este mismo programa al actualizarse, allí donde esté
// (Descargas, el escritorio…): TurboSETUP.exe.old y lo que bajó a medias.
func quitaRestosJunto(self string, soloViejos bool) {
	base := strings.ToLower(filepath.Base(self)) + "."
	entries, _ := os.ReadDir(filepath.Dir(self))
	for _, e := range entries {
		n := strings.ToLower(e.Name())
		if e.IsDir() || !strings.HasPrefix(n, base) {
			continue
		}
		if strings.HasSuffix(n, ".old") || !soloViejos && (strings.HasSuffix(n, ".new") || strings.HasSuffix(n, ".part")) {
			os.Remove(filepath.Join(filepath.Dir(self), e.Name()))
		}
	}
}

// globBoth busca el patrón en la raíz y en las carpetas de cada herramienta.
func globBoth(root, pat string) []string {
	a, _ := filepath.Glob(filepath.Join(root, pat))
	b, _ := filepath.Glob(filepath.Join(root, "*", pat))
	return append(a, b...)
}

// estaQuitada: la carpeta es de una herramienta desinstalada que no se pudo borrar entera.
func estaQuitada(dir string) bool {
	_, err := os.Stat(filepath.Join(dir, marcaQuitada))
	return err == nil && insideRoot(dir)
}

func cliUninstall(id string) int {
	in, ok := entradas()[id]
	if !ok {
		reg.Borra(regKeyName(id))
		avisoWindows("TurboSETUP", "Esa herramienta ya no está instalada.", mbInfo)
		return 0
	}
	name := in.nombre(id)
	pregunta := "¿Quieres desinstalar " + name + "?\n\nSe borra el programa y sus accesos directos. Tus ajustes y archivos no se tocan (si también los quieres borrar, hazlo desde TurboSETUP)."
	abierta := in.Exe != "" && len(ventanasDe(ventanasTurbo(), filepath.Dir(in.Exe))) > 0
	if abierta {
		pregunta += "\n\nAhora está abierto: se le pedirá que se cierre."
	}
	if !preguntaWindows("Desinstalar "+name, pregunta) {
		return 1
	}
	// Con plazo: aquí no hay ventana donde decir que se está esperando a que se cierre.
	ctx, cancel := context.WithTimeout(context.Background(), plazoCierreWindows)
	defer cancel()
	msg, err := uninstallTool(ctx, id, true, false, func(Progreso) {})
	if err != nil {
		texto := err.Error()
		if errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) {
			texto = name + " sigue abierto. Ciérralo y vuelve a intentarlo."
		}
		avisoWindows("Desinstalar "+name, texto, mbError)
		return 1
	}
	avisoWindows("Desinstalar "+name, conPunto(msg), mbInfo)
	// Después del aviso: el borrado espera unos segundos a que este TurboSETUP se
	// cierre, y mientras el aviso está abierto su .exe no se puede borrar.
	if !quedaAlguna() {
		removeEverythingLater()
	}
	return 0
}

var plazoCierreWindows = 2 * time.Minute
