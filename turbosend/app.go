package main

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"

	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/runtime"
)

type App struct {
	ctx context.Context
	dir string

	mu         sync.RWMutex
	acceptMu   sync.Mutex // de un envío entrante en un envío al elegir nombres
	settings   Settings
	port       int
	srvErr     string
	activeRoom string

	shares  *ShareStore
	rooms   *RoomStore
	hub     *Hub
	tracker *Tracker
	server  *PublicServer
	tunnel  *Tunnel
	direct  *Direct
	control *http.Server

	accesos  *AccesoStore
	entregas *EntregaStore
	minis    *minis

	// La ventana puede estar escondida junto al reloj (ver arranque.go y avisos.go).
	hidden, quitting, closed atomic.Bool
	trayMu                   sync.Mutex
	tray                     *tray
	avisa                    func(aviso) // nil: sin avisos de Windows
	delante                  func() bool // la ventana es la que se está usando
	avisado                  map[string]time.Time
	ultimoGlobo              string
	sitio                    sitio
	preguntado               time.Time
	cerrada                  time.Time                  // cuándo se cerró la ventana quedándose junto al reloj
	exe                      os.FileInfo                // el programa tal como estaba al abrirse
	reabrir                  atomic.Bool                // al salir, abrir la versión nueva
	destino                  string                     // chat sobre el que está lo que se arrastra («+»: uno nuevo)
	prepara                  map[int]context.CancelFunc // envíos que se están preparando
	preparaN                 int
}

func NewApp() *App {
	a := &App{dir: dataDir()}
	a.settings = defaultSettings()
	_ = loadJSON(filepath.Join(a.dir, "settings.json"), &a.settings)
	a.settings.migrate()
	a.settings.normalize()
	a.shares = newShareStore(a.dir)
	a.rooms = newRoomStore(a.dir)
	a.accesos = newAccesoStore(a.dir)
	a.entregas = newEntregaStore(a.dir)
	a.minis = newMinis()
	a.delante = a.ventanaDelante
	a.hub = newHub()
	a.tracker = newTracker(a.enviado)
	a.server = newPublicServer(a)
	a.tunnel = newTunnel(a.dir, a.server.nonce, nil)
	a.direct = newDirect(a.server.nonce, nil)
	a.direct.recordPath = filepath.Join(a.dir, "upnp.json")
	a.rooms.onChange = func(id string) { a.emit("roomchg", id) }
	a.hub.onPresence = func(id string) { a.membersChanged(id) }
	a.importV1()
	return a
}

// enviado: ha salido entero de este PC (de si lo han guardado bien, aquí no se sabe).
func (a *App) enviado(t *Transfer) {
	sh := a.shares.Get(t.ShareID)
	if t.Dir == "in" || sh == nil {
		return
	}
	a.shares.IncDownloads(sh.ID)
	a.entregas.Apunta(sh.ID, t.PID, t.Who, t.Parte == 0, t.Parte)
	if sh.RoomID == "" {
		return
	}
	que := sh.Name
	if t.Parte > 0 {
		que = cuantos(t.Parte, "archivo", "archivos") + " de " + sh.Name
	} else if t.PID != "" {
		a.hub.SendTo(sh.RoomID, t.PID, "got", map[string]string{"id": sh.ID}) // «Ya lo descargaste»
	}
	a.emit("roomchg", sh.RoomID)
	who := t.Who
	if who == "" {
		who = "alguien"
	}
	a.notify(sh.RoomID, "out-done", "Enviado a "+who+": "+que)
}

func (a *App) emit(name string, data ...any) {
	if a.ctx != nil {
		runtime.EventsEmit(a.ctx, name, data...)
	}
}

func (a *App) getSettings() Settings {
	a.mu.RLock()
	defer a.mu.RUnlock()
	return a.settings
}

func (a *App) directBase() string { return a.direct.Base() }

