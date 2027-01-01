package main

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/base64"
	"encoding/binary"
	"encoding/xml"
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"io"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
	"unicode/utf16"
	"unsafe"

	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
)

func escribeTexto(t *testing.T, p, s string) string {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(p, []byte(s), 0o644); err != nil {
		t.Fatal(err)
	}
	return p
}

func lee(t *testing.T, p string) string {
	t.Helper()
	b, err := os.ReadFile(p)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

// grande crea un archivo de n bytes sin escribirlos, con la fecha de hace unos días.
func grande(t *testing.T, p string, n int64, dias int) string {
	t.Helper()
	writeFile(t, p, 0)
	if err := os.Truncate(p, n); err != nil {
		t.Fatal(err)
	}
	d := time.Now().Add(-time.Duration(dias) * 24 * time.Hour)
	if err := os.Chtimes(p, d, d); err != nil {
		t.Fatal(err)
	}
	return p
}

// nacido cambia la fecha en la que se creó un archivo.
func nacido(t *testing.T, p string, dias int) {
	t.Helper()
	h, err := windows.CreateFile(ptr(p), windows.FILE_WRITE_ATTRIBUTES, windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE, nil, windows.OPEN_EXISTING, 0, 0)
	if err != nil {
		t.Fatal(err)
	}
	defer windows.CloseHandle(h)
	c := windows.NsecToFiletime(time.Now().Add(-time.Duration(dias) * 24 * time.Hour).UnixNano())
	if err := windows.SetFileTime(h, &c, nil, nil); err != nil {
		t.Fatal(err)
	}
}

// ---------- deshacer ----------

func TestDeshacer(t *testing.T) {
	base, dir := otraBase(t), t.TempDir()
	escribeTexto(t, filepath.Join(dir, "carpeta", "uno.txt"), "uno")
	escribeTexto(t, filepath.Join(dir, "carpeta", "dentro", "dos.txt"), "dos")
	escribeTexto(t, filepath.Join(dir, "suelto.txt"), "suelto")
	a := appDePrueba(t, dir)
	antes := a.tree.Nodes[a.tree.Root]

	r, err := a.Delete([]int32{a.tree.findPath("carpeta"), a.tree.findPath("suelto.txt")}, false)
	if err != nil || len(r.Failed) != 0 || r.Undo == nil || r.Undo.Items != 2 || r.Undo.Size != 12 || r.Undo.Name != "" {
		t.Fatalf("%+v %+v %v", r, r.Undo, err)
	}
	if exists(filepath.Join(dir, "carpeta")) || a.tree.Nodes[a.tree.Root].Files != 0 {
		t.Fatal("no se ha tirado")
	}
	if u := a.LastUndo(); u == nil || u.ID != r.Undo.ID {
		t.Fatalf("último: %+v", u)
	}
	u, err := a.Undo(0, "")
	if err != nil || u.Restored != 2 || u.Size != 12 || len(u.Conflicts)+len(u.Failed)+u.Gone+u.Left+u.Renamed != 0 || u.Undo != nil {
		t.Fatalf("%+v %v", u, err)
	}
	if lee(t, filepath.Join(dir, "carpeta", "dentro", "dos.txt")) != "dos" || lee(t, filepath.Join(dir, "suelto.txt")) != "suelto" {
		t.Fatal("no ha vuelto igual")
	}
	if n := a.tree.Nodes[a.tree.Root]; n.Size != antes.Size || n.Files != antes.Files || a.tree.findPath(`carpeta\dentro\dos.txt`) == none {
		t.Fatalf("en la lista: %+v, antes %+v", n, antes)
	}
	if es, _ := os.ReadDir(filepath.Join(base, "Papelera de mentira")); len(es) != 0 {
		t.Fatalf("queda en la papelera: %v", es)
	}
	if _, err := a.Undo(0, ""); err == nil {
		t.Fatal("deshace dos veces")
	}
}

func TestDeshacerSiYaHayOtroConEseNombre(t *testing.T) {
	otraBase(t)
	for _, que := range []string{"nombre", "dejar"} {
		dir := t.TempDir()
		p := escribeTexto(t, filepath.Join(dir, "carta.txt"), "la de antes")
		escribeTexto(t, filepath.Join(dir, "otra.txt"), "otra")
		a := appDePrueba(t, dir)
		if _, err := a.Delete([]int32{a.tree.findPath("carta.txt"), a.tree.findPath("otra.txt")}, false); err != nil {
			t.Fatal(err)
		}
		escribeTexto(t, p, "la nueva")
		u, err := a.Undo(0, "")
		if err != nil || len(u.Conflicts) != 1 || u.Conflicts[0] != p || u.Restored != 0 || u.Undo == nil || exists(filepath.Join(dir, "otra.txt")) {
			t.Fatalf("antes de preguntar: %+v %v", u, err)
		}
		u, err = a.Undo(u.Undo.ID, que)
		if err != nil || len(u.Conflicts) != 0 || lee(t, p) != "la nueva" || lee(t, filepath.Join(dir, "otra.txt")) != "otra" {
			t.Fatalf("%s: %+v %v", que, u, err)
		}
		con := filepath.Join(dir, "carta (devuelto).txt")
		if que == "nombre" && (u.Renamed != 1 || u.Restored != 2 || lee(t, con) != "la de antes") {
			t.Fatalf("con otro nombre: %+v", u)
		}
		if que == "dejar" && (u.Left != 1 || u.Restored != 1 || exists(con)) {
			t.Fatalf("dejándolo: %+v", u)
		}
	}
}

// Dos cosas con el mismo nombre en la papelera: vuelve la que se acaba de tirar, no la otra.
func TestDeshacerNoSeFiaDelNombre(t *testing.T) {
	otraBase(t)
	dir := t.TempDir()
	p := escribeTexto(t, filepath.Join(dir, "x.txt"), "vieja")
	a := appDePrueba(t, dir)
	if _, err := a.Delete([]int32{a.tree.findPath("x.txt")}, false); err != nil {
		t.Fatal(err)
	}
	escribeTexto(t, p, "nueva")
	refreshSubtree(a.tree, a.tree.Root)
	if _, err := a.Delete([]int32{a.tree.findPath("x.txt")}, false); err != nil {
		t.Fatal(err)
	}
	if u, err := a.Undo(0, ""); err != nil || u.Restored != 1 || lee(t, p) != "nueva" || u.Undo == nil || u.Undo.Name != "x.txt" {
		t.Fatalf("%+v %v", u, err)
	}
	// Y si en la papelera ponen otra cosa con el mismo código, no es la nuestra.
	bin := a.undo[0].items[0].bin
	os.Remove(bin)
	escribeTexto(t, bin, "impostora")
	if u := a.LastUndo(); u != nil {
		t.Fatalf("se fía del nombre: %+v", u)
	}
}

// En un disco externo con formato exFAT los archivos no tienen un identificador que valga: se
// reconocen por la ruta que apunta Windows.
func TestDeshacerEnUnExFAT(t *testing.T) {
	otraBase(t)
	binIDs = func(string) bool { return false }
	defer func() { binIDs = linkIDsReliable }()
	dir := t.TempDir()
	p := escribeTexto(t, filepath.Join(dir, "x.txt"), "vieja")
	a := appDePrueba(t, dir)
	for _, s := range []string{"vieja", "nueva"} {
		escribeTexto(t, p, s)
		refreshSubtree(a.tree, a.tree.Root)
		if r, err := a.Delete([]int32{a.tree.findPath("x.txt")}, false); err != nil || r.Undo == nil || r.Undo.Name != "x.txt" {
			t.Fatalf("no se puede deshacer: %+v %v", r, err)
		}
	}
	// Otra cosa con el mismo código en la papelera no es la nuestra.
	info := strings.Replace(a.undo[0].items[0].bin, "$R", "$I", 1)
	b := lee(t, info)
	escribeTexto(t, info, lee(t, strings.Replace(a.undo[1].items[0].bin, "$R", "$I", 1))[:28]+"z\x00z\x00")
	if a.undo[0].items[0].inBin() {
		t.Fatal("se fía del nombre")
	}
	escribeTexto(t, info, b)
	if u, err := a.Undo(0, ""); err != nil || u.Restored != 1 || lee(t, p) != "nueva" {
		t.Fatalf("%+v %v", u, err)
	}
	os.Remove(p)
	if u, err := a.Undo(0, ""); err != nil || u.Restored != 1 || lee(t, p) != "vieja" {
		t.Fatalf("%+v %v", u, err)
	}
}

func TestDeshacerCuandoFaltaLaCarpeta(t *testing.T) {
	otraBase(t)
	dir := t.TempDir()
	p := escribeTexto(t, filepath.Join(dir, "una", "dentro", "x.txt"), "x")
	a := appDePrueba(t, dir)
	if _, err := a.Delete([]int32{a.tree.findPath(`una\dentro\x.txt`)}, false); err != nil {
		t.Fatal(err)
	}
	os.RemoveAll(filepath.Join(dir, "una"))
	a.tree.remove(a.tree.findPath("una"))
	if u, err := a.Undo(0, ""); err != nil || u.Restored != 1 || lee(t, p) != "x" || a.tree.findPath(`una\dentro\x.txt`) == none {
		t.Fatalf("%+v %v", u, err)
	}
}

func TestSinDeshacer(t *testing.T) {
	otraBase(t)
	dir := t.TempDir()
	for _, n := range []string{"a.txt", "para siempre.bin", "b.txt"} {
		escribeTexto(t, filepath.Join(dir, n), "x")
	}
	a := appDePrueba(t, dir)
	if r, err := a.Delete([]int32{a.tree.findPath("a.txt")}, true); err != nil || r.Undo != nil {
		t.Fatalf("borrado para siempre: %+v %v", r, err)
	}
	// Lo que no cabe en la papelera, Windows lo borra del todo: tampoco se ofrece.
	r, err := a.Delete([]int32{a.tree.findPath("para siempre.bin"), a.tree.findPath("b.txt")}, false)
	if err != nil || r.Undo == nil || r.Undo.Items != 1 || r.Undo.Name != "b.txt" {
		t.Fatalf("%+v %+v %v", r, r.Undo, err)
	}
	if _, err := a.EmptyBin(); err != nil {
		t.Fatal(err)
	}
	if u := a.LastUndo(); u != nil {
		t.Fatalf("con la papelera vacía: %+v", u)
	}
	if _, err := a.Undo(r.Undo.ID, ""); err == nil {
		t.Fatal("la papelera está vacía y dice que lo ha devuelto")
	}
}

func TestDeshacerEnOrden(t *testing.T) {
	otraBase(t)
	dir := t.TempDir()
	a := (*App)(nil)
	for _, n := range []string{"1.txt", "2.txt", "3.txt"} {
		escribeTexto(t, filepath.Join(dir, n), n)
	}
	a = appDePrueba(t, dir)
	for _, n := range []string{"1.txt", "2.txt", "3.txt"} {
		if _, err := a.Delete([]int32{a.tree.findPath(n)}, false); err != nil {
			t.Fatal(err)
		}
	}
	for _, n := range []string{"3.txt", "2.txt", "1.txt"} {
		if u, err := a.Undo(0, ""); err != nil || len(u.Paths) != 1 || filepath.Base(u.Paths[0]) != n {
			t.Fatalf("%s: %+v %v", n, u, err)
		}
	}
}

func TestOrigenEnLaPapelera(t *testing.T) {
	dir := t.TempDir()
	v1 := make([]byte, 24+520)
	binary.LittleEndian.PutUint64(v1, 1)
	for i, c := range utf16.Encode([]rune(`C:\Año\ñu.txt`)) {
		binary.LittleEndian.PutUint16(v1[24+2*i:], c)
	}
	p := escribeTexto(t, filepath.Join(dir, "$I1"), string(v1))
	if s := binOrigin(p); s != `C:\Año\ñu.txt` {
		t.Fatalf("Windows 7: %q", s)
	}
	if s := binOrigin(filepath.Join(dir, "no está")) + binOrigin(escribeTexto(t, filepath.Join(dir, "$I2"), "corto")); s != "" {
		t.Fatalf("%q", s)
	}
}

// ---------- necesito espacio ----------

func TestNecesitoEspacio(t *testing.T) {
	otraBase(t)
	dir := t.TempDir()
	for _, v := range []string{"LOCALAPPDATA", "APPDATA", "USERPROFILE", "ProgramFiles", "ProgramFiles(x86)", "ProgramData", "TEMP", "TMP"} {
		t.Setenv(v, filepath.Join(dir, v))
	}
	grande(t, filepath.Join(dir, "LOCALAPPDATA", "Temp", "viejo.tmp"), 5*mb, 10)
	envejece(t, filepath.Join(dir, "LOCALAPPDATA", "Temp"), 10)
	nacido(t, filepath.Join(dir, "LOCALAPPDATA", "Temp", "viejo.tmp"), 10) // lo recién creado se deja, aunque la fecha de cambio sea vieja
	grande(t, filepath.Join(dir, "Vídeos", "boda.mkv"), 300*mb, 900)
	grande(t, filepath.Join(dir, "Vídeos", "de ayer.mkv"), 300*mb, 1)
	grande(t, filepath.Join(dir, "Vídeos", "pequeño.mkv"), 5*mb, 900)
	grande(t, filepath.Join(dir, "Juego", "datos.zip"), 200*mb, 900) // al lado de un programa
	writeFile(t, filepath.Join(dir, "Juego", "juego.exe"), 10)
	writeFile(t, filepath.Join(dir, "Juego", "motor.dll"), 10)
	grande(t, filepath.Join(dir, "steamapps", "common", "Otro", "intro.mp4"), 200*mb, 900)
	grande(t, filepath.Join(dir, "LOCALAPPDATA", "Programa", "copia.zip"), 200*mb, 900)
	grande(t, filepath.Join(dir, "raro.xyz"), 200*mb, 900) // no se sabe qué es
	a := appDePrueba(t, dir)
	p, err := a.SpacePlan()
	if err != nil {
		t.Fatal(err)
	}
	visto := map[int32]bool{}
	var temp, viejos *SpaceGroup
	for i := range p.Groups {
		g := &p.Groups[i]
		if g.Safe != (g.ID == "temp") {
			t.Errorf("«%s» viene como seguro: %v", g.ID, g.Safe)
		}
		if g.Why == "" || g.Items == nil {
			t.Errorf("a «%s» le falta el motivo o la lista", g.ID)
		}
		for _, it := range g.Items {
			if visto[it.ID] {
				t.Errorf("«%s» sale dos veces", it.Path)
			}
			visto[it.ID] = true
		}
		switch g.ID {
		case "temp":
			temp = g
		case "olvidados":
			viejos = g
		}
	}
	if temp == nil || temp.Size != 5*mb || !temp.Permanent {
		t.Fatalf("temporales: %+v", temp)
	}
	if viejos == nil || len(viejos.Items) != 1 || viejos.Items[0].Name != "boda.mkv" || viejos.Size != 300*mb || viejos.Permanent {
		t.Fatalf("olvidados: %+v", viejos)
	}
	// Todo de una vez: lo seguro se borra y lo elegido va a la papelera.
	r, err := a.MakeRoom([]string{"temp"}, nil, []int32{viejos.Items[0].ID}, nil)
	if err != nil || r.Freed != 5*mb || r.Binned != 300*mb || r.Undo == nil || r.Undo.Items != 1 {
		t.Fatalf("%+v %+v %v", r, r.Undo, err)
	}
	if exists(filepath.Join(dir, "Vídeos", "boda.mkv")) || !exists(filepath.Join(dir, "Vídeos", "de ayer.mkv")) {
		t.Fatal("no ha quitado lo que tocaba")
	}
	if _, err := a.Undo(0, ""); err != nil || !exists(filepath.Join(dir, "Vídeos", "boda.mkv")) {
		t.Fatalf("no vuelve: %v", err)
	}
}

// De cada archivo repetido se queda siempre una copia, aunque la que se iba a quedar esté dentro de
// otra cosa que también se ha elegido, o ya no esté en el disco.
func TestSiempreQuedaUnaCopia(t *testing.T) {
	otraBase(t)
	for que, c := range map[string]struct {
		grupos []string
		carpeta,
		borrada bool
		queda string
	}{
		"con otra a salvo":           {queda: "Uno"},
		"en los temporales":          {grupos: []string{"temp"}, queda: "Dos"},
		"en una carpeta elegida":     {carpeta: true, queda: "Dos"},
		"ya borrada desde otro lado": {borrada: true, queda: "Dos"},
	} {
		dir := t.TempDir()
		for _, v := range []string{"LOCALAPPDATA", "APPDATA", "USERPROFILE", "ProgramFiles", "ProgramFiles(x86)", "ProgramData", "TEMP", "TMP"} {
			t.Setenv(v, filepath.Join(dir, v))
		}
		uno, dos := filepath.Join(dir, "Uno", "foto.raw"), filepath.Join(dir, "Dos", "foto.raw")
		if c.grupos != nil {
			uno = filepath.Join(dir, "LOCALAPPDATA", "Temp", "foto.raw")
		}
		grande(t, uno, 3*mb, 20)
		grande(t, dos, 3*mb, 10)
		grande(t, filepath.Join(dir, "Dos", "suelto.raw"), 2*mb, 10)
		nacido(t, uno, 20)
		envejece(t, dir, 20)
		a := appDePrueba(t, dir)
		id := func(p string) int32 { return a.tree.findPath(relTo(p, dir)) }
		ids := []int32{id(dos), id(filepath.Join(dir, "Dos", "suelto.raw"))}
		if c.carpeta {
			ids = append(ids, id(filepath.Join(dir, "Uno")))
		}
		same := [][]int32{{id(uno), id(dos)}}
		if c.borrada {
			os.Remove(uno)
		}
		r, err := a.MakeRoom(c.grupos, nil, ids, same)
		if err != nil || len(r.Failed) != 0 {
			t.Fatalf("%s: %+v %v", que, r, err)
		}
		if exists(uno) != (c.queda == "Uno") || exists(dos) != (c.queda == "Dos") || exists(filepath.Join(dir, "Dos", "suelto.raw")) {
			t.Errorf("%s: la primera está: %v; la segunda: %v", que, exists(uno), exists(dos))
		}
	}
}

func TestPapeleraAparteDeLoSeguro(t *testing.T) {
	base := otraBase(t)
	writeFile(t, filepath.Join(base, "Papelera de mentira", "$R1.txt"), 2*mb)
	hace := time.Now().Add(-48 * time.Hour).Truncate(time.Second)
	os.Chtimes(grande(t, filepath.Join(base, "Papelera de mentira", "$I1.txt"), 10, 0), hace, hace)
	tr := newTree(`Q:\`, 1)
	tr.Nodes = append(tr.Nodes, Node{Flags: fDir, First: none, Next: none, Parent: none})
	l := findCandidates(tr, func(n *Node) int64 { return n.Size })
	if len(l) != 1 || l[0].Level != "papelera" || l[0].Size != 2*mb || l[0].When != hace.Unix() {
		t.Fatalf("%+v", l)
	}
}

func TestLaFechaDeNodeModulesEsLaDelProyecto(t *testing.T) {
	for _, activo := range []bool{false, true} {
		dir := t.TempDir()
		writeFile(t, filepath.Join(dir, "web", "node_modules", "x.js"), 3*mb)
		writeFile(t, filepath.Join(dir, "web", "src", "app.js"), 10)
		writeFile(t, filepath.Join(dir, "web", "package.json"), 10)
		envejece(t, dir, 200)
		if activo { // se tocó ayer un archivo del proyecto, no lo instalado
			ayer := time.Now().Add(-24 * time.Hour)
			os.Chtimes(filepath.Join(dir, "web", "src", "app.js"), ayer, ayer)
		}
		if c := grupo(t, dir, "node"); (c == nil) != activo {
			t.Fatalf("activo=%v: %+v", activo, c)
		}
	}
}

// ---------- qué ha crecido, por fechas ----------

func TestFechas(t *testing.T) {
	datosAparte(t)
	dir := t.TempDir()
	writeFile(t, filepath.Join(dir, "a", "a.bin"), 20*mb)
	a := testApp(t, dir)
	root := a.tree.RootPath
	dia := 24 * time.Hour
	for _, h := range []time.Duration{60 * dia, 20 * dia, 2 * dia} {
		s := foto(root, h, map[string]int64{"a": int64(h / dia)})
		s.Total, s.Free, s.Disk, s.Mode = 100, int64(h/dia)*10, 1000, "walk"
		if _, err := rememberScan(s); err != nil {
			t.Fatal(err)
		}
	}
	ahora := makeSnapshot(a.tree)
	if _, err := rememberScan(ahora); err != nil {
		t.Fatal(err)
	}
	a.info.When = ahora.Time
	l, err := a.Dates()
	if err != nil || len(l) != 4 || l[0].Free != 600 || l[0].Disk != 1000 || l[0].Mode != "walk" || !l[3].Current || l[2].Current {
		t.Fatalf("%+v %v", l, err)
	}
	in, err := a.CompareWith(l[0].Time)
	if err != nil || in.PrevTime != l[0].Time || a.prev.Dirs["a"] != 60 {
		t.Fatalf("%+v %v", in, err)
	}
	if g, err := a.Growth(); err != nil || g.PrevTime != l[0].Time {
		t.Fatalf("la lista no cambia de fecha: %+v %v", g, err)
	}
	if _, err := a.CompareWith(5); err == nil {
		t.Fatal("una fecha que no está")
	}
}

func TestFechasQueSobran(t *testing.T) {
	now := time.Date(2026, 12, 20, 20, 0, 0, 0, time.Local)
	var l []SnapInfo
	for h := 800 * 24; h >= 0; h -= 6 { // cuatro análisis al día durante más de dos años
		l = append(l, SnapInfo{Time: now.Add(-time.Duration(h) * time.Hour).Unix()})
	}
	keep := l[100].Time
	fuera := map[int64]bool{}
	for _, x := range thinDates(l, now.Unix(), keep) {
		fuera[x] = true
	}
	quedan, viejos := 0, 0
	for _, x := range l {
		if !fuera[x.Time] {
			quedan++
			if now.Unix()-x.Time > 548*86400 {
				viejos++
			}
		}
	}
	if fuera[keep] || fuera[now.Unix()] || viejos != 1 || quedan < 25 || quedan > 36 {
		t.Fatalf("quedan %d, viejos %d", quedan, viejos)
	}
}

// Un análisis guardado con la primera versión de este formato (no se rehace: si deja de leerse,
// alguien pierde su historial).
func TestFormatoDeLasFechas(t *testing.T) {
	datosAparte(t)
	muestra, err := os.ReadFile(filepath.Join("testdata", "historial-fecha-1.gz"))
	if err != nil {
		t.Fatal(err)
	}
	const root = `X:\`
	if err := escribeSeguro(datedPath(root, 1790000000), muestra); err != nil {
		t.Fatal(err)
	}
	if l := savedDates(root); len(l) != 1 || l[0].Time != 1790000000 || l[0].Total != 700*mb || l[0].Free != 5<<30 || l[0].Disk != 100<<30 {
		t.Fatalf("%+v", l)
	}
	s := loadDated(root, 1790000000)
	if s == nil || s.Dirs["vídeos"] != 600*mb || s.realPath("vídeos") != "Vídeos" || s.Mode != "mft" || s.min() != 8*mb {
		t.Fatalf("%+v", s)
	}
	// Uno estropeado no se enseña ni estorba.
	if err := escribeSeguro(datedPath(root, 1790000001), []byte("roto")); err != nil {
		t.Fatal(err)
	}
	if l := savedDates(root); len(l) != 1 {
		t.Fatalf("%+v", l)
	}
}

// ---------- buscar y listar ----------

func TestNombresParaBuscar(t *testing.T) {
	for _, c := range []struct {
		name, pattern string
		ok            bool
	}{{"img_1.jpg", "img_*.jpg", true}, {"img_1.png", "img_*.jpg", false}, {"foto.jpg", "f?to.*", true}, {"foto", "f?o", false}, {"a.b.c", "*.c", true}, {"a.c.b", "*.c", false}, {"", "*", true}, {"abc", "a*b*c*", true}} {
		if matchName([]byte(c.name), []byte(c.pattern)) != c.ok {
			t.Errorf("%q con %q", c.name, c.pattern)
		}
	}
	for _, c := range [][2]string{{"foto 2", "foto 10"}, {"árbol", "barco"}, {"a", "b"}, {"x9y", "x10a"}, {"uno", "uno más"}} {
		if compareNames([]byte(c[0]), []byte(c[1])) >= 0 || compareNames([]byte(c[1]), []byte(c[0])) <= 0 {
			t.Errorf("%q va antes que %q", c[0], c[1])
		}
	}
	dir := t.TempDir()
	for n, s := range map[string]int{"cancion.mp3": 900, "canción.mp3": 10, "CANCIÓN larga.mp3": 20, "IMG_1.jpg": 1, "IMG_2.jpg": 2, "otra IMG_3.jpg": 3} {
		writeFile(t, filepath.Join(dir, n), s)
	}
	a := testApp(t, dir)
	busca := func(s string) string {
		r, err := a.Find(FindQuery{Text: s, Cat: -1})
		if err != nil {
			t.Fatal(err)
		}
		var out []string
		for _, i := range r.Items {
			out = append(out, i.Name)
		}
		return strings.Join(out, ", ")
	}
	for q, quiero := range map[string]string{
		"cancion":     "cancion.mp3, CANCIÓN larga.mp3, canción.mp3",
		"canción":     "CANCIÓN larga.mp3, canción.mp3, cancion.mp3", // las que la llevan, primero
		"IMG_*.jpg":   "IMG_2.jpg, IMG_1.jpg",
		"img_?.JPG":   "IMG_2.jpg, IMG_1.jpg",
		"*img*":       "otra IMG_3.jpg, IMG_2.jpg, IMG_1.jpg",
		"larga canc*": "CANCIÓN larga.mp3",
	} {
		if s := busca(q); s != quiero {
			t.Errorf("%q → %s", q, s)
		}
	}
}

func TestCarpetasConMuchasCosas(t *testing.T) {
	dir := t.TempDir()
	const n = maxItems + 150
	for i := 0; i < n; i++ {
		if err := os.WriteFile(filepath.Join(dir, fmt.Sprintf("f%d.txt", i)), make([]byte, 1+i%700), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	a := testApp(t, dir)
	l, err := a.ListingBy(a.tree.Root, "name", false, 0)
	if err != nil || len(l.Items) != maxItems || l.More != 150 || l.Items[0].Name != "f0.txt" || l.Items[2].Name != "f2.txt" || l.Items[10].Name != "f10.txt" {
		t.Fatalf("%d %d %s %v", len(l.Items), l.More, l.Items[2].Name, err)
	}
	var suma int64
	for _, i := range l.Items {
		suma += i.Size
	}
	if suma+l.MoreSize != a.tree.Nodes[a.tree.Root].Size {
		t.Fatalf("%d + %d", suma, l.MoreSize)
	}
	m, err := a.ListingBy(a.tree.Root, "name", false, maxItems)
	if err != nil || len(m.Items) != 150 || m.More != 0 || m.From != maxItems || m.Items[149].Name != fmt.Sprintf("f%d.txt", n-1) {
		t.Fatalf("la tanda siguiente: %d %d %v", len(m.Items), m.More, err)
	}
	r, _ := a.ListingBy(a.tree.Root, "name", true, 0)
	if r.Items[0].Name != fmt.Sprintf("f%d.txt", n-1) {
		t.Fatalf("al revés: %s", r.Items[0].Name)
	}
	if s, _ := a.Listing(a.tree.Root); s.Items[0].Size != 700 {
		t.Fatalf("por tamaño: %d", s.Items[0].Size)
	}
}

func TestSinCambiosDesdeHace(t *testing.T) {
	dir := t.TempDir()
	for n, d := range map[string]int{"hoy.bin": 0, "medio.bin": 200, "viejo.bin": 800} {
		grande(t, filepath.Join(dir, n), 100, d)
	}
	a := testApp(t, dir)
	for dias, quiero := range map[int]int{0: 3, 182: 2, 365: 1, 730: 1, 3650: 0} {
		if l, err := a.TopFiles(a.tree.Root, -1, "", dias); err != nil || len(l) != quiero || l == nil {
			t.Errorf("%d días: %d %v", dias, len(l), err)
		}
	}
}

// ---------- guardar lista ----------

func TestGuardarLista(t *testing.T) {
	base, dir := otraBase(t), t.TempDir()
	d := time.Date(2026, 3, 1, 12, 30, 0, 0, time.Local)
	p := escribeTexto(t, filepath.Join(dir, "Carpeta", "ñu & co's.txt"), strings.Repeat("x", 1<<20))
	os.Chtimes(p, d, d)
	writeFile(t, filepath.Join(dir, "Carpeta", "b.txt"), 5)
	a := appDePrueba(t, dir)
	id := a.tree.findPath("Carpeta")
	f, err := a.SaveList(nil, id, `C:\Cosas: de "ayer"`)
	if err != nil || f != filepath.Join(base, "Guardado", "C Cosas de ayer.xlsx") {
		t.Fatalf("%s %v", f, err)
	}
	filas := leeXLSX(t, f)
	if len(filas) != 3 || strings.Join(filas[0], "|") != "Nombre|Carpeta|Tipo|Tamaño (MB)|Modificado" {
		t.Fatalf("%v", filas)
	}
	if x := filas[1]; x[0] != "ñu & co's.txt" || x[1] != filepath.Join(dir, "Carpeta") || x[2] != "Archivo" || x[3] != "1.000000" || x[4] != "46082.520833" {
		t.Fatalf("%v", x)
	}
	if f, err = a.SaveList([]int32{id}, a.tree.Root, ""); err != nil || filepath.Base(f) != "Lista de TurboCUT.xlsx" {
		t.Fatalf("%s %v", f, err)
	}
	if filas = leeXLSX(t, f); len(filas) != 2 || filas[1][0] != "Carpeta" || filas[1][2] != "Carpeta" {
		t.Fatalf("lo marcado: %v", filas)
	}
	// Con el archivo abierto en Excel no se puede guardar: se dice.
	h, err := windows.CreateFile(ptr(f), windows.GENERIC_READ, windows.FILE_SHARE_READ, nil, windows.OPEN_EXISTING, 0, 0)
	if err != nil {
		t.Fatal(err)
	}
	_, err = a.SaveList([]int32{id}, a.tree.Root, "")
	windows.CloseHandle(h)
	if err == nil || !strings.Contains(err.Error(), "Excel") {
		t.Fatalf("abierto en Excel: %v", err)
	}
	// Escrito sin la extensión, no se pisa el que ya hubiera con ella.
	pregunta := askSave
	defer func() { askSave = pregunta }()
	askSave = func(context.Context, string) (string, error) { return filepath.Join(dir, "mis cosas"), nil }
	escribeTexto(t, filepath.Join(dir, "mis cosas.xlsx"), "otra")
	if f, err = a.SaveList([]int32{id}, a.tree.Root, ""); err != nil || filepath.Base(f) != "mis cosas (2).xlsx" || lee(t, filepath.Join(dir, "mis cosas.xlsx")) != "otra" {
		t.Fatalf("%s %v", f, err)
	}
}

func leeXLSX(t *testing.T, path string) [][]string {
	t.Helper()
	z, err := zip.OpenReader(path)
	if err != nil {
		t.Fatal(err)
	}
	defer z.Close()
	var hoja struct {
		Rows []struct {
			Cells []struct {
				Text string `xml:"is>t"`
				Num  string `xml:"v"`
			} `xml:"c"`
		} `xml:"sheetData>row"`
	}
	for _, f := range z.File {
		r, err := f.Open()
		if err != nil {
			t.Fatal(err)
		}
		b, _ := io.ReadAll(r)
		r.Close()
		if err := xml.Unmarshal(b, &struct{ XMLName xml.Name }{}); err != nil {
			t.Fatalf("%s: %v", f.Name, err)
		}
		if f.Name == "xl/worksheets/sheet1.xml" {
			if err := xml.Unmarshal(b, &hoja); err != nil {
				t.Fatal(err)
			}
		}
	}
	var out [][]string
	for _, r := range hoja.Rows {
		var l []string
		for _, c := range r.Cells {
			l = append(l, c.Text+c.Num)
		}
		out = append(out, l)
	}
	return out
}

// ---------- ¿qué es esto? ----------

func TestQueEsEsto(t *testing.T) {
	for k, v := range map[string]string{"SystemRoot": `D:\Win`, "USERPROFILE": `D:\Gente\ana`, "LOCALAPPDATA": `D:\Gente\ana\AppData\Local`, "APPDATA": `D:\Gente\ana\AppData\Roaming`,
		"ProgramFiles": `D:\Programas`, "ProgramFiles(x86)": `D:\Programas (x86)`, "ProgramData": `D:\ProgramData`, "TEMP": `D:\Gente\ana\AppData\Local\Temp`, "OneDrive": `D:\Gente\ana\OneDrive`} {
		t.Setenv(k, v)
	}
	reglas := map[string]bool{"papelera": true}
	for _, r := range cleanRules() {
		reglas[r.id] = true
	}
	claves := map[string]bool{}
	for _, k := range knownPlaces() {
		if claves[k.key] {
			t.Errorf("«%s» está dos veces", k.key)
		}
		claves[k.key] = true
		if k.info.Title == "" || k.info.What == "" || k.info.Del != "no" && k.info.Del != "ojo" && k.info.Del != "si" {
			t.Errorf("a «%s» le falta algo: %+v", k.key, k.info)
		}
		if k.info.Clean != "" && !reglas[k.info.Clean] {
			t.Errorf("«%s» lleva a un grupo de Limpieza que no existe: %s", k.key, k.info.Clean)
		}
		if in, err := (&App{}).WhatIs(k.key); err != nil || in.Title != k.info.Title {
			t.Errorf("«%s»: %v", k.key, err)
		}
	}
	if len(claves) < 40 {
		t.Errorf("solo hay %d", len(claves))
	}
	f := newKnownFinder()
	for p, quiero := range map[string]string{`d:\win`: "windows", `d:\win\winsxs`: "winsxs", `d:\gente\ana`: "home", `d:\gente\ana\appdata\local`: "applocal", `e:\juegos\steamapps`: "steamapps",
		`e:\juegos\steamapps\common`: "steamapps", `d:\cosas\web\node_modules`: "nodemodules", `e:\$recycle.bin`: "recycle", `d:\programas`: "programfiles",
		// lo que se llama igual pero no está en su sitio no se explica
		`e:\win`: "", `d:\cosas\windows`: "", `d:\gente\otro`: "", `e:\copia\program files`: "", `d:\win\cosa`: ""} {
		if k := f.of(p, true); k != quiero {
			t.Errorf("%s → %q (quería %q)", p, k, quiero)
		}
	}
	if k := f.of(`c:\hiberfil.sys`, false); k != "hiberfil" {
		t.Errorf("hiberfil → %q", k)
	}
	if k := f.of(`c:\hiberfil.sys`, true) + f.of(`d:\win`, false) + f.of(`c:\cosas\hiberfil.sys`, false); k != "" {
		t.Errorf("confunde carpetas y archivos: %q", k)
	}
}

func TestTusCarpetas(t *testing.T) {
	t.Setenv("USERPROFILE", `D:\Gente\ana`)
	t.Setenv("OneDrive", `D:\Gente\ana\OneDrive`)
	visto := map[string]string{}
	for _, y := range yourFolders() {
		visto[strings.ToLower(y.Path)] = y.Name
	}
	for p, n := range map[string]string{`d:\gente\ana\documents`: "Documentos", `d:\gente\ana\pictures`: "Imágenes", `d:\gente\ana\desktop`: "Escritorio", `d:\gente\ana\downloads`: "Descargas", `d:\gente\ana\onedrive`: "OneDrive"} {
		if visto[p] != n {
			t.Errorf("%s: %q", p, visto[p])
		}
	}
}

// ---------- programas ----------

// colmena abre un registro aparte, en un archivo temporal: el de Windows no se toca.
func colmena(t *testing.T) registry.Key {
	t.Helper()
	var h windows.Handle
	load := windows.NewLazySystemDLL("advapi32.dll").NewProc("RegLoadAppKeyW")
	if r, _, _ := load.Call(uintptr(unsafe.Pointer(ptr(filepath.Join(t.TempDir(), "registro.dat")))), uintptr(unsafe.Pointer(&h)), registry.ALL_ACCESS, 0, 0); r != 0 {
		t.Skipf("Windows no deja abrir un registro aparte (%d)", r)
	}
	t.Cleanup(func() { registry.Key(h).Close() })
	return registry.Key(h)
}

func TestProgramasDelRegistro(t *testing.T) {
	raiz := colmena(t)
	pf := t.TempDir()
	t.Setenv("ProgramFiles", pf)
	exe := filepath.Join(pf, "Editor de fotos", "editor.exe")
	writeFile(t, exe, 100)
	pon := func(clave string, v map[string]any) {
		k, _, err := registry.CreateKey(raiz, `Desinstalar\`+clave, registry.ALL_ACCESS)
		if err != nil {
			t.Fatal(err)
		}
		defer k.Close()
		for n, x := range v {
			switch x := x.(type) {
			case string:
				err = k.SetStringValue(n, x)
			case int:
				err = k.SetDWordValue(n, uint32(x))
			}
			if err != nil {
				t.Fatal(err)
			}
		}
	}
	pon("editor", map[string]any{"DisplayName": "Editor", "Publisher": "Fotos SA", "UninstallString": `"` + exe + `" /quitar`, "DisplayIcon": exe + ",0", "EstimatedSize": 2048, "InstallDate": "20260301"})
	pon("con carpeta", map[string]any{"DisplayName": "Con carpeta", "UninstallString": "x.exe", "InstallLocation": `D:\Juegos\Ese\`})
	pon("pieza", map[string]any{"DisplayName": "Pieza", "UninstallString": "x", "SystemComponent": 1})
	pon("parche", map[string]any{"DisplayName": "Parche", "UninstallString": "x", "ParentKeyName": "editor"})
	pon("sin nombre", map[string]any{"UninstallString": "x"})
	pon("sin quitar", map[string]any{"DisplayName": "Sin desinstalador"})
	l := readUninstall(raiz, "Desinstalar", "yo", 0)
	if len(l) != 2 {
		t.Fatalf("salen %d", len(l))
	}
	e, c := l[1], l[0]
	if e.Name != "Editor" {
		e, c = c, e
	}
	if e.Key != `yo\editor` || e.Publisher != "Fotos SA" || e.declared != 2<<20 || e.Path != filepath.Dir(exe) || time.Unix(e.When, 0).Format("2006-01-02") != "2026-03-01" {
		t.Fatalf("%+v", e)
	}
	if c.Path != `D:\Juegos\Ese` {
		t.Fatalf("%+v", c)
	}
	if !stillInstalled(e) {
		t.Fatal("está y dice que no")
	}
	if err := registry.DeleteKey(raiz, `Desinstalar\editor`); err != nil {
		t.Fatal(err)
	}
	if stillInstalled(e) {
		t.Fatal("no está y dice que sí")
	}
}

func TestCarpetaDeUnPrograma(t *testing.T) {
	for k, v := range map[string]string{"ProgramFiles": `C:\Program Files`, "ProgramFiles(x86)": `C:\Program Files (x86)`, "LOCALAPPDATA": `C:\Users\ana\AppData\Local`, "SystemRoot": `C:\Windows`, "USERPROFILE": `C:\Users\ana`} {
		t.Setenv(k, v)
	}
	for in, quiero := range map[string]string{`"C:\Program Files\Uno\"`: `C:\Program Files\Uno`, `C:\Program Files`: "", `C:\`: "", `C:\Windows\System32`: "", `C:\Users`: "", `relativa`: "", "": "", `D:\Juego`: `D:\Juego`,
		`C:\Users\ana\AppData\Local\Programs`: "", `C:\Users\ana\AppData\Local\Programs\Dos`: `C:\Users\ana\AppData\Local\Programs\Dos`, `C:\Program Files\Common Files`: ""} {
		if s := cleanDir(in); s != quiero {
			t.Errorf("%q → %q", in, s)
		}
	}
	// Sin carpeta apuntada, la de su desinstalador: tampoco se ofrece mover. Nunca una de las del usuario.
	for in, quiero := range map[string]string{`D:\Juegos\Foo\unins000.exe`: `D:\Juegos\Foo`, `C:\Users\ana\Downloads\quitar.exe`: "", `C:\Users\ana\quitar.exe`: "", `C:\Windows\System32\msiexec.exe`: "", `D:\quitar.exe`: "", "": ""} {
		if s := guardDir(in); s != quiero {
			t.Errorf("desinstalador %q → %q", in, s)
		}
	}
	a := &App{}
	a.keepDirs([]*Program{{Name: "Foo", guard: `D:\Juegos\Foo`}, {Name: "Nada"}})
	if d := a.programDirs(); len(d) != 1 || d[0].dir != `d:\juegos\foo` {
		t.Errorf("%+v", d)
	}
	for in, quiero := range map[string]string{`C:\Program Files\Uno\bin\uno.exe,1`: `C:\Program Files\Uno\bin`, `C:\Program Files\suelto.exe`: "", `C:\Windows\Installer\x.ico`: "", `D:\Otra\x.exe`: ""} {
		if s := dirOfIcon(in); s != quiero {
			t.Errorf("icono %q → %q", in, s)
		}
	}
	if f, n := iconFile(`"C:\a, b\x.exe",-12`); f != `C:\a, b\x.exe` || n != -12 {
		t.Errorf("%q %d", f, n)
	}
}

func TestOrdenDeDesinstalar(t *testing.T) {
	dir := t.TempDir()
	exe := filepath.Join(dir, "Mi programa", "unins000.exe")
	writeFile(t, exe, 1)
	writeFile(t, filepath.Join(dir, "Mi"), 1) // un archivo con el principio del nombre, sin ser un programa
	for in, quiero := range map[string][2]string{
		`"` + exe + `" /SILENT /x`:              {exe, "/SILENT /x"},
		exe + ` /quitar "una cosa"`:             {exe, `/quitar "una cosa"`},
		exe:                                     {exe, ""},
		`"C:\no está\x.exe" /a`:                 {"", "/a"},
		`..\otra\x.exe`:                         {"", ""},
		"":                                      {"", ""},
		`"` + exe:                               {"", ""},
		strings.TrimSuffix(exe, ".exe") + " -q": {exe, "-q"},
	} {
		if e, a := splitCommand(in); !strings.EqualFold(e, quiero[0]) || a != quiero[1] {
			t.Errorf("%q → %q %q", in, e, a)
		}
	}
	if e, a := splitCommand("MsiExec.exe /X{123}"); !strings.HasSuffix(strings.ToLower(e), `system32\msiexec.exe`) || a != "/X{123}" {
		t.Errorf("msiexec → %q %q", e, a)
	}
}

func TestJuegosDeSteam(t *testing.T) {
	steam, otra := t.TempDir(), t.TempDir()
	escribeTexto(t, filepath.Join(steam, "steamapps", "libraryfolders.vdf"), "\"libraryfolders\"\n{\n\t\"0\"\n\t{\n\t\t\"path\"\t\t\""+strings.ReplaceAll(steam, `\`, `\\`)+"\"\n\t}\n\t\"1\"\n\t{\n\t\t\"path\"\t\t\""+strings.ReplaceAll(otra, `\`, `\\`)+"\"\n\t}\n}\n")
	acf := func(id, name, dir string) string {
		return "\"AppState\"\n{\n\t\"appid\"\t\t\"" + id + "\"\n\t\"name\"\t\t\"" + name + "\"\n\t\"installdir\"\t\t\"" + dir + "\"\n\t\"SizeOnDisk\"\t\t\"5000\"\n\t\"LastUpdated\"\t\t\"1700000000\"\n\t\"InstalledDepots\"\n\t{\n\t\t\"9\"\n\t\t{\n\t\t\t\"size\"\t\t\"1\"\n\t\t}\n\t}\n}\n"
	}
	m := escribeTexto(t, filepath.Join(steam, "steamapps", "appmanifest_10.acf"), acf("10", "Juego \\\"uno\\\"", "Uno"))
	escribeTexto(t, filepath.Join(otra, "steamapps", "appmanifest_20.acf"), acf("20", "Juego dos", "Dos"))
	escribeTexto(t, filepath.Join(otra, "steamapps", "appmanifest_228980.acf"), acf("228980", "Steamworks Common Redistributables", "Steamworks Shared"))
	escribeTexto(t, filepath.Join(otra, "steamapps", "appmanifest_30.acf"), acf("30", "Malo", `..\\..\\Windows`))
	escribeTexto(t, filepath.Join(otra, "steamapps", "appmanifest_40.acf"), "roto")
	l := steamGames(steam)
	if len(l) != 2 || l[0].Name != `Juego "uno"` || l[0].Path != filepath.Join(steam, "steamapps", "common", "Uno") || l[0].declared != 5000 || l[0].When != 1700000000 ||
		l[1].Path != filepath.Join(otra, "steamapps", "common", "Dos") {
		t.Fatalf("%+v", l)
	}
	junto := mergeSteam([]*Program{{Key: `pc64\Steam App 10`, Name: "Juego uno", icon: "x.ico"}, {Key: `pc64\Otro`, Name: "Otro", Path: `C:\Otro`}, {Key: `pc32\Otro`, Name: "Otro", Path: `C:\Otro`}}, l)
	if len(junto) != 3 || junto[0].icon != "x.ico" || junto[2].Name != "Otro" {
		t.Fatalf("%+v", junto)
	}
	if !stillInstalled(l[0]) {
		t.Fatal("sigue instalado")
	}
	os.Remove(m)
	if stillInstalled(l[0]) || steamGames("") != nil {
		t.Fatal("ya no está")
	}
}

func TestDesinstalar(t *testing.T) {
	base, dir := otraBase(t), t.TempDir()
	writeFile(t, filepath.Join(dir, "Editor", "editor.exe"), 3*mb)
	writeFile(t, filepath.Join(dir, "Editor", "ajustes.ini"), 1000)
	writeFile(t, filepath.Join(dir, "Suite", "a.exe"), 500)
	j := func(s string) string { return strings.ReplaceAll(s, `\`, `\\`) }
	lista := func(editor bool) {
		s := `{"key":"pc64\\Lejos","name":"Lejos","kind":"programa","size":900},{"key":"pc64\\A","name":"A","kind":"programa","path":"` + j(filepath.Join(dir, "Suite")) + `","size":7},{"key":"pc64\\B","name":"B","kind":"programa","path":"` + j(filepath.Join(dir, "Suite")) + `","size":8}`
		if editor {
			s += `,{"key":"pc64\\Editor","name":"Editor","kind":"programa","path":"` + j(filepath.Join(dir, "Editor")) + `","size":50}`
		}
		escribeTexto(t, filepath.Join(base, "programas.json"), "["+s+"]")
	}
	lista(true)
	a := appDePrueba(t, dir)
	hecho := make(chan UninstallDone, 2)
	emite = func(_ context.Context, n string, d ...any) {
		if n == "uninstalled" {
			hecho <- d[0].(UninstallDone)
		}
	}
	l, err := a.Programs()
	if err != nil || len(l) != 4 || l[0].Name != "Editor" || !l[0].Real || l[0].ID != a.tree.findPath("Editor") || l[0].Size < 3*mb {
		t.Fatalf("%+v %v", l[0], err)
	}
	if l[1].Name != "Lejos" || l[1].Real || l[1].Size != 900 || l[2].Real || l[2].Size != 8 {
		t.Fatalf("lo que no se puede medir: %+v %+v", l[1], l[2])
	}
	if err := a.Uninstall("no está"); err == nil {
		t.Fatal("desinstala lo que no está")
	}
	if err := a.Uninstall(`pc64\Editor`); err != nil {
		t.Fatal(err)
	}
	if s := lee(t, filepath.Join(base, "abierto.txt")); s != "desinstalador pc64\\Editor\n" {
		t.Fatalf("%q", s)
	}
	select {
	case d := <-hecho:
		t.Fatalf("todavía no se ha desinstalado: %+v", d)
	case <-time.After(300 * time.Millisecond):
	}
	os.Remove(filepath.Join(dir, "Editor", "editor.exe"))
	lista(false)
	d := <-hecho
	if d.Gave || d.Left != 1000 || d.Files != 1 || d.Freed < 3*mb || d.ID != a.tree.findPath("Editor") {
		t.Fatalf("con restos: %+v", d)
	}
	// En su carpeta hay otro programa: lo que queda no son restos, y no se ofrece borrarlo.
	if err := a.Uninstall(`pc64\A`); err != nil {
		t.Fatal(err)
	}
	escribeTexto(t, filepath.Join(base, "programas.json"), `[{"key":"pc64\\Lejos","name":"Lejos","kind":"programa","size":900},{"key":"pc64\\B","name":"B","kind":"programa","path":"`+j(filepath.Join(dir, "Suite"))+`","size":8}]`)
	if d := <-hecho; d.Gave || d.Left != 0 || d.Files != 0 {
		t.Fatalf("carpeta de varios: %+v", d)
	}
	// Decir que no en el desinstalador: se deja de esperar.
	if err := a.Uninstall(`pc64\Lejos`); err != nil {
		t.Fatal(err)
	}
	a.StopWaiting(`pc64\Lejos`)
	if d := <-hecho; !d.Gave || d.Name != "Lejos" {
		t.Fatalf("%+v", d)
	}
}

// ---------- mover ----------

// paraMover prepara un disco de muestra que no parece de un programa ni de Windows.
func paraMover(t *testing.T) (dir, otro string) {
	t.Helper()
	base := otraBase(t)
	for _, v := range []string{"LOCALAPPDATA", "APPDATA", "USERPROFILE", "ProgramFiles", "ProgramFiles(x86)", "ProgramData", "OneDrive"} {
		t.Setenv(v, filepath.Join(base, "ficticio", v))
	}
	return t.TempDir(), carpetaFalsa("Otro disco")
}

func arbolito(t *testing.T, dir string) {
	t.Helper()
	escribeTexto(t, filepath.Join(dir, "Viaje", "uno.txt"), strings.Repeat("uno", 5000))
	escribeTexto(t, filepath.Join(dir, "Viaje", "dentro", "dos.txt"), "dos")
	writeFile(t, filepath.Join(dir, "Viaje", "vacío.txt"), 0)
	if err := os.MkdirAll(filepath.Join(dir, "Viaje", "sin nada"), 0o755); err != nil {
		t.Fatal(err)
	}
	envejece(t, filepath.Join(dir, "Viaje"), 100)
}

func quedan(t *testing.T, dir string) string {
	t.Helper()
	es, _ := os.ReadDir(dir)
	var out []string
	for _, e := range es {
		out = append(out, e.Name())
	}
	return strings.Join(out, ", ")
}

func TestMover(t *testing.T) {
	dir, otro := paraMover(t)
	arbolito(t, dir)
	uno := filepath.Join(dir, "Viaje", "uno.txt")
	if err := os.Chmod(uno, 0o444); err != nil { // de solo lectura: también se mueve
		t.Fatal(err)
	}
	a := appDePrueba(t, dir)
	id := a.tree.findPath("Viaje")
	p, err := a.MovePlan([]int32{id})
	if err != nil || p.Why != "" || p.Files != 3 || p.Size != 15003 || len(p.Targets) != 2 || !p.Targets[0].Enough || p.Targets[1].Enough || p.Targets[1].Why != "No cabe" {
		t.Fatalf("%+v %v", p, err)
	}
	if m, err := a.MenuFor([]int32{id}); err != nil || !m.Move {
		t.Fatalf("%+v %v", m, err)
	}
	if m, err := a.MenuFor(nil); err != nil || !m.Disks || m.Move { // sin elegir nada: solo si hay otro disco
		t.Fatalf("%+v %v", m, err)
	}
	escribeTexto(t, filepath.Join(otro, "Viaje", "otra cosa.txt"), "no se pisa")
	fases := map[string]bool{}
	var mu sync.Mutex
	emite = func(_ context.Context, n string, d ...any) {
		if n == "work" {
			mu.Lock()
			fases[d[0].(WorkProgress).Phase] = true
			mu.Unlock()
		}
	}
	r, err := a.Move([]int32{id}, otro)
	if err != nil || r.Moved != 1 || r.Size != 15003 || len(r.Failed) != 0 || r.Cancelled || r.Paths[0] != filepath.Join(otro, "Viaje (2)") {
		t.Fatalf("%+v %v", r, err)
	}
	if !fases["copiando"] || !fases["quitando"] {
		t.Fatalf("no dice por dónde va: %v", fases)
	}
	n := r.Paths[0]
	if lee(t, filepath.Join(n, "uno.txt")) != strings.Repeat("uno", 5000) || lee(t, filepath.Join(n, "dentro", "dos.txt")) != "dos" || !exists(filepath.Join(n, "sin nada")) || !exists(filepath.Join(n, "vacío.txt")) {
		t.Fatal("no ha llegado todo")
	}
	for _, x := range []string{"", "uno.txt", "dentro"} {
		st, err := os.Stat(filepath.Join(n, x))
		if err != nil || time.Since(st.ModTime()) < 99*24*time.Hour {
			t.Errorf("«%s» no conserva la fecha: %v %v", x, st.ModTime(), err)
		}
	}
	if st, _ := os.Stat(filepath.Join(n, "uno.txt")); st.Mode().Perm()&0o200 != 0 {
		t.Error("ha perdido el «solo lectura»")
	}
	os.Chmod(filepath.Join(n, "uno.txt"), 0o666)
	if s := quedan(t, dir); s != "" || a.tree.findPath("Viaje") != none {
		t.Fatalf("en el sitio de antes queda: %s", s)
	}
	if s := quedan(t, otro); s != "Viaje, Viaje (2)" || lee(t, filepath.Join(otro, "Viaje", "otra cosa.txt")) != "no se pisa" {
		t.Fatalf("en el otro disco: %s", s)
	}
}

func TestMoverYArrepentirse(t *testing.T) {
	dir, otro := paraMover(t)
	arbolito(t, dir)
	grande(t, filepath.Join(dir, "Viaje", "zz grande.bin"), 60*mb, 100)
	a := appDePrueba(t, dir)
	id := a.tree.findPath("Viaje")
	antes := a.tree.Nodes[a.tree.Root].Size
	for _, cuando := range []int64{0, 1, 50 * mb} { // nada más empezar, con lo primero copiado y a mitad del grande
		var mu sync.Mutex
		copiando := false
		emite = func(_ context.Context, n string, d ...any) {
			if n != "work" {
				return
			}
			mu.Lock()
			copiando = copiando || d[0].(WorkProgress).Phase == "copiando"
			mu.Unlock()
			if d[0].(WorkProgress).Done >= cuando {
				a.CancelWork()
			}
		}
		r, err := a.Move([]int32{id}, otro)
		if err != nil || !r.Cancelled || r.Moved != 0 || len(r.Failed) != 0 {
			t.Fatalf("a los %d: %+v %v", cuando, r, err)
		}
		mu.Lock()
		if copiando != (cuando > 0) { // cancelado mientras mira lo que hay, ni empieza a copiar
			t.Fatalf("a los %d, copiando: %v", cuando, copiando)
		}
		mu.Unlock()
		if s := quedan(t, otro); s != "" {
			t.Fatalf("a los %d queda a medias: %s", cuando, s)
		}
		if lee(t, filepath.Join(dir, "Viaje", "dentro", "dos.txt")) != "dos" || a.tree.Nodes[a.tree.Root].Size != antes || quedan(t, dir) != "Viaje" {
			t.Fatal("ha tocado el original")
		}
	}
	if a.workDone != nil {
		t.Fatal("se queda como si siguiera en marcha")
	}
}

func TestMoverSiAlgoFalla(t *testing.T) {
	dir, otro := paraMover(t)
	arbolito(t, dir)
	a := appDePrueba(t, dir)
	id := a.tree.findPath("Viaje")
	uno := filepath.Join(dir, "Viaje", "uno.txt")
	intacto := func(que string) {
		t.Helper()
		if s := quedan(t, otro); s != "" {
			t.Fatalf("%s: en el otro disco queda %s", que, s)
		}
		if quedan(t, dir) != "Viaje" || !exists(uno) || a.tree.findPath("Viaje") == none {
			t.Fatalf("%s: ha tocado el original: %s", que, quedan(t, dir))
		}
	}
	// Abierto por otro programa que deja leer pero no quitar.
	h, err := windows.CreateFile(ptr(uno), windows.GENERIC_READ, windows.FILE_SHARE_READ, nil, windows.OPEN_EXISTING, 0, 0)
	if err != nil {
		t.Fatal(err)
	}
	r, err := a.Move([]int32{id}, otro)
	windows.CloseHandle(h)
	if err != nil || r.Moved != 0 || len(r.Failed) != 1 || !strings.Contains(r.Failed[0].Reason, "abierto") {
		t.Fatalf("en uso: %+v %v", r, err)
	}
	intacto("en uso")
	// Cambia mientras se copia.
	id = a.tree.findPath("Viaje")
	emite = func(_ context.Context, n string, d ...any) {
		if n == "work" && d[0].(WorkProgress).Phase == "copiando" && !exists(filepath.Join(dir, "Viaje", "recién llegado.txt")) {
			writeFile(t, filepath.Join(dir, "Viaje", "recién llegado.txt"), 5)
		}
	}
	if r, err = a.Move([]int32{id}, otro); err != nil || r.Moved != 0 || len(r.Failed) != 1 || !strings.Contains(r.Failed[0].Reason, "cambiado") {
		// Si aparece antes de apuntar lo que hay, se mueve también: aquí llega después.
		t.Fatalf("cambia mientras: %+v %v", r, err)
	}
	intacto("cambia mientras")
	id = a.tree.findPath("Viaje")
	emite = func(context.Context, string, ...any) {}
	// Un enlace dentro: no se empieza.
	if err := os.Symlink(dir, filepath.Join(dir, "Viaje", "enlace")); err == nil {
		if _, err := a.Move([]int32{id}, otro); err == nil || !strings.Contains(err.Error(), "enlace") {
			t.Fatalf("con un enlace: %v", err)
		}
		os.Remove(filepath.Join(dir, "Viaje", "enlace"))
		intacto("con un enlace")
	}
	for que, d := range map[string]string{"mismo disco": dir, "no existe": filepath.Join(otro, "nada")} {
		if _, err := a.Move([]int32{id}, d); err == nil {
			t.Errorf("%s: lo mueve", que)
		}
	}
	intacto("sitios malos")
	if errors.Is(destError(windows.ERROR_DISK_FULL, otro), windows.ERROR_DISK_FULL) || !strings.Contains(destError(windows.ERROR_DISK_FULL, otro).Error(), "llenado") {
		t.Error("el disco lleno no se dice en llano")
	}
}

func TestLoQueNoSeMueve(t *testing.T) {
	dir, _ := paraMover(t)
	t.Setenv("SystemRoot", filepath.Join(dir, "Win"))
	t.Setenv("ProgramFiles", filepath.Join(dir, "Programas"))
	t.Setenv("USERPROFILE", filepath.Join(dir, "Gente", "ana"))
	t.Setenv("APPDATA", filepath.Join(dir, "Gente", "ana", "AppData", "Roaming"))
	t.Setenv("LOCALAPPDATA", filepath.Join(dir, "Gente", "ana", "AppData", "Local"))
	for _, p := range []string{`Win\System32`, `Programas\Uno`, `Gente\ana\AppData\Local\Uno`, `Gente\ana\Documents\cartas`, `Biblio\steamapps\common\Juego`, `Epic Games\Otro`, `Suelto\Editor`, `Gente\ana\Fotos`, `Cosas`} {
		writeFile(t, filepath.Join(dir, p, "x.txt"), 10)
	}
	escribeTexto(t, filepath.Join(carpetaFalsa(""), "programas.json"), `[{"key":"a","name":"Editor","kind":"programa","path":"`+strings.ReplaceAll(filepath.Join(dir, "Suelto", "Editor"), `\`, `\\`)+`"}]`)
	a := appDePrueba(t, dir)
	for p, se := range map[string]bool{`Win`: false, `Win\System32`: false, `Programas`: false, `Programas\Uno`: false, `Gente`: false, `Gente\ana`: false, `Gente\ana\AppData\Local\Uno`: false, `Gente\ana\Documents`: false,
		`Biblio`: false, `Biblio\steamapps\common\Juego`: false, `Epic Games\Otro`: false, `Suelto\Editor`: false, `Suelto`: false,
		`Gente\ana\Documents\cartas`: true, `Gente\ana\Fotos`: true, `Cosas`: true, `Cosas\x.txt`: true} {
		if why := a.stays(a.tree, a.tree.findPath(p)); (why == "") != se {
			t.Errorf("«%s»: %q", p, why)
		}
	}
	p, err := a.MovePlan([]int32{a.tree.findPath("Win")})
	if err != nil || !strings.Contains(p.Why, "«Win» no se puede mover") {
		t.Fatalf("%+v %v", p, err)
	}
	if _, err := a.Move([]int32{a.tree.findPath("Cosas"), a.tree.findPath("Win")}, carpetaFalsa("Otro disco")); err == nil || !exists(filepath.Join(dir, "Cosas", "x.txt")) {
		t.Fatalf("mueve Windows: %v", err)
	}
}

// ---------- comprimir ----------

func TestComprimir(t *testing.T) {
	dir, _ := paraMover(t)
	if !canCompress(dir) {
		t.Skip("el disco temporal no es NTFS")
	}
	texto := strings.Repeat("Esto se comprime la mar de bien. ", 40_000)
	for i := 0; i < 4; i++ {
		escribeTexto(t, filepath.Join(dir, "Datos", fmt.Sprintf("d%d.txt", i)), texto)
	}
	writeFile(t, filepath.Join(dir, "Datos", "foto.jpg"), 200<<10) // ya viene comprimida: ni se intenta
	writeFile(t, filepath.Join(dir, "Datos", "corto.txt"), 100)
	envejece(t, filepath.Join(dir, "Datos"), 50)
	a := appDePrueba(t, dir)
	a.settings.Measure = "alloc"
	id := a.tree.findPath("Datos")
	ocupa := func() int64 { return a.tree.Nodes[a.tree.findPath("Datos")].Alloc }
	antes := ocupa()
	p, err := a.CompressPlan(id)
	total := int64(4 * len(texto))
	if err != nil || p.Files != 4 || p.Done != 0 || p.Save < total/2 || p.Save > total || p.Free == 0 {
		t.Fatalf("%+v %v", p, err)
	}
	r, err := a.Compress(id, true)
	if err != nil || r.Cancelled || r.Skipped != 0 {
		t.Fatalf("%+v %v", r, err)
	}
	if r.Files == 0 {
		t.Skip("este Windows no comprime así")
	}
	if r.Files != 4 || r.Saved < p.Save*8/10 {
		t.Fatalf("prometía %d: %+v", p.Save, r)
	}
	if d := antes - ocupa(); d < r.Saved*9/10 {
		t.Errorf("la lista dice que solo ha bajado %d (%d → %d)", d, antes, ocupa())
	}
	uno := filepath.Join(dir, "Datos", "d1.txt")
	if st, _ := os.Stat(uno); lee(t, uno) != texto || st.Size() != int64(len(texto)) || time.Since(st.ModTime()) < 49*24*time.Hour {
		t.Fatal("el archivo ha cambiado")
	}
	id = r.ID
	if p, err = a.CompressPlan(id); err != nil || p.Files != 0 || p.Done != 4 || p.Saved != r.Saved {
		t.Fatalf("ya comprimida: %+v %v", p, err)
	}
	if r, err = a.Compress(id, false); err != nil || r.Files != 4 || r.Saved > -total/2 || lee(t, uno) != texto {
		t.Fatalf("como estaba: %+v %v", r, err)
	}
	if p, _ = a.CompressPlan(r.ID); p.Done != 0 || p.Files != 4 {
		t.Fatalf("%+v", p)
	}
	// Cancelar deja cada archivo entero.
	emite = func(_ context.Context, n string, d ...any) {
		if n == "work" {
			a.CancelWork()
		}
	}
	if r, err = a.Compress(r.ID, true); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 4; i++ {
		if lee(t, filepath.Join(dir, "Datos", fmt.Sprintf("d%d.txt", i))) != texto {
			t.Fatal("cancelar ha roto un archivo")
		}
	}
	t.Setenv("SystemRoot", filepath.Join(dir, "Datos"))
	if _, err := a.CompressPlan(r.ID); err == nil {
		t.Fatal("deja comprimir Windows")
	}
}

func TestCuantoSeComprime(t *testing.T) {
	if r := ratioOf(bytes.Repeat([]byte("hola "), 20_000)); r > 0.2 {
		t.Errorf("texto repetido: %f", r)
	}
	ruido, x := make([]byte, 100<<10), uint32(1)
	for i := range ruido {
		x = x*1664525 + 1013904223
		ruido[i] = byte(x >> 24)
	}
	if r := ratioOf(ruido); r < 0.95 {
		t.Errorf("ruido: %f", r)
	}
	if ratioOf(nil) != 1 {
		t.Error("nada")
	}
}

// En modo turbo, lo que ocupa un archivo comprimido así está en un flujo aparte.
func TestComprimidoEnLaMFT(t *testing.T) {
	r := newRec(1, 1, 0)
	r.si(time.Now(), 0)
	r.fn(5, 5, "a.txt", 3)
	r.dataNonResident(1<<20, 0, []byte{0x01, 0x10, 0})
	con := func(name string, alloc int64) {
		u := utf16.Encode([]rune(name))
		at := r.off
		r.dataNonResident(alloc-100, alloc, append(make([]byte, 2*len(u)), 0x11, 1, 0x30, 0))
		a := r.b[at:]
		a[9] = byte(len(u))
		binary.LittleEndian.PutUint16(a[0x0A:], 0x40)
		for i, c := range u {
			binary.LittleEndian.PutUint16(a[0x40+2*i:], c)
		}
	}
	con("WofCompressedData", 40960)
	con("Zone.Identifier.x", 8192) // otro flujo con las mismas letras: no cuenta
	var n Node
	var ax mftAux
	parseRecord(r.done(), 30, 0, &n, &ax, nil, nil)
	if n.Size != 1<<20 || n.Alloc != 40960 {
		t.Fatalf("mide %d y ocupa %d", n.Size, n.Alloc)
	}
}

// ---------- vista previa ----------

func TestVistaPrevia(t *testing.T) {
	dir := t.TempDir()
	img := image.NewRGBA(image.Rect(0, 0, 800, 400))
	for i := range img.Pix {
		img.Pix[i] = 255
	}
	img.Set(3, 3, color.Black)
	var b bytes.Buffer
	png.Encode(&b, img)
	escribeTexto(t, filepath.Join(dir, "foto.png"), b.String())
	escribeTexto(t, filepath.Join(dir, "notas.txt"), "\xEF\xBB\xBFmañana "+strings.Repeat("ñ", 3000))
	escribeTexto(t, filepath.Join(dir, "vieja.txt"), "ma\xF1ana cuesta 5 \x80")
	u := []byte{0xFF, 0xFE}
	for _, c := range utf16.Encode([]rune("mañana")) {
		u = append(u, byte(c), byte(c>>8))
	}
	escribeTexto(t, filepath.Join(dir, "ancha.txt"), string(u))
	escribeTexto(t, filepath.Join(dir, "raro.dat"), "\x00\x01\x02nada")
	escribeTexto(t, filepath.Join(dir, "dibujo.svg"), `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>`)
	writeFile(t, filepath.Join(dir, "vacío.png"), 0)
	writeFile(t, filepath.Join(dir, "rota.jpg"), 3000)
	writeFile(t, filepath.Join(dir, "carpeta", "x"), 1)
	a := testApp(t, dir)
	ve := func(n string, big bool) *Preview {
		t.Helper()
		p, err := a.Preview(a.tree.findPath(n), big)
		if err != nil {
			t.Fatal(err)
		}
		return p
	}
	if p := ve("notas.txt", false); p.Kind != "texto" || !strings.HasPrefix(p.Text, "mañana ñ") || !p.More || strings.ContainsRune(p.Text, '�') {
		t.Errorf("texto: %q", p.Text[:20])
	}
	if p := ve("notas.txt", true); p.More || len(p.Text) < 6000 {
		t.Errorf("texto en grande: %d", len(p.Text))
	}
	if p := ve("vieja.txt", false); p.Text != "mañana cuesta 5 €" {
		t.Errorf("letras de antes: %q", p.Text)
	}
	if p := ve("ancha.txt", false); p.Text != "mañana" {
		t.Errorf("dos bytes por letra: %q", p.Text)
	}
	for _, n := range []string{"raro.dat", "vacío.png", "carpeta", "rota.jpg"} {
		if p := ve(n, false); p.Kind+p.Img != "" {
			t.Errorf("«%s» enseña %q", n, p.Kind)
		}
	}
	if p := ve("dibujo.svg", false); p.Kind != "imagen" || !strings.HasPrefix(p.Img, "data:image/") {
		t.Errorf("dibujo: %+v", p)
	}
	id := a.tree.findPath("foto.png")
	a.tree.Nodes[id].Flags |= fCloud
	if p := ve("foto.png", false); !p.Cloud || p.Img != "" || p.Kind != "" {
		t.Errorf("baja lo de la nube: %+v", p)
	}
	a.tree.Nodes[id].Flags &^= fCloud
	p := ve("foto.png", false)
	if p.Img == "" && os.Getenv("GITHUB_ACTIONS") != "" {
		t.Skip("este Windows no hace miniaturas")
	}
	w, h := mide(t, p.Img)
	if p.Kind != "imagen" || p.Width != 800 || p.Height != 400 || w != 520 || h != 260 {
		t.Errorf("foto: %s %dx%d, miniatura %dx%d", p.Kind, p.Width, p.Height, w, h)
	}
	os.Remove(filepath.Join(dir, "foto.png"))
	if _, err := a.Preview(id, false); err == nil {
		t.Error("ya no está y no lo dice")
	}
}

func mide(t *testing.T, uri string) (int, int) {
	t.Helper()
	b, err := base64.StdEncoding.DecodeString(uri[strings.IndexByte(uri, ',')+1:])
	if err != nil {
		t.Fatal(err)
	}
	c, _, err := image.DecodeConfig(bytes.NewReader(b))
	if err != nil {
		return 0, 0
	}
	return c.Width, c.Height
}

func TestPrimeraPaginaDeUnPDF(t *testing.T) {
	var b strings.Builder
	var at []int
	for i, o := range []string{"<</Type/Catalog/Pages 2 0 R>>", "<</Type/Pages/Kids[3 0 R 4 0 R]/Count 2>>", "<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 400]>>", "<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 400]>>"} {
		if i == 0 {
			b.WriteString("%PDF-1.4\n")
		}
		at = append(at, b.Len())
		fmt.Fprintf(&b, "%d 0 obj%sendobj\n", i+1, o)
	}
	x := b.Len()
	b.WriteString("xref\n0 5\n0000000000 65535 f \n")
	for _, n := range at {
		fmt.Fprintf(&b, "%010d 00000 n \n", n)
	}
	fmt.Fprintf(&b, "trailer<</Size 5/Root 1 0 R>>\nstartxref\n%d\n%%%%EOF\n", x)
	p := escribeTexto(t, filepath.Join(t.TempDir(), "un 'papel' $raro.pdf"), b.String())
	img, pages := pdfPage(context.Background(), p, 300)
	if img == "" && os.Getenv("GITHUB_ACTIONS") != "" {
		t.Skip("este Windows no dibuja PDF")
	}
	if w, h := mide(t, img); pages != 2 || w != 150 || h != 300 {
		t.Fatalf("%d páginas, %dx%d", pages, w, h)
	}
	if img, _ := pdfPage(context.Background(), escribeTexto(t, filepath.Join(t.TempDir(), "roto.pdf"), "esto no es un PDF"), 300); img != "" {
		t.Fatal("dibuja uno roto")
	}
}

func TestTamanosEnLlano(t *testing.T) {
	for n, s := range map[int64]string{0: "0 B", 1023: "1023 B", 1536: "1,5 KB", 1 << 30: "1 GB", 150 << 20: "150 MB"} {
		if x := sizeText(n); x != s {
			t.Errorf("%d → %s", n, x)
		}
	}
}
