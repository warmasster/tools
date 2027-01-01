package main

// «Pasar al móvil» y «Recibir del móvil»: un servidor que solo vive mientras la ventana
// está abierta, accesible desde internet por Cloudflare (HTTPS, funciona siempre) y,
// si el router deja, directo por la IP pública con el puerto abierto por UPnP. Al cerrar
// la ventana se apaga todo y se libera el puerto del router.

import (
	"crypto/rand"
	"crypto/subtle"
	"embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"mime"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"golang.org/x/sys/windows"

	"rsc.io/qr"
)

//go:embed web
var webFS embed.FS

type ShareFile struct {
	Path    string `json:"-"`
	Rel     string `json:"name"`
	Size    int64  `json:"size"`
	ModTime int64  `json:"-"`
}

// qrDownload es una descarga desde el móvil. Si el navegador la retoma (petición con
// Range) o la página pregunta por ella, se identifica por el id que pone la página.
type qrDownload struct {
	ID     string  `json:"id"`
	Name   string  `json:"name"`
	Bytes  int64   `json:"bytes"` // hasta dónde ha llegado (incluye lo de peticiones anteriores)
	Total  int64   `json:"total"`
	Done   bool    `json:"done"`
	Speed  float64 `json:"speed"`
	Active int     `json:"active"` // conexiones enviando ahora mismo
	Failed bool    `json:"failed"` // se cortó sin terminar
	start  time.Time
	sent   int64 // bytes de esta racha (para la velocidad)
}

// qrUpload es un archivo que llega del móvil. El avance va en atómicos para que la
// ventana pueda leerlo en cualquier momento sin esperar a que termine un trozo.
type qrUpload struct {
	ID      string
	Name    string
	Size    int64
	key     string // nombre|tamaño|fecha que manda el móvil, para reanudar tras recargar
	client  string // pestaña del móvil que la está subiendo
	part    string
	got     atomic.Int64
	done    atomic.Bool
	lastAct atomic.Int64 // último trozo recibido (unix ms)
	final   atomic.Value // string
	wmu     sync.Mutex   // un trozo a la vez
}

func (u *qrUpload) finalPath() string {
	if v, ok := u.final.Load().(string); ok {
		return v
	}
	return ""
}

type qrSession struct {
	mode   string // send | receive
	token  string
	nonce  string
	name   string
	files  []ShareFile
	total  int64
	dest   string
	ln     net.Listener
	srv    *http.Server
	port   int
	tunnel *Tunnel
	direct *Direct

	mu        sync.Mutex
	downloads []*qrDownload
	uploads   map[string]*qrUpload
	upOrder   []*qrUpload
	texts     []qrText
	visits    int
	onChange  func()
	notify    chan struct{}
	quit      chan struct{}
	finMu     sync.Mutex // los nombres finales se eligen de uno en uno
}

func randHex(n int) string {
	b := make([]byte, n)
	rand.Read(b)
	return hex.EncodeToString(b)
}

// uniqueNames da nombres sin repetir: el segundo «nota.txt» es «nota (2).txt».
func uniqueNames() func(string) string {
	used := map[string]bool{}
	return func(rel string) string {
		out, ext := rel, filepath.Ext(rel)
		for n := 2; used[strings.ToLower(out)]; n++ {
			out = fmt.Sprintf("%s (%d)%s", strings.TrimSuffix(rel, ext), n, ext)
		}
		used[strings.ToLower(out)] = true
		return out
	}
}

// collectFiles recorre archivos y carpetas (las carpetas conservan su estructura).
func collectFiles(paths []string) ([]ShareFile, int64) {
	var files []ShareFile
	var total int64
	uniq := uniqueNames()
	for _, p := range paths {
		st, err := os.Stat(p)
		if err != nil {
			continue
		}
		if !st.IsDir() {
			files = append(files, ShareFile{Path: p, Rel: uniq(st.Name()), Size: st.Size(), ModTime: st.ModTime().Unix()})
			total += st.Size()
			continue
		}
		root := uniq(filepath.Base(p))
		filepath.WalkDir(p, func(fp string, d fs.DirEntry, err error) error {
			if err != nil {
				if d != nil && d.IsDir() {
					return fs.SkipDir
				}
				return nil
			}
			if !d.Type().IsRegular() {
				return nil
			}
			info, err := d.Info()
			if err != nil {
				return nil
			}
			rel, _ := filepath.Rel(p, fp)
			files = append(files, ShareFile{Path: fp, Rel: root + "/" + filepath.ToSlash(rel), Size: info.Size(), ModTime: info.ModTime().Unix()})
			total += info.Size()
			return nil
		})
	}
	return files, total
}

