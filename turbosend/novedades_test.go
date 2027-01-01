package main

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/pbkdf2"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"encoding/xml"
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
	"unicode/utf16"

	"golang.org/x/sys/windows"
)

// persona es un navegador de mentira dentro de un chat.
type persona struct {
	t        *testing.T
	srv      *httptest.Server
	mid, url string // url: lo que va detrás de /r/ en su enlace
	me       struct {
		Pase string
		Me   MemberView
		Room RoomView
	}
}

func (p *persona) pide(method, path string, body any) (int, []byte) {
	p.t.Helper()
	var rd io.Reader
	if b, ok := body.([]byte); ok {
		rd = bytes.NewReader(b)
	} else if body != nil {
		b, _ := json.Marshal(body)
		rd = bytes.NewReader(b)
	}
	r, _ := http.NewRequest(method, p.srv.URL+path, rd)
	r.Header.Set("X-Member", p.mid)
	res, err := http.DefaultClient.Do(r)
	if err != nil {
		p.t.Fatal(err)
	}
	defer res.Body.Close()
	b, _ := io.ReadAll(res.Body)
	return res.StatusCode, b
}

func (p *persona) api(method, path string, body any) (int, []byte) {
	return p.pide(method, "/api/r/"+p.url+path, body)
}

func (p *persona) entra(name string, extra map[string]string) (int, []byte) {
	req := map[string]string{"mid": p.mid, "name": name}
	for k, v := range extra {
		req[k] = v
	}
	code, b := p.api("POST", "/join", req)
	if code == 200 {
		json.Unmarshal(b, &p.me)
	}
	return code, b
}

func chatCon(t *testing.T) (*App, *httptest.Server, string) {
	t.Helper()
	t.Setenv("TURBOQA", "1") // nada de miniaturas de Windows: solo las hechas a mano
	// Todas las pruebas salen de la misma IP: que no se sumen las entradas de unas a otras.
	rateMu.Lock()
	clear(rateHits)
	rateMu.Unlock()
	a, _ := appEntera(t)
	srv := httptest.NewServer(a.server.rutas())
	t.Cleanup(srv.Close)
	return a, srv, a.rooms.Create("Viaje").ID
}

func gente(t *testing.T, srv *httptest.Server, url string, n byte) *persona {
	return &persona{t: t, srv: srv, url: url, mid: strings.Repeat(string('a'+rune(n)), 48)}
}

// elEnvio da una copia de cómo está un envío entrante.
func elEnvio(a *App, room, bid string) (out InBundle) {
	a.rooms.With(room, func(r *Room) bool {
		out = *r.inBundle(bid)
		return false
	})
	return
}

// respuesta hace lo que la página con la clave: contesta al reto sin mandarla.
func respuesta(t *testing.T, info []byte, clave string) map[string]string {
	t.Helper()
	var d struct {
		Clave struct {
			Sal, Reto string
			Vueltas   int
		}
	}
	if json.Unmarshal(info, &d) != nil || d.Clave.Reto == "" {
		t.Fatalf("no hay reto: %s", info)
	}
	sal, _ := base64.StdEncoding.DecodeString(d.Clave.Sal)
	k, _ := pbkdf2.Key(sha256.New, clave, sal, d.Clave.Vueltas, 32)
	llave := sha256.Sum256(k)
	h := hmac.New(sha256.New, llave[:])
	h.Write([]byte(d.Clave.Reto))
	for i, b := range h.Sum(nil) {
		k[i] ^= b
	}
	return map[string]string{"reto": d.Clave.Reto, "prueba": base64.StdEncoding.EncodeToString(k)}
}

func TestClaveParaEntrar(t *testing.T) {
	a, srv, room := chatCon(t)
	luis := gente(t, srv, room, 0)
	if c, _ := luis.entra("Luis", nil); c != 200 {
		t.Fatalf("sin clave se entra sin más: %d", c)
	}
	if err := a.SetRoomKey(room, "ab"); err == nil {
		t.Error("una clave de dos letras no debería valer")
	}
	if err := a.SetRoomKey(room, " playa 2026 "); err != nil {
		t.Fatal(err)
	}
	if b, _ := os.ReadFile(filepath.Join(a.dir, "accesos.json")); bytes.Contains(b, []byte("playa")) {
		t.Error("la clave se ha guardado en claro")
	}
	a.SendText(room, "secreto del viaje")
	marta := gente(t, srv, room, 1)
	_, info := marta.api("GET", "", nil)
	if bytes.Contains(info, []byte("secreto")) || bytes.Contains(info, []byte("Luis")) || bytes.Contains(info, []byte("Viaje")) {
		t.Errorf("quien no ha entrado no tiene que ver nada del chat: %s", info)
	}
	if c, _ := marta.entra("Marta", nil); c != 403 {
		t.Errorf("sin clave no se entra: %d", c)
	}
	mala := respuesta(t, info, "otra cosa")
	c, b := marta.entra("Marta", mala)
	if c != 403 || !bytes.Contains(b, []byte(`"why":"clave"`)) {
		t.Errorf("con otra clave no se entra: %d %s", c, b)
	}
	buena := respuesta(t, b, "playa 2026") // con el reto nuevo que viene en el error
	if c, b := marta.entra("Marta", buena); c != 200 {
		t.Fatalf("con la clave se entra: %d %s", c, b)
	}
	// La misma respuesta no le vale a otro que la haya visto pasar.
	espia := gente(t, srv, room, 2)
	if c, b := espia.entra("Espía", buena); c != 403 || !bytes.Contains(b, []byte(`"why":"reto"`)) {
		t.Errorf("una respuesta usada no debería valer: %d %s", c, b)
	}
	// Luis ya estaba dentro: no la necesita.
	if c, _ := luis.api("GET", "", nil); c != 200 {
		t.Errorf("quien ya estaba dentro sigue dentro: %d", c)
	}
	// Y después de abrir otra vez la app, igual.
	a.accesos = newAccesoStore(a.dir)
	_, info = espia.api("GET", "", nil)
	if c, _ := espia.entra("Pablo", respuesta(t, info, "playa 2026")); c != 200 {
		t.Error("la clave se ha perdido al volver a abrir")
	}
	a.SetRoomKey(room, "")
	if c, _ := gente(t, srv, room, 3).entra("Eva", nil); c != 200 {
		t.Error("sin clave se vuelve a entrar sin más")
	}
}

// Probar claves una detrás de otra se corta: diez por minuto y conexión.
func TestAdivinarLaClaveSeCorta(t *testing.T) {
	a, srv, room := chatCon(t)
	if err := a.SetRoomKey(room, "playa 2026"); err != nil {
		t.Fatal(err)
	}
	p := gente(t, srv, room, 0)
	for i := range 10 {
		if c, _ := p.entra("Luis", nil); c != 403 {
			t.Fatalf("intento %d: %d", i+1, c)
		}
	}
	if c, _ := p.entra("Luis", nil); c != 429 {
		t.Errorf("el intento 11 tendría que esperar: %d", c)
	}
}