func (a *App) startup(ctx context.Context) {
	a.ctx = ctx
	a.exe = elPrograma()
	a.colocaVentana()
	a.hidden.Store(startHidden())
	if !enPruebas() {
		a.avisa = newAvisador(a.dir, a.avisoPulsado, func(v aviso) {
			a.mu.Lock()
			a.ultimoGlobo = avisoArgs(hazAbrir, v.Room, v.Bundle)
			a.mu.Unlock()
			a.bandeja().avisa(globo{v.Titulo, v.Texto, v.Callado})
		}).manda
	}
	a.ponBandeja()
	if a.getSettings().AutoStart {
		go ponInicio(true) // por si se ha movido de carpeta
	}
	go a.finishPending()
	go a.limpiaPegado()
	go sueltaMemoria()
	a.startNetwork()
	a.startControl()
	go vigilaAvisos(ctx, func(t string) {
		runtime.MessageDialog(ctx, runtime.MessageDialogOptions{Type: runtime.WarningDialog, Title: "TurboSEND", Message: t})
	})

	// Windows da la ruta de lo que se suelta en la ventana: se comparte desde donde
	// está, sin copiarlo. (La página tiene que pedir las rutas: ver app.js.)
	runtime.OnFileDrop(ctx, func(x, y int, paths []string) {
		if room, paths := a.sueltan(paths); len(paths) > 0 {
			go a.sendPaths(room, paths)
		}
	})
	if args := pathArgs(os.Args[1:]); len(args) > 0 {
		go func() {
			time.Sleep(800 * time.Millisecond)
			a.sendPaths("", args)
		}()
	}
	go func() {
		t := time.NewTicker(500 * time.Millisecond)
		defer t.Stop()
		n := 0
		for {
			select {
			case <-ctx.Done():
				return
			case <-t.C:
				a.tracker.Tick()
				a.cierraVencidos()
				if !a.hidden.Load() { // escondida no hay nadie mirando
					a.emit("state", a.GetState())
				}
				a.broadcastProgress()
				if n++; n%4 == 0 {
					a.bandeja().setTip(a.resumen())
				}
				if n%20 == 0 {
					a.guardaVentana()
				}
			}
		}
	}()
}

func (a *App) startNetwork() {
	s := a.getSettings()
	port, err := a.server.Start(s.Port, s.needsNetwork())
	a.mu.Lock()
	a.port = port
	if err != nil {
		a.srvErr = "No se pudo abrir ningún puerto local: " + err.Error()
	} else {
		a.srvErr = ""
	}
	a.mu.Unlock()
	if err != nil {
		return
	}
	if s.Tunnel {
		a.tunnel.Start(port, s.TunnelToken, s.TunnelHost)
	}
	a.direct.Start(port, s.UPnP, s.ForceDirect)
}

// resumen es lo que dice el icono de junto al reloj.
func (a *App) resumen() string {
	out, in := 0, 0
	list, _, _ := a.tracker.Snapshot()
	for _, t := range list {
		if t.Status != "active" {
			continue
		}
		if t.Dir == "in" {
			in++
		} else {
			out++
		}
	}
	s := "TurboSEND"
	if out > 0 {
		s += " · enviando " + cuantos(out, "cosa", "cosas")
	}
	if in > 0 {
		s += " · recibiendo " + cuantos(in, "cosa", "cosas")
	}
	return s
}

// SetDropTarget: la página dice sobre qué chat está lo que se arrastra (al soltar, Windows
// solo cuenta las rutas). «+» es un chat nuevo y vacío, el que está abierto.
func (a *App) SetDropTarget(room string) {
	a.mu.Lock()
	a.destino = room
	a.mu.Unlock()
}

// sueltan dice a qué chat va lo que se acaba de soltar y qué rutas valen. El destino se gasta
// aunque no haya nada que enviar: si no, lo siguiente que se suelte iría a esa misma persona.
func (a *App) sueltan(paths []string) (string, []string) {
	room := a.dondeCae()
	if paths = realPaths(paths); len(paths) == 0 {
		a.emit("toast", map[string]string{"kind": "error", "text": "Eso no está guardado en una carpeta del PC. Guárdalo primero, o usa el clip."})
	}
	return room, paths
}

// dondeCae: a qué chat va lo que se acaba de soltar («»: uno nuevo).
func (a *App) dondeCae() string {
	a.mu.Lock()
	defer a.mu.Unlock()
	d := a.destino
	a.destino = ""
	if d == "+" {
		return ""
	}
	if d != "" && a.rooms.Exists(d) {
		return d
	}
	return a.activeRoom
}

func (a *App) shutdown(ctx context.Context) {
	a.closed.Store(true)
	a.ponBandeja()
	a.stopControl()
	a.rooms.Close()
	var wg sync.WaitGroup
	wg.Add(2)
	go func() { defer wg.Done(); a.direct.Stop() }()
	go func() { defer wg.Done(); a.tunnel.Stop() }()
	wg.Wait()
	a.server.Close()
}

