package main

import (
	"encoding/json"
	"errors"
	"hash/crc32"
	"io"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
)

// ---------- vistas (lo que se manda a la interfaz y a los navegadores) ----------

type MemberView struct {
	PID    string `json:"pid"`
	Name   string `json:"name"`
	Color  int    `json:"color"`
	Online bool   `json:"online"`
}

type OutView struct {
	ID        string   `json:"id"`
	Name      string   `json:"name"`
	Kind      string   `json:"kind"`
	Count     int      `json:"count"`
	Total     int64    `json:"total"`
	Downloads int      `json:"downloads"`
	Preview   []string `json:"preview,omitempty"`
	Minis     []int    `json:"minis,omitempty"`  // de cuáles se enseña la foto
	Videos    []int    `json:"videos,omitempty"` // cuáles de esos son vídeos
	Gone      bool     `json:"gone,omitempty"`
	Path      string   `json:"path,omitempty"` // solo para la ventana del anfitrión
}

type InView struct {
	ID       string      `json:"id"`
	From     string      `json:"from"`
	Name     string      `json:"name"`
	Kind     string      `json:"kind"`
	Count    int         `json:"count"`
	Total    int64       `json:"total"`
	Received int64       `json:"received"`
	Status   string      `json:"status"`
	Error    string      `json:"error,omitempty"`
	Root     string      `json:"root,omitempty"`
	Files    []offerFile `json:"files,omitempty"`
	By       string      `json:"by,omitempty"` // "host": lo paró quien lo iba a recibir
	// Si no se pidieron todos: cuántos y lo que ocupan.
	Some      int   `json:"some,omitempty"`
	SomeTotal int64 `json:"someTotal,omitempty"`
	Minis     []int `json:"minis,omitempty"`
	Videos    []int `json:"videos,omitempty"`
}

type RoomView struct {
	ID       string             `json:"id"`
	Name     string             `json:"name"`
	HostName string             `json:"hostName"`
	Created  int64              `json:"created"`
	Updated  int64              `json:"updated"`
	Members  []MemberView       `json:"members"`
	Messages []Message          `json:"messages"`
	Out      map[string]OutView `json:"out"`
	In       map[string]InView  `json:"in"`
	Auto     string             `json:"auto"`
	Unread   int                `json:"unread"`
	Typing   []string           `json:"typing"`
	Links    *ShareLinks        `json:"links,omitempty"`
	// Ex: quienes ya no están, para que sus mensajes sigan teniendo nombre.
	Ex []MemberView `json:"ex,omitempty"`
	// Solo para la ventana: cómo se entra (ver accesos.go).
	Clave   bool  `json:"clave,omitempty"`
	Hasta   int64 `json:"hasta,omitempty"`
	Cerrado bool  `json:"cerrado,omitempty"`
	// Older: hay mensajes anteriores que no van en el saludo (se piden con /history).
	Older bool `json:"older,omitempty"`
}

// guestPage: mensajes que recibe un invitado al entrar (y en cada página de
// /history). Un chat guarda hasta 3000 de hasta 4000 letras: mandarlos todos en
// cada saludo eran decenas de MB.
const guestPage = 150

func inView(b *InBundle, guest bool, viewer string) InView {
	v := InView{ID: b.ID, From: b.From, Name: b.Name, Kind: b.Kind, Count: len(b.Files), Total: b.Total,
		Received: b.Received, Status: b.Status, Error: b.Error, By: b.By}
	if b.Status == "accepted" || b.Status == "transferring" || b.Status == "finishing" || b.Status == "done" || b.Status == "failed" {
		if n, total := b.pedido(); n < len(b.Files) {
			v.Some, v.SomeTotal = n, total
		}
	}
	if b.Status == "finishing" {
		v.Status = "transferring"
	}
	if !guest {
		v.Root = b.Root
	} else if b.From == viewer && (b.Status == "offered" || b.Status == "accepted" || b.Status == "transferring" || b.Status == "failed" ||
		b.aceptable() && len(b.Files) <= 2000) { // lo que aún se podría pedir, si no es enorme
		for _, f := range b.Files {
			v.Files = append(v.Files, offerFile{Rel: f.Rel, Size: f.Size})
		}
	}
	return v
}