func TestQuitarYCambiarEnlace(t *testing.T) {
	a, srv, room := chatCon(t)
	sh, err := a.shares.Create([]string{write(t, filepath.Join(t.TempDir(), "a.txt"), "hola")}, room)
	if err != nil {
		t.Fatal(err)
	}
	luis, marta := gente(t, srv, room, 0), gente(t, srv, room, 1)
	luis.entra("Luis", nil)
	marta.entra("Marta", nil)
	baja := func(p *persona) int {
		c, _ := p.pide("GET", fmt.Sprintf("/d/%s/0?m=%s&k=%s", sh.ID, p.me.Me.PID, p.me.Pase), nil)
		return c
	}
	if c, _ := luis.pide("GET", "/d/"+sh.ID+"/0", nil); c != 200 {
		t.Errorf("en un chat de siempre se baja sin pase, como hasta ahora: %d", c)
	}
	tr := a.tracker.Get("c|x|1", func() *Transfer {
		return &Transfer{ShareID: sh.ID, Dir: "out", PID: marta.me.Me.PID, Total: 100, Turbo: true}
	})
	esp, _ := a.Offer(room, a.rooms.MemberByMid(room, marta.mid), []offerFile{{"suyo.txt", 5}})
	if err := a.Kick(room, marta.me.Me.PID); err != nil {
		t.Fatal(err)
	}
	if !tr.cortada.Load() || a.tracker.items["c|x|1"] != nil {
		t.Error("lo que estaba bajando se tenía que cortar")
	}
	if s := elEnvio(a, room, esp.ID).Status; s != "cancelled" {
		t.Errorf("lo que ofrecía se queda en %q", s)
	}
	if c, b := marta.api("GET", "/poll?since=0&p=2", nil); c != 403 || !bytes.Contains(b, []byte("kicked")) {
		t.Errorf("sigue recibiendo el chat: %d %s", c, b)
	}
	if c, _ := marta.entra("Marta", nil); c != 403 {
		t.Errorf("no puede volver a entrar con el mismo navegador: %d", c)
	}
	if c := baja(marta); c != 403 {
		t.Errorf("ya no puede bajar nada: %d", c)
	}
	if c := baja(luis); c != 200 {
		t.Errorf("Luis sí: %d", c)
	}
	if c, _ := luis.pide("GET", "/d/"+sh.ID+"/0", nil); c != 403 {
		t.Errorf("con alguien fuera, hace falta el pase: %d", c)
	}
	v, _ := a.GetRoom(room)
	if len(v.Members) != 1 || len(v.Ex) != 1 || v.Ex[0].Name != "Marta" {
		t.Errorf("sus mensajes tienen que seguir teniendo nombre: %+v %+v", v.Members, v.Ex)
	}

	// Enlace nuevo: el viejo solo le vale a quien ya está dentro.
	a.ChangeLink(room)
	uno := a.accesos.Codigo(room)
	a.ChangeLink(room)
	dos := a.accesos.Codigo(room)
	if uno == room || dos == uno {
		t.Fatalf("el enlace no cambia: %s %s", uno, dos)
	}
	for _, url := range []string{room, uno} {
		if c, b := gente(t, srv, url, 5).entra("Nueva", nil); c != 404 || !bytes.Contains(b, []byte("old_link")) {
			t.Errorf("por el enlace de antes no entra nadie nuevo: %d %s", c, b)
		}
		luis.url = url
		if c, _ := luis.api("GET", "", nil); c != 200 {
			t.Errorf("Luis tiene que poder seguir con el suyo: %d", c)
		}
	}
	nueva := gente(t, srv, dos, 6)
	if c, _ := nueva.entra("Nueva", nil); c != 200 || nueva.me.Room.ID != room {
		t.Errorf("por el enlace nuevo se entra: %d %q", c, nueva.me.Room.ID)
	}
	if c := baja(nueva); c != 200 {
		t.Errorf("y se baja: %d", c)
	}
	if c, _ := nueva.pide("GET", "/r/"+dos, nil); c != 200 {
		t.Errorf("la página del enlace nuevo: %d", c)
	}
	// Una página de antes, sin pase, se recarga sola (403) en vez de fallar al bajar.
	if c, b := luis.api("GET", "/poll?since=0", nil); c != 403 || !bytes.Contains(b, []byte("reload")) {
		t.Errorf("página vieja en un chat cambiado: %d %s", c, b)
	}
}

func TestFechaDeFin(t *testing.T) {
	a, srv, room := chatCon(t)
	luis := gente(t, srv, room, 0)
	luis.entra("Luis", nil)
	if a.SetRoomEnd(room, time.Now().Add(-time.Hour).UnixMilli()) == nil {
		t.Error("una fecha pasada no vale")
	}
	if err := a.SetRoomEnd(room, time.Now().Add(150*time.Millisecond).UnixMilli()); err != nil {
		t.Fatal(err)
	}
	if c, _ := luis.api("GET", "", nil); c != 200 {
		t.Errorf("antes de la fecha se entra: %d", c)
	}
	_, seq, _, _ := a.hub.Since(room, luis.me.Me.PID, 1<<62)
	time.Sleep(200 * time.Millisecond)
	a.cierraVencidos()
	a.cierraVencidos() // solo avisa una vez
	evs, _, _, _ := a.hub.Since(room, luis.me.Me.PID, seq)
	if len(evs) != 1 || evs[0].Name != "closed" {
		t.Errorf("a quien está dentro se le dice: %+v", evs)
	}
	if c, b := luis.api("GET", "", nil); c != 404 || !bytes.Contains(b, []byte("closed")) {
		t.Errorf("pasada la fecha no se entra: %d %s", c, b)
	}
	if v, _ := a.GetRoom(room); !v.Cerrado {
		t.Error("la ventana tiene que saber que está cerrado")
	}
	a.SetRoomEnd(room, 0)
	if c, _ := luis.api("GET", "", nil); c != 200 {
		t.Error("al quitar la fecha se vuelve a entrar")
	}
}

func TestEnlaceDeAntes(t *testing.T) {
	a, _, room := chatCon(t)
	pon := func(mode, status, url string) TunnelState {
		a.tunnel.set(func(s *TunnelState) { s.Mode, s.Status, s.URL = mode, status, url })
		return a.tunnel.State()
	}
	uno := pon("quick", "online", "https://uno.trycloudflare.com")
	a.apuntaEntrada(room, "lan")
	if a.accesos.De(room).Entro != "" {
		t.Error("quien entra por la red de casa no tiene el enlace de Cloudflare")
	}
	a.apuntaEntrada(room, "cloudflare")
	if a.enlaceViejo(room, uno) {
		t.Error("con el mismo enlace no hay nada que avisar")
	}
	a.accesos = newAccesoStore(a.dir) // se cierra y se vuelve a abrir
	dos := pon("quick", "online", "https://dos.trycloudflare.com")
	if !a.enlaceViejo(room, dos) {
		t.Error("el de antes ya no vale: hay que decirlo")
	}
	if a.enlaceViejo(room, pon("quick", "checking", "https://dos.trycloudflare.com")) {
		t.Error("hasta que el nuevo no funciona, no hay nada que copiar")
	}
	if a.enlaceViejo(room, pon("domain", "online", "https://chat.ejemplo.com")) {
		t.Error("con dominio propio el enlace no cambia")
	}
	pon("quick", "online", "https://dos.trycloudflare.com")
	a.LinkCopied(room)
	if a.enlaceViejo(room, dos) {
		t.Error("ya se ha copiado el nuevo")
	}
	tres := pon("quick", "online", "https://tres.trycloudflare.com")
	if !a.enlaceViejo(room, tres) {
		t.Error("y con otro nuevo, se vuelve a avisar")
	}
	a.apuntaEntrada(room, "direct")
	if a.enlaceViejo(room, tres) {
		t.Error("cuando alguien entra, se quita")
	}
	if a.enlaceViejo(a.rooms.Create("otro").ID, tres) {
		t.Error("en un chat donde no ha entrado nadie no hay enlace viejo")
	}
}

