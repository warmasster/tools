package main

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/binary"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"math/rand"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"turbomenu/internal/media"
)

// Las pruebas guardan sus ajustes en una carpeta de usar y tirar.
func TestMain(m *testing.M) {
	d, err := os.MkdirTemp("", "turbomenu-ajustes-*")
	if err != nil {
		panic(err)
	}
	os.Setenv("APPDATA", d)
	os.Setenv("TURBOQA", "1") // ni registro, ni avisos de Windows, ni salir a la red
	code := m.Run()
	os.RemoveAll(d)
	os.Exit(code)
}

// foto dibuja algo parecido a una foto: degradados con manchas y grano.
func foto(w, h int, seed int64) *image.NRGBA {
	rnd := rand.New(rand.NewSource(seed))
	m := image.NewNRGBA(image.Rect(0, 0, w, h))
	for y := range h {
		for x := range w {
			n := rnd.Intn(18)
			m.SetNRGBA(x, y, color.NRGBA{uint8((x*200/w + n) % 256), uint8(60 + y*150/h + n), uint8(90 + (x*y/997)%80 + n), 255})
		}
	}
	return m
}

func escribe(t *testing.T, p string, b []byte) string {
	t.Helper()
	os.MkdirAll(filepath.Dir(p), 0o755)
	f, err := os.Create(p)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	if _, err := f.Write(b); err != nil {
		t.Fatal(err)
	}
	return p
}

func fotoJPG(t *testing.T, p string, w, h int, seed int64) string {
	var b bytes.Buffer
	jpeg.Encode(&b, foto(w, h, seed), &jpeg.Options{Quality: 95})
	return escribe(t, p, b.Bytes())
}

func fotoPNG(t *testing.T, p string, w, h int) string {
	var b bytes.Buffer
	png.Encode(&b, foto(w, h, 7))
	return escribe(t, p, b.Bytes())
}

func ids(p Plan) string {
	var s []string
	for _, g := range p.Goals {
		s = append(s, g.ID)
	}
	return strings.Join(s, " ")
}

func TestPesosQueSeOfrecen(t *testing.T) {
	for _, c := range []struct {
		kind  string
		size  int64
		goals string
		fits  int
	}{
		{"video", 45 << 20, "discord whatsapp correo", 0},
		{"video", 12 << 20, "discord kb5120", 2},
		{"image", 3 << 20, "kb1024 kb500", 3},
		{"image", 90 << 10, "kb50", 3},
		{"pdf", 20 << 10, "", 3},
	} {
		p := Plan{Kind: c.kind, OrigSize: c.size}
		planGoals(&p, []FileInfo{{Size: c.size, Kind: c.kind}})
		if ids(p) != c.goals || len(p.FitsIn) != c.fits {
			t.Errorf("%s de %d: %q y cabe en %v", c.kind, c.size, ids(p), p.FitsIn)
		}
	}
	// Con varios, Discord mira el más pesado y el correo, la suma.
	p := Plan{Kind: "image"}
	planGoals(&p, []FileInfo{{Size: 9 << 20}, {Size: 9 << 20}, {Size: 9 << 20}})
	if !strings.Contains(ids(p), "correo") || strings.Contains(ids(p), "discord") {
		t.Errorf("con varios: %q", ids(p))
	}
}

func TestTamanosPropios(t *testing.T) {
	a := testApp("reduce")
	for _, c := range []struct {
		name  string
		bytes int64
		side  int
	}{{"", 1 << 20, 0}, {"Correo", 0, 0}, {"Correo", 100, 0}, {"Web", 0, 5}, {strings.Repeat("a", 30), 1 << 20, 0}} {
		if _, err := a.AddSize(c.name, c.bytes, c.side); err == nil {
			t.Errorf("se ha guardado %+v", c)
		}
	}
	s, err := a.AddSize("  Correo del trabajo ", 20<<20, 0)
	if err != nil || s.Name != "Correo del trabajo" {
		t.Fatalf("%+v %v", s, err)
	}
	w, err := a.AddSize("Web", 0, 1920)
	if err != nil {
		t.Fatal(err)
	}
	p := Plan{Kind: "image", side: 4000}
	planGoals(&p, []FileInfo{{Size: 30 << 20}})
	if !strings.Contains(ids(p), "own:"+s.ID) || !strings.Contains(ids(p), "own:"+w.ID) {
		t.Errorf("no salen: %q", ids(p))
	}
	for _, q := range []Plan{{Kind: "image", side: 1200}, {Kind: "audio"}} { // ya es más estrecha, o no tiene ancho
		planGoals(&q, []FileInfo{{Size: 30 << 20}})
		if strings.Contains(ids(q), "own:"+w.ID) {
			t.Errorf("el ancho no pinta nada: %q", ids(q))
		}
	}
	gone, err := a.RemoveSize("own:" + s.ID)
	if err != nil || gone.Name != s.Name || gone.Bytes != s.Bytes {
		t.Errorf("al quitarlo: %+v %v", gone, err)
	}
	a.RemoveSize(w.ID)
	if n := len(getReduce().Sizes); n != 0 {
		t.Errorf("quedan %d", n)
	}
	for i := range 13 {
		if _, err := a.AddSize("Uno", 1<<20, 0); (err != nil) != (i == 12) {
			t.Errorf("el número %d: %v", i+1, err)
		}
	}
	updateReduce(func(d *reduceData) { d.Sizes = nil })
}

