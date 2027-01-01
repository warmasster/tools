package main

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"golang.org/x/sys/windows"
)

// renDe crea esos archivos (cada uno con su nombre dentro) y da un TurboMENU con ellos elegidos.
func renDe(t *testing.T, names ...string) (*App, string) {
	t.Helper()
	os.Remove(renFile())
	t.Cleanup(func() { os.Remove(renFile()); os.Remove(renFile() + ".bak") })
	d := t.TempDir()
	var ps []string
	for _, n := range names {
		ps = append(ps, escribe(t, filepath.Join(d, n), []byte(n)))
	}
	return NewApp(&Job{Action: "rename", Paths: ps}, false), d
}

// hay devuelve lo que hay en la carpeta: «nombre=qué archivo era».
func hay(t *testing.T, d string) []string {
	t.Helper()
	var out []string
	ents, err := os.ReadDir(d)
	if err != nil {
		t.Fatal(err)
	}
	for _, e := range ents {
		b, _ := os.ReadFile(filepath.Join(d, e.Name()))
		out = append(out, e.Name()+"="+string(b))
	}
	return out
}

func quedaComo(t *testing.T, d string, want ...string) {
	t.Helper()
	slices.Sort(want)
	got := hay(t, d)
	slices.Sort(got)
	if !slices.Equal(got, want) {
		t.Errorf("en la carpeta hay\n  %q\ny tendría que haber\n  %q", got, want)
	}
}

func TestPlanDeNombres(t *testing.T) {
	a, _ := renDe(t, "IMG_10.jpg", "IMG_2.JPG", "img_2 (copia).jpg", "sin extension", ".oculto")
	de := func(req RenameReq) map[string]string {
		out := map[string]string{}
		for _, r := range a.RenamePlan(req).Rows {
			out[r.From] = r.To
			if r.Err != "" {
				out[r.From] = "! " + r.Err
			}
		}
		return out
	}
	casos := []struct {
		que  string
		req  RenameReq
		want map[string]string
	}{
		{"texto sin mirar mayúsculas", RenameReq{Mode: "text", Find: "img_", Put: "Playa "}, map[string]string{"IMG_10.jpg": "Playa 10.jpg", "IMG_2.JPG": "Playa 2.JPG", "img_2 (copia).jpg": "Playa 2 (copia).jpg", "sin extension": "sin extension"}},
		{"texto mirándolas", RenameReq{Mode: "text", Find: "IMG_", Put: "P", Case: true}, map[string]string{"IMG_10.jpg": "P10.jpg", "img_2 (copia).jpg": "img_2 (copia).jpg"}},
		{"la extensión no se toca", RenameReq{Mode: "text", Find: "jpg", Put: "png"}, map[string]string{"IMG_10.jpg": "IMG_10.jpg"}},
		{"salvo que se pida", RenameReq{Mode: "text", Find: "jpg", Put: "png", Ext: true}, map[string]string{"IMG_10.jpg": "IMG_10.png", "IMG_2.JPG": "IMG_2.png"}},
		{"el signo $ es un signo", RenameReq{Mode: "text", Find: "IMG", Put: "$1"}, map[string]string{"IMG_10.jpg": "$1_10.jpg"}},
		{"quitar un trozo", RenameReq{Mode: "text", Find: " (copia)"}, map[string]string{"img_2 (copia).jpg": "img_2 (2).jpg"}},
		{"numerar como el Explorador", RenameReq{Mode: "number", Name: "Boda", From: 1}, map[string]string{"IMG_2.JPG": "Boda 03.JPG", "img_2 (copia).jpg": "Boda 02.jpg", "IMG_10.jpg": "Boda 04.jpg", "sin extension": "Boda 05"}},
		{"numerar desde 99", RenameReq{Mode: "number", Name: "Boda", From: 99}, map[string]string{"IMG_10.jpg": "Boda 102.jpg"}},
		{"un nombre imposible", RenameReq{Mode: "text", Find: "IMG_10", Put: "a/b"}, map[string]string{"IMG_10.jpg": "! Windows no deja usar / en un nombre"}},
		{"reservado", RenameReq{Mode: "text", Find: "IMG_10", Put: "con"}, map[string]string{"IMG_10.jpg": "! Windows se reserva ese nombre"}},
		{"sin nombre", RenameReq{Mode: "text", Find: "IMG_10"}, map[string]string{"IMG_10.jpg": "! Se quedaría sin nombre"}},
	}
	for _, c := range casos {
		got := de(c.req)
		for k, v := range c.want {
			if got[k] != v {
				t.Errorf("%s: %s → %q, quiero %q", c.que, k, got[k], v)
			}
		}
	}
	if v := a.RenamePlan(RenameReq{Mode: "text", Find: "IMG_10", Put: "con"}); v.Bad != 1 || v.Changes != 0 {
		t.Errorf("cuenta mal: %+v", v)
	}
	largo := strings.Repeat("x", 250)
	if got := de(RenameReq{Mode: "text", Find: "IMG_10", Put: largo})["IMG_10.jpg"]; got != "! Queda demasiado largo" {
		t.Errorf("nombre de 254 letras: %q", got)
	}
}

