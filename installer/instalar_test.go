package main

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
	"time"
)

func TestInstalarAppYActualizar(t *testing.T) {
	m := nuevoMundo(t)
	r := m.instala("turbocut")
	m.igual(r.Message, "TurboCUT 1.0.0 instalado", "mensaje")
	if !existe(startMenuLink("TurboCUT")) || !existe(desktopLink("TurboCUT")) || !existe(startMenuLink("TurboSETUP")) || !existe(setupPath()) {
		t.Error("falta algún acceso directo o la copia de TurboSETUP")
	}
	f := m.ficha("turbocut")
	if !f.Installed || f.Update || f.Half || f.Broken || f.Restart {
		t.Errorf("ficha: %+v", f)
	}
	// Sale otra versión. El del escritorio lo había borrado: no vuelve.
	os.Remove(desktopLink("TurboCUT"))
	m.saca("turbocut", "1.1.0")
	if f := m.ficha("turbocut"); !f.Update {
		t.Fatalf("no ve la versión nueva: %+v", f)
	}
	m.igual(m.instala("turbocut").Message, "TurboCUT actualizado a la 1.1.0", "mensaje")
	if existe(desktopLink("TurboCUT")) {
		t.Error("al actualizar vuelve a poner el acceso del escritorio")
	}
	if b, _ := os.ReadFile(m.exe("turbocut")); !strings.HasPrefix(string(b), "TurboCUT 1.1.0") {
		t.Error("el programa sigue siendo el viejo")
	}
}

func TestEscritorioTambienConVentana(t *testing.T) {
	m := nuevoMundo(t)
	m.instala("turbocam") // se instala sola, pero tiene ventana
	m.instala("turbodl")  // es solo una extensión: no hay nada que abrir
	if !existe(desktopLink("TurboCAM")) || existe(desktopLink("TurboDL")) {
		t.Error("el acceso del escritorio tiene que salir en las que se abren, y solo en esas")
	}
	m.app.Install("turbomon", false, "")
	if existe(desktopLink("TurboMON")) {
		t.Error("sin marcar la casilla, no se pone")
	}
}

// Reinstalar lo que ya está bien no lo baja otra vez, pero sí lo vuelve a poner.
func TestReinstalarSinBajar(t *testing.T) {
	m := nuevoMundo(t)
	m.instala("turbodl")
	m.pedidos = nil
	m.hizo()
	m.instala("turbodl")
	for _, p := range m.pedidos {
		if strings.HasSuffix(p, "TurboDL.exe") {
			t.Error("lo baja otra vez")
		}
	}
	m.igual(m.hizo(), "ejecuta TurboDL.exe setup", "lanzado")
	// Pero si el programa se ha estropeado, sí.
	os.WriteFile(m.exe("turbodl"), []byte("roto"), 0o644)
	m.instala("turbodl")
	if !yaEsta(m.exe("turbodl"), m.man.Tools[2].Asset) {
		t.Error("no lo arregla")
	}
}

// Cerrar TurboSETUP con el aviso de la extensión delante: queda a medias, no se pierde.
func TestCerradoAMitadDelSetup(t *testing.T) {
	m := nuevoMundo(t)
	m.instala("turbocut")
	durante := ToolView{}
	m.setup = func(string, string) (string, string, error) {
		durante = m.fichaDe(m.app.Local(), "turbodl")
		return "", "", nil
	}
	m.instala("turbodl")
	if !durante.Half || !durante.Installed {
		t.Errorf("mientras espera su aviso no está apuntada como a medias: %+v", durante)
	}
	if f := m.ficha("turbodl"); f.Half {
		t.Error("al acabar sigue a medias")
	}

	// Ahora se corta de verdad: el registro se queda como estaba a mitad.
	m.reg.Pon(regKeyName("turbodl"), valAMedias, "nueva")
	exe := m.exe("turbodl")
	cleanupOldFiles()
	if !existe(exe) {
		t.Fatal("al volver a abrirse ha borrado su programa")
	}
	if f := m.ficha("turbodl"); !f.Half || f.Broken {
		t.Errorf("no se ve que esté a medias: %+v", f)
	}
	m.instala("turbodl")
	if m.ficha("turbodl").Half {
		t.Error("no se termina")
	}
}

