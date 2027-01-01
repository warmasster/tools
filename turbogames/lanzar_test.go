package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"unicode/utf16"
)

func TestParseLaunch(t *testing.T) {
	for _, c := range []struct {
		args string
		want launchArgs
	}{
		{"", launchArgs{}},
		{"--cuenta mi_cuenta", launchArgs{Account: "mi_cuenta"}},
		{"--jugar 730", launchArgs{AppID: 730}},
		{"--jugar 730 --cuenta otra", launchArgs{AppID: 730, Account: "otra"}},
		{"--jugar x --cuenta", launchArgs{}},
		{"algo --cuenta a", launchArgs{Account: "a"}},
	} {
		if got := parseLaunch(strings.Fields(c.args)); got != c.want {
			t.Errorf("%q: %+v", c.args, got)
		}
	}
}

// Un acceso directo de verdad, en una carpeta temporal.
func TestCreateLink(t *testing.T) {
	p := filepath.Join(t.TempDir(), fileName(`Entrar como ñu: "el/rápido"`)+".lnk")
	exe, _ := os.Executable()
	if err := createLink(p, link{Title: "Cambia de cuenta", Exe: exe, Args: []string{"--cuenta", "mi cuenta"}}); err != nil {
		t.Fatal(err)
	}
	b, err := os.ReadFile(p)
	if err != nil {
		t.Fatal(err)
	}
	var want []byte
	for _, u := range utf16.Encode([]rune(`--cuenta "mi cuenta"`)) {
		want = append(want, byte(u), byte(u>>8))
	}
	if !strings.Contains(string(b), string(want)) {
		t.Fatal("el acceso directo no lleva la cuenta")
	}
}

// La lista de la barra de tareas se prepara entera y se descarta: no queda puesta.
func TestJumpList(t *testing.T) {
	exe, _ := os.Executable()
	links := recentLinks(map[string]Meta{
		"a": {Name: "a", LastUsed: 1}, "b": {Name: "b", Alias: "Beta", LastUsed: 4}, "c": {Name: "c", LastUsed: 3},
		"d": {Name: "d", LastUsed: 2}, "e": {Name: "e", LastUsed: 9, Hidden: true}, "f": {Name: "f"},
	}, exe)
	if len(links) != 3 || links[0].Title != "Entrar como Beta" || links[2].Args[1] != "d" {
		t.Fatalf("%+v", links)
	}
	if err := jumpList(links, false); err != nil {
		t.Fatal(err)
	}
}
