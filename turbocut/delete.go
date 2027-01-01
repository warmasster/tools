package main

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"sync"
	"time"
)

type Failure struct {
	Path   string   `json:"path"`
	Reason string   `json:"reason"`
	Apps   []string `json:"apps,omitempty"`
}

type DeleteResult struct {
	Freed     int64     `json:"freed"`     // espacio que ha quedado libre
	Binned    int64     `json:"binned"`    // lo que está en la papelera: sigue ocupado hasta vaciarla
	Linked    int       `json:"linked"`    // archivos que siguen en el disco con otro nombre (enlaces duros)
	Cancelled bool      `json:"cancelled"` // se dijo que no en el aviso de Windows
	Deleted   int       `json:"deleted"`
	Kept      int       `json:"kept"` // elementos que se han dejado (en uso, sin permiso, recientes…)
	Failed    []Failure `json:"failed"`
	Removed   []int32   `json:"removed"`        // elementos que ya no existen
	Undo      *UndoInfo `json:"undo,omitempty"` // lo que se puede devolver de la papelera
	Info      ScanInfo  `json:"info"`
}

// Delete borra elementos del escaneo: a la papelera o para siempre.
func (a *App) Delete(ids []int32, permanent bool) (*DeleteResult, error) {
	a.opMu.Lock()
	defer a.opMu.Unlock()
	a.mu.RLock()
	if a.tree == nil {
		a.mu.RUnlock()
		return nil, errNoScan
	}
	// Lo que ya no está en el análisis no se puede borrar: se dice, no se calla.
	missing := []Failure{}
	for _, id := range ids {
		if id >= 0 && int(id) < len(a.tree.Nodes) && !a.tree.alive(id) {
			missing = append(missing, Failure{Path: a.tree.pathOf(id), Reason: "No se ha borrado: el análisis ha cambiado. Búscalo otra vez en la lista"})
		}
	}
	ids = a.topmost(ids)
	info := a.info
	a.mu.RUnlock()
	if len(ids) == 0 {
		if len(missing) > 0 {
			return &DeleteResult{Failed: missing, Removed: []int32{}, Info: info}, nil
		}
		return nil, errors.New("No hay nada seleccionado")
	}
	res, err := a.deleteIDs(ids, permanent, true)
	if err == nil {
		res.Failed = append(res.Failed, missing...)
	}
	return res, err
}

type BinInfo struct {
	Drive string `json:"drive"`
	Size  int64  `json:"size"`
	Items int64  `json:"items"`
	When  int64  `json:"when,omitempty"` // cuándo se tiró lo más reciente
}

// Bin dice qué hay en la papelera de la unidad que se está mirando.
func (a *App) Bin() (*BinInfo, error) {
	a.mu.RLock()
	defer a.mu.RUnlock()
	if a.tree == nil {
		return nil, errNoScan
	}
	return binInfo(volumeOf(a.tree.RootPath)), nil
}

func binInfo(vol string) *BinInfo {
	b := &BinInfo{Drive: vol}
	b.Size, b.Items = papeleraMide(vol)
	if b.Items > 0 {
		_, b.When = listBin(papeleraCarpeta(vol))
	}
	return b
}

// EmptyBin vacía la papelera de la unidad que se está mirando.
func (a *App) EmptyBin() (*DeleteResult, error) {
	a.opMu.Lock()
	defer a.opMu.Unlock()
	b, err := a.Bin()
	if err != nil {
		return nil, err
	}
	res := &DeleteResult{Failed: []Failure{}, Removed: []int32{}}
	a.emptyBin(b.Drive, b.Size, res)
	emite(a.ctx, "busy", "")
	a.mu.Lock()
	defer a.mu.Unlock()
	a.afterChange()
	res.Info = a.info
	return res, nil
}

// emptyBin vacía la papelera de una unidad y vuelve a leer su carpeta, si está en el análisis.
func (a *App) emptyBin(root string, size int64, res *DeleteResult) {
	emite(a.ctx, "busy", "Vaciando la papelera…")
	if err := papeleraVacia(root); err != nil {
		res.Failed = append(res.Failed, Failure{Path: root + "$Recycle.Bin", Reason: "No se pudo vaciar la papelera"})
		return
	}
	res.Freed += size
	res.Deleted++
	a.mu.Lock()
	defer a.mu.Unlock()
	if id := a.tree.findPathIn(root, "$Recycle.Bin"); id != none {
		refreshSubtree(a.tree, id)
	}
}

// Clean borra los grupos de limpieza elegidos, menos lo que se haya quitado a mano de la lista.
func (a *App) Clean(groups []string, skip []int32) (*DeleteResult, error) {
	return a.MakeRoom(groups, skip, nil, nil)
}

