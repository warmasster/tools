package main

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/binary"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"sort"
	"strings"
	"testing"
	"time"
)

// appEntera: una app entera en una carpeta temporal, sin ventana, sin red y sin túnel.
func appEntera(t *testing.T) (*App, http.Handler) {
	t.Helper()
	dir := t.TempDir()
	a := &App{dir: dir, settings: defaultSettings()}
	a.settings.RecvDir = filepath.Join(dir, "recibidos")
	a.shares = newShareStore(dir)
	a.rooms = newRoomStore(dir)
	a.hub = newHub()
	a.accesos, a.entregas, a.minis = newAccesoStore(dir), newEntregaStore(dir), newMinis()
	a.tracker = newTracker(a.enviado)
	a.tunnel = newTunnel(dir, "x", nil)
	a.direct = newDirect("x", nil)
	a.server = newPublicServer(a)
	t.Cleanup(a.rooms.Close)
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/s/{id}", a.server.handleInfo)
	mux.HandleFunc("GET /c/{id}/{i}", a.server.handleChunk)
	mux.HandleFunc("GET /m/{id}", a.server.handleBatch)
	mux.HandleFunc("GET /z/{id}", a.server.handleZip)
	return a, mux
}

func write(t *testing.T, path, text string) string {
	t.Helper()
	os.MkdirAll(filepath.Dir(path), 0o755)
	if err := os.WriteFile(path, []byte(text), 0o644); err != nil {
		t.Fatal(err)
	}
	return path
}

func get(t *testing.T, h http.Handler, url string) (code int, body []byte, head http.Header) {
	t.Helper()
	srv := httptest.NewServer(h)
	defer srv.Close()
	r, err := http.Get(srv.URL + url)
	if err != nil {
		t.Fatal(err)
	}
	defer r.Body.Close()
	b, _ := io.ReadAll(r.Body)
	return r.StatusCode, b, r.Header
}

func unzip(t *testing.T, b []byte) map[string]string {
	t.Helper()
	z, err := zip.NewReader(bytes.NewReader(b), int64(len(b)))
	if err != nil {
		t.Fatal(err)
	}
	out := map[string]string{}
	for _, f := range z.File {
		rc, err := f.Open()
		if err != nil {
			t.Fatal(err)
		}
		x, err := io.ReadAll(rc)
		rc.Close()
		if err != nil {
			t.Fatal(err)
		}
		if _, dup := out[f.Name]; dup {
			t.Fatalf("«%s» va dos veces en el ZIP", f.Name)
		}
		out[f.Name] = string(x)
	}
	return out
}

// Un archivo que cambia o desaparece después de mandarlo: va como está ahora, y el resto
// de la carpeta llega igual.
func TestCarpetaQueCambia(t *testing.T) {
	a, h := appEntera(t)
	src := t.TempDir()
	doc := write(t, filepath.Join(src, "P", "doc.txt"), "v1")
	gone := write(t, filepath.Join(src, "P", "borrado.txt"), "adiós")
	write(t, filepath.Join(src, "P", "vacio.txt"), "")
	sh, err := a.shares.Create([]string{filepath.Join(src, "P")}, "")
	if err != nil {
		t.Fatal(err)
	}
	write(t, doc, "versión 2, más larga")
	os.Remove(gone)

	var info struct {
		Total int64
		Files []infoFile
	}
	_, b, _ := get(t, h, "/api/s/"+sh.ID)
	json.Unmarshal(b, &info)
	idx := map[string]int{}
	for i, f := range info.Files {
		idx[f.Rel] = i
	}
	if !info.Files[idx["P/borrado.txt"]].Missing || info.Files[idx["P/doc.txt"]].Size != 22 || info.Total != 22 {
		t.Fatalf("%+v", info)
	}
	if _, b, _ = get(t, h, "/z/"+sh.ID); true {
		if got := unzip(t, b); !reflect.DeepEqual(got, map[string]string{"P/doc.txt": "versión 2, más larga", "P/vacio.txt": ""}) {
			t.Fatalf("ZIP: %q", got)
		}
	}
	// En tandas: tamaño de ahora, datos y CRC; el que falta, marcado.
	_, b, _ = get(t, h, "/m/"+sh.ID+"?f=0,1,2")
	got := map[int]string{}
	for i := 0; len(b) > 0; i++ {
		n := binary.BigEndian.Uint32(b)
		b = b[4:]
		if n == batchMissing {
			got[i] = "FALTA"
			continue
		}
		got[i] = string(b[:n])
		b = b[n+4:]
	}
	if got[idx["P/borrado.txt"]] != "FALTA" || got[idx["P/doc.txt"]] != "versión 2, más larga" || len(got) != 3 {
		t.Fatalf("tanda: %v", got)
	}
	// Por tramos: si cambia a mitad se dice, y si solo crece se sigue.
	tag := info.Files[idx["P/doc.txt"]].V
	u := "/c/" + sh.ID + "/" + string(rune('0'+idx["P/doc.txt"])) + "?off=0&len=22&v=" + tag
	if c, _, _ := get(t, h, u); c != 200 {
		t.Fatalf("sin cambios: %d", c)
	}
	write(t, doc, "versión 2, más larga y sigue")
	if c, _, _ := get(t, h, u); c != 200 {
		t.Fatalf("si solo crece: %d", c)
	}
	write(t, doc, "corta")
	if c, _, hd := get(t, h, u); c != 409 || hd.Get("X-Motivo") != motivoCambiado {
		t.Fatalf("si cambia: %d %q", c, hd.Get("X-Motivo"))
	}
	os.Remove(doc)
	if c, _, hd := get(t, h, u); c != 410 || hd.Get("X-Motivo") != motivoFalta {
		t.Fatalf("si falta: %d %q", c, hd.Get("X-Motivo"))
	}
}

