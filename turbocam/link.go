package main

import (
	"errors"
	"sync"
)

// link es la conexión con un móvil: la de siempre (WebSocket o HTTP, por la que entra)
// y, cuando hay WebRTC, su canal de datos, que va directo y no pasa por el túnel. Si se
// cae una, se sigue por la otra: perder el WebSocket ya no corta el vídeo.
type link struct {
	mu   sync.Mutex
	base transport // nil: se ha caído y el móvil está volviendo a abrirla
	dc   transport // nil: no hay WebRTC, o no se puede contar con él ahora
}

var errNoLink = errors.New("sin conexión con el móvil")

func (l *link) get() (base, dc transport) {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.base, l.dc
}

// send manda por el canal directo si lo hay; si no, por la conexión de siempre.
func (l *link) send(msg any) error {
	base, dc := l.get()
	if dc != nil && dc.send(msg) == nil {
		return nil
	}
	if base != nil {
		return base.send(msg)
	}
	return errNoLink
}

// sendSafe es para lo que no se puede perder si el camino directo está a punto de
// caer: por la conexión de siempre y, solo si no la hay, por el canal directo.
func (l *link) sendSafe(msg any) error {
	base, dc := l.get()
	if base != nil && base.send(msg) == nil {
		return nil
	}
	if dc != nil {
		return dc.send(msg)
	}
	return errNoLink
}

// sendBoth manda por los dos caminos, para lo que tiene que llegar sí o sí. Lo que se mande
// así tiene que ir numerado: el móvil lo recibirá dos veces.
func (l *link) sendBoth(msg any) {
	base, dc := l.get()
	if base != nil {
		base.send(msg)
	}
	if dc != nil {
		dc.send(msg)
	}
}

// swapBase cambia la conexión de siempre por otra nueva del mismo móvil y devuelve la que
// había, para cerrarla fuera de los candados.
func (l *link) swapBase(t transport) transport {
	l.mu.Lock()
	defer l.mu.Unlock()
	old := l.base
	l.base = t
	return old
}

// dropBase la quita si sigue siendo t. Devuelve si lo era y si queda el canal directo.
func (l *link) dropBase(t transport) (was, alive bool) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.base != t {
		return false, true
	}
	l.base = nil
	return true, l.dc != nil
}

func (l *link) setDC(t transport) {
	l.mu.Lock()
	l.dc = t
	l.mu.Unlock()
}

func (l *link) hasBase() bool {
	b, _ := l.get()
	return b != nil
}

func (l *link) close() {
	l.mu.Lock()
	base, dc := l.base, l.dc
	l.base, l.dc = nil, nil
	l.mu.Unlock()
	if base != nil {
		base.close()
	}
	if dc != nil {
		dc.close()
	}
}