func TestNombresConFecha(t *testing.T) {
	a, d := renDe(t, "WhatsApp 20260814 a.txt", "nota.txt", "2026-03-02 ya puesta.txt")
	cuando := time.Date(2026, 3, 2, 10, 0, 0, 0, time.Local)
	for _, n := range []string{"nota.txt", "2026-03-02 ya puesta.txt"} {
		if err := os.Chtimes(filepath.Join(d, n), cuando, cuando); err != nil {
			t.Fatal(err)
		}
	}
	to := func(req RenameReq) (out []string) {
		for _, r := range a.RenamePlan(req).Rows {
			out = append(out, r.To)
		}
		return
	}
	if g := to(RenameReq{Mode: "date", Where: "before", Style: "ymd"}); !slices.Equal(g, []string{"2026-08-14 WhatsApp 20260814 a.txt", "2026-03-02 nota.txt", "2026-03-02 ya puesta.txt"}) {
		t.Errorf("delante: %q", g)
	}
	if g := to(RenameReq{Mode: "date", Where: "after", Style: "dmy"}); g[1] != "nota 02-03-2026.txt" {
		t.Errorf("detrás: %q", g)
	}
	// Dos del mismo día con «solo la fecha»: no se pueden llamar igual.
	if g := to(RenameReq{Mode: "date", Where: "only", Style: "ymd"}); g[1] != "2026-03-02.txt" || g[2] != "2026-03-02 (2).txt" {
		t.Errorf("solo la fecha: %q", g)
	}
	// Con muchos del mismo día salen todos seguidos, saltándose los que ya estaban en la carpeta.
	var muchos []string
	for i := range 1500 {
		muchos = append(muchos, fmt.Sprintf("foto %04d.TXT", i))
	}
	b, db := renDe(t, muchos...)
	escribe(t, filepath.Join(db, "2026-03-02 (3).txt"), nil)
	escribe(t, filepath.Join(db, "2026-03-02.txt"), nil)
	for _, n := range muchos {
		if err := os.Chtimes(filepath.Join(db, n), cuando, cuando); err != nil {
			t.Fatal(err)
		}
	}
	filas := b.RenamePlan(RenameReq{Mode: "date", Where: "only", Style: "ymd"}).Rows
	if len(filas) != len(muchos) {
		t.Fatalf("salen %d de %d", len(filas), len(muchos))
	}
	k := 2
	for _, r := range filas {
		if k == 3 { // ese ya estaba
			k++
		}
		if quiero := fmt.Sprintf("2026-03-02 (%d).TXT", k); r.To != quiero || r.Err != "" {
			t.Fatalf("%s → %q (%s), quiero %q", r.From, r.To, r.Err, quiero)
		}
		k++
	}
	// La foto manda sobre el nombre y el día en que se guardó.
	p := escribe(t, filepath.Join(d, "IMG_20200101.jpg"), fotoConFecha("2024:12:25 18:30:00"))
	f := NewApp(&Job{Action: "rename", Paths: []string{p}}, false)
	if r := f.RenamePlan(RenameReq{Mode: "date", Where: "before", Style: "ymd"}).Rows; r[0].To != "2024-12-25 IMG_20200101.jpg" {
		t.Errorf("foto con su fecha: %+v", r)
	}
}

// fotoConFecha es un JPEG mínimo con la fecha en la que se hizo.
func fotoConFecha(s string) []byte {
	tiff := []byte("II*\x00\x08\x00\x00\x00" + "\x01\x00" + "\x69\x87\x04\x00\x01\x00\x00\x00\x1a\x00\x00\x00" + "\x00\x00\x00\x00" +
		"\x01\x00" + "\x03\x90\x02\x00\x14\x00\x00\x00\x2c\x00\x00\x00" + "\x00\x00\x00\x00" + s + "\x00")
	ex := append([]byte("Exif\x00\x00"), tiff...)
	n := len(ex) + 2
	return append(append([]byte{0xFF, 0xD8, 0xFF, 0xE1, byte(n >> 8), byte(n)}, ex...), 0xFF, 0xD9)
}