// Una carpeta sin apuntar puede ser de una instalación cortada: no se borra. Solo las que
// se marcaron al desinstalar.
func TestLimpiezaSoloDeLoMarcado(t *testing.T) {
	m := nuevoMundo(t)
	suelta := m.escribe("Local/Programs/Turbo/TurboBLOCK/TurboBLOCK.exe", "x")
	quitada := m.escribe("Local/Programs/Turbo/TurboDL/TurboDL.exe", "x")
	m.escribe("Local/Programs/Turbo/TurboDL/"+marcaQuitada, "")
	m.instala("turbocut")
	m.escribe("Local/Programs/Turbo/TurboCUT/"+marcaQuitada, "") // instalada otra vez después de quitarla
	viejo := m.escribe("Local/Programs/Turbo/TurboCUT/TurboCUT.exe.old", "x")
	cleanupOldFiles()
	if !existe(suelta) || existe(quitada) || !existe(m.exe("turbocut")) || existe(viejo) {
		t.Errorf("suelta %v, quitada %v, instalada %v, .old %v", existe(suelta), existe(quitada), existe(m.exe("turbocut")), existe(viejo))
	}
}

func TestInstaladorQueFalla(t *testing.T) {
	m := nuevoMundo(t)
	m.setup = func(_, orden string) (string, string, error) {
		return "", "no se pudo registrar el puente", errors.New("exit status 1")
	}
	_, err := m.app.Install("turbodl", true, "")
	if err == nil || err.Error() != "No se pudo registrar el puente." {
		t.Errorf("motivo: %v", err)
	}
	if existe(toolDir("TurboDL")) || quedaAlguna() {
		t.Error("deja restos")
	}
	m.setup = func(string, string) (string, string, error) { return "", "", errors.New("exit status 1") }
	if _, err = m.app.Install("turbodl", true, ""); err == nil || strings.Contains(err.Error(), "exit status") {
		t.Errorf("motivo: %v", err)
	}
	// Al actualizar, se queda la de antes apuntada, para poder repetir.
	m.setup = nil
	m.instala("turbodl")
	m.saca("turbodl", "1.1.0")
	m.ficha("turbodl")
	m.setup = func(string, string) (string, string, error) { return "", "", errors.New("exit status 1") }
	if _, err := m.app.Install("turbodl", true, ""); err == nil {
		t.Fatal("no dice que ha fallado")
	}
	if f := m.ficha("turbodl"); !f.Installed || !f.Update || f.Half || f.InstalledVersion != "1.0.0" {
		t.Errorf("ficha: %+v", f)
	}
}

// Lo que dice cada herramienta al instalarse llega a la ventana.
func TestMensajesDelInstalador(t *testing.T) {
	m := nuevoMundo(t)
	m.setup = func(string, string) (string, string, error) {
		return "TurboMON instalado: está junto a la flechita de la barra de tareas.", "sin permiso de administrador: The operation was canceled by the user.", nil
	}
	r := m.instala("turbomon")
	m.igual(r.Message, "TurboMON instalado: está junto a la flechita de la barra de tareas", "mensaje")
	if !strings.Contains(r.Detail, "Sin permiso de administrador") || strings.Contains(r.Detail, "canceled") {
		t.Errorf("detalle: %q", r.Detail)
	}
}

// ---------- descargas ----------

func TestDescargaSigueDondeIba(t *testing.T) {
	m := nuevoMundo(t)
	m.corta, m.cortes = 20_000, 2
	m.instala("turbocut")
	rangos := 0
	for _, p := range m.pedidos {
		if strings.Contains(p, "bytes=") {
			rangos++
		}
	}
	if rangos != 2 {
		t.Errorf("pedidos: %v", m.pedidos)
	}
	if !strings.Contains(strings.Join(m.fases, " "), "reconecta") {
		t.Errorf("no dice que está reconectando: %v", m.fases)
	}

	// Si no hay manera, lo bajado se queda para «Reintentar».
	m.corta, m.cortes = 1000, 50
	cambia(t, &esperasReconexion, nil)
	r, err := m.app.Install("turbosend", true, "")
	if err != nil || !r.Offline || !strings.Contains(r.Message, "sigue por donde iba") {
		t.Fatalf("%+v %v", r, err)
	}
	m.cortes, m.pedidos = 0, nil
	m.instala("turbosend")
	if p := strings.Join(m.pedidos, " "); !strings.Contains(p, "TurboSEND.exe bytes=1000-") {
		t.Errorf("empieza de cero: %s", p)
	}
}

