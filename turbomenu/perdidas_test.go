package main

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"image/jpeg"
	"math/rand"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"golang.org/x/image/bmp"
)

// Lo que no se puede perder, pisar ni decir mal.

// papeleraDePrueba hace de papelera: la de verdad no se toca.
func papeleraDePrueba(t *testing.T, falla ...string) (dir string) {
	t.Helper()
	dir = t.TempDir()
	antes := aLaPapelera
	t.Cleanup(func() { aLaPapelera = antes })
	aLaPapelera = func(ps []string) error {
		for _, p := range ps {
			if slices.Contains(falla, filepath.Base(p)) {
				return errors.New("Lo está usando otro programa")
			}
			if err := os.Rename(p, filepath.Join(dir, filepath.Base(p))); err != nil {
				return err
			}
		}
		return nil
	}
	return dir
}

// Una tarea cancelada que acaba tarde no puede parar a la que ha venido después.
func TestTareasNoSeCancelanEntreSi(t *testing.T) {
	a := testApp("reduce")
	vieja, finVieja := a.newTask("quality")
	nueva, finNueva := a.newTask("quality")
	if vieja.Err() == nil {
		t.Fatal("la de antes tiene que pararse")
	}
	finVieja()
	if nueva.Err() != nil {
		t.Fatal("al acabar la de antes se ha parado la nueva")
	}
	a.Cancel("quality")
	if nueva.Err() == nil {
		t.Fatal("no se puede cancelar")
	}
	finNueva()
	if _, ok := a.tasks.Load("quality"); ok {
		t.Error("queda apuntada")
	}
}

func TestReemplazarVarias(t *testing.T) {
	dir := t.TempDir()
	a1 := fotoJPG(t, filepath.Join(dir, "a.jpg"), 900, 600, 1)
	b1 := fotoPNG(t, filepath.Join(dir, "b.png"), 700, 500)
	mini := fotoJPG(t, filepath.Join(dir, "mini.jpg"), 90, 60, 3)
	otro := escribe(t, filepath.Join(dir, "b.jpg"), []byte("no me pises"))
	origA, _ := os.ReadFile(a1)
	bin := papeleraDePrueba(t)
	target := sizeOf(a1) / 2
	r := testApp("reduce", a1, b1, mini).Run(RunReq{Mode: "reduce", TargetBytes: target, Change: true, Format: "jpeg", Replace: true})
	if len(r.Results) != 3 || !r.Results[2].Same {
		t.Fatalf("%+v", r.Results)
	}
	// La pequeña ya cabía: no es un original que se haya quedado sin reemplazar.
	if !r.Replaced || !r.Results[0].Replaced || !r.Results[1].Replaced {
		t.Errorf("dice que no se han reemplazado: %+v", r)
	}
	if got, _ := os.ReadFile(filepath.Join(bin, "a.jpg")); !bytes.Equal(got, origA) {
		t.Error("el original no está entero en la papelera")
	}
	if n := sizeOf(a1); n == 0 || n > target {
		t.Errorf("en su sitio pesa %d", n)
	}
	if got, _ := os.ReadFile(otro); string(got) != "no me pises" {
		t.Error("ha pisado otro archivo al cambiar de PNG a JPG")
	}
	if r.Results[1].Out != filepath.Join(dir, "b (2).jpg") {
		t.Errorf("b.png ha quedado en %s", r.Results[1].Out)
	}
}

func TestReemplazarFallaAMedias(t *testing.T) {
	dir := t.TempDir()
	a1 := fotoJPG(t, filepath.Join(dir, "a.jpg"), 600, 400, 1)
	b1 := fotoJPG(t, filepath.Join(dir, "b.jpg"), 600, 400, 2)
	antes := sizeOf(b1)
	papeleraDePrueba(t, "b.jpg")
	r := testApp("reduce", a1, b1).Run(RunReq{Mode: "reduce", TargetBytes: antes / 2, Replace: true})
	if r.Replaced || !r.Results[0].Replaced || r.Results[1].Replaced || r.Results[1].ReplaceErr == "" {
		t.Errorf("%+v", r)
	}
	if sizeOf(b1) != antes || sizeOf(r.Results[1].Out) == 0 {
		t.Error("tienen que estar los dos: el original y el nuevo")
	}
}

