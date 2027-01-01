package main

import (
	"bufio"
	"bytes"
	"context"
	"crypto/tls"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

func conLimite(t *testing.T, n int64) {
	t.Helper()
	speedLimit.set(n)
	t.Cleanup(func() { speedLimit.set(0) })
}

// El límite es para todas juntas, y se reparte por descargas: la de 8 conexiones no le
// quita el sitio a la de una.
func TestLimitShared(t *testing.T) {
	conLimite(t, 2<<20)
	srv := newTestServer(32 << 20)
	u, dir := srv.listen(t), t.TempDir()
	var mu sync.Mutex
	got := map[int]int64{}
	var wg sync.WaitGroup
	t0 := time.Now()
	for _, conns := range []int{8, 1} {
		d := NewDownload(Request{URL: u, Dir: dir, Filename: fmt.Sprintf("con%d.bin", conns), Connections: conns})
		wg.Add(1)
		go func() {
			defer wg.Done()
			d.Run(context.Background())
			mu.Lock()
			got[conns] = d.received.Load()
			mu.Unlock()
		}()
		time.AfterFunc(3*time.Second, d.Pause)
	}
	wg.Wait()
	total := float64(got[8]+got[1]) / time.Since(t0).Seconds() / (2 << 20)
	flojo := 1.0
	if os.Getenv("GITHUB_ACTIONS") != "" { // un servidor compartido: los tiempos bailan
		flojo = 1.5
	}
	if total < 0.6/flojo || total > 1.25*flojo {
		t.Errorf("entre las dos van al %.0f %% del límite", total*100)
	}
	if r := float64(got[8]) / float64(got[1]); r < 0.6/flojo || r > 1.7*flojo {
		t.Errorf("no se reparte: %s con 8 conexiones y %s con una", fmtBytes(got[8]), fmtBytes(got[1]))
	}
}

// Quitar el límite vale al momento para la que ya está bajando, y el archivo sale igual.
func TestLimitLive(t *testing.T) {
	conLimite(t, 256<<10)
	srv := newTestServer(24 << 20)
	t0 := time.Now()
	p, err, _ := run(t, Request{URL: srv.listen(t), Dir: t.TempDir(), Connections: 6}, func(d *Download) {
		time.AfterFunc(700*time.Millisecond, func() { speedLimit.set(0); d.limitChanged() })
	})
	if err != nil {
		t.Fatal(err)
	}
	if fileHash(t, p) != srv.hash(1) {
		t.Error("no es igual")
	}
	if el := time.Since(t0); el < 700*time.Millisecond || el > 20*time.Second {
		t.Errorf("ha tardado %v", el)
	}
}

// Con un límite muy bajo, pausar no espera a que le toque el turno.
func TestLimitPause(t *testing.T) {
	conLimite(t, 8<<10)
	srv := newTestServer(8 << 20)
	d := NewDownload(Request{URL: srv.listen(t), Dir: t.TempDir(), Connections: 8})
	var t0 time.Time
	time.AfterFunc(time.Second, func() { t0 = time.Now(); d.Pause() })
	if _, err := d.Run(context.Background()); !errors.Is(err, ErrPaused) {
		t.Fatalf("debería quedar en pausa: %v", err)
	}
	if el := time.Since(t0); el > 3*time.Second {
		t.Errorf("ha tardado %v en parar", el)
	}
	if n := len(speedLimit.spent); n != 0 {
		t.Errorf("el límite se acuerda de %d descargas que ya no están", n)
	}
}

// Sin límite no se espera ni se guarda nada.
func TestNoLimitIsFree(t *testing.T) {
	l, d := newLimiter(), &Download{}
	if n := l.slice(1 << 20); n != 1<<20 {
		t.Errorf("lee de %d en %d", n, n)
	}
	l.pay(context.Background(), d, 1<<30)
	if len(l.spent) != 0 || l.running {
		t.Error("ha pasado por el reparto")
	}
}

// Un nombre que viene de una web no se sale de la carpeta elegida.
func TestReserveInStaysInside(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "elegida")
	for _, n := range []string{`..\..\fuera.exe`, "../../fuera.exe", `C:\Windows\fuera.exe`, `\\servidor\x\fuera.exe`, "..", ".", "", "CON", "nul.txt", "a:b.txt", "fin. ", "/etc/fuera"} {
		p, err := reserveIn(dir, n)
		if err != nil {
			t.Errorf("%q: %v", n, err)
			continue
		}
		if filepath.Dir(p) != dir || reservedName(filepath.Base(p)) {
			t.Errorf("%q acaba en %s", n, p)
		}
	}
}

