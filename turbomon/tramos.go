package main

// Medir un tramo con una tecla: se pulsa al empezar una carrera, un combate o
// una vuelta y otra vez al acabar. El resultado sale en pantalla y se guarda
// dentro de la partida, para comparar unos con otros.

import (
	"fmt"
	"math"
	"time"

	"turbomon/internal/fps"
	"turbomon/internal/sensors"
)

const (
	tramoMinimo  = 5  // segundos
	tramosMaximo = 40 // por partida
)

// Tramo es un trozo de partida medido a propósito.
type Tramo struct {
	N       int     `json:"n"`
	At      int     `json:"at"` // en qué segundo de la partida empezó
	Secs    int     `json:"secs"`
	FPSAvg  float64 `json:"fpsAvg"`
	Low1    float64 `json:"low1"`
	Low01   float64 `json:"low01"`
	Hitches int     `json:"hitches"` // tirones
	CPU     float64 `json:"cpu"`
	GPU     float64 `json:"gpu"`
	CPUTemp float64 `json:"cpuTemp"`
	GPUTemp float64 `json:"gpuTemp"`
}

type tramoVivo struct {
	at         int
	empezado   bool // lo de antes de pulsar la tecla no cuenta
	tirones    int  // los que llevaba la partida al empezar
	hist       fps.Hist
	cpu, gpu   acc
	cpuT, gpuT acc
}

// marcaTramo es lo que hace la tecla: empieza un tramo o cierra el que esté en marcha.
func (a *Agent) marcaTramo() {
	a.st.mu.Lock()
	defer a.st.mu.Unlock()
	c := a.st.cur
	switch {
	case c == nil || c.pausada || c.away:
		a.contesta("Para medir un tramo, primero abre un juego y espera 10 segundos", colMid, 5*time.Second)
	case c.tramo != nil:
		a.cierraTramo(c)
	case len(c.tramos) >= tramosMaximo:
		a.contesta(fmt.Sprintf("En esta partida ya hay %d tramos: no caben más", tramosMaximo), colMid, 5*time.Second)
	default:
		c.tramo = &tramoVivo{at: c.secs, tirones: c.stut.Hitches}
	}
	a.kick()
}

// cierraTramo acaba el tramo en marcha, si lo hay. Con a.st.mu cogido.
func (a *Agent) cierraTramo(c *liveSession) {
	v := c.tramo
	c.tramo = nil
	if v == nil {
		return
	}
	if v.secs() < tramoMinimo || v.hist.Count < 30 {
		a.contesta("Tramo demasiado corto: no se guarda", colMid, 5*time.Second)
		return
	}
	media := func(x acc) float64 { return x.stat(1).Avg }
	t := Tramo{N: len(c.tramos) + 1, At: v.at, Secs: v.secs(), FPSAvg: v.hist.AvgFPS(), Low1: v.hist.Low(0.01), Low01: v.hist.Low(0.001),
		Hitches: c.stut.Hitches - v.tirones, CPU: media(v.cpu), GPU: media(v.gpu), CPUTemp: media(v.cpuT), GPUTemp: media(v.gpuT)}
	c.tramos = append(c.tramos, t)
	a.contesta(fmt.Sprintf("Tramo %d: %s, %.0f FPS, 1 %% bajo %.0f", t.N, duracion(t.Secs), t.FPSAvg, t.Low1), colGood, 10*time.Second)
}

// secs es lo que ha durado, por lo que han tardado sus fotogramas.
func (v *tramoVivo) secs() int { return int(math.Round(v.hist.SumMs / 1000)) }

// suma añade un segundo de juego al tramo.
func (v *tramoVivo) suma(frames []float32, snap *sensors.Snapshot) {
	if v == nil {
		return
	}
	if !v.empezado {
		v.empezado = true
		return
	}
	v.hist.Add(frames)
	if snap == nil || !snap.Full {
		return
	}
	v.cpu.add(snap.CPU.Usage)
	if snap.CPU.Temp > 0 {
		v.cpuT.add(snap.CPU.Temp)
	}
	if g := snap.MainGPU(); g != nil {
		v.gpu.add(g.Usage)
		if g.Temp > 0 {
			v.gpuT.add(g.Temp)
		}
	}
}

// duracion en corto: «45 s», «12 min», «1 h 11 min».
func duracion(secs int) string {
	switch {
	case secs < 90:
		return fmt.Sprintf("%d s", secs)
	case secs < 3600:
		return fmt.Sprintf("%d min", int(math.Round(float64(secs)/60)))
	}
	if m := secs % 3600 / 60; m > 0 {
		return fmt.Sprintf("%d h %d min", secs/3600, m)
	}
	return fmt.Sprintf("%d h", secs/3600)
}
