package main

import (
	"context"
	"errors"
	"net"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/wailsapp/wails/v2/pkg/options"
	wruntime "github.com/wailsapp/wails/v2/pkg/runtime"
)

// propio es el nombre con el que TurboSETUP cuenta cómo va su propia actualización.
const propio = "__setup"

type App struct {
	ctx context.Context

	mu       sync.Mutex
	man      *Manifest
	leido    time.Time                     // cuándo se leyó man de GitHub
	running  map[string]context.CancelFunc // lo que está en marcha, por id
	cerrarYa bool                          // ya se ha dicho que se cierre aunque haya algo en marcha
	llegada  Llegada
	maleta   *maleta // el archivo de «Traer mis Turbo» que se está mirando

	emite func(evento string, datos any) // se cambia en las pruebas
	sale  func()
}

// Llegada: a qué se viene. TurboMENU puede pedir una herramienta («--ver turbosend») y el
// aviso de Windows, las que tienen versión nueva («--nuevas»).
type Llegada struct {
	Ver    string `json:"ver"`
	Nuevas bool   `json:"nuevas"`
}

func leeLlegada(args []string) Llegada {
	var l Llegada
	for i, a := range args {
		switch {
		case a == argVer && i+1 < len(args) && safeName.MatchString(args[i+1]):
			l.Ver = args[i+1]
		case a == argNuevas:
			l.Nuevas = true
		}
	}
	return l
}

func NewApp() *App {
	a := &App{running: map[string]context.CancelFunc{}}
	a.emite = func(ev string, d any) { wruntime.EventsEmit(a.ctx, ev, d) }
	a.sale = func() { wruntime.Quit(a.ctx) }
	return a
}

func (a *App) startup(ctx context.Context) {
	a.ctx = ctx
	go vigilaAvisos(ctx, func(t string) { a.emite("aviso", t) })
}

// shutdown: si ya no queda ninguna herramienta, no dejamos ni la carpeta. Si se
// cierra a mitad de una instalación (la herramienta aún no está registrada), no.
func (a *App) shutdown(ctx context.Context) {
	if !a.ocupado() && !quedaAlguna() {
		removeEverythingLater()
	}
}

func (a *App) onSecondInstance(d options.SecondInstanceData) {
	wruntime.WindowUnminimise(a.ctx)
	wruntime.WindowShow(a.ctx)
	if l := leeLlegada(d.Args); l != (Llegada{}) {
		a.emite("ver", l)
	}
}

// Arranque dice a qué se viene, una sola vez.
func (a *App) Arranque() Llegada {
	a.mu.Lock()
	defer a.mu.Unlock()
	l := a.llegada
	a.llegada = Llegada{}
	return l
}

// ---------- cerrar ----------

func (a *App) ocupado() bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	return len(a.running) > 0
}

// antesDeCerrar: con algo en marcha pregunta la ventana (también con Alt+F4).
func (a *App) antesDeCerrar(context.Context) bool {
	a.mu.Lock()
	para := len(a.running) > 0 && !a.cerrarYa
	a.mu.Unlock()
	if para {
		a.emite("cerrar", nil)
	}
	return para
}

// CerrarYa cierra aunque haya algo en marcha: las descargas se cortan.
func (a *App) CerrarYa() {
	a.mu.Lock()
	a.cerrarYa = true
	for _, para := range a.running {
		para()
	}
	a.mu.Unlock()
	a.sale()
}

// ---------- la lista ----------

// Local es la lista con lo que ya se sabe: lo instalado y el último catálogo que se leyó. No
// usa internet, así que sale al momento.
func (a *App) Local() *CatalogView {
	a.mu.Lock()
	if a.man == nil {
		a.man, a.leido = leeCatalogo()
	}
	m, leido := a.man, a.leido
	a.mu.Unlock()
	return vista(m, leido, nil)
}

// Catalog lee el catálogo de GitHub y lo cruza con lo instalado. Si no puede, lo dice y
// enseña el último que se leyó.
func (a *App) Catalog() *CatalogView {
	nuevo, err := fetchManifest(context.Background())
	a.mu.Lock()
	if err == nil {
		a.man, a.leido = nuevo, ahora()
	} else if a.man == nil {
		a.man, a.leido = leeCatalogo()
	}
	m, leido := a.man, a.leido
	a.mu.Unlock()
	if err == nil {
		guardaCatalogo(m, leido)
	}
	return vista(m, leido, err)
}

