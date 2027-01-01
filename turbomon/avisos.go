package main

// Avisos dentro del juego: una línea ámbar en el overlay, unos segundos, cuando
// algo lo está frenando de verdad. Uno por causa y partida, y solo si se han
// encendido en Ajustes. No miden nada nuevo: usan lo que ya se lee en partida.

import (
	"fmt"
	"time"

	"turbomon/internal/sensors"
	"turbomon/internal/stutter"
)

const (
	avisoSegs  = 10 // tiene que durar esto para que cuente
	avisoDura  = 8 * time.Second
	avisoDisco = 30.0 // MB/s leídos por otro programa
)

// vigia lleva la cuenta de cada causa en una partida.
type vigia struct {
	segs   map[string]int
	dichos map[string]bool
}

// mira un segundo de partida y devuelve el aviso que toque («» casi siempre).
func (v *vigia) mira(s Settings, snap *sensors.Snapshot, ctx stutter.Context) string {
	if !s.Warn || snap == nil || !snap.Full {
		return ""
	}
	if v.segs == nil {
		v.segs, v.dichos = map[string]int{}, map[string]bool{}
	}
	pasa := func(causa string, on, mal bool) bool {
		if !on || !mal || v.dichos[causa] {
			v.segs[causa] = 0
			return false
		}
		v.segs[causa]++
		if v.segs[causa] < avisoSegs {
			return false
		}
		v.dichos[causa] = true
		return true
	}
	g := snap.MainGPU()
	if g != nil && g.Dedicated && pasa("vram", s.WarnVRAM, g.VRAM > 0 && float64(g.VRAMUsed) >= 0.96*float64(g.VRAM)) {
		return "Memoria de la gráfica llena: baja las texturas"
	}
	if g != nil && pasa("temp", s.WarnTemp, g.Temp >= gpuCaliente) {
		return fmt.Sprintf("La gráfica está a %.0f°: mira que respire", g.Temp)
	}
	if pasa("cpu", s.WarnCPU, ctx.Limited) {
		if snap.CPU.Temp >= 90 {
			return fmt.Sprintf("El procesador se está frenando: está a %.0f°", snap.CPU.Temp)
		}
		return "El procesador se está frenando"
	}
	quien, mb := "", 0.0
	for _, p := range ctx.Procs {
		if p.ReadMB > mb {
			quien, mb = p.Name, p.ReadMB
		}
	}
	if pasa("disco", s.WarnDisk, snap.DiskBusy >= 70 && mb >= avisoDisco) {
		return prettyProc(quien) + " está usando mucho el disco"
	}
	return ""
}

const gpuCaliente = 87 // °C

// nota del overlay: una línea suelta durante unos segundos.
type notaOv struct {
	text   string
	color  uint32
	hasta  time.Time
	pedida bool // contesta a una tecla: sale también en los juegos en los que no se quiere el overlay
}

// dilo enseña una línea en el overlay (aunque esté quitado o en «Solo FPS»).
func (a *Agent) dilo(text string, color uint32, d time.Duration) {
	a.ponLinea(notaOv{text: text, color: color, hasta: time.Now().Add(d)})
}

// contesta enseña lo que ha pasado al pulsar una tecla.
func (a *Agent) contesta(text string, color uint32, d time.Duration) {
	a.ponLinea(notaOv{text: text, color: color, hasta: time.Now().Add(d), pedida: true})
}

func (a *Agent) ponLinea(n notaOv) {
	a.notaMu.Lock()
	a.nota = n
	a.notaMu.Unlock()
}

// notaAhora es la línea que toca enseñar en este momento.
func (a *Agent) notaAhora() notaOv {
	a.notaMu.Lock()
	defer a.notaMu.Unlock()
	if time.Now().After(a.nota.hasta) {
		return notaOv{}
	}
	return a.nota
}

// ponNota añade esa línea a lo que enseña el overlay; si estaba quitado, sale sola.
func ponNota(c ovContent, o OverlaySettings, anchor uintptr, n notaOv) ovContent {
	if n.text == "" {
		return c
	}
	if !c.show {
		c = ovContent{show: true, anchor: anchor, corner: o.Corner, free: o.Free, x: o.X, y: o.Y, scale: o.Scale, opacity: o.Opacity}
	}
	c.lines = append(c.lines, ovLine{segs: []seg{{text: n.text, color: n.color, font: fontNormal}}})
	return c
}