func TestReparto(t *testing.T) {
	sizes := []int64{100, 5000, 50000, 900000}
	got := share(200000, sizes)
	var sum int64
	for i, s := range got {
		sum += s
		if s > sizes[i] || s <= 0 {
			t.Errorf("al %d le tocan %d de %d", i, s, sizes[i])
		}
	}
	if sum > 200000 || sum < 199000 {
		t.Errorf("suman %d", sum)
	}
	if got[0] != 100 {
		t.Errorf("lo que ya cabe no se queda entero: %v", got)
	}
	for i := 1; i < len(got); i++ {
		if float64(got[i])/float64(sizes[i]) > float64(got[i-1])/float64(sizes[i-1]) || got[i] < got[i-1] {
			t.Errorf("a los grandes les toca más, pero también se les quita más: %v", got)
		}
	}
	if got := share(1<<30, sizes); got[3] != sizes[3] {
		t.Errorf("sobrando sitio también recorta: %v", got)
	}
	for _, s := range share(0, sizes) {
		if s != 0 {
			t.Error("reparte lo que no hay")
		}
	}
}

// formas calcula lo que saldría en la ventana, ya terminado.
func formas(t *testing.T, a *App, req FitReq) ChoiceList {
	t.Helper()
	files, _ := a.jobFiles()
	w := a.newChooser(req, files)
	w.quick(context.Background())
	if !w.finish(context.Background()) {
		t.Fatal("cancelado")
	}
	l := w.snapshot()
	for _, c := range l.Items {
		t.Logf("%-8s %-12s %8d %d %s · %s", c.ID, c.Title, c.Size, c.Look, c.LookText, c.Detail)
	}
	return l
}

func uno(t *testing.T, r RunResult) RunItem {
	t.Helper()
	if r.Error != "" || len(r.Results) != 1 || r.Results[0].Error != "" {
		t.Fatalf("%+v", r)
	}
	return r.Results[0]
}

func TestImagenAUnPeso(t *testing.T) {
	src := fotoPNG(t, filepath.Join(t.TempDir(), "playa.png"), 900, 600)
	a := testApp("reduce", src)
	before := sizeOf(src)
	target := before / 6
	solo := formas(t, a, FitReq{Target: target})
	if len(solo.Items) != 1 || solo.Items[0].ID != "png" {
		t.Fatalf("sin la casilla tiene que quedarse en PNG: %+v", solo.Items)
	}
	l := formas(t, a, FitReq{Target: target, Change: true})
	if len(l.Items) < 1 || len(l.Items) > 4 || !l.Done {
		t.Fatalf("%+v", l)
	}
	best := l.Items[0]
	if best.ID == "png" || best.Look > solo.Items[0].Look || !best.Fits || best.Size > target {
		t.Errorf("la mejor es %+v", best)
	}
	if v, err := a.FitView(best.ID); err != nil || v["before"] == "" || v["after"] == "" {
		t.Errorf("sin vista previa: %v", err)
	}
	r := uno(t, a.Run(RunReq{Mode: "reduce", TargetBytes: target, Change: true, Format: best.ID, Goal: "cust", Replace: false}))
	if r.After != best.Size || r.After > target {
		t.Errorf("pesa %d y se había dicho %d (máximo %d)", r.After, best.Size, target)
	}
	if sizeOf(src) != before {
		t.Error("se ha tocado el original")
	}
	if last := getReduce().Last["reduce-image"]; last.Goal != "cust" || last.Bytes != target || !last.Change {
		t.Errorf("no se acuerda: %+v", last)
	}
	// Sin esperar a que calcule también sale bien.
	r = uno(t, a.Run(RunReq{Mode: "reduce", TargetBytes: target * 9 / 10, Change: true}))
	if r.After > target*9/10 {
		t.Errorf("pesa %d", r.After)
	}
	// Un ancho, sin peso.
	r = uno(t, a.Run(RunReq{Mode: "reduce", Side: 400}))
	f, _ := os.Open(r.Out)
	defer f.Close()
	if c, _, err := image.DecodeConfig(f); err != nil || c.Width != 400 {
		t.Errorf("ancho %d %v", c.Width, err)
	}
}

