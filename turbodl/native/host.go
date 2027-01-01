package main

// Host de Native Messaging ("com.turbodl.native"). Chrome lo arranca cuando la
// extensión llama a chrome.runtime.connectNative y le habla por stdin/stdout con
// mensajes JSON precedidos de su longitud (uint32, little endian).
//
// Órdenes (de la extensión):  hello · start · pause · cancel · setConnections · setLimit ·
//                             open · show · stat · pickFolder · move · trash
// Eventos (a la extensión):   info · progress · notice · status
// Cada orden con reqId recibe {type:"reply", reqId, ok, result | error}.
// La extensión y el motor no se actualizan a la vez: hello dice en «features» lo que este
// sabe hacer, y la extensión no pide lo que falte.
//
// stdout es el canal del protocolo: nada de prints. El log va a AppDir()/native.log.

import (
	"bufio"
	"context"
	"crypto/tls"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log"
	"net"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"
)

type hostMsg struct {
	ReqID int    `json:"reqId,omitempty"`
	Cmd   string `json:"cmd"`
	ID    int64  `json:"id,omitempty"`
	N     int    `json:"n,omitempty"`
	Path  string `json:"path,omitempty"`
	Title string `json:"title,omitempty"`
	Limit int64  `json:"limit,omitempty"` // bytes/s para todas juntas; 0 = sin límite
	Request
}

type job struct {
	d    *Download
	done chan struct{}
}

// features es lo que este motor sabe hacer y los anteriores no.
var features = []string{"limit", "pickFolder", "move", "trash"}

type host struct {
	out    *bufio.Writer
	wmu    sync.Mutex
	mu     sync.Mutex
	jobs   map[int64]*job
	seen   map[string]bool // carpetas ya limpiadas de restos
	moving sync.WaitGroup  // archivos que se están llevando a otra carpeta
}

func runHost() {
	setupLog()
	log.Printf("host iniciado (%s)", version)
	h := &host{out: bufio.NewWriterSize(os.Stdout, 64<<10), jobs: map[int64]*job{}, seen: map[string]bool{}}
	in := bufio.NewReaderSize(os.Stdin, 64<<10)
	for {
		var size uint32
		if err := binary.Read(in, binary.LittleEndian, &size); err != nil {
			break // Chrome cerró el puerto
		}
		if size > 64<<20 {
			log.Printf("mensaje demasiado grande: %d", size)
			break
		}
		raw := make([]byte, size)
		if _, err := io.ReadFull(in, raw); err != nil {
			break
		}
		var m hostMsg
		if err := json.Unmarshal(raw, &m); err != nil {
			log.Printf("JSON no válido: %v", err)
			continue
		}
		switch m.Cmd {
		case "setLimit": // por orden: la descarga que venga detrás ya sale con el límite
			h.handle(m)
		case "move":
			h.moving.Add(1)
			go func() {
				defer h.moving.Done()
				h.handle(m)
			}()
		default:
			go h.handle(m)
		}
	}
	// Sin extensión al otro lado: pausar todo guardando el estado para reanudar luego.
	log.Printf("puerto cerrado: pausando %d descarga(s)", len(h.jobs))
	h.mu.Lock()
	jobs := make([]*job, 0, len(h.jobs))
	for _, j := range h.jobs {
		j.d.Pause()
		jobs = append(jobs, j)
	}
	h.mu.Unlock()
	for _, j := range jobs {
		select {
		case <-j.done:
		case <-time.After(10 * time.Second):
		}
	}
	h.moving.Wait() // no dejar un archivo a medio copiar porque se cierre Chrome
}

func (h *host) send(v any) {
	raw, err := json.Marshal(v)
	if err != nil {
		return
	}
	h.wmu.Lock()
	defer h.wmu.Unlock()
	binary.Write(h.out, binary.LittleEndian, uint32(len(raw)))
	h.out.Write(raw)
	h.out.Flush()
}

func (h *host) reply(m hostMsg, result any, err error) {
	if m.ReqID == 0 {
		return
	}
	if err != nil {
		h.send(map[string]any{"type": "reply", "reqId": m.ReqID, "ok": false, "error": err.Error()})
		return
	}
	h.send(map[string]any{"type": "reply", "reqId": m.ReqID, "ok": true, "result": result})
}

