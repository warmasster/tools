package main

// A quién se le ha enviado cada cosa. Va en entregas.json, aparte de los envíos: una
// versión anterior que los vuelva a guardar no lo pierde. Se apunta lo que ha salido
// entero de este PC; si después se guardó bien o no, aquí no se puede saber.

import (
	"path/filepath"
	"sort"
	"sync"
	"time"
)

type Entrega struct {
	Name   string `json:"name"`
	Cuando int64  `json:"cuando"` // ms, la última vez
	Entero bool   `json:"entero"`
	N      int    `json:"n,omitempty"` // archivos sueltos enviados, si no fue entero
}

type EntregaStore struct {
	mu   sync.Mutex
	path string
	m    map[string]map[string]*Entrega // envío → persona
}

func newEntregaStore(dir string) *EntregaStore {
	s := &EntregaStore{path: filepath.Join(dir, "entregas.json"), m: map[string]map[string]*Entrega{}}
	var m map[string]map[string]*Entrega
	if loadJSON(s.path, &m) == nil && m != nil {
		s.m = m
	}
	return s
}

func (s *EntregaStore) Apunta(share, pid, name string, entero bool, n int) {
	if s == nil {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.m[share] == nil {
		s.m[share] = map[string]*Entrega{}
	}
	e := s.m[share][pid]
	if e == nil {
		e = &Entrega{}
		s.m[share][pid] = e
	}
	if name != "" {
		e.Name = name
	}
	e.Cuando = time.Now().UnixMilli()
	if entero && pid != "" {
		e.Entero = true
	} else {
		e.N += max(n, 1)
	}
	guardaOAvisa(s.path, s.m)
}

func (s *EntregaStore) De(share string) map[string]Entrega {
	out := map[string]Entrega{}
	if s == nil {
		return out
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	for pid, e := range s.m[share] {
		if e != nil {
			out[pid] = *e
		}
	}
	return out
}

func (s *EntregaStore) Borra(shares ...string) {
	if s == nil {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	hay := false
	for _, id := range shares {
		if _, ok := s.m[id]; ok {
			delete(s.m, id)
			hay = true
		}
	}
	if hay {
		guardaOAvisa(s.path, s.m)
	}
}

// EntregaView es una línea de «¿a quién le ha llegado?».
type EntregaView struct {
	PID   string `json:"pid"`
	Name  string `json:"name"`
	Color int    `json:"color"`
	State string `json:"state"` // enviado | parte | ahora | cortado | no
	Pct   int    `json:"pct"`
	N     int    `json:"n"`
	When  int64  `json:"when"`
}

type EntregasView struct {
	List []EntregaView `json:"list"`
	Sin  int           `json:"sin"` // descargas de las que no se sabe de quién eran
}

// GetDeliveries dice, persona a persona, cómo va un envío.
func (a *App) GetDeliveries(room, bundle string) EntregasView {
	out := EntregasView{List: []EntregaView{}}
	hechas := a.entregas.De(bundle)
	list, _, _ := a.tracker.Snapshot()
	enCurso := map[string]TransferView{}
	for _, t := range list {
		if t.ShareID == bundle && t.Dir == "out" && t.pid != "" && (t.Status == "active" || t.Status == "stalled") {
			if o, ya := enCurso[t.pid]; !ya || o.Status != "active" {
				enCurso[t.pid] = t
			}
		}
	}
	add := func(pid, name string, color int, dentro bool) {
		v := EntregaView{PID: pid, Name: name, Color: color, State: "no"}
		if e, ok := hechas[pid]; ok {
			v.When, v.N, v.State = e.Cuando, e.N, "parte"
			if e.Entero {
				v.State, v.N = "enviado", 0
			}
		}
		if t, ok := enCurso[pid]; ok && v.State != "enviado" {
			v.State = "ahora"
			if t.Status != "active" {
				v.State = "cortado"
			}
			if t.Total > 0 {
				v.Pct = int(min(99, t.Bytes*100/t.Total))
			}
		}
		if dentro || v.State != "no" {
			out.List = append(out.List, v)
		}
		delete(hechas, pid)
	}
	a.rooms.With(room, func(r *Room) bool {
		for _, m := range r.Members {
			add(m.PID, m.Name, m.Color, true)
		}
		return false
	})
	for _, e := range a.accesos.De(room).Fuera {
		add(e.PID, e.Name, e.Color, false)
	}
	resto := make([]string, 0, len(hechas))
	for pid := range hechas {
		if pid != "" {
			resto = append(resto, pid)
		}
	}
	sort.Strings(resto)
	for _, pid := range resto {
		add(pid, hechas[pid].Name, 0, false)
	}
	orden := map[string]int{"ahora": 0, "cortado": 1, "enviado": 2, "parte": 3, "no": 4}
	sort.SliceStable(out.List, func(i, j int) bool { return orden[out.List[i].State] < orden[out.List[j].State] })
	if sh := a.shares.Get(bundle); sh != nil {
		sabidas := 0
		for _, v := range out.List {
			if v.State == "enviado" || v.State == "parte" {
				sabidas++
			}
		}
		if sabidas == 0 {
			out.Sin = sh.Downloads
		} else if _, ok := hechas[""]; ok {
			out.Sin = hechas[""].N
		}
	}
	return out
}