func TestQuienLoTiene(t *testing.T) {
	a, _, room := chatCon(t)
	d := t.TempDir()
	sh, _ := a.shares.Create([]string{write(t, filepath.Join(d, "F", "a.txt"), "uno"), write(t, filepath.Join(d, "F", "b.txt"), "dos"), write(t, filepath.Join(d, "F", "c.txt"), "3")}, room)
	pid := map[string]string{}
	for i, n := range []string{"Luis", "Marta", "Pablo", "Eva"} {
		m, _, _ := a.rooms.Join(room, strings.Repeat(string('a'+rune(i)), 48), n)
		pid[n] = m.PID
	}
	fin := func(n string, parte int) {
		k := "k" + n
		a.tracker.Get(k, func() *Transfer {
			return &Transfer{ShareID: sh.ID, Dir: "out", PID: pid[n], Who: n, Total: 10, Turbo: true, Parte: parte}
		})
		a.tracker.Finish(k)
	}
	fin("Luis", 0)
	fin("Eva", 2)
	t2 := a.tracker.Get("m", func() *Transfer {
		return &Transfer{ShareID: sh.ID, Dir: "out", PID: pid["Marta"], Who: "Marta", Total: 100, Turbo: true}
	})
	t2.Add(62)
	mira := func() string {
		var out []string
		for _, e := range a.GetDeliveries(room, sh.ID).List {
			out = append(out, fmt.Sprint(e.Name, ":", e.State, ":", e.Pct, ":", e.N))
		}
		return strings.Join(out, " ")
	}
	want := "Marta:ahora:62:0 Luis:enviado:0:0 Eva:parte:0:2 Pablo:no:0:0"
	if got := mira(); got != want {
		t.Errorf("\nha salido %s\nquería    %s", got, want)
	}
	if n := a.shares.Get(sh.ID).Downloads; n != 2 {
		t.Errorf("descargas: %d", n)
	}
	// Al volver a abrir se sigue sabiendo; a quien se quita también se le ve si lo tenía.
	a.entregas = newEntregaStore(a.dir)
	a.Kick(room, pid["Luis"])
	a.Kick(room, pid["Pablo"])
	a.tracker = newTracker(nil)
	if got := mira(); got != "Luis:enviado:0:0 Eva:parte:0:2 Marta:no:0:0" {
		t.Errorf("al volver a abrir: %s", got)
	}
	// Uno de una versión anterior: hay descargas, pero no se sabe de quién.
	viejo, _ := a.shares.Create([]string{write(t, filepath.Join(d, "z.txt"), "z")}, room)
	a.shares.IncDownloads(viejo.ID)
	if v := a.GetDeliveries(room, viejo.ID); v.Sin != 1 {
		t.Errorf("de antes: %+v", v)
	}
	a.DeleteBundle(room, sh.ID)
	if len(a.entregas.De(sh.ID)) != 0 {
		t.Error("al retirar el envío se olvida a quién se envió")
	}
}

func TestPartes(t *testing.T) {
	for in, want := range map[string]string{"": "[]", "0": "[0]", "0-3,7": "[0 1 2 3 7]", "7,0-1,1": "[0 1 7]", "9": "[9]"} {
		got, err := leePartes(in, 10)
		if err != nil || fmt.Sprint(got) != want {
			t.Errorf("%q: %v, %v", in, got, err)
		}
	}
	for _, bad := range []string{"10", "-1", "3-1", "a", "0-", ",", "0-9,0-9,0-9", "0-99999999999999999999"} {
		if got, err := leePartes(bad, 10); err == nil {
			t.Errorf("%q no debería valer: %v", bad, got)
		}
	}
	l := trozo(1000, 200, 100, "", func(i int) ListaFile { return ListaFile{Rel: fmt.Sprint("f", i), Size: 1} })
	if len(l.Files) != 100 || l.Files[0].I != 200 || l.Next != 300 {
		t.Errorf("trozo: %d %d", len(l.Files), l.Next)
	}
	if l = trozo(5, -3, 100, "", func(i int) ListaFile { return ListaFile{I: i} }); len(l.Files) != 5 || l.Files[0].I != 0 {
		t.Errorf("desde antes del principio: %+v", l)
	}
	// Traer 100.000 a trozos mira cada uno una vez, no una por trozo.
	mirados, trozos := 0, 0
	for d := 0; d >= 0; trozos++ {
		d = trozo(100_000, d, listaMax, "f", func(i int) ListaFile { mirados++; return ListaFile{Rel: "f"} }).Next
	}
	if trozos != 200 || mirados > 100_000+trozos {
		t.Errorf("%d trozos, %d archivos mirados", trozos, mirados)
	}
	l = trozo(1000, 0, 100, "CÁNCION 99", func(i int) ListaFile { return ListaFile{Rel: fmt.Sprint("Canción ", i), Size: 2} })
	if len(l.Files) != 11 || l.Next != -1 || l.Files[1].I != 990 {
		t.Errorf("buscando: %+v", l)
	}
}

func TestBajarSoloUnos(t *testing.T) {
	a, srv, room := chatCon(t)
	d := t.TempDir()
	for i := range 5 {
		write(t, filepath.Join(d, "Fotos", fmt.Sprintf("%d.txt", i)), strings.Repeat("x", i+1))
	}
	sh, _ := a.shares.Create([]string{filepath.Join(d, "Fotos")}, room)
	p := gente(t, srv, room, 0)
	p.entra("Luis", nil)
	c, b := p.pide("GET", "/z/"+sh.ID+"?f=1,3-4&m="+p.me.Me.PID, nil)
	if z := unzip(t, b); c != 200 || len(z) != 3 || z["Fotos/3.txt"] != "xxxx" {
		t.Errorf("ZIP de tres: %d %v", c, z)
	}
	a.tracker.Tick()
	if e := a.entregas.De(sh.ID)[p.me.Me.PID]; e.Entero || e.N != 3 {
		t.Errorf("no se le ha enviado entero: %+v", e)
	}
	c, b = p.pide("GET", "/api/s/"+sh.ID+"?f=1,3-4", nil)
	var info struct {
		Total int64
		Files []infoFile
	}
	json.Unmarshal(b, &info)
	if c != 200 || info.Total != 2+4+5 || len(info.Files) != 3 || info.Files[1].I != 3 || info.Files[1].V == "" {
		t.Errorf("info de tres: %d %s", c, b)
	}
	os.Remove(filepath.Join(d, "Fotos", "2.txt"))
	c, b = p.pide("GET", "/api/s/"+sh.ID+"?n=3&from=1", nil)
	var l Lista
	json.Unmarshal(b, &l)
	if c != 200 || len(l.Files) != 3 || l.Files[1].State != "falta" || l.Next != 4 {
		t.Errorf("trozo de la lista: %d %s", c, b)
	}
	for _, bad := range []string{"/z/" + sh.ID + "?f=9", "/api/s/" + sh.ID + "?f=x"} {
		if c, _ := p.pide("GET", bad, nil); c != 400 {
			t.Errorf("%s: %d", bad, c)
		}
	}
}