func (h *host) handle(m hostMsg) {
	// Un mensaje raro no debe tirar el proceso (y con él todas las descargas).
	defer func() {
		if r := recover(); r != nil {
			log.Printf("error interno con %q: %v", m.Cmd, r)
			h.reply(m, nil, fmt.Errorf("error interno"))
		}
	}()
	switch m.Cmd {
	case "hello":
		h.reply(m, map[string]any{
			"version": version, "downloadsDir": DownloadsDir(),
			"maxConnections": MaxConnections, "defaultConnections": DefaultConnections,
			"features": features,
		}, nil)
	case "start":
		h.reply(m, nil, h.start(m))
	case "pause":
		h.stop(m.ID, false)
		h.reply(m, nil, nil)
	case "cancel":
		if !h.stop(m.ID, true) && isPartPath(m.PartPath) {
			removePart(m.PartPath)
		}
		h.reply(m, nil, nil)
	case "setConnections":
		h.mu.Lock()
		for id, j := range h.jobs {
			if m.ID == 0 || id == m.ID {
				j.d.SetConnections(m.N)
			}
		}
		h.mu.Unlock()
		h.reply(m, nil, nil)
	case "setLimit":
		speedLimit.set(m.Limit)
		h.mu.Lock()
		for _, j := range h.jobs {
			j.d.limitChanged()
		}
		h.mu.Unlock()
		h.reply(m, nil, nil)
	case "pickFolder":
		dir, err := pickFolder(m.Title, m.Path)
		h.reply(m, map[string]any{"path": dir}, err)
	case "move":
		p, err := moveTo(m.Path, m.Dir)
		h.reply(m, map[string]any{"path": p}, err)
	case "trash":
		h.reply(m, nil, trashFile(m.Path))
	case "open":
		h.reply(m, nil, openPath(m.Path))
	case "show":
		h.reply(m, nil, showInFolder(m.Path))
	case "stat":
		fi, err := os.Stat(m.Path)
		h.reply(m, map[string]any{"exists": err == nil, "size": sizeOf(fi)}, nil)
	case "aspecto": // los colores elegidos en TurboSETUP
		a, err := aspectoDe("turbodl")
		h.reply(m, a.css(), err)
	case "ping":
		h.reply(m, "pong", nil)
	default:
		h.reply(m, nil, fmt.Errorf("orden desconocida: %s", m.Cmd))
	}
}

// redact quita la query de una URL para el log: suele llevar tokens de descarga.
func redact(raw string) string {
	if i := strings.IndexAny(raw, "?#"); i >= 0 {
		return raw[:i] + "?…"
	}
	return raw
}

func sizeOf(fi os.FileInfo) int64 {
	if fi == nil {
		return 0
	}
	return fi.Size()
}

func (h *host) start(m hostMsg) error {
	h.mu.Lock()
	if _, ok := h.jobs[m.ID]; ok {
		h.mu.Unlock()
		return nil // ya está en marcha: la orden es idempotente
	}
	if !filepath.IsAbs(m.Dir) {
		m.Dir = DownloadsDir()
	}
	if !h.seen[m.Dir] {
		h.seen[m.Dir] = true
		go cleanOrphans(m.Dir)
	}
	d := NewDownload(m.Request)
	id := m.ID
	d.Logf = func(format string, args ...any) { log.Printf("[%d] "+format, append([]any{id}, args...)...) }
	d.OnInfo = func(i Info) { h.send(map[string]any{"type": "info", "id": id, "info": i}) }
	d.OnNotice = func(s string) {
		log.Printf("[%d] aviso: %s", id, s)
		h.send(map[string]any{"type": "notice", "id": id, "message": s})
	}
	d.OnProgress = func(p Progress) {
		h.send(map[string]any{"type": "progress", "id": id, "progress": p})
	}
	j := &job{d: d, done: make(chan struct{})}
	h.jobs[id] = j
	h.mu.Unlock()

	log.Printf("[%d] inicio %s (%d conexiones)", id, redact(m.URL), d.Req.Connections)
	h.send(map[string]any{"type": "status", "id": id, "status": "downloading"})
	go func() {
		defer close(j.done)
		path, err := d.Run(context.Background())
		h.mu.Lock()
		delete(h.jobs, id)
		h.mu.Unlock()
		switch {
		case err == nil:
			log.Printf("[%d] terminada: %s", id, path)
			fi, _ := os.Stat(path)
			h.send(map[string]any{"type": "status", "id": id, "status": "done", "path": path, "size": sizeOf(fi)})
		case errors.Is(err, ErrPaused):
			log.Printf("[%d] pausada", id)
			h.send(map[string]any{"type": "status", "id": id, "status": "paused"})
		case errors.Is(err, ErrCanceled):
			log.Printf("[%d] cancelada", id)
			h.send(map[string]any{"type": "status", "id": id, "status": "cancelled"})
		default:
			log.Printf("[%d] error: %s", id, logText(err))
			msg := map[string]any{"type": "status", "id": id, "status": "error", "error": errorText(err)}
			var he *HTTPError
			if errors.As(err, &he) {
				msg["httpStatus"] = he.Status // la extensión decide si pasarla a Chrome
			}
			if netFailure(err) {
				msg["net"] = true // la extensión la sigue sola cuando vuelva Internet
			}
			h.send(msg)
		}
	}()
	return nil
}