// Dos ventanas con la misma carpeta a la vez: cada una deja su ZIP, entero.
func TestZipALaVez(t *testing.T) {
	dir := t.TempDir()
	p := escribe(t, filepath.Join(dir, "Cosas", "a.txt"), bytes.Repeat([]byte("hola "), 300000))
	list := []zipEntryIn{{path: p, name: "a.txt", size: sizeOf(p)}}
	out := filepath.Join(dir, "Cosas.zip")
	var wg sync.WaitGroup
	got := make([]string, 6)
	for i := range got {
		wg.Add(1)
		go func() {
			defer wg.Done()
			o, _, _, err := saveZip(context.Background(), out, list, sizeOf(p), func(float64, float64, float64, string) {})
			if err != nil {
				t.Error(err)
			}
			got[i] = o
		}()
	}
	wg.Wait()
	slices.Sort(got)
	if len(slices.Compact(slices.Clone(got))) != len(got) {
		t.Fatalf("se pisan: %v", got)
	}
	for _, o := range got {
		if m := dentroDelZip(t, o); m["a.txt"] != uint64(sizeOf(p)) {
			t.Errorf("%s: %v", o, m)
		}
	}
	if left, _ := filepath.Glob(filepath.Join(dir, "*.part")); len(left) > 0 {
		t.Errorf("quedan a medias: %v", left)
	}
}

// Un acceso a otra carpeta dentro de la elegida no se mete, pero se dice que falta.
func TestZipConEnlaces(t *testing.T) {
	dir := t.TempDir()
	escribe(t, filepath.Join(dir, "Lejos", "b.txt"), []byte("lejos"))
	escribe(t, filepath.Join(dir, "Viaje", "a.txt"), []byte("cerca"))
	link := filepath.Join(dir, "Viaje", "atajo")
	if out, err := exec.Command("cmd", "/c", "mklink", "/J", link, filepath.Join(dir, "Lejos")).CombinedOutput(); err != nil {
		t.Skipf("no se puede enlazar: %s", out)
	}
	r := uno(t, testApp("reduce", filepath.Join(dir, "Viaje")).Run(RunReq{Mode: "reduce", Preset: "zip"}))
	if !slices.Equal(r.Skipped, []string{`Viaje\atajo`}) {
		t.Errorf("no dice lo que falta: %q", r.Skipped)
	}
	if m := dentroDelZip(t, r.Out); m["Viaje/a.txt"] != 5 {
		t.Errorf("%v", m)
	}
	// Y si lo elegido es el propio acceso, va lo que hay detrás.
	r = uno(t, testApp("reduce", link).Run(RunReq{Mode: "reduce", Preset: "zip"}))
	if m := dentroDelZip(t, r.Out); m["atajo/b.txt"] != 5 || len(r.Skipped) != 0 {
		t.Errorf("%v %v", m, r.Skipped)
	}
}

// Una foto dañada en la carpeta (y la más pesada) no impide aligerar las demás.
func TestCarpetaConFotoDanada(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "Fotos")
	for i := range 6 {
		fotoJPG(t, filepath.Join(dir, string(rune('a'+i))+".jpg"), 700, 500, int64(i))
	}
	mala := bytes.Repeat([]byte{0x37, 0x91, 0xC4}, int(sizeOf(filepath.Join(dir, "a.jpg"))/2))
	escribe(t, filepath.Join(dir, "rota.jpg"), mala)
	a := testApp("reduce", dir)
	total := a.Plan("reduce").OrigSize
	target := total * 7 / 10
	l := formas(t, a, FitReq{Target: target})
	if !slices.ContainsFunc(l.Items, func(c Choice) bool { return c.ID == "inside" && c.Fits }) {
		t.Fatalf("no se ofrece aligerar lo de dentro: %+v", l.Items)
	}
	r := uno(t, a.Run(RunReq{Mode: "reduce", TargetBytes: target, Format: "inside"}))
	if r.After > target || !strings.Contains(r.Note, "6 imágenes") || !strings.Contains(r.Note, "Uno va tal cual") {
		t.Errorf("%+v", r)
	}
	if m := dentroDelZip(t, r.Out); m["Fotos/rota.jpg"] != uint64(len(mala)) || len(m) != 8 {
		t.Errorf("la dañada tiene que ir como estaba: %v", m)
	}
}

