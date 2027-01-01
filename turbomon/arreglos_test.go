package main

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"golang.org/x/sys/windows/registry"

	"turbomon/internal/checks"
)

// windowsFalso guarda los valores en un mapa: nada de lo de estas pruebas toca Windows.
type windowsFalso struct {
	v       map[string]string // lo que hay
	guarda  map[string]string // lo que Windows tendría al reiniciar
	falla   string            // la clave que no se deja cambiar
	tarda   time.Duration     // lo que tarda la pantalla en cambiar
	apuntes []string
}

const pant = `pantalla:\\.\DISPLAY1|x`

func falso(t *testing.T) *windowsFalso {
	t.Helper()
	tempData(t)
	w := &windowsFalso{guarda: map[string]string{}, v: map[string]string{
		"plan": "ahorro", "reg:GameBar|A": "", "reg:GameBar|B": "0", "raton": "6 10 1", pant: "1920x1080@60"}}
	for k, v := range w.v {
		w.guarda[k] = v
	}
	antesS, antesV, antesD, antesE, antesC := sistema, lanzaVigia, durPrueba, espPantalla, cortesia
	sistema, lanzaVigia, espPantalla, cortesia = w, func() error { return nil }, 0, 0
	t.Cleanup(func() { sistema, lanzaVigia, durPrueba, espPantalla, cortesia = antesS, antesV, antesD, antesE, antesC })
	return w
}

func (w *windowsFalso) Lee(k string) (string, error) {
	v, ok := w.v[k]
	if !ok {
		return "", errors.New("no está conectada")
	}
	return v, nil
}

func (w *windowsFalso) Pon(k, v string) error {
	if k == w.falla {
		return errors.New("Windows no deja")
	}
	w.apuntes = append(w.apuntes, "pon "+k+"="+v)
	w.v[k], w.guarda[k] = v, v
	return nil
}

func (w *windowsFalso) Prueba(k, v string) error {
	if v == "" {
		v = w.guarda[k]
	}
	w.apuntes = append(w.apuntes, "prueba "+k+"="+v)
	time.Sleep(w.tarda)
	w.v[k] = v
	return nil
}

func (w *windowsFalso) Meta(fix string) (checks.Arreglo, error) {
	switch fix {
	case "plan":
		return checks.Arreglo{Check: "power_plan", Title: "Plan", Cambios: []checks.Cambio{{Clave: "plan", Despues: "alto"}}}, nil
	case "gamemode":
		return checks.Arreglo{Check: "game_mode", Title: "Modo de juego", Cambios: []checks.Cambio{{Clave: "reg:GameBar|A", Despues: "1"}, {Clave: "reg:GameBar|B", Despues: "1"}}}, nil
	case "mouse":
		return checks.Arreglo{Check: "mouse_accel", Title: "Ratón", Cambios: []checks.Cambio{{Clave: "raton", Despues: "0 0 0"}}}, nil
	case "hz":
		return checks.Arreglo{Check: "monitor_hz", Title: "Hercios", Cambios: []checks.Cambio{{Clave: pant, Despues: "1920x1080@165"}}}, nil
	case "res":
		return checks.Arreglo{Check: "monitor_res", Title: "Resolución", Cambios: []checks.Cambio{{Clave: pant, Despues: "2560x1440@165"}}}, nil
	}
	return checks.Arreglo{}, errors.New("no existe")
}

func appFalsa() *App {
	return &App{revisa: func() checks.Report { return checks.Report{Score: 50, Results: []checks.Result{}} }}
}

func TestArreglarYDeshacer(t *testing.T) {
	w, a := falso(t), appFalsa()
	r, err := a.Fix("gamemode")
	if err != nil || r.Hecho == nil || r.Hecho.State != checks.Puesto || r.Hecho.Text != "desactivado → activado" {
		t.Fatalf("%+v %v", r, err)
	}
	if w.v["reg:GameBar|A"] != "1" || w.v["reg:GameBar|B"] != "1" {
		t.Fatalf("no lo ha puesto: %v", w.v)
	}
	if _, err := a.UndoFix(r.Hecho.ID, false); err != nil {
		t.Fatal(err)
	}
	if w.v["reg:GameBar|A"] != "" || w.v["reg:GameBar|B"] != "0" {
		t.Errorf("no ha vuelto a como estaba: %v", w.v)
	}
	if l := a.Arreglos(); len(l) != 0 {
		t.Errorf("sigue en la lista: %+v", l)
	}
}