func vista(m *Manifest, leido time.Time, err error) *CatalogView {
	v := buildView(m, err)
	if m != nil && !leido.IsZero() {
		v.Checked = leido.Unix()
	}
	return v
}

// catalogoViejo: a partir de aquí se vuelve a mirar antes de instalar nada, para no poner
// una versión y que al momento pida otra.
const catalogoViejo = 10 * time.Minute

func (a *App) manifest(ctx context.Context) (*Manifest, error) {
	a.mu.Lock()
	if a.man == nil {
		a.man, a.leido = leeCatalogo()
	}
	m, leido := a.man, a.leido
	a.mu.Unlock()
	if m != nil && ahora().Sub(leido) < catalogoViejo {
		return m, nil
	}
	plazo := 45 * time.Second
	if m != nil {
		plazo = 10 * time.Second // si no contesta, vale el que hay
	}
	nuevo, err := pideManifest(ctx, plazo)
	if err != nil {
		if m != nil && ctx.Err() == nil {
			return m, nil
		}
		return nil, err
	}
	a.ponCatalogo(nuevo)
	return nuevo, nil
}

func (a *App) ponCatalogo(m *Manifest) {
	a.mu.Lock()
	a.man, a.leido = m, ahora()
	leido := a.leido
	a.mu.Unlock()
	guardaCatalogo(m, leido)
}

// ---------- instalar ----------

// empieza apunta algo como en marcha. TurboSETUP no se actualiza con nada a medias, ni se
// empieza nada mientras se actualiza: al acabar se reinicia.
func (a *App) empieza(id string) (context.Context, func(), error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if _, ya := a.running[id]; ya {
		return nil, nil, errors.New("Ya está en ello.")
	}
	if _, si := a.running[propio]; si {
		return nil, nil, errors.New("TurboSETUP se está actualizando. Espera a que se reinicie.")
	}
	if id == propio && len(a.running) > 0 {
		return nil, nil, errors.New("Espera a que acabe lo que se está instalando.")
	}
	ctx, cancel := context.WithCancel(context.Background())
	a.running[id] = cancel
	return ctx, func() {
		a.mu.Lock()
		delete(a.running, id)
		a.mu.Unlock()
		cancel()
	}, nil
}

func (a *App) progreso(id string) progressFunc {
	return func(p Progreso) {
		a.emite("progress", map[string]any{"id": id, "done": p.Done, "total": p.Total, "fase": p.Fase})
	}
}

// Prepare solo la deja bajada, para poder instalar varias seguidas sin esperas.
func (a *App) Prepare(id string) (*InstallResult, error) {
	return a.conHerramienta(id, func(ctx context.Context, t *Tool) (*InstallResult, error) {
		_, err := prepara(ctx, t, a.progreso(id))
		return &InstallResult{}, err
	})
}

// Install descarga e instala (o actualiza) una herramienta. abierta dice qué hacer si está
// abierta: "cerrar" (se le pide y se vuelve a abrir) o "luego".
func (a *App) Install(id string, escritorio bool, abierta string) (*InstallResult, error) {
	return a.conHerramienta(id, func(ctx context.Context, t *Tool) (*InstallResult, error) {
		return installTool(ctx, t, comoInstalar{Escritorio: escritorio, Abierta: abierta}, a.progreso(id))
	})
}

// GoBack vuelve a la versión anterior, con una copia de sus ajustes hecha antes. La que se
// deja no se vuelve a pedir hasta que salga otra.
func (a *App) GoBack(id string) (*InstallResult, error) {
	return a.conHerramienta(id, func(ctx context.Context, t *Tool) (*InstallResult, error) {
		in, ok := entradas()[id]
		if !ok || t.Anterior == nil || !newer(in.Version, t.Anterior.Version) {
			return nil, errors.New("No hay una versión anterior a la que volver.")
		}
		vieja := *t
		vieja.Asset = *t.Anterior
		return installTool(ctx, &vieja, comoInstalar{Abierta: "cerrar", Volver: t.Version}, a.progreso(id))
	})
}