func TestDescargaDeUnServidorQueNoSigue(t *testing.T) {
	m := nuevoMundo(t)
	a := m.man.Tools[0].Asset
	dst := filepath.Join(m.base, "x.part")
	// Un trozo que no es de este archivo, y uno más grande: no se instala nada mal pegado.
	for _, resto := range []string{"basura", strings.Repeat("x", int(a.Size)), strings.Repeat("x", int(a.Size)+10)} {
		os.WriteFile(dst, []byte(resto), 0o644)
		err := download(context.Background(), a, dst, nadie)
		if err != nil {
			err = download(context.Background(), a, dst, nadie) // a la segunda, limpio
		}
		if err != nil || !yaEsta(dst, a) {
			t.Errorf("con %d bytes de otro: %v", len(resto), err)
		}
	}
}

// Si deja de llegar nada, se corta y se vuelve a conectar; y se puede cancelar mientras tanto.
func TestDescargaParada(t *testing.T) {
	m := nuevoMundo(t)
	cambia(t, &stallTimeout, 60*time.Millisecond)
	a := m.man.Tools[0].Asset
	b := m.exes["/"+a.Release+"/"+a.Asset]
	veces, sigue := 0, make(chan struct{})
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if veces++; veces > 1 {
			http.ServeContent(w, r, "x.exe", time.Time{}, bytes.NewReader(b))
			return
		}
		w.Header().Set("Content-Length", fmt.Sprint(len(b)))
		w.Write(b[:5000])
		w.(http.Flusher).Flush()
		select {
		case <-sigue:
		case <-r.Context().Done():
		}
	}))
	t.Cleanup(srv.Close)
	t.Cleanup(func() { close(sigue) })
	t.Setenv("TURBOSETUP_BASE", srv.URL)
	dst := filepath.Join(m.base, "x.part")
	if err := download(context.Background(), a, dst, nadie); err != nil || veces != 2 || !yaEsta(dst, a) {
		t.Errorf("%v tras %d intentos", err, veces)
	}

	os.Remove(dst)
	veces = 0
	cambia(t, &esperasReconexion, []time.Duration{time.Hour})
	ctx, cancel := context.WithCancel(context.Background())
	err := download(ctx, a, dst, func(p Progreso) {
		if p.Fase == "reconecta" {
			cancel()
		}
	})
	if !errors.Is(err, context.Canceled) || existe(dst) {
		t.Errorf("cancelar reconectando: %v, queda %v", err, existe(dst))
	}
}

func TestErroresEnLlano(t *testing.T) {
	m := nuevoMundo(t)
	mal := func(que string) {
		t.Helper()
		v := m.app.Catalog()
		if v.Error == "" {
			t.Fatalf("%s: no dice nada", que)
		}
		for _, x := range []string{"dial", "Get ", "http", "invalid", "EOF", "lookup"} {
			if strings.Contains(v.Error, x) {
				t.Errorf("%s: %s", que, v.Error)
			}
		}
	}
	m.portal.Store(true)
	mal("wifi de hotel")
	m.portal.Store(false)
	t.Setenv("TURBOSETUP_BASE", "http://127.0.0.1:1")
	mal("sin conexión")
	t.Setenv("TURBOSETUP_BASE", "http://no.existe.invalid")
	if e := m.app.Catalog().Error; !strings.Contains(e, "conexión") {
		t.Errorf("sin DNS: %s", e)
	}
	for err, quiero := range map[error]string{
		&os.PathError{Op: "write", Path: "x", Err: syscall.Errno(112)}: "No queda sitio",
		&os.PathError{Op: "open", Path: "x", Err: syscall.Errno(5)}:    "no deja escribir",
	} {
		if got := explica(err); !strings.Contains(got.Error(), quiero) || esSinRed(got) {
			t.Errorf("%v → %v", err, got)
		}
	}
}

// ---------- la lista ----------

func TestSinInternetSaleTodoIgual(t *testing.T) {
	m := nuevoMundo(t)
	for _, id := range []string{"turbovault", "turbosend", "turbocam"} {
		m.instala(id)
	}
	con := m.app.Catalog()
	if con.Error != "" || con.Checked == 0 {
		t.Fatalf("%+v", con)
	}
	t.Setenv("TURBOSETUP_BASE", "http://127.0.0.1:1")
	// En la misma ventana: avisa, y no quita la lista.
	sin := m.app.Catalog()
	if sin.Error == "" || len(sin.Tools) != len(con.Tools) || sin.Checked != con.Checked {
		t.Errorf("con la ventana abierta: error %q, %d fichas, mirado %d", sin.Error, len(sin.Tools), sin.Checked)
	}
	// Al abrir otra vez, con el último catálogo guardado.
	m.app = NewApp()
	local := m.app.Local()
	f := m.fichaDe(local, "turbovault")
	if local.Error != "" || !f.Open || f.Summary != "Contraseñas" || local.Checked != con.Checked {
		t.Errorf("al abrir: %+v", f)
	}
	// Y sin catálogo guardado (la primera vez con esta versión), se abren igual y salen
	// siempre en el mismo orden.
	os.Remove(rutaCatalogo())
	for i := 0; i < 10; i++ {
		v := NewApp().Catalog()
		var orden []string
		for _, x := range v.Tools {
			orden = append(orden, x.Name)
			if !x.Open && x.Kind == "setup" {
				t.Errorf("%s no se puede abrir", x.Name)
			}
		}
		m.igual(orden, "[TurboCAM TurboSEND TurboVAULT]", "orden")
	}
}