func TestNombresQueChocanAlMandar(t *testing.T) {
	a, h := appEntera(t)
	src := t.TempDir()
	sh, err := a.shares.Create([]string{write(t, filepath.Join(src, "1", "a.txt"), "uno"), write(t, filepath.Join(src, "2", "a (2).txt"), "dos"), write(t, filepath.Join(src, "3", "A.txt"), "tres")}, "")
	if err != nil {
		t.Fatal(err)
	}
	_, b, _ := get(t, h, "/z/"+sh.ID)
	if got := unzip(t, b); len(got) != 3 {
		t.Fatalf("%q", got)
	}
}

func guest(t *testing.T, a *App, room string) *Member {
	t.Helper()
	m, _, err := a.rooms.Join(room, "0123456789abcdef0123456789", "Luis")
	if err != nil {
		t.Fatal(err)
	}
	return m
}

// Dos archivos con el mismo nombre en un envío llegan los dos, enteros.
func TestDosIgualesAlRecibir(t *testing.T) {
	a, _ := appEntera(t)
	r := a.rooms.Create("Fotos")
	b, err := a.Offer(r.ID, guest(t, a, r.ID), []offerFile{{"foto.jpg", 3}, {"foto.jpg", 3}, {"FOTO.JPG", 4}, {"d/x", 1}, {"d/X", 1}})
	if err != nil {
		t.Fatal(err)
	}
	if err := a.AcceptIn(r.ID, b.ID); err != nil {
		t.Fatal(err)
	}
	want := []string{"uno", "dos", "tres", "4", "5"}
	for i, s := range want {
		if err := a.receiveChunk(r.ID, b.ID, i, 0, []byte(s)); err != nil {
			t.Fatal(i, err)
		}
	}
	var got []string
	filepath.WalkDir(a.settings.RecvDir, func(p string, d os.DirEntry, _ error) error {
		if !d.IsDir() {
			x, _ := os.ReadFile(p)
			got = append(got, string(x))
		}
		return nil
	})
	sort.Strings(got)
	if !reflect.DeepEqual(got, []string{"4", "5", "dos", "tres", "uno"}) {
		t.Fatalf("llega %q", got)
	}
}

// Una oferta con muchísimos nombres iguales no deja la app parada.
func TestMuchosIguales(t *testing.T) {
	a, _ := appEntera(t)
	r := a.rooms.Create("x")
	files := make([]offerFile, 20000)
	for i := range files {
		files[i] = offerFile{"a/b.txt", 1}
	}
	b, err := a.Offer(r.ID, guest(t, a, r.ID), files)
	if err != nil {
		t.Fatal(err)
	}
	t0 := time.Now()
	if err := a.AcceptIn(r.ID, b.ID); err != nil {
		t.Fatal(err)
	}
	if d := time.Since(t0); d > 5*time.Second {
		t.Fatalf("tarda %v", d)
	}
}

// Ni al borrar el chat ni al cancelar queda nada a medias en el disco.
func TestNoQuedanRestos(t *testing.T) {
	for _, how := range []string{"borrar el chat", "cancelar"} {
		a, _ := appEntera(t)
		r := a.rooms.Create("Viaje")
		b, _ := a.Offer(r.ID, guest(t, a, r.ID), []offerFile{{"Fotos/dia 1/a.jpg", 2}, {"Fotos/dia 2/b.jpg", 2}, {"Fotos/c.jpg", 2}})
		if err := a.AcceptIn(r.ID, b.ID); err != nil {
			t.Fatal(err)
		}
		for i := 0; i < 2; i++ {
			if err := a.receiveChunk(r.ID, b.ID, i, 0, []byte("xx")); err != nil {
				t.Fatal(err)
			}
		}
		if how == "cancelar" {
			a.CancelIn(r.ID, b.ID)
		} else {
			a.DeleteRoom(r.ID)
		}
		base := filepath.Join(a.settings.RecvDir, "Viaje")
		left, err := os.ReadDir(base)
		if err != nil || len(left) != 0 {
			t.Errorf("al %s queda %v (%v)", how, left, err)
		}
	}
}