func TestAceptarSoloUnos(t *testing.T) {
	a, room, m := testApp(t)
	var files []offerFile
	for i := range 6 {
		files = append(files, offerFile{fmt.Sprintf("F/%d.txt", i), 5})
	}
	b, _ := a.Offer(room, m, files)
	if a.AcceptSome(room, b.ID, "") == nil || a.AcceptSome(room, b.ID, "8") == nil {
		t.Error("sin elegir ninguno, o uno que no existe, no se acepta")
	}
	if err := a.AcceptSome(room, b.ID, "1,4"); err != nil {
		t.Fatal(err)
	}
	st, _ := a.missingChunks(room, b.ID, m.PID)
	if n := len(st["files"].([]map[string]any)); n != 2 {
		t.Fatalf("se piden %d archivos, quería 2", n)
	}
	if a.receiveChunk(room, b.ID, 0, 0, []byte("hola!")) == nil {
		t.Error("uno que no se ha pedido no se guarda")
	}
	for _, i := range []int{1, 4} {
		if err := a.receiveChunk(room, b.ID, i, 0, []byte("hola!")); err != nil {
			t.Fatal(err)
		}
	}
	x := elEnvio(a, room, b.ID)
	v := inView(&x, false, "")
	if x.Status != "done" || v.Some != 2 || v.SomeTotal != 10 || x.Received != 10 {
		t.Fatalf("tras los dos: %q %+v", x.Status, v)
	}
	if e, _ := os.ReadDir(x.Root); len(e) != 2 {
		t.Errorf("en la carpeta hay %d, quería 2", len(e))
	}
	// Los demás se pueden pedir después.
	if err := a.AcceptSome(room, b.ID, "0,1"); err != nil {
		t.Fatal(err)
	}
	if x := elEnvio(a, room, b.ID); x.Status != "accepted" {
		t.Fatalf("estado %q", x.Status)
	}
	if err := a.receiveChunk(room, b.ID, 0, 0, []byte("luego")); err != nil {
		t.Fatal(err)
	}
	if err := a.AcceptIn(room, b.ID); err != nil { // y el resto
		t.Fatal(err)
	}
	for _, i := range []int{2, 3, 5} {
		if err := a.receiveChunk(room, b.ID, i, 0, []byte("resto")); err != nil {
			t.Fatal(err)
		}
	}
	x = elEnvio(a, room, b.ID)
	if e, _ := os.ReadDir(x.Root); len(e) != 6 || x.Status != "done" || inView(&x, false, "").Some != 0 {
		t.Errorf("al final: %d archivos, %q", len(e), x.Status)
	}
	if a.AcceptIn(room, b.ID) != nil || elEnvio(a, room, b.ID).Status != "done" {
		t.Error("si ya está todo, aceptar otra vez no hace nada")
	}
}

func TestAceptarDespuesDeRechazar(t *testing.T) {
	a, room, m := testApp(t)
	b, _ := a.Offer(room, m, []offerFile{{"a.txt", 5}, {"b.txt", 5}})
	a.RejectIn(room, b.ID)
	if err := a.AcceptIn(room, b.ID); err != nil || elEnvio(a, room, b.ID).Status != "accepted" {
		t.Fatalf("se tiene que poder aceptar: %v", err)
	}
	a.receiveChunk(room, b.ID, 0, 0, []byte("hola!"))
	a.CancelIn(room, b.ID) // a medias, y también me arrepiento
	if x := elEnvio(a, room, b.ID); x.Received != 0 || partFiles(t, a.settings.RecvDir) != 0 {
		t.Errorf("al cancelar no queda nada: %+v", x)
	}
	if err := a.AcceptIn(room, b.ID); err != nil {
		t.Fatal(err)
	}
	st, _ := a.missingChunks(room, b.ID, m.PID)
	if n := len(st["files"].([]map[string]any)); n != 2 {
		t.Errorf("se vuelve a pedir todo: %d", n)
	}
	for i := range 2 {
		if err := a.receiveChunk(room, b.ID, i, 0, []byte("otra!")); err != nil {
			t.Fatal(err)
		}
	}
	x := elEnvio(a, room, b.ID)
	if got, _ := os.ReadFile(x.Files[0].Final); x.Status != "done" || string(got) != "otra!" {
		t.Errorf("%q %q", x.Status, got)
	}
	// Si lo canceló quien lo mandaba, no hay nada que aceptar.
	b2, _ := a.Offer(room, m, []offerFile{{"c.txt", 5}})
	a.cancelIn(room, b2.ID, "")
	if a.AcceptIn(room, b2.ID); elEnvio(a, room, b2.ID).Status != "cancelled" {
		t.Error("lo canceló el otro: se queda cancelado")
	}
}

func foto(w, h int) []byte {
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for i := range img.Pix {
		img.Pix[i] = 255
	}
	for y := range h {
		for x := range w / 2 {
			img.Set(x, y, color.RGBA{200, 30, 30, 255})
		}
	}
	var b bytes.Buffer
	png.Encode(&b, img)
	return b.Bytes()
}

func TestMiniaturas(t *testing.T) {
	a, srv, room := chatCon(t)
	d := t.TempDir()
	f := filepath.Join(d, "Fotos")
	os.MkdirAll(f, 0o755)
	for i := range 6 {
		os.WriteFile(filepath.Join(f, fmt.Sprintf("%d.png", i)), foto(1000, 500), 0o644)
	}
	write(t, filepath.Join(f, "notas.txt"), "x")
	write(t, filepath.Join(f, "z.heic"), "x")
	write(t, filepath.Join(f, "rota.jpg"), "no soy una foto")
	sh, _ := a.shares.Create([]string{f}, room)
	if v := a.outView(sh.ID); fmt.Sprint(v.Minis) != "[0 1 2 3]" {
		t.Errorf("cuatro como mucho: %v", v.Minis)
	}
	p := gente(t, srv, room, 0)
	p.entra("Luis", nil)
	c, b := p.pide("GET", "/t/"+sh.ID+"/0?s=p", nil)
	img, err := jpeg.Decode(bytes.NewReader(b))
	if c != 200 || err != nil || img.Bounds().Dx() != 320 || img.Bounds().Dy() != 160 || len(b) > 20000 {
		t.Fatalf("miniatura: %d %v, %d bytes", c, err, len(b))
	}
	if r, _, bl, _ := img.At(20, 80).RGBA(); r>>8 < 150 || bl>>8 > 90 {
		t.Error("los colores no son los de la foto")
	}
	for i, x := range sh.Files {
		if c, _ := p.pide("GET", fmt.Sprintf("/t/%s/%d", sh.ID, i), nil); (c == 200) != strings.HasSuffix(x.Rel, ".png") {
			t.Errorf("%s: %d", x.Rel, c)
		}
	}
	if s := a.Mini("out", room, sh.ID, 0, true); !strings.HasPrefix(s, "data:image/jpeg;base64,") {
		t.Errorf("en la ventana: %.40q", s)
	}
	// Quien ofrece fotos manda su miniatura; aquí se abre y se vuelve a hacer.
	_, body := p.api("POST", "/offer", map[string]any{"mid": p.mid, "files": []offerFile{{"playa.jpg", 9}, {"b.txt", 9}}})
	var of struct{ Bundle string }
	json.Unmarshal(body, &of)
	if c, _ := p.api("PUT", "/in/"+of.Bundle+"/mini/0", foto(640, 640)); c != 204 {
		t.Errorf("miniatura ofrecida: %d", c)
	}
	if c, _ := p.api("PUT", "/in/"+of.Bundle+"/mini/0", []byte("<script>")); c != 400 {
		t.Errorf("lo que no es una foto no se guarda: %d", c)
	}
	p.api("PUT", "/in/"+of.Bundle+"/mini/1", foto(64, 64))
	otra := gente(t, srv, room, 1)
	otra.entra("Otra", nil)
	otra.api("PUT", "/in/"+of.Bundle+"/mini/0", foto(64, 64))
	v, _ := a.GetRoom(room)
	if fmt.Sprint(v.In[of.Bundle].Minis) != "[0]" || a.Mini("in", room, of.Bundle, 0, false) == "" || a.Mini("in", room, of.Bundle, 1, false) != "" {
		t.Errorf("ofrecidas: %+v", v.In[of.Bundle])
	}
	// Apagadas: ni se enseñan ni se dan.
	a.settings.Minis = false
	if c, _ := p.pide("GET", "/t/"+sh.ID+"/0", nil); c != 404 || a.outView(sh.ID).Minis != nil {
		t.Errorf("apagadas: %d", c)
	}
	// La memoria no crece sin fin.
	m := newMinis()
	for i := range 100 {
		m.guarda(fmt.Sprint(i), make([]byte, 1<<20))
	}
	if m.pesa > miniTope || m.orden.Len() > 32 {
		t.Errorf("guarda %d bytes en %d", m.pesa, m.orden.Len())
	}
	if _, ok := m.lee("99"); !ok {
		t.Error("se queda con lo último")
	}
}