func (a *App) conHerramienta(id string, haz func(context.Context, *Tool) (*InstallResult, error)) (*InstallResult, error) {
	ctx, acaba, err := a.empieza(id)
	if err != nil {
		return nil, err
	}
	defer acaba()
	m, err := a.manifest(ctx)
	if err != nil {
		return resultado(nil, err)
	}
	t := m.find(id)
	if t == nil {
		return nil, errors.New("Esa herramienta ya no está en la lista de GitHub.")
	}
	res, err := haz(ctx, t)
	if errors.Is(err, errMismatch) || errors.Is(err, errIncomplete) || errors.Is(err, errGone) {
		// El catálogo guardado es viejo: con un catálogo de antes de los nombres con
		// versión, el .exe ya es el nuevo; con uno de hace mucho, su archivo ya no
		// está. Se vuelve a leer el catálogo y se reintenta una vez.
		if m2, e := fetchManifest(ctx); e == nil {
			a.ponCatalogo(m2)
			if t2 := m2.find(id); t2 != nil {
				res, err = haz(ctx, t2)
			}
		}
	}
	if err == nil {
		a.mu.Lock()
		m, leido := a.man, a.leido
		a.mu.Unlock()
		guardaCatalogo(m, leido) // la primera vez, la carpeta no existía hasta ahora
	}
	return resultado(res, err)
}

// resultado separa lo que no es culpa del programa: que se haya cancelado o que no haya red.
func resultado(res *InstallResult, err error) (*InstallResult, error) {
	switch {
	case err == nil:
		return res, nil
	case errors.Is(err, context.Canceled):
		return &InstallResult{Cancelled: true}, nil
	case esSinRed(err):
		return &InstallResult{Offline: true, Message: explica(err).Error()}, nil
	}
	return nil, explica(err)
}

func esSinRed(err error) bool {
	// Con net.Error no vale: los fallos del disco de Windows también lo cumplen.
	var pedir *url.Error
	var red *net.OpError
	return errors.As(err, &pedir) || errors.As(err, &red) || errors.Is(err, errStalled) || errors.Is(err, errCortada) || errors.Is(err, errPideEntrar)
}

// Cancel corta lo que esté en marcha de una herramienta.
func (a *App) Cancel(id string) {
	a.mu.Lock()
	if c, ok := a.running[id]; ok {
		c()
	}
	a.mu.Unlock()
}

// OpenOnes dice cuáles de esas herramientas están abiertas.
func (a *App) OpenOnes(ids []string) []string {
	out := []string{}
	puestas, todas := entradas(), ventanasTurbo()
	for _, id := range ids {
		if in := puestas[id]; in.Exe != "" && len(ventanasDe(todas, filepath.Dir(in.Exe))) > 0 {
			out = append(out, id)
		}
	}
	return out
}

// Restart cierra una herramienta (como al pulsar su X) y la vuelve a abrir, para que use la
// versión que ya está puesta.
func (a *App) Restart(id string) (*InstallResult, error) {
	in, ok := listInstalled()[id]
	if !ok || in.Exe == "" {
		return nil, errNoInstalada
	}
	ctx, acaba, err := a.empieza(id)
	if err != nil {
		return nil, err
	}
	defer acaba()
	if err := esperaCerrada(ctx, filepath.Dir(in.Exe), true, a.progreso(id)); err != nil {
		return resultado(nil, err)
	}
	if err := lanza(in.Exe); err != nil {
		return nil, explica(err)
	}
	return &InstallResult{Message: in.nombre(id) + " ya va con la " + in.Version}, nil
}

var errNoInstalada = errors.New("Esa herramienta no está instalada.")

// ---------- desinstalar ----------

// UninstallInfo: qué se queda en el PC al quitarla y si está abierta.
func (a *App) UninstallInfo(id string) DatosVista { return datosVista(id) }