// Si la carpeta elegida ya no está (borrada o imposible), se guarda en Descargas y se dice,
// sin volver a crearla. También con un servidor que tiene sus propios avisos.
func TestFolderGone(t *testing.T) {
	base := t.TempDir()
	t.Setenv("TURBOQA", base)
	tapada := filepath.Join(base, "no es una carpeta")
	os.WriteFile(tapada, []byte("x"), 0o644)
	for _, c := range []struct {
		dir     string
		noRange bool
	}{{filepath.Join(tapada, "Vídeos"), false}, {filepath.Join(base, "borrada", "Vídeos"), false}, {filepath.Join(base, "borrada", "Vídeos"), true}} {
		srv := newTestServer(300 << 10)
		srv.noRange = c.noRange
		var avisos []string
		var info Info
		p, err, _ := run(t, Request{URL: srv.listen(t), Dir: c.dir, Connections: 4}, func(d *Download) {
			d.OnNotice = func(s string) { avisos = append(avisos, s) }
			d.OnInfo = func(i Info) { info = i }
		})
		if err != nil {
			t.Fatal(err)
		}
		if filepath.Dir(p) != filepath.Join(base, "Descargas") || fileHash(t, p) != srv.hash(1) {
			t.Errorf("%s acaba en %s", c.dir, p)
		}
		if info.LostDir != c.dir || len(avisos) == 0 || !strings.Contains(avisos[0], "Vídeos»: se guarda en Descargas") {
			t.Errorf("%s: dice %q, y de la carpeta %q", c.dir, avisos, info.LostDir)
		}
	}
	if isDir(filepath.Join(base, "borrada")) {
		t.Error("ha vuelto a crear la carpeta borrada")
	}
	os.Mkdir(filepath.Join(base, "buena"), 0o755)
	srv := newTestServer(300 << 10)
	run(t, Request{URL: srv.listen(t), Dir: filepath.Join(base, "buena")}, func(d *Download) {
		d.OnInfo = func(i Info) {
			if i.LostDir != "" {
				t.Errorf("la da por perdida: %q", i.LostDir)
			}
		}
	})
	if nombres(t, filepath.Join(base, "buena")) != "prueba.bin" {
		t.Error("no se guarda en la elegida")
	}
}