// stop pausa o cancela y espera a que termine (con tope). false si no existía.
func (h *host) stop(id int64, cancel bool) bool {
	h.mu.Lock()
	j, ok := h.jobs[id]
	h.mu.Unlock()
	if !ok {
		return false
	}
	if cancel {
		j.d.Cancel()
	} else {
		j.d.Pause()
	}
	select {
	case <-j.done:
	case <-time.After(10 * time.Second):
	}
	return true
}

// logText es el error para el registro, sin la query del enlace.
func logText(err error) string {
	var ue *url.Error
	if errors.As(err, &ue) {
		return fmt.Sprintf("%s %s: %v", ue.Op, redact(ue.URL), ue.Err)
	}
	return err.Error()
}

// netFailure: ha fallado la conexión, no el servidor ni el disco. Se arregla volviendo a
// probar.
func netFailure(err error) bool {
	var (
		he  *HTTPError
		ce  *tls.CertificateVerificationError
		dns *net.DNSError
		op  *net.OpError
		ne  net.Error
	)
	switch {
	case errors.As(err, &he), errors.As(err, &ce), diskFull(err):
		return false
	case errors.As(err, &dns), errors.As(err, &op), errors.Is(err, errStall), errors.Is(err, errShort),
		errors.Is(err, io.EOF), errors.Is(err, io.ErrUnexpectedEOF):
		return true
	}
	return errors.As(err, &ne) && ne.Timeout()
}

// errorText traduce los errores a algo entendible en el gestor. El texto original no se
// enseña nunca: viene en inglés y con el enlace entero, que puede llevar una clave.
func errorText(err error) string {
	const saved = "Lo descargado está guardado: pulsa Reintentar."
	var (
		he  *HTTPError
		dns *net.DNSError
		ne  net.Error
		ce  *tls.CertificateVerificationError
		ue  *url.Error
		op  *net.OpError
		pe  *fs.PathError
		le  *os.LinkError
	)
	switch {
	case diskFull(err):
		return "No queda sitio en el disco. Libera espacio y pulsa Reintentar."
	case errors.As(err, &he):
		switch he.Status {
		case 401, 403:
			return fmt.Sprintf("El servidor denegó el acceso (%d). Puede que el enlace haya caducado o haga falta iniciar sesión.", he.Status)
		case 404, 410:
			return fmt.Sprintf("El archivo ya no existe en el servidor (%d).", he.Status)
		case 429, 503:
			return fmt.Sprintf("El servidor está saturado y pide esperar (%d). Pulsa Reintentar dentro de un rato.", he.Status)
		}
		return fmt.Sprintf("El servidor respondió %d.", he.Status)
	case errors.As(err, &dns):
		return "No se encuentra el servidor. Comprueba Internet y pulsa Reintentar."
	case errors.As(err, &ne) && ne.Timeout():
		return "El servidor no responde. Puede que haya bloqueado tu IP un rato por abrir demasiadas conexiones: el progreso está guardado, reanuda en unos minutos (o baja las conexiones)."
	case errors.As(err, &ce):
		return "El certificado de esa web no es válido, así que no es seguro descargar de ella."
	case errors.Is(err, errStall):
		return "El servidor ha dejado de mandar datos. " + saved
	case errors.Is(err, io.EOF), errors.Is(err, io.ErrUnexpectedEOF), errors.Is(err, errShort):
		return "El servidor ha cortado la conexión. " + saved
	case errors.As(err, &ue), errors.As(err, &op):
		return "No hay conexión con el servidor. Comprueba Internet y pulsa Reintentar."
	case errors.Is(err, fs.ErrPermission):
		return "Windows no deja guardar en esa carpeta. Comprueba la carpeta de descargas y pulsa Reintentar."
	case errors.As(err, &pe), errors.As(err, &le):
		return "No se ha podido guardar el archivo en el disco. Comprueba la carpeta de descargas y pulsa Reintentar."
	}
	s := strings.TrimSuffix(err.Error(), ".") // los del motor, que ya están en español
	if r, n := utf8.DecodeRuneInString(s); n > 0 {
		s = string(unicode.ToUpper(r)) + s[n:]
	}
	return s + "."
}

func setupLog() {
	dir := AppDir()
	os.MkdirAll(dir, 0o755)
	p := filepath.Join(dir, "native.log")
	if fi, err := os.Stat(p); err == nil && fi.Size() > 2<<20 {
		os.Rename(p, p+".old")
	}
	f, err := os.OpenFile(p, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o644)
	if err != nil {
		log.SetOutput(io.Discard)
		return
	}
	log.SetOutput(f)
}