// beforeClose decide qué pasa al cerrar la ventana (la X, Alt+F4…). true: no se cierra.
func (a *App) beforeClose(ctx context.Context) bool {
	if !a.quitting.Load() {
		switch a.getSettings().OnClose {
		case cierraReloj:
			a.hideWindow()
			a.mu.Lock()
			a.cerrada = time.Now()
			a.mu.Unlock()
			return true
		case "":
			a.mu.Lock()
			insiste := time.Since(a.preguntado) < 30*time.Second
			a.preguntado = time.Now()
			a.mu.Unlock()
			if !insiste { // si la página no contesta, a la segunda se cierra
				if a.escondida() { // se ha cerrado desde la barra de tareas: que se vea la pregunta
					a.showWindow()
				}
				a.emit("closing")
				return true
			}
		}
	}
	if a.sigueAbierta(ctx) {
		a.quitting.Store(false)
		return true
	}
	a.guardaVentana()
	return false
}

// sigueAbierta pregunta si hay algo a medias.
func (a *App) sigueAbierta(ctx context.Context) bool {
	if a.tracker.ActiveCount() == 0 {
		return false
	}
	if a.escondida() {
		a.showWindow() // que se vea qué se va a cortar
	}
	then := "se podrán seguir en cuanto lo vuelvas a abrir"
	if list, _, _ := a.tracker.Snapshot(); a.tunnel.State().Mode != "domain" {
		for _, t := range list {
			if t.Status == "active" && t.Via == "cloudflare" {
				then = "las que van por Cloudflare no se podrán seguir: su enlace cambia cada vez que abres TurboSEND y tendrás que mandar el nuevo"
				break
			}
		}
	}
	res, err := runtime.MessageDialog(ctx, runtime.MessageDialogOptions{
		Type:          runtime.QuestionDialog,
		Title:         "Hay transferencias en curso",
		Message:       "Si cierras TurboSEND, las transferencias activas se cortarán (" + then + "). ¿Cerrar igualmente?",
		Buttons:       []string{"Yes", "No"},
		DefaultButton: "No",
	})
	return err == nil && res != "Yes"
}

func (a *App) onSecondInstance(d options.SecondInstanceData) {
	if a.ctx == nil {
		return
	}
	args := pathArgs(d.Args)
	if len(d.Args) == 0 && a.acabaDeActualizarse() {
		a.reabrir.Store(true)
		a.quit()
		return
	}
	if len(args) == len(d.Args) || len(args) > 0 {
		// --background (lo usa TurboMENU) no debe sacar la ventana delante.
		a.showWindow()
	}
	if len(args) > 0 {
		go a.sendPaths("", args)
	}
}

// pathArgs quita de la línea de órdenes las opciones (--background…) y deja las rutas.
func pathArgs(in []string) []string {
	var out []string
	for _, a := range in {
		if !strings.HasPrefix(a, "-") {
			out = append(out, a)
		}
	}
	return out
}

// realPaths deja solo las rutas de verdad: al soltar algo de una página o de un
// correo, Windows puede no dar ninguna.
func realPaths(in []string) []string {
	var out []string
	for _, p := range in {
		if p = strings.TrimSpace(p); p != "" && filepath.IsAbs(p) {
			out = append(out, p)
		}
	}
	return out
}

func startMinimised() bool {
	for _, a := range os.Args[1:] {
		if a == "--background" {
			return true
		}
	}
	return false
}

// importV1 convierte los envíos de la versión 1 en chats (solo la primera vez).
func (a *App) importV1() {
	flag := filepath.Join(a.dir, "v1-imported")
	if _, err := os.Stat(flag); err == nil {
		return
	}
	base, err := os.UserConfigDir()
	if err != nil {
		return
	}
	var old []*Share
	if loadJSON(filepath.Join(base, "Enviador", "shares.json"), &old) == errNoLeido {
		return // están, pero ahora no se dejan leer: se intenta la próxima vez
	}
	for _, sh := range old {
		if sh == nil || len(sh.Files) == 0 {
			continue
		}
		r := a.rooms.Create(sh.Name)
		sh.ID = newID()
		sh.RoomID = r.ID
		a.shares.Add(sh)
		m := newMessage("host", "out")
		m.Bundle = sh.ID
		m.Time = sh.Created * 1000
		a.rooms.Post(r.ID, m, false)
	}
	a.rooms.Flush()
	// Al final: si se corta a medias, la próxima vez se vuelve a intentar.
	os.WriteFile(flag, []byte("1"), 0o644)
}

// ---------- mensajería interna ----------

