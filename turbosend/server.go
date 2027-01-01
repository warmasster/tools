package main

import (
	"embed"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"hash/crc32"
	"io"
	"io/fs"
	"net"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"
)

//go:embed all:web
var webFS embed.FS

const maxChunk = 16 << 20

var copyBufPool = sync.Pool{New: func() any { b := make([]byte, 1<<20); return &b }}

type PublicServer struct {
	app   *App
	srv   *http.Server
	lnMu  sync.Mutex
	ln    net.Listener
	port  int
	nonce string
	web   fs.FS
}

// listenAddr: todas las redes, o solo este PC (127.0.0.1) si no hacen falta.
func listenAddr(port int, network bool) string {
	if network {
		return fmt.Sprintf(":%d", port)
	}
	return fmt.Sprintf("127.0.0.1:%d", port)
}

func newPublicServer(app *App) *PublicServer {
	sub, _ := fs.Sub(webFS, "web")
	return &PublicServer{app: app, nonce: newID(), web: sub}
}

// Start escucha en todas las interfaces si hace falta (modo directo y red local);
// si no, solo en este PC.
func (p *PublicServer) Start(port int, network bool) (int, error) {
	var ln net.Listener
	var err error
	for i := 0; i < 20; i++ {
		ln, err = net.Listen("tcp", listenAddr(port+i, network))
		if err == nil {
			port = port + i
			break
		}
	}
	if err != nil {
		return 0, err
	}
	p.ln, p.port = ln, port
	p.srv = &http.Server{
		Handler:           secHeaders(p.rutas()),
		ReadHeaderTimeout: 15 * time.Second,
		IdleTimeout:       120 * time.Second,
	}
	go p.srv.Serve(ln)
	return port, nil
}

func (p *PublicServer) rutas() *http.ServeMux {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /{$}", p.handleRoot)
	mux.HandleFunc("GET /ping", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		io.WriteString(w, p.nonce)
	})
	mux.HandleFunc("GET /assets/{file}", p.handleAsset)
	mux.HandleFunc("GET /r/{room}", p.handleRoomPage)
	mux.HandleFunc("GET /api/r/{room}", p.sala(p.handleRoomInfo))
	mux.HandleFunc("POST /api/r/{room}/join", p.sala(p.handleJoin))
	mux.HandleFunc("GET /api/r/{room}/poll", p.sala(p.handlePoll))
	mux.HandleFunc("GET /api/r/{room}/history", p.sala(p.handleHistory))
	mux.HandleFunc("POST /api/r/{room}/msg", p.sala(p.handleMsg))
	mux.HandleFunc("POST /api/r/{room}/typing", p.sala(p.handleTyping))
	mux.HandleFunc("POST /api/r/{room}/offer", p.sala(p.handleOffer))
	mux.HandleFunc("GET /api/r/{room}/in/{bid}", p.sala(p.handleInStatus))
	mux.HandleFunc("PUT /api/r/{room}/in/{bid}/{i}", p.sala(p.handleUpload))
	mux.HandleFunc("PUT /api/r/{room}/in/{bid}/mini/{i}", p.sala(p.handleInMini))
	mux.HandleFunc("POST /api/r/{room}/in/{bid}/cancel", p.sala(p.handleInCancel))
	mux.HandleFunc("GET /api/s/{id}", p.handleInfo)
	mux.HandleFunc("GET /t/{id}/{i}", p.handleMini)
	mux.HandleFunc("GET /d/{id}/{i}", p.handleFile)
	mux.HandleFunc("GET /c/{id}/{i}", p.handleChunk)
	mux.HandleFunc("GET /m/{id}", p.handleBatch)
	mux.HandleFunc("GET /z/{id}", p.handleZip)
	mux.HandleFunc("POST /fin/{id}", p.handleFin)
	mux.HandleFunc("/", p.handleNotFound)
	return mux
}

func (p *PublicServer) Close() {
	if p.srv != nil {
		p.srv.Close()
	}
}

