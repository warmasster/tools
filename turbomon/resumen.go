package main

// El aviso al cerrar el juego: cuánto has jugado, a cuántos FPS, si ha ido mejor
// o peor que otras veces y qué ha ido mal. Al pulsarlo se abre esa partida.

import (
	"fmt"
	"math"
	"sort"
	"strings"
	"time"
)

const resumenMinimo = 5 * 60 // una partida de menos no merece un aviso

// resumen cuenta una partida. antes son las del mismo juego, la más nueva primero.
// mal dice si algo no ha ido bien.
func resumen(r SessionRecord, antes []SessionRecord) (title, text string, mal bool) {
	title = r.Game + ", " + duracion(r.Secs)
	frases := []string{fmt.Sprintf("%.0f FPS", r.FPSAvg)}
	var malas []string
	if d, n := frenteAOtras(r, antes); n > 0 {
		que := " que las últimas veces"
		if n == 1 {
			que = " que la última vez"
		}
		switch {
		case d >= 5:
			frases[0] += fmt.Sprintf(", un %.0f %% mejor", d) + que
		case d <= -10 && r.Limit != "cap":
			malas = append(malas, fmt.Sprintf("Ha ido un %.0f %% peor", -d)+que)
		case d <= -5:
			frases[0] += fmt.Sprintf(", un %.0f %% peor", -d) + que
		default:
			frases[0] += ", como siempre"
		}
	}
	if r.OnIGPU {
		malas = append(malas, "Ha ido con la gráfica integrada, no con la buena")
	}
	if s := r.Stutter; s != nil && s.PerMin >= 2 {
		t := "Ha dado tirones (" + dec(s.PerMin, 1) + " por minuto)"
		if len(s.Suspects) > 0 && s.Suspects[0].Kind == "proc" {
			t += "; coinciden con " + prettyProc(s.Suspects[0].Name)
		}
		malas = append(malas, t)
	}
	if r.Throttle >= 10 {
		malas = append(malas, fmt.Sprintf("El procesador ha ido frenado un %.0f %% del rato", r.Throttle))
	}
	if r.GPUTemp.Max >= gpuCaliente {
		malas = append(malas, fmt.Sprintf("La gráfica ha llegado a %.0f°", r.GPUTemp.Max))
	}
	if r.VRAMTot > 0 && r.VRAM.Avg >= 0.96*r.VRAMTot {
		malas = append(malas, "La memoria de la gráfica ha ido llena: prueba a bajar las texturas")
	}
	if r.Ping != nil && !r.Ping.NoICMP && r.Ping.Loss >= 3 {
		malas = append(malas, fmt.Sprintf("Se ha perdido el %.0f %% de los pings", r.Ping.Loss))
	}
	if len(malas) > 2 { // el aviso de Windows no da para más: el resto, al pulsarlo
		malas = malas[:2]
	}
	if len(malas) == 0 {
		switch r.Limit {
		case "gpu":
			frases = append(frases, "Limita la gráfica")
		case "cpu":
			frases = append(frases, "Limita el procesador")
		case "cap":
			frases = append(frases, fmt.Sprintf("Clavado en %d FPS", r.Cap))
		}
	}
	return title, strings.Join(append(frases, malas...), ". ") + ".", len(malas) > 0
}

// frenteAOtras compara los FPS con la mediana de las últimas n partidas del mismo juego (en %).
func frenteAOtras(r SessionRecord, antes []SessionRecord) (d float64, n int) {
	var v []float64
	for _, a := range antes {
		if a.ID != r.ID && a.Exe == r.Exe && a.Secs >= resumenMinimo && a.FPSAvg > 0 {
			if v = append(v, a.FPSAvg); len(v) == 5 {
				break
			}
		}
	}
	if len(v) == 0 {
		return 0, 0
	}
	sort.Float64s(v)
	m := v[len(v)/2]
	if len(v)%2 == 0 {
		m = (v[len(v)/2-1] + m) / 2
	}
	return math.Round((r.FPSAvg/m - 1) * 100), len(v)
}

// avisaResumen enseña el aviso de una partida recién guardada, si toca.
func (a *Agent) avisaResumen(r SessionRecord) {
	modo := getSettings().Summary
	if modo == "no" || r.Secs < resumenMinimo {
		return
	}
	title, text, mal := resumen(r, readSessions(false))
	if modo == "mal" && !mal {
		return
	}
	a.ui.notifyDo(title, text+" Púlsalo para verla.", func() { a.abrePartida(r.ID) })
}

// abrePartida abre la ventana en esa partida (la ventana lo ve en /live).
func (a *Agent) abrePartida(id string) {
	a.mu.Lock()
	a.abrir, a.abrirAt = id, time.Now()
	a.mu.Unlock()
	a.openWindow()
}