// post guarda un mensaje y lo reparte a todos.
func (a *App) post(roomID string, m *Message, fromGuest bool) Message {
	cp, ok := a.rooms.Post(roomID, m, fromGuest)
	if !ok {
		return cp
	}
	a.hub.Broadcast(roomID, "msg", cp)
	if cp.Kind == "out" {
		a.hub.Broadcast(roomID, "out", a.outView(cp.Bundle))
	}
	if cp.Kind == "in" {
		a.bundleChanged(roomID, cp.Bundle)
	}
	if fromGuest && cp.Kind == "text" { // de los envíos avisa Offer
		name := a.rooms.MemberName(roomID, cp.From)
		a.notifyWin(roomID, "msg", name+": "+cp.Text, a.avisaMensaje(roomID, name, cp.Text))
	}
	return cp
}

func (a *App) notice(roomID, text string) {
	m := newMessage("system", "system")
	m.Text = text
	a.post(roomID, m, false)
	a.membersChanged(roomID)
}

func (a *App) notify(roomID, kind, text string) { a.notifyWin(roomID, kind, text, false) }

// notifyWin: win dice que ya ha avisado Windows (la página no tiene que sonar otra vez).
func (a *App) notifyWin(roomID, kind, text string, win bool) {
	a.emit("notify", map[string]any{"room": roomID, "kind": kind, "text": text, "win": win})
}

func (a *App) toast(kind, text string) {
	a.emit("toast", map[string]string{"kind": kind, "text": text})
}

func (a *App) bundleChanged(roomID, bid string) {
	var v InView
	var found bool
	a.rooms.With(roomID, func(r *Room) bool {
		if b := r.inBundle(bid); b != nil {
			v, found = inView(b, true, ""), true
		}
		return false
	})
	if found {
		// cada invitado recibe la lista de archivos solo de lo suyo
		a.hub.Broadcast(roomID, "in", v)
	}
	a.emit("roomchg", roomID)
}

func (a *App) membersChanged(roomID string) {
	v, ok := a.roomView(roomID, true, "")
	if ok {
		a.hub.Broadcast(roomID, "members", v.Members)
	}
	a.emit("roomchg", roomID)
}

func (a *App) typingChanged(roomID string) {
	a.hub.Broadcast(roomID, "typing", a.typingWho(roomID))
	a.emit("typing", map[string]any{"room": roomID, "who": a.typingNames(roomID, false, "")})
}

// typingWho devuelve quién escribe como lista de {pid, name} para los navegadores.
func (a *App) typingWho(roomID string) []map[string]string {
	out := []map[string]string{}
	host := a.getSettings().HostName
	for _, who := range a.hub.Typing(roomID) {
		if who == "host" {
			out = append(out, map[string]string{"pid": "host", "name": host})
		} else if n := a.rooms.MemberName(roomID, who); n != "" {
			out = append(out, map[string]string{"pid": who, "name": n})
		}
	}
	return out
}

// broadcastProgress manda a los navegadores el progreso de los envíos entrantes activos.
func (a *App) broadcastProgress() {
	list, _, _ := a.tracker.Snapshot()
	for _, t := range list {
		if t.Dir == "in" && t.Status == "active" && t.Room != "" {
			a.hub.Broadcast(t.Room, "progress", map[string]any{"bundle": t.ShareID, "bytes": t.Bytes, "total": t.Total, "speed": t.Speed})
		}
	}
}

// resumeUploadsFor pide a un invitado que acaba de conectarse que siga con lo aceptado.
func (a *App) resumeUploadsFor(roomID, pid string) {
	var ids []string
	a.rooms.With(roomID, func(r *Room) bool {
		for _, b := range r.In {
			if b.From == pid && (b.Status == "accepted" || b.Status == "transferring") {
				ids = append(ids, b.ID)
			}
		}
		return false
	})
	for _, id := range ids {
		a.hub.SendTo(roomID, pid, "upload", map[string]string{"bundle": id})
	}
}

// sendPaths crea un envío en un chat (o en uno nuevo si room está vacío).
func (a *App) sendPaths(room string, paths []string) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	a.mu.Lock()
	a.preparaN++
	n := a.preparaN
	if a.prepara == nil {
		a.prepara = map[int]context.CancelFunc{}
	}
	a.prepara[n] = cancel
	a.mu.Unlock()
	a.emit("busy", map[string]any{"on": true, "n": 0})
	defer func() {
		a.mu.Lock()
		delete(a.prepara, n)
		quedan := len(a.prepara)
		a.mu.Unlock()
		a.emit("busy", map[string]any{"on": quedan > 0, "n": 0})
	}()
	isNew := room == "" || !a.rooms.Exists(room)
	id, _, faltan, err := a.sendToCon(ctx, room, "", paths, func(n int) { a.emit("busy", map[string]any{"on": true, "n": n}) })
	if errors.Is(err, context.Canceled) {
		return // lo ha parado el usuario
	}
	if err != nil {
		a.toast("error", err.Error())
		return
	}
	if faltan > 0 {
		a.toast("error", cuantos(faltan, "archivo no se ha podido leer y no va", "archivos no se han podido leer y no van")+" en el envío. Puede que los tenga abiertos otro programa o que no tengas permiso.")
	}
	if isNew {
		a.emit("open", id)
	}
}