func newQRSession(mode string, paths []string, dest string, onChange func()) (*qrSession, error) {
	s := &qrSession{mode: mode, token: randHex(12), nonce: randHex(16), dest: dest, uploads: map[string]*qrUpload{}, onChange: onChange,
		notify: make(chan struct{}, 1), quit: make(chan struct{})}
	go s.notifier()
	if mode == "send" {
		if !s.setFiles(paths) {
			close(s.quit)
			return nil, errors.New("No hay nada que enviar (¿carpeta vacía?)")
		}
	} else {
		s.name = filepath.Base(dest)
	}
	// Puerto fijo si se puede (el router lo recuerda mejor), si no, cualquiera.
	var err error
	host := ""
	local := qrNoNetwork || enPruebas()
	if testMode || local {
		host = "127.0.0.1" // en pruebas, sin aviso del firewall
	}
	for port := 47832; port < 47842; port++ {
		s.ln, err = net.Listen("tcp", fmt.Sprintf("%s:%d", host, port))
		if err == nil {
			break
		}
	}
	if s.ln == nil {
		s.ln, err = net.Listen("tcp", host+":0")
		if err != nil {
			return nil, errors.New("No se pudo abrir ningún puerto en este PC")
		}
	}
	s.port = s.ln.Addr().(*net.TCPAddr).Port
	mux := http.NewServeMux()
	mux.HandleFunc("GET /ping", func(w http.ResponseWriter, r *http.Request) { io.WriteString(w, s.nonce) })
	mux.HandleFunc("GET /q/{tok}", s.guard(s.handlePage))
	mux.HandleFunc("GET /q/{tok}/", s.guard(s.handlePage))
	mux.HandleFunc("GET /q/{tok}/info", s.guard(s.handleInfo))
	mux.HandleFunc("GET /q/{tok}/f/{i}", s.guard(s.handleFile))
	mux.HandleFunc("HEAD /q/{tok}/f/{i}", s.guard(s.handleFile))
	mux.HandleFunc("GET /q/{tok}/zip", s.guard(s.handleZip))
	mux.HandleFunc("GET /q/{tok}/dl/{id}", s.guard(s.handleDownload))
	mux.HandleFunc("POST /q/{tok}/up", s.guard(s.handleUpStart))
	mux.HandleFunc("PUT /q/{tok}/up/{id}", s.guard(s.handleUpChunk))
	mux.HandleFunc("GET /q/{tok}/t", s.guard(s.handleTextOut))
	mux.HandleFunc("POST /q/{tok}/t", s.guard(s.handleTextIn))
	mux.HandleFunc("GET /q/{tok}/a/{file}", s.guard(s.handleAsset))
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.WriteHeader(404)
		io.WriteString(w, expiredPage)
	})
	s.srv = &http.Server{Handler: mux, ReadHeaderTimeout: 20 * time.Second, IdleTimeout: 2 * time.Minute}
	go s.srv.Serve(s.ln)

	s.tunnel = newTunnel(cacheDir(), s.nonce, s.changed)
	s.direct = newDirect(s.nonce, s.changed)
	if !local {
		go s.tunnel.Start(s.port, "", "")
		go s.direct.Start(s.port, true, false)
	}
	return s, nil
}

// setFiles pone (o cambia) lo que se manda. Con el menú clásico Windows avisa de los
// archivos de uno en uno: los que llegan con el enlace ya hecho se añaden y el código es
// el mismo. false si no hay nada que mandar.
func (s *qrSession) setFiles(paths []string) bool {
	files, total := collectFiles(paths)
	if len(files) == 0 {
		return false
	}
	name := filepath.Base(paths[0])
	if len(paths) > 1 {
		name = fmt.Sprintf("%d archivos", len(files))
	}
	s.mu.Lock()
	s.files, s.total, s.name = files, total, name
	s.mu.Unlock()
	s.changed()
	return true
}

