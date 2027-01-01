package netmon

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"sync/atomic"
	"testing"
	"time"
)

// fakeBloat hace la prueba entera en décimas de segundo, sin tocar la conexión.
func fakeBloat(t *testing.T, moved int64, ping func(n int) (time.Duration, error)) BloatState {
	t.Helper()
	var n atomic.Int64
	b := &Bloat{st: BloatState{Running: true}, unit: 20 * time.Millisecond}
	b.ping = func(netip.Addr, time.Duration) (time.Duration, error) { return ping(int(n.Add(1))) }
	b.load = func(ctx context.Context, up bool, m *atomic.Int64) {
		for ctx.Err() == nil {
			m.Add(moved)
			time.Sleep(5 * time.Millisecond)
		}
	}
	b.run(netip.MustParseAddr("192.0.2.1"))
	return b.Get()
}

func TestBloatGood(t *testing.T) {
	s := fakeBloat(t, 1<<20, func(int) (time.Duration, error) { return 20 * time.Millisecond, nil })
	if s.Running || s.Error != "" || s.Grade != "A+" || s.Idle != 20 || s.DownMbps <= 0 {
		t.Errorf("%+v", s)
	}
}

// Si no llega a descargar nada, no se sabe si la conexión aguanta: nada de sobresaliente.
func TestBloatWithoutLoad(t *testing.T) {
	s := fakeBloat(t, 0, func(int) (time.Duration, error) { return 20 * time.Millisecond, nil })
	if s.Error == "" || s.Grade != "" {
		t.Errorf("sin mover datos: nota %q, error %q", s.Grade, s.Error)
	}
}

// Con la conexión llena no vuelve ningún ping: es lo peor que puede pasar, no un 0.
func TestBloatLostPings(t *testing.T) {
	s := fakeBloat(t, 1<<20, func(n int) (time.Duration, error) {
		if n > 15 {
			return 0, errors.New("no contesta")
		}
		return 20 * time.Millisecond, nil
	})
	if s.Grade != "F" || s.Down < 900 || s.DownLoss < 50 {
		t.Errorf("%+v", s)
	}
}

// Al pararla deja la conexión y no da nota.
func TestBloatStop(t *testing.T) {
	b := &Bloat{st: BloatState{Running: true}, unit: 200 * time.Millisecond}
	b.ctx, b.para = context.WithCancel(context.Background())
	b.ping = func(netip.Addr, time.Duration) (time.Duration, error) { return 20 * time.Millisecond, nil }
	var cargando atomic.Bool
	b.load = func(ctx context.Context, _ bool, m *atomic.Int64) {
		cargando.Store(true)
		<-ctx.Done()
		cargando.Store(false)
	}
	fin := make(chan struct{})
	go func() { b.run(netip.MustParseAddr("192.0.2.1")); close(fin) }()
	time.Sleep(1500 * time.Millisecond) // ya está descargando
	b.Stop()
	select {
	case <-fin:
	case <-time.After(3 * time.Second):
		t.Fatal("no se para")
	}
	time.Sleep(50 * time.Millisecond)
	if s := b.Get(); s.Running || !s.Stopped || s.Grade != "" || s.Error != "" || cargando.Load() {
		t.Errorf("%+v, cargando %v", s, cargando.Load())
	}
}

func TestBloatNoInternet(t *testing.T) {
	s := fakeBloat(t, 1<<20, func(int) (time.Duration, error) { return 0, errors.New("no contesta") })
	if s.Error == "" || s.Grade != "" {
		t.Errorf("%+v", s)
	}
}

// Lo que contesta un servidor que no deja hacer la prueba no cuenta como descargado.
func TestBloatRefused(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusForbidden)
		w.Write(make([]byte, 200<<10))
	}))
	defer srv.Close()
	d, u := downURL, upURL
	defer func() { downURL, upURL = d, u }()
	downURL, upURL = srv.URL, srv.URL
	for _, up := range []bool{false, true} {
		var moved atomic.Int64
		ctx, cancel := context.WithTimeout(context.Background(), 300*time.Millisecond)
		load(ctx, up, &moved)
		<-ctx.Done()
		cancel()
		time.Sleep(700 * time.Millisecond) // que acaben los hilos: usan esas direcciones
		if m := moved.Load(); m > minMoved {
			t.Errorf("subiendo %v: cuenta %d bytes que no valen", up, m)
		}
	}
}