// CancelPrepare deja de contar los archivos de una carpeta enorme.
func (a *App) CancelPrepare() {
	a.mu.Lock()
	defer a.mu.Unlock()
	for _, c := range a.prepara {
		c()
	}
}

// ---------- estado global para la interfaz ----------

type ShareLinks struct {
	Cloudflare string `json:"cloudflare"`
	Direct     string `json:"direct"`
	Lan        string `json:"lan"`
}

type RoomSummary struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Updated  int64  `json:"updated"`
	Unread   int    `json:"unread"`
	Preview  string `json:"preview"`
	Online   int    `json:"online"`
	Members  int    `json:"members"`
	Pending  int    `json:"pending"`
	LastFrom string `json:"lastFrom"`
	OldLink  bool   `json:"oldLink"` // la gente entró con un enlace que ya no vale
}

type State struct {
	Port      int            `json:"port"`
	ServerErr string         `json:"serverErr"`
	Tunnel    TunnelState    `json:"tunnel"`
	Direct    DirectState    `json:"direct"`
	Lan       string         `json:"lan"`
	Rooms     []RoomSummary  `json:"rooms"`
	Transfers []TransferView `json:"transfers"`
	Speed     float64        `json:"speed"`
	History   []float64      `json:"history"`
	SpeedIn   float64        `json:"speedIn"`
	HistoryIn []float64      `json:"historyIn"`
	Settings  Settings       `json:"settings"`
	DataDir   string         `json:"dataDir"`
}

func (a *App) bases() (cf, direct, lan string) {
	a.mu.RLock()
	port, lanOn := a.port, a.settings.LANLink
	a.mu.RUnlock()
	ts := a.tunnel.State()
	if ts.Status == "online" {
		cf = ts.URL
	}
	direct = a.direct.Base()
	ds := a.direct.State()
	ip := ds.LocalIP
	if ip == "" {
		ip = lanIP()
	}
	if ip != "" && lanOn {
		lan = fmt.Sprintf("http://%s:%d", ip, port)
	}
	return
}

func (a *App) GetState() State {
	a.mu.RLock()
	port, srvErr, set := a.port, a.srvErr, a.settings
	a.mu.RUnlock()
	ts := a.tunnel.State()
	ts.Log = []string{} // el registro se pide aparte (TunnelLog)
	_, _, lan := a.bases()
	list, speed, hist := a.tracker.Snapshot()
	sin, hin := a.tracker.SpeedIn()
	st := State{Port: port, ServerErr: srvErr, Tunnel: ts, Direct: a.direct.State(), Lan: lan,
		Transfers: list, Speed: speed, History: hist, SpeedIn: sin, HistoryIn: hin, Settings: set, DataDir: a.dir}
	if st.Transfers == nil {
		st.Transfers = []TransferView{}
	}
	st.Rooms = []RoomSummary{}
	for _, id := range a.rooms.IDs() {
		online := len(a.hub.Online(id))
		var sum RoomSummary
		var outID string
		a.rooms.With(id, func(r *Room) bool {
			sum = RoomSummary{ID: r.ID, Name: r.Name, Updated: r.Updated, Unread: r.Unread, Online: online, Members: len(r.Members)}
			for _, b := range r.In {
				if b.Status == "offered" {
					sum.Pending++
				}
			}
			if n := len(r.Messages); n > 0 {
				m := r.Messages[n-1]
				sum.LastFrom = m.From
				switch m.Kind {
				case "text", "system":
					sum.Preview = m.Text
				case "in":
					if b := r.inBundle(m.Bundle); b != nil {
						sum.Preview = "📎 " + b.Name
					}
				case "out":
					outID = m.Bundle
				}
				if m.From != "host" && m.From != "system" {
					if mm := r.member(m.From); mm != nil {
						sum.Preview = mm.Name + ": " + sum.Preview
					}
				}
			}
			return false
		})
		sum.OldLink = a.enlaceViejo(id, ts)
		if outID != "" {
			sum.Preview = "Tú: 📎 " + a.outView(outID).Name
		}
		st.Rooms = append(st.Rooms, sum)
	}
	return st
}

// ---------- métodos llamados desde la interfaz ----------