// Rebind cambia a qué redes se escucha sin cortar lo que está en marcha: se cierra
// solo el punto de escucha (las conexiones abiertas siguen) y se abre el nuevo en
// el mismo puerto.
func (p *PublicServer) Rebind(network bool) error {
	p.lnMu.Lock()
	defer p.lnMu.Unlock()
	if p.srv == nil || p.ln == nil {
		return nil
	}
	old := p.ln
	oldAddr := old.Addr().String()
	old.Close()
	ln, err := net.Listen("tcp", listenAddr(p.port, network))
	if err != nil {
		// Se vuelve a como estaba.
		ln, err2 := net.Listen("tcp", oldAddr)
		if err2 == nil {
			p.ln = ln
			go p.srv.Serve(ln)
		}
		return err
	}
	p.ln = ln
	go p.srv.Serve(ln)
	return nil
}

func secHeaders(h http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hd := w.Header()
		hd.Set("X-Content-Type-Options", "nosniff")
		hd.Set("Referrer-Policy", "no-referrer")
		hd.Set("X-Frame-Options", "DENY")
		hd.Set("X-Robots-Tag", "noindex, nofollow")
		h.ServeHTTP(w, r)
	})
}

// clientInfo distingue Cloudflare (llega por loopback con Cf-Connecting-IP), LAN y directo.
func clientInfo(r *http.Request) (ip, via string) {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	rip := net.ParseIP(host)
	if rip != nil && rip.IsLoopback() {
		if cf := r.Header.Get("Cf-Connecting-Ip"); cf != "" {
			return cf, "cloudflare"
		}
		return host, "local"
	}
	if rip != nil && (rip.IsPrivate() || rip.IsLinkLocalUnicast()) {
		return host, "lan"
	}
	return host, "direct"
}

func (p *PublicServer) serveWeb(w http.ResponseWriter, name string, status int) {
	b, err := fs.ReadFile(p.web, name)
	if err != nil {
		http.Error(w, "no encontrado", 404)
		return
	}
	ct := "text/html; charset=utf-8"
	switch {
	case strings.HasSuffix(name, ".css"):
		ct = "text/css; charset=utf-8"
	case strings.HasSuffix(name, ".js"):
		ct = "text/javascript; charset=utf-8"
	case strings.HasSuffix(name, ".svg"):
		ct = "image/svg+xml"
	case strings.HasSuffix(name, ".png"):
		ct = "image/png"
	case strings.HasSuffix(name, ".woff2"):
		ct = "font/woff2"
	}
	w.Header().Set("Content-Type", ct)
	if strings.HasSuffix(name, ".html") {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Security-Policy", "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
	} else {
		w.Header().Set("Cache-Control", "no-cache") // se pregunta si ha cambiado (handleAsset)
	}
	w.WriteHeader(status)
	w.Write(b)
}

func (p *PublicServer) handleRoot(w http.ResponseWriter, r *http.Request) {
	p.serveWeb(w, "index.html", 200)
}

// serveGone: el archivo se ha movido o borrado en el PC que lo envía. Quien ha pulsado el
// enlace ve una página normal, no un texto suelto en una página en blanco.
func (p *PublicServer) serveGone(w http.ResponseWriter, r *http.Request) {
	if !strings.Contains(r.Header.Get("Accept"), "text/html") {
		http.Error(w, "el archivo ya no está disponible en el PC de origen", http.StatusGone)
		return
	}
	p.pagina(w, http.StatusGone, "El archivo ya no está", "Lo han movido o borrado en el PC que lo envía. Vuelve al chat y pide que te lo manden otra vez.")
}

// pagina es la de «Enlace no válido» con otro texto.
func (p *PublicServer) pagina(w http.ResponseWriter, status int, titulo, texto string) {
	b, err := fs.ReadFile(p.web, "404.html")
	if err != nil {
		http.Error(w, titulo+". "+texto, status)
		return
	}
	s := string(b)
	if a, z := strings.Index(s, "<h2>"), strings.Index(s, "</p>"); a >= 0 && z > a {
		s = s[:a] + "<h2>" + titulo + "</h2>\n      <p>" + texto + s[z:]
	}
	s = strings.Replace(s, "<title>Enlace no válido", "<title>Archivo no disponible", 1)
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	io.WriteString(w, s)
}

func (p *PublicServer) handleNotFound(w http.ResponseWriter, r *http.Request) {
	p.serveWeb(w, "404.html", 404)
}

