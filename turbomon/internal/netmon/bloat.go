package netmon

// Prueba de «bufferbloat»: el ping con la conexión en reposo, descargando a
// tope y subiendo a tope. Si sube mucho, el router (o el del operador) guarda
// demasiados paquetes en cola y cualquier descarga te arruina la partida.

import (
	"context"
	"io"
	"math"
	"net/http"
	"net/netip"
	"sort"
	"sync"
	"sync/atomic"
	"time"
)

// BloatState es cómo va la prueba.
type BloatState struct {
	Running  bool    `json:"running"`
	Phase    string  `json:"phase"` // idle, down, up, done
	Pct      float64 `json:"pct"`
	Idle     float64 `json:"idle"` // ping en reposo (ms, mediana)
	Down     float64 `json:"down"` // ping descargando
	Up       float64 `json:"up"`   // ping subiendo
	DownMbps float64 `json:"downMbps"`
	UpMbps   float64 `json:"upMbps"`
	DownLoss float64 `json:"downLoss"` // % de pings que no vuelven descargando
	UpLoss   float64 `json:"upLoss"`
	Grade    string  `json:"grade"` // A+ … F
	Error    string  `json:"error,omitempty"`
	Stopped  bool    `json:"stopped,omitempty"` // la ha parado el usuario: no hay nota
	Live     float64 `json:"live"`              // último ping
	At       int64   `json:"at"`
}

// Bloat es una prueba.
type Bloat struct {
	mu   sync.Mutex
	st   BloatState
	ctx  context.Context
	para context.CancelFunc

	// lo que las pruebas cambian para no usar la conexión de verdad
	ping func(netip.Addr, time.Duration) (time.Duration, error)
	load func(context.Context, bool, *atomic.Int64)
	unit time.Duration // cuánto dura «un segundo»
}

// Get devuelve el estado.
func (b *Bloat) Get() BloatState {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.st
}

func (b *Bloat) set(f func(*BloatState)) {
	b.mu.Lock()
	f(&b.st)
	b.mu.Unlock()
}

func median(v []float64) float64 {
	if len(v) == 0 {
		return 0
	}
	s := append([]float64(nil), v...)
	sort.Float64s(s)
	return math.Round(s[len(s)/2]*10) / 10
}

func grade(added float64) string {
	switch {
	case added < 5:
		return "A+"
	case added < 30:
		return "A"
	case added < 60:
		return "B"
	case added < 200:
		return "C"
	case added < 400:
		return "D"
	}
	return "F"
}

// StartBloat lanza la prueba (unos 25 s). target es a quién se hace ping.
func StartBloat(target netip.Addr) *Bloat {
	b := &Bloat{st: BloatState{Running: true, Phase: "idle"}, ping: Ping, load: load, unit: time.Second}
	b.ctx, b.para = context.WithCancel(context.Background())
	go b.run(target)
	return b
}

// Stop la para: deja de usar la conexión y no da nota.
func (b *Bloat) Stop() {
	if b.para != nil {
		b.para()
	}
}

var (
	downURL = "https://speed.cloudflare.com/__down?bytes=100000000"
	upURL   = "https://speed.cloudflare.com/__up"
)

// lostPing es lo que cuenta un ping que no vuelve en un segundo: jugando, es peor que uno lento.
const lostPing = 1000

// pings mide durante d y devuelve cada ping y cuántos no han vuelto (que cuentan como lostPing).
func (b *Bloat) pings(target netip.Addr, d time.Duration, every time.Duration, base float64, span float64) (out []float64, lost int) {
	end := time.Now().Add(d)
	start := time.Now()
	for time.Now().Before(end) && b.ctx.Err() == nil {
		t0 := time.Now()
		ms := float64(lostPing)
		if rtt, err := b.ping(target, b.unit); err == nil {
			ms = float64(rtt.Microseconds()) / 1000
		} else {
			lost++
		}
		out = append(out, ms)
		b.set(func(s *BloatState) { s.Live = math.Round(ms*10) / 10 })
		p := base + span*time.Since(start).Seconds()/d.Seconds()
		b.set(func(s *BloatState) { s.Pct = math.Min(p, 100) })
		if w := every - time.Since(t0); w > 0 {
			time.Sleep(w)
		}
	}
	return out, lost
}