func (a *App) GetRoom(id string) (RoomView, error) {
	v, ok := a.roomView(id, false, "")
	if !ok {
		return v, fmt.Errorf("chat no encontrado")
	}
	cf, direct, lan := a.bases()
	v.Links = &ShareLinks{}
	code := a.accesos.Codigo(id)
	if cf != "" {
		v.Links.Cloudflare = cf + "/r/" + code
	}
	if direct != "" {
		v.Links.Direct = direct + "/r/" + code
	}
	if lan != "" {
		v.Links.Lan = lan + "/r/" + code
	}
	acc := a.accesos.De(id)
	v.Clave, v.Hasta, v.Cerrado = acc.Clave != nil, acc.Hasta, acc.vencido()
	// La ruta en este PC solo la ve quien envía: a los invitados les llega la
	// vista sin ella (roomView).
	for bid, o := range v.Out {
		o.Path = a.sourcePath(bid)
		v.Out[bid] = o
	}
	v.Typing = a.typingNames(id, false, "")
	return v, nil
}

func (a *App) SetActiveRoom(id string) {
	a.mu.Lock()
	a.activeRoom = id
	a.mu.Unlock()
	if id != "" {
		a.MarkRead(id)
	}
}

func (a *App) MarkRead(id string) {
	a.rooms.With(id, func(r *Room) bool {
		if r.Unread == 0 {
			return false
		}
		r.Unread = 0
		return true
	})
}

func (a *App) NewRoom() string {
	r := a.rooms.Create("Chat nuevo")
	return r.ID
}

func (a *App) RenameRoom(id, name string) {
	name = cleanRoomName(name)
	if name == "" {
		return
	}
	a.rooms.With(id, func(r *Room) bool {
		r.Name, r.NameSet = name, true
		return true
	})
	a.hub.Broadcast(id, "room", map[string]string{"name": name})
}

func (a *App) DeleteRoom(id string) {
	// Lo que estaba llegando se cancela antes: si no, el archivo a medias se queda en el
	// disco y ya nadie lo borra.
	var bids []string
	a.rooms.With(id, func(r *Room) bool {
		for _, b := range r.In {
			if b.Root != "" && b.Status != "done" && b.Status != "rejected" && b.Status != "cancelled" {
				bids = append(bids, b.ID)
			}
		}
		return false
	})
	for _, bid := range bids {
		a.cancelIn(id, bid, "")
	}
	a.hub.Disconnect(id)
	var ids, pegadas []string
	for _, sh := range a.shares.List() {
		if sh.RoomID == id {
			ids, pegadas = append(ids, sh.ID), append(pegadas, sh.Sources...)
		}
	}
	a.shares.DeleteRoom(id)
	a.rooms.Delete(id)
	a.borraPegado(pegadas)
	a.entregas.Borra(ids...)
	a.accesos.Borra(id)
}

func (a *App) SetRoomAuto(id, mode string) {
	if mode != "on" && mode != "off" {
		mode = ""
	}
	a.rooms.With(id, func(r *Room) bool { r.Auto = mode; return true })
}

func (a *App) SendText(id, text string) error {
	text = strings.TrimSpace(text)
	if text == "" {
		return nil
	}
	if len([]rune(text)) > 4000 {
		text = string([]rune(text)[:4000])
	}
	a.hub.ClearTyping(id, "host")
	m := newMessage("host", "text")
	m.Text = text
	a.post(id, m, false)
	return nil
}

func (a *App) Typing(id string) {
	a.hub.SetTyping(id, "host")
	a.hub.Broadcast(id, "typing", a.typingWho(id))
}

func (a *App) PickFiles(room string) error {
	paths, err := runtime.OpenMultipleFilesDialog(a.ctx, runtime.OpenDialogOptions{Title: "Elige los archivos que quieres enviar"})
	if err != nil || len(paths) == 0 {
		return err
	}
	go a.sendPaths(room, paths)
	return nil
}

func (a *App) PickFolder(room string) error {
	p, err := runtime.OpenDirectoryDialog(a.ctx, runtime.OpenDialogOptions{Title: "Elige la carpeta que quieres enviar"})
	if err != nil || p == "" {
		return err
	}
	go a.sendPaths(room, []string{p})
	return nil
}

// SendByPath envía lo que haya en las rutas escritas o pegadas, una por línea
// (con o sin comillas, como las deja «Copiar como ruta de acceso»).
func (a *App) SendByPath(room, text string) error {
	paths, err := parsePaths(text)
	if err != nil {
		return err
	}
	go a.sendPaths(room, paths)
	return nil
}

