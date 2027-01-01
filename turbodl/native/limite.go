package main

// Tope de velocidad: uno solo para todo el motor. Cada conexión «paga» lo que acaba de
// leer y espera su turno; los turnos se dan por descargas, no por conexiones, así que
// una con 16 conexiones no le quita el sitio a otra con una. Lo que una no gasta se lo
// quedan las demás. Sin tope no se espera ni se coge ningún cerrojo.

import (
	"context"
	"sync"
	"sync/atomic"
	"time"
)

const (
	minSlice   = 4 << 10
	maxSlice   = 64 << 10
	limitSlack = 50 * time.Millisecond // lo que se puede recuperar si Windows despierta tarde
)

type limitWait struct {
	d  *Download
	n  int
	ok chan struct{}
}

type limiter struct {
	rate    atomic.Int64 // bytes/s; 0 = sin tope
	mu      sync.Mutex
	waits   []*limitWait
	spent   map[*Download]int64 // lo gastado por cada una: le toca a la que menos lleva
	level   int64               // por dónde van las que gastan
	next    time.Time           // hasta entonces no se da otro turno
	running bool
	wake    chan struct{}
}

var speedLimit = newLimiter()

func newLimiter() *limiter {
	return &limiter{spent: map[*Download]int64{}, wake: make(chan struct{}, 1)}
}

func (l *limiter) on() bool { return l.rate.Load() > 0 }

// set pone el tope (0 = ninguno). Vale desde ese momento, también para quien ya esperaba.
func (l *limiter) set(bytesPerSec int64) {
	l.rate.Store(max(0, bytesPerSec))
	l.mu.Lock()
	l.next = time.Time{}
	l.mu.Unlock()
	select {
	case l.wake <- struct{}{}:
	default:
	}
}

// slice es cuánto se lee de una vez: poco con topes bajos, para no ir a tirones.
func (l *limiter) slice(room int) int {
	r := l.rate.Load()
	if r <= 0 {
		return room
	}
	return min(room, int(min(max(r/50, minSlice), maxSlice)))
}

// pay espera lo que toque por n bytes ya leídos.
func (l *limiter) pay(ctx context.Context, d *Download, n int) {
	if n <= 0 || !l.on() {
		return
	}
	w := &limitWait{d: d, n: n, ok: make(chan struct{})}
	l.mu.Lock()
	// Quien ha estado parada o iba lenta no guarda crédito para luego acaparar.
	l.spent[d] = max(l.spent[d], l.level)
	l.waits = append(l.waits, w)
	if !l.running {
		l.running = true
		go l.run()
	}
	l.mu.Unlock()
	select {
	case <-w.ok:
	case <-ctx.Done():
	}
}

func (l *limiter) run() {
	for {
		l.mu.Lock()
		rate := l.rate.Load()
		if rate <= 0 || len(l.waits) == 0 {
			for _, w := range l.waits {
				close(w.ok)
			}
			l.waits, l.running = nil, false
			l.mu.Unlock()
			return
		}
		now := time.Now()
		if wait := l.next.Sub(now); wait > 0 {
			l.mu.Unlock()
			t := time.NewTimer(wait)
			select {
			case <-t.C:
			case <-l.wake: // ha cambiado el tope
				t.Stop()
			}
			continue
		}
		best := 0
		for i, w := range l.waits {
			if l.spent[w.d] < l.spent[l.waits[best].d] {
				best = i
			}
		}
		w := l.waits[best]
		l.waits = append(l.waits[:best], l.waits[best+1:]...)
		l.level = l.spent[w.d]
		l.spent[w.d] += int64(w.n)
		if floor := now.Add(-limitSlack); l.next.Before(floor) {
			l.next = floor
		}
		l.next = l.next.Add(time.Duration(float64(w.n) / float64(rate) * float64(time.Second)))
		l.mu.Unlock()
		close(w.ok)
	}
}

// forget olvida una descarga que ha terminado o se ha parado.
func (l *limiter) forget(d *Download) {
	l.mu.Lock()
	defer l.mu.Unlock()
	kept := l.waits[:0]
	for _, w := range l.waits {
		if w.d == d {
			close(w.ok)
		} else {
			kept = append(kept, w)
		}
	}
	clear(l.waits[len(kept):])
	l.waits = kept
	delete(l.spent, d)
}