func TestVariasAUnPeso(t *testing.T) {
	dir := t.TempDir()
	var ps []string
	for i, w := range []int{900, 700, 120} {
		ps = append(ps, fotoJPG(t, filepath.Join(dir, string(rune('a'+i))+".jpg"), w, w*2/3, int64(i)))
	}
	total := sizeOf(ps[0]) + sizeOf(ps[1]) + sizeOf(ps[2])
	a := testApp("reduce", ps...)
	target := total / 3
	l := formas(t, a, FitReq{Target: target, All: true})
	if len(l.Items) != 1 || !l.Items[0].About || !strings.Contains(l.Items[0].Detail, "todos juntos") {
		t.Errorf("%+v", l.Items)
	}
	r := a.Run(RunReq{Mode: "reduce", TargetBytes: target, All: true})
	var sum int64
	for _, x := range r.Results {
		if x.Error != "" {
			t.Errorf("%s: %s", x.In, x.Error)
		}
		sum += x.After
	}
	if sum > target {
		t.Errorf("juntos pesan %d de %d", sum, target)
	}
	if !r.Results[2].Same || r.Results[2].Out != "" {
		t.Errorf("la pequeña ya cabía: %+v", r.Results[2])
	}
	each := sizeOf(ps[1]) / 2
	for _, x := range a.Run(RunReq{Mode: "reduce", TargetBytes: each}).Results {
		if x.Error != "" || x.After > each {
			t.Errorf("cada una: %+v", x)
		}
	}
}

// carpetaDePrueba tiene dos fotos, un texto y un binario que no se comprime.
func carpetaDePrueba(t *testing.T) (dir string, notas []byte) {
	dir = filepath.Join(t.TempDir(), "Viaje")
	fotoJPG(t, filepath.Join(dir, "uno.jpg"), 1200, 800, 1)
	fotoJPG(t, filepath.Join(dir, "dentro", "dos.jpg"), 1100, 800, 2)
	notas = []byte(strings.Repeat("Notas del viaje, con ñ y tildes.\r\n", 400))
	escribe(t, filepath.Join(dir, "notas.txt"), notas)
	raw := make([]byte, 40<<10)
	rand.New(rand.NewSource(3)).Read(raw)
	escribe(t, filepath.Join(dir, "datos.bin"), raw)
	return dir, notas
}