func TestPegado(t *testing.T) {
	a, _, room := chatCon(t)
	d := t.TempDir()
	suyo := write(t, filepath.Join(d, "suyo.txt"), "no me borres")
	rutasCopiadas = func() []string { return []string{suyo, filepath.Join(d, "no-existe"), d} }
	defer func() { rutasCopiadas = func() []string { return nil } }()
	if l := a.ClipboardFiles(); len(l) != 2 || l[0].Name != "suyo.txt" || l[0].Size != 12 || !l[1].Dir {
		t.Fatalf("copiados: %+v", l)
	}
	cap1, err := a.SavePasted("image.png", base64.StdEncoding.EncodeToString(foto(4, 4)))
	if err != nil || !strings.HasPrefix(cap1.Name, "Captura ") || !strings.HasSuffix(cap1.Name, ".png") || !strings.HasPrefix(cap1.Path, a.pegadoDir()) {
		t.Fatalf("captura: %+v %v", cap1, err)
	}
	raro, _ := a.SavePasted(`..\..\malo.exe`, base64.StdEncoding.EncodeToString([]byte("x")))
	if filepath.Ext(raro.Path) != ".png" {
		t.Errorf("solo imágenes: %s", raro.Path)
	}
	a.DropPasted(raro.Path)
	if _, err := os.Stat(raro.Path); err == nil {
		t.Error("al quitarla se borra")
	}
	a.DropPasted(suyo)
	a.DropPasted(a.pegadoDir())
	a.DropPasted(filepath.Join(a.pegadoDir(), "..", "settings.json"))
	if _, err := os.Stat(cap1.Path); err != nil {
		t.Fatal("solo se borra lo que se dice")
	}
	_, bid, err := a.sendTo(room, "", []string{cap1.Path, suyo})
	if err != nil {
		t.Fatal(err)
	}
	a.limpiaPegado()
	if _, err := os.Stat(cap1.Path); err != nil {
		t.Error("la que está en un envío no se limpia")
	}
	a.DeleteBundle(room, bid)
	if _, err := os.Stat(cap1.Path); err == nil {
		t.Error("al retirar el envío se borra la captura")
	}
	if _, err := os.Stat(suyo); err != nil {
		t.Error("los archivos del usuario no se tocan nunca")
	}
	cap2, _ := a.SavePasted("a.jpg", base64.StdEncoding.EncodeToString(foto(4, 4)))
	id, _, _ := a.sendTo("", "", []string{cap2.Path})
	a.DeleteRoom(id)
	if _, err := os.Stat(cap2.Path); err == nil {
		t.Error("al borrar el chat, también")
	}
}

