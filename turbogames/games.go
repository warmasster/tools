package main

import (
	"os"
	"slices"
	"sort"
	"strings"
	"time"

	"golang.org/x/sys/windows"

	"turbogames/internal/steam"
)

// GamePlayer es una cuenta que ha jugado a un juego en este PC.
type GamePlayer struct {
	Key        string `json:"key"` // cuenta en TurboGAMES ("" si no la tenemos)
	Name       string `json:"name"`
	Persona    string `json:"persona"`
	SteamID    string `json:"steamId"`
	Minutes    int64  `json:"minutes"`
	Minutes2w  int64  `json:"minutes2w"`
	LastPlayed int64  `json:"lastPlayed"`
}

// Game es un juego de la biblioteca.
type Game struct {
	AppID       uint32       `json:"appid"`
	Name        string       `json:"name"`
	Type        string       `json:"type"`
	Installed   bool         `json:"installed"`
	State       string       `json:"state"` // instalado: ok, update, updating, incomplete, missing; si no: away (está en un disco que no está conectado)
	Dir         string       `json:"dir"`
	Library     string       `json:"library"`
	Size        int64        `json:"size"`
	Updated     int64        `json:"updated"`
	LastPlayed  int64        `json:"lastPlayed"`
	Minutes     int64        `json:"minutes"`
	Owner       string       `json:"owner"` // SteamID64 de quien lo instaló
	OwnerKey    string       `json:"ownerKey"`
	Players     []GamePlayer `json:"players"`
	InLibrary   []string     `json:"inLibrary"` // SteamID64 de las cuentas que lo tienen en su biblioteca sin haberlo jugado aquí
	Running     bool         `json:"running"`
	Released    int64        `json:"released"`
	Minutes2w   int64        `json:"minutes2w"`   // jugado en las últimas dos semanas
	Tags        []string     `json:"tags"`        // etiquetas puestas en TurboGAMES
	Collections []string     `json:"collections"` // colecciones de la biblioteca de Steam
	Workshop    bool         `json:"workshop"`    // tiene Workshop
	Mods        int          `json:"mods"`        // mods del Workshop en este PC
	ModsSize    int64        `json:"modsSize"`
	Account     string       `json:"account"`    // con qué cuenta se abre siempre («» = la que toque)
	PrevPlayed  int64        `json:"prevPlayed"` // la partida anterior a la última
}

// LibraryInfo es una carpeta de juegos con el espacio de su disco.
type LibraryInfo struct {
	Path  string `json:"path"`
	Label string `json:"label"`
	Games int    `json:"games"`
	Size  int64  `json:"size"`
	Free  int64  `json:"free"`
	Total int64  `json:"total"`
}

// GamesData es la biblioteca entera.
type GamesData struct {
	Games     []Game        `json:"games"`
	Libraries []LibraryInfo `json:"libraries"`
}

// Bits de StateFlags de los appmanifest (EAppState de Steam).
const (
	stUpdateRequired = 2
	stFullyInstalled = 4
	stFilesMissing   = 32
	stFilesCorrupt   = 128
	stUpdateRunning  = 256
	stUpdatePaused   = 512
	stUpdateStarted  = 1024
	stUninstalling   = 2048
	stValidating     = 131072
	stDownloading    = 1048576
)

// installState dice en qué estado está un juego instalado:
// ok, update (necesita actualizarse), updating (se está descargando o
// verificando), incomplete (instalación sin terminar o con archivos dañados) o
// missing (Steam lo da por instalado pero su carpeta no está).
func installState(ia steam.InstalledApp) string {
	f := ia.StateFlags
	switch {
	case f&stUninstalling != 0:
		return "incomplete"
	case f&(stUpdateRunning|stUpdateStarted|stDownloading|stValidating) != 0:
		return "updating"
	case ia.InstallDir != "" && !dirExists(ia.InstallDir):
		return "missing"
	case f&(stFilesMissing|stFilesCorrupt) != 0 || (f != 0 && f&stFullyInstalled == 0):
		return "incomplete"
	case f&(stUpdateRequired|stUpdatePaused) != 0:
		return "update"
	}
	return "ok"
}

func dirExists(p string) bool {
	st, err := os.Stat(p)
	return err == nil && st.IsDir()
}