func TestLeerNoSubeElChat(t *testing.T) {
	a, _ := appEntera(t)
	r := a.rooms.Create("Viejo")
	m := newMessage("host", "text")
	m.Time = 1000
	a.rooms.Post(r.ID, m, true)
	a.MarkRead(r.ID)
	a.RenameRoom(r.ID, "Fotos de la boda de Marta y Luis en Sevilla")
	v, _ := a.roomView(r.ID, false, "")
	if v.Updated != 1000 || v.Unread != 0 || v.Name != "Fotos de la boda de Marta y Luis en Sevilla" {
		t.Fatalf("%+v", v)
	}
}

func TestSinNadaQueMandarNoHayChat(t *testing.T) {
	a, _ := appEntera(t)
	if _, _, err := a.sendTo("", "", []string{t.TempDir()}); err == nil || len(a.rooms.IDs()) != 0 {
		t.Fatalf("%v, chats: %d", err, len(a.rooms.IDs()))
	}
	id, bid, err := a.sendTo("", "", []string{write(t, filepath.Join(t.TempDir(), "hola.txt"), "x")})
	if v, _ := a.roomView(id, false, ""); err != nil || v.Name != "hola.txt" || a.shares.Get(bid).RoomID != id {
		t.Fatalf("%v %+v", err, v)
	}
}

func TestAjustesQueNoValen(t *testing.T) {
	ok := defaultSettings()
	for name, f := range map[string]func(*Settings){
		"puerto 80": func(s *Settings) { s.Port = 80 }, "límite negativo": func(s *Settings) { s.AutoLimitGB = -5 },
		"sin token": func(s *Settings) { s.TunnelHost = "a.es" }, "sin dirección": func(s *Settings) { s.TunnelToken = "x" },
	} {
		s := ok
		f(&s)
		if s.check() == nil {
			t.Errorf("%s: se da por bueno", name)
		}
	}
	if err := ok.check(); err != nil {
		t.Error(err)
	}
}

func TestQueSeAbreConUnClic(t *testing.T) {
	for _, n := range []string{"foto.JPG", "informe.pdf", "carta.docx", "peli.mkv", "todo.zip"} {
		if !opensDirect(n) {
			t.Errorf("%s se tiene que abrir", n)
		}
	}
	for _, n := range []string{"a.exe", "a.py", "a.pyw", "a.msp", "a.chm", "a.application", "a.docm", "a.xlsm", "a.html", "a.svg", "a.iso", "a.lnk", "sin extensión", "foto.jpg.scr"} {
		if opensDirect(n) {
			t.Errorf("%s puede ejecutar algo", n)
		}
	}
}

// Si el dominio falla al arrancar se usa el temporal, y al volver el dominio se cambia solo.
func TestElDominioVuelve(t *testing.T) {
	tu := newTunnel(t.TempDir(), "x", nil)
	tu.retryFirst = 10 * time.Millisecond
	up := make(chan struct{})
	tries := 0
	tu.domain = func(ctx context.Context, quiet bool, ready func()) error {
		tries++
		if tries < 3 {
			return errors.New("sin red")
		}
		if !quiet {
			t.Error("se prueba sin el temporal en marcha")
		}
		ready()
		tu.set(func(s *TunnelState) { s.Status, s.Mode = "online", "domain" })
		close(up)
		<-ctx.Done()
		return nil
	}
	tu.quick = func(ctx context.Context) error {
		tu.setQuick(func(s *TunnelState) { s.Status, s.Mode = "online", "quick" })
		<-ctx.Done()
		return nil
	}
	tu.Start(1, "token", "a.es")
	defer tu.Stop()
	select {
	case <-up:
	case <-time.After(5 * time.Second):
		t.Fatal("no lo vuelve a probar")
	}
	tu.setQuick(func(s *TunnelState) { s.Status, s.Mode = "error", "quick" }) // el temporal ya no manda
	if s := tu.State(); s.Mode != "domain" || s.Status != "online" {
		t.Fatalf("%+v", s)
	}
}

func TestVuelveDeUnCorte(t *testing.T) {
	a, _ := appEntera(t)
	r := a.rooms.Create("x")
	guest(t, a, r.ID)
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/r/{room}/poll", a.server.handlePoll)
	_, _, _, _ = a.hub.Since(r.ID, "x", 0)
	t0 := time.Now()
	c, b, _ := get(t, mux, "/api/r/"+r.ID+"/poll?since=0&now=1&mid=0123456789abcdef0123456789")
	if c != 200 || time.Since(t0) > 2*time.Second || !strings.Contains(string(b), `"seq"`) {
		t.Fatalf("%d en %v: %s", c, time.Since(t0), b)
	}
}
