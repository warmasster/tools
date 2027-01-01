package main

import (
	"os"
	"sort"
	"strings"
	"time"

	"golang.org/x/sys/windows"
)

// Un grupo de cosas que se pueden borrar, con lo que libera.
type Candidate struct {
	ID        string        `json:"id"`
	Title     string        `json:"title"`
	Desc      string        `json:"desc"`
	Level     string        `json:"level"` // "seguro", "papelera", "revisar" o "info"
	Icon      string        `json:"icon"`
	Size      int64         `json:"size"`
	Count     int           `json:"count"`
	Where     []Item        `json:"where"`
	WhereMore int           `json:"whereMore,omitempty"` // sitios que no caben en la lista
	Items     []Item        `json:"items,omitempty"`     // en los de «revisar», cada cosa que se borraría
	ItemsMore int           `json:"itemsMore,omitempty"`
	Permanent bool          `json:"permanent"` // se borra sin pasar por la papelera
	Tip       string        `json:"tip,omitempty"`
	When      int64         `json:"when,omitempty"` // papelera: cuándo se tiró lo más reciente
	minAge    time.Duration // lo tocado hace menos no se borra, aunque el análisis sea de hace horas
	targets   []int32       // lo que se borra de verdad
	special   string        // "papelera": se vacía con la API de Windows
	roots     []string      // para la papelera: unidades
}

type cleanRule struct {
	id, title, desc, level, icon string
	permanent                    bool
	patterns                     []string // rutas absolutas en minúsculas; "*" vale por un nivel
	anywhere                     []string // terminaciones de ruta que valen en cualquier sitio
	contents                     bool     // borrar lo de dentro, no la carpeta
	files                        func(ext string, n *Node) bool
	dirMatch                     func(t *Tree, id int32, name string) bool // carpetas reconocidas por su contenido
	skip                         func(t *Tree, id int32, path string) bool // carpetas que encajan pero no se tocan
	inDir                        func(t *Tree, dir int32) bool             // en qué subcarpetas valen los archivos de files
	minAgeDays                   int
	ofParent                     bool // la edad es la de la carpeta que la contiene (el proyecto), no la suya
	tip                          string
}