// a→b y b→a, tres en corro, y el que necesita el nombre que otro todavía tiene.
func TestNombresCruzados(t *testing.T) {
	d := t.TempDir()
	for _, n := range []string{"a", "b", "c", "x1", "x2", "x3"} {
		escribe(t, filepath.Join(d, n), []byte(n))
	}
	j := func(n string) string { return filepath.Join(d, n) }
	ms := []RenMove{{From: j("a"), To: j("b")}, {From: j("b"), To: j("c")}, {From: j("c"), To: j("a")},
		{From: j("x1"), To: j("x2")}, {From: j("x2"), To: j("x3")}, {From: j("x3"), To: j("x4")}}
	for i, err := range mueveTodos(ms, func(i int) string { return j(fmt.Sprintf("~%d", i)) }) {
		if err != nil {
			t.Errorf("%s: %v", ms[i].From, err)
		}
	}
	quedaComo(t, d, "b=a", "c=b", "a=c", "x2=x1", "x3=x2", "x4=x3")
}

// Nunca se pisa un archivo que no es de la selección, aunque aparezca a última hora.
func TestNombresNoPisan(t *testing.T) {
	a, d := renDe(t, "uno.txt", "dos.txt")
	escribe(t, filepath.Join(d, "Nota 01.txt"), []byte("ajeno"))
	v := a.RenamePlan(RenameReq{Mode: "number", Name: "Nota", From: 1})
	if v.Rows[0].To != "Nota 01 (2).txt" || v.Rows[0].Note == "" {
		t.Errorf("no avisa de que ya existe: %+v", v.Rows)
	}
	if _, err := a.RenameRun(RenameReq{Mode: "number", Name: "Nota", From: 1}); err != nil {
		t.Fatal(err)
	}
	quedaComo(t, d, "Nota 01.txt=ajeno", "Nota 01 (2).txt=dos.txt", "Nota 02.txt=uno.txt")

	d = t.TempDir()
	x := escribe(t, filepath.Join(d, "x"), []byte("x"))
	y := escribe(t, filepath.Join(d, "y"), []byte("y"))
	errs := mueveTodos([]RenMove{{From: x, To: y}}, func(int) string { return filepath.Join(d, "tmp") })
	if !errors.Is(errs[0], errOcupado) {
		t.Errorf("tenía que decir que está ocupado: %v", errs[0])
	}
	quedaComo(t, d, "x=x", "y=y")
}

func TestNombresSoloMayusculas(t *testing.T) {
	a, d := renDe(t, "playa.txt", "PLAYA 2.txt")
	r, err := a.RenameRun(RenameReq{Mode: "text", Find: "playa", Put: "Playa"})
	if err != nil || r.Done != 2 || len(r.Failed) != 0 {
		t.Fatalf("%+v %v", r, err)
	}
	quedaComo(t, d, "Playa.txt=playa.txt", "Playa 2.txt=PLAYA 2.txt")
	if n, err := a.RenameUndo(); n != 2 || err != nil {
		t.Fatalf("deshacer: %d %v", n, err)
	}
	quedaComo(t, d, "playa.txt=playa.txt", "PLAYA 2.txt=PLAYA 2.txt")
}

// Uno en uso se queda como estaba, se dice cuál y por qué, y los demás cambian.
func TestNombresEnUso(t *testing.T) {
	a, d := renDe(t, "a.txt", "b.txt")
	p, _ := windows.UTF16PtrFromString(filepath.Join(d, "a.txt"))
	h, err := windows.CreateFile(p, windows.GENERIC_READ, windows.FILE_SHARE_READ, nil, windows.OPEN_EXISTING, 0, 0)
	if err != nil {
		t.Fatal(err)
	}
	r, err := a.RenameRun(RenameReq{Mode: "text", Find: ".", Put: "!", Ext: true})
	windows.CloseHandle(h)
	if err != nil || r.Done != 1 || len(r.Failed) != 1 || r.Failed[0].From != "a.txt" || r.Failed[0].Err != "Lo está usando otro programa" {
		t.Fatalf("%+v %v", r, err)
	}
	quedaComo(t, d, "a.txt=a.txt", "b!txt=b.txt")
	// Deshacer devuelve solo el que cambió.
	if n, err := a.RenameUndo(); n != 1 || err != nil {
		t.Fatalf("deshacer: %d %v", n, err)
	}
	quedaComo(t, d, "a.txt=a.txt", "b.txt=b.txt")
}