func TestContarCarpeta(t *testing.T) {
	d := t.TempDir()
	for i := range 50 {
		write(t, filepath.Join(d, "G", fmt.Sprint(i, ".txt")), "x")
	}
	sh, faltan, err := buildShareCon(context.Background(), []string{filepath.Join(d, "G"), filepath.Join(d, "no-esta.txt")}, func(int) {})
	if err != nil || len(sh.Files) != 50 || faltan != 1 {
		t.Errorf("%v %d", err, faltan)
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, _, err := buildShareCon(ctx, []string{filepath.Join(d, "G")}, nil); !errors.Is(err, context.Canceled) {
		t.Errorf("al cancelar se para: %v", err)
	}
	if cuantos(1, "archivo", "archivos") != "1 archivo" || cuantos(12400, "archivo", "archivos") != "12.400 archivos" || miles(0) != "0" || miles(1000000) != "1.000.000" {
		t.Error("cuentas mal escritas")
	}
}

func TestDondeCae(t *testing.T) {
	a, _, room := chatCon(t)
	otro := a.rooms.Create("Otro").ID
	a.activeRoom = room
	a.SetDropTarget(otro)
	if d := a.dondeCae(); d != otro {
		t.Errorf("encima de otro chat va a ese: %q", d)
	}
	if d := a.dondeCae(); d != room {
		t.Errorf("la siguiente, al abierto: %q", d)
	}
	a.SetDropTarget("+")
	if d := a.dondeCae(); d != "" {
		t.Errorf("sobre «+», uno nuevo: %q", d)
	}
	a.SetDropTarget("ya-no-existe")
	if d := a.dondeCae(); d != room {
		t.Errorf("uno que ya no existe: %q", d)
	}
	// Lo que no tiene ruta no se envía, pero gasta el destino: lo siguiente no va a esa persona.
	a.SetDropTarget(otro)
	if _, p := a.sueltan([]string{""}); len(p) != 0 {
		t.Errorf("sin ruta no hay nada que enviar: %q", p)
	}
	suyo := write(t, filepath.Join(t.TempDir(), "a.txt"), "x")
	if d, p := a.sueltan([]string{suyo}); d != room || len(p) != 1 {
		t.Errorf("lo siguiente va al abierto: %q %q", d, p)
	}
	a.settings.RecvDir = t.TempDir()
	if d := a.recvDirOf(room); d != a.settings.RecvDir {
		t.Errorf("sin nada recibido se abre la de todos: %s", d)
	}
	os.MkdirAll(filepath.Join(a.settings.RecvDir, "Viaje"), 0o755)
	if d := a.recvDirOf(room); filepath.Base(d) != "Viaje" {
		t.Errorf("la del chat: %s", d)
	}
}

func TestAvisosDeWindows(t *testing.T) {
	a, _, room := chatCon(t)
	var vistos []aviso
	delante := false
	a.avisa = func(v aviso) { vistos = append(vistos, v) }
	a.delante = func() bool { return delante }
	m, _, _ := a.rooms.Join(room, strings.Repeat("a", 48), `<Luis> & "co"`)
	b, _ := a.Offer(room, m, []offerFile{{"Fotos/a.jpg", 1 << 20}, {"Fotos/b.jpg", 1 << 20}})
	if len(vistos) != 1 || len(vistos[0].Botones) != 2 || vistos[0].Texto != "Fotos · 2 archivos · 2,0 MB" || vistos[0].Bundle != b.ID {
		t.Fatalf("aviso: %+v", vistos)
	}
	var doc struct {
		Launch string   `xml:"launch,attr"`
		Text   []string `xml:"visual>binding>text"`
		Action []struct {
			Content   string `xml:"content,attr"`
			Arguments string `xml:"arguments,attr"`
		} `xml:"actions>action"`
	}
	if err := xml.Unmarshal([]byte(avisoXML(vistos[0])), &doc); err != nil {
		t.Fatalf("no es XML: %v", err)
	}
	if doc.Text[0] != `<Luis> & "co" quiere mandarte algo` || doc.Action[0].Content != "Descargar" || doc.Action[1].Content != "Rechazar" {
		t.Errorf("%+v", doc)
	}
	a.avisoPulsado(doc.Action[0].Arguments)
	if s := elEnvio(a, room, b.ID).Status; s != "accepted" {
		t.Errorf("«Descargar» lo deja en %q", s)
	}
	a.avisoPulsado(doc.Action[1].Arguments) // un aviso viejo no para lo que ya está en marcha
	if s := elEnvio(a, room, b.ID).Status; s != "accepted" {
		t.Errorf("«Rechazar» a destiempo lo deja en %q", s)
	}
	b2, _ := a.Offer(room, m, []offerFile{{"x.txt", 5}})
	a.avisoPulsado(avisoArgs(hazRechazar, room, b2.ID))
	if s := elEnvio(a, room, b2.ID).Status; s != "rejected" {
		t.Errorf("«Rechazar» lo deja en %q", s)
	}
	// Con la ventana delante no hace falta; y lo que se acepta solo no pregunta nada.
	vistos, delante = nil, true
	a.Offer(room, m, []offerFile{{"y.txt", 5}})
	delante = false
	a.SetRoomAuto(room, "on")
	a.Offer(room, m, []offerFile{{"z.txt", 5}})
	if len(vistos) != 0 {
		t.Errorf("avisos de más: %+v", vistos)
	}
	// Mensajes: solo si la ventana está escondida, y sin repetir.
	a.avisaMensaje(room, "Luis", "hola")
	a.hidden.Store(true)
	a.avisaMensaje(room, "Luis", "¿estás?")
	a.avisaMensaje(room, "Luis", "???")
	if len(vistos) != 1 || vistos[0].Texto != "¿estás?" || len(vistos[0].Botones) != 0 {
		t.Errorf("mensajes: %+v", vistos)
	}
	a.settings.Sounds = false
	a.fuera(aviso{Titulo: "x"})
	if !vistos[1].Callado || !strings.Contains(avisoXML(vistos[1]), `silent="true"`) {
		t.Error("sin sonidos, el aviso tampoco suena")
	}
	if got := pathArgs([]string{"-Embedding", "--tray", `C:\a.txt`}); len(got) != 1 || got[0] != `C:\a.txt` {
		t.Errorf("lo que añade Windows no son archivos: %q", got)
	}
}

func TestBuscarEnTodo(t *testing.T) {
	a, _, room := chatCon(t)
	otro := a.rooms.Create("Canción de cuna").ID
	a.SendText(room, "Nos vemos en la estación de Málaga a las ocho, y trae los bocadillos para todos, que el viaje es largo")
	a.SendText(room, "vale")
	sh, _ := a.shares.Create([]string{write(t, filepath.Join(t.TempDir(), "Presupuesto ñandú.pdf"), "x")}, room)
	m := newMessage("host", "out")
	m.Bundle = sh.ID
	a.post(room, m, false)
	busca := func(q string) string {
		var out []string
		for _, h := range a.Search(q) {
			out = append(out, fmt.Sprintf("%s|%s|%v", map[string]string{room: "viaje", otro: "cancion"}[h.ID], h.Text, h.File))
		}
		return strings.Join(out, " ; ")
	}
	for q, want := range map[string]string{
		"cancion":  "cancion||false",
		"MALAGA":   "viaje|…vemos en la estación de Málaga a las ocho, y trae los bocadillos para todos, que el viaje …|false",
		"nandu":    "viaje|Presupuesto ñandú.pdf|true",
		"no está":  "",
		"   ":      "",
		"estación": "viaje|Nos vemos en la estación de Málaga a las ocho, y trae los bocadillos para todos, que…|false",
	} {
		if got := busca(q); got != want {
			t.Errorf("%q\n  sale   %s\n  quería %s", q, got, want)
		}
	}
}

func TestCodigoQR(t *testing.T) {
	// Comprobado módulo a módulo con otra librería: aquí, que no cambie.
	for text, want := range map[string]string{
		"https://uno-dos-tres.trycloudflare.com/r/AbCdEfGhIjKlMnOp": "33:39a3710829a9",
		"A":                              "21:cd2f32822de2",
		strings.Repeat("0123456789", 60): "93:093d231fd80f",
	} {
		q, err := qrEncode(text)
		if err != nil {
			t.Fatal(err)
		}
		h := sha256.New()
		for _, row := range q.dark {
			for _, on := range row {
				fmt.Fprint(h, on)
			}
		}
		if got := fmt.Sprintf("%d:%x", q.size, h.Sum(nil)[:6]); got != want {
			t.Errorf("%.20s: %s", text, got)
		}
	}
	a := &App{}
	if s := a.QR("https://x.test/r/a"); !strings.Contains(s, `fill="#fff"`) || !strings.Contains(s, `fill="#111"`) || !strings.Contains(s, `viewBox="0 0 33 33"`) {
		t.Errorf("%.200s", s)
	}
	if a.QR(strings.Repeat("x", 5000)) != "" {
		t.Error("uno demasiado largo no se puede dibujar")
	}
}

func TestAlCerrar(t *testing.T) {
	t.Setenv("TURBOQA", "1")
	a, _ := appEntera(t)
	llamadas := []bool{}
	antes := ponInicio
	ponInicio = func(on bool) error { llamadas = append(llamadas, on); return nil }
	defer func() { ponInicio = antes }()
	s := a.getSettings()
	if s.OnClose != "" || s.AutoStart || !s.Minis {
		t.Errorf("de entrada: %+v", s)
	}
	s.AutoStart, s.OnClose = true, "tray"
	if err := a.SaveSettings(s); err != nil {
		t.Fatal(err)
	}
	s.OnClose = "otra cosa"
	a.SaveSettings(s)
	if a.getSettings().OnClose != "" || len(llamadas) != 1 || !llamadas[0] {
		t.Errorf("%q %v", a.getSettings().OnClose, llamadas)
	}
	// Sitio y tamaño de la ventana.
	if _, ok := a.leeSitio(); ok {
		t.Error("aún no hay nada guardado")
	}
	saveJSON(a.sitioPath(), sitio{X: -900, Y: 40, W: 1100, H: 700, Max: true})
	if v, ok := a.leeSitio(); !ok || v.W != 1100 || !v.Max {
		t.Errorf("%+v %v", v, ok)
	}
	saveJSON(a.sitioPath(), sitio{W: 3, H: 3})
	if _, ok := a.leeSitio(); ok {
		t.Error("una ventana de 3 puntos no vale")
	}
}

// El QA pulsa todos los botones, también los que encienden Cloudflare y el router: con él
// nada de eso puede salir de este PC.
func TestEnPruebasNoSaleNada(t *testing.T) {
	t.Setenv("TURBOQA", "1")
	tn := newTunnel(t.TempDir(), "x", func() {})
	tn.Start(1, "", "")
	if s := tn.State(); s.Status != "error" || tn.cancel != nil {
		t.Errorf("el túnel se ha puesto en marcha: %+v", s)
	}
	d := newDirect("x", nil)
	if g, ext := d.attempt(context.Background(), 1, true, false); g != nil || ext != 0 || d.State().Status != "noupnp" {
		t.Errorf("se ha tocado el router: %+v", d.State())
	}
	// Ni siquiera para cerrar un puerto que se quedó abierto la vez anterior.
	d.recordPath = filepath.Join(t.TempDir(), "upnp.json")
	d.saveRecord(upnpRecord{Ext: 1, Internal: 1, Local: "192.0.2.1"})
	t0 := time.Now()
	d.attempt(context.Background(), 1, false, false)
	if time.Since(t0) > time.Second {
		t.Errorf("ha estado buscando el router %v", time.Since(t0))
	}
}

// ---------- repaso ----------

// Todas las direcciones a mano, como lo haría quien quiera colarse. Ninguna puede dar nada ni
// cambiar nada a quien se ha quitado, a quien llega tarde, a quien tiene el enlace de antes ni a
// quien se hace pasar por otra persona del chat.
func TestNadieSeCuela(t *testing.T) {
	a, srv, room := chatCon(t)
	d := t.TempDir()
	f := filepath.Join(d, "Fotos")
	os.MkdirAll(f, 0o755)
	os.WriteFile(filepath.Join(f, "secreta.png"), foto(60, 60), 0o644)
	write(t, filepath.Join(f, "b.txt"), "secreto")
	sh, _ := a.shares.Create([]string{f}, room)
	a.SendText(room, "secreto")
	luis, marta := gente(t, srv, room, 0), gente(t, srv, room, 1)
	luis.entra("Luis", nil)
	marta.entra("Marta", nil)
	ofrece := func(p *persona) string {
		_, b := p.api("POST", "/offer", map[string]any{"mid": p.mid, "files": []offerFile{{"suyo.png", 5}}})
		var of struct{ Bundle string }
		json.Unmarshal(b, &of)
		return of.Bundle
	}
	deLuis := ofrece(luis)
	a.AcceptIn(room, deLuis)

	// prueba llama a todo como p, con ese id y ese pase en las descargas, y dice lo que se cuela.
	prueba := func(quien string, p *persona, url, pid, pase string) {
		t.Helper()
		p.url = url
		hay := func() string { v, _ := a.GetRoom(room); return fmt.Sprint(len(v.Messages), len(v.Members)) }
		antes := hay()
		for _, x := range []struct {
			m, path string
			body    any
		}{
			{"GET", "/poll?since=-1&p=2", nil}, {"GET", "/poll?since=0&p=2&mid=" + p.mid, nil}, {"GET", "/history?before=x", nil},
			{"POST", "/msg", map[string]string{"mid": p.mid, "text": "hola"}}, {"POST", "/typing", map[string]string{"mid": p.mid}},
			{"POST", "/offer", map[string]any{"mid": p.mid, "files": []offerFile{{"x.txt", 1}}}},
			{"GET", "/in/" + deLuis, nil}, {"PUT", "/in/" + deLuis + "/0?off=0", []byte("malo!")}, {"PUT", "/in/" + deLuis + "/mini/0", foto(8, 8)},
			{"POST", "/in/" + deLuis + "/cancel", nil},
		} {
			if c, b := p.api(x.m, x.path, x.body); c < 400 {
				t.Errorf("%s: %s %s da %d %.80s", quien, x.m, x.path, c, b)
			}
		}
		if _, b := p.api("GET", "", nil); bytes.Contains(b, []byte("secret")) || bytes.Contains(b, []byte("Luis")) {
			t.Errorf("%s ve el chat: %.200s", quien, b)
		}
		for _, x := range []string{"/api/s/%s", "/api/s/%s?n=5", "/d/%s/0", "/d/%s/1", "/c/%s/0?o=0&l=4", "/m/%s?f=0,1", "/z/%s", "/z/%s?f=1", "/t/%s/0", "/t/%s/0?s=g"} {
			sep := "?"
			if strings.Contains(x, "?") {
				sep = "&"
			}
			for _, q := range []string{"", sep + "m=" + pid, sep + "m=" + pid + "&k=" + pase, sep + "m=" + pid + "&k="} {
				if c, b := p.pide("GET", fmt.Sprintf(x, sh.ID)+q, nil); c != 403 {
					t.Errorf("%s: %s%s da %d %.60q", quien, x, q, c, b)
				}
			}
		}
		if hay() != antes || elEnvio(a, room, deLuis).Status != "accepted" {
			t.Errorf("%s ha cambiado algo en el chat", quien)
		}
	}

	a.Kick(room, marta.me.Me.PID)
	prueba("la que se ha quitado", marta, room, marta.me.Me.PID, marta.me.Pase)
	prueba("con el id de Luis y su pase viejo", marta, room, luis.me.Me.PID, marta.me.Pase)
	if c, _ := marta.entra("Otra vez", nil); c != 403 {
		t.Errorf("la quitada vuelve a entrar: %d", c)
	}
	muda := gente(t, srv, room, 1)
	muda.mid = "" // sin decir en la cabecera quién es
	if c, _ := muda.entra("Otra vez", map[string]string{"mid": marta.mid}); c != 403 {
		t.Errorf("la quitada vuelve a entrar sin la cabecera: %d", c)
	}
	a.ChangeLink(room)
	nueva := gente(t, srv, room, 4)
	prueba("alguien nuevo con el enlace de antes", nueva, room, "", "")
	if c, _ := nueva.entra("Nueva", nil); c != 404 {
		t.Errorf("con el enlace de antes no entra nadie nuevo: %d", c)
	}
	a.SetRoomKey(room, "playa 2026")
	sinClave := gente(t, srv, room, 5)
	prueba("sin la clave", sinClave, a.accesos.Codigo(room), "", "")
	if c, _ := sinClave.entra("Nadie", map[string]string{"reto": "x.y.z", "prueba": ""}); c != 403 {
		t.Errorf("sin la clave no se entra: %d", c)
	}
	// Pasada la fecha, ni los de dentro.
	a.accesos.Cambia(room, func(c *Acceso) bool { c.Hasta = time.Now().UnixMilli() - 1; return true })
	prueba("Luis, con el chat cerrado", luis, a.accesos.Codigo(room), luis.me.Me.PID, luis.me.Pase)
}

// Si no se puede leer quién puede entrar, no entra nadie: ni los de la clave ni los de fuera.
func TestSinSaberQuienEntra(t *testing.T) {
	a, srv, room := chatCon(t)
	luis := gente(t, srv, room, 0)
	luis.entra("Luis", nil)
	sh, _ := a.shares.Create([]string{write(t, filepath.Join(t.TempDir(), "a.txt"), "hola")}, room)
	if err := a.SetRoomKey(room, "playa 2026"); err != nil {
		t.Fatal(err)
	}
	p, err := windows.UTF16PtrFromString(a.accesos.path)
	if err != nil {
		t.Fatal(err)
	}
	// Otro programa lo tiene cogido, como un antivirus al encender el PC.
	h, err := windows.CreateFile(p, windows.GENERIC_READ, 0, nil, windows.OPEN_EXISTING, 0, 0)
	if err != nil {
		t.Fatal(err)
	}
	suelta := sync.OnceFunc(func() { windows.CloseHandle(h) })
	defer suelta()
	a.accesos = newAccesoStore(a.dir)
	avisoDatos()
	if c, _ := gente(t, srv, room, 1).entra("Nadie", nil); c != 503 {
		t.Errorf("entra sin clave: %d", c)
	}
	if c, _ := luis.pide("GET", "/d/"+sh.ID+"/0", nil); c != 503 {
		t.Errorf("baja sin pase: %d", c)
	}
	a.accesos.Cambia(room, func(c *Acceso) bool { c.Entro = "x"; return true })
	suelta()
	a.accesos.probar = time.Time{}
	if c, _ := gente(t, srv, room, 1).entra("Nadie", nil); c != 403 {
		t.Errorf("en cuanto se puede leer, vuelve a pedir la clave: %d", c)
	}
	if c, _ := luis.api("GET", "", nil); c != 200 {
		t.Errorf("y Luis sigue dentro: %d", c)
	}
}

// Dos personas de la misma casa salen a internet con la misma IP.
func TestDosEnLaMismaCasa(t *testing.T) {
	a, srv, room := chatCon(t)
	sh, _ := a.shares.Create([]string{write(t, filepath.Join(t.TempDir(), "a.txt"), "hola")}, room)
	for i, n := range []string{"Luis", "Marta"} {
		p := gente(t, srv, room, byte(i))
		p.entra(n, nil)
		if c, _ := p.pide("GET", "/d/"+sh.ID+"/0?m="+p.me.Me.PID, nil); c != 200 {
			t.Fatal(c)
		}
	}
	a.tracker.Tick()
	var out []string
	for _, e := range a.GetDeliveries(room, sh.ID).List {
		out = append(out, e.Name+":"+e.State)
	}
	if slices.Sort(out); fmt.Sprint(out) != "[Luis:enviado Marta:enviado]" {
		t.Errorf("lo tienen los dos: %v", out)
	}
}

func TestMiniaturasConMuchas(t *testing.T) {
	t.Setenv("TURBOQA", "1")
	// Con la cola llena se espera: la foto no se queda sin enseñar.
	d := t.TempDir()
	m := newMinis()
	var mal atomic.Int32
	var wg sync.WaitGroup
	for i := range miniCola * 3 {
		f := filepath.Join(d, fmt.Sprint(i, ".png"))
		os.WriteFile(f, foto(40, 40), 0o644)
		wg.Go(func() {
			if b, err := m.de(f, miniPeq); err != nil || len(b) == 0 {
				mal.Add(1)
			}
		})
	}
	wg.Wait()
	if mal.Load() != 0 || len(m.curso) != 0 {
		t.Errorf("%d de %d sin miniatura; a medias %d", mal.Load(), miniCola*3, len(m.curso))
	}
	// Una de fuera que dice ser enorme no se abre: abierta ocuparía cientos de MB.
	gris := image.NewGray(image.Rect(0, 0, 5000, 5000))
	var b bytes.Buffer
	png.Encode(&b, gris)
	if b.Len() > miniSubida || m.subida("x", 0, b.Bytes()) == nil {
		t.Errorf("se ha abierto una de 25 millones de puntos (%d bytes)", b.Len())
	}
	// Reducir por tiras da lo mismo en todos los tamaños, también con transparencia.
	src := image.NewNRGBA(image.Rect(3, 5, 3+997, 5+613))
	for i := range src.Pix {
		src.Pix[i] = byte(i * 7)
	}
	img := encoge(src, 100)
	if img.Bounds().Dx() != 100 || img.Bounds().Dy() != 61 {
		t.Fatalf("tamaño: %v", img.Bounds())
	}
	for _, y := range []int{0, 30, 60} {
		y0, y1 := y*613/61, (y+1)*613/61
		sum, n := 0, 0
		for sy := y0; sy < y1; sy++ {
			for sx := 50 * 997 / 100; sx < 51*997/100; sx++ {
				c := src.NRGBAAt(3+sx, 5+sy)
				sum += 255 - (255-int(c.R))*int(c.A)/255
				n++
			}
		}
		if r, _, _, _ := img.At(50, y).RGBA(); max(int(r>>8)-sum/n, sum/n-int(r>>8)) > 2 {
			t.Errorf("fila %d: %d, quería %d", y, r>>8, sum/n)
		}
	}
}

// Un nombre larguísimo se guarda con su extensión y cabe en el disco.
func TestNombreLargo(t *testing.T) {
	dir := t.TempDir()
	for _, c := range []struct{ n, acaba string }{
		{strings.Repeat("vacaciones ", 30) + ".jpg", ".jpg"},
		{strings.Repeat("🏖", 200) + ".heic", "🏖.heic"},
		{"a" + strings.Repeat("🏖", 200) + ".heic", "🏖.heic"},
		{strings.Repeat("b", 300), "b"},
		{strings.Repeat(". ", 200) + strings.Repeat("e", 40), "_"},
		{"x" + strings.Repeat(". ", 200) + "fin", "x. fin"},
		{strings.Repeat("c", 200) + "." + strings.Repeat("d", 200), "c"},
	} {
		n := safeComponent(c.n)
		if !strings.HasSuffix(n, c.acaba) || len(utf16.Encode([]rune(n))) > 180 || strings.ContainsRune(n, '\uFFFD') {
			t.Errorf("%.20q → %q", c.n, n)
		}
		if err := os.WriteFile(filepath.Join(dir, n+".turbosend-part"), nil, 0o644); err != nil {
			t.Errorf("no cabe en el disco: %v", err)
		}
	}
	if n := safeComponent("informe.final.pdf"); n != "informe.final.pdf" {
		t.Errorf("cambia un nombre normal: %q", n)
	}
}

func TestProgramaCambiado(t *testing.T) {
	d := t.TempDir()
	f := write(t, filepath.Join(d, "x.exe"), "uno")
	antes, _ := os.Stat(f)
	if igual, _ := os.Stat(f); cambiado(antes, igual) || cambiado(nil, igual) || cambiado(antes, nil) {
		t.Error("sin tocarlo no ha cambiado")
	}
	os.Rename(f, f+".old")
	write(t, f, "el nuevo")
	ahora, _ := os.Stat(f)
	if !cambiado(antes, ahora) {
		t.Error("TurboSETUP ha puesto otro")
	}
	// Solo se cambia por la nueva si la acaban de mandar cerrar y no hay nada a medias.
	a, _, _ := chatCon(t)
	a.exe = ahora // no es el de la prueba: como si lo hubieran cambiado
	a.hidden.Store(true)
	if a.acabaDeActualizarse() {
		t.Error("llevaba tiempo junto al reloj: reabrir cambiaría el enlace sin que nadie lo pida")
	}
	a.cerrada = time.Now()
	if !a.acabaDeActualizarse() {
		t.Error("la acaban de cerrar para actualizarla")
	}
	a.tracker.Get("x", func() *Transfer { return &Transfer{Dir: "out"} })
	if a.acabaDeActualizarse() {
		t.Error("con algo a medias no se cierra")
	}
	esperaALaDeAntes([]string{"--tras=no", "--tras=0", "a.txt"}) // no se queda esperando
	if got := pathArgs([]string{"--tras=12"}); len(got) != 0 {
		t.Errorf("no es un archivo: %q", got)
	}
}