func (a *App) outView(id string) OutView {
	sh := a.shares.Get(id)
	if sh == nil {
		return OutView{ID: id, Gone: true, Name: "Envío eliminado"}
	}
	v := OutView{ID: sh.ID, Name: sh.Name, Kind: sh.Kind, Count: len(sh.Files), Total: sh.Total, Downloads: sh.Downloads, Minis: a.minisDe(sh)}
	v.Videos = soloVideos(v.Minis, func(i int) string { return sh.Files[i].Rel })
	if sh.Kind == "multi" {
		for i, f := range sh.Files {
			if i >= 4 {
				break
			}
			v.Preview = append(v.Preview, baseName(f.Rel))
		}
	}
	return v
}

// roomView construye la vista de un chat. viewer = pid del invitado ("" para el anfitrión).
func (a *App) roomView(id string, guest bool, viewer string) (RoomView, bool) {
	var v RoomView
	var outIDs []string
	online := a.hub.Online(id)
	conMinis := a.getSettings().Minis
	ok := a.rooms.With(id, func(r *Room) bool {
		v = RoomView{ID: r.ID, Name: r.Name, Created: r.Created, Updated: r.Updated, Auto: r.Auto, Unread: r.Unread,
			Out: map[string]OutView{}, In: map[string]InView{}}
		for _, m := range r.Members {
			v.Members = append(v.Members, MemberView{PID: m.PID, Name: m.Name, Color: m.Color, Online: online[m.PID]})
		}
		list := r.Messages
		if guest && len(list) > guestPage {
			list = list[len(list)-guestPage:]
			v.Older = true
		}
		v.Messages = make([]Message, len(list))
		for i, m := range list {
			v.Messages[i] = *m
			if m.Kind == "out" {
				outIDs = append(outIDs, m.Bundle)
			}
		}
		for _, b := range r.In {
			x := inView(b, guest, viewer)
			if !guest && conMinis {
				x.Minis = a.minis.ofrecidas(b.ID)
				if b.Status == "done" {
					x.Minis = a.minis.recibidas(b)
				}
				x.Videos = soloVideos(x.Minis, func(i int) string { return b.Files[i].Rel })
			}
			v.In[b.ID] = x
		}
		return false
	})
	if !ok {
		return v, false
	}
	for _, oid := range outIDs {
		v.Out[oid] = a.outView(oid)
	}
	for _, e := range a.accesos.De(id).Fuera {
		v.Ex = append(v.Ex, MemberView{PID: e.PID, Name: e.Name, Color: e.Color})
	}
	v.HostName = a.getSettings().HostName
	v.Typing = a.typingNames(id, guest, viewer)
	if v.Members == nil {
		v.Members = []MemberView{}
	}
	return v, true
}

func (a *App) typingNames(room string, guest bool, viewer string) []string {
	out := []string{}
	for _, who := range a.hub.Typing(room) {
		switch {
		case who == "host":
			if guest {
				out = append(out, a.getSettings().HostName)
			}
		case who == viewer:
		default:
			if n := a.rooms.MemberName(room, who); n != "" {
				out = append(out, n)
			}
		}
	}
	return out
}

// ---------- utilidades HTTP ----------

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(v)
}

func jsonErr(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}

func readJSON(r *http.Request, v any, limit int64) error {
	return json.NewDecoder(io.LimitReader(r.Body, limit)).Decode(v)
}

// member identifica al invitado por el secreto que guarda su navegador.
func (p *PublicServer) member(r *http.Request, mid string) (*Member, error) {
	room := r.PathValue("room")
	if !p.app.rooms.Exists(room) {
		return nil, errors.New("chat no encontrado")
	}
	if mid == "" {
		mid = r.Header.Get("X-Member")
	}
	m := p.app.rooms.MemberByMid(room, mid)
	if m == nil {
		return nil, errors.New("no te has unido a este chat")
	}
	return m, nil
}

// limitador sencillo de mensajes por invitado
var rateMu sync.Mutex
var rateHits = map[string][]time.Time{}