func TestCatalogoViejoSeVuelveAMirar(t *testing.T) {
	m := nuevoMundo(t)
	m.app.Catalog()
	m.saca("turbocut", "1.1.0")
	m.igual(m.instala("turbosend").Message, "TurboSEND 2.0.0 instalado", "recién mirado")
	hora := time.Now()
	cambia(t, &ahora, func() time.Time { return hora.Add(3 * time.Hour) })
	m.igual(m.instala("turbocut").Message, "TurboCUT 1.1.0 instalado", "tres horas después")
}

func TestVersionDeLaCopiaInstalada(t *testing.T) {
	m := nuevoMundo(t)
	m.instala("turbocut")
	m.igual(installedSetupVersion(), version, "apuntada al instalar")
	// La copia instalada se actualizó sola a una nueva y, al arrancar, lo apunta (F21).
	m.reg.Pon(setupRegKey, "SetupVersion", "0.0.1")
	apuntaVersion() // este programa no es el instalado: no toca nada
	m.igual(installedSetupVersion(), "0.0.1", "desde otra carpeta")
}

func TestRestosJuntoAlPrograma(t *testing.T) {
	m := nuevoMundo(t)
	self := m.escribe("Descargas/TurboSETUP.exe", "x")
	viejo := m.escribe("Descargas/TurboSETUP.exe.old", "x")
	nuevo := m.escribe("Descargas/TurboSETUP.exe.12ab.part", "x")
	otro := m.escribe("Descargas/tesis.docx.old", "x")
	quitaRestosJunto(self, true)
	if existe(viejo) || !existe(nuevo) || !existe(otro) || !existe(self) {
		t.Error("con otro TurboSETUP abierto solo se quita su .old")
	}
	quitaRestosJunto(self, false)
	if existe(nuevo) || !existe(otro) || !existe(self) {
		t.Error("quita lo que no es suyo o deja lo que sí")
	}
}

func TestActualizarseSinNadaAMedias(t *testing.T) {
	m := nuevoMundo(t)
	_, acaba, err := m.app.empieza("turbocut")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := m.app.UpdateSelf(); err == nil || !strings.Contains(err.Error(), "Espera") {
		t.Errorf("se actualiza con algo a medias: %v", err)
	}
	if !m.app.antesDeCerrar(context.Background()) || len(m.eventos) != 1 || m.eventos[0] != "cerrar" {
		t.Errorf("se cierra sin preguntar: %v", m.eventos)
	}
	acaba()
	if m.app.antesDeCerrar(context.Background()) {
		t.Error("sin nada en marcha no hay que preguntar")
	}
	_, acaba, _ = m.app.empieza(propio)
	defer acaba()
	if _, err := m.app.Install("turbocut", true, ""); err == nil {
		t.Error("empieza una instalación mientras se actualiza TurboSETUP")
	}
	m.app.CerrarYa()
	if m.app.antesDeCerrar(context.Background()) || m.hizo() != "sale" {
		t.Error("«Cerrar igualmente» no cierra")
	}
}

// ---------- cerrar, actualizar y volver a abrir ----------

func TestCerrarActualizarYAbrir(t *testing.T) {
	m := nuevoMundo(t)
	m.instala("turbosend")
	m.saca("turbosend", "2.1.0")
	m.app.Catalog()
	m.abre("turbosend")
	m.igual(m.app.OpenOnes([]string{"turbosend", "turbocut"}), "[turbosend]", "abiertas")

	// «Cuando lo cierre yo»: se pone ya, no se cierra nada y la ficha lo recuerda.
	m.hizo()
	m.ventanas[0].Exe += ".old" // Windows enseña el nombre nuevo del archivo
	r := m.instala("turbosend")
	if s := m.hizo(); s != "" || !r.Restart || !m.ficha("turbosend").Restart {
		t.Errorf("luego: ha hecho %q, reiniciar %v", s, r.Restart)
	}
	// «Reiniciar» desde la ficha.
	if r, err := m.app.Restart("turbosend"); err != nil || !strings.Contains(r.Message, "2.1.0") {
		t.Errorf("reiniciar: %+v %v", r, err)
	}
	m.igual(m.hizo(), "pide cerrar TurboSEND.exe.old · abre TurboSEND.exe", "reiniciar")
	if m.ficha("turbosend").Restart {
		t.Error("sigue pidiendo reiniciarla")
	}

	// «Ahora».
	m.saca("turbosend", "2.2.0")
	m.app.Catalog()
	m.abre("turbosend")
	if _, err := m.app.Install("turbosend", true, "cerrar"); err != nil {
		t.Fatal(err)
	}
	m.igual(m.hizo(), "pide cerrar TurboSEND.exe · abre TurboSEND.exe", "ahora")
}

