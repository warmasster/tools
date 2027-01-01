package main

import (
	"os"
	"os/exec"
	"regexp"
	"testing"
	"time"
)

// La conexión con Steam (el proceso del Workshop, aquí con el Steam de mentira)
// se cierra sola al poco de la última petición, pero no en mitad de un cambio
// de mods; y lo que Steam dé por abierto justo después sigue contando como
// nuestro hasta que Steam lo suelta.
func TestWorkshopLinger(t *testing.T) {
	t.Setenv("TURBOGAMES_FAKE_WS", "1")
	a := &App{}
	h := &a.ws
	closed := make(chan struct{})
	h.mark(7, true)
	p, err := h.start(t.TempDir(), 7, func() { h.mark(7, false); close(closed) })
	if err != nil {
		t.Fatal(err)
	}
	defer a.stopWorkshop()
	h.mu.Lock()
	h.p = p
	h.busyLocked()
	var ok bool
	if err := a.wsSendLocked(wsRequest{Op: "ping"}, 5*time.Second, &ok, wsOpts{}); err != nil || !ok {
		h.mu.Unlock()
		t.Fatalf("ping: %v %v", err, ok)
	}
	h.lingerLocked()
	h.mu.Unlock()
	if !h.ownRunning(7) {
		t.Fatal("abierto y no cuenta como nuestro")
	}

	// con un cambio de mods en marcha no se cierra
	release := a.wsKeep()
	select {
	case <-closed:
		t.Fatal("se ha cerrado con un cambio en marcha")
	case <-time.After(wsLinger + 700*time.Millisecond):
	}
	start := time.Now()
	release()
	select {
	case <-closed:
	case <-time.After(wsLinger + 4*time.Second):
		t.Fatal("no se ha cerrado solo")
	}
	if took := time.Since(start); took < wsLinger-200*time.Millisecond {
		t.Fatalf("se ha cerrado antes de tiempo: %v", took)
	}
	h.mu.Lock()
	gone := h.p == nil
	h.mu.Unlock()
	if !gone {
		t.Fatal("sigue apuntado como abierto")
	}

	// Steam tarda un poco en darse cuenta: mientras, sigue siendo nuestro
	if !h.ownRunning(7) {
		t.Fatal("recién cerrado debería contar como nuestro")
	}
	h.settle(7) // Steam aún lo ve
	if !h.ownRunning(7) {
		t.Fatal("se ha olvidado antes de que Steam lo suelte")
	}
	h.settle(0) // Steam ya lo ha soltado: si vuelve a verlo, es el juego de verdad
	if h.ownRunning(7) {
		t.Fatal("tras soltarlo Steam, ya no es nuestro")
	}
}

// Si TurboGAMES se cierra (o lo cierran) mientras su proceso espera a un Steam que no
// contesta, el proceso se va solo: si no, Steam se quedaría en «jugando a…» para siempre.
func TestWorkshopOrphanExits(t *testing.T) {
	exe, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	cmd := exec.Command(exe, "--workshop", "7", t.TempDir())
	cmd.Env = append(os.Environ(), "TURBOGAMES_FAKE_WS=no contesta")
	in, err := cmd.StdinPipe()
	if err != nil {
		t.Fatal(err)
	}
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	done := make(chan struct{})
	go func() { cmd.Wait(); close(done) }()
	time.Sleep(300 * time.Millisecond)
	in.Close()
	select {
	case <-done:
	case <-time.After(wsOrphan + 4*time.Second):
		cmd.Process.Kill()
		t.Fatal("sigue abierto sin nadie al otro lado")
	}
}

// Cambiar de cuenta, abrir un juego o cerrar el programa no esperan a que acabe lo que se le
// esté pidiendo a Steam, y la ventana se entera de que ya no hay conexión.
func TestWorkshopHangUp(t *testing.T) {
	t.Setenv("TURBOGAMES_FAKE_WS", "lento")
	a := &App{}
	h := &a.ws
	closed := make(chan struct{})
	h.mu.Lock()
	p, err := h.start(t.TempDir(), 7, func() { close(closed) })
	h.p = p
	h.mu.Unlock()
	if err != nil {
		t.Fatal(err)
	}
	asked := make(chan error, 1)
	go func() {
		h.mu.Lock()
		defer h.mu.Unlock()
		asked <- a.wsSendLocked(wsRequest{Op: "details", IDs: []uint64{1}}, time.Minute, nil, wsOpts{})
	}()
	time.Sleep(300 * time.Millisecond)
	start := time.Now()
	a.quitWorkshop()
	if took := time.Since(start); took > wsOrphan+4*time.Second {
		t.Fatalf("ha tardado %v", took)
	}
	if err := <-asked; err == nil {
		t.Fatal("la petición dice que ha ido bien")
	}
	select {
	case <-closed:
	case <-time.After(3 * time.Second):
		t.Fatal("no avisa de que se ha cerrado")
	}
	if _, err := h.start(t.TempDir(), 7, func() {}); err == nil {
		t.Fatal("vuelve a conectar al cerrar el programa")
	}
}

// Lo que se pide de paso no conecta por su cuenta.
func TestWorkshopPeekDoesNotConnect(t *testing.T) {
	a := &App{settings: defaultSettings()}
	a.locate()
	if a.steam() == nil {
		t.Skip("sin Steam")
	}
	if err := a.wsPeek(7, wsRequest{Op: "ping"}, time.Second, nil); err != errNotLinked {
		t.Fatalf("debería decir que no hay conexión: %v", err)
	}
	a.ws.mu.Lock()
	defer a.ws.mu.Unlock()
	if a.ws.p != nil {
		t.Fatal("ha conectado")
	}
}

// La interfaz reconoce el aviso de juego abierto por su texto.
func TestGameOpenMessage(t *testing.T) {
	re := regexp.MustCompile(`(?i)^Tienes .+ abierto: ciérralo`)
	for _, e := range []*errGameOpen{{AppID: 1, Name: "RimWorld"}, {AppID: 1, Name: "RimWorld", For: "Arma 3"}} {
		if !re.MatchString(e.Error()) {
			t.Fatalf("la interfaz no lo reconocería: %q", e.Error())
		}
	}
}