func (p *PublicServer) handleAsset(w http.ResponseWriter, r *http.Request) {
	name := r.PathValue("file")
	if strings.Contains(name, "..") || strings.HasSuffix(name, ".html") {
		p.handleNotFound(w, r)
		return
	}
	// Las piezas de la página van siempre a juego: el navegador pregunta cada vez y solo
	// las vuelve a bajar si han cambiado.
	if b, err := fs.ReadFile(p.web, name); err == nil {
		tag := fmt.Sprintf("%08x", crc32.ChecksumIEEE(b))
		w.Header().Set("ETag", `"`+tag+`"`)
		if strings.Contains(r.Header.Get("If-None-Match"), tag) { // Cloudflare le añade W/
			w.WriteHeader(http.StatusNotModified)
			return
		}
	}
	p.serveWeb(w, name, 200)
}

type infoFile struct {
	I       int    `json:"i"`
	Rel     string `json:"rel"`
	Size    int64  `json:"size"`
	V       string `json:"v,omitempty"` // versión del archivo (se manda al pedir sus tramos)
	Missing bool   `json:"missing,omitempty"`
}

// live da el envío con sus archivos como están ahora; si han cambiado, lo cuenta en el chat.
func (p *PublicServer) live(id string) (*Share, []liveFile, int64) {
	sh, files, total, changed := p.app.shares.Live(id)
	if changed && sh.RoomID != "" {
		p.app.hub.Broadcast(sh.RoomID, "out", p.app.outView(id))
		p.app.emit("roomchg", sh.RoomID)
	}
	return sh, files, total
}

// present: los archivos que siguen en su sitio.
func present(live []liveFile) []ShareFile {
	out := make([]ShareFile, 0, len(live))
	for _, f := range live {
		if !f.Missing {
			out = append(out, f.ShareFile)
		}
	}
	return out
}

// X-Motivo le dice a la página por qué no puede dar un archivo, para que lo cuente.
const (
	motivoFalta    = "falta"    // ya no está en el PC
	motivoCambiado = "cambiado" // no es el que se anunció al empezar
)

func refuse(w http.ResponseWriter, status int, motivo, msg string) {
	w.Header().Set("X-Motivo", motivo)
	http.Error(w, msg, status)
}

const motivoFuera = "fuera" // ya no está en el chat

var errCortada = errors.New("se ha cortado")

// puede dice si quien pide algo de un envío está en su chat. En los chats de siempre basta
// con tener el enlace del envío; si se ha cambiado algo de quién puede entrar, hace falta
// el pase que lleva la página.
func (p *PublicServer) puede(w http.ResponseWriter, r *http.Request, sh *Share) bool {
	if !p.app.accesos.Sabe() {
		w.Header().Set("Cache-Control", "no-store")
		http.Error(w, "ahora mismo no se puede comprobar quién eres: prueba dentro de un momento", 503)
		return false
	}
	acc := p.app.accesos.De(sh.RoomID)
	q := r.URL.Query()
	if !acc.restringido() || !acc.vencido() && p.app.rooms.MemberName(sh.RoomID, q.Get("m")) != "" && p.app.accesos.paseVale(sh.RoomID, q.Get("m"), q.Get("k")) {
		return true
	}
	if strings.Contains(r.Header.Get("Accept"), "text/html") {
		p.pagina(w, http.StatusForbidden, "Este envío ya no es para ti", "Solo lo puede bajar quien está en el chat. Vuelve a entrar con el enlace que te mandaron o pide uno nuevo.")
		return false
	}
	w.Header().Set("Cache-Control", "no-store")
	refuse(w, http.StatusForbidden, motivoFuera, "este envío es solo para quien está en el chat")
	return false
}