// Con un envío a medias, TurboSEND pregunta: se espera lo que haga falta, sin insistir.
func TestCerrarNuncaALaFuerza(t *testing.T) {
	m := nuevoMundo(t)
	m.instala("turbosend")
	m.saca("turbosend", "2.1.0")
	m.app.Catalog()
	v := m.abre("turbosend")
	m.hizo()
	m.cierra = func(ventana) error { return nil } // dice que no
	hecho := make(chan *InstallResult)
	go func() { r, _ := m.app.Install("turbosend", true, "cerrar"); hecho <- r }()
	time.Sleep(80 * time.Millisecond)
	select {
	case <-hecho:
		t.Fatal("no ha esperado")
	default:
	}
	m.igual(m.hizo(), "pide cerrar TurboSEND.exe", "lo pide una vez")
	if !yaEsta(m.exe("turbosend"), m.man.Tools[0].Asset) { // la vieja sigue en su sitio
		m.app.Cancel("turbosend")
	}
	if r := <-hecho; !r.Cancelled {
		t.Errorf("cancelar la espera: %+v", r)
	}
	if f := m.ficha("turbosend"); f.InstalledVersion != "2.0.0" || len(m.ventanas) != 1 {
		t.Errorf("al cancelar ha cambiado algo: %+v", f)
	}

	// Abierta como administrador, Windows no deja pedírselo: se dice y se espera.
	m.cierra = func(ventana) error { return errVentanaAdministrador }
	m.fases = nil
	go func() { r, _ := m.app.Install("turbosend", true, "cerrar"); hecho <- r }()
	time.Sleep(50 * time.Millisecond)
	m.cierraVentana(v.Mango) // la cierra quien la abrió
	<-hecho
	if !contiene(m.fases, "admin") {
		t.Errorf("no lo dice: %v", m.fases)
	}
	m.igual(m.ficha("turbosend").InstalledVersion, "2.1.0", "versión")
}

// TurboVAULT cierra su ventana a la fuerza al instalarse: con «cuando lo cierre yo» se espera.
func TestTurboVAULTEsperaACerrarse(t *testing.T) {
	m := nuevoMundo(t)
	m.instala("turbovault")
	m.saca("turbovault", "1.1.0")
	m.app.Catalog()
	v := m.abre("turbovault")
	m.hizo()
	hecho := make(chan bool)
	go func() { m.app.Install("turbovault", true, "luego"); hecho <- true }()
	time.Sleep(50 * time.Millisecond)
	if s := m.hizo(); s != "" {
		t.Errorf("sin esperar: %s", s)
	}
	m.cierraVentana(v.Mango)
	<-hecho
	if s := m.hizo(); !strings.HasPrefix(s, "ejecuta TurboVAULT.exe setup") || !contiene(m.fases, "espera") {
		t.Errorf("después: %s (%v)", s, m.fases)
	}
}

// ---------- volver a la versión anterior ----------

