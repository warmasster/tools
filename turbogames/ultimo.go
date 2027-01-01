package main

import (
	"bytes"
	"encoding/json"
	"path/filepath"
	"strings"
	"sync"
)

// lastSeen guarda en cache\ultimo.json las cuentas y los juegos tal como se vieron la
// última vez. Al abrir se enseña eso al momento, y lo de verdad (que obliga a leer los
// archivos de Steam, a veces cientos de MB) se lee por detrás y lo sustituye.
type lastSeen struct {
	mu   sync.Mutex
	path string
	raw  []byte // lo que hay en el disco, para no escribir lo mismo otra vez
	data lastData
}

type lastData struct {
	SteamDir string     `json:"steamDir"`
	Accounts []Account  `json:"accounts"`
	Games    *GamesData `json:"games,omitempty"`
}

func loadLastSeen(path string) *lastSeen {
	l := &lastSeen{path: path}
	if leeCache(path, &l.data) != nil {
		l.data = lastData{}
	}
	return l
}

func newLastSeen() *lastSeen { return loadLastSeen(filepath.Join(dataDir(), "cache", "ultimo.json")) }

// put cambia lo guardado y lo escribe si es distinto. Si no se puede, no pasa nada: la
// próxima vez se tardará un poco más en abrir.
func (l *lastSeen) put(dir string, fn func(d *lastData)) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if !strings.EqualFold(l.data.SteamDir, dir) {
		l.data = lastData{SteamDir: dir}
	}
	fn(&l.data)
	b, err := json.Marshal(l.data)
	if err != nil || bytes.Equal(b, l.raw) {
		return
	}
	if escribeSeguro(l.path, b) == nil {
		l.raw = b
	}
}

func (l *lastSeen) get(dir string) (lastData, bool) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if len(l.data.Accounts) == 0 || !strings.EqualFold(l.data.SteamDir, dir) {
		return lastData{}, false
	}
	d := lastData{SteamDir: l.data.SteamDir, Accounts: append([]Account{}, l.data.Accounts...)}
	if g := l.data.Games; g != nil {
		c := GamesData{Games: append([]Game{}, g.Games...), Libraries: append([]LibraryInfo{}, g.Libraries...)}
		d.Games = &c
	}
	return d, true
}

func (a *App) rememberAccounts(list []Account) {
	in := a.steam()
	if in == nil || a.last == nil {
		return
	}
	keep := make([]Account, len(list))
	for i, acc := range list {
		// el apodo, las notas y las etiquetas ya están en cuentas.json: no se repiten aquí
		acc.Alias, acc.Notes, acc.Tags, acc.Active = "", "", nil, false
		keep[i] = acc
	}
	a.last.put(in.Dir, func(d *lastData) { d.Accounts = keep })
}

func (a *App) rememberGames(g GamesData) {
	if in := a.steam(); in != nil && a.last != nil {
		a.last.put(in.Dir, func(d *lastData) { d.Games = &g })
	}
}

// lastTime es lo de la última vez, con lo que se sabe seguro ahora (qué cuenta está
// abierta, los apodos, las etiquetas…). ok es false si no hay nada guardado.
func (a *App) lastTime(st SteamState) (accs []Account, games *GamesData, ok bool) {
	in := a.steam()
	if in == nil || a.last == nil {
		return nil, nil, false
	}
	d, ok := a.last.get(in.Dir)
	if !ok {
		return nil, nil, false
	}
	metas := a.metas.all()
	accs = []Account{}
	seen := map[string]bool{}
	for _, acc := range d.Accounts {
		m, known := metas[acc.Key]
		if !known {
			continue // se olvidó
		}
		seen[acc.Key] = true
		applyMeta(&acc, m)
		acc.LastUsed = max(acc.LastUsed, m.LastUsed)
		acc.AutoLogin = strings.EqualFold(st.AutoLogin, acc.Name)
		acc.Active = st.Running && st.ActiveID != "" && acc.SteamID == st.ActiveID
		if acc.Tags == nil {
			acc.Tags = []string{}
		}
		accs = append(accs, acc)
	}
	for k, m := range metas {
		if !seen[k] {
			acc := Account{Key: k, Name: m.Name, SteamID: m.SteamID, Persona: m.Persona, LastUsed: m.LastUsed}
			applyMeta(&acc, m)
			if acc.Tags == nil {
				acc.Tags = []string{}
			}
			accs = append(accs, acc)
		}
	}
	if d.Games != nil {
		for i := range d.Games.Games {
			g := &d.Games.Games[i]
			g.Tags = a.gmeta.tags(g.AppID)
			g.Account = a.prefs.account(g.AppID)
			g.Running = st.RunningApp != 0 && st.RunningApp == g.AppID
			g.Players, g.InLibrary, g.Collections = orEmpty(g.Players), orEmpty(g.InLibrary), orEmpty(g.Collections)
		}
	}
	a.orderAccounts(accs)
	return accs, d.Games, true
}

func orEmpty[T any](s []T) []T {
	if s == nil {
		return []T{}
	}
	return s
}
