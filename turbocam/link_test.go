package main

import (
	"errors"
	"testing"
)

type fakeLink struct {
	n      int
	broken bool
	closed bool
}

func (f *fakeLink) send(any) error {
	if f.broken {
		return errors.New("caída")
	}
	f.n++
	return nil
}
func (f *fakeLink) close() { f.closed = true }

func TestLink(t *testing.T) {
	base, dc := &fakeLink{}, &fakeLink{}
	l := &link{base: base}
	l.send("a")
	l.setDC(dc)
	l.send("b") // con el canal directo, por él
	if base.n != 1 || dc.n != 1 {
		t.Fatalf("reparto: %d y %d", base.n, dc.n)
	}
	l.sendSafe("c") // lo importante, por la de siempre
	if base.n != 2 {
		t.Error("lo importante no ha ido por la conexión de siempre")
	}
	l.sendBoth("numerado")
	if base.n != 3 || dc.n != 2 {
		t.Errorf("por los dos: %d y %d", base.n, dc.n)
	}
	dc.broken = true
	if l.send("d") != nil || base.n != 4 {
		t.Error("con el canal directo roto no ha ido por la de siempre")
	}

	// El móvil vuelve a entrar: que la vieja termine después no quita la nueva.
	base2 := &fakeLink{}
	if l.swapBase(base2) != transport(base) {
		t.Error("no devuelve la conexión vieja, que hay que cerrar")
	}
	if was, _ := l.dropBase(base); was || !l.hasBase() {
		t.Error("al terminar la vieja se ha quitado la nueva")
	}
	dc.broken = false
	if was, alive := l.dropBase(base2); !was || !alive {
		t.Error("con el canal directo abierto el móvil sigue estando")
	}
	if l.sendSafe("e") != nil || dc.n != 3 {
		t.Error("sin la de siempre, por el canal directo")
	}
	l.setDC(nil)
	if l.send("f") == nil {
		t.Error("sin ninguna conexión tiene que decirlo")
	}
}