func TestVolverALaAnterior(t *testing.T) {
	m := nuevoMundo(t)
	m.instala("turbovault")
	if m.ficha("turbovault").Prev != "" {
		t.Error("sin versión anterior publicada no se ofrece")
	}
	m.saca("turbovault", "1.1.0")
	m.app.Catalog()
	m.instala("turbovault")
	f := m.ficha("turbovault")
	m.igual(f.Prev, "1.0.0", "a cuál se puede volver")

	boveda := m.escribe("Roaming/TurboVAULT/boveda.tvault", `{"cifrada":"abc"}`)
	m.escribe("Roaming/TurboVAULT/ajustes.json", `{"sessionMin":15}`)
	m.escribe("Local/TurboVAULT/webview/cache.bin", "nada")
	r, err := m.app.GoBack("turbovault")
	if err != nil {
		t.Fatal(err)
	}
	m.igual(r.Message, "TurboVAULT ha vuelto a la 1.0.0", "mensaje")
	copias, _ := filepath.Glob(filepath.Join(carpetaCopias(), "TurboVAULT 1.1.0 *", "boveda.tvault"))
	if len(copias) != 1 {
		t.Fatalf("copias de la bóveda: %v", copias)
	}
	a, _ := os.ReadFile(boveda)
	b, _ := os.ReadFile(copias[0])
	if !bytes.Equal(a, b) || string(a) != `{"cifrada":"abc"}` {
		t.Error("la bóveda o su copia no son iguales")
	}
	if l, _ := os.ReadDir(filepath.Dir(copias[0])); len(l) != 2 {
		t.Errorf("tenía que copiar la bóveda y los ajustes, y nada más: %v", l)
	}
	// No vuelve a pedir la 1.1.0, pero se puede poner; con la 1.2.0 sí avisa.
	if f = m.ficha("turbovault"); f.Update || !f.Skipped || f.InstalledVersion != "1.0.0" || f.Prev != "" {
		t.Errorf("tras volver: %+v", f)
	}
	antes := m.man.Tools[3]
	m.saca("turbovault", "1.2.0")
	if f = m.ficha("turbovault"); !f.Update || f.Skipped {
		t.Errorf("con otra nueva: %+v", f)
	}
	m.man.Tools[3] = antes
	m.app.Catalog()
	m.instala("turbovault")
	if f = m.ficha("turbovault"); f.Skipped || f.Update || f.InstalledVersion != "1.1.0" {
		t.Errorf("al ponerla otra vez: %+v", f)
	}
}

// Si la copia no sale bien, no se cambia la versión.
func TestVolverSinCopiaNoSeHace(t *testing.T) {
	m := nuevoMundo(t)
	m.instala("turbocut")
	m.saca("turbocut", "1.1.0")
	m.app.Catalog()
	m.instala("turbocut")
	m.escribe("Roaming/TurboCUT/ajustes.json", `{}`)
	m.escribe("Roaming/Turbo/copias", "un archivo donde tiene que ir la carpeta")
	if _, err := m.app.GoBack("turbocut"); err == nil || !strings.Contains(err.Error(), "copia") {
		t.Errorf("%v", err)
	}
	m.igual(m.ficha("turbocut").InstalledVersion, "1.1.0", "versión")
}

// ---------- desinstalar ----------

func TestDesinstalar(t *testing.T) {
	m := nuevoMundo(t)
	m.instala("turbocut")
	m.instala("turbomon")
	exe := m.exe("turbocut")
	v := m.abre("turbocut")
	if _, err := m.app.Uninstall("turbocut", false, false); err == nil || !existe(exe) || !strings.Contains(err.Error(), "está abierto. Ciérralo") {
		t.Errorf("abierta: %v", err)
	}
	r, err := m.app.Uninstall("turbocut", true, false)
	if err != nil || r.Message != "TurboCUT desinstalado" || existe(exe) || existe(startMenuLink("TurboCUT")) || existe(desktopLink("TurboCUT")) || len(m.ventanas) != 0 {
		t.Errorf("%+v %v (ventana %v)", r, err, v)
	}
	// El mensaje propio de cada una, con un solo punto al avisar desde Windows (F23).
	m.setup = func(_, orden string) (string, string, error) { return "TurboMON desinstalado.", "", nil }
	var dicho []string
	cambia(t, &preguntaWindows, func(_, p string) bool { dicho = append(dicho, p); return true })
	cambia(t, &avisoWindows, func(_, p string, _ uint32) { dicho = append(dicho, p) })
	m.hizo()
	m.igual(cliUninstall("turbomon"), 0, "salida")
	m.igual(dicho[1], "TurboMON desinstalado.", "aviso")
	if existe(rootDir()) || installedSetupVersion() != "" {
		t.Error("al quitar la última se queda la carpeta")
	}
	if !strings.Contains(dicho[0], "no se tocan") {
		t.Errorf("pregunta: %s", dicho[0])
	}
}