// Uninstall la quita. Con cerrar, si está abierta se le pide que se cierre y se espera. Con
// datos, sus ajustes y archivos van a la papelera.
func (a *App) Uninstall(id string, cerrar, datos bool) (*InstallResult, error) {
	ctx, acaba, err := a.empieza(id)
	if err != nil {
		return nil, err
	}
	defer acaba()
	msg, err := uninstallTool(ctx, id, cerrar, datos, a.progreso(id))
	if err != nil {
		if errors.Is(err, context.Canceled) {
			return &InstallResult{Cancelled: true}, nil
		}
		return nil, explica(err)
	}
	res := &InstallResult{Message: msg}
	if datos && len(carpetasDe(id)) > 0 { // su desinstalador puede haberlas quitado ya
		if err := tiraDatos(id); err != nil {
			res.Detail = conPunto(mayuscula(err.Error()))
		} else {
			res.Detail = "Sus ajustes y archivos están en la papelera."
		}
	}
	return res, nil
}

// ---------- abrir ----------

// Open abre una herramienta instalada.
func (a *App) Open(id string) error {
	in, ok := listInstalled()[id]
	if !ok || in.Exe == "" {
		return errNoInstalada
	}
	return explica(lanza(in.Exe))
}

func (a *App) OpenURL(web string) {
	if strings.HasPrefix(web, "https://") {
		wruntime.BrowserOpenURL(a.ctx, web)
	}
}

func (a *App) OpenFolder() error {
	if err := os.MkdirAll(rootDir(), 0o755); err != nil {
		return explica(err)
	}
	return explica(lanza(filepath.Join(os.Getenv("WINDIR"), "explorer.exe"), rootDir()))
}

// News: qué trae la versión nueva de una herramienta (o de TurboSETUP, "__setup"). Si se va
// varias por detrás, lo de todas.
func (a *App) News(id string) ([]Novedad, error) {
	m, err := a.manifest(context.Background())
	if err != nil {
		return nil, err
	}
	asset, tengo := m.Setup, version
	if id != propio {
		t := m.find(id)
		if t == nil {
			return nil, errors.New("Esa herramienta ya no está en la lista de GitHub.")
		}
		asset, tengo = t.Asset, entradas()[id].Version
	}
	if n := novedadesDe(asset, tengo); len(n) > 0 || len(asset.Novedades) > 0 {
		return n, nil
	}
	return pideNovedades(asset)
}

// UpdateSelf baja el TurboSETUP nuevo, se sustituye y se reinicia.
func (a *App) UpdateSelf() (*InstallResult, error) {
	ctx, acaba, err := a.empieza(propio)
	if err != nil {
		return nil, err
	}
	defer acaba()
	m, err := a.manifest(ctx)
	if err != nil {
		return resultado(nil, err)
	}
	if m.Setup.Asset == "" || !newer(m.Setup.Version, version) {
		return nil, errors.New("Ya tienes la última versión de TurboSETUP.")
	}
	if len(m.Setup.SHA256) != 64 {
		return nil, errSinHuella
	}
	self, err := os.Executable()
	if err != nil {
		return nil, explica(err)
	}
	part := parteDe(self, m.Setup)
	if err := download(ctx, m.Setup, part, a.progreso(propio)); err != nil {
		return resultado(nil, err)
	}
	if _, err := replaceFile(part, self); err != nil {
		os.Remove(part)
		return nil, claro(err, "No se ha podido cambiar TurboSETUP por el nuevo. "+explica(err).Error())
	}
	if err := lanza(self, "--wait-pid", strconv.Itoa(os.Getpid())); err != nil {
		return nil, claro(err, "TurboSETUP ya está actualizado, pero no se ha podido reiniciar solo. Ciérralo y ábrelo tú.")
	}
	a.mu.Lock()
	a.cerrarYa = true
	a.mu.Unlock()
	a.sale()
	return &InstallResult{}, nil
}

// ---------- la extensión del navegador ----------

// Extensions: cómo está en el navegador cada herramienta instalada que lleva extensión.
func (a *App) Extensions() []ExtensionVista {
	out := []ExtensionVista{}
	puestas := listInstalled()
	for _, id := range []string{"turbodl", "turboblock", "turbovault"} {
		if _, ok := puestas[id]; ok {
			out = append(out, extensionVista(id))
		}
	}
	return out
}

func (a *App) OpenExtensionPage(id, navegador string) error { return abreExtensiones(id, navegador) }