// A medias en un disco que ahora no está conectado: se dice, y no se empieza de cero en otro sitio.
func TestDiskUnplugged(t *testing.T) {
	base := t.TempDir()
	t.Setenv("TURBOQA", base)
	letra := ""
	for l := byte('Z'); l > 'C' && letra == ""; l-- {
		if v := string(l) + ":"; filepath.VolumeName(v) == v && !isDir(v+`\`) {
			letra = v
		}
	}
	if letra == "" {
		t.Skip("no hay ninguna letra de disco libre")
	}
	srv := newTestServer(300 << 10)
	_, err, _ := run(t, Request{URL: srv.listen(t), Dir: letra + `\Vídeos`, PartPath: letra + `\Vídeos\prueba.bin` + partExt}, nil)
	if err == nil || errorText(err) != "No se encuentra «"+letra+"», donde se estaba guardando. Conéctalo y pulsa Reintentar." || netFailure(err) {
		t.Errorf("sale %v", err)
	}
	if isDir(filepath.Join(base, "Descargas")) {
		t.Error("ha empezado otra vez en Descargas")
	}
}

func TestMoveTo(t *testing.T) {
	a, b := t.TempDir(), filepath.Join(t.TempDir(), "nueva", "Vídeos")
	peli := filepath.Join(a, "peli.mkv")
	pon := func(texto string) {
		if err := os.WriteFile(peli, []byte(texto), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	for i, quiere := range []string{"peli.mkv", "peli (1).mkv"} { // no pisa la que ya hay
		pon(fmt.Sprint(i))
		p, err := moveTo(peli, b)
		if err != nil || p != filepath.Join(b, quiere) {
			t.Fatalf("queda en %q (%v)", p, err)
		}
		if got, _ := os.ReadFile(p); string(got) != fmt.Sprint(i) {
			t.Errorf("%s tiene %q", p, got)
		}
	}
	if l := nombres(t, a); l != "" {
		t.Errorf("en la de antes queda %s", l)
	}
	pon("quieta")
	if p, err := moveTo(peli, a); err != nil || p != peli {
		t.Errorf("a la misma carpeta: %q, %v", p, err)
	}
	for _, c := range [][2]string{{filepath.Join(a, "no está"), b}, {a, b}, {"peli.mkv", b}, {peli, "Vídeos"}, {peli, ""}, {peli, filepath.Join(peli, "x")}} {
		if p, err := moveTo(c[0], c[1]); err == nil {
			t.Errorf("%q a %q: no debería poder, y queda en %s", c[0], c[1], p)
		}
	}
	if got, _ := os.ReadFile(peli); string(got) != "quieta" {
		t.Error("ha tocado el archivo sin moverlo")
	}
}

func TestTrashAndPick(t *testing.T) {
	base := t.TempDir()
	t.Setenv("TURBOQA", base) // papelera de mentira
	f := filepath.Join(base, "foto.jpg")
	for range 2 {
		os.WriteFile(f, []byte("x"), 0o644)
		if err := trashFile(f); err != nil {
			t.Fatal(err)
		}
	}
	if l := nombres(t, filepath.Join(base, "Papelera")); l != "foto (1).jpg foto.jpg" {
		t.Errorf("en la papelera: %s", l)
	}
	if err := trashFile(f); !errors.Is(err, errGone) {
		t.Errorf("una que ya no está: %v", err)
	}
	if err := trashFile(base); !errors.Is(err, errGone) || !isDir(base) {
		t.Errorf("una carpeta: %v", err)
	}

	elegida := t.TempDir()
	t.Setenv("TURBOQA_CARPETA", elegida)
	if d, err := pickFolder("", ""); err != nil || d != elegida || nombres(t, elegida) != "" {
		t.Errorf("elegida %q, %v; dentro: %s", d, err, nombres(t, elegida))
	}
	t.Setenv("TURBOQA_CARPETA", filepath.Join(elegida, "no está"))
	if _, err := pickFolder("", ""); !errors.Is(err, errFolder) {
		t.Errorf("una en la que no se puede guardar: %v", err)
	}
	t.Setenv("TURBOQA_CARPETA", "") // se cierra sin elegir
	if d, err := pickFolder("", ""); err != nil || d != "" {
		t.Errorf("sin elegir: %q, %v", d, err)
	}
}

// Lo que se arregla volviendo a probar, y lo que no.
func TestNetFailure(t *testing.T) {
	enlace := func(err error) error { return &url.Error{Op: "Get", URL: "http://x/", Err: err} }
	for _, c := range []struct {
		err error
		net bool
	}{
		{enlace(&net.OpError{Op: "dial", Err: &net.DNSError{Err: "no such host"}}), true},
		{enlace(&net.OpError{Op: "dial", Err: errors.New("refused")}), true},
		{enlace(io.ErrUnexpectedEOF), true},
		{enlace(context.DeadlineExceeded), true},
		{fmt.Errorf("tras varios intentos: %w", errStall), true},
		{errShort, true},
		{&HTTPError{Status: 403}, false},
		{&HTTPError{Status: 503}, false},
		{enlace(&tls.CertificateVerificationError{Err: errors.New("caducado")}), false},
		{&fs.PathError{Op: "write", Path: "x", Err: fs.ErrPermission}, false},
		{errors.New("no hay espacio suficiente"), false},
	} {
		if netFailure(c.err) != c.net {
			t.Errorf("%v: %v", c.err, !c.net)
		}
	}
}

// Las órdenes nuevas, tal y como las manda la extensión.
func TestHostOrders(t *testing.T) {
	base := t.TempDir()
	t.Setenv("TURBOQA", base)
	conLimite(t, 0)
	var out bytes.Buffer
	h := &host{out: bufio.NewWriter(&out), jobs: map[int64]*job{}, seen: map[string]bool{}}
	pide := func(orden string) (r struct {
		OK     bool
		Error  string
		Result map[string]any
	}) {
		t.Helper()
		var m hostMsg
		if err := json.Unmarshal([]byte(orden), &m); err != nil {
			t.Fatal(err)
		}
		out.Reset()
		h.handle(m)
		var n uint32
		if binary.Read(&out, binary.LittleEndian, &n) != nil || json.Unmarshal(out.Bytes(), &r) != nil {
			t.Fatalf("%s: no contesta bien", orden)
		}
		return r
	}
	sabe := fmt.Sprint(pide(`{"reqId":1,"cmd":"hello"}`).Result["features"])
	if sabe != "[limit pickFolder move trash]" {
		t.Errorf("dice que sabe %s", sabe)
	}
	if pide(`{"reqId":2,"cmd":"setLimit","limit":5000000}`); speedLimit.rate.Load() != 5000000 {
		t.Error("no pone el límite")
	}
	if pide(`{"reqId":3,"cmd":"setLimit"}`); speedLimit.on() {
		t.Error("no lo quita")
	}
	f := filepath.Join(base, "a.zip")
	os.WriteFile(f, []byte("x"), 0o644)
	orden := func(cmd string, v map[string]any) string {
		v["reqId"], v["cmd"] = 4, cmd
		b, _ := json.Marshal(v)
		return string(b)
	}
	r := pide(orden("move", map[string]any{"path": f, "dir": filepath.Join(base, "b")}))
	f = filepath.Join(base, "b", "a.zip")
	if !r.OK || r.Result["path"] != f {
		t.Errorf("mover: %+v", r)
	}
	if r = pide(orden("trash", map[string]any{"path": f})); !r.OK {
		t.Errorf("a la papelera: %+v", r)
	}
	if r = pide(orden("trash", map[string]any{"path": f})); r.OK || r.Error != errGone.Error() {
		t.Errorf("otra vez: %+v", r)
	}
	if r = pide(orden("pickFolder", map[string]any{})); !r.OK || r.Result["path"] != "" {
		t.Errorf("sin elegir: %+v", r)
	}
}