func TestQuitarSinSuPrograma(t *testing.T) {
	m := nuevoMundo(t)
	m.instala("turbodl")
	m.instala("turbovault")
	os.Remove(m.exe("turbodl"))
	if f := m.ficha("turbodl"); !f.Broken || !f.Installed {
		t.Errorf("%+v", f)
	}
	m.hizo()
	if _, err := m.app.Uninstall("turbodl", false, false); err != nil {
		t.Fatal(err)
	}
	m.igual(m.hizo(), "ejecuta TurboDL.exe uninstall", "se baja para que se quite bien")
	// Sin internet se quita lo que se conoce.
	m.reg.Pon(claveRun, "TurboVAULT", "x")
	m.reg.Pon(nativeHostKeys[0]+"com.turbovault.native", "", "x")
	os.Remove(m.exe("turbovault"))
	t.Setenv("TURBOSETUP_BASE", "http://127.0.0.1:1")
	r, err := m.app.Uninstall("turbovault", false, false)
	if err != nil || quedaAlguna() || m.reg.Texto(claveRun, "TurboVAULT") != "" || !strings.Contains(r.Message, "Faltaba su programa") {
		t.Errorf("%+v %v", r, err)
	}
}

// TurboSEND no tiene desinstalador: lo que puso para abrirse con Windows lo quita TurboSETUP.
func TestDesinstalarQuitaSuArranque(t *testing.T) {
	m := nuevoMundo(t)
	pon := func(orden string) {
		m.reg.Pon(claveRun, "TurboSEND", orden)
		m.reg.Pon(claveRunAprobado, "TurboSEND", []byte{2})
	}
	quita := func() {
		t.Helper()
		if _, err := m.app.Uninstall("turbosend", false, false); err != nil {
			t.Fatal(err)
		}
	}
	m.instala("turbosend")
	pon(`"` + strings.ToUpper(m.exe("turbosend")) + `" --tray`)
	quita()
	if m.reg.Texto(claveRun, "TurboSEND") != "" || m.reg.Bytes(claveRunAprobado, "TurboSEND") != nil {
		t.Error("se queda apuntada para abrirse con Windows")
	}
	// También si su programa ya no estaba.
	m.instala("turbosend")
	pon(`"` + m.exe("turbosend") + `" --tray`)
	os.Remove(m.exe("turbosend"))
	quita()
	m.igual(m.reg.Texto(claveRun, "TurboSEND"), "", "sin su programa")
	// Si es otra copia (una suelta en Descargas), no es cosa suya.
	m.instala("turbosend")
	otra := `"C:\Descargas\TurboSEND.exe" --tray`
	pon(otra)
	quita()
	m.igual(m.reg.Texto(claveRun, "TurboSEND"), otra, "la de otra copia")
}

// Con «cerrar» se queda junto al reloj, sin ventana: hay que decir dónde está.
func TestSigueJuntoAlReloj(t *testing.T) {
	m := nuevoMundo(t)
	m.instala("turbosend")
	m.saca("turbosend", "2.1.0")
	m.app.Catalog()
	f, err := os.Open(m.exe("turbosend")) // en marcha
	if err != nil {
		t.Fatal(err)
	}
	cambia(t, &hayProceso, func(string) bool { return true })
	if _, err := m.app.Uninstall("turbosend", false, false); err == nil || !strings.Contains(err.Error(), "junto al reloj") {
		t.Errorf("al quitarla: %v", err)
	}
	cambia(t, &hayProceso, func(string) bool { return false })
	if _, err := m.app.Uninstall("turbosend", false, false); err == nil || !strings.Contains(err.Error(), "antivirus") {
		t.Errorf("sin estar en marcha: %v", err)
	}
	f.Close()
	if !existe(m.exe("turbosend")) {
		t.Fatal("la ha quitado")
	}
}

// Una herramienta que Windows no tiene apuntada puede estar en uso: no se borra la carpeta.
func TestNoBorraLoQueNoConoce(t *testing.T) {
	m := nuevoMundo(t)
	m.instala("turbocut")
	suelta := m.escribe("Local/Programs/Turbo/TurboMON/TurboMON.exe", "x")
	// Sin poder leer el registro no se sabe si queda alguna: se cuenta que sí.
	m.reg.noLee = errors.New("acceso denegado")
	if !quedaAlguna() {
		t.Error("cree que no queda ninguna")
	}
	m.reg.noLee = nil
	if _, err := m.app.Uninstall("turbocut", false, false); err != nil {
		t.Fatal(err)
	}
	m.hizo()
	m.app.shutdown(context.Background())
	if s := m.hizo(); s != "" || !existe(suelta) {
		t.Errorf("al cerrar: %s", s)
	}
	os.WriteFile(filepath.Join(filepath.Dir(suelta), marcaQuitada), nil, 0o644)
	m.app.shutdown(context.Background())
	m.igual(m.hizo(), "borra Turbo", "con la marca, sí")
}

