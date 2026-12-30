package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// La ruta de lo que se envía la ve quien envía y nadie más.
func TestPathOnlyForHost(t *testing.T) {
	a, room, _ := testApp(t)
	a.shares, a.tunnel, a.direct = newShareStore(t.TempDir()), newTunnel(t.TempDir(), "x", nil), newDirect("x", nil)
	p := filepath.Join(t.TempDir(), "vacaciones.txt")
	if err := os.WriteFile(p, []byte("hola"), 0o600); err != nil {
		t.Fatal(err)
	}
	sh, err := a.shares.Create([]string{p}, room)
	if err != nil {
		t.Fatal(err)
	}
	m := newMessage("host", "out")
	m.Bundle = sh.ID
	a.rooms.Post(room, m, false)

	host, err := a.GetRoom(room)
	if err != nil || host.Out[sh.ID].Path != p {
		t.Fatalf("quien envía no ve la ruta: %q (%v)", host.Out[sh.ID].Path, err)
	}
	guest, _ := a.roomView(room, true, "0123456789abcdef0123")
	for _, v := range []any{guest, a.outView(sh.ID)} {
		b, _ := json.Marshal(v)
		if s := string(b); !strings.Contains(s, "vacaciones.txt") || strings.Contains(s, `"path"`) || strings.Contains(s, filepath.Base(filepath.Dir(p))) {
			t.Fatalf("lo que reciben los invitados no puede llevar la ruta: %s", s)
		}
	}
}

func TestParsePaths(t *testing.T) {
	dir := t.TempDir()
	f := filepath.Join(dir, "con espacios.txt")
	if err := os.WriteFile(f, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	got, err := parsePaths("\"" + f + "\"\r\n\r\n  " + dir + "  \n")
	if err != nil || len(got) != 2 || got[0] != f || got[1] != dir {
		t.Fatalf("rutas = %q (%v)", got, err)
	}
	for _, bad := range []string{"", "  \n ", "foto.png", filepath.Join(dir, "no-existe.bin")} {
		if _, err := parsePaths(bad); err == nil {
			t.Fatalf("%q no debería valer", bad)
		}
	}
}

func TestRealPaths(t *testing.T) {
	abs := filepath.Join(t.TempDir(), "a.txt")
	if got := realPaths([]string{"", abs, "blob", " "}); len(got) != 1 || got[0] != abs {
		t.Fatalf("rutas = %q", got)
	}
}