// MakeRoom es Clean y, además, manda a la papelera los elementos de ids («Necesito espacio»). En same
// va cada grupo de archivos idénticos del que se ha elegido alguno: de cada uno se queda siempre uno.
func (a *App) MakeRoom(groups []string, skip, ids []int32, same [][]int32) (*DeleteResult, error) {
	a.opMu.Lock()
	defer a.opMu.Unlock()
	a.mu.Lock()
	if a.tree == nil {
		a.mu.Unlock()
		return nil, errNoScan
	}
	want := map[string]bool{}
	for _, g := range groups {
		want[g] = true
	}
	out := map[int32]bool{}
	for _, id := range skip {
		out[id] = true
	}
	var perm, bin []int32
	var bins []string
	var binSize int64
	minAge := map[int32]time.Duration{}
	for _, c := range a.candidates() {
		if !want[c.ID] {
			continue
		}
		for _, id := range c.targets {
			switch {
			case out[id]:
			case c.Permanent:
				perm = append(perm, id)
				minAge[id] = max(minAge[id], c.minAge)
			default:
				bin = append(bin, id)
			}
		}
		if c.special == "papelera" {
			bins = append(bins, c.roots...)
			binSize += c.Size
		}
	}
	ids = a.keepOne(same, slices.Concat(perm, bin), ids)
	perm, bin = a.topmost(perm), a.topmost(append(bin, ids...))
	paths := make([]string, len(perm))
	for i, id := range perm {
		paths[i] = a.tree.pathOf(id)
	}
	a.mu.Unlock()

	total := &DeleteResult{Failed: []Failure{}, Removed: []int32{}}
	// El análisis puede ser de hace horas: lo que se borra para siempre se vuelve a mirar
	// justo antes, y lo que se ha tocado hace poco se deja.
	old := perm[:0]
	for i, id := range perm {
		if age := minAge[id]; age > 0 && touchedSince(paths[i], time.Now().Add(-age)) {
			total.Kept++
			continue
		}
		old = append(old, id)
	}
	perm = old
	for _, root := range bins {
		a.emptyBin(root, binSize, total)
	}
	for _, part := range []struct {
		ids  []int32
		perm bool
	}{{perm, true}, {bin, false}} {
		a.mu.RLock()
		part.ids = a.topmost(part.ids) // lo que iba dentro de algo ya borrado no se vuelve a pedir
		a.mu.RUnlock()
		if len(part.ids) == 0 {
			continue
		}
		r, err := a.deleteIDs(part.ids, part.perm, false)
		if err != nil {
			return nil, err
		}
		if r.Undo != nil {
			total.Undo = r.Undo
		}
		total.Freed += r.Freed
		total.Binned += r.Binned
		total.Linked += r.Linked
		total.Cancelled = total.Cancelled || r.Cancelled
		total.Deleted += r.Deleted
		total.Kept += r.Kept
		total.Failed = append(total.Failed, r.Failed...)
		total.Removed = append(total.Removed, r.Removed...)
	}
	emite(a.ctx, "busy", "")
	a.mu.Lock()
	a.afterChange()
	total.Info = a.info
	a.mu.Unlock()
	return total, nil
}

// keepOne saca de ids una copia de cada archivo repetido del que no fuera a quedar ninguna: porque
// la que iba a quedarse está dentro de otra cosa que se borra (fixed o una carpeta de ids), o porque
// ya no está en el disco (con a.mu cogido).
func (a *App) keepOne(same [][]int32, fixed, ids []int32) []int32 {
	t := a.tree
	going, mine := map[int32]bool{}, map[int32]bool{}
	for _, id := range fixed {
		going[id] = true
	}
	for _, id := range ids {
		mine[id] = !going[id]
	}
	goes := func(id int32) bool { // se borra él o una carpeta de las de encima
		for p := id; p != none && p != t.Root; p = t.Nodes[p].Parent {
			if going[p] || mine[p] {
				return true
			}
		}
		return false
	}
	for _, g := range same {
		left, save := false, none
		for _, id := range g {
			if !t.alive(id) {
				continue
			}
			if !goes(id) {
				st, err := os.Lstat(longPath(t.pathOf(id)))
				left = left || err == nil && st.Size() == t.Nodes[id].Size
			} else if save == none && mine[id] && !goes(t.Nodes[id].Parent) {
				save = id
			}
		}
		if !left && save != none {
			mine[save] = false
		}
	}
	return slices.DeleteFunc(slices.Clone(ids), func(id int32) bool { return !mine[id] && !going[id] })
}

// topmost quita los elementos que ya están dentro de otro elegido (con a.mu cogido).
func (a *App) topmost(ids []int32) []int32 {
	t := a.tree
	set := map[int32]bool{}
	for _, id := range ids {
		if t.alive(id) && id != t.Root {
			set[id] = true
		}
	}
	var out []int32
	for id := range set {
		inside := false
		for p := t.Nodes[id].Parent; p != none; p = t.Nodes[p].Parent {
			if set[p] {
				inside = true
				break
			}
			if p == t.Root {
				break
			}
		}
		if !inside {
			out = append(out, id)
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i] < out[j] })
	return out
}

