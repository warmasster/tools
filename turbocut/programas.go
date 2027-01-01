package main

import (
	"cmp"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"syscall"
	"time"

	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
)

// Programas y juegos instalados, con lo que ocupan de verdad. La lista sale del registro de
// Windows (solo se lee) y de las bibliotecas de Steam; desinstalar lo hace el desinstalador de
// cada uno, no TurboCUT.

type Program struct {
	Key       string `json:"key"`
	Name      string `json:"name"`
	Publisher string `json:"publisher,omitempty"`
	Kind      string `json:"kind"`           // "programa" o "steam"
	Path      string `json:"path,omitempty"` // su carpeta, si se sabe
	ID        int32  `json:"id"`             // su carpeta en el análisis (-1 si no está)
	Size      int64  `json:"size"`
	Real      bool   `json:"real"` // medido; si no, es lo que dice Windows (0: tampoco lo dice)
	When      int64  `json:"when,omitempty"`
	Icon      bool   `json:"icon"`
	Settings  bool   `json:"settings"` // se quita desde la Configuración de Windows

	uninstall string // la orden del desinstalador
	guard     string // si no se sabe su carpeta, la de su desinstalador: tampoco se mueve
	icon      string // de dónde sale el icono
	user      bool   // instalado solo para este usuario
	declared  int64
	manifest  string // Steam: el archivo que dice que está instalado
	appid     string
	hive      registry.Key
	sub       string
	view      uint32
}

type programDir struct{ dir, name string }

// De dónde sale la lista y qué se hace con ella (las pruebas ponen los suyos: ni leen el registro
// de verdad ni abren ningún desinstalador).
var (
	programsRead  = readPrograms
	programLaunch = launchUninstaller
	programThere  = stillInstalled
)

const uninstallKey = `Software\Microsoft\Windows\CurrentVersion\Uninstall`

func readPrograms() []*Program {
	var out []*Program
	for _, h := range []struct {
		hive registry.Key
		name string
		view uint32
	}{{registry.LOCAL_MACHINE, "pc64", registry.WOW64_64KEY}, {registry.LOCAL_MACHINE, "pc32", registry.WOW64_32KEY}, {registry.CURRENT_USER, "yo", 0}} {
		out = append(out, readUninstall(h.hive, uninstallKey, h.name, h.view)...)
	}
	return mergeSteam(out, steamGames(steamDir()))
}