// Si algo falla a medias, no se queda medio arreglo ni sale en la lista.
func TestArregloAMedias(t *testing.T) {
	w, a := falso(t), appFalsa()
	w.falla = "reg:GameBar|B"
	if _, err := a.Fix("gamemode"); err == nil {
		t.Fatal("dice que sí")
	}
	if w.v["reg:GameBar|A"] != "" || len(a.Arreglos()) != 0 {
		t.Errorf("ha dejado medio arreglo: %v %+v", w.v, a.Arreglos())
	}
}

// Si el usuario lo ha cambiado después, se pregunta antes de pisarlo.
func TestDeshacerPreguntaSiLoHanCambiado(t *testing.T) {
	w, a := falso(t), appFalsa()
	r, _ := a.Fix("mouse")
	w.v["raton"] = "4 8 1"
	l := a.Arreglos()
	if len(l) != 1 || l[0].State != checks.Cambiado {
		t.Fatalf("no se da cuenta: %+v", l)
	}
	q, err := a.UndoFix(r.Hecho.ID, false)
	if err != nil || q.Pregunta == "" || w.v["raton"] != "4 8 1" {
		t.Fatalf("no pregunta o lo pisa: %+v %v %v", q, err, w.v)
	}
	if _, err := a.UndoFix(r.Hecho.ID, true); err != nil || w.v["raton"] != "6 10 1" {
		t.Errorf("con el sí no lo hace: %v %v", err, w.v)
	}
}

// Lo que ya ha vuelto por su cuenta a como estaba no se ofrece deshacer.
func TestArregloQueYaNoEsta(t *testing.T) {
	w, a := falso(t), appFalsa()
	a.Fix("mouse")
	w.v["raton"] = "6 10 1"
	if l := a.Arreglos(); len(l) != 0 {
		t.Errorf("%+v", l)
	}
}

// Sin poder apuntar cómo estaba, no se cambia nada.
func TestSinApunteNoSeToca(t *testing.T) {
	w, a := falso(t), appFalsa()
	os.MkdirAll(filepath.Join(arreglosPath(), "x"), 0o755) // una carpeta con el nombre del archivo
	if _, err := a.Fix("plan"); err == nil {
		t.Skip("aquí sí se ha podido escribir")
	}
	if w.v["plan"] != "ahorro" {
		t.Error("lo ha cambiado sin poder deshacerlo")
	}
}

// Durante una partida el plan es prestado: ni se arregla ni se deshace.
func TestPlanPrestado(t *testing.T) {
	w, a := falso(t), appFalsa()
	os.WriteFile(planBackupPath(), []byte("x"), 0o600)
	if _, err := a.Fix("plan"); !errors.Is(err, errPlanPrestado) || w.v["plan"] != "ahorro" {
		t.Errorf("%v %v", err, w.v)
	}
}

func TestPantallaContestaQueSi(t *testing.T) {
	w, a := falso(t), appFalsa()
	r, err := a.Fix("hz")
	if err != nil || r.Prueba == nil || r.Prueba.Secs != 15 || r.Prueba.Text != "60 Hz → 165 Hz" {
		t.Fatalf("%+v %v", r, err)
	}
	if w.v[pant] != "1920x1080@165" || w.guarda[pant] != "1920x1080@60" {
		t.Fatalf("tenía que estar puesto pero sin guardar: %v %v", w.v, w.guarda)
	}
	if len(a.Arreglos()) != 0 {
		t.Error("lo da por hecho antes de contestar")
	}
	if _, err := a.Fix("res"); err == nil {
		t.Error("deja cambiar otra cosa sin haber contestado")
	}
	k, err := a.KeepScreen(true)
	if err != nil || k.Hecho == nil || w.guarda[pant] != "1920x1080@165" {
		t.Fatalf("%+v %v %v", k, err, w.guarda)
	}
	// Deshacerlo también pasa por la cuenta atrás.
	u, err := a.UndoFix(k.Hecho.ID, false)
	if err != nil || u.Prueba == nil || !u.Prueba.Undo || w.v[pant] != "1920x1080@60" || len(a.Arreglos()) != 0 && w.guarda[pant] != "1920x1080@165" {
		t.Fatalf("%+v %v %v", u, err, w.v)
	}
	if _, err := a.KeepScreen(true); err != nil || w.guarda[pant] != "1920x1080@60" || len(a.Arreglos()) != 0 {
		t.Errorf("%v %v %+v", err, w.guarda, a.Arreglos())
	}
}