func env(k string) string { return strings.ToLower(strings.TrimRight(os.Getenv(k), `\`)) }

// downloadsDir es la carpeta de Descargas (en minúsculas), que puede estar en otro disco.
var downloadsDir = func() string {
	if p, err := windows.KnownFolderPath(windows.FOLDERID_Downloads, 0); err == nil {
		return strings.ToLower(p)
	}
	return env("USERPROFILE") + `\downloads`
}

// programEnv son las variables que dicen dónde tiene Windows sus carpetas y las de los programas.
var programEnv = []string{"ProgramFiles", "ProgramFiles(x86)", "ProgramData", "SystemRoot", "APPDATA", "LOCALAPPDATA"}

// ofProgram dice si una carpeta es de un programa instalado (o de Windows) y no de algo del
// usuario: sus node_modules, por ejemplo, son piezas suyas y sin ellas no arranca.
func ofProgram(t *Tree, id int32, path string) bool {
	root := strings.ToLower(strings.TrimRight(t.RootPath, `\`))
	parts := strings.Split(strings.TrimPrefix(path[len(root):], `\`), `\`)
	for i, p := range parts {
		switch p {
		case "program files", "program files (x86)", "appdata", "windowsapps", "$recycle.bin":
			return true
		case "programdata", "windows":
			if i == 0 {
				return true
			}
		case "app", "app.asar.unpacked":
			if i > 0 && parts[i-1] == "resources" {
				return true // programas hechos con Electron, estén donde estén
			}
		}
	}
	// Si lo analizado ya está dentro de una de esas carpetas, no sale en lo de arriba.
	for _, e := range programEnv {
		if d := env(e); d != "" && strings.HasPrefix(path, d+`\`) && !strings.HasPrefix(path, d+`\temp\`) {
			return true
		}
	}
	return false
}

// notAProject: solo se proponen los node_modules que se recuperan con «npm install», es decir,
// los que tienen al lado el package.json de un proyecto.
func notAProject(t *Tree, id int32, path string) bool {
	found := false
	if p := t.Nodes[id].Parent; p != none {
		t.children(p, func(c int32) { found = found || !t.Nodes[c].dir() && strings.EqualFold(t.name(c), "package.json") })
	}
	return !found || ofProgram(t, id, path)
}

// onlyInstallers dice si en la carpeta no hay más que instaladores y comprimidos: si el .exe
// tiene otros archivos o carpetas al lado, es un programa portátil o un juego, no un instalador.
func onlyInstallers(t *Tree, dir int32) bool {
	ok := true
	t.children(dir, func(c int32) {
		n := &t.Nodes[c]
		if n.dir() {
			ok = false
			return
		}
		switch t.exts[n.Ext] {
		case "exe", "msi", "msix", "msixbundle", "appx", "zip", "rar", "7z", "iso":
		default:
			if n.Flags&(fHidden|fSystem) == 0 { // desktop.ini no cuenta
				ok = false
			}
		}
	})
	return ok
}

func cleanRules() []cleanRule {
	local, roaming, home := env("LOCALAPPDATA"), env("APPDATA"), env("USERPROFILE")
	win, pdata := env("SystemRoot"), env("ProgramData")
	if win == "" {
		win = `c:\windows`
	}
	downloads := downloadsDir()
	browsers := []string{
		local + `\google\chrome\user data\*`,
		local + `\microsoft\edge\user data\*`,
		local + `\bravesoftware\brave-browser\user data\*`,
		local + `\vivaldi\user data\*`,
		local + `\chromium\user data\*`,
	}
	var browserCaches []string
	for _, b := range browsers {
		for _, c := range []string{`cache`, `code cache`, `gpucache`, `service worker\cachestorage`, `dawncache`, `dawngraphitecache`, `grshadercache`, `graphitedawncache`} {
			browserCaches = append(browserCaches, b+`\`+c)
		}
		browserCaches = append(browserCaches, strings.TrimSuffix(b, `\*`)+`\shadercache`, strings.TrimSuffix(b, `\*`)+`\grshadercache`)
	}
	browserCaches = append(browserCaches,
		local+`\mozilla\firefox\profiles\*\cache2`,
		roaming+`\opera software\opera stable\cache`,
		local+`\opera software\opera stable\cache`,
		local+`\opera software\opera gx stable\cache`,
	)
	installer := func(ext string, n *Node) bool {
		switch ext {
		case "exe", "msi", "msix", "msixbundle", "appx":
			return true
		}
		return false
	}
	archive := func(ext string, n *Node) bool {
		switch ext {
		case "iso", "zip", "rar", "7z", "img", "tar", "gz":
			return n.Alloc >= 20<<20
		}
		return false
	}
	model := func(ext string, n *Node) bool {
		return n.Alloc >= 200<<20 && categoryOf(ext) == 9
	}

	return []cleanRule{
		{id: "temp", title: "Archivos temporales", icon: "temp", level: "seguro", permanent: true, contents: true,
			desc:     "Lo que dejan los programas al instalarse o trabajar. Lo de los dos últimos días y lo que esté en uso no se toca.",
			patterns: []string{env("TEMP"), local + `\temp`, win + `\temp`}, minAgeDays: 2},
		{id: "navegador", title: "Cachés de navegadores", icon: "globe", level: "seguro", permanent: true, contents: true,
			desc:     "Copias de páginas e imágenes de Chrome, Edge, Brave, Firefox y Opera. Se vuelven a crear al navegar. No toca contraseñas ni historial.",
			patterns: browserCaches},
		{id: "shaders", title: "Cachés de shaders (gráficos y juegos)", icon: "gpu", level: "seguro", permanent: true, contents: true,
			desc: "Las tarjetas gráficas y Steam los regeneran solos. Los juegos pueden tardar un poco más la primera vez.",
			patterns: []string{local + `\d3dscache`, local + `\nvidia\dxcache`, local + `\nvidia\glcache`, local + `\nvidia corporation\nv_cache`,
				local + `\amd\dxcache`, local + `\amd\dxccache`, local + `\amd\glcache`, local + `\amd\vkcache`, local + `\intel\shadercache`, home + `\appdata\locallow\intel\shadercache`},
			anywhere: []string{`steamapps\shadercache`}},
		{id: "apps", title: "Cachés de aplicaciones", icon: "apps", level: "seguro", permanent: true, contents: true,
			desc: "Discord, Spotify, VS Code, Teams, Slack y similares. Se vuelven a crear al usarlas.",
			patterns: []string{roaming + `\discord\cache`, roaming + `\discord\code cache`, roaming + `\discord\gpucache`,
				local + `\spotify\data`, roaming + `\code\cache`, roaming + `\code\cacheddata`, roaming + `\code\cachedextensionvsixs`, roaming + `\code\code cache`,
				roaming + `\slack\cache`, roaming + `\slack\code cache`, roaming + `\microsoft\teams\cache`, local + `\packages\msteams_8wekyb3d8bbwe\localcache`,
				roaming + `\obsidian\cache`, roaming + `\notion\cache`, roaming + `\whatsapp\cache`, local + `\microsoft\windows\inetcache`,
				local + `\steam\htmlcache`, local + `\epicgameslauncher\saved\webcache`, local + `\epicgameslauncher\saved\webcache_4430`}},
		{id: "dev", title: "Cachés de programación", icon: "code", level: "seguro", permanent: true, contents: true,
			desc: "Paquetes descargados de npm, pip, Go, Yarn, NuGet y Cargo. Se descargan otra vez si hacen falta.",
			patterns: []string{local + `\npm-cache`, local + `\pip\cache`, local + `\go-build`, local + `\yarn\cache`, local + `\nuget\v3-cache`,
				local + `\pnpm-cache`, home + `\.cargo\registry\cache`, home + `\.gradle\caches`, home + `\.cache\pip`}},
		{id: "volcados", title: "Volcados de errores", icon: "bug", level: "seguro", permanent: true, contents: true,
			desc: "Informes que guarda Windows cuando un programa se cuelga. Solo sirven para depurar.",
			patterns: []string{local + `\crashdumps`, win + `\minidump`, pdata + `\microsoft\windows\wer\reportarchive`, pdata + `\microsoft\windows\wer\reportqueue`,
				local + `\microsoft\windows\wer\reportarchive`, local + `\microsoft\windows\wer\reportqueue`, win + `\livekernelreports`}},
		{id: "updates", title: "Actualizaciones de Windows ya instaladas", icon: "update", level: "seguro", permanent: true, contents: true,
			desc:     "Descargas de Windows Update y de Optimización de distribución. Necesita modo turbo (administrador).",
			patterns: []string{win + `\softwaredistribution\download`, win + `\serviceprofiles\networkservice\appdata\local\microsoft\windows\deliveryoptimization\cache`}},
		{id: "instaladores", title: "Instaladores en Descargas", icon: "box", level: "revisar", contents: false,
			desc:     "Programas .exe y .msi que bajaste hace más de dos semanas. Normalmente ya están instalados. No cuenta los programas portátiles ni los juegos que tengas en su carpeta.",
			patterns: []string{downloads}, files: installer, inDir: onlyInstallers, minAgeDays: 14},
		{id: "comprimidos", title: "Comprimidos e ISOs en Descargas", icon: "archive", level: "revisar",
			desc:     "Archivos .zip, .rar, .7z e .iso de más de 20 MB y más de dos semanas. Revisa que ya los hayas descomprimido.",
			patterns: []string{downloads}, files: archive, minAgeDays: 14},
		{id: "node", title: "Carpetas node_modules sin tocar", icon: "code", level: "revisar",
			desc:     "Dependencias de proyectos de JavaScript en los que no has cambiado nada desde hace más de un mes. Se recuperan con npm install.",
			anywhere: []string{`node_modules`}, skip: notAProject, minAgeDays: 30, ofParent: true},
		{id: "rust", title: "Compilaciones de Rust (carpetas target)", icon: "code", level: "revisar", permanent: true,
			desc:     "Lo que genera cargo al compilar. Se vuelve a crear con cargo build, aunque la primera compilación tardará más.",
			dirMatch: isCargoTarget, minAgeDays: 7},
		{id: "modelos", title: "Modelos de IA", icon: "brain", level: "revisar",
			desc:  "Archivos .gguf, .safetensors, .ckpt y parecidos de más de 200 MB. Mira si sigues usándolos.",
			files: model},
		{id: "windowsold", title: "Windows.old", icon: "update", level: "revisar", permanent: true,
			desc:     "La instalación anterior de Windows. Solo sirve para volver atrás de versión.",
			patterns: []string{volumePrefix() + `windows.old`},
			tip:      "Si TurboCUT no puede borrarla entera, usa «Liberador de espacio en disco» → «Limpiar archivos del sistema»."},
	}
}

// isCargoTarget reconoce la carpeta de compilación de cargo: se llama "target"
// y cargo deja dentro un CACHEDIR.TAG o un .rustc_info.json.
func isCargoTarget(t *Tree, id int32, name string) bool {
	if name != "target" {
		return false
	}
	found := false
	t.children(id, func(c int32) {
		if n := t.name(c); n == "CACHEDIR.TAG" || n == ".rustc_info.json" {
			found = true
		}
	})
	return found
}

func volumePrefix() string { return strings.ToLower(volumeOf(os.Getenv("SystemRoot"))) }

// matchPath compara una ruta con un patrón donde "*" vale por un nivel (sin reservar memoria).
func matchPath(path, pattern string) bool {
	for {
		i := strings.IndexByte(pattern, '*')
		if i < 0 {
			return path == pattern
		}
		if !strings.HasPrefix(path, pattern[:i]) {
			return false
		}
		path, pattern = path[i:], pattern[i+1:]
		j := strings.IndexByte(path, '\\')
		if j == 0 {
			return false
		}
		if j < 0 {
			path = ""
		} else {
			path = path[j:]
		}
	}
}

const (
	maxWhere      = 30   // sitios que se enseñan de cada grupo
	maxCleanItems = 1000 // cosas de un grupo de «revisar» que se pueden quitar una a una
)

// findCandidates recorre las carpetas del escaneo buscando lo que se puede limpiar.
func findCandidates(t *Tree, measure func(*Node) int64) []*Candidate {
	rules := cleanRules()
	now := uint32(time.Now().Unix())
	cands := make([]*Candidate, len(rules))
	for i, r := range rules {
		cands[i] = &Candidate{ID: r.id, Title: r.title, Desc: r.desc, Level: r.level, Icon: r.icon, Permanent: r.permanent, Tip: r.tip,
			minAge: time.Duration(r.minAgeDays) * 24 * time.Hour}
	}
	whereSize := make([]map[int32]int64, len(rules))
	for i := range whereSize {
		whereSize[i] = map[int32]int64{}
	}
	addTarget := func(ri int, where int32, id int32) {
		c := cands[ri]
		c.targets = append(c.targets, id)
		sz := measure(&t.Nodes[id])
		c.Size += sz
		if t.Nodes[id].dir() {
			c.Count += int(t.Nodes[id].Files)
		} else {
			c.Count++
		}
		whereSize[ri][where] += sz
	}
	type item struct {
		id   int32
		path string
	}
	rootPath := strings.ToLower(strings.TrimRight(t.RootPath, `\`))
	stack := []item{{t.Root, rootPath}}
	for len(stack) > 0 {
		it := stack[len(stack)-1]
		stack = stack[:len(stack)-1]
		matched := false
		for ri, r := range rules {
			hit := false
			for _, p := range r.patterns {
				if matchPath(it.path, p) {
					hit = true
					break
				}
			}
			for _, a := range r.anywhere {
				if strings.HasSuffix(it.path, `\`+a) {
					hit = true
					break
				}
			}
			if r.dirMatch != nil && it.id != t.Root {
				hit = hit || r.dirMatch(t, it.id, it.path[strings.LastIndexByte(it.path, '\\')+1:])
			}
			if !hit {
				continue
			}
			if r.files != nil {
				// reglas de archivos sueltos dentro de la carpeta (y subcarpetas)
				valid := map[int32]bool{it.id: true}
				t.preorder(it.id, func(n int32) bool {
					nd := &t.Nodes[n]
					if nd.dir() {
						return true
					}
					if r.files(t.exts[nd.Ext], nd) && (r.minAgeDays == 0 || nd.MTime+uint32(r.minAgeDays)*86400 < now) {
						ok, seen := valid[nd.Parent]
						if !seen {
							ok = r.inDir == nil || r.inDir(t, nd.Parent)
							valid[nd.Parent] = ok
						}
						if ok {
							addTarget(ri, nd.Parent, n)
						}
					}
					return false
				})
				continue
			}
			if r.skip != nil && r.skip(t, it.id, it.path) {
				matched = true
				continue
			}
			recent := func(n int32) bool {
				if r.ofParent && t.Nodes[n].Parent != none {
					n = t.Nodes[n].Parent
				}
				return r.minAgeDays > 0 && t.Nodes[n].MTime+uint32(r.minAgeDays)*86400 > now
			}
			if !r.contents && recent(it.id) {
				matched = true // carpeta reciente: no se propone, pero tampoco se mira dentro
				continue
			}
			if r.contents {
				t.children(it.id, func(c int32) {
					if !recent(c) {
						addTarget(ri, it.id, c)
					}
				})
			} else {
				addTarget(ri, it.id, it.id)
			}
			matched = true
		}
		if matched {
			continue
		}
		t.children(it.id, func(c int32) {
			if !t.Nodes[c].dir() || t.Nodes[c].Flags&fLink != 0 {
				return
			}
			p := it.path + `\` + strings.ToLower(t.name(c))
			stack = append(stack, item{c, p})
		})
	}

	// Reglas de archivos en cualquier sitio (modelos de IA).
	for ri, r := range rules {
		if r.files == nil || len(r.patterns) > 0 {
			continue
		}
		t.preorder(t.Root, func(n int32) bool {
			nd := &t.Nodes[n]
			if nd.dir() {
				return nd.Flags&fLink == 0
			}
			if r.files(t.exts[nd.Ext], nd) {
				addTarget(ri, nd.Parent, n)
			}
			return false
		})
	}

	// Papelera de reciclaje (se mide con la API de Windows, que sí ve la de este usuario).
	// Va aparte de lo seguro: dentro puede haber algo tirado sin querer hace un rato.
	bin := &Candidate{ID: "papelera", Title: "Papelera de reciclaje", Icon: "trash", Level: "papelera", Permanent: true,
		Desc: "Lo que ya tiraste. Sigue ocupando sitio hasta que la vacías.", special: "papelera"}
	vol := volumeOf(t.RootPath)
	isDrive := strings.EqualFold(strings.TrimRight(t.RootPath, `\`)+`\`, vol)
	if isDrive {
		if b := binInfo(vol); b.Size > 0 {
			bin.Size, bin.Count, bin.When, bin.roots = b.Size, int(b.Items), b.When, []string{vol}
			bin.Where = []Item{{ID: none, Name: "Papelera de " + strings.TrimRight(vol, `\`), Size: b.Size, Dir: true, Path: vol + `$Recycle.Bin`}}
		}
	}

	out := []*Candidate{}
	if bin.Size > 0 {
		out = append(out, bin)
	}
	for ri, c := range cands {
		if c.Size <= 0 && len(c.targets) == 0 {
			continue
		}
		for where, sz := range whereSize[ri] {
			it := makeItem(t, where, measure)
			it.Size = sz
			it.Path = t.pathOf(where)
			c.Where = append(c.Where, it)
		}
		sort.Slice(c.Where, func(i, j int) bool { return c.Where[i].Size > c.Where[j].Size })
		if len(c.Where) > maxWhere {
			c.WhereMore = len(c.Where) - maxWhere
			c.Where = c.Where[:maxWhere]
		}
		if c.Level == "revisar" {
			c.Items = make([]Item, len(c.targets))
			for i, id := range c.targets {
				c.Items[i] = makeItem(t, id, measure)
				c.Items[i].Path = t.pathOf(id)
			}
			sort.SliceStable(c.Items, func(i, j int) bool { return c.Items[i].Size > c.Items[j].Size })
			if len(c.Items) > maxCleanItems {
				c.ItemsMore = len(c.Items) - maxCleanItems
				c.Items = c.Items[:maxCleanItems]
			}
		}
		if c.Size >= 1<<20 {
			out = append(out, c)
		}
	}

	// Archivos del sistema que no se borran a mano pero conviene saber.
	if id := t.findPathIn(vol, "hiberfil.sys"); id != none {
		out = append(out, &Candidate{ID: "hiberfil", Title: "Archivo de hibernación", Icon: "moon", Level: "info", Size: measure(&t.Nodes[id]), Count: 1,
			Desc: "hiberfil.sys guarda la memoria al hibernar o con el inicio rápido.",
			Tip:  "Si no hibernas nunca, abre una terminal como administrador y escribe: powercfg /h off"})
	}
	if id := t.findPathIn(vol, "pagefile.sys"); id != none {
		out = append(out, &Candidate{ID: "pagefile", Title: "Archivo de paginación", Icon: "memory", Level: "info", Size: measure(&t.Nodes[id]), Count: 1,
			Desc: "pagefile.sys es memoria virtual. Windows lo gestiona solo; mejor no tocarlo.",
			Tip:  "Se ajusta en Configuración avanzada del sistema → Rendimiento → Memoria virtual."})
	}

	order := map[string]int{"seguro": 0, "papelera": 1, "revisar": 2, "info": 3}
	sort.SliceStable(out, func(i, j int) bool {
		if order[out[i].Level] != order[out[j].Level] {
			return order[out[i].Level] < order[out[j].Level]
		}
		return out[i].Size > out[j].Size
	})
	return out
}

// findPathIn busca un archivo en la raíz de la unidad, si el escaneo la incluye.
func (t *Tree) findPathIn(vol, rel string) int32 {
	root := strings.TrimRight(t.RootPath, `\`) + `\`
	if !strings.EqualFold(root, vol) {
		return none
	}
	return t.findPath(rel)
}
