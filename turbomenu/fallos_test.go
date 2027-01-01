package main

import (
	"archive/zip"
	"bytes"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"golang.org/x/sys/windows"

	"turbomenu/internal/lock"
)

// ocupado abre el archivo como un programa que no deja leerlo a nadie más.
func ocupado(t *testing.T, p string) func() {
	t.Helper()
	u, _ := windows.UTF16PtrFromString(p)
	h, err := windows.CreateFile(u, windows.GENERIC_READ, 0, nil, windows.OPEN_EXISTING, 0, 0)
	if err != nil {
		t.Fatal(err)
	}
	return func() { windows.CloseHandle(h) }
}

func dentroDelZip(t *testing.T, p string) map[string]uint64 {
	t.Helper()
	z, err := zip.OpenReader(p)
	if err != nil {
		t.Fatal(err)
	}
	defer z.Close()
	m := map[string]uint64{}
	for _, f := range z.File {
		m[f.Name] = f.UncompressedSize64
	}
	return m
}

func TestZipConUnArchivoEnUso(t *testing.T) {
	d := t.TempDir()
	sub := filepath.Join(d, "Trabajo")
	os.MkdirAll(sub, 0o755)
	os.WriteFile(filepath.Join(sub, "a.txt"), []byte("hola"), 0o644)
	os.WriteFile(filepath.Join(sub, "importante.docx"), bytes.Repeat([]byte("x"), 5000), 0o644)
	defer ocupado(t, filepath.Join(sub, "importante.docx"))()
	r := testApp("reduce", sub).Run(RunReq{Mode: "reduce", Preset: "zip"})
	if r.Error != "" || len(r.Results) != 1 || r.Results[0].Error != "" {
		t.Fatalf("resultado: %+v", r)
	}
	if got := r.Results[0].Skipped; !slices.Equal(got, []string{`Trabajo\importante.docx`}) {
		t.Fatalf("no dice cuál falta: %q", got)
	}
	m := dentroDelZip(t, r.Results[0].Out)
	if _, ok := m["Trabajo/importante.docx"]; ok || m["Trabajo/a.txt"] != 4 {
		t.Fatalf("dentro del ZIP: %v", m)
	}
}

func TestZipSinNadaQueLeer(t *testing.T) {
	d := t.TempDir()
	p := filepath.Join(d, "solo.dat")
	os.WriteFile(p, []byte("hola"), 0o644)
	defer ocupado(t, p)()
	r := testApp("reduce", p).Run(RunReq{Mode: "reduce", Preset: "zip"})
	if r.Results[0].Error == "" || r.Results[0].Out != "" {
		t.Fatalf("dice que ha ido bien: %+v", r)
	}
	if es, _ := os.ReadDir(d); len(es) != 1 {
		t.Fatalf("deja restos: %v", es)
	}
}

func TestZipConNombresRepetidos(t *testing.T) {
	d := t.TempDir()
	var ps []string
	for i, s := range []string{"A", "B", "C"} {
		os.MkdirAll(filepath.Join(d, s), 0o755)
		n := "nota.txt"
		if i == 2 {
			n = "nota (2).txt" // el nombre que le tocaría al segundo ya es de otro
		}
		os.WriteFile(filepath.Join(d, s, n), []byte(strings.Repeat("x", i+1)), 0o644)
		ps = append(ps, filepath.Join(d, s, n))
	}
	r := testApp("reduce", ps...).Run(RunReq{Mode: "reduce", Preset: "zip"})
	m := dentroDelZip(t, r.Results[0].Out)
	if len(m) != 3 || m["nota.txt"] != 1 || m["nota (2).txt"] != 2 || m["nota (2) (2).txt"] != 3 {
		t.Fatalf("dentro: %v", m)
	}
}

// Windows avisa de los archivos de uno en uno: los que llegan con el enlace ya hecho
// tienen que ir en él, sin cambiar el código.
func TestMovilConArchivosQueLleganTarde(t *testing.T) {
	qrNoNetwork = true
	defer func() { qrNoNetwork = false }()
	d := t.TempDir()
	var ps []string
	for _, n := range []string{"1.jpg", "2.jpg", "3.jpg"} {
		p := filepath.Join(d, n)
		os.WriteFile(p, []byte(n), 0o644)
		ps = append(ps, p)
	}
	a := testApp("qr", ps[0])
	if err := a.StartQR("send"); err != nil {
		t.Fatal(err)
	}
	defer a.stopQR()
	antes := a.qr.token
	a.addPaths(ps[1:])
	st := a.QRState()
	if st.Count != 3 || st.Name != "3 archivos" || a.qr.token != antes {
		t.Fatalf("en el enlace hay %d (%s)", st.Count, st.Name)
	}
	r := httptest.NewRequest("GET", "/q/"+antes+"/f/2", nil)
	w := httptest.NewRecorder()
	a.qr.srv.Handler.ServeHTTP(w, r)
	if b, _ := io.ReadAll(w.Result().Body); w.Code != http.StatusOK || string(b) != "3.jpg" {
		t.Fatalf("el tercero no se puede bajar: %d %q", w.Code, b)
	}
}