func TestPantallaContestaQueNo(t *testing.T) {
	w, a := falso(t), appFalsa()
	a.Fix("hz")
	if _, err := a.KeepScreen(false); err != nil || w.v[pant] != "1920x1080@60" || w.guarda[pant] != "1920x1080@60" {
		t.Errorf("%v %v", err, w.v)
	}
	if _, hay := leePrueba(); hay || len(a.Arreglos()) != 0 {
		t.Error("queda algo apuntado")
	}
}

// Sin contestar vuelve sola, y contestar tarde no la vuelve a cambiar.
func TestPantallaSinContestar(t *testing.T) {
	w, a := falso(t), appFalsa()
	durPrueba = 60 * time.Millisecond
	a.Fix("hz")
	time.Sleep(250 * time.Millisecond)
	if w.v[pant] != "1920x1080@60" {
		t.Fatalf("no ha vuelto: %v", w.v)
	}
	if _, err := a.KeepScreen(true); err == nil || w.v[pant] != "1920x1080@60" {
		t.Errorf("contestar tarde: %v %v", err, w.v)
	}
}

// Si la ventana muere, el que vigila la devuelve; y al volver a abrir también.
func TestPantallaSiMuereElPrograma(t *testing.T) {
	w, _ := falso(t), appFalsa()
	x, err := checks.Prepara(sistema, "hz")
	if err != nil {
		t.Fatal(err)
	}
	durPrueba = time.Hour // la ventana no llega a hacerlo ella
	if _, err := empiezaPrueba(x, false); err != nil {
		t.Fatal(err)
	}
	p, _ := leePrueba()
	p.Hasta = time.Now().Add(-time.Second).UnixMilli()
	escribeJSON(t, pruebaPath(), p)
	vigilaPantalla()
	if w.v[pant] != "1920x1080@60" {
		t.Fatalf("el que vigila no la devuelve: %v", w.v)
	}
	w.v[pant] = "1920x1080@165"
	escribeJSON(t, pruebaPath(), p)
	vuelvePantalla(true) // lo que hacen la ventana y el agente al arrancar
	if _, hay := leePrueba(); hay || w.v[pant] != "1920x1080@60" {
		t.Errorf("al arrancar no la devuelve: %v", w.v)
	}
}

// Una pantalla que tarda en cambiar no se come la cuenta atrás: empieza cuando ya se ve.
func TestPantallaQueTarda(t *testing.T) {
	w, a := falso(t), appFalsa()
	durPrueba, w.tarda = 150*time.Millisecond, 250*time.Millisecond
	if _, err := a.Fix("hz"); err != nil {
		t.Fatal(err)
	}
	w.tarda = 0
	if _, err := a.KeepScreen(true); err != nil || w.guarda[pant] != "1920x1080@165" {
		t.Errorf("contesta a tiempo y no vale: %v %v", err, w.guarda)
	}
}

// El que vigila no se va porque un momento no pueda leer el apunte: se quedaría sin vuelta atrás.
func TestVigiaInsiste(t *testing.T) {
	w, _ := falso(t), appFalsa()
	x, err := checks.Prepara(sistema, "hz")
	if err != nil {
		t.Fatal(err)
	}
	durPrueba = time.Hour
	if _, err := empiezaPrueba(x, false); err != nil {
		t.Fatal(err)
	}
	p, _ := leePrueba()
	p.Hasta = time.Now().Add(-time.Second).UnixMilli()
	os.WriteFile(pruebaPath(), []byte(`{"arre`), 0o600)
	fin := make(chan int)
	go func() { fin <- vigilaPantalla() }()
	time.Sleep(200 * time.Millisecond)
	escribeJSON(t, pruebaPath(), p)
	select {
	case <-fin:
	case <-time.After(10 * time.Second):
		t.Fatal("no acaba")
	}
	if w.v[pant] != "1920x1080@60" {
		t.Errorf("no la ha devuelto: %v", w.v)
	}
}

