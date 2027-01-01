package main

// Quién puede entrar en cada chat: el código de su enlace (se puede cambiar), una clave,
// una fecha de fin y la gente a la que se ha quitado. Va en accesos.json, aparte de los
// chats: una versión anterior que los vuelva a guardar no se lleva esto por delante.

import (
	"crypto/hmac"
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Expulsado es alguien a quien se ha quitado del chat. Se guarda cómo se llamaba porque sus
// mensajes siguen ahí.
type Expulsado struct {
	PID     string `json:"pid"`
	MidHash string `json:"midHash"`
	Name    string `json:"name"`
	Color   int    `json:"color"`
}

// Clave: de la clave solo se guarda con qué comprobarla. Ni se guarda ni viaja.
type Clave struct {
	Sal     string `json:"sal"`
	Llave   string `json:"llave"` // SHA-256 de lo que sale de la clave
	Vueltas int    `json:"vueltas"`
}

type Acceso struct {
	Code  string      `json:"code,omitempty"`  // código del enlace; vacío: el id del chat
	Antes []string    `json:"antes,omitempty"` // códigos de antes: solo sirven a quien ya está dentro
	Clave *Clave      `json:"clave,omitempty"` // nil: sin clave
	Hasta int64       `json:"hasta,omitempty"` // ms; 0: sin fecha de fin
	Fuera []Expulsado `json:"fuera,omitempty"`
	// Entro: dirección temporal de Cloudflare con la que entró la última persona, para
	// saber si el enlace que tiene la gente ha dejado de valer.
	Entro   string `json:"entro,omitempty"`
	Copiado string `json:"copiado,omitempty"` // dirección que ya se ha copiado
	cerrado bool   // ya se ha avisado de que ha llegado la fecha
}

// restringido: las descargas de este chat piden el pase de alguien que esté dentro.
func (c *Acceso) restringido() bool {
	return c != nil && (c.Code != "" || c.Clave != nil || c.Hasta != 0 || len(c.Fuera) > 0)
}

type AccesoStore struct {
	mu      sync.Mutex
	path    string
	secreto []byte
	m       map[string]*Acceso
	usados  map[string]time.Time // retos ya gastados: nadie puede repetir una respuesta
	// ciego: accesos.json está, pero ahora no se deja leer. Sin saber quién puede entrar no se
	// deja pasar a nadie ni se guarda encima.
	ciego  bool
	probar time.Time
}

type accesosFile struct {
	Secreto string             `json:"secreto"`
	Chats   map[string]*Acceso `json:"chats"`
}

func newAccesoStore(dir string) *AccesoStore {
	s := &AccesoStore{path: filepath.Join(dir, "accesos.json"), m: map[string]*Acceso{}, usados: map[string]time.Time{}}
	s.leeLocked()
	return s
}

func (s *AccesoStore) leeLocked() {
	var f accesosFile
	err := loadJSON(s.path, &f)
	s.ciego, s.probar = err == errNoLeido, time.Now().Add(5*time.Second)
	if err == nil {
		s.secreto, _ = base64.RawURLEncoding.DecodeString(f.Secreto)
		for id, c := range f.Chats {
			if c != nil {
				s.m[id] = c
			}
		}
	}
	if len(s.secreto) < 32 {
		s.secreto = make([]byte, 32)
		rand.Read(s.secreto)
	}
}

// Sabe dice si se sabe quién puede entrar. Si no se pudo leer, se vuelve a probar.
func (s *AccesoStore) Sabe() bool {
	if s == nil {
		return true
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.ciego && time.Now().After(s.probar) {
		s.probar = time.Now().Add(5 * time.Second)
		if _, err := os.ReadFile(s.path); err == nil {
			s.leeLocked()
		}
	}
	return !s.ciego
}

func (s *AccesoStore) saveLocked() {
	if s.ciego {
		return
	}
	guardaOAvisa(s.path, accesosFile{Secreto: base64.RawURLEncoding.EncodeToString(s.secreto), Chats: s.m})
}

// De devuelve una copia de cómo se entra en ese chat.
func (s *AccesoStore) De(room string) Acceso {
	if s == nil {
		return Acceso{}
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if c := s.m[room]; c != nil {
		cp := *c
		cp.Fuera = append([]Expulsado{}, c.Fuera...)
		return cp
	}
	return Acceso{}
}

// Cambia modifica cómo se entra (f devuelve si hay que guardarlo).
func (s *AccesoStore) Cambia(room string, f func(*Acceso) bool) {
	if s == nil {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	c := s.m[room]
	if c == nil {
		c = &Acceso{}
	}
	if !f(c) {
		return
	}
	s.m[room] = c
	s.saveLocked()
}

func (s *AccesoStore) Borra(room string) {
	if s == nil {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.m[room] != nil {
		delete(s.m, room)
		s.saveLocked()
	}
}

// Codigo es lo que va en el enlace del chat.
func (s *AccesoStore) Codigo(room string) string {
	if c := s.De(room); c.Code != "" {
		return c.Code
	}
	return room
}

// Chat dice de qué chat es lo que va en un enlace. viejo: el enlace se cambió después, así
// que solo vale para quien ya está dentro.
func (s *AccesoStore) Chat(code string) (room string, viejo bool) {
	if s == nil {
		return code, false
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if c := s.m[code]; c != nil {
		return code, c.Code != ""
	}
	for id, c := range s.m {
		if c.Code != "" && subtle.ConstantTimeCompare([]byte(c.Code), []byte(code)) == 1 {
			return id, false
		}
		if slices.Contains(c.Antes, code) {
			return id, true
		}
	}
	return code, false
}

func (s *AccesoStore) hmac(parts ...string) string {
	h := hmac.New(sha256.New, s.secreto)
	h.Write([]byte(strings.Join(parts, "\x00")))
	return base64.RawURLEncoding.EncodeToString(h.Sum(nil)[:18])
}

// Pase es lo que añade a sus descargas quien está dentro.
func (s *AccesoStore) Pase(room, pid string) string {
	if s == nil {
		return ""
	}
	return s.hmac("pase", room, pid)
}

func (s *AccesoStore) paseVale(room, pid, pase string) bool {
	return subtle.ConstantTimeCompare([]byte(s.Pase(room, pid)), []byte(pase)) == 1
}

// ---------- clave ----------

const claveVueltas = 60000

// limpiaClave: los espacios de los lados se cuelan al copiar y pegar.
func limpiaClave(s string) string { return strings.TrimSpace(s) }

func nuevaClave(clave string) (*Clave, error) {
	sal := make([]byte, 16)
	rand.Read(sal)
	k, err := pbkdf2.Key(sha256.New, limpiaClave(clave), sal, claveVueltas, 32)
	if err != nil {
		return nil, err
	}
	h := sha256.Sum256(k)
	enc := base64.StdEncoding.EncodeToString
	return &Clave{Sal: enc(sal), Llave: enc(h[:]), Vueltas: claveVueltas}, nil
}

const retoDura = 10 * time.Minute

// Reto es la pregunta que se manda a quien quiere entrar: la respuesta solo vale para ella.
func (s *AccesoStore) Reto(room string) string {
	t := strconv.FormatInt(time.Now().Unix(), 36) + "." + newID()
	return t + "." + s.hmac("reto", room, t)
}

// Prueba comprueba la respuesta: quien la da sabe la clave, sin haberla mandado.
func (s *AccesoStore) Prueba(room string, c *Clave, reto, prueba string) (vale, caducado bool) {
	i := strings.LastIndex(reto, ".")
	if i < 0 || subtle.ConstantTimeCompare([]byte(s.hmac("reto", room, reto[:i])), []byte(reto[i+1:])) != 1 {
		return false, true
	}
	sec, err := strconv.ParseInt(strings.SplitN(reto, ".", 2)[0], 36, 64)
	if err != nil || time.Since(time.Unix(sec, 0)) > retoDura {
		return false, true
	}
	llave, err1 := base64.StdEncoding.DecodeString(c.Llave)
	p, err2 := base64.StdEncoding.DecodeString(prueba)
	if err1 != nil || err2 != nil || len(p) != 32 || len(llave) != 32 {
		return false, false
	}
	h := hmac.New(sha256.New, llave)
	h.Write([]byte(reto))
	for i, b := range h.Sum(nil) {
		p[i] ^= b
	}
	got := sha256.Sum256(p)
	if subtle.ConstantTimeCompare(got[:], llave) != 1 {
		return false, false
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, ya := s.usados[reto]; ya {
		return false, true
	}
	for r, t := range s.usados {
		if time.Since(t) > retoDura {
			delete(s.usados, r)
		}
	}
	s.usados[reto] = time.Now()
	return true, false
}

// ---------- lo que ve la ventana ----------

type AccesoView struct {
	Members   []MemberView `json:"members"`
	Clave     bool         `json:"clave"`
	Hasta     int64        `json:"hasta"`
	Cerrado   bool         `json:"cerrado"`
	Fuera     int          `json:"fuera"`
	SinCifrar bool         `json:"sinCifrar"` // hay enlaces (directo o de la misma red) que no van cifrados
}

func (a *App) GetAccess(room string) (AccesoView, error) {
	v, ok := a.roomView(room, false, "")
	if !ok {
		return AccesoView{Members: []MemberView{}}, errors.New("Ese chat ya no existe.")
	}
	c := a.accesos.De(room)
	_, direct, lan := a.bases()
	return AccesoView{Members: v.Members, Clave: c.Clave != nil, Hasta: c.Hasta, Cerrado: c.vencido(), Fuera: len(c.Fuera),
		SinCifrar: direct != "" || lan != ""}, nil
}

func (c Acceso) vencido() bool { return c.Hasta != 0 && time.Now().UnixMilli() >= c.Hasta }

// Kick quita a alguien: deja de ver el chat al momento y lo que estuviera bajando se corta.
func (a *App) Kick(room, pid string) error {
	var ex *Expulsado
	a.rooms.With(room, func(r *Room) bool {
		if m := r.member(pid); m != nil {
			ex = &Expulsado{PID: m.PID, MidHash: m.MidHash, Name: m.Name, Color: m.Color}
		}
		return false
	})
	if ex == nil {
		return errors.New("Esa persona ya no está en el chat.")
	}
	// Primero se le cierra la puerta: si se le quitara antes de la lista, su página podría
	// volver a entrar justo en medio.
	a.accesos.Cambia(room, func(c *Acceso) bool { c.Fuera = append(c.Fuera, *ex); return true })
	a.rooms.With(room, func(r *Room) bool {
		n := len(r.Members)
		r.Members = slices.DeleteFunc(slices.Clone(r.Members), func(m *Member) bool { return m.PID == pid })
		return len(r.Members) != n
	})
	// Lo que estaba mandando se queda a medias para siempre: se cancela y se limpia.
	var bids []string
	a.rooms.With(room, func(r *Room) bool {
		for _, b := range r.In {
			if b.From == pid && (b.Status == "offered" || b.Status == "accepted" || b.Status == "transferring" || b.Status == "failed") {
				bids = append(bids, b.ID)
			}
		}
		return false
	})
	for _, bid := range bids {
		a.cancelIn(room, bid, "")
	}
	a.hub.SendTo(room, pid, "kicked", true)
	// Lo que baja alguien sin decir quién es (con la dirección suelta) también se corta: podría
	// ser suyo, y quien sigue dentro lo retoma con su pase.
	a.tracker.Corta(func(t *Transfer) bool { return t.PID == pid || t.PID == "" && t.Dir == "out" && t.Room == room })
	a.hub.Fuera(room, pid)
	a.notice(room, ex.Name+" ya no está en el chat")
	return nil
}

// ChangeLink cambia el enlace: el de antes solo les vale a quienes ya están dentro.
func (a *App) ChangeLink(room string) error {
	if !a.rooms.Exists(room) {
		return errors.New("Ese chat ya no existe.")
	}
	a.accesos.Cambia(room, func(c *Acceso) bool {
		if c.Code != "" {
			c.Antes = append(c.Antes, c.Code)
		}
		c.Code = newID()
		return true
	})
	a.emit("roomchg", room)
	return nil
}

// SetRoomKey pone una clave para entrar (vacía: la quita). Quien ya está dentro no la necesita.
func (a *App) SetRoomKey(room, clave string) error {
	if !a.rooms.Exists(room) {
		return errors.New("Ese chat ya no existe.")
	}
	clave = limpiaClave(clave)
	var c *Clave
	if clave != "" {
		if len([]rune(clave)) < 4 {
			return errors.New("La clave es muy corta: pon al menos 4 letras o números.")
		}
		var err error
		if c, err = nuevaClave(clave); err != nil {
			return errors.New("No se ha podido poner la clave: " + err.Error())
		}
	}
	a.accesos.Cambia(room, func(x *Acceso) bool { x.Clave = c; return true })
	a.emit("roomchg", room)
	return nil
}

// SetRoomEnd pone hasta cuándo se puede entrar (ms; 0: sin fecha de fin).
func (a *App) SetRoomEnd(room string, ms int64) error {
	if !a.rooms.Exists(room) {
		return errors.New("Ese chat ya no existe.")
	}
	if ms != 0 && ms <= time.Now().UnixMilli() {
		return errors.New("Esa fecha ya ha pasado: elige una de hoy en adelante.")
	}
	a.accesos.Cambia(room, func(c *Acceso) bool { c.Hasta, c.cerrado = max(ms, 0), false; return true })
	a.emit("roomchg", room)
	return nil
}

// cierraVencidos avisa y corta en los chats cuya fecha acaba de llegar.
func (a *App) cierraVencidos() {
	if a.accesos == nil {
		return
	}
	var now []string
	a.accesos.mu.Lock()
	for id, c := range a.accesos.m {
		if c.vencido() && !c.cerrado {
			c.cerrado = true
			now = append(now, id)
		}
	}
	a.accesos.mu.Unlock()
	for _, id := range now {
		if !a.rooms.Exists(id) {
			continue
		}
		a.hub.Broadcast(id, "closed", true)
		a.tracker.Corta(func(t *Transfer) bool {
			if t.Room == id {
				return true
			}
			sh := a.shares.Get(t.ShareID)
			return sh != nil && sh.RoomID == id
		})
		a.emit("roomchg", id)
	}
}

// ---------- el enlace de antes ----------

// apuntaEntrada recuerda con qué dirección temporal ha entrado la gente.
func (a *App) apuntaEntrada(room, via string) {
	if a.tunnel == nil {
		return
	}
	ts := a.tunnel.State()
	if ts.Mode != "quick" || ts.URL == "" {
		return
	}
	a.accesos.Cambia(room, func(c *Acceso) bool {
		if c.Entro == ts.URL || via != "cloudflare" && c.Entro == "" {
			return false
		}
		c.Entro = ts.URL
		return true
	})
}

// enlaceViejo: la gente entró con una dirección que ya no existe y aún no se ha copiado la
// nueva. Con dominio propio la dirección no cambia nunca.
func (a *App) enlaceViejo(room string, ts TunnelState) bool {
	if ts.Mode != "quick" || ts.Status != "online" || ts.URL == "" || a.accesos == nil {
		return false
	}
	c := a.accesos.De(room)
	return c.Entro != "" && c.Entro != ts.URL && c.Copiado != ts.URL && !c.vencido()
}

// LinkCopied: se ha copiado el enlace de ahora, ya no hace falta avisar.
func (a *App) LinkCopied(room string) {
	url := a.tunnel.State().URL
	a.accesos.Cambia(room, func(c *Acceso) bool {
		if url == "" || c.Entro == "" || c.Copiado == url {
			return false
		}
		c.Copiado = url
		return true
	})
}

// echado: esa persona (el secreto de su navegador) ha salido del chat a la fuerza.
func (c Acceso) echado(mid string) bool {
	if mid == "" || len(c.Fuera) == 0 {
		return false
	}
	h := hashMid(mid)
	for _, e := range c.Fuera {
		if e.MidHash == h {
			return true
		}
	}
	return false
}
