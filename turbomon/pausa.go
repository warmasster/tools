package main

// Las pausas: mientras el juego siga abierto, la partida es la misma, aunque se
// deje un rato largo. A los 5 minutos fuera se suelta todo lo que cuesta algo
// (sensores, red, plan de energía…) y al volver se pone otra vez. Si mientras
// tanto se juega a otra cosa, la primera partida se queda aparcada.

import (
	"cmp"
	"math"
	"slices"
	"time"

	"golang.org/x/sys/windows"
)

const pausaLarga = 5 * time.Minute

// pausa suelta lo que TurboMON tuviera puesto para la partida. Con t.mu cogido.
func (a *Agent) pausa(c *liveSession) {
	if c.pausada {
		return
	}
	c.pausada = true
	a.labPausa(c)
	a.cierraTramo(c)
	c.govs = sumaGov(c.govs, a.govEnd(c.gov))
	c.gov = nil
	if c.turbo != nil {
		a.turboEnd(c.turbo)
		c.turbo, c.tuvoTurbo = nil, true
	}
	go a.wifiSessionEnd()
	a.miraVideo(c, false)
	ping, hogs := a.sessionNet(c)
	if n := max(a.net.gamePing.Stats().Count, a.net.inetPing.Stats().Count); ping != nil && n >= c.pingN {
		c.ping, c.pingN = ping, n // el del rato más largo: no el minuto de después de un descanso
	}
	c.hogs = sumaHogs(c.hogs, hogs)
	logf("partida en pausa: %s", c.game)
}

// reanuda lo vuelve a poner. Con t.mu cogido.
func (a *Agent) reanuda(c *liveSession) {
	if !c.pausada {
		return
	}
	c.pausada = false
	a.tuneGame(c)
	a.labSigue(c)
	c.gov = a.govStart()
	c.netStart = a.net.mon.Totals()
	a.net.gamePing.Reset()
	a.net.inetPing.Reset()
	go a.wifiSessionStart()
	a.miraVideo(c, true)
	logf("la partida sigue: %s", c.game)
}

// miraVideo: ¿hay un vídeo en la otra pantalla? Solo se mira si hay otra.
func (a *Agent) miraVideo(c *liveSession, on bool) {
	if c.monitors > 1 {
		a.smu.Lock()
		a.sampler.WatchDecode(on)
		a.smu.Unlock()
	}
}

// procBorn: cuándo arrancó un proceso (0 si no se puede saber).
func procBorn(pid uint32) int64 {
	h, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, pid)
	if err != nil {
		return 0
	}
	defer windows.CloseHandle(h)
	var c, e, k, u windows.Filetime
	if windows.GetProcessTimes(h, &c, &e, &k, &u) != nil {
		return 0
	}
	return c.Nanoseconds()
}

// vivo: el juego sigue abierto (y es él, no otro programa con su mismo número).
func (c *liveSession) vivo() bool {
	if !processAlive(c.pid) {
		return false
	}
	b := procBorn(c.pid)
	return c.born == 0 || b == 0 || b == c.born
}

// aparca deja la partida en curso a un lado: hay otro juego delante. Con t.mu cogido.
func (t *sessionTracker) aparca() {
	if c := t.cur; c != nil {
		t.a.labSessionEnd(c) // con otro juego delante, el experimento se acaba
		t.a.pausa(c)
		if t.aparcadas == nil {
			t.aparcadas = map[uint32]*liveSession{}
		}
		t.aparcadas[c.pid] = c
		t.cur = nil
	}
}

// revisaAparcadas guarda las partidas aparcadas cuyo juego ya se ha cerrado y saca la del
// juego que vuelve a estar delante. Con t.mu cogido.
func (t *sessionTracker) revisaAparcadas(fgPid uint32) {
	for pid, c := range t.aparcadas {
		if !c.vivo() {
			delete(t.aparcadas, pid)
			t.guarda(c, true)
		} else if pid == fgPid && t.cur == nil {
			delete(t.aparcadas, pid)
			t.cur = c
		}
	}
}