// Arreglado, quitado a mano en Windows y arreglado otra vez: es un solo arreglo, y deshacerlo
// deja lo de antes a la primera.
func TestArregladoDosVeces(t *testing.T) {
	w, a := falso(t), appFalsa()
	a.Fix("mouse")
	w.v["raton"] = "6 10 1"
	r, err := a.Fix("mouse")
	if err != nil || r.Hecho == nil {
		t.Fatalf("%+v %v", r, err)
	}
	if l := a.Arreglos(); len(l) != 1 {
		t.Fatalf("sale %d veces: %+v", len(l), l)
	}
	if _, err := a.UndoFix(r.Hecho.ID, false); err != nil || w.v["raton"] != "6 10 1" || len(a.Arreglos()) != 0 {
		t.Errorf("%v %v %+v", err, w.v, a.Arreglos())
	}
	// Con la pantalla, lo mismo: el nuevo se apunta con el cambio ya puesto.
	a.Fix("hz")
	a.KeepScreen(true)
	w.v[pant], w.guarda[pant] = "1920x1080@60", "1920x1080@60"
	a.Fix("hz")
	a.KeepScreen(true)
	if l := a.Arreglos(); len(l) != 1 {
		t.Errorf("la pantalla sale %d veces: %+v", len(l), l)
	}
}

// Sin nadie que vigile, la pantalla no se toca.
func TestPantallaSinVigia(t *testing.T) {
	w, a := falso(t), appFalsa()
	lanzaVigia = func() error { return errors.New("no arranca") }
	if _, err := a.Fix("hz"); err == nil || w.v[pant] != "1920x1080@60" {
		t.Errorf("%v %v", err, w.v)
	}
}

// Dos arreglos de la misma pantalla: primero se deshace el último.
func TestArreglosUnoEncimaDeOtro(t *testing.T) {
	w, a := falso(t), appFalsa()
	a.Fix("hz")
	hz, _ := a.KeepScreen(true)
	a.Fix("res")
	res, _ := a.KeepScreen(true)
	l := a.Arreglos()
	if len(l) != 2 || l[0].ID != res.Hecho.ID || l[1].State != checks.Puesto {
		t.Fatalf("%+v", l)
	}
	if _, err := a.UndoFix(hz.Hecho.ID, true); err == nil || !strings.Contains(err.Error(), "Resolución") {
		t.Errorf("deja deshacer el de debajo: %v", err)
	}
	a.UndoFix(res.Hecho.ID, false)
	a.KeepScreen(true)
	a.UndoFix(hz.Hecho.ID, false)
	a.KeepScreen(true)
	if w.guarda[pant] != "1920x1080@60" || len(a.Arreglos()) != 0 {
		t.Errorf("%v %+v", w.guarda, a.Arreglos())
	}
}

// Quitar un programa del arranque también se puede deshacer; el que no se deja, se dice.
func TestArranqueSeDeshace(t *testing.T) {
	w, a := falso(t), appFalsa()
	uno := startupEntry{root: registry.CURRENT_USER, approved: "Run", name: "Chat"}
	todos := startupEntry{root: registry.LOCAL_MACHINE, approved: "Run", name: "Chat.lnk"}
	w.v[uno.clave()], w.v[todos.clave()] = "", ""
	w.falla = todos.clave()
	err := disableEntries("chat.exe", []startupEntry{uno, todos})
	if err == nil || !strings.Contains(err.Error(), "«Chat»") || uno.enabled() || !todos.enabled() {
		t.Fatalf("%v %v", err, w.v)
	}
	l := a.Arreglos()
	if len(l) != 1 {
		t.Fatalf("%+v", l)
	}
	if _, err := a.UndoFix(l[0].ID, false); err != nil || !uno.enabled() {
		t.Errorf("%v %v", err, w.v)
	}
}
