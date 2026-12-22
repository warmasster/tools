package main

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"golang.org/x/sys/windows"
)

type cosaPrueba struct {
	Nombre string   `json:"nombre"`
	N      int      `json:"n"`
	Lista  []string `json:"lista"`
}

func archivos(t *testing.T, dir, contiene string) []string {
	t.Helper()
	es, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	var out []string
	for _, e := range es {
		if strings.Contains(e.Name(), contiene) {
			out = append(out, e.Name())
		}
	}
	return out
}

func TestGuardadoDañado(t *testing.T) {
	d := t.TempDir()
	p := filepath.Join(d, "x.json")
	avisoDatos()
	if err := loadJSON(p, &cosaPrueba{}); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("sin archivo: %v", err)
	}
	for _, n := range []int{1, 2} {
		if err := saveJSON(p, cosaPrueba{Nombre: "ñ", N: n}); err != nil {
			t.Fatal(err)
		}
	}
	// Se corta a la mitad (o queda a ceros tras un apagón): vuelve la copia y lo dañado se aparta.
	for _, malo := range [][]byte{[]byte(`{"nombre":"ñ","n`), {}, make([]byte, 64)} {
		os.WriteFile(p, malo, 0o600)
		c := cosaPrueba{}
		if err := loadJSON(p, &c); err != nil || c.N != 1 || c.Nombre != "ñ" {
			t.Fatalf("no se recupera la copia: %v %+v", err, c)
		}
	}
	if n := len(archivos(t, d, ".dañado-")); n != 3 {
		t.Fatalf("lo dañado se tiene que apartar, no borrar: hay %d", n)
	}
	if avisoDatos() == "" || avisoDatos() != "" {
		t.Fatal("se tiene que avisar una vez")
	}
	// Dañado y sin copia: no se pierde y se puede seguir guardando.
	q := filepath.Join(d, "y.json")
	os.WriteFile(q, []byte("{roto"), 0o600)
	if err := loadJSON(q, &cosaPrueba{}); !errors.Is(err, errDañado) {
		t.Fatalf("dañado sin copia: %v", err)
	}
	if err := saveJSON(q, cosaPrueba{N: 9}); err != nil || len(archivos(t, d, "y.json.dañado-")) != 1 {
		t.Fatalf("dañado sin copia: %v", err)
	}
	if len(archivos(t, d, ".tmp")) != 0 {
		t.Fatal("quedan temporales")
	}
}

func TestGuardadoOtraVersion(t *testing.T) {
	d := t.TempDir()
	p := filepath.Join(d, "x.json")
	os.WriteFile(p, []byte("\xef\xbb\xbf"+`{"nombre":"a","n":"siete","lista":["1"],"nuevo":1}`), 0o600)
	c := cosaPrueba{N: 3}
	if err := loadJSON(p, &c); err != nil || c.Nombre != "a" || len(c.Lista) != 1 || c.N != 3 {
		t.Fatalf("se tiene que aprovechar lo que vale: %v %+v", err, c)
	}
	if len(archivos(t, d, ".anterior-")) != 1 {
		t.Fatal("tiene que quedar una copia de lo que no se entendía")
	}
}

func TestGuardadoBloqueado(t *testing.T) {
	d := t.TempDir()
	p := filepath.Join(d, "x.json")
	if err := saveJSON(p, cosaPrueba{Nombre: "importante"}); err != nil {
		t.Fatal(err)
	}
	abre := func() windows.Handle { // como un antivirus: nadie más puede abrirlo
		u, _ := windows.UTF16PtrFromString(p)
		h, err := windows.CreateFile(u, windows.GENERIC_READ, 0, nil, windows.OPEN_EXISTING, 0, 0)
		if err != nil {
			t.Fatal(err)
		}
		return h
	}
	h := abre()
	if err := loadJSON(p, &cosaPrueba{}); !errors.Is(err, errNoLeido) {
		t.Fatalf("bloqueado: %v", err)
	}
	if err := saveJSON(p, cosaPrueba{Nombre: "por defecto"}); err == nil {
		t.Fatal("no se puede pisar un archivo que no se ha podido leer")
	}
	windows.CloseHandle(h)
	if err := saveJSON(p, cosaPrueba{Nombre: "por defecto"}); err != nil {
		t.Fatal(err)
	}
	l := archivos(t, d, ".sin-leer-")
	if len(l) != 1 {
		t.Fatal("tiene que quedar una copia de lo que no se leyó")
	}
	if b, _ := os.ReadFile(filepath.Join(d, l[0])); !strings.Contains(string(b), "importante") {
		t.Fatal("la copia no tiene lo de antes")
	}
}