// load mete carga (descarga o subida) con 4 conexiones mientras dura ctx.
func load(ctx context.Context, upload bool, moved *atomic.Int64) {
	var wg sync.WaitGroup
	for i := 0; i < 4; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for ctx.Err() == nil {
				var req *http.Request
				body := &countingReader{ctx: ctx, moved: moved, left: 50 << 20}
				if upload {
					req, _ = http.NewRequestWithContext(ctx, "POST", upURL, body)
					req.ContentLength = 50 << 20
				} else {
					req, _ = http.NewRequestWithContext(ctx, "GET", downURL, nil)
				}
				req.Header.Set("User-Agent", "TurboMON")
				resp, err := http.DefaultClient.Do(req)
				if err != nil {
					if ctx.Err() != nil {
						return
					}
					time.Sleep(200 * time.Millisecond)
					continue
				}
				if resp.StatusCode != http.StatusOK { // no la deja hacer: lo movido no cuenta
					resp.Body.Close()
					if upload {
						moved.Add(-body.sent.Load())
					}
					time.Sleep(500 * time.Millisecond)
					continue
				}
				buf := make([]byte, 64<<10)
				for {
					n, err := resp.Body.Read(buf)
					if !upload {
						moved.Add(int64(n))
					}
					if err != nil {
						break
					}
				}
				resp.Body.Close()
			}
		}()
	}
	wg.Wait()
}

type countingReader struct {
	ctx   context.Context
	moved *atomic.Int64
	sent  atomic.Int64 // lo mandado en esta petición
	left  int
}

var zeros = make([]byte, 64<<10)

func (c *countingReader) Read(p []byte) (int, error) {
	if c.ctx.Err() != nil || c.left <= 0 {
		return 0, io.EOF
	}
	n := len(p)
	if n > c.left {
		n = c.left
	}
	if n > len(zeros) {
		n = len(zeros)
	}
	copy(p, zeros[:n])
	c.left -= n
	c.sent.Add(int64(n))
	c.moved.Add(int64(n))
	return n, nil
}

func (b *Bloat) run(target netip.Addr) {
	if b.ctx == nil {
		b.ctx = context.Background()
	}
	defer b.set(func(s *BloatState) {
		if b.ctx.Err() != nil { // a medias no vale de nada
			*s = BloatState{Stopped: true}
		}
		s.Running, s.Phase, s.Pct, s.At = false, "done", 100, time.Now().Unix()
	})
	idle, lost := b.pings(target, 5*b.unit, b.unit/4, 0, 20)
	if len(idle)-lost < 5 {
		b.set(func(s *BloatState) { s.Error = "No hay respuesta al ping: ¿hay internet?" })
		return
	}
	b.set(func(s *BloatState) { s.Idle = median(idle); s.Phase = "down" })
	for _, up := range []bool{false, true} {
		ctx, cancel := context.WithCancel(b.ctx)
		var moved atomic.Int64
		go b.load(ctx, up, &moved)
		time.Sleep(b.unit * 3 / 2) // que arranque la carga
		start := moved.Load()
		t0 := time.Now()
		base := 20.0
		if up {
			base = 60
		}
		p, lost := b.pings(target, 8*b.unit, b.unit/4, base, 40)
		got := moved.Load() - start
		mbps := float64(got) * 8 / 1e6 / time.Since(t0).Seconds()
		cancel()
		if b.ctx.Err() != nil {
			return
		}
		loss := math.Round(float64(lost) / float64(max(1, len(p))) * 100)
		if up {
			b.set(func(s *BloatState) { s.Up, s.UpLoss, s.UpMbps = median(p), loss, math.Round(mbps) })
		} else {
			b.set(func(s *BloatState) { s.Down, s.DownLoss, s.DownMbps, s.Phase = median(p), loss, math.Round(mbps), "up" })
		}
		if got < minMoved { // casi sin carga no se sabe si aguanta: sin nota
			what := map[bool]string{false: "descargar", true: "subir"}[up]
			msg := "No se ha podido medir: tu red no deja " + what + " los datos de la prueba (speed.cloudflare.com)."
			if loss > 50 {
				msg = "No se ha podido medir: al empezar a " + what + ", la conexión deja de contestar del todo. Reinicia el router y prueba con cable; si sigue igual, llama a tu operador."
			}
			b.set(func(s *BloatState) { s.Error = msg })
			return
		}
		time.Sleep(b.unit / 2)
	}
	b.set(func(s *BloatState) {
		worst := math.Max(s.Down, s.Up) - s.Idle
		s.Grade = grade(math.Max(0, worst))
		// Unos cuantos pings perdidos no mueven la mediana, pero jugando se notan mucho.
		if l := math.Max(s.DownLoss, s.UpLoss); l >= 20 {
			s.Grade = "F"
		} else if l >= 5 && s.Grade < "D" {
			s.Grade = "D"
		}
	})
}

// minMoved es lo menos que hay que mover en 8 s para dar por hecha la prueba (medio mega por segundo).
const minMoved = 512 << 10
