package main

import (
	"sort"
	"strings"
	"time"
)

// «Necesito espacio»: todo lo que se puede quitar, junto y en el orden en que conviene. Lo que se
// vuelve a crear solo va señalado como seguro; lo demás se propone, con su motivo, y decide
// quien lo usa. Las copias repetidas las busca aparte la ventana, porque tardan.

type SpaceGroup struct {
	ID        string `json:"id"`
	Kind      string `json:"kind"` // "limpieza" (un grupo de Limpieza), "papelera" o "sueltos"
	Title     string `json:"title"`
	Why       string `json:"why"`
	Icon      string `json:"icon"`
	Safe      bool   `json:"safe"`
	Permanent bool   `json:"permanent"` // se borra ya; si no, va a la papelera
	Size      int64  `json:"size"`
	Count     int    `json:"count"`
	When      int64  `json:"when,omitempty"`
	Items     []Item `json:"items"` // lo que se puede poner y quitar uno a uno
	ItemsMore int    `json:"itemsMore,omitempty"`
}

type SpacePlan struct {
	Drive  string       `json:"drive"`
	Free   int64        `json:"free"`
	Total  int64        `json:"total"`
	Groups []SpaceGroup `json:"groups"`
}

const (
	oldFileMin  = 100 << 20
	oldFileDays = 365
	oldFileMax  = 200
)

func (a *App) SpacePlan() (*SpacePlan, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.tree == nil {
		return nil, errNoScan
	}
	vol := volumeOf(a.tree.RootPath)
	p := &SpacePlan{Drive: strings.TrimRight(vol, `\`), Groups: []SpaceGroup{}}
	p.Total, p.Free = diskSpace(vol)
	taken := map[int32]bool{}
	for _, c := range a.candidates() {
		g := SpaceGroup{ID: c.ID, Kind: "limpieza", Title: c.Title, Why: c.Desc, Icon: c.Icon, Safe: c.Level == "seguro",
			Permanent: c.Permanent, Size: c.Size, Count: c.Count, When: c.When, Items: []Item{}, ItemsMore: c.ItemsMore}
		switch c.Level {
		case "info":
			continue
		case "papelera":
			g.Kind = "papelera"
		case "revisar":
			g.Items = append(g.Items, c.Items...)
		}
		for _, id := range c.targets {
			taken[id] = true
		}
		p.Groups = append(p.Groups, g)
	}
	if old := a.oldFiles(taken); len(old) > 0 {
		g := SpaceGroup{ID: "olvidados", Kind: "sueltos", Title: "Archivos grandes sin cambios desde hace más de un año", Icon: "history",
			Why: "Vídeos, comprimidos y documentos tuyos de más de 100 MB. Que no hayan cambiado no quiere decir que no los uses: elige tú.", Items: old, Count: len(old)}
		for i := range old {
			g.Size += old[i].Size
		}
		p.Groups = append(p.Groups, g)
	}
	return p, nil
}

// Carpetas donde un archivo grande y viejo es de un programa o de un juego, no algo olvidado.
var gameDirs = map[string]bool{"steamapps": true, "xboxgames": true, "epic games": true, "gog games": true, "riot games": true, "ubisoft game launcher": true, "ea games": true, "origin games": true, "battle.net": true}

// holdsProgram dice si en la carpeta hay un programa: sus piezas, o un .exe con archivos de los
// que acompañan a un programa. Unos instaladores entre fotos y documentos no lo son.
func holdsProgram(t *Tree, dir int32) bool {
	exe, parts := false, false
	t.children(dir, func(c int32) {
		n := &t.Nodes[c]
		if n.dir() {
			return
		}
		switch e := t.exts[n.Ext]; {
		case e == "dll":
			exe, parts = true, true
		case e == "exe":
			exe = true
		case e == "ini", e == "cfg", e == "dat", e == "config", categoryOf(e) == 4, categoryOf(e) == 8:
			parts = parts || n.Flags&(fHidden|fSystem) == 0 // el desktop.ini de Windows no cuenta
		}
	})
	return exe && parts
}

// oldFiles busca lo grande del usuario que lleva mucho sin cambiar. Solo mira archivos que suelen
// ser suyos (vídeos, fotos, música, comprimidos, documentos y modelos) y se salta las carpetas de
// Windows, las de programas y juegos, y las que llevan dentro un programa.
func (a *App) oldFiles(taken map[int32]bool) []Item {
	t, m := a.tree, a.measureFn()
	before := time.Now().Unix() - oldFileDays*86400
	rootPath := strings.ToLower(strings.TrimRight(t.RootPath, `\`))
	isDrive := len(rootPath) == 2
	mine := map[string]bool{}
	for _, f := range yourFolders() {
		mine[strings.ToLower(f.Path)] = true
	}
	if ofProgram(t, t.Root, rootPath+`\.`) {
		return nil
	}
	ofPrograms := map[string]bool{}
	for _, e := range programEnv {
		ofPrograms[env(e)] = true
	}
	h := &itemHeap{}
	type item struct {
		id   int32
		path string
	}
	stack := []item{{t.Root, rootPath}}
	for len(stack) > 0 {
		it := stack[len(stack)-1]
		stack = stack[:len(stack)-1]
		if !mine[it.path] && !(isDrive && it.id == t.Root) && holdsProgram(t, it.id) {
			continue
		}
		t.children(it.id, func(c int32) {
			n := &t.Nodes[c]
			if taken[c] || n.Flags&(fHidden|fSystem|fLink|fCloud|fHardLink) != 0 {
				return
			}
			if n.dir() {
				name := strings.ToLower(t.name(c))
				if n.Alloc < oldFileMin || dupeSkipAnywhere[name] || gameDirs[name] || isDrive && it.id == t.Root && dupeSkipAtRoot[name] {
					return
				}
				if path := it.path + `\` + name; !ofPrograms[path] {
					stack = append(stack, item{c, path})
				}
				return
			}
			if n.Alloc < oldFileMin || n.MTime == 0 || int64(n.MTime) > before {
				return
			}
			switch categoryOf(t.exts[n.Ext]) {
			case 1, 2, 3, 5, 7, 9:
				h.offer(c, m(n), oldFileMax)
			}
		})
	}
	out := make([]Item, 0, h.Len())
	for _, id := range h.ids {
		it := makeItem(t, id, m)
		it.Path = t.pathOf(id)
		out = append(out, it)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Size > out[j].Size })
	return out
}