// Cancelar vale también mientras se mira qué versión hay, y no deja carpetas vacías.
func TestCancelarMirandoElCatalogo(t *testing.T) {
	m := nuevoMundo(t)
	m.lento.Store(true)
	hecho := make(chan *InstallResult)
	go func() { r, _ := m.app.Install("turbocut", true, ""); hecho <- r }()
	for i := 0; i < 200; i++ {
		m.app.Cancel("turbocut")
		select {
		case r := <-hecho:
			if r == nil || !r.Cancelled {
				t.Errorf("%+v", r)
			}
			os.MkdirAll(toolDir("TurboCUT"), 0o755) // la de una descarga cancelada
			cleanupOldFiles()
			if existe(toolDir("TurboCUT")) {
				t.Error("deja la carpeta vacía")
			}
			return
		case <-time.After(10 * time.Millisecond):
		}
	}
	t.Fatal("no se puede cancelar")
}

func TestCarpetaEnUsoSeMarca(t *testing.T) {
	m := nuevoMundo(t)
	m.instala("turbodl")
	exe := m.exe("turbodl")
	f, err := os.Open(exe) // Chrome la tiene cogida
	if err != nil {
		t.Fatal(err)
	}
	m.setup = func(string, string) (string, string, error) { return "Motor nativo desinstalado.", "", nil }
	r, err := m.app.Uninstall("turbodl", false, false)
	if err != nil || !strings.HasPrefix(r.Message, "Motor nativo desinstalado. Quedan archivos en uso") {
		t.Errorf("%+v %v", r, err)
	}
	f.Close()
	cleanupOldFiles()
	if existe(filepath.Dir(exe)) {
		t.Error("no termina de borrarla")
	}
}

// ---------- con un proceso de verdad (él mismo, sin ventana) ----------

// Al actualizar se le cambia el nombre al .exe abierto: Windows tiene que decir el nuevo,
// porque así se sabe que sigue en marcha la versión vieja.
func TestProgramaAbiertoYApartado(t *testing.T) {
	yo, err := os.Executable()
	if err != nil {
		t.Skip(err)
	}
	dir := t.TempDir()
	exe := filepath.Join(dir, "TurboFALSO.exe")
	if err := copyFile(yo, exe); err != nil {
		t.Fatal(err)
	}
	cmd := exec.Command(exe)
	cmd.Env = append(os.Environ(), "TURBOSETUP_FALSO=1")
	hideWindow(cmd)
	if err := cmd.Start(); err != nil {
		t.Skip("no se puede lanzar: ", err)
	}
	defer func() { cmd.Process.Kill(); cmd.Wait() }()
	if !procesoEn(dir) || procesoEn(filepath.Dir(dir)) {
		t.Error("no ve que hay un programa en marcha en esa carpeta")
	}
	os.WriteFile(exe+".nuevo", []byte("nuevo"), 0o644)
	enUso, err := replaceFile(exe+".nuevo", exe)
	if err != nil || !enUso {
		t.Fatalf("en uso %v, %v", enUso, err)
	}
	if p := rutaProceso(uint32(cmd.Process.Pid)); !strings.EqualFold(p, exe+".old") {
		t.Errorf("Windows dice que es %s", p)
	}
}

// Actualizada mientras está junto al reloj, sin ventana: «Reiniciar» no puede salir, así que se dice.
func TestActualizarJuntoAlReloj(t *testing.T) {
	m := nuevoMundo(t)
	m.instala("turbosend")
	yo, err := os.Executable()
	if err != nil {
		t.Skip(err)
	}
	if err := copyFile(yo, m.exe("turbosend")); err != nil {
		t.Fatal(err)
	}
	cmd := exec.Command(m.exe("turbosend"))
	cmd.Env = append(os.Environ(), "TURBOSETUP_FALSO=1")
	hideWindow(cmd)
	if err := cmd.Start(); err != nil {
		t.Skip("no se puede lanzar: ", err)
	}
	defer func() { cmd.Process.Kill(); cmd.Wait() }()
	m.saca("turbosend", "2.1.0")
	m.app.Catalog()
	if r := m.instala("turbosend"); r.Restart || !strings.Contains(r.Detail, "junto al reloj con la versión de antes") {
		t.Errorf("%+v", r)
	}
	m.igual(m.ficha("turbosend").InstalledVersion, "2.1.0", "versión")
}

func TestRunHiddenSeparaLasQuejas(t *testing.T) {
	dice, queja, err := runHidden(filepath.Join(os.Getenv("SystemRoot"), "System32", "cmd.exe"), "/d", "/c", "echo hola& echo mal 1>&2")
	if err != nil || dice != "hola" || queja != "mal" {
		t.Errorf("%q %q %v", dice, queja, err)
	}
}