func allow(key string, n int, per time.Duration) bool {
	rateMu.Lock()
	defer rateMu.Unlock()
	now := time.Now()
	hits := rateHits[key][:0]
	for _, t := range rateHits[key] {
		if now.Sub(t) < per {
			hits = append(hits, t)
		}
	}
	if len(hits) >= n {
		rateHits[key] = hits
		return false
	}
	rateHits[key] = append(hits, now)
	// Que no crezca sin fin (p. ej. probando desde muchas IP): fuera lo que lleva
	// más de 10 min sin usarse (el periodo más largo que se usa es 1 min).
	if len(rateHits) > 2000 {
		for k, h := range rateHits {
			if len(h) == 0 || now.Sub(h[len(h)-1]) > 10*time.Minute {
				delete(rateHits, k)
			}
		}
	}
	return true
}

// ---------- rutas del chat ----------

func (p *PublicServer) handleRoomPage(w http.ResponseWriter, r *http.Request) {
	if room, _ := p.app.accesos.Chat(r.PathValue("room")); !p.app.rooms.Exists(room) {
		p.handleNotFound(w, r)
		return
	}
	p.serveWeb(w, "room.html", 200)
}

// sala busca de qué chat es el enlace y mira si se puede pasar: puede que haya caducado,
// que sea uno de antes o que a esa persona la hayan quitado.
func (p *PublicServer) sala(h http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !p.app.accesos.Sabe() {
			jsonErr(w, 503, "ahora mismo no se puede comprobar quién eres: prueba dentro de un momento") // la página lo sigue intentando
			return
		}
		room, viejo := p.app.accesos.Chat(r.PathValue("room"))
		r.SetPathValue("room", room)
		if !p.app.rooms.Exists(room) {
			jsonErr(w, 404, "not_found")
			return
		}
		mid := r.Header.Get("X-Member")
		if mid == "" {
			mid = r.URL.Query().Get("mid")
		}
		acc := p.app.accesos.De(room)
		switch {
		case acc.vencido():
			jsonErr(w, 404, "closed")
			return
		case acc.echado(mid):
			jsonErr(w, 403, "kicked")
			return
		case viejo && p.app.rooms.MemberByMid(room, mid) == nil:
			jsonErr(w, 404, "old_link")
			return
		}
		h(w, r)
	}
}

func (p *PublicServer) roomPayload(r *http.Request, room string, me *Member) map[string]any {
	set := p.app.getSettings()
	acc := p.app.accesos.De(room)
	if me == nil {
		// Quien aún no ha entrado solo ve quién le invita.
		_, via := clientInfo(r)
		out := map[string]any{"via": via, "room": RoomView{ID: room, HostName: set.HostName, Members: []MemberView{}, Messages: []Message{},
			Out: map[string]OutView{}, In: map[string]InView{}, Typing: []string{}}}
		if acc.Clave != nil {
			out["clave"] = map[string]any{"sal": acc.Clave.Sal, "vueltas": acc.Clave.Vueltas, "reto": p.app.accesos.Reto(room)}
		}
		return out
	}
	v, _ := p.app.roomView(room, true, me.PID)
	_, via := clientInfo(r)
	out := map[string]any{"room": v, "via": via, "conns": set.Connections, "chunk": 8 << 20, "inChunk": inChunk,
		"me": MemberView{PID: me.PID, Name: me.Name, Color: me.Color, Online: true}, "pase": p.app.accesos.Pase(room, me.PID), "minis": set.Minis}
	if via == "cloudflare" && set.ShowDirectOnTunnel {
		if base := p.app.directBase(); base != "" {
			out["direct"] = base + "/r/" + p.app.accesos.Codigo(room)
		}
	}
	return out
}

func (p *PublicServer) handleRoomInfo(w http.ResponseWriter, r *http.Request) {
	room := r.PathValue("room")
	if !p.app.rooms.Exists(room) {
		jsonErr(w, 404, "not_found")
		return
	}
	mid := r.Header.Get("X-Member")
	if mid == "" {
		mid = r.URL.Query().Get("mid") // páginas de antes de la 2.1.2
	}
	me := p.app.rooms.MemberByMid(room, mid)
	writeJSON(w, 200, p.roomPayload(r, room, me))
}