// cierraTodo guarda la partida en curso y las aparcadas (TurboMON se cierra o Windows se apaga).
func (t *sessionTracker) cierraTodo() {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.acaba(false)
	for pid, c := range t.aparcadas {
		delete(t.aparcadas, pid)
		t.guarda(c, false)
	}
}

// ajustesEnPartida aplica ya a la partida en curso lo que se acaba de cambiar en Optimizar.
func (a *Agent) ajustesEnPartida(prev, s Settings) {
	a.st.mu.Lock()
	defer a.st.mu.Unlock()
	c := a.st.cur
	if c == nil || c.pausada {
		return // al empezar o al volver se pone solo
	}
	turbo := prev.TurboMode != s.TurboMode || s.TurboMode && (prev.TurboPlan != s.TurboPlan || prev.TurboPrio != s.TurboPrio)
	if (turbo || prev.Governor != s.Governor) && !labEn(c.pid) { // con un experimento a medias no se toca nada: lo falsearía
		// El ahorro trabaja sobre una copia del plan que haya: se quita antes y se pone después.
		c.govs = sumaGov(c.govs, a.govEnd(c.gov))
		c.gov = nil
		if turbo {
			if c.turbo != nil {
				a.turboEnd(c.turbo)
				c.turbo, c.tuvoTurbo = nil, true
			}
			if s.TurboMode {
				a.ponTurbo(c)
			}
		}
		c.gov = a.govStart()
	}
	if prev.WifiNoScan != s.WifiNoScan {
		if s.WifiNoScan {
			go a.wifiSessionStart()
		} else {
			go a.wifiSessionEnd()
		}
	}
}

// sumaHogs junta lo que movió cada programa en dos tramos de la misma partida.
func sumaHogs(a, b []NetHog) []NetHog {
	out := append([]NetHog(nil), a...)
	for _, h := range b {
		i := slices.IndexFunc(out, func(x NetHog) bool { return x.Name == h.Name })
		if i < 0 {
			out = append(out, h)
			continue
		}
		out[i].Down += h.Down
		out[i].Up += h.Up
	}
	slices.SortStableFunc(out, func(x, y NetHog) int { return cmp.Compare(y.Down+y.Up, x.Down+x.Up) })
	return out[:min(len(out), 3)]
}

// sumaGov junta lo que hizo el ahorro en dos tramos de la misma partida.
func sumaGov(a, b *GovStat) *GovStat {
	if a == nil {
		return b
	}
	if b == nil {
		return a
	}
	mezcla := func(x float64, nx int, y float64, ny int) float64 {
		switch {
		case x == 0 || nx == 0:
			return y
		case y == 0 || ny == 0:
			return x
		}
		return math.Round((x*float64(nx)+y*float64(ny))/float64(nx+ny)*10) / 10
	}
	offA, offB := a.Secs-a.CapSecs, b.Secs-b.CapSecs
	return &GovStat{
		Secs: a.Secs + b.Secs, CapSecs: a.CapSecs + b.CapSecs, MaxMHz: max(a.MaxMHz, b.MaxMHz),
		AvgCap:  int(mezcla(float64(a.AvgCap), a.CapSecs, float64(b.AvgCap), b.CapSecs)),
		MHzOn:   int(mezcla(float64(a.MHzOn), a.CapSecs, float64(b.MHzOn), b.CapSecs)),
		MHzOff:  int(mezcla(float64(a.MHzOff), offA, float64(b.MHzOff), offB)),
		WattsOn: mezcla(a.WattsOn, a.CapSecs, b.WattsOn, b.CapSecs), WattsOff: mezcla(a.WattsOff, offA, b.WattsOff, offB),
		TempOn: mezcla(a.TempOn, a.CapSecs, b.TempOn, b.CapSecs), TempOff: mezcla(a.TempOff, offA, b.TempOff, offB),
		Unsupported: a.Unsupported || b.Unsupported,
	}
}