// shared devuelve lo que se manda ahora mismo.
func (s *qrSession) shared() (files []ShareFile, total int64, name string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.files, s.total, s.name
}

// active dice si el móvil está bajando o subiendo algo en este momento.
func (s *qrSession) active() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, d := range s.downloads {
		if !d.Done && !d.Failed {
			return true
		}
	}
	for _, u := range s.upOrder {
		if !u.done.Load() && time.Since(time.UnixMilli(u.lastAct.Load())) < 30*time.Second {
			return true
		}
	}
	return false
}

const expiredPage = `<!doctype html><meta name=viewport content="width=device-width,initial-scale=1"><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#101216;color:#eef0f3;font:16px system-ui;text-align:center"><div><div style="font-size:44px">⏳</div><h2>Este enlace ya no funciona</h2><p style="color:#b3b8c2">Se cerró la ventana en el PC. Pide un QR nuevo.</p></div>`

// qrNoNetwork deja el servidor solo en local, sin túnel ni UPnP (para las pruebas). Con
// TURBOQA puesto pasa lo mismo.
var qrNoNetwork = false

var loggedCF atomic.Bool // modo prueba: apuntar el enlace una vez

// changed avisa de que hay algo nuevo que pintar. Nunca bloquea: los avisos se juntan
// y los entrega notifier, así que se puede llamar desde cualquier sitio y con
// cualquier cerrojo cogido.
func (s *qrSession) changed() {
	select {
	case s.notify <- struct{}{}:
	default:
	}
}

func (s *qrSession) notifier() {
	for {
		select {
		case <-s.quit:
			return
		case <-s.notify:
		}
		if s.onChange != nil {
			s.onChange()
		}
		select { // como mucho unas 8 veces por segundo
		case <-s.quit:
			return
		case <-time.After(120 * time.Millisecond):
		}
	}
}

func (s *qrSession) guard(h http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if subtle.ConstantTimeCompare([]byte(r.PathValue("tok")), []byte(s.token)) != 1 {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.WriteHeader(404)
			io.WriteString(w, expiredPage)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Robots-Tag", "noindex")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "no-referrer")
		h(w, r)
	}
}

func (s *qrSession) stop() {
	var wg sync.WaitGroup
	wg.Add(2)
	go func() { defer wg.Done(); s.direct.Stop() }() // quita el puerto del router
	go func() { defer wg.Done(); s.tunnel.Stop() }()
	s.srv.Close()
	wg.Wait()
	close(s.quit)
	s.mu.Lock()
	ups := append([]*qrUpload(nil), s.upOrder...)
	s.mu.Unlock()
	for _, u := range ups {
		if !u.done.Load() && u.part != "" {
			u.wmu.Lock() // que acabe el trozo que tuviera a medias
			os.Remove(u.part)
			u.wmu.Unlock()
		}
	}
}

// ---------- páginas ----------

func (s *qrSession) handlePage(w http.ResponseWriter, r *http.Request) {
	if !strings.HasSuffix(r.URL.Path, "/") {
		http.Redirect(w, r, r.URL.Path+"/", http.StatusFound)
		return
	}
	b, _ := webFS.ReadFile("web/phone.html")
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Write(b)
	s.mu.Lock()
	s.visits++
	s.mu.Unlock()
	s.changed()
}

func (s *qrSession) handleAsset(w http.ResponseWriter, r *http.Request) {
	name := r.PathValue("file")
	b, err := webFS.ReadFile("web/" + filepath.Base(name))
	if err != nil {
		http.NotFound(w, r)
		return
	}
	if ct := mime.TypeByExtension(filepath.Ext(name)); ct != "" {
		w.Header().Set("Content-Type", ct)
	}
	w.Write(b)
}

