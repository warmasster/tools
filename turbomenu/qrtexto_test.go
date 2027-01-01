package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

type movil struct {
	t    *testing.T
	base string
}

func (m movil) pide(method, path string, body any) (int, map[string]any) {
	m.t.Helper()
	var r io.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		r = bytes.NewReader(b)
	}
	req, _ := http.NewRequest(method, m.base+path, r)
	res, err := (&http.Client{Timeout: 10 * time.Second}).Do(req)
	if err != nil {
		m.t.Fatal(err)
	}
	defer res.Body.Close()
	out := map[string]any{}
	json.NewDecoder(res.Body).Decode(&out)
	return res.StatusCode, out
}

func qrDePrueba(t *testing.T, mode string) (*App, movil) {
	t.Helper()
	d := t.TempDir()
	job := &Job{Action: "receive", Paths: []string{d}}
	if mode == "send" {
		job = &Job{Action: "qr", Paths: []string{escribe(t, filepath.Join(d, "a.txt"), []byte("x"))}}
	}
	a := NewApp(job, false)
	if err := a.StartQR(mode); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(a.stopQR)
	if a.qr.tunnel.State().Status != "off" {
		t.Fatal("con TURBOQA puesto no se puede abrir un túnel")
	}
	return a, movil{t, fmt.Sprintf("http://127.0.0.1:%d/q/%s", a.qr.port, a.qr.token)}
}

// Lo que se pega en el móvil sale en el PC; repetirlo (se cortó la conexión) no lo duplica.
func TestTextoDelMovilAlPC(t *testing.T) {
	a, m := qrDePrueba(t, "receive")
	largo := strings.Repeat("ñandú ", 2000)
	for range 2 {
		if c, _ := m.pide("POST", "/t", map[string]string{"id": "abc1", "text": "Mira: https://ejemplo.com/a?b=1."}); c != 200 {
			t.Fatalf("estado %d", c)
		}
	}
	m.pide("POST", "/t", map[string]string{"id": "abc2", "text": largo})
	ts := a.QRState().Texts
	if len(ts) != 2 || ts[1].Text != "Mira: https://ejemplo.com/a?b=1." || ts[1].URL != "https://ejemplo.com/a?b=1" || ts[1].FromPC {
		t.Fatalf("%+v", ts)
	}
	if !ts[0].Long || len([]rune(ts[0].Text)) != textoALaVista+1 || a.QRText("abc2") != largo {
		t.Error("lo largo se enseña recortado y se copia entero")
	}
	for que, c := range map[string]struct {
		body any
		code int
	}{
		"vacío":      {map[string]string{"id": "x1", "text": "  \n"}, 413},
		"sin id":     {map[string]string{"text": "hola"}, 400},
		"id raro":    {map[string]string{"id": "../x", "text": "hola"}, 400},
		"muy largo":  {map[string]string{"id": "x2", "text": strings.Repeat("a", maxTexto+1)}, 413},
		"enorme":     {map[string]string{"id": "x3", "text": strings.Repeat("a", 7*maxTexto)}, 413},
		"no es JSON": {"hola", 400},
	} {
		if got, j := m.pide("POST", "/t", c.body); got != c.code || j["error"] == nil {
			t.Errorf("%s: estado %d, %v", que, got, j)
		}
	}
	for i := range maxTextos + 5 {
		m.pide("POST", "/t", map[string]string{"id": fmt.Sprintf("n%d", i), "text": "x"})
	}
	if n := len(a.QRState().Texts); n != maxTextos {
		t.Errorf("caben %d y hay %d", maxTextos, n)
	}
}

func TestTextoDelPCAlMovil(t *testing.T) {
	for _, mode := range []string{"receive", "send"} {
		a, m := qrDePrueba(t, mode)
		if err := a.QRSendText("  "); err == nil {
			t.Error("un texto vacío")
		}
		for _, s := range []string{"uno", "https://ejemplo.com"} {
			if err := a.QRSendText(s); err != nil {
				t.Fatal(err)
			}
		}
		if ts := a.QRState().Texts; len(ts) != 2 || ts[0].Seen || !ts[0].FromPC {
			t.Errorf("%s: aún no lo tiene el móvil: %+v", mode, ts)
		}
		c, j := m.pide("GET", "/t?n=0", nil)
		l, _ := j["texts"].([]any)
		if c != 200 || len(l) != 2 || l[1].(map[string]any)["url"] != "https://ejemplo.com" || j["n"] != 2.0 {
			t.Errorf("%s: %d %v", mode, c, j)
		}
		if ts := a.QRState().Texts; !ts[0].Seen || !ts[1].Seen {
			t.Error("el PC no se entera de que ya lo tiene")
		}
		if _, j := m.pide("GET", "/t?n=2", nil); len(j["texts"].([]any)) != 0 {
			t.Errorf("repite los que ya tiene: %v", j)
		}
		if mode == "send" { // ese enlace puede tenerlo otra persona
			if c, _ := m.pide("POST", "/t", map[string]string{"id": "a", "text": "hola"}); c != 403 {
				t.Errorf("desde «Pasar al móvil» no se manda nada al PC: %d", c)
			}
		}
		if v := a.QRState().Visits; v != 0 {
			t.Errorf("preguntar por textos no es una visita: %d", v)
		}
	}
	if err := (&App{}).QRSendText("x"); err == nil {
		t.Error("sin enlace abierto")
	}
}

