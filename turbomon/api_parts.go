package main

// Piezas del equipo y prueba de velocidad de discos (en el agente, que con
// permiso de administrador también ve la salud de los discos).

import (
	"context"
	"errors"
	"net/http"
	"path/filepath"
	"strconv"
	"sync"
	"time"

	"turbomon/internal/parts"
	"turbomon/internal/sensors"
)

type diskTestState struct {
	mu      sync.Mutex
	Running bool                      `json:"running"`
	Disk    int                       `json:"disk"`
	Phase   string                    `json:"phase"`
	Pct     float64                   `json:"pct"`
	Error   string                    `json:"error,omitempty"`
	Results map[int]parts.SpeedResult `json:"results"`
	loaded  bool
	para    context.CancelFunc
}

// savedSpeed es la última velocidad medida de un disco. Lleva el modelo y el tamaño porque
// el número de disco puede cambiar al conectar otro.
type savedSpeed struct {
	Disk  int    `json:"disk"`
	Model string `json:"model"`
	Size  uint64 `json:"size"`
	parts.SpeedResult
}

func speedsPath() string { return filepath.Join(dataDir(), "discos.json") }

var diskTest = &diskTestState{Results: map[int]parts.SpeedResult{}}

// load recupera (una vez) lo que ya se midió otros días. Con el mutex puesto.
func (d *diskTestState) load(disks []parts.Disk) {
	if d.loaded {
		return
	}
	d.loaded = true
	var saved []savedSpeed
	_ = leeCache(speedsPath(), &saved)
	d.restore(disks, saved)
}

func (d *diskTestState) restore(disks []parts.Disk, saved []savedSpeed) {
	used := map[int]bool{}
	for _, exact := range []bool{true, false} { // primero, los que siguen en su sitio
		for _, s := range saved {
			for _, k := range disks {
				if _, has := d.Results[k.Number]; has || used[s.Disk] || k.Model != s.Model || k.Size != s.Size || (exact && k.Number != s.Disk) {
					continue
				}
				d.Results[k.Number], used[s.Disk] = s.SpeedResult, true
			}
		}
	}
}

func (d *diskTestState) save(disks []parts.Disk) {
	out := []savedSpeed{}
	for _, k := range disks {
		if r, ok := d.Results[k.Number]; ok {
			out = append(out, savedSpeed{k.Number, k.Model, k.Size, r})
		}
	}
	guardaCache(speedsPath(), out)
}

func (d *diskTestState) snapshot() map[string]any {
	d.mu.Lock()
	defer d.mu.Unlock()
	if !d.loaded {
		d.load(parts.Read(sensors.TotalRAM()).Disks)
	}
	res := map[string]parts.SpeedResult{}
	for k, v := range d.Results {
		res[strconv.Itoa(k)] = v
	}
	return map[string]any{"running": d.Running, "disk": d.Disk, "phase": d.Phase, "pct": d.Pct, "error": d.Error, "results": res}
}

func (d *diskTestState) running() bool {
	d.mu.Lock()
	defer d.mu.Unlock()
	return d.Running
}

func (a *Agent) hComponents(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, parts.Read(sensors.TotalRAM()))
}

func (a *Agent) hDiskTest(w http.ResponseWriter, r *http.Request) {
	if r.Method == "POST" && r.URL.Query().Get("stop") == "1" {
		diskTest.mu.Lock()
		if diskTest.para != nil {
			diskTest.para()
		}
		diskTest.mu.Unlock()
		for i := 0; i < 20 && diskTest.running(); i++ { // borra el archivo antes de contestar
			time.Sleep(50 * time.Millisecond)
		}
	} else if r.Method == "POST" {
		n, err := strconv.Atoi(r.URL.Query().Get("disk"))
		if err != nil {
			http.Error(w, "disco", 400)
			return
		}
		letter := ""
		disks := parts.Read(sensors.TotalRAM()).Disks
		for _, d := range disks {
			if d.Number == n && len(d.Letters) > 0 {
				letter = d.Letters[0]
			}
		}
		diskTest.mu.Lock()
		diskTest.load(disks)
		switch {
		case diskTest.Running:
			diskTest.mu.Unlock()
			http.Error(w, "ya se está midiendo un disco", 409)
			return
		case letter == "":
			diskTest.mu.Unlock()
			http.Error(w, "ese disco no tiene ninguna unidad (letra) donde probar", 400)
			return
		}
		diskTest.Running, diskTest.Disk, diskTest.Phase, diskTest.Pct, diskTest.Error = true, n, "write", 0, ""
		ctx, para := context.WithCancel(context.Background())
		diskTest.para = para
		diskTest.mu.Unlock()
		go func() {
			defer para()
			res, err := parts.SpeedTest(ctx, letter, 1024, func(phase string, pct float64) {
				diskTest.mu.Lock()
				diskTest.Phase, diskTest.Pct = phase, pct
				diskTest.mu.Unlock()
			})
			diskTest.mu.Lock()
			diskTest.Running = false
			if errors.Is(err, parts.ErrStopped) {
				// lo de otros días sigue valiendo
			} else if err != nil {
				diskTest.Error = err.Error()
			} else {
				diskTest.Results[n] = res
				diskTest.save(disks)
			}
			diskTest.mu.Unlock()
			logf("velocidad del disco %d (%s): lee %.0f MB/s, escribe %.0f MB/s (%v)", n, letter, res.Read, res.Write, err)
		}()
	}
	writeJSON(w, diskTest.snapshot())
}