// handleHistory devuelve la página de mensajes anterior a "before".
func (p *PublicServer) handleHistory(w http.ResponseWriter, r *http.Request) {
	room := r.PathValue("room")
	if _, err := p.member(r, r.URL.Query().Get("mid")); err != nil {
		jsonErr(w, 403, err.Error())
		return
	}
	before := r.URL.Query().Get("before")
	var msgs []Message
	var outIDs []string
	older := false
	p.app.rooms.With(room, func(rm *Room) bool {
		end := -1
		for i, m := range rm.Messages {
			if m.ID == before {
				end = i
				break
			}
		}
		if end < 0 {
			return false
		}
		start := max(0, end-guestPage)
		older = start > 0
		for _, m := range rm.Messages[start:end] {
			msgs = append(msgs, *m)
			if m.Kind == "out" {
				outIDs = append(outIDs, m.Bundle)
			}
		}
		return false
	})
	out := map[string]OutView{}
	for _, id := range outIDs {
		out[id] = p.app.outView(id)
	}
	if msgs == nil {
		msgs = []Message{}
	}
	writeJSON(w, 200, map[string]any{"messages": msgs, "out": out, "older": older})
}

func (p *PublicServer) handleJoin(w http.ResponseWriter, r *http.Request) {
	room := r.PathValue("room")
	var req struct{ Mid, Name, Reto, Prueba string }
	if err := readJSON(r, &req, 4096); err != nil {
		jsonErr(w, 400, "petición no válida")
		return
	}
	ip, _ := clientInfo(r)
	if !allow("join|"+ip, 20, time.Minute) {
		jsonErr(w, 429, "demasiados intentos, espera un momento")
		return
	}
	acc := p.app.accesos.De(room)
	if acc.echado(req.Mid) {
		jsonErr(w, 403, "kicked")
		return
	}
	if acc.Clave != nil && p.app.rooms.MemberByMid(room, req.Mid) == nil {
		if !allow("clave|"+ip, 10, time.Minute) || !allow("clave|"+room, 60, time.Minute) {
			jsonErr(w, 429, "Demasiados intentos. Espera un minuto y vuelve a probar.")
			return
		}
		if vale, caducado := p.app.accesos.Prueba(room, acc.Clave, req.Reto, req.Prueba); !vale {
			why := "clave"
			if caducado {
				why = "reto"
			}
			writeJSON(w, 403, map[string]any{"error": "Esa clave no es. Pídesela a quien te ha mandado el enlace.", "why": why,
				"clave": map[string]any{"sal": acc.Clave.Sal, "vueltas": acc.Clave.Vueltas, "reto": p.app.accesos.Reto(room)}})
			return
		}
	}
	m, isNew, err := p.app.rooms.Join(room, req.Mid, req.Name)
	if err != nil {
		jsonErr(w, 400, err.Error())
		return
	}
	if isNew {
		p.app.notice(room, m.Name+" se ha unido al chat")
	} else {
		p.app.membersChanged(room)
	}
	_, via := clientInfo(r)
	p.app.apuntaEntrada(room, via)
	writeJSON(w, 200, p.roomPayload(r, room, m))
}

// handlePoll es el canal en tiempo real (long-polling): devuelve los eventos
// posteriores a "since" en cuanto los hay, o una lista vacía a los 25 segundos.
func (p *PublicServer) handlePoll(w http.ResponseWriter, r *http.Request) {
	room := r.PathValue("room")
	m, err := p.member(r, r.URL.Query().Get("mid"))
	if err != nil {
		if !p.app.rooms.Exists(room) {
			jsonErr(w, 404, "not_found")
			return
		}
		jsonErr(w, 403, err.Error())
		return
	}
	if acc := p.app.accesos.De(room); acc.restringido() && r.URL.Query().Get("p") == "" {
		jsonErr(w, 403, "reload") // página de una versión anterior: no lleva el pase de las descargas
		return
	}
	since, perr := strconv.ParseInt(r.URL.Query().Get("since"), 10, 64)
	if perr != nil {
		since = -1
	}
	_, via := clientInfo(r)
	p.app.apuntaEntrada(room, via)
	hub := p.app.hub
	hub.Enter(room, m.PID)
	defer hub.Leave(room, m.PID)

	hello := func() {
		_, seq, _, _ := hub.Since(room, m.PID, 1<<62)
		data, _ := json.Marshal(p.roomPayload(r, room, m))
		writeJSON(w, 200, map[string]any{"seq": seq, "events": []hubEvent{{Name: "hello", Data: data}}})
		go p.app.resumeUploadsFor(room, m.PID)
	}
	if since < 0 {
		hello()
		return
	}
	wait25 := 25 * time.Second
	if r.URL.Query().Get("now") != "" { // vuelve de un corte: quiere saber ya que hay conexión
		wait25 = 0
	}
	timeout := time.NewTimer(wait25)
	defer timeout.Stop()
	for {
		evs, seq, wait, reset := hub.Since(room, m.PID, since)
		if reset {
			hello()
			return
		}
		if len(evs) > 0 {
			writeJSON(w, 200, map[string]any{"seq": seq, "events": evs})
			return
		}
		select {
		case <-wait:
			// pequeño margen para agrupar ráfagas de eventos en una sola respuesta
			time.Sleep(30 * time.Millisecond)
		case <-timeout.C:
			writeJSON(w, 200, map[string]any{"seq": seq, "events": []hubEvent{}})
			return
		case <-r.Context().Done():
			return
		}
	}
}