func TestEnlacesDeUnTexto(t *testing.T) {
	for in, want := range map[string]string{
		"https://a.es/b":                "https://a.es/b",
		"Título (https://a.es/b).":      "https://a.es/b",
		"www.a.es":                      "https://www.a.es",
		"https://a.es y https://b.es":   "",
		"javascript:alert(1)":           "",
		"file:///C:/x ms-settings:algo": "",
		"sin enlace":                    "",
	} {
		if g := enlaceDe(in); g != want {
			t.Errorf("%q → %q, quiero %q", in, g, want)
		}
	}
}

// «Quitar la marca de internet» se puede deshacer, y el archivo no parece modificado.
func TestMarcaDeInternetSeDeshace(t *testing.T) {
	p := escribe(t, filepath.Join(t.TempDir(), "x.exe"), []byte("MZ"))
	marca := "[ZoneTransfer]\r\nZoneId=3\r\nHostUrl=https://ejemplo.com/x.exe\r\n"
	if err := os.WriteFile(p+":Zone.Identifier", []byte(marca), 0o644); err != nil {
		t.Skip("este disco no guarda marcas: ", err)
	}
	cuando := time.Date(2025, 5, 1, 12, 0, 0, 0, time.Local)
	os.Chtimes(p, cuando, cuando)
	a := &App{}
	if err := a.RemoveMark(p); err != nil {
		t.Fatal(err)
	}
	if o, _ := a.GetOrigin(p); o.Marked {
		t.Fatal("no la quita")
	}
	if err := a.RestoreMark(p); err != nil {
		t.Fatal(err)
	}
	if o, _ := a.GetOrigin(p); !o.Marked || o.Host != "https://ejemplo.com/x.exe" {
		t.Errorf("no vuelve igual: %+v", o)
	}
	if b, _ := os.ReadFile(p + ":Zone.Identifier"); string(b) != marca {
		t.Errorf("%q", b)
	}
	if st, _ := os.Stat(p); !st.ModTime().Equal(cuando) {
		t.Errorf("ha cambiado la fecha: %v", st.ModTime())
	}
	if a.RestoreMark(p) == nil {
		t.Error("no queda nada que deshacer")
	}
}

func TestNombreDeCarpetaQueYaExiste(t *testing.T) {
	d := t.TempDir()
	p := escribe(t, filepath.Join(d, "foto.jpg"), []byte("x"))
	escribe(t, filepath.Join(d, "Fotos", "vieja.jpg"), []byte("v"))
	escribe(t, filepath.Join(d, "notas"), []byte("un archivo"))
	a := NewApp(&Job{Action: "folder", Paths: []string{p}}, false)
	for in, want := range map[string]FolderCheck{
		"Nueva":  {Name: "Nueva"},
		"fotos ": {Name: "fotos", Exists: true, Free: "fotos (2)"},
		"notas":  {Name: "notas (2)", Free: "notas (2)"},
		"a/b":    {Name: cleanFileName("a/b")},
		"":       {Name: "Nueva carpeta"},
	} {
		if g := a.CheckFolder(in); g != want {
			t.Errorf("%q: %+v, quiero %+v", in, g, want)
		}
	}
	r, err := a.MakeFolder("Fotos")
	if err != nil || !r.Existed || len(r.Moved) != 1 {
		t.Fatalf("%+v %v", r, err)
	}
	if err := a.UndoFolder(*r); err != nil {
		t.Fatal(err)
	}
	if !fileExists(p) || !fileExists(filepath.Join(d, "Fotos", "vieja.jpg")) {
		t.Error("deshacer no deja lo que había")
	}
	// Una carpeta no cabe dentro de sí misma: se le pone otro nombre a la nueva.
	a = NewApp(&Job{Action: "folder", Paths: []string{filepath.Join(d, "Fotos")}}, false)
	if c := a.CheckFolder("fotos"); c.Exists || c.Name != "fotos (2)" {
		t.Errorf("%+v", c)
	}
	if r, err := a.MakeFolder("fotos"); err != nil || r.Existed || !fileExists(filepath.Join(d, "fotos (2)", "Fotos", "vieja.jpg")) {
		t.Errorf("%+v %v", r, err)
	}
}