// readUninstall lee una rama de «Aplicaciones instaladas».
func readUninstall(hive registry.Key, path, name string, view uint32) []*Program {
	root, err := registry.OpenKey(hive, path, registry.ENUMERATE_SUB_KEYS|view)
	if err != nil {
		return nil
	}
	defer root.Close()
	subs, _ := root.ReadSubKeyNames(-1)
	var out []*Program
	for _, s := range subs {
		k, err := registry.OpenKey(root, s, registry.QUERY_VALUE|view)
		if err != nil {
			continue
		}
		str := func(n string) string { v, _, _ := k.GetStringValue(n); return strings.TrimSpace(v) }
		num := func(n string) uint64 { v, _, _ := k.GetIntegerValue(n); return v }
		p := &Program{Key: name + `\` + s, Name: str("DisplayName"), Publisher: str("Publisher"), Kind: "programa", ID: none,
			Path: cleanDir(str("InstallLocation")), uninstall: str("UninstallString"), icon: str("DisplayIcon"),
			user: hive == registry.CURRENT_USER, declared: int64(num("EstimatedSize")) << 10, hive: hive, sub: path + `\` + s, view: view}
		if d, err := time.ParseInLocation("20060102", str("InstallDate"), time.Local); err == nil {
			p.When = d.Unix()
		}
		skip := p.Name == "" || p.uninstall == "" || num("SystemComponent") == 1 || str("ParentKeyName") != "" || str("ReleaseType") != ""
		k.Close()
		if skip {
			continue
		}
		if p.Path == "" {
			p.Path = dirOfIcon(p.icon)
		}
		if p.Path == "" {
			exe, _ := splitCommand(expandPercent(p.uninstall))
			p.guard = guardDir(exe)
		}
		out = append(out, p)
	}
	return out
}

// cleanDir deja una carpeta de instalación en condiciones, o «» si lo que pone no es la carpeta
// de un solo programa (un disco entero, «Archivos de programa»…).
func cleanDir(p string) string {
	p = strings.Trim(strings.TrimSpace(p), `"`)
	if p == "" || !filepath.IsAbs(p) {
		return ""
	}
	p = strings.TrimRight(filepath.Clean(p), `\`)
	low := strings.ToLower(p)
	for _, d := range []string{env("ProgramFiles"), env("ProgramFiles(x86)"), env("ProgramData"), env("LOCALAPPDATA"), env("APPDATA"), env("USERPROFILE"), env("SystemRoot"), env("LOCALAPPDATA") + `\programs`} {
		if d != "" && (low == d || strings.HasPrefix(d, low+`\`)) {
			return ""
		}
	}
	if win := env("SystemRoot"); len(p) <= 2 || inside(low, win) || strings.HasSuffix(low, `\common files`) {
		return ""
	}
	return p
}

// guardDir es la carpeta de un desinstalador, si no es una de las del usuario (con uno suelto en
// «Descargas» no se puede decir que todo lo de al lado sea de ese programa).
func guardDir(exe string) string {
	d := cleanDir(filepath.Dir(exe))
	for _, f := range yourFolders() {
		if d != "" && inside(strings.ToLower(f.Path), strings.ToLower(d)) {
			return ""
		}
	}
	return d
}

// dirOfIcon: muchos programas no dicen su carpeta, pero su icono está dentro. Solo vale si es una
// carpeta de las de programas: el icono puede estar en cualquier otro sitio.
func dirOfIcon(icon string) string {
	file, _ := iconFile(icon)
	low := strings.ToLower(file)
	for _, d := range []string{env("ProgramFiles"), env("ProgramFiles(x86)"), env("LOCALAPPDATA") + `\programs`} {
		if d == "" || !strings.HasPrefix(low, d+`\`) || strings.HasPrefix(low, d+`\common files\`) {
			continue
		}
		if rest := low[len(d)+1:]; strings.Contains(rest, `\`) {
			return cleanDir(filepath.Dir(file))
		}
	}
	return ""
}

// iconFile separa «C:\x\x.exe,3» en el archivo y el número del icono.
func iconFile(s string) (string, int) {
	s = strings.TrimSpace(s)
	n := 0
	if i := strings.LastIndexByte(s, ','); i > 0 {
		if v, err := strconv.Atoi(strings.TrimSpace(s[i+1:])); err == nil {
			s, n = s[:i], v
		}
	}
	return strings.Trim(strings.TrimSpace(s), `"`), n
}

// ---------- Steam ----------

func steamDir() string {
	if k, err := registry.OpenKey(registry.CURRENT_USER, `Software\Valve\Steam`, registry.QUERY_VALUE); err == nil {
		defer k.Close()
		if v, _, err := k.GetStringValue("SteamPath"); err == nil {
			return filepath.Clean(strings.ReplaceAll(v, "/", `\`))
		}
	}
	if k, err := registry.OpenKey(registry.LOCAL_MACHINE, `Software\Valve\Steam`, registry.QUERY_VALUE|registry.WOW64_32KEY); err == nil {
		defer k.Close()
		if v, _, err := k.GetStringValue("InstallPath"); err == nil {
			return filepath.Clean(v)
		}
	}
	return ""
}

// vdfPairs lee los pares "clave" "valor" de un archivo de Steam, sin mirar cómo van anidados: para
// lo que se busca aquí basta.
func vdfPairs(b []byte) [][2]string {
	var words []string
	var out [][2]string
	for i := 0; i < len(b); i++ {
		switch b[i] {
		case '\n':
			if len(words) == 2 {
				out = append(out, [2]string{strings.ToLower(words[0]), words[1]})
			}
			words = words[:0]
		case '"':
			var s []byte
			for i++; i < len(b) && b[i] != '"'; i++ {
				if b[i] == '\\' && i+1 < len(b) {
					i++
				}
				s = append(s, b[i])
			}
			words = append(words, string(s))
		}
	}
	if len(words) == 2 {
		out = append(out, [2]string{strings.ToLower(words[0]), words[1]})
	}
	return out
}

func steamGames(steam string) []*Program {
	if steam == "" {
		return nil
	}
	libs, seen := []string{steam}, map[string]bool{strings.ToLower(steam): true}
	b, _ := os.ReadFile(filepath.Join(steam, "steamapps", "libraryfolders.vdf"))
	for _, kv := range vdfPairs(b) {
		if p := filepath.Clean(kv[1]); kv[0] == "path" && !seen[strings.ToLower(p)] {
			seen[strings.ToLower(p)] = true
			libs = append(libs, p)
		}
	}
	var out []*Program
	for _, lib := range libs {
		acfs, _ := filepath.Glob(filepath.Join(lib, "steamapps", "appmanifest_*.acf"))
		for _, f := range acfs {
			b, err := os.ReadFile(f)
			if err != nil {
				continue
			}
			v := map[string]string{}
			for _, kv := range vdfPairs(b) {
				if _, ok := v[kv[0]]; !ok { // los de arriba del todo son los del juego
					v[kv[0]] = kv[1]
				}
			}
			dir := v["installdir"]
			if v["appid"] == "" || v["name"] == "" || dir == "" || dir != filepath.Base(dir) || !digits(v["appid"]) || v["appid"] == "228980" { // las piezas comunes de Steam no son un juego
				continue
			}
			size, _ := strconv.ParseInt(v["sizeondisk"], 10, 64)
			p := &Program{Key: `steam\` + v["appid"], Name: v["name"], Publisher: "Steam", Kind: "steam", ID: none, Path: filepath.Join(lib, "steamapps", "common", dir),
				declared: size, manifest: f, appid: v["appid"]}
			if s, err := strconv.ParseInt(v["lastupdated"], 10, 64); err == nil {
				p.When = s
			}
			out = append(out, p)
		}
	}
	return out
}

func digits(s string) bool {
	for _, c := range s {
		if c < '0' || c > '9' {
			return false
		}
	}
	return s != ""
}

// mergeSteam junta las dos listas: los juegos de Steam salen también en el registro
// («Steam App 220»), y de ahí se aprovecha el icono.
func mergeSteam(reg, games []*Program) []*Program {
	by := map[string]*Program{}
	for _, g := range games {
		by[g.appid] = g
	}
	out := games
	seen := map[string]bool{}
	for _, p := range reg {
		id := p.Key[strings.LastIndexByte(p.Key, '\\')+1:]
		if g := by[strings.TrimPrefix(id, "Steam App ")]; g != nil && strings.HasPrefix(id, "Steam App ") {
			g.icon = p.icon
			continue
		}
		k := strings.ToLower(p.Name + "|" + p.Path)
		if seen[k] { // el mismo, apuntado en las dos mitades del registro
			continue
		}
		seen[k] = true
		out = append(out, p)
	}
	return out
}

// ---------- la lista ----------

// Programs son los programas instalados, del que más ocupa al que menos.
func (a *App) Programs() ([]*Program, error) {
	list := programsRead()
	a.keepDirs(list)
	shared := map[string]int{}
	for _, p := range list {
		shared[strings.ToLower(p.Path)]++
	}
	a.mu.RLock()
	defer a.mu.RUnlock()
	t := a.tree
	for _, p := range list {
		p.Size, p.Icon, p.Settings = p.declared, p.icon != "", p.user && isAdmin()
		if t == nil || p.Path == "" {
			continue
		}
		if rel := relTo(p.Path, t.RootPath); rel != "" && rel != p.Path {
			p.ID = t.findPath(rel)
		}
		if p.ID == none || !t.Nodes[p.ID].dir() || t.Nodes[p.ID].Flags&fDenied != 0 {
			continue
		}
		if shared[strings.ToLower(p.Path)] > 1 && p.declared > 0 {
			continue // la carpeta es de varios: no se sabe qué parte es de este
		}
		p.Size, p.Real = t.Nodes[p.ID].Alloc, true
	}
	sort.SliceStable(list, func(i, j int) bool {
		if list[i].Size != list[j].Size {
			return list[i].Size > list[j].Size
		}
		return strings.ToLower(list[i].Name) < strings.ToLower(list[j].Name)
	})
	if list == nil {
		list = []*Program{}
	}
	a.progMu.Lock()
	a.progList = list
	a.progMu.Unlock()
	return list, nil
}

func (a *App) keepDirs(list []*Program) {
	dirs := []programDir{}
	for _, p := range list {
		if d := cmp.Or(p.Path, p.guard); d != "" {
			dirs = append(dirs, programDir{strings.ToLower(d), p.Name})
		}
	}
	a.progMu.Lock()
	a.progs, a.progOK = dirs, true
	a.progMu.Unlock()
}

// programDirs son las carpetas de lo que hay instalado (no se mueven a otro disco).
func (a *App) programDirs() []programDir {
	a.progMu.Lock()
	ok, dirs := a.progOK, a.progs
	a.progMu.Unlock()
	if !ok {
		a.keepDirs(programsRead())
		a.progMu.Lock()
		dirs = a.progs
		a.progMu.Unlock()
	}
	return dirs
}

func (a *App) program(key string) *Program {
	a.progMu.Lock()
	defer a.progMu.Unlock()
	for _, p := range a.progList {
		if p.Key == key {
			return p
		}
	}
	return nil
}

// ProgramIcon da el icono de un programa («» si no tiene).
func (a *App) ProgramIcon(key string) string {
	p := a.program(key)
	if p == nil || p.icon == "" {
		return ""
	}
	file, n := iconFile(expandPercent(p.icon))
	return iconImage(file, n)
}

func expandPercent(s string) string {
	v, err := registry.ExpandString(s)
	if err != nil {
		return s
	}
	return v
}

// ---------- desinstalar ----------

type UninstallDone struct {
	Key   string   `json:"key"`
	Name  string   `json:"name"`
	Gave  bool     `json:"gave"`  // se ha dejado de esperar
	Freed int64    `json:"freed"` // lo que ha bajado su carpeta
	Left  int64    `json:"left"`  // lo que ha quedado en ella
	Files int64    `json:"files"`
	Path  string   `json:"path"`
	ID    int32    `json:"id"` // la carpeta con lo que ha quedado, en el análisis (-1 si no está)
	Info  ScanInfo `json:"info"`
}

// Uninstall abre el desinstalador de un programa y espera, sin molestar, a que desaparezca de la
// lista de Windows: entonces avisa con «uninstalled» de lo que ha quedado en su carpeta.
func (a *App) Uninstall(key string) error {
	p := a.program(key)
	if p == nil {
		return errors.New("Ese programa ya no está en la lista: vuelve a abrir la pestaña")
	}
	if err := programLaunch(p); err != nil {
		return err
	}
	a.progMu.Lock()
	if a.waiting == nil {
		a.waiting = map[string]chan struct{}{}
	}
	if a.waiting[key] != nil {
		a.progMu.Unlock()
		return nil
	}
	stop := make(chan struct{})
	a.waiting[key] = stop
	a.progMu.Unlock()
	go a.waitGone(p, stop)
	return nil
}

// StopWaiting deja de esperar a un desinstalador (se ha dicho que no, o se quiere hacer luego).
func (a *App) StopWaiting(key string) {
	a.progMu.Lock()
	if c := a.waiting[key]; c != nil {
		close(c)
		delete(a.waiting, key)
	}
	a.progMu.Unlock()
}

var programEvery = 1500 * time.Millisecond

func (a *App) waitGone(p *Program, stop chan struct{}) {
	out := UninstallDone{Key: p.Key, Name: p.Name, Path: p.Path, ID: none}
	limit := time.After(2 * time.Hour)
	for there := true; there; {
		select {
		case <-stop:
			out.Gave = true
			emite(a.ctx, "uninstalled", out)
			return
		case <-limit:
			a.StopWaiting(p.Key)
			continue
		case <-time.After(programEvery):
			there = programThere(p)
		}
	}
	// Muchos desinstaladores se quitan de la lista y siguen borrando un momento más.
	for size, i := int64(-1), 0; i < 20 && p.Path != ""; i++ {
		now, _ := folderSize(p.Path)
		if now == size || now == 0 {
			break
		}
		size = now
		time.Sleep(programEvery)
	}
	a.progMu.Lock()
	delete(a.waiting, p.Key)
	a.progMu.Unlock()
	if p.Path != "" && !usedByOther(p) {
		out.Left, out.Files = folderSize(p.Path)
	}
	a.opMu.Lock()
	defer a.opMu.Unlock()
	a.mu.Lock()
	if t := a.tree; t != nil && p.Path != "" {
		if rel := relTo(p.Path, t.RootPath); rel != "" && rel != p.Path {
			if id := t.findPath(rel); id != none {
				before := t.Nodes[id].Alloc
				if exists(p.Path) {
					out.ID = refreshSubtree(t, id)
					out.Freed = max(0, before-t.Nodes[out.ID].Alloc)
				} else {
					t.remove(id)
					out.Freed = before
				}
				a.afterChange()
			}
		}
	}
	out.Info = a.info
	a.mu.Unlock()
	emite(a.ctx, "uninstalled", out)
}

// usedByOther dice si en la carpeta de un programa hay otro instalado: entonces lo que queda en
// ella no son restos, y borrarlo lo rompería.
func usedByOther(p *Program) bool {
	dir := strings.ToLower(p.Path)
	for _, o := range programsRead() {
		if o.Key != p.Key && inside(strings.ToLower(cmp.Or(o.Path, o.guard)), dir) {
			return true
		}
	}
	return false
}

func folderSize(path string) (size, files int64) {
	_ = filepath.WalkDir(longPath(path), func(_ string, d os.DirEntry, err error) error {
		if err == nil && !d.IsDir() {
			if st, e := d.Info(); e == nil {
				size += st.Size()
				files++
			}
		}
		return nil
	})
	return size, files
}

func stillInstalled(p *Program) bool {
	if p.Kind == "steam" {
		return exists(p.manifest)
	}
	k, err := registry.OpenKey(p.hive, p.sub, registry.QUERY_VALUE|p.view)
	if err != nil {
		return !errors.Is(err, registry.ErrNotExist)
	}
	defer k.Close()
	v, _, err := k.GetStringValue("DisplayName") // algunos dejan la clave vacía
	return err == nil && v != ""
}

func launchUninstaller(p *Program) error {
	switch {
	case p.Kind == "steam":
		return openLink("steam://uninstall/" + p.appid)
	case p.Settings:
		// Lo instalado solo para el usuario lo puede cambiar cualquier programa suyo: con
		// permiso de administrador no se ejecuta lo que ponga ahí, se deja en manos de Windows.
		return openLink("ms-settings:appsfeatures")
	}
	exe, args := splitCommand(expandPercent(p.uninstall))
	if exe == "" {
		return errors.New("No se encuentra el desinstalador de «" + p.Name + "». Prueba desde Configuración de Windows → Aplicaciones")
	}
	err := windows.ShellExecute(0, ptr("open"), ptr(exe), ptr(args), ptr(filepath.Dir(exe)), windows.SW_SHOWNORMAL)
	if errors.Is(err, windows.ERROR_CANCELLED) {
		return errors.New("Has dicho que no en el aviso de Windows: no se ha desinstalado nada")
	}
	if err != nil {
		return errors.New("No se ha podido abrir el desinstalador de «" + p.Name + "». Prueba desde Configuración de Windows → Aplicaciones")
	}
	return nil
}

// OpenAppsSettings abre la lista de aplicaciones de Windows (ahí están las de la tienda).
func (a *App) OpenAppsSettings() error { return openLink("ms-settings:appsfeatures") }

// openLink abre un enlace de Windows o de Steam, siempre sin permisos de administrador.
var openLink = func(url string) error {
	if !isAdmin() {
		return windows.ShellExecute(0, ptr("open"), ptr(url), nil, nil, windows.SW_SHOWNORMAL)
	}
	cmd := exec.Command("explorer.exe")
	cmd.SysProcAttr = &syscall.SysProcAttr{CmdLine: `explorer.exe "` + url + `"`}
	return cmd.Start()
}

// splitCommand separa el programa de sus argumentos. Muchas órdenes del registro llevan espacios
// en la ruta y van sin comillas: vale el primer trozo que sea un archivo de verdad.
func splitCommand(s string) (exe, args string) {
	s = strings.TrimSpace(s)
	if strings.HasPrefix(s, `"`) {
		end := strings.IndexByte(s[1:], '"')
		if end < 0 {
			return "", ""
		}
		return findExe(s[1 : 1+end]), strings.TrimSpace(s[2+end:])
	}
	for i := 0; i <= len(s); i++ {
		if i < len(s) && s[i] != ' ' {
			continue
		}
		if p := findExe(s[:i]); p != "" {
			return p, strings.TrimSpace(s[i:])
		}
	}
	return "", ""
}

// findExe da la ruta entera de un programa. Los que van sin ruta («MsiExec.exe») solo se buscan
// en la carpeta de Windows.
func findExe(p string) string {
	if p == "" {
		return ""
	}
	switch strings.ToLower(filepath.Ext(p)) {
	case ".exe", ".bat", ".cmd", ".com":
	default:
		p += ".exe" // «C:\Mi» no es el programa aunque exista: falta el resto de la ruta
	}
	if !filepath.IsAbs(p) {
		if strings.ContainsAny(p, `\/`) {
			return ""
		}
		sys, _ := windows.GetSystemDirectory()
		p = filepath.Join(sys, p)
	}
	if st, err := os.Stat(p); err == nil && !st.IsDir() {
		return p
	}
	return ""
}