func parsePaths(text string) ([]string, error) {
	var out []string
	for _, l := range strings.Split(text, "\n") {
		p := strings.TrimSpace(strings.Trim(strings.TrimSpace(l), `"`))
		if p == "" {
			continue
		}
		if !filepath.IsAbs(p) {
			return nil, fmt.Errorf("escribe la ruta entera, con la letra del disco: %s", p)
		}
		if _, err := os.Stat(p); err != nil {
			return nil, fmt.Errorf("no encuentro esto en tu PC: %s", p)
		}
		out = append(out, p)
	}
	if len(out) == 0 {
		return nil, errors.New("escribe o pega la ruta de un archivo o una carpeta")
	}
	return out, nil
}

// sourcePath: de dónde sale un envío. Si son varios, la carpeta donde están.
func (a *App) sourcePath(bundleID string) string {
	sh := a.shares.Get(bundleID)
	if sh == nil || len(sh.Sources) == 0 {
		return ""
	}
	if len(sh.Sources) == 1 {
		return sh.Sources[0]
	}
	return filepath.Dir(sh.Sources[0])
}

func (a *App) DeleteBundle(room, bundleID string) {
	sh := a.shares.Get(bundleID)
	a.shares.Delete(bundleID)
	if sh != nil {
		a.borraPegado(sh.Sources)
	}
	a.entregas.Borra(bundleID)
	a.hub.Broadcast(room, "out", a.outView(bundleID))
	a.emit("roomchg", room)
}

func (a *App) AcceptBundle(room, bid string) error { return a.AcceptIn(room, bid) }
func (a *App) RejectBundle(room, bid string)       { a.RejectIn(room, bid) }
func (a *App) CancelBundle(room, bid string)       { a.CancelIn(room, bid) }

func (a *App) inRoot(room, bid string) string {
	root := ""
	a.rooms.With(room, func(r *Room) bool {
		if b := r.inBundle(bid); b != nil {
			root = b.Root
			if b.Kind == "file" && len(b.Files) == 1 && b.Files[0].Final != "" {
				root = b.Files[0].Final
			}
		}
		return false
	})
	return root
}

var errMoved = errors.New("Ya no está donde se guardó: lo han movido o borrado.")

// OpenBundle abre lo recibido (el archivo con su programa, o la carpeta). Solo se abren
// con un clic los tipos que se miran o se escuchan: cualquier otro (programas, scripts…)
// se enseña en su carpeta y lo abres tú si te fías; en ese caso devuelve por qué.
func (a *App) OpenBundle(room, bid string) (string, error) {
	p := a.inRoot(room, bid)
	st, err := os.Stat(p)
	if p == "" || err != nil {
		return "", errMoved
	}
	if !st.IsDir() && !opensDirect(p) {
		explorer(`/select,"` + p + `"`)
		return "Ese tipo de archivo puede ejecutar algo: te lo enseño en su carpeta y lo abres tú si te fías.", nil
	}
	explorer(`"` + p + `"`)
	return "", nil
}

// opensDirect: tipos conocidos que no ejecutan nada al abrirlos (fotos, vídeo, audio y
// documentos sin macros).
func opensDirect(p string) bool {
	switch strings.ToLower(strings.TrimPrefix(filepath.Ext(p), ".")) {
	case "jpg", "jpeg", "jfif", "png", "gif", "webp", "heic", "heif", "avif", "bmp", "tif", "tiff", "ico", "psd", "ai", "raw", "cr2", "cr3", "nef", "arw", "dng",
		"mp4", "mkv", "mov", "avi", "webm", "wmv", "flv", "m4v", "ts", "m2ts", "mts", "mpg", "mpeg", "3gp", "srt", "vtt",
		"mp3", "wav", "flac", "aac", "ogg", "oga", "opus", "m4a", "wma", "aiff", "mid",
		"pdf", "txt", "log", "md", "csv", "tsv", "json", "xml", "epub", "mobi", "cbz", "cbr",
		"doc", "docx", "xls", "xlsx", "ppt", "pptx", "odt", "ods", "odp", "rtf", "pages", "numbers", "key",
		"zip", "rar", "7z", "tar", "gz", "bz2", "xz", "zst",
		"stl", "3mf", "obj", "step", "stp", "dwg", "dxf":
		return true
	}
	return false
}

func (a *App) RevealBundle(room, bid string) error {
	p := a.inRoot(room, bid)
	if _, err := os.Stat(p); p == "" || err != nil {
		return errMoved
	}
	explorer(`/select,"` + p + `"`)
	return nil
}