func (a *App) deleteIDs(ids []int32, permanent, detail bool) (*DeleteResult, error) {
	a.mu.RLock()
	t := a.tree
	m := a.measureFn()
	paths := make([]string, len(ids))
	files := make([]bool, len(ids))
	known := make([]bool, len(ids)) // el análisis ya sabe que tiene más nombres y lleva la cuenta
	vol := volumeOf(t.RootPath)
	for i, id := range ids {
		paths[i] = t.pathOf(id)
		files[i] = !t.Nodes[id].dir()
		known[i] = t.linked[id]
	}
	a.mu.RUnlock()

	// Un archivo con más nombres (enlace duro) sigue ocupando lo mismo mientras quede alguno.
	links := make([]int, len(ids))
	for i := range ids {
		if files[i] {
			links[i] = fileLinks(paths[i])
		}
	}
	var binErr error
	var binSize, binItems int64
	var track *binTrack
	if permanent {
		emite(a.ctx, "busy", "Borrando…")
		removeAllParallel(paths)
	} else {
		emite(a.ctx, "busy", "Enviando a la papelera…")
		binSize, binItems = papeleraMide(vol)
		track = trackBin(vol, paths)
		// Aunque falle o se cancele en el aviso de Windows, abajo se mira qué llegó a borrarse.
		here := make([]string, 0, len(paths))
		for _, p := range paths {
			if exists(p) { // con una sola ruta que falte, Windows no tira ninguna
				here = append(here, p)
			}
		}
		if len(here) > 0 {
			binErr = papeleraEnvia(here)
		}
	}
	emite(a.ctx, "busy", "Actualizando…")
	defer emite(a.ctx, "busy", "")

	res := &DeleteResult{Failed: []Failure{}, Removed: []int32{}}
	res.Cancelled = errors.Is(binErr, errCancelled)
	a.mu.Lock()
	defer a.mu.Unlock()
	// Lo que se gana es lo que baja el total: si el archivo tiene otro nombre en el análisis,
	// pasa a contar en él y no baja nada.
	total := func() int64 { return m(&t.Nodes[t.Root]) }
	sizeBefore := t.Nodes[t.Root].Size
	var gone int64
	var thrown []int // los que ya no están en su sitio
	sizes := make([]int64, len(ids))
	for i, id := range ids {
		if !t.alive(id) {
			continue
		}
		before := total()
		if _, err := os.Lstat(longPath(paths[i])); errors.Is(err, fs.ErrNotExist) {
			sizes[i], thrown = m(&t.Nodes[id]), append(thrown, i)
			t.remove(id)
			res.Deleted++
			res.Removed = append(res.Removed, id)
			real := before - total()
			if links[i] > 1 && !known[i] {
				real = 0 // sus otros nombres están fuera de lo analizado
			}
			if links[i] > 1 && real == 0 {
				res.Linked++
			}
			gone += real
			continue
		}
		// Queda algo: se vuelve a leer para tener los tamaños reales.
		if t.Nodes[id].dir() {
			refreshSubtree(t, id)
		}
		gone += before - total()
		res.Kept++
		if detail && !res.Cancelled {
			f := Failure{Path: paths[i], Reason: "No se pudo borrar (en uso o sin permiso)"}
			if binErr != nil {
				f.Reason = binErr.Error()
			}
			f.Apps = lockingApps(remainingFiles(paths[i], 200))
			if len(f.Apps) > 0 {
				f.Reason = "Lo tiene abierto otro programa"
			}
			res.Failed = append(res.Failed, f)
		}
	}
	if permanent {
		res.Freed = gone
	} else {
		// Lo que no cabe en la papelera (o está en una unidad sin ella) Windows lo borra del
		// todo, después de preguntar: eso sí ha quedado libre.
		size, items := papeleraMide(vol)
		in, out := size-binSize, sizeBefore-t.Nodes[t.Root].Size
		switch {
		case items <= binItems:
			res.Freed = gone
		case in < out/10*9:
			res.Binned = int64(float64(gone) * float64(max(0, in)) / float64(out))
			res.Freed = gone - res.Binned
		default:
			res.Binned = gone
		}
		res.Undo = a.noteUndo(track.thrown(paths, thrown, sizes))
	}
	a.afterChange()
	res.Info = a.info
	return res, nil
}

// removeAllParallel borra para siempre varias rutas a la vez.
func removeAllParallel(paths []string) {
	ch := make(chan string)
	var wg sync.WaitGroup
	for w := 0; w < 8; w++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for p := range ch {
				if err := os.RemoveAll(p); err != nil {
					clearReadOnly(p)
					_ = os.RemoveAll(p)
				}
			}
		}()
	}
	for _, p := range paths {
		ch <- p
	}
	close(ch)
	wg.Wait()
}

func clearReadOnly(root string) {
	_ = filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
		if err == nil {
			if info, e := d.Info(); e == nil && info.Mode().Perm()&0o200 == 0 {
				_ = os.Chmod(p, 0o666)
			}
		}
		return nil
	})
}

// remainingFiles lista hasta max archivos que siguen dentro de una ruta.
func remainingFiles(root string, max int) []string {
	st, err := os.Lstat(root)
	if err != nil {
		return nil
	}
	if !st.IsDir() {
		return []string{root}
	}
	var out []string
	_ = filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return nil
		}
		if !d.IsDir() {
			out = append(out, p)
			if len(out) >= max {
				return filepath.SkipAll
			}
		}
		return nil
	})
	return out
}
