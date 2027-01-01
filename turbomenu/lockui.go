package main

// «¿Qué lo bloquea?» y miniaturas para la interfaz.

import (
	"encoding/base64"
	"errors"
	"strings"
	"sync"

	"turbomenu/internal/lock"
	"turbomenu/internal/shellx"
)

type LockProc struct {
	lock.Process
	Icon string `json:"icon"`
}

type LockView struct {
	Procs    []LockProc `json:"procs"`
	Warnings []string   `json:"warnings"`
	Eject    bool       `json:"eject"`    // es una unidad que se puede expulsar
	EjectWhy string     `json:"ejectWhy"` // si no, por qué (disco de Windows, interno, de red…)
}

// LockScan busca qué programas usan los archivos del trabajo actual.
func (a *App) LockScan() (*LockView, error) {
	job := a.currentJob()
	if job == nil {
		return nil, errors.New("No hay nada seleccionado")
	}
	ctx, fin := a.newTask("lock")
	defer fin()
	rep, err := lock.Find(ctx, job.Paths)
	if err != nil {
		return nil, err
	}
	v := &LockView{Procs: []LockProc{}, Warnings: []string{}}
	var wg sync.WaitGroup
	v.Procs = make([]LockProc, len(rep.Processes))
	for i, p := range rep.Processes {
		v.Procs[i] = LockProc{Process: p}
		if p.Hint != "" && len(p.Files) == 0 {
			v.Procs[i].Files = nil
		}
		if p.Exe != "" {
			wg.Add(1)
			go func(i int, exe string) {
				defer wg.Done()
				if b, err := shellx.Icon(exe, 32); err == nil {
					v.Procs[i].Icon = "data:image/png;base64," + base64.StdEncoding.EncodeToString(b)
				}
			}(i, p.Exe)
		}
	}
	wg.Wait()
	// El aviso de programas de administrador solo si no hemos encontrado a nadie.
	if rep.Note != "" && (len(rep.Processes) == 0 || rep.Partial) {
		v.Warnings = append(v.Warnings, rep.Note)
	}
	if jobDrive(job) != "" {
		if err := a.CanEject(); err != nil {
			v.EjectWhy = err.Error()
		} else {
			v.Eject = true
		}
	}
	return v, nil
}

// jobDrive es la letra («E:») si lo elegido es una unidad entera.
func jobDrive(job *Job) string {
	for _, p := range job.Paths {
		if len(p) >= 2 && len(p) <= 3 && p[1] == ':' {
			return strings.ToUpper(p[:2])
		}
	}
	return ""
}

// CanEject dice si la unidad del trabajo se puede expulsar, y si no por qué. La ventana lo
// pregunta otra vez justo antes de «Liberar y expulsar»: sin esto cerraba los programas
// para nada.
func (a *App) CanEject() error {
	job := a.currentJob()
	if job == nil {
		return errors.New("No hay nada seleccionado")
	}
	d := jobDrive(job)
	if d == "" {
		return errors.New("No es una unidad")
	}
	return lock.CanEject(d)
}

type LockResult struct {
	OK       bool   `json:"ok"`
	Status   string `json:"status"`
	Message  string `json:"message"`
	CanForce bool   `json:"canForce"`
}

// LockRelease libera lo que bloquea un proceso (con force lo termina).
func (a *App) LockRelease(pid int, force bool) LockResult {
	job := a.currentJob()
	if job == nil {
		return LockResult{Message: "No hay nada seleccionado"}
	}
	ctx, fin := a.newTask("release")
	defer fin()
	return lockResult(lock.Release(ctx, pid, job.Paths, force))
}

// LockUnlock suelta los archivos sin cerrar el programa que los tiene abiertos.
func (a *App) LockUnlock(pid int) LockResult {
	job := a.currentJob()
	if job == nil {
		return LockResult{Message: "No hay nada seleccionado"}
	}
	ctx, fin := a.newTask("release")
	defer fin()
	return lockResult(lock.Unlock(ctx, pid, job.Paths))
}

func lockResult(r lock.Result) LockResult {
	res := LockResult{Status: string(r.Status), Message: r.Message}
	switch r.Status {
	case "closed", "released", "gone":
		res.OK = !r.StillLocked
		if r.StillLocked {
			res.CanForce = false
		}
	case "needsForce":
		res.Status = "unsaved"
		res.CanForce = true
	default:
		res.CanForce = false
	}
	return res
}

// LockAfter borra (a la papelera), mueve o expulsa una vez liberado.
func (a *App) LockAfter(op, dest string) error {
	job := a.currentJob()
	if job == nil {
		return errors.New("No hay nada seleccionado")
	}
	switch op {
	case "delete":
		err := lock.Recycle(job.Paths)
		if errors.Is(err, lock.ErrNoRecycleBin) {
			return errors.New("Esta unidad no tiene papelera: bórralo desde el Explorador si estás seguro")
		}
		return err
	case "move":
		return lock.Move(job.Paths, dest)
	case "eject":
		if d := jobDrive(job); d != "" {
			return lock.Eject(d)
		}
		return errors.New("No es una unidad")
	}
	return errors.New("Acción desconocida")
}

var thumbCache sync.Map

// Thumb devuelve la miniatura (o el icono) del archivo como data URL.
func (a *App) Thumb(path string, size int) string {
	if size <= 0 || size > 512 {
		size = 96
	}
	b, err := shellx.Thumbnail(path, size)
	if err != nil || len(b) == 0 {
		return ""
	}
	return "data:image/png;base64," + base64.StdEncoding.EncodeToString(b)
}