// handleInfo cuenta qué lleva un envío. Con «n», solo un trozo de la lista (para verla y
// elegir); con «f», solo esos archivos (para bajarlos).
func (p *PublicServer) handleInfo(w http.ResponseWriter, r *http.Request) {
	if sh := p.app.shares.Get(r.PathValue("id")); sh != nil {
		if !p.puede(w, r, sh) {
			return
		}
		if q := r.URL.Query(); q.Get("n") != "" {
			from, _ := strconv.Atoi(q.Get("from"))
			n, _ := strconv.Atoi(q.Get("n"))
			l := trozo(len(sh.Files), from, n, q.Get("q"), func(i int) ListaFile { return ListaFile{Rel: sh.Files[i].Rel, Size: sh.Files[i].Size} })
			l.Name = sh.Name
			for k, f := range l.Files { // solo se miran en el disco los que se van a ver
				if _, err := os.Stat(sh.Files[f.I].Path); err != nil {
					l.Files[k].State = "falta"
				}
			}
			writeJSON(w, 200, l)
			return
		}
	}
	sh, live, total := p.live(r.PathValue("id"))
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "application/json")
	if sh == nil {
		w.WriteHeader(404)
		io.WriteString(w, `{"error":"not_found"}`)
		return
	}
	_, via := clientInfo(r)
	idx, err := leePartes(r.URL.Query().Get("f"), len(live))
	if err != nil {
		w.WriteHeader(400)
		io.WriteString(w, `{"error":"lista no válida"}`)
		return
	}
	if idx == nil {
		for i := range live {
			idx = append(idx, i)
		}
	} else {
		total = 0
		for _, i := range idx {
			if !live[i].Missing {
				total += live[i].Size
			}
		}
	}
	files := make([]infoFile, len(idx))
	for k, i := range idx {
		f := live[i]
		files[k] = infoFile{I: i, Rel: f.Rel, Size: f.Size, V: f.Tag, Missing: f.Missing}
	}
	set := p.app.getSettings()
	out := map[string]any{
		"id":      sh.ID,
		"name":    sh.Name,
		"kind":    sh.Kind,
		"total":   total,
		"files":   files,
		"created": sh.Created,
		"via":     via,
		"conns":   set.Connections,
		"chunk":   8 << 20,
	}
	if sh.Kind == "multi" {
		_, zsize := zipLayout(present(live))
		out["zipSize"] = zsize
	}
	if via == "cloudflare" && set.ShowDirectOnTunnel {
		if base := p.app.directBase(); base != "" {
			out["direct"] = base + "/r/" + p.app.accesos.Codigo(sh.RoomID)
		}
	}
	json.NewEncoder(w).Encode(out)
}

func contentDisposition(name string) string {
	ascii := strings.Map(func(r rune) rune {
		if r < 32 || r > 126 || r == '"' || r == '\\' {
			return '_'
		}
		return r
	}, name)
	return fmt.Sprintf(`attachment; filename="%s"; filename*=UTF-8''%s`, ascii, url.PathEscape(name))
}

func (p *PublicServer) fileFor(w http.ResponseWriter, r *http.Request) (*Share, int, bool) {
	sh := p.app.shares.Get(r.PathValue("id"))
	if sh == nil {
		http.Error(w, "este envío ya no existe", http.StatusGone)
		return nil, 0, false
	}
	i, err := strconv.Atoi(r.PathValue("i"))
	if err != nil || i < 0 || i >= len(sh.Files) {
		http.Error(w, "archivo no válido", 404)
		return nil, 0, false
	}
	if !p.puede(w, r, sh) {
		return nil, 0, false
	}
	return sh, i, true
}

func baseName(rel string) string {
	if k := strings.LastIndex(rel, "/"); k >= 0 {
		return rel[k+1:]
	}
	return rel
}

// countingRW cuenta los bytes del cuerpo que salen hacia el cliente.
type countingRW struct {
	http.ResponseWriter
	t  *Transfer
	tr *Tracker
}

func (c *countingRW) Write(b []byte) (int, error) {
	if c.t.cortada.Load() {
		return 0, errCortada
	}
	n, err := c.ResponseWriter.Write(b)
	c.t.Add(int64(n))
	c.tr.Out(int64(n))
	return n, err
}

