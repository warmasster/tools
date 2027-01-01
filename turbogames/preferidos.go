package main

import (
	"errors"
	"path/filepath"
	"slices"
	"strconv"
	"sync"
)

// prefStore guarda en preferidos.json con qué cuenta se abre cada juego, el orden en que
// has puesto las cuentas y las últimas partidas de cada juego. Va en un archivo aparte de
// los de siempre: una versión anterior, que no sabe nada de esto, no lo borra al guardar.
type prefStore struct {
	mu   sync.Mutex
	path string
	prefData
}

type prefData struct {
	Accounts map[string]string  `json:"cuentaDeJuego"` // juego → cuenta (clave)
	Order    []string           `json:"orden"`         // cuentas, en el orden que has puesto a mano
	Played   map[string][]int64 `json:"partidas"`      // juego → cuándo se jugó (lo más nuevo, primero)
}

func loadPrefStore(path string) *prefStore {
	s := &prefStore{path: path}
	_ = loadJSON(path, &s.prefData)
	if s.Accounts == nil {
		s.Accounts = map[string]string{}
	}
	if s.Played == nil {
		s.Played = map[string][]int64{}
	}
	return s
}

func newPrefStore() *prefStore { return loadPrefStore(filepath.Join(dataDir(), "preferidos.json")) }

func (s *prefStore) saveLocked() error { return saveJSON(s.path, &s.prefData) }

func appKey(appid uint32) string { return strconv.FormatUint(uint64(appid), 10) }

// account dice con qué cuenta se abre ese juego ("" = la que toque).
func (s *prefStore) account(appid uint32) string {
	if s == nil {
		return ""
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.Accounts[appKey(appid)]
}

// SetGameAccount apunta con qué cuenta se abre un juego ("" para que elija TurboGAMES).
func (a *App) SetGameAccount(appid uint32, key string) error {
	if appid == 0 {
		return errors.New("falta el juego")
	}
	s := a.prefs
	s.mu.Lock()
	defer s.mu.Unlock()
	if key = keyOf(key); key == "" {
		delete(s.Accounts, appKey(appid))
	} else {
		s.Accounts[appKey(appid)] = key
	}
	return s.saveLocked()
}

// SetAccountOrder guarda el orden de las cuentas («A mi gusto»).
func (a *App) SetAccountOrder(keys []string) error {
	s := a.prefs
	s.mu.Lock()
	defer s.mu.Unlock()
	s.Order = s.Order[:0]
	for _, k := range keys {
		if k = keyOf(k); k != "" && !slices.Contains(s.Order, k) {
			s.Order = append(s.Order, k)
		}
	}
	return s.saveLocked()
}

// orderAccounts pone a cada cuenta su sitio en el orden a mano; las que no tienen, detrás.
func (a *App) orderAccounts(list []Account) {
	if a.prefs == nil {
		return
	}
	a.prefs.mu.Lock()
	defer a.prefs.mu.Unlock()
	for i := range list {
		if n := slices.Index(a.prefs.Order, list[i].Key); n >= 0 {
			list[i].Order = n + 1
		} else {
			list[i].Order = len(a.prefs.Order) + 1
		}
	}
}

// Dos veces del mismo juego con menos de esto entre medias son la misma tarde.
const samePlay = 6 * 3600

// played apunta la última partida de cada juego y devuelve la anterior: si ayer iba y
// acabas de abrirlo y no va, lo que interesa es qué ha cambiado desde ayer, no desde ahora.
func (s *prefStore) played(last map[uint32]int64) map[uint32]int64 {
	s.mu.Lock()
	defer s.mu.Unlock()
	prev, changed := map[uint32]int64{}, false
	for id, t := range last {
		if t <= 0 {
			continue
		}
		k := appKey(id)
		h := s.Played[k]
		if len(h) == 0 || t > h[0] {
			if len(h) > 0 && t-h[0] < samePlay {
				h[0] = t // la misma tarde
			} else {
				h = append([]int64{t}, h...)
			}
			s.Played[k], changed = h[:min(len(h), 3)], true
		}
		if h = s.Played[k]; len(h) > 1 {
			prev[id] = h[1]
		}
	}
	if changed {
		_ = guardaOAvisa(s.path, &s.prefData)
	}
	return prev
}