func TestCarpetaAUnPeso(t *testing.T) {
	dir, notas := carpetaDePrueba(t)
	a := testApp("reduce", dir)
	p := a.Plan("reduce")
	if p.Kind != "zip" || !p.Change || p.OrigSize < 100<<10 || !strings.Contains(p.Info, "4 archivos") {
		t.Fatalf("%+v", p)
	}
	total := p.OrigSize
	// Si cabe tal cual, no se ofrece nada más.
	l := formas(t, a, FitReq{Target: total * 2})
	if len(l.Items) != 1 || l.Items[0].ID != "zip" || l.Items[0].Look != 0 {
		t.Errorf("%+v", l.Items)
	}
	files, _ := a.jobFiles()
	pk, err := packZip(context.Background(), files)
	if err != nil || !pk.exact {
		t.Fatal(err)
	}
	r := uno(t, a.Run(RunReq{Mode: "reduce", TargetBytes: total * 2, Format: "zip"}))
	if d := pk.size() - r.After; d < 0 || d > 1024 {
		t.Errorf("se calcularon %d y pesa %d", pk.size(), r.After)
	}
	target := total * 6 / 10
	l = formas(t, a, FitReq{Target: target})
	if len(l.Items) != 2 || l.Items[0].ID != "split" || l.Items[1].ID != "inside" {
		t.Fatalf("%+v", l.Items)
	}
	// Varios ZIP: cada uno por debajo, se abre solo y entre todos lo llevan todo.
	names := map[string]bool{}
	rs := a.Run(RunReq{Mode: "reduce", TargetBytes: target, Format: "split"})
	for _, x := range rs.Results {
		if x.Error != "" || x.After > target {
			t.Fatalf("%+v", x)
		}
		z, err := zip.OpenReader(x.Out)
		if err != nil {
			t.Fatal(err)
		}
		for _, f := range z.File {
			names[f.Name] = true
		}
		z.Close()
	}
	if len(rs.Results) < 2 || len(names) != 4 || !names["Viaje/dentro/dos.jpg"] {
		t.Errorf("%d ZIP con %v", len(rs.Results), names)
	}
	// Uno con las fotos más ligeras: el texto, igual.
	r = uno(t, a.Run(RunReq{Mode: "reduce", TargetBytes: target, Format: "inside"}))
	if r.After > target || !strings.Contains(r.Note, "2 imágenes") {
		t.Errorf("%+v", r)
	}
	z, err := zip.OpenReader(r.Out)
	if err != nil {
		t.Fatal(err)
	}
	defer z.Close()
	for _, f := range z.File {
		if f.Name != "Viaje/notas.txt" {
			continue
		}
		rc, _ := f.Open()
		var b bytes.Buffer
		b.ReadFrom(rc)
		rc.Close()
		if !bytes.Equal(b.Bytes(), notas) {
			t.Error("el texto ha cambiado")
		}
	}
	// Imposible: lo dice.
	l = formas(t, a, FitReq{Target: 20 << 10})
	if len(l.Items) != 1 || l.Items[0].Fits || l.Least <= 40<<10 || l.Least >= pk.size() {
		t.Errorf("no dice hasta dónde se llega: %+v", l)
	}
	if m := formas(t, a, FitReq{Target: l.Least}); !m.Items[0].Fits {
		t.Errorf("con ese mínimo tampoco: %+v", m)
	}
	if x := a.Run(RunReq{Mode: "reduce", TargetBytes: 20 << 10, Format: "inside"}); x.Results[0].Error == "" {
		t.Errorf("%+v", x)
	}
	if left, _ := filepath.Glob(filepath.Join(filepath.Dir(dir), "*.part")); len(left) > 0 {
		t.Errorf("quedan a medias: %v", left)
	}
}

func TestYaComprimido(t *testing.T) {
	dir := t.TempDir()
	z := escribe(t, filepath.Join(dir, "copia.7z"), make([]byte, 30<<20>>8))
	if p := testApp("reduce", z).Plan("reduce"); !p.Packed || p.Kind != "zip" {
		t.Errorf("%+v", p)
	}
	if p := testApp("reduce", z, escribe(t, filepath.Join(dir, "b.rar"), []byte("x"))).Plan("reduce"); p.Packed || len(p.Notes) == 0 {
		t.Errorf("dos comprimidos sí se pueden juntar: %+v", p)
	}
	if p := testApp("reduce", escribe(t, filepath.Join(dir, "viejo.doc"), []byte("x"))).Plan("reduce"); p.Kind != "zip" {
		t.Errorf("un .doc antiguo solo va en ZIP: %+v", p)
	}
}

// conLugar mete en un JPG un EXIF con cámara y lugar.
func conLugar(jpg []byte) []byte {
	le := binary.LittleEndian
	t := []byte("II*\x00\x08\x00\x00\x00")
	entry := func(tag, typ uint16, n, v uint32) {
		t = le.AppendUint16(t, tag)
		t = le.AppendUint16(t, typ)
		t = le.AppendUint32(t, n)
		t = le.AppendUint32(t, v)
	}
	const camera, gps, rat = 38, 46, 100 // dónde cae cada cosa
	t = le.AppendUint16(t, 2)
	entry(0x010F, 2, 8, camera)
	entry(0x8825, 4, 1, gps)
	t = le.AppendUint32(t, 0)
	t = append(t, "CamaraX\x00"...)
	t = le.AppendUint16(t, 4)
	entry(1, 2, 2, 'N')
	entry(2, 5, 3, rat)
	entry(3, 2, 2, 'W')
	entry(4, 5, 3, rat+24)
	t = le.AppendUint32(t, 0)
	for _, v := range []uint32{40, 1, 25, 1, 0, 1, 3, 1, 42, 1, 0, 1} {
		t = le.AppendUint32(t, v)
	}
	body := append([]byte("Exif\x00\x00"), t...)
	out := append([]byte{0xFF, 0xD8, 0xFF, 0xE1}, byte((len(body)+2)>>8), byte(len(body)+2))
	return append(append(out, body...), jpg[2:]...)
}