// handleFile sirve un archivo completo con soporte de Range (reanudable).
func (p *PublicServer) handleFile(w http.ResponseWriter, r *http.Request) {
	sh, i, ok := p.fileFor(w, r)
	if !ok {
		return
	}
	sf := sh.Files[i]
	f, err := os.Open(sf.Path)
	if err != nil {
		p.serveGone(w, r)
		return
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil {
		http.Error(w, "error leyendo el archivo", 500)
		return
	}
	ip, via := clientInfo(r)
	pid, who := p.who(r, sh)
	// Con la persona en la clave: dos en la misma casa salen a internet con la misma IP.
	key := fmt.Sprintf("d|%s|%s|%s|%d", ip, pid, sh.ID, i)
	t := p.app.tracker.Get(key, func() *Transfer {
		return &Transfer{ShareID: sh.ID, Label: baseName(sf.Rel), Via: via, IP: ip, Total: st.Size(), Dir: "out", Who: who, PID: pid, Room: sh.RoomID, Parte: parteDe(sh, 1)}
	})
	if start, ok := rangeStart(r.Header.Get("Range")); ok {
		p.app.tracker.SetBytes(t, start)
	} else {
		p.app.tracker.SetBytes(t, 0)
	}
	t.Begin()
	defer t.End()

	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Disposition", contentDisposition(baseName(sf.Rel)))
	w.Header().Set("Cache-Control", "no-store")
	http.ServeContent(&countingRW{ResponseWriter: w, t: t, tr: p.app.tracker}, r, "", st.ModTime(), f)
}

func rangeStart(h string) (int64, bool) {
	if !strings.HasPrefix(h, "bytes=") {
		return 0, false
	}
	spec := strings.TrimPrefix(h, "bytes=")
	if strings.Contains(spec, ",") {
		return 0, false
	}
	a, _, found := strings.Cut(spec, "-")
	if !found || a == "" {
		return 0, false
	}
	n, err := strconv.ParseInt(a, 10, 64)
	return n, err == nil
}

func blockSize(q url.Values) int64 {
	bs, _ := strconv.ParseInt(q.Get("bs"), 10, 64)
	if bs < 1<<20 || bs > maxChunk {
		bs = 8 << 20
	}
	return bs
}

// parteDe: cuántos archivos son si no es el envío entero (0: entero).
func parteDe(sh *Share, n int) int {
	if n >= len(sh.Files) {
		return 0
	}
	return n
}

// who dice quién lo pide, si está en el chat.
func (p *PublicServer) who(r *http.Request, sh *Share) (pid, name string) {
	pid = r.URL.Query().Get("m")
	if name = p.app.rooms.MemberName(sh.RoomID, pid); name == "" {
		return "", ""
	}
	return pid, name
}

func (p *PublicServer) turboTransfer(r *http.Request, sh *Share, single *ShareFile) *Transfer {
	ip, via := clientInfo(r)
	pid, who := p.who(r, sh)
	tid := r.URL.Query().Get("t")
	if len(tid) > 64 {
		tid = tid[:64]
	}
	return p.app.tracker.Get("c|"+ip+"|"+tid, func() *Transfer {
		label, total := sh.Name, sh.Total
		if sh.Kind == "file" && single != nil {
			label, total = baseName(single.Rel), single.Size
		}
		parte := 0
		// Si solo se bajan unos cuantos, la página dice cuántos son y lo que ocupan.
		q := r.URL.Query()
		if n, err := strconv.Atoi(q.Get("pn")); err == nil && n > 0 && n < len(sh.Files) {
			parte = n
			if t, err := strconv.ParseInt(q.Get("pt"), 10, 64); err == nil && t >= 0 && t <= sh.Total {
				total = t
			}
		}
		return &Transfer{ShareID: sh.ID, Label: label, Via: via, IP: ip, Total: total, Turbo: true, Dir: "out", Who: who, PID: pid, Room: sh.RoomID, Parte: parte}
	})
}

// streamBlocks envía [off, off+ln) del archivo en bloques de bs bytes, cada uno
// seguido de 4 bytes con su CRC32 (big endian). Los datos salen según se leen del disco.
func (p *PublicServer) streamBlocks(w http.ResponseWriter, f *os.File, off, ln, bs int64, t *Transfer, buf []byte) bool {
	crc := crc32.NewIEEE()
	var tail [4]byte
	for done := int64(0); done < ln; {
		blk := bs
		if ln-done < blk {
			blk = ln - done
		}
		crc.Reset()
		sec := io.NewSectionReader(f, off+done, blk)
		var sent int64
		for sent < blk {
			if t.cortada.Load() {
				return false
			}
			n, rerr := sec.Read(buf)
			if n > 0 {
				crc.Write(buf[:n])
				wn, werr := w.Write(buf[:n])
				sent += int64(wn)
				t.Add(int64(wn))
				p.app.tracker.Out(int64(wn))
				if werr != nil {
					return false
				}
			}
			if rerr != nil && sent < blk {
				return false // archivo truncado: cortamos para que el cliente reintente
			}
		}
		binary.BigEndian.PutUint32(tail[:], crc.Sum32())
		if _, err := w.Write(tail[:]); err != nil {
			return false
		}
		done += blk
	}
	return true
}

// handleChunk sirve un tramo de un archivo para la descarga turbo del navegador.
func (p *PublicServer) handleChunk(w http.ResponseWriter, r *http.Request) {
	sh, i, ok := p.fileFor(w, r)
	if !ok {
		return
	}
	q := r.URL.Query()
	off, err1 := strconv.ParseInt(q.Get("off"), 10, 64)
	ln, err2 := strconv.ParseInt(q.Get("len"), 10, 64)
	bs := blockSize(q)
	sf := sh.Files[i]
	if err1 != nil || err2 != nil || off < 0 || ln <= 0 {
		http.Error(w, "tramo no válido", 400)
		return
	}
	f, err := os.Open(sf.Path)
	if err != nil {
		refuse(w, http.StatusGone, motivoFalta, "el archivo ya no está disponible en el PC de origen")
		return
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil {
		refuse(w, http.StatusGone, motivoFalta, "el archivo no se deja leer")
		return
	}
	// Mezclar tramos del de antes con los del nuevo daría un archivo roto «verificado».
	if v := q.Get("v"); v != "" && tagChanged(v, st.Size(), st.ModTime()) {
		refuse(w, http.StatusConflict, motivoCambiado, "el archivo ha cambiado mientras se bajaba")
		return
	}
	if off > st.Size() || ln > st.Size()-off {
		http.Error(w, "tramo no válido", 400)
		return
	}
	t := p.turboTransfer(r, sh, &sf)
	t.Begin()
	defer t.End()

	nblocks := (ln + bs - 1) / bs
	h := w.Header()
	h.Set("Content-Type", "application/octet-stream")
	h.Set("Content-Length", strconv.FormatInt(ln+4*nblocks, 10))
	h.Set("Cache-Control", "no-store, no-transform")
	w.WriteHeader(200)

	bp := copyBufPool.Get().(*[]byte)
	defer copyBufPool.Put(bp)
	if !p.streamBlocks(w, f, off, ln, bs, t, (*bp)[:256<<10]) {
		panic(http.ErrAbortHandler)
	}
}

// En lugar del tamaño, en handleBatch: ese archivo no va.
const (
	batchMissing = 0xFFFFFFFF
	batchTooBig  = 0xFFFFFFFE
)

// handleBatch envía varios archivos pequeños seguidos en una sola respuesta: de cada
// uno, su tamaño de ahora (4 bytes), los datos y su CRC. Así no se paga una petición
// por archivo, y si alguno falta o ha cambiado los demás llegan igual.
func (p *PublicServer) handleBatch(w http.ResponseWriter, r *http.Request) {
	sh := p.app.shares.Get(r.PathValue("id"))
	if sh == nil {
		http.Error(w, "este envío ya no existe", http.StatusGone)
		return
	}
	if !p.puede(w, r, sh) {
		return
	}
	parts := strings.Split(r.URL.Query().Get("f"), ",")
	if len(parts) == 0 || len(parts) > 1000 {
		http.Error(w, "lista no válida", 400)
		return
	}
	type item struct {
		path string
		size int64
		mod  time.Time
		skip uint32
	}
	var list []item
	var total int64
	for _, s := range parts {
		i, err := strconv.Atoi(s)
		if err != nil || i < 0 || i >= len(sh.Files) {
			http.Error(w, "lista no válida", 400)
			return
		}
		it := item{path: sh.Files[i].Path}
		total += 4
		switch st, err := os.Stat(it.path); {
		case err != nil || st.IsDir():
			it.skip = batchMissing
		case st.Size() > maxChunk:
			it.skip = batchTooBig
		default:
			it.size, it.mod = st.Size(), st.ModTime()
			total += it.size + 4
		}
		list = append(list, it)
	}
	t := p.turboTransfer(r, sh, nil)
	t.Begin()
	defer t.End()

	h := w.Header()
	h.Set("Content-Type", "application/octet-stream")
	h.Set("Content-Length", strconv.FormatInt(total, 10))
	h.Set("Cache-Control", "no-store, no-transform")
	w.WriteHeader(200)

	bp := copyBufPool.Get().(*[]byte)
	defer copyBufPool.Put(bp)
	var num [4]byte
	put := func(n uint32) bool {
		binary.BigEndian.PutUint32(num[:], n)
		_, err := w.Write(num[:])
		return err == nil
	}
	for _, it := range list {
		if it.skip != 0 {
			if !put(it.skip) {
				return
			}
			continue
		}
		if !put(uint32(it.size)) {
			return
		}
		if it.size == 0 {
			if !put(0) {
				return
			}
			continue
		}
		// Si justo ahora ha cambiado o lo han borrado, se corta: la página lo vuelve a
		// pedir y sale con lo que haya entonces.
		f, err := os.Open(it.path)
		if err != nil {
			panic(http.ErrAbortHandler)
		}
		st, err := f.Stat()
		ok := err == nil && !tagChanged(fileTag(it.size, it.mod), st.Size(), st.ModTime()) &&
			p.streamBlocks(w, f, 0, it.size, maxChunk, t, (*bp)[:256<<10])
		f.Close()
		if !ok {
			panic(http.ErrAbortHandler)
		}
	}
}

func (p *PublicServer) handleFin(w http.ResponseWriter, r *http.Request) {
	sh := p.app.shares.Get(r.PathValue("id"))
	tid := r.URL.Query().Get("t")
	if sh == nil || tid == "" {
		w.WriteHeader(204)
		return
	}
	ip, _ := clientInfo(r)
	p.app.tracker.Finish("c|" + ip + "|" + tid)
	w.WriteHeader(204)
}

// handleZip genera un ZIP sin compresión al vuelo con Content-Length exacto. Con «f», solo
// de esos archivos.
func (p *PublicServer) handleZip(w http.ResponseWriter, r *http.Request) {
	if sh := p.app.shares.Get(r.PathValue("id")); sh != nil && !p.puede(w, r, sh) {
		return
	}
	sh, live, _ := p.live(r.PathValue("id"))
	if sh == nil {
		http.Error(w, "este envío ya no existe", http.StatusGone)
		return
	}
	idx, err := leePartes(r.URL.Query().Get("f"), len(live))
	if err != nil {
		http.Error(w, "lista no válida", 400)
		return
	}
	parte := 0
	if idx != nil {
		parte = parteDe(sh, len(idx))
		some := make([]liveFile, len(idx))
		for k, i := range idx {
			some[k] = live[i]
		}
		live = some
	}
	files := present(live)
	if len(files) == 0 {
		p.serveGone(w, r)
		return
	}
	entries, size := zipLayout(files)
	ip, via := clientInfo(r)
	key := fmt.Sprintf("z|%s|%s|%d", ip, sh.ID, time.Now().UnixNano())
	pid, who := p.who(r, sh)
	t := p.app.tracker.Get(key, func() *Transfer {
		return &Transfer{ShareID: sh.ID, Label: sh.Name + ".zip", Via: via, IP: ip, Total: size, Dir: "out", Who: who, PID: pid, Room: sh.RoomID, Parte: parte}
	})
	t.Begin()
	defer t.End()

	h := w.Header()
	h.Set("Content-Type", "application/zip")
	h.Set("Content-Length", strconv.FormatInt(size, 10))
	h.Set("Content-Disposition", contentDisposition(sh.Name+".zip"))
	h.Set("Cache-Control", "no-store, no-transform")
	w.WriteHeader(200)
	if r.Method == http.MethodHead {
		return
	}
	bp := copyBufPool.Get().(*[]byte)
	defer copyBufPool.Put(bp)
	writeZip(&countingRW{ResponseWriter: w, t: t, tr: p.app.tracker}, entries, *bp)
}