// Games junta los juegos instalados y los que ha jugado cada cuenta.
func (a *App) Games() (GamesData, error) {
	var d GamesData
	d.Games, d.Libraries = []Game{}, []LibraryInfo{}
	in := a.steam()
	if in == nil {
		return d, steam.ErrNotFound
	}
	meta := in.AppInfo()
	st := in.ReadStatus()

	// cuentas conocidas por su ID de 32 bits
	type who struct{ key, name, persona, steamID string }
	people := map[uint32]who{}
	if users, err := in.LoginUsers(); err == nil {
		for _, u := range users {
			people[steam.AccountID(u.SteamID)] = who{keyOf(u.AccountName), u.AccountName, u.PersonaName, u.SteamID}
		}
	}
	for k, m := range a.metas.all() {
		id := steam.AccountID(m.SteamID)
		if id == 0 {
			continue
		}
		if _, ok := people[id]; !ok {
			people[id] = who{k, m.Name, m.Persona, m.SteamID}
		}
	}
	for _, id := range in.UserDirs() {
		if _, ok := people[id]; !ok {
			people[id] = who{persona: in.UserPersona(id), steamID: steam.SteamID64(id)}
		}
	}

	games := map[uint32]*Game{}
	get := func(id uint32) *Game {
		g := games[id]
		if g == nil {
			m := meta[id]
			g = &Game{AppID: id, Name: m.Name, Type: m.Type, Released: m.Released, Workshop: m.Workshop, Players: []GamePlayer{}, InLibrary: []string{}, Tags: []string{}, Collections: []string{}}
			games[id] = g
		}
		return g
	}

	// los que están en una carpeta de Steam de un disco que ahora no está
	for _, l := range in.AwayLibraries() {
		for _, id := range l.Apps {
			if m, known := meta[id]; known && isPlayable(m.Type) && !isPseudoApp(id) {
				g := get(id)
				g.State, g.Library = "away", l.Path
			}
		}
	}

	libs := map[string]*LibraryInfo{}
	for _, l := range in.Libraries() {
		li := &LibraryInfo{Path: l.Path, Label: l.Label}
		if p, err := windows.UTF16PtrFromString(l.Path); err == nil {
			var free, total, totalFree uint64
			if windows.GetDiskFreeSpaceEx(p, &free, &total, &totalFree) == nil {
				li.Free, li.Total = int64(free), int64(total)
			}
		}
		libs[strings.ToLower(l.Path)] = li
		d.Libraries = append(d.Libraries, *li)
	}

	for _, ia := range in.Installed() {
		m, known := meta[ia.AppID]
		if known && (m.Type == "tool" || m.Type == "config") {
			continue // redistribuibles, Proton, configuraciones…
		}
		g := get(ia.AppID)
		if g.Name == "" {
			g.Name = ia.Name
		}
		g.Installed, g.Dir, g.Library, g.Size, g.Updated = true, ia.InstallDir, ia.Library, ia.SizeOnDisk, ia.LastUpdated
		g.State = installState(ia)
		g.LastPlayed = max(g.LastPlayed, ia.LastPlayed)
		g.Owner = ia.LastOwner
		if w, ok := people[steam.AccountID(ia.LastOwner)]; ok {
			g.OwnerKey = w.key
		}
		if li := libs[strings.ToLower(ia.Library)]; li != nil {
			li.Games++
			li.Size += ia.SizeOnDisk
		}
	}

	for id, w := range people {
		played := a.userApps(in, id)
		for appid, ua := range played {
			m, known := meta[appid]
			if !known || !isPlayable(m.Type) || isPseudoApp(appid) {
				continue // sin nombre o que no es un juego (configuraciones, herramientas)
			}
			g := get(appid)
			// Steam solo pone al día las horas de las dos últimas semanas cuando se
			// juega: si la última partida es más antigua, ya son 0
			m2w := ua.Minutes2w
			if ua.LastPlayed > 0 && time.Since(time.Unix(ua.LastPlayed, 0)) > 14*24*time.Hour {
				m2w = 0
			}
			g.Players = append(g.Players, GamePlayer{Key: w.key, Name: w.name, Persona: w.persona, SteamID: w.steamID, Minutes: ua.Minutes, Minutes2w: m2w, LastPlayed: ua.LastPlayed})
			g.Minutes += ua.Minutes
			g.Minutes2w += m2w
			g.LastPlayed = max(g.LastPlayed, ua.LastPlayed)
		}
		// sus colecciones de la biblioteca de Steam
		for name, apps := range in.UserCollections(id) {
			for _, appid := range apps {
				if _, ok := meta[appid]; !ok {
					continue
				}
				if g := games[appid]; g != nil || isPlayable(meta[appid].Type) {
					g = get(appid)
					if !slices.Contains(g.Collections, name) {
						g.Collections = append(g.Collections, name)
					}
				}
			}
		}
		// los que tiene en su biblioteca sin haberlos jugado aquí (recién comprados…)
		for _, appid := range in.UserLibraryApps(id) {
			m, known := meta[appid]
			if _, ok := played[appid]; ok || !known || !isPlayable(m.Type) || isPseudoApp(appid) || w.steamID == "" {
				continue
			}
			g := get(appid)
			g.InLibrary = append(g.InLibrary, w.steamID)
		}
	}

	ws := in.Workshop()
	last := map[uint32]int64{}
	for _, g := range games {
		last[g.AppID] = g.LastPlayed
	}
	prev := map[uint32]int64{}
	if a.prefs != nil {
		prev = a.prefs.played(last)
	}
	for _, g := range games {
		if g.Name == "" {
			continue
		}
		g.Tags = a.gmeta.tags(g.AppID)
		g.Account, g.PrevPlayed = a.prefs.account(g.AppID), prev[g.AppID]
		sort.Strings(g.Collections)
		if w := ws[g.AppID]; w != nil {
			g.Mods, g.ModsSize = len(w.Items), w.Size
			g.Workshop = true
		}
		g.Running = st.RunningApp != 0 && st.RunningApp == g.AppID
		sort.Slice(g.Players, func(i, j int) bool {
			if g.Players[i].LastPlayed != g.Players[j].LastPlayed {
				return g.Players[i].LastPlayed > g.Players[j].LastPlayed
			}
			return g.Players[i].Minutes > g.Players[j].Minutes
		})
		sort.Strings(g.InLibrary)
		d.Games = append(d.Games, *g)
	}
	sort.Slice(d.Games, func(i, j int) bool {
		if d.Games[i].LastPlayed != d.Games[j].LastPlayed {
			return d.Games[i].LastPlayed > d.Games[j].LastPlayed
		}
		return strings.ToLower(d.Games[i].Name) < strings.ToLower(d.Games[j].Name)
	})
	for i := range d.Libraries {
		if li := libs[strings.ToLower(d.Libraries[i].Path)]; li != nil {
			d.Libraries[i] = *li
		}
	}
	a.rememberGames(d)
	return d, nil
}