func (a *App) RevealOut(bundleID string) error {
	sh := a.shares.Get(bundleID)
	if sh == nil || len(sh.Sources) == 0 {
		return errors.New("Ese envío ya no existe.")
	}
	if _, err := os.Stat(sh.Sources[0]); err != nil {
		return fmt.Errorf("Ya no está en %s: lo has movido o borrado, y no se puede descargar.", filepath.Dir(sh.Sources[0]))
	}
	explorer(`/select,"` + sh.Sources[0] + `"`)
	return nil
}

func (a *App) CopyText(text string) error { return runtime.ClipboardSetText(a.ctx, text) }

func (a *App) OpenURL(u string) { runtime.BrowserOpenURL(a.ctx, u) }

func explorer(args string) {
	cmd := exec.Command("explorer.exe")
	cmd.SysProcAttr = &syscall.SysProcAttr{CmdLine: "explorer.exe " + args}
	_ = cmd.Start()
	go cmd.Wait()
}

func (a *App) OpenDataDir() { explorer(`"` + a.dir + `"`) }

// OpenRecvDir abre la carpeta donde se guarda lo de un chat; si aún no tiene (o no se dice
// cuál), la de todos.
func (a *App) OpenRecvDir(room string) { explorer(`"` + a.recvDirOf(room) + `"`) }

func (a *App) recvDirOf(room string) string {
	base, name := a.getSettings().RecvDir, ""
	a.rooms.With(room, func(r *Room) bool { name = r.Name; return false })
	if name != "" {
		d := filepath.Join(base, safeComponent(name))
		if st, err := os.Stat(d); err == nil && st.IsDir() {
			return d
		}
	}
	os.MkdirAll(base, 0o755)
	return base
}

func (a *App) PickRecvDir() string {
	p, err := runtime.OpenDirectoryDialog(a.ctx, runtime.OpenDialogOptions{Title: "¿Dónde guardo lo que te envíen?", DefaultDirectory: a.getSettings().RecvDir})
	if err != nil {
		return ""
	}
	return p
}

func (a *App) TunnelLog() []string { return a.tunnel.State().Log }

func (a *App) RestartTunnel() {
	a.mu.RLock()
	port, s := a.port, a.settings
	a.mu.RUnlock()
	if s.Tunnel && port > 0 {
		go a.tunnel.Start(port, s.TunnelToken, s.TunnelHost)
	}
}

func (a *App) RetryDirect() {
	a.mu.RLock()
	port, s := a.port, a.settings
	a.mu.RUnlock()
	if port > 0 {
		go a.direct.Start(port, s.UPnP, s.ForceDirect)
	}
}

func (a *App) FlashTaskbar() { flashWindow("TurboSEND") }

func (a *App) SetTitle(t string) { runtime.WindowSetTitle(a.ctx, t) }

func (a *App) SaveSettings(s Settings) error {
	if err := s.check(); err != nil {
		return err
	}
	s.normalize()
	s.Rev = settingsRev
	a.mu.Lock()
	old := a.settings
	a.settings = s
	a.mu.Unlock()
	if err := saveJSON(filepath.Join(a.dir, "settings.json"), s); err != nil {
		return err
	}
	a.ponBandeja()
	if s.AutoStart != old.AutoStart {
		if err := ponInicio(s.AutoStart); err != nil {
			return errors.New("Todo se ha guardado menos «Abrir con Windows»: Windows no ha dejado cambiarlo (" + err.Error() + ").")
		}
	}
	if s.Minis != old.Minis { // que se vea en los chats abiertos
		for _, id := range a.rooms.IDs() {
			a.hub.Broadcast(id, "minis", s.Minis)
			a.emit("roomchg", id)
		}
	}
	if s.HostName != old.HostName { // quien está dentro lo ve cambiar
		for _, id := range a.rooms.IDs() {
			a.hub.Broadcast(id, "room", map[string]string{"host": s.HostName})
		}
	}
	// El cambio de puerto se aplica al reiniciar la app.
	go func() {
		if s.needsNetwork() != old.needsNetwork() {
			if err := a.server.Rebind(s.needsNetwork()); err != nil {
				a.mu.Lock()
				a.srvErr = "No se pudo cambiar a qué redes escucha TurboSEND: " + err.Error()
				a.mu.Unlock()
			}
		}
		tunnelChanged := s.Tunnel != old.Tunnel || s.TunnelToken != old.TunnelToken || s.TunnelHost != old.TunnelHost
		if tunnelChanged {
			if s.Tunnel {
				a.RestartTunnel()
			} else {
				a.tunnel.Stop()
			}
		}
		if s.UPnP != old.UPnP || s.ForceDirect != old.ForceDirect {
			a.RetryDirect()
		}
	}()
	return nil
}