// Pulsar sin esperar a que calcule da lo mismo que esperar.
func TestCarpetaSinEsperar(t *testing.T) {
	dir, _ := carpetaDePrueba(t)
	a := testApp("reduce", dir)
	target := a.Plan("reduce").OrigSize * 6 / 10
	rs := a.Run(RunReq{Mode: "reduce", TargetBytes: target, Goal: "cust"})
	if len(rs.Results) < 2 {
		t.Fatalf("la mejor era repartirlo en varios: %+v", rs)
	}
	for _, x := range rs.Results {
		if x.Error != "" || x.After > target {
			t.Errorf("%+v", x)
		}
	}
	if x := a.Run(RunReq{Mode: "reduce", TargetBytes: 20 << 10}).Results[0]; !strings.Contains(x.Error, "no cabe") {
		t.Errorf("imposible: %+v", x)
	}
}

func TestGIFSinEsperar(t *testing.T) {
	ff := ffmpegPath()
	if ff == "" || testing.Short() {
		t.Skip("sin motor de vídeo")
	}
	src := filepath.Join(t.TempDir(), "baile.gif")
	if out, err := exec.Command(ff, "-v", "error", "-f", "lavfi", "-i", "testsrc2=s=420x300:r=12:d=2,noise=alls=14:allf=t", src).CombinedOutput(); err != nil {
		t.Fatalf("%v %s", err, out)
	}
	a := testApp("reduce", src)
	target := sizeOf(src) / 2
	l := formas(t, a, FitReq{Target: target, Change: true})
	for _, c := range l.Items[1:] {
		if c.Look < l.Items[0].Look {
			t.Errorf("la primera pierde más que %s", c.ID)
		}
	}
	a.fits.reset("")
	a = testApp("reduce", src)
	r := uno(t, a.Run(RunReq{Mode: "reduce", TargetBytes: target, Change: true}))
	if got := strings.TrimPrefix(filepath.Ext(r.Out), "."); got != l.Items[0].ID || r.After > target {
		t.Errorf("esperando sale %s y sin esperar %s (%d de %d)", l.Items[0].ID, got, r.After, target)
	}
	a.fits.reset("")
}

// Un trozo que ya pesa menos de lo pedido no puede salir más gordo que lo que había.
func TestTrozoConPesoDeSobra(t *testing.T) {
	ff := ffmpegPath()
	if ff == "" || testing.Short() {
		t.Skip("sin motor de vídeo")
	}
	src := filepath.Join(t.TempDir(), "largo.mkv")
	if out, err := exec.Command(ff, "-v", "error", "-f", "lavfi", "-i", "testsrc2=s=640x360:r=30:d=12", "-f", "lavfi", "-i", "sine=d=12", "-f", "lavfi", "-i", "sine=f=300:d=12",
		"-map", "0", "-map", "1", "-map", "2", "-c:v", "libx264", "-crf", "20", "-preset", "veryfast", "-c:a", "aac", "-shortest", src).CombinedOutput(); err != nil {
		t.Fatalf("%v %s", err, out)
	}
	a := testApp("reduce", src)
	p := a.Plan("reduce")
	if len(p.Notes) == 0 || !strings.Contains(p.Notes[0].Text, "primera de sus 2 pistas") {
		t.Errorf("no avisa de la segunda pista: %+v", p.Notes)
	}
	l := formas(t, a, FitReq{Target: 10 << 20, Start: 3, Length: 4})
	if len(l.Items) == 0 || l.Items[0].Note != "Se guarda en MP4: el original está en MKV." {
		t.Errorf("no dice que cambia de formato: %+v", l.Items)
	}
	r := uno(t, a.Run(RunReq{Mode: "reduce", TargetBytes: 10 << 20, Start: 3, Length: 4}))
	if r.After > sizeOf(src) {
		t.Errorf("el trozo pesa %d y el vídeo entero %d", r.After, sizeOf(src))
	}
	if in, err := probe(context.Background(), statFile(r.Out)); err != nil || in.Duration < 3.7 || in.Duration > 4.4 {
		t.Errorf("%+v %v", in, err)
	}
}

// Sin la casilla no se cambia de formato; si no hay más remedio, se dice.
func TestAvisaSiSaleEnOtroFormato(t *testing.T) {
	dir := t.TempDir()
	var b bytes.Buffer
	bmp.Encode(&b, foto(500, 300, 2))
	a := testApp("reduce", escribe(t, filepath.Join(dir, "x.bmp"), b.Bytes()))
	if l := formas(t, a, FitReq{Target: int64(b.Len()) / 2}); l.Items[0].Note != "Se guarda en PNG: el original está en BMP." {
		t.Errorf("%+v", l.Items)
	}
	b.Reset()
	jpeg.Encode(&b, foto(500, 300, 2), nil)
	a = testApp("reduce", escribe(t, filepath.Join(dir, "x.jpeg"), b.Bytes()))
	if l := formas(t, a, FitReq{Target: int64(b.Len()) / 2}); l.Items[0].Note != "" {
		t.Errorf("sigue siendo un JPG: %+v", l.Items)
	}
}