func (p *PublicServer) handleMsg(w http.ResponseWriter, r *http.Request) {
	room := r.PathValue("room")
	var req struct{ Mid, Text string }
	if err := readJSON(r, &req, 64<<10); err != nil {
		jsonErr(w, 400, "petición no válida")
		return
	}
	m, err := p.member(r, req.Mid)
	if err != nil {
		jsonErr(w, 403, err.Error())
		return
	}
	text := strings.TrimSpace(req.Text)
	if text == "" {
		jsonErr(w, 400, "mensaje vacío")
		return
	}
	if len([]rune(text)) > 4000 {
		text = string([]rune(text)[:4000])
	}
	if !allow("msg|"+room+"|"+m.PID, 12, 10*time.Second) {
		jsonErr(w, 429, "vas muy rápido, espera un momento")
		return
	}
	p.app.hub.ClearTyping(room, m.PID)
	msg := newMessage(m.PID, "text")
	msg.Text = text
	cp := p.app.post(room, msg, true)
	writeJSON(w, 200, cp)
}

func (p *PublicServer) handleTyping(w http.ResponseWriter, r *http.Request) {
	room := r.PathValue("room")
	var req struct{ Mid string }
	readJSON(r, &req, 4096)
	m, err := p.member(r, req.Mid)
	if err != nil {
		jsonErr(w, 403, err.Error())
		return
	}
	p.app.hub.SetTyping(room, m.PID)
	p.app.typingChanged(room)
	w.WriteHeader(204)
}

func (p *PublicServer) handleOffer(w http.ResponseWriter, r *http.Request) {
	room := r.PathValue("room")
	var req struct {
		Mid   string
		Files []offerFile
	}
	if err := readJSON(r, &req, 32<<20); err != nil {
		jsonErr(w, 400, "petición no válida")
		return
	}
	m, err := p.member(r, req.Mid)
	if err != nil {
		jsonErr(w, 403, err.Error())
		return
	}
	if !allow("offer|"+room+"|"+m.PID, 10, time.Minute) {
		jsonErr(w, 429, "demasiados envíos seguidos, espera un momento")
		return
	}
	b, err := p.app.Offer(room, m, req.Files)
	if err != nil {
		jsonErr(w, 400, err.Error())
		return
	}
	writeJSON(w, 200, map[string]string{"bundle": b.ID})
}

func (p *PublicServer) handleInStatus(w http.ResponseWriter, r *http.Request) {
	m, err := p.member(r, r.URL.Query().Get("mid"))
	if err != nil {
		jsonErr(w, 403, err.Error())
		return
	}
	st, err := p.app.missingChunks(r.PathValue("room"), r.PathValue("bid"), m.PID)
	if err != nil {
		jsonErr(w, 404, err.Error())
		return
	}
	writeJSON(w, 200, st)
}

func (p *PublicServer) handleInCancel(w http.ResponseWriter, r *http.Request) {
	room, bid := r.PathValue("room"), r.PathValue("bid")
	m, err := p.member(r, r.URL.Query().Get("mid"))
	if err != nil {
		jsonErr(w, 403, err.Error())
		return
	}
	owner := false
	p.app.rooms.With(room, func(rm *Room) bool {
		if b := rm.inBundle(bid); b != nil && b.From == m.PID {
			owner = true
		}
		return false
	})
	if !owner {
		jsonErr(w, 403, "no es tuyo")
		return
	}
	p.app.cancelIn(room, bid, "")
	w.WriteHeader(204)
}