// CopyExtensionFolder deja en el portapapeles la carpeta que hay que elegir en el navegador.
func (a *App) CopyExtensionFolder(id string) error {
	dir := carpetaExtension(id)
	if _, err := os.Stat(filepath.Join(dir, "manifest.json")); dir == "" || err != nil {
		return errors.New("Falta la carpeta de la extensión. Reinstala la herramienta desde su menú ⋮ y vuelve a intentarlo.")
	}
	if err := wruntime.ClipboardSetText(a.ctx, dir); err != nil {
		return claro(err, "Windows no ha dejado copiarla. Cópiala tú: "+dir)
	}
	return nil
}

// ---------- ajustes de TurboSETUP ----------

type AjustesVista struct {
	Escritorio bool `json:"escritorio"`
	Avisos     bool `json:"avisos"`
	// Ofrecer: todavía no se ha preguntado si se quieren los avisos.
	Ofrecer bool `json:"ofrecer"`
	// Apagado: se quitó desde el Administrador de tareas de Windows.
	Apagado bool `json:"apagado"`
	// Puede: hay algo instalado de lo que avisar.
	Puede bool `json:"puede"`
}

func (a *App) Settings() AjustesVista {
	p := leePrefs()
	puestos := avisosPuestos()
	apagado := reg.Texto(claveRun, valorRun) != "" && apagadoEnWindows()
	puede := quedaAlguna()
	return AjustesVista{Escritorio: !p.SinEscritorio, Avisos: puestos, Apagado: apagado, Puede: puede,
		Ofrecer: puede && !puestos && !apagado && !p.AvisosDicho}
}

func (a *App) SetDesktop(si bool) error {
	return cambiaPrefs(func(p *preferencias) { p.SinEscritorio = !si })
}

// SetAlerts pone o quita el mirar versiones nuevas al encender el PC. Decir que no también
// cuenta: no se vuelve a ofrecer.
func (a *App) SetAlerts(si bool) (AjustesVista, error) {
	if err := ponAvisos(si); err != nil {
		return a.Settings(), err
	}
	err := cambiaPrefs(func(p *preferencias) { p.AvisosDicho = true })
	return a.Settings(), err
}

// ---------- mis Turbo ----------

var filtroMaleta = []wruntime.FileFilter{{DisplayName: "Mis Turbo (*.turbo)", Pattern: "*.turbo"}}

// PackInfo: qué se puede guardar en el archivo.
func (a *App) PackInfo() MaletaVista { return queLlevar() }

// PackSave pregunta dónde y lo guarda. Devuelve la ruta, o "" si se ha cancelado.
func (a *App) PackSave(e eleccion) (string, error) {
	dst, err := wruntime.SaveFileDialog(a.ctx, wruntime.SaveDialogOptions{Title: "Guardar mis Turbo", DefaultFilename: nombreMaleta(), Filters: filtroMaleta})
	if err != nil || dst == "" {
		return "", explica(err)
	}
	return dst, haceMaleta(dst, e)
}

// PackOpen pregunta qué archivo y enseña lo que lleva. No cambia nada todavía.
func (a *App) PackOpen() (MaletaVista, error) {
	vacia := MaletaVista{Herramientas: []MaletaTool{}}
	src, err := wruntime.OpenFileDialog(a.ctx, wruntime.OpenDialogOptions{Title: "Traer mis Turbo", Filters: filtroMaleta})
	if err != nil || src == "" {
		return vacia, explica(err)
	}
	return a.abreMaleta(src)
}

func (a *App) abreMaleta(src string) (MaletaVista, error) {
	vacia := MaletaVista{Herramientas: []MaletaTool{}}
	if st, err := os.Stat(src); err != nil || st.Size() > topeMaleta {
		return vacia, errNoEsMaleta
	}
	b, err := os.ReadFile(src)
	if err != nil {
		return vacia, explica(err)
	}
	m, err := abreMaleta(b)
	if err != nil {
		return vacia, err
	}
	a.mu.Lock()
	a.maleta = m
	a.mu.Unlock()
	return m.vista(src), nil
}

// PackBring pone los ajustes elegidos del archivo abierto. Las herramientas que falten las
// instala después la ventana, como siempre.
func (a *App) PackBring(e eleccion) ([]Traido, error) {
	a.mu.Lock()
	m := a.maleta
	a.maleta = nil // puede ocupar lo suyo: no se queda en memoria
	a.mu.Unlock()
	if m == nil {
		return []Traido{}, errors.New("Vuelve a elegir el archivo.")
	}
	return m.trae(e), nil
}