// Muchos nombres que se necesitan unos a otros (correr la numeración, barajarlos, dos que se
// cruzan): cada archivo acaba en su sitio y sin que se haga eterno.
func TestMuchosNombresCruzados(t *testing.T) {
	const n = 2000
	for _, caso := range []string{"corre", "baraja", "de dos en dos"} {
		dir := t.TempDir()
		name := func(i int) string { return filepath.Join(dir, fmt.Sprintf("Foto %04d.jpg", i)) }
		perm := rand.New(rand.NewSource(7)).Perm(n)
		ms := make([]RenMove, n)
		for i := range ms {
			to := map[string]int{"corre": i + 1, "baraja": perm[i], "de dos en dos": i ^ 1}[caso]
			ms[i] = RenMove{From: name(i), To: name(to)}
			os.WriteFile(name(i), []byte(strconv.Itoa(i)), 0o644)
		}
		start := time.Now()
		errs := mueveTodos(ms, func(i int) string { return filepath.Join(dir, fmt.Sprintf("~%d.tmp", i)) })
		if d := time.Since(start); d > 15*time.Second {
			t.Errorf("%s: %v con %d archivos", caso, d, n)
		}
		for i, m := range ms {
			if b, _ := os.ReadFile(m.To); errs[i] != nil || string(b) != strconv.Itoa(i) {
				t.Fatalf("%s: el %d ha acabado mal: %v (%q)", caso, i, errs[i], b)
			}
		}
		if ents, _ := os.ReadDir(dir); len(ents) != n {
			t.Errorf("%s: hay %d archivos", caso, len(ents))
		}
	}
}

// Cerrar la ventana mientras se prepara el enlace del móvil no lo puede dejar abierto detrás:
// seguiría sirviendo esos archivos sin que nadie lo vea.
func TestCerrarMientrasSePreparaElEnlace(t *testing.T) {
	qrNoNetwork = true
	defer func() { qrNoNetwork = false }()
	dir := t.TempDir()
	for i := range 400 {
		escribe(t, filepath.Join(dir, strconv.Itoa(i%20), strconv.Itoa(i)+".txt"), []byte("x"))
	}
	for i := range 25 {
		a := testApp("qr", dir)
		done := make(chan struct{})
		go func() { a.StartQR("send"); close(done) }()
		time.Sleep(time.Duration(i) * 400 * time.Microsecond)
		a.stopQR() // lo que hace Close, sin llegar a cerrar la ventana
		a.mu.Lock()
		a.job = nil
		a.gen++
		a.mu.Unlock()
		<-done
		a.mu.Lock()
		s := a.qr
		a.mu.Unlock()
		if s != nil {
			s.stop()
			t.Fatalf("intento %d: el enlace sigue abierto", i)
		}
	}
}

// Con 500 fotos la ventana no puede pararse.
func TestQuinientasFotos(t *testing.T) {
	dir := t.TempDir()
	var b bytes.Buffer
	jpeg.Encode(&b, foto(400, 300, 1), nil)
	ps := make([]string, 500)
	for i := range ps {
		ps[i] = filepath.Join(dir, "IMG_"+string(rune('a'+i%26))+time.Now().Add(time.Duration(i)*time.Second).Format("150405")+".jpg")
		os.WriteFile(ps[i], b.Bytes(), 0o644)
	}
	a := testApp("reduce", ps...)
	for _, c := range []struct {
		name string
		max  time.Duration
		f    func()
	}{
		{"abrir", 2 * time.Second, func() { a.GetJob() }},
		{"planear", 4 * time.Second, func() { a.Plan("reduce") }},
		{"nombres", 3 * time.Second, func() { a.RenamePlan(RenameReq{Mode: "date"}) }},
	} {
		if os.Getenv("GITHUB_ACTIONS") != "" { // un servidor compartido, mucho más lento que un PC
			c.max *= 4
		}
		start := time.Now()
		c.f()
		if d := time.Since(start); d > c.max {
			t.Errorf("%s tarda %v", c.name, d)
		} else {
			t.Logf("%s: %v", c.name, d)
		}
	}
}