// countingReader cuenta lo que llega para mostrar el progreso en vivo.
type countingReader struct {
	r  io.Reader
	t  *Transfer
	tr *Tracker
	rc *http.ResponseController // si no es nil, cada lectura con datos alarga el plazo
}

// upIdle: una subida que pasa este tiempo sin mandar nada se corta (si no, una
// conexión parada tendría reservado su búfer de 16 MB para siempre).
const upIdle = time.Minute

func (c *countingReader) Read(b []byte) (int, error) {
	if c.t.cortada.Load() {
		return 0, errCortada
	}
	n, err := c.r.Read(b)
	if n > 0 {
		c.t.Add(int64(n))
		c.tr.In(int64(n))
		if c.rc != nil {
			c.rc.SetReadDeadline(time.Now().Add(upIdle))
		}
	}
	return n, err
}

var upBufPool = sync.Pool{New: func() any { b := make([]byte, inChunk); return &b }}

// handleUpload recibe un bloque de un archivo que nos envía un invitado.
func (p *PublicServer) handleUpload(w http.ResponseWriter, r *http.Request) {
	room, bid := r.PathValue("room"), r.PathValue("bid")
	m, err := p.member(r, r.URL.Query().Get("mid"))
	if err != nil {
		jsonErr(w, 403, err.Error())
		return
	}
	fi, err1 := strconv.Atoi(r.PathValue("i"))
	off, err2 := strconv.ParseInt(r.URL.Query().Get("off"), 10, 64)
	want, err3 := strconv.ParseUint(r.Header.Get("X-CRC32"), 16, 32)
	if err1 != nil || err2 != nil || err3 != nil || r.ContentLength <= 0 || r.ContentLength > inChunk {
		jsonErr(w, 400, "bloque no válido")
		return
	}
	var total, received int64
	var owner bool
	bad := ""
	p.app.rooms.With(room, func(rm *Room) bool {
		b := rm.inBundle(bid)
		if b == nil {
			return false
		}
		owner = b.From == m.PID
		_, total = b.pedido()
		received = b.Received
		// Todo se comprueba antes de leer el cuerpo: si no, con una oferta sin
		// aceptar se podían tener abiertas muchas subidas de 16 MB.
		switch {
		case b.Status != "accepted" && b.Status != "transferring":
			bad = "este envío no está aceptado"
		case fi < 0 || fi >= len(b.Files) || off < 0 || off%b.Chunk != 0 || off >= b.Files[fi].Size:
			bad = "bloque no válido"
		case b.Files[fi].Skip || b.Files[fi].Done:
			bad = "ese archivo no se ha pedido"
		case r.ContentLength != min(b.Chunk, b.Files[fi].Size-off):
			bad = "tamaño de bloque incorrecto"
		}
		return false
	})
	if !owner {
		jsonErr(w, 403, "envío no encontrado")
		return
	}
	if bad != "" {
		jsonErr(w, 409, bad)
		return
	}
	ip, via := clientInfo(r)
	t := p.app.tracker.Get("in|"+bid, func() *Transfer {
		return &Transfer{ShareID: bid, Label: m.Name, Via: via, IP: ip, Total: total, Dir: "in", Who: m.Name, PID: m.PID, Room: room}
	})
	if t.bytes.Load() < received {
		p.app.tracker.SetBytes(t, received)
	}
	t.Begin()
	defer t.End()

	bp := upBufPool.Get().(*[]byte)
	defer upBufPool.Put(bp)
	buf := (*bp)[:r.ContentLength]
	rc := http.NewResponseController(w)
	rc.SetReadDeadline(time.Now().Add(upIdle))
	n, err := io.ReadFull(&countingReader{r: r.Body, t: t, tr: p.app.tracker, rc: rc}, buf)
	if err != nil || int64(n) != r.ContentLength {
		t.Add(-int64(n))
		jsonErr(w, 400, "bloque incompleto")
		return
	}
	if crc32.ChecksumIEEE(buf) != uint32(want) {
		t.Add(-int64(n))
		jsonErr(w, 422, "CRC no coincide")
		return
	}
	if err := p.app.receiveChunk(room, bid, fi, off, buf); err != nil {
		jsonErr(w, 409, err.Error())
		return
	}
	w.WriteHeader(204)
}