func TestFotoSinLugar(t *testing.T) {
	dir := t.TempDir()
	src := fotoJPG(t, filepath.Join(dir, "yo.jpg"), 600, 400, 5)
	raw, _ := os.ReadFile(src)
	escribe(t, src, conLugar(raw))
	a := testApp("reduce", src)
	p := a.Plan("reduce")
	if p.Photo == nil || p.Photo.Place != 1 || p.Photo.Camera != "CamaraX" || !strings.Contains(p.Photo.Where, "40,4") {
		t.Fatalf("%+v", p.Photo)
	}
	for _, req := range []RunReq{{Mode: "clean"}, {Mode: "reduce", Quality: 50, Clean: true}, {Mode: "reduce", TargetBytes: sizeOf(src) / 3, Clean: true}} {
		r := uno(t, a.Run(req))
		if q := testApp("reduce", r.Out).Plan("reduce"); q.Photo != nil {
			t.Errorf("%+v deja %+v", req, q.Photo)
		}
	}
	r := uno(t, a.Run(RunReq{Mode: "reduce", Quality: 50}))
	if q := testApp("reduce", r.Out).Plan("reduce"); q.Photo == nil {
		t.Error("sin pedirlo también los quita")
	}
	if p := testApp("reduce", fotoPNG(t, filepath.Join(dir, "x.png"), 60, 40)).Plan("reduce"); p.Photo != nil {
		t.Errorf("una captura no lleva nada: %+v", p.Photo)
	}
}

func TestCalidadQueAhorra(t *testing.T) {
	src := filepath.Join(t.TempDir(), "ya.jpg")
	var b bytes.Buffer
	jpeg.Encode(&b, foto(800, 600, 9), &jpeg.Options{Quality: 40})
	escribe(t, src, b.Bytes())
	a := testApp("reduce", src)
	q := a.BetterQuality(src, 90, "100")
	if q < 10 || q >= 90 {
		t.Fatalf("propone %d", q)
	}
	if r := uno(t, a.Run(RunReq{Mode: "reduce", Quality: q, Scale: "100"})); r.After >= r.Before {
		t.Errorf("con %d pasa de %d a %d", q, r.Before, r.After)
	}
}

// Con el motor de vídeo de verdad (no en las rápidas): recorte, formatos y peso.
func TestVideoAUnPeso(t *testing.T) {
	ff := ffmpegPath()
	if ff == "" || testing.Short() {
		t.Skip("sin motor de vídeo")
	}
	src := filepath.Join(t.TempDir(), "clase.mp4")
	if out, err := exec.Command(ff, "-v", "error", "-f", "lavfi", "-i", "testsrc2=s=1280x720:r=30:d=12", "-f", "lavfi", "-i", "sine=d=12", "-c:v", "libx264", "-crf", "14", "-preset", "veryfast", "-c:a", "aac", "-shortest", src).CombinedOutput(); err != nil {
		t.Fatalf("%v %s", err, out)
	}
	a := testApp("reduce", src)
	p := a.Plan("reduce")
	if p.Cut == nil || p.Cut.Duration < 11 || !p.Change {
		t.Fatalf("%+v", p)
	}
	if s, err := a.CutStrip(src); err != nil || len(s) != 8 || s[0] == "" {
		t.Errorf("tira: %d %v", len(s), err)
	}
	if f, err := a.CutFrame(src, 3); err != nil || !strings.HasPrefix(f, "data:image/jpeg") {
		t.Errorf("fotograma: %v", err)
	}
	target := sizeOf(src) / 5
	l := formas(t, a, FitReq{Target: target, Change: true})
	if len(l.Items) == 0 || !l.Items[0].Fits {
		t.Fatalf("%+v", l)
	}
	c := l.Items[0]
	r := uno(t, a.Run(RunReq{Mode: "reduce", TargetBytes: target, Change: true, Format: c.ID, Short: c.Short, Goal: "cust"}))
	if r.After > target {
		t.Errorf("pesa %d de %d", r.After, target)
	}
	r = uno(t, a.Run(RunReq{Mode: "reduce", TargetBytes: target, Start: 2, Length: 4, Replace: true}))
	in, err := probe(context.Background(), statFile(r.Out))
	if err != nil || in.Duration < 3.7 || in.Duration > 4.4 || r.Replaced {
		t.Errorf("trozo: dura %v, %+v", in, r)
	}
	r = uno(t, testApp("convert", src).Run(RunReq{Mode: "convert", Target: "mkv", Start: 2.5, Length: 3}))
	if in, err := probe(context.Background(), statFile(r.Out)); err != nil || in.Duration < 2.7 || in.Duration > 3.4 {
		t.Errorf("trozo convertido: %+v %v", in, err)
	}
	// Imposible por lo que dura: dice hasta dónde se llega, y ahí sí cabe.
	l = formas(t, a, FitReq{Target: 60 << 10})
	if len(l.Items) != 0 || l.Least <= 60<<10 {
		t.Fatalf("%+v", l)
	}
	if l = formas(t, a, FitReq{Target: l.Least}); len(l.Items) != 1 || !l.Items[0].Fits {
		t.Errorf("con el mínimo: %+v", l)
	}
	if media.Least(in, media.ReduceOptions{}) <= 0 {
		t.Error("sin mínimo")
	}
}