// Se cierra la ventana y se vuelve a abrir con los archivos ya cambiados: se puede deshacer.
func TestDeshacerNombresTrasCerrar(t *testing.T) {
	a, d := renDe(t, "IMG_1.jpg", "IMG_2.jpg", "IMG_3.jpg")
	if i := a.RenameInfo(); i.Undo != 0 {
		t.Errorf("no había nada que deshacer: %+v", i)
	}
	r, err := a.RenameRun(RenameReq{Mode: "number", Name: "Playa", From: 1})
	if err != nil || r.Done != 3 || filepath.Base(r.First) != "Playa 01.jpg" {
		t.Fatalf("%+v %v", r, err)
	}
	if v := a.RenamePlan(RenameReq{Mode: "text", Find: "Playa", Put: "x"}); len(v.Rows) != 3 || v.Changes != 3 {
		t.Errorf("la ventana tiene que seguir con los mismos archivos: %+v", v)
	}
	// Mientras tanto uno se borra y otro se cambia por un archivo distinto.
	os.Remove(filepath.Join(d, "Playa 02.jpg"))
	escribe(t, filepath.Join(d, "nuevo"), []byte("distinto"))
	os.Remove(filepath.Join(d, "Playa 03.jpg"))
	os.Rename(filepath.Join(d, "nuevo"), filepath.Join(d, "Playa 03.jpg"))

	b := NewApp(&Job{Action: "rename", Paths: []string{filepath.Join(d, "Playa 01.jpg")}}, false)
	if i := b.RenameInfo(); i.Undo != 3 || i.UndoAt == 0 || i.Sample != "IMG_1.jpg → Playa 01.jpg" {
		t.Errorf("otra ventana no se entera de lo que se puede deshacer: %+v", i)
	}
	if n, err := b.RenameUndo(); n != 1 || err != nil {
		t.Fatalf("deshacer: %d %v", n, err)
	}
	quedaComo(t, d, "IMG_1.jpg=IMG_1.jpg", "Playa 03.jpg=distinto")
	if i := b.RenameInfo(); i.Undo != 0 {
		t.Errorf("lo deshecho no se puede deshacer otra vez: %+v", i)
	}
	if n, err := b.RenameUndo(); err == nil {
		t.Errorf("un segundo «Deshacer» no hace nada y lo dice (%d)", n)
	}
}

// Se va la luz con un cambio cruzado a medias: «Deshacer» recoge también el provisional.
func TestDeshacerNombresAMedias(t *testing.T) {
	a, d := renDe(t, "a", "b")
	l := renLog{ID: "prueba", Time: time.Now(), Items: []RenMove{
		{From: filepath.Join(d, "a"), To: filepath.Join(d, "b"), ID: fileID(filepath.Join(d, "a"))},
		{From: filepath.Join(d, "b"), To: filepath.Join(d, "a"), ID: fileID(filepath.Join(d, "b"))}}}
	if err := guardaLog(l); err != nil {
		t.Fatal(err)
	}
	os.Rename(filepath.Join(d, "a"), l.tmp(0))
	os.Rename(filepath.Join(d, "b"), filepath.Join(d, "a"))
	if n, err := a.RenameUndo(); n != 2 || err != nil {
		t.Fatalf("deshacer: %d %v", n, err)
	}
	quedaComo(t, d, "a=a", "b=b")
}

func TestNombresDeCarpetas(t *testing.T) {
	d := t.TempDir()
	os.Mkdir(filepath.Join(d, "Viaje 1.2"), 0o755)
	p := escribe(t, filepath.Join(d, "Viaje 1.2", "foto.jpg"), []byte("x"))
	its := renItems([]string{filepath.Join(d, "Viaje 1.2"), p})
	if len(its) != 1 || !its[0].isDir {
		t.Fatalf("lo de dentro de una carpeta elegida no se toca: %+v", its)
	}
	if pl := planRename(its, RenameReq{Mode: "number", Name: "Viaje", From: 7}); pl[0].to != "Viaje 07" {
		t.Errorf("una carpeta no tiene extensión: %q", pl[0].to)
	}
}

func TestRegistroDeNombresCorto(t *testing.T) {
	os.Remove(renFile())
	defer func() { os.Remove(renFile()); os.Remove(renFile() + ".bak") }()
	for i := range 15 {
		if err := guardaLog(renLog{ID: fmt.Sprint(i), Items: []RenMove{{From: "a", To: "b"}}}); err != nil {
			t.Fatal(err)
		}
	}
	ls, err := readRenLogs()
	if err != nil || len(ls) != renLogs || ls[0].ID != "14" {
		t.Errorf("se guardan las últimas %d: %d %v", renLogs, len(ls), err)
	}
}