func (s *qrSession) handleInfo(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	host, _ := os.Hostname()
	files, total, name := s.shared()
	json.NewEncoder(w).Encode(map[string]any{
		"mode": s.mode, "name": name, "files": files, "total": total, "pc": host,
		"zip": len(files) > 1,
	})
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

// cleanID deja solo letras y números (el id lo inventa la página del móvil).
func cleanID(id string) string {
	if len(id) > 40 {
		id = id[:40]
	}
	for _, c := range id {
		if !(c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9') {
			return ""
		}
	}
	return id
}

// track empieza (o retoma) una descarga. offset es desde dónde se envía esta vez.
func (s *qrSession) track(id, name string, total, offset int64) *qrDownload {
	s.mu.Lock()
	var d *qrDownload
	if id != "" {
		for _, x := range s.downloads {
			if x.ID == id {
				d = x
				break
			}
		}
	}
	if d == nil {
		d = &qrDownload{ID: id, Name: name, Total: total}
		s.downloads = append(s.downloads, d)
		if len(s.downloads) > 40 {
			s.downloads = s.downloads[len(s.downloads)-40:]
		}
	}
	d.Bytes, d.Done, d.Failed = offset, false, false
	d.Active++
	d.start, d.sent = time.Now(), 0
	s.mu.Unlock()
	s.changed()
	return d
}

// untrack cierra una petición de la descarga.
func (s *qrSession) untrack(d *qrDownload) {
	s.mu.Lock()
	d.Active--
	d.Done = d.Bytes >= d.Total
	d.Failed = !d.Done && d.Active == 0
	s.mu.Unlock()
	s.changed()
}

func (s *qrSession) download(id string) (qrDownload, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, d := range s.downloads {
		if d.ID == id {
			return *d, true
		}
	}
	return qrDownload{}, false
}

// handleDownload le dice a la página del móvil cómo va su descarga.
func (s *qrSession) handleDownload(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	d, ok := s.download(cleanID(r.PathValue("id")))
	if !ok {
		json.NewEncoder(w).Encode(map[string]any{"started": false})
		return
	}
	json.NewEncoder(w).Encode(map[string]any{"started": true, "bytes": d.Bytes, "total": d.Total, "done": d.Done,
		"speed": d.Speed, "active": d.Active, "failed": d.Failed})
}

type progressWriter struct {
	w io.Writer
	d *qrDownload
	s *qrSession
}

func (p *progressWriter) Write(b []byte) (int, error) {
	n, err := p.w.Write(b)
	p.s.mu.Lock()
	p.d.Bytes += int64(n)
	p.d.sent += int64(n)
	if el := time.Since(p.d.start).Seconds(); el > 0.3 {
		p.d.Speed = float64(p.d.sent) / el
	}
	p.s.mu.Unlock()
	p.s.changed()
	return n, err
}

// rangeStart lee desde qué byte pide el navegador («Range: bytes=N-»).
func rangeStart(r *http.Request) int64 {
	v := r.Header.Get("Range")
	if !strings.HasPrefix(v, "bytes=") {
		return 0
	}
	v = strings.TrimPrefix(v, "bytes=")
	if i := strings.IndexAny(v, "-,"); i > 0 {
		if n, err := strconv.ParseInt(v[:i], 10, 64); err == nil {
			return n
		}
	}
	return 0
}

func (s *qrSession) handleFile(w http.ResponseWriter, r *http.Request) {
	files, _, _ := s.shared()
	i, err := strconv.Atoi(r.PathValue("i"))
	if err != nil || i < 0 || i >= len(files) {
		http.NotFound(w, r)
		return
	}
	f := files[i]
	fh, err := os.Open(f.Path)
	if err != nil {
		http.Error(w, "El archivo ya no está en el PC", http.StatusGone)
		return
	}
	defer fh.Close()
	w.Header().Set("Content-Disposition", contentDisposition(filepath.Base(f.Rel)))
	if ct := mime.TypeByExtension(filepath.Ext(f.Rel)); ct != "" {
		w.Header().Set("Content-Type", ct)
	} else {
		w.Header().Set("Content-Type", "application/octet-stream")
	}
	if r.Method == http.MethodHead {
		http.ServeContent(w, r, "", time.Unix(f.ModTime, 0), fh)
		return
	}
	d := s.track(cleanID(r.URL.Query().Get("d")), filepath.Base(f.Rel), f.Size, rangeStart(r))
	pw := &rangeTracker{ResponseWriter: w, pw: &progressWriter{w: w, d: d, s: s}}
	http.ServeContent(pw, r, "", time.Unix(f.ModTime, 0), fh)
	s.untrack(d)
}

// rangeTracker cuenta los bytes que realmente salen hacia el móvil.
type rangeTracker struct {
	http.ResponseWriter
	pw *progressWriter
}

func (t *rangeTracker) Write(b []byte) (int, error) { return t.pw.Write(b) }

func (s *qrSession) handleZip(w http.ResponseWriter, r *http.Request) {
	files, _, name := s.shared()
	entries, size := zipLayout(files)
	name = strings.TrimSuffix(name, filepath.Ext(name)) + ".zip"
	h := w.Header()
	h.Set("Content-Type", "application/zip")
	h.Set("Content-Length", strconv.FormatInt(size, 10))
	h.Set("Content-Disposition", contentDisposition(name))
	w.WriteHeader(200)
	d := s.track(cleanID(r.URL.Query().Get("d")), name, size, 0)
	buf := make([]byte, 1<<20)
	writeZip(&progressWriter{w: w, d: d, s: s}, entries, buf)
	s.untrack(d)
}

// ---------- subidas desde el móvil ----------

func cleanFileName(n string) string {
	n = filepath.Base(strings.ReplaceAll(n, "\\", "/"))
	n = strings.Map(func(r rune) rune {
		if invisibleMark(r) {
			return -1
		}
		if r < 32 || strings.ContainsRune(`<>:"/\|?*`, r) {
			return '_'
		}
		return r
	}, n)
	n = strings.Trim(n, " .")
	if n == "" {
		n = "archivo"
	}
	if reservedWinName(n) {
		n = "_" + n
	}
	if len([]rune(n)) > 180 {
		n = string([]rune(n)[:180])
	}
	return n
}

func uniquePath(dir, name string) string {
	p := filepath.Join(dir, name)
	if _, err := os.Stat(p); os.IsNotExist(err) {
		return p
	}
	ext := filepath.Ext(name)
	base := strings.TrimSuffix(name, ext)
	for i := 2; i < 10000; i++ {
		p = filepath.Join(dir, fmt.Sprintf("%s (%d)%s", base, i, ext))
		if _, err := os.Stat(p); os.IsNotExist(err) {
			return p
		}
	}
	// Nunca debería llegar aquí; mejor un nombre raro que un bucle sin fin.
	return filepath.Join(dir, fmt.Sprintf("%s (%d)%s", base, time.Now().UnixNano(), ext))
}

func (s *qrSession) handleUpStart(w http.ResponseWriter, r *http.Request) {
	if s.mode != "receive" {
		http.Error(w, "no", http.StatusForbidden)
		return
	}
	var req struct {
		Name   string `json:"name"`
		Size   int64  `json:"size"`
		Key    string `json:"key"`
		Client string `json:"client"`
	}
	if json.NewDecoder(io.LimitReader(r.Body, 8192)).Decode(&req) != nil || req.Size < 0 {
		http.Error(w, "petición incorrecta", 400)
		return
	}
	w.Header().Set("Content-Type", "application/json")

	// ¿Se quedó a medias porque el móvil recargó la página? Se sigue por donde iba.
	if req.Key != "" {
		now := time.Now().UnixMilli()
		s.mu.Lock()
		for _, u := range s.upOrder {
			if u.key == req.Key && !u.done.Load() && u.client != req.Client && now-u.lastAct.Load() > 2000 {
				u.client = req.Client
				s.mu.Unlock()
				json.NewEncoder(w).Encode(map[string]any{"id": u.ID, "got": u.got.Load()})
				return
			}
		}
		s.mu.Unlock()
	}

	// Topes: quien tenga el enlace no puede llenar la carpeta de archivos a medias
	// (la página del móvil sube de 2 en 2) ni la ventana de miles de filas.
	s.mu.Lock()
	pending := 0
	for _, u := range s.upOrder {
		if !u.done.Load() {
			pending++
		}
	}
	full := pending >= maxPendingUploads || len(s.upOrder) >= maxUploads
	s.mu.Unlock()
	if full {
		w.WriteHeader(429)
		json.NewEncoder(w).Encode(map[string]string{"error": "Demasiados archivos a la vez en esta sesión: espera a que terminen o abre «Recibir del móvil» otra vez"})
		return
	}
	if free := freeSpace(s.dest); free >= 0 && req.Size > free-(64<<20) {
		w.WriteHeader(507)
		json.NewEncoder(w).Encode(map[string]string{"error": "No hay espacio suficiente en el PC"})
		return
	}
	u := &qrUpload{ID: randHex(8), Name: cleanFileName(req.Name), Size: req.Size, key: req.Key, client: req.Client}
	u.part = filepath.Join(s.dest, "."+u.ID+".turbomenu-part")
	f, err := os.Create(u.part)
	if err != nil {
		w.WriteHeader(500)
		json.NewEncoder(w).Encode(map[string]string{"error": "No se puede guardar en esa carpeta del PC"})
		return
	}
	f.Close()
	setHidden(u.part, true)
	u.lastAct.Store(time.Now().UnixMilli())
	s.mu.Lock()
	s.uploads[u.ID] = u
	s.upOrder = append(s.upOrder, u)
	s.mu.Unlock()
	if req.Size == 0 {
		u.wmu.Lock()
		s.finishUpload(u)
		u.wmu.Unlock()
	}
	s.changed()
	json.NewEncoder(w).Encode(map[string]any{"id": u.ID, "got": u.got.Load(), "done": u.done.Load()})
}

const maxChunk = 32 << 20

// Archivos de una misma sesión de «Recibir del móvil»: a medias a la vez, y en total.
const (
	maxPendingUploads = 64
	maxUploads        = 50000
)

func (s *qrSession) handleUpChunk(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	u := s.uploads[r.PathValue("id")]
	s.mu.Unlock()
	w.Header().Set("Content-Type", "application/json")
	if u == nil {
		w.WriteHeader(404)
		json.NewEncoder(w).Encode(map[string]string{"error": "subida desconocida"})
		return
	}
	off, err := strconv.ParseInt(r.URL.Query().Get("off"), 10, 64)
	if err != nil || off < 0 {
		w.WriteHeader(400)
		json.NewEncoder(w).Encode(map[string]string{"error": "posición incorrecta"})
		return
	}
	reply := func(code int) {
		if code != 200 {
			w.WriteHeader(code)
		}
		json.NewEncoder(w).Encode(map[string]any{"got": u.got.Load(), "done": u.done.Load()})
	}
	// Si otra conexión (una pestaña vieja) sigue escribiendo, se espera un poco a que suelte.
	locked := false
	for i := 0; i < 700 && !locked; i++ {
		if locked = u.wmu.TryLock(); !locked {
			time.Sleep(50 * time.Millisecond)
		}
	}
	if !locked {
		reply(409)
		return
	}
	defer u.wmu.Unlock()
	if u.done.Load() {
		reply(200)
		return
	}
	if off != u.got.Load() {
		reply(409)
		return
	}
	f, err := os.OpenFile(u.part, os.O_WRONLY, 0)
	if err != nil {
		w.WriteHeader(500)
		json.NewEncoder(w).Encode(map[string]string{"error": "No se puede escribir en el PC"})
		return
	}
	if _, err := f.Seek(off, io.SeekStart); err != nil {
		f.Close()
		reply(500)
		return
	}
	rc := http.NewResponseController(w)
	left := min(int64(maxChunk), u.Size-off)
	buf := make([]byte, 256<<10)
	var cerr error
	for left > 0 {
		// Un móvil que se queda sin red no deja la subida bloqueada para siempre.
		rc.SetReadDeadline(time.Now().Add(30 * time.Second))
		n, rerr := r.Body.Read(buf[:min(int64(len(buf)), left)])
		if n > 0 {
			if _, werr := f.Write(buf[:n]); werr != nil {
				cerr = werr
				break
			}
			left -= int64(n)
			u.got.Add(int64(n))
			u.lastAct.Store(time.Now().UnixMilli())
			s.changed()
		}
		if rerr != nil {
			if rerr != io.EOF { // EOF es el final normal del trozo; un corte a mitad da otro error
				cerr = rerr
			}
			break
		}
	}
	f.Close()
	if cerr != nil {
		reply(409) // el móvil reintenta desde lo que de verdad llegó
		return
	}
	if u.got.Load() >= u.Size {
		if err := s.finishUpload(u); err != nil {
			w.WriteHeader(500)
			json.NewEncoder(w).Encode(map[string]string{"error": err.Error()})
			return
		}
	}
	reply(200)
}

// finishUpload le pone al archivo su nombre definitivo (hay que tener u.wmu).
func (s *qrSession) finishUpload(u *qrUpload) error {
	s.finMu.Lock()
	defer s.finMu.Unlock()
	setHidden(u.part, false)
	var err error
	for i := 0; i < 20; i++ { // el antivirus puede tenerlo abierto un momento
		final := uniquePath(s.dest, u.Name)
		if err = moveNoReplace(u.part, final); err == nil {
			markFromInternet(final)
			u.final.Store(final)
			u.done.Store(true)
			notifyCreated(final)
			s.changed()
			return nil
		}
		time.Sleep(150 * time.Millisecond)
	}
	return errors.New("No se pudo guardar el archivo en el PC")
}

func setHidden(p string, hidden bool) {
	ptr, err := windows.UTF16PtrFromString(p)
	if err != nil {
		return
	}
	var attr uint32 = windows.FILE_ATTRIBUTE_NORMAL
	if hidden {
		attr = windows.FILE_ATTRIBUTE_HIDDEN
	}
	windows.SetFileAttributes(ptr, attr)
}

// freeSpace devuelve los bytes libres en la unidad de dir (-1 si no se sabe).
func freeSpace(dir string) int64 {
	ptr, err := windows.UTF16PtrFromString(dir)
	if err != nil {
		return -1
	}
	var free uint64
	if windows.GetDiskFreeSpaceEx(ptr, &free, nil, nil) != nil {
		return -1
	}
	return int64(free)
}

// ---------- estado para la ventana ----------

type QRState struct {
	Mode       string        `json:"mode"`
	Name       string        `json:"name"`
	Count      int           `json:"count"`
	Total      int64         `json:"total"`
	Dest       string        `json:"dest"`
	Cloudflare string        `json:"cloudflare"`
	CFStatus   string        `json:"cfStatus"`
	CFMessage  string        `json:"cfMessage"`
	CFProgress float64       `json:"cfProgress"`
	Direct     string        `json:"direct"`
	DirStatus  string        `json:"dirStatus"`
	DirMessage string        `json:"dirMessage"`
	QRCF       string        `json:"qrCF"`     // SVG
	QRDirect   string        `json:"qrDirect"` // SVG
	Visits     int           `json:"visits"`
	Downloads  []qrDownload  `json:"downloads"`
	Uploads    []qrUploadVew `json:"uploads"`
	Texts      []qrText      `json:"texts"`
}

type qrUploadVew struct {
	Name  string `json:"name"`
	Final string `json:"final"`
	Size  int64  `json:"size"`
	Got   int64  `json:"got"`
	Done  bool   `json:"done"`
}

var qrCache sync.Map

func qrSVG(text string) string {
	if text == "" {
		return ""
	}
	if v, ok := qrCache.Load(text); ok {
		return v.(string)
	}
	c, err := qr.Encode(text, qr.M)
	if err != nil {
		return ""
	}
	n := c.Size
	var b strings.Builder
	fmt.Fprintf(&b, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2 -2 %d %d" shape-rendering="crispEdges"><path fill="currentColor" d="`, n+4, n+4)
	for y := 0; y < n; y++ {
		for x := 0; x < n; x++ {
			if c.Black(x, y) {
				run := 1
				for x+run < n && c.Black(x+run, y) {
					run++
				}
				fmt.Fprintf(&b, "M%d %dh%dv1h-%dz", x, y, run, run)
				x += run - 1
			}
		}
	}
	b.WriteString(`"/></svg>`)
	qrCache.Store(text, b.String())
	return b.String()
}

func (s *qrSession) state() QRState {
	ts := s.tunnel.State()
	ds := s.direct.State()
	files, total, name := s.shared()
	st := QRState{Mode: s.mode, Name: name, Count: len(files), Total: total, Dest: s.dest,
		CFStatus: ts.Status, CFMessage: ts.Message, CFProgress: ts.Progress,
		DirStatus: ds.Status, DirMessage: ds.Message, Texts: s.textsView(), Downloads: []qrDownload{}, Uploads: []qrUploadVew{}}
	path := "/q/" + s.token + "/"
	if ts.Status == "online" && ts.URL != "" {
		st.Cloudflare = ts.URL + path
		st.QRCF = qrSVG(st.Cloudflare)
	}
	if b := s.direct.Base(); b != "" {
		st.Direct = b + path
		st.QRDirect = qrSVG(st.Direct)
	}
	s.mu.Lock()
	st.Visits = len(s.downloads) + s.visits
	for _, d := range s.downloads {
		st.Downloads = append(st.Downloads, *d)
	}
	ups := append([]*qrUpload(nil), s.upOrder...)
	s.mu.Unlock()
	for i := len(ups) - 1; i >= 0; i-- { // lo último que llega, arriba
		u := ups[i]
		st.Uploads = append(st.Uploads, qrUploadVew{Name: u.Name, Final: u.finalPath(), Size: u.Size, Got: u.got.Load(), Done: u.done.Load()})
	}
	return st
}

// ---------- métodos para la interfaz ----------

// StartQR arranca el servidor para pasar los archivos del trabajo actual al móvil
// (mode "send") o para recibir en la carpeta del trabajo (mode "receive").
func (a *App) StartQR(mode string) error {
	a.stopQR()
	gen := a.generacion()
	job := a.currentJob()
	if job == nil || len(job.Paths) == 0 {
		return errors.New("No hay nada seleccionado")
	}
	var s *qrSession
	var err error
	var sess atomic.Pointer[qrSession]
	push := func() {
		a.mu.Lock()
		cur := a.gen
		a.mu.Unlock()
		if q := sess.Load(); q != nil && cur == gen {
			st := q.state()
			a.emit("qr", st)
			if testMode && st.Cloudflare != "" && loggedCF.CompareAndSwap(false, true) {
				appendTestLog("qr " + st.Cloudflare)
			}
		}
	}
	if mode == "receive" {
		dest := job.Paths[0]
		if st, e := os.Stat(dest); e != nil || !st.IsDir() {
			dest = filepath.Dir(dest)
		}
		s, err = newQRSession("receive", nil, dest, push)
	} else {
		s, err = newQRSession("send", job.Paths, "", push)
	}
	if err != nil {
		return err
	}
	sess.Store(s)
	a.mu.Lock()
	old := a.qr
	if a.gen != gen { // la ventana se ha cerrado mientras se preparaba: que no quede abierto
		old = s
	} else {
		a.qr = s
	}
	a.mu.Unlock()
	if old != nil {
		old.stop()
	}
	if old == s {
		return errors.New("Se ha cerrado la ventana")
	}
	if j := a.currentJob(); mode != "receive" && j != nil && len(j.Paths) != len(job.Paths) {
		s.setFiles(j.Paths) // han llegado más mientras se preparaba
	}
	push()
	return nil
}

func (a *App) QRState() *QRState {
	a.mu.Lock()
	s := a.qr
	a.mu.Unlock()
	if s == nil {
		return nil
	}
	st := s.state()
	return &st
}

func (a *App) stopQR() {
	a.mu.Lock()
	s := a.qr
	a.qr = nil
	a.mu.Unlock()
	if s != nil {
		s.stop()
	}
}

func (a *App) StopQR() { a.stopQR() }

func (a *App) currentJob() *Job {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.job == nil {
		return nil
	}
	j := *a.job
	j.Paths = append([]string(nil), a.job.Paths...)
	return &j
}