// Con varios, lo elegido se calculó con el más pesado: a los demás no les puede estropear nada.
func TestVariasDeDistintoTipo(t *testing.T) {
	dir := t.TempDir()
	logo := foto(700, 500, 8)
	for y := range 500 {
		for x := range 700 {
			if (x-350)*(x-350)+(y-250)*(y-250) > 200*200 {
				logo.SetNRGBA(x, y, color.NRGBA{})
			}
		}
	}
	var b bytes.Buffer
	png.Encode(&b, logo)
	alfa := escribe(t, filepath.Join(dir, "logo.png"), b.Bytes())
	jpg := fotoJPG(t, filepath.Join(dir, "foto.jpg"), 900, 700, 4)
	grande := fotoPNG(t, filepath.Join(dir, "grande.png"), 1000, 800)
	a := testApp("reduce", grande, jpg, alfa)
	target := min(sizeOf(alfa), sizeOf(jpg)) * 7 / 10
	// Sin la casilla, cada uno sigue siendo lo que era aunque la ventana diga «PNG».
	r := a.Run(RunReq{Mode: "reduce", TargetBytes: target, Format: "png"})
	for i, ext := range []string{".png", ".jpg", ".png"} {
		if x := r.Results[i]; x.Error != "" || filepath.Ext(x.Out) != ext || x.After > target {
			t.Errorf("sin cambiar de formato: %+v", x)
		}
	}
	// Con ella y JPG elegido, el que tiene transparencia no la pierde.
	r = a.Run(RunReq{Mode: "reduce", TargetBytes: target, Format: "jpeg", Change: true})
	for _, x := range r.Results[:2] {
		if x.Error != "" || filepath.Ext(x.Out) != ".jpg" {
			t.Errorf("se había elegido JPG: %+v", x)
		}
	}
	if x := r.Results[2]; x.Error != "" || filepath.Ext(x.Out) == ".jpg" || x.After > target {
		t.Errorf("el logo pierde el fondo transparente: %+v", x)
	}
}

// Lo que guardó la primera versión con tamaños propios se tiene que seguir leyendo.
func TestLeeLoGuardado(t *testing.T) {
	defer os.Remove(reduceFile())
	escribe(t, reduceFile(), []byte(`{
  "sizes": [
    {"id": "d1", "name": "Correo del trabajo", "bytes": 20971520},
    {"id": "d2", "name": "Web", "side": 1920}
  ],
  "last": {
    "reduce-video": {"goal": "own:d1", "change": true},
    "reduce-image": {"goal": "cust", "bytes": 512000, "all": true},
    "convert-video": {"target": "gif", "gifFps": 24, "gifWidth": 320}
  }
}`))
	d := getReduce()
	if len(d.Sizes) != 2 || d.Sizes[0].Bytes != 20<<20 || d.Sizes[1].Side != 1920 {
		t.Errorf("tamaños: %+v", d.Sizes)
	}
	if l := d.Last["reduce-video"]; l.Goal != "own:d1" || !l.Change {
		t.Errorf("lo último: %+v", l)
	}
	if l := d.Last["convert-video"]; l.Target != "gif" || l.GIFFps != 24 {
		t.Errorf("lo último al convertir: %+v", l)
	}
	rememberPick("reduce", "pdf", LastPick{Preset: "print"})
	if d = getReduce(); len(d.Sizes) != 2 || len(d.Last) != 4 {
		t.Errorf("al guardar se pierde algo: %+v", d)
	}
}
