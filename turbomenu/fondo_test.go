package main

import (
	"context"
	"path/filepath"
	"sync"
	"sync/atomic"
	"testing"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

func turnoDePrueba(t *testing.T) {
	antes := nombreTurno
	n := `Local\TurboMENU.prueba.` + filepath.Base(t.TempDir()) + randHex(6)
	nombreTurno = func() string { return n }
	t.Cleanup(func() { nombreTurno = antes })
}

// Dos trabajos pesados a la vez: el segundo avisa de que espera y empieza al acabar el primero.
func TestColaDeTrabajosPesados(t *testing.T) {
	turnoDePrueba(t)
	suelta, err := pideTurno(context.Background(), func() { t.Error("el primero no tiene que esperar") })
	if err != nil {
		t.Fatal(err)
	}
	var esperando, dentro atomic.Bool
	var wg sync.WaitGroup
	wg.Add(1)
	go func() {
		defer wg.Done()
		s, err := pideTurno(context.Background(), func() { esperando.Store(true) })
		if err != nil {
			t.Error(err)
			return
		}
		dentro.Store(true)
		s()
		s() // soltarlo dos veces no rompe nada
	}()
	for i := 0; i < 200 && !esperando.Load(); i++ {
		time.Sleep(10 * time.Millisecond)
	}
	if !esperando.Load() || dentro.Load() {
		t.Fatalf("el segundo tenía que estar esperando (espera %v, dentro %v)", esperando.Load(), dentro.Load())
	}
	// Cancelar mientras se espera no deja nada colgado ni se lleva el turno.
	ctx, cancel := context.WithCancel(context.Background())
	en := make(chan struct{})
	go func() { <-en; cancel() }()
	if _, err := pideTurno(ctx, func() { close(en) }); err == nil {
		t.Error("un trabajo cancelado en la cola no puede empezar")
	}
	suelta()
	wg.Wait()
	if !dentro.Load() {
		t.Error("el segundo no ha llegado a empezar")
	}
	s, err := pideTurno(context.Background(), func() { t.Error("la cola no se ha quedado libre") })
	if err != nil {
		t.Fatal(err)
	}
	s()
}

func TestQueEsPesado(t *testing.T) {
	foto := FileInfo{Kind: "image", Size: 4 << 20}
	muchas := make([]FileInfo, 60)
	for i := range muchas {
		muchas[i] = foto
	}
	for _, c := range []struct {
		files []FileInfo
		want  bool
	}{{[]FileInfo{foto, foto}, false}, {muchas, true}, {[]FileInfo{{Kind: "video", Size: 1}}, true}, {[]FileInfo{foto, {Kind: "folder"}}, true}, {[]FileInfo{{Kind: "image", Size: 400 << 20}}, true}} {
		if got := pesado(c.files); got != c.want {
			t.Errorf("%d archivos del tipo %s: %v", len(c.files), c.files[0].Kind, got)
		}
	}
}

// El aviso, sin enseñar nada: se mira qué se le manda a Windows y qué pasa al pulsarlo.
func TestAvisoDeWindows(t *testing.T) {
	if s := unsafe.Sizeof(notifyIcon{}); s != 976 {
		t.Fatalf("NOTIFYICONDATAW mide %d y tiene que medir 976", s)
	}
	type paso struct {
		op uintptr
		n  notifyIcon
	}
	pasos := make(chan paso, 10)
	antes := shellNotify
	shellNotify = func(op uintptr, n *notifyIcon) { pasos <- paso{op, *n} }
	defer func() { shellNotify = antes }()
	lee := func(op uintptr) notifyIcon {
		t.Helper()
		select {
		case p := <-pasos:
			if p.op != op {
				t.Fatalf("esperaba la orden %d y llega la %d", op, p.op)
			}
			return p.n
		case <-time.After(5 * time.Second):
			t.Fatalf("no llega la orden %d", op)
		}
		return notifyIcon{}
	}

	// En las pruebas de la interfaz no sale ninguno.
	avisaWindows("a", "b", nil)
	if len(pasos) != 0 || avisoVivo.Load() != 0 {
		t.Fatal("con TURBOQA puesto no puede salir ningún aviso")
	}

	pulsado := make(chan bool, 1)
	enseñaAviso("Listo: vídeo.mp4", "De 45 MB a 9,8 MB", func() { pulsado <- true })
	n := lee(0)
	if a, b := windows.UTF16ToString(n.InfoTitle[:]), windows.UTF16ToString(n.Info[:]); a != "Listo: vídeo.mp4" || b != "De 45 MB a 9,8 MB" {
		t.Errorf("dice %q / %q", a, b)
	}
	procPostMessage.Call(n.Hwnd, wmAviso, 1, globoPulsado)
	select {
	case <-pulsado:
	case <-time.After(5 * time.Second):
		t.Fatal("pulsarlo no hace nada")
	}
	lee(2) // y se quita

	// Uno nuevo quita el anterior; volver a la ventana quita el que haya.
	enseñaAviso("uno", "", nil)
	lee(0)
	enseñaAviso("dos", "", nil)
	lee(2)
	lee(0)
	quitaAviso()
	lee(2)
	if avisoVivo.Load() != 0 {
		t.Error("cree que aún hay un aviso")
	}
}