func TestMovilSabeSiEstaDescargando(t *testing.T) {
	s := &qrSession{notify: make(chan struct{}, 1), uploads: map[string]*qrUpload{}}
	if s.active() {
		t.Fatal("sin nada en marcha")
	}
	d := s.track("a", "x", 100, 0)
	if !s.active() {
		t.Fatal("hay una descarga y no lo dice")
	}
	d.Bytes = 100
	s.untrack(d)
	if s.active() {
		t.Fatal("ya ha terminado")
	}
	u := &qrUpload{Name: "y", Size: 10}
	u.lastAct.Store(time.Now().UnixMilli())
	s.upOrder = append(s.upOrder, u)
	if !s.active() {
		t.Fatal("hay una subida y no lo dice")
	}
}

func TestConvertirMezcladas(t *testing.T) {
	d := t.TempDir()
	mk := func(n string) string {
		p := filepath.Join(d, n)
		os.WriteFile(p, []byte("x"), 0o644)
		return p
	}
	j, n, j2 := mk("a.jpg"), mk("b.png"), mk("c.JPEG")
	ids := func(ps ...string) []string {
		var out []string
		for _, x := range testApp("convert", ps...).Plan("convert").Targets {
			out = append(out, x.ID)
		}
		return out
	}
	for _, l := range [][]string{{j, n}, {n, j}} {
		if got := ids(l...); !slices.Contains(got, "jpg") || !slices.Contains(got, "png") {
			t.Errorf("con %v faltan formatos: %v", l, got)
		}
	}
	if got := ids(j, j2); slices.Contains(got, "jpg") || !slices.Contains(got, "png") {
		t.Errorf("todas son JPG y ofrece: %v", got)
	}
	if !alreadyIn(FileInfo{Path: j2, Kind: "image"}, "jpg") || alreadyIn(FileInfo{Path: n, Kind: "image"}, "jpg") {
		t.Error("no sabe cuáles ya están en JPG")
	}
}

// Cancelar un lote: se sabe lo que ya estaba hecho y solo se puede borrar eso.
func TestCancelarUnLote(t *testing.T) {
	d := t.TempDir()
	hecho, mio := filepath.Join(d, "a (reducida).jpg"), filepath.Join(d, "b.jpg")
	os.WriteFile(mio, []byte("mío"), 0o644)
	a := testApp("reduce", mio)
	if a.DiscardCanceled() == nil {
		t.Fatal("no hay nada cancelado y dice que ha borrado")
	}
	os.WriteFile(hecho, []byte("copia"), 0o644)
	a.keepCanceled([]RunItem{{In: filepath.Join(d, "a.jpg"), Out: hecho}, {In: mio, Out: mio}, {In: mio, Error: "no"}})
	if !slices.Equal(a.canceled, []string{hecho}) {
		t.Fatalf("borraría %q", a.canceled)
	}
}

func TestReemplazarDiceLoQueNoPuede(t *testing.T) {
	// Lo que no se ha podido reducir no cuenta como reemplazado.
	items := []RunItem{{In: "x", Error: "no"}}
	if replaceOriginals(items) || replaceOriginals(nil) {
		t.Fatal("dice que se han reemplazado")
	}
}

func TestExpulsarSoloLoQueSePuede(t *testing.T) {
	if err := lock.CanEject(os.Getenv("SystemDrive")); err == nil || !strings.Contains(err.Error(), "disco de Windows") {
		t.Fatalf("el disco de Windows: %v", err)
	}
	if jobDrive(&Job{Paths: []string{`e:\`}}) != "E:" || jobDrive(&Job{Paths: []string{`C:\Users\x`}}) != "" {
		t.Fatal("no distingue una unidad de una carpeta")
	}
}

func TestSoltarEnLaVentana(t *testing.T) {
	p := filepath.Join(t.TempDir(), "x.txt")
	os.WriteFile(p, []byte("x"), 0o644)
	a := testApp("home")
	v, err := a.SetJob("drop", []string{p})
	if err != nil || v.Action != "drop" || len(v.Files) != 1 {
		t.Fatalf("%+v %v", v, err)
	}
	if _, err := a.SetJob("quit", nil); err == nil {
		t.Fatal("acepta cualquier cosa")
	}
}
