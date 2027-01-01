package main

import (
	"bufio"
	"bytes"
	"compress/gzip"
	"crypto/sha1"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"syscall"
	"time"
)

// Snapshot guarda el tamaño de las carpetas grandes de un escaneo para poder
// decir la próxima vez qué ha crecido.
type Snapshot struct {
	Root  string           `json:"root"`
	Time  int64            `json:"time"`
	Total int64            `json:"total"`
	Dirs  map[string]int64 `json:"dirs"` // ruta relativa en minúsculas -> bytes en disco
	// Names: el nombre de verdad de las carpetas que llevan alguna mayúscula, por su ruta en
	// minúsculas (las que ya no existen no se pueden mirar en ningún otro sitio).
	Names map[string]string `json:"names,omitempty"`
	// Min: desde qué tamaño se guardaron las carpetas (0 en los de antes de la 1.3.0: 32 MB).
	Min int64 `json:"min,omitempty"`
	// Mode: "mft" o "walk" (vacío en los de antes de la 1.1.2, cuando el modo normal
	// contaba varias veces los archivos con varios nombres).
	Mode string `json:"mode,omitempty"`
	// Free y Disk: lo que quedaba libre y lo que cabe en el disco (0 si no se apuntó).
	Free int64 `json:"free,omitempty"`
	Disk int64 `json:"disk,omitempty"`
}

// growthNote avisa si el análisis anterior se hizo de otra forma: los enlaces
// duros pueden caer en otra carpeta y salir como cambios que no son.
func growthNote(prev *Snapshot, mode string) string {
	name := map[string]string{"mft": "turbo", "walk": "normal"}
	switch {
	case prev == nil:
		return ""
	case prev.Mode != "" && prev.Mode != mode:
		return "El análisis anterior se hizo en modo " + name[prev.Mode] + " y este en modo " + name[mode] +
			": los archivos con varios nombres (enlaces duros, como los de C:\\Windows) pueden contar en otra carpeta, así que algunas diferencias en carpetas del sistema no son reales."
	case prev.Mode == "" && mode == "walk":
		return "El análisis anterior es de una versión de TurboCUT que contaba varias veces los archivos con varios nombres (enlaces duros): lo que haya bajado en carpetas del sistema como C:\\Windows puede no ser real."
	}
	return ""
}

const (
	snapMinSize  = 8 << 20 // carpetas de 8 MB o más
	snapOldMin   = 32 << 20
	snapMaxDepth = 9
	// Volver a analizar enseguida (o reiniciar en modo turbo) no cambia con qué se compara:
	// hasta que pasan estas horas, se sigue comparando con el análisis de antes.
	snapFresh = 6 * time.Hour
)

func (s *Snapshot) min() int64 {
	if s.Min > 0 {
		return s.Min
	}
	return snapOldMin
}

// realPath devuelve la ruta con sus mayúsculas, hasta donde se sepan.
func (s *Snapshot) realPath(p string) string {
	parts := strings.Split(p, `\`)
	for i, prefix := 0, ""; i < len(parts); i++ {
		if i > 0 {
			prefix += `\`
		}
		prefix += parts[i]
		if n := s.Names[prefix]; n != "" {
			parts[i] = n
		}
	}
	return strings.Join(parts, `\`)
}

func snapPath(root string) string {
	h := sha1.Sum([]byte(strings.ToLower(root)))
	d := filepath.Join(dataDir(), "historial")
	_ = os.MkdirAll(d, 0o755)
	return filepath.Join(d, hex.EncodeToString(h[:8])+".json")
}

// De cada unidad o carpeta se guardan el último análisis, el de antes («-antes.json»: el que se
// usa si el último es de hace un momento) y, en una carpeta al lado, uno por fecha. Con los dos
// primeros se apañan las versiones de TurboCUT anteriores a las fechas: por eso se siguen
// escribiendo, y si una de ellas guarda uno nuevo, aquí entra con los demás.
func prevSnapPath(root string) string {
	return strings.TrimSuffix(snapPath(root), ".json") + "-antes.json"
}

func loadSnapshot(root string) *Snapshot { return readSnapshot(snapPath(root)) }

func readSnapshot(path string) *Snapshot {
	var s Snapshot
	if err := leeCache(path, &s); err != nil || s.Dirs == nil {
		return nil
	}
	return &s
}

// rememberScan guarda el análisis nuevo y devuelve con cuál hay que compararlo.
func rememberScan(s *Snapshot) (*Snapshot, error) {
	last, before := loadSnapshot(s.Root), readSnapshot(prevSnapPath(s.Root))
	saved := savedDates(s.Root)
	for _, old := range []*Snapshot{before, last} { // los de una versión sin fechas
		if old != nil && old.Time > 0 && !hasDate(saved, old.Time) && saveDated(old) == nil {
			saved = append(saved, SnapInfo{Time: old.Time})
		}
	}
	sort.Slice(saved, func(i, j int) bool { return saved[i].Time < saved[j].Time })
	// El más reciente que no sea de hace un momento; si todos lo son, el primero.
	var base *Snapshot
	for i := len(saved) - 1; i >= 0 && base == nil; i-- {
		if saved[i].Time >= s.Time {
			continue // este mismo
		}
		if i == 0 || time.Duration(s.Time-saved[i].Time)*time.Second >= snapFresh {
			base = loadDated(s.Root, saved[i].Time)
		}
	}
	if last != nil && (before == nil || time.Duration(s.Time-last.Time)*time.Second >= snapFresh) {
		if err := guardaCache(prevSnapPath(s.Root), last); err != nil {
			return base, err // sin el de antes a salvo, no se pisa
		}
	}
	if err := saveDated(s); err != nil {
		return base, err
	}
	keep := s.Time
	if base != nil {
		keep = base.Time
	}
	for _, t := range thinDates(savedDates(s.Root), s.Time, keep) {
		_ = os.Remove(datedPath(s.Root, t))
	}
	return base, saveSnapshot(s)
}

// ---------- un análisis por fecha ----------

// SnapInfo es un análisis guardado, sin sus carpetas.
type SnapInfo struct {
	Time    int64  `json:"time"`
	Total   int64  `json:"total"`          // lo que ocupaba lo analizado
	Free    int64  `json:"free,omitempty"` // lo que quedaba libre en el disco (0: no se apuntó)
	Disk    int64  `json:"disk,omitempty"`
	Mode    string `json:"mode,omitempty"`
	Current bool   `json:"current,omitempty"` // el que se está viendo
}

func datedDir(root string) string { return strings.TrimSuffix(snapPath(root), ".json") }

func datedPath(root string, when int64) string {
	return filepath.Join(datedDir(root), strconv.FormatInt(when, 10)+".gz")
}

// saveDated guarda un análisis con su fecha: comprimido, y en la primera línea lo justo para
// enseñar la lista de fechas sin tener que leerlos enteros.
func saveDated(s *Snapshot) error {
	head, err := json.Marshal(SnapInfo{Time: s.Time, Total: s.Total, Free: s.Free, Disk: s.Disk, Mode: s.Mode})
	if err != nil {
		return err
	}
	body, err := json.Marshal(s)
	if err != nil {
		return err
	}
	var b bytes.Buffer
	z := gzip.NewWriter(&b)
	_, _ = z.Write(append(head, '\n'))
	_, _ = z.Write(body)
	if err := z.Close(); err != nil {
		return err
	}
	return escribeSeguro(datedPath(s.Root, s.Time), b.Bytes())
}

// openDated lee la primera línea de un análisis guardado y, si se da s, el resto.
func openDated(path string, s *Snapshot) (SnapInfo, error) {
	var in SnapInfo
	f, err := os.Open(path)
	if err != nil {
		return in, err
	}
	defer f.Close()
	z, err := gzip.NewReader(bufio.NewReader(f))
	if err != nil {
		return in, err
	}
	r := bufio.NewReader(z)
	head, err := r.ReadBytes('\n')
	if err != nil {
		return in, err
	}
	if err := json.Unmarshal(head, &in); err != nil {
		return in, err
	}
	if s != nil {
		if err := json.NewDecoder(r).Decode(s); err != nil {
			return in, err
		}
		if s.Dirs == nil {
			return in, errors.New("está vacío")
		}
	}
	return in, nil
}

func loadDated(root string, when int64) *Snapshot {
	var s Snapshot
	if _, err := openDated(datedPath(root, when), &s); err != nil {
		return nil
	}
	return &s
}

// savedDates son los análisis guardados de una unidad o carpeta, del más antiguo al más nuevo.
func savedDates(root string) []SnapInfo {
	out := []SnapInfo{}
	ents, _ := os.ReadDir(datedDir(root))
	for _, e := range ents {
		if when, err := strconv.ParseInt(strings.TrimSuffix(e.Name(), ".gz"), 10, 64); err == nil && !e.IsDir() {
			if in, err := openDated(filepath.Join(datedDir(root), e.Name()), nil); err == nil && in.Time == when {
				out = append(out, in)
			}
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Time < out[j].Time })
	return out
}

// newDate es la fecha con la que se guarda un análisis: ahora, o un segundo después si ya hay
// otro de este mismo segundo (una carpeta pequeña se analiza en nada).
func newDate(root string) int64 {
	now := time.Now().Unix()
	for exists(datedPath(root, now)) {
		now++
	}
	return now
}

func hasDate(l []SnapInfo, when int64) bool {
	for _, x := range l {
		if x.Time == when {
			return true
		}
	}
	return false
}

// thinDates dice cuáles sobran: se queda uno por día de la última semana, uno por semana de las
// cinco últimas y uno por mes del último año y medio (unos 30 como mucho). De hoy se quedan el
// primero, el último y el que se está usando para comparar (keep).
func thinDates(l []SnapInfo, now, keep int64) []int64 {
	day := func(t int64) string { return time.Unix(t, 0).Format("2006-01-02") }
	today := day(now)
	seen := map[string]bool{}
	var out []int64
	for i := len(l) - 1; i >= 0; i-- { // del más nuevo al más antiguo: de cada hueco queda el último
		t := l[i].Time
		age := time.Duration(now-t) * time.Second
		hole := ""
		switch {
		case day(t) == today:
			if i == 0 || day(l[i-1].Time) != today {
				hole = "hoy, el primero"
			} else {
				hole = "hoy"
			}
		case age < 7*24*time.Hour:
			hole = day(t)
		case age < 35*24*time.Hour:
			y, w := time.Unix(t, 0).ISOWeek()
			hole = strconv.Itoa(y) + "s" + strconv.Itoa(w)
		case age < 548*24*time.Hour:
			hole = time.Unix(t, 0).Format("2006-01")
		}
		if t != keep && t != now && (hole == "" || seen[hole]) {
			out = append(out, t)
			continue
		}
		seen[hole] = true
	}
	return out
}

// Dates son los análisis guardados de lo que se está mirando, del más antiguo al más nuevo.
func (a *App) Dates() ([]SnapInfo, error) {
	a.mu.RLock()
	defer a.mu.RUnlock()
	if a.tree == nil {
		return nil, errNoScan
	}
	out := savedDates(a.tree.RootPath)
	for i := range out {
		out[i].Current = out[i].Time == a.info.When
	}
	return out, nil
}

// CompareWith cambia el análisis con el que se compara: las flechas de la lista y «Qué ha crecido».
func (a *App) CompareWith(when int64) (*ScanInfo, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.tree == nil {
		return nil, errNoScan
	}
	s := loadDated(a.tree.RootPath, when)
	if s == nil {
		return nil, errors.New("El análisis de esa fecha ya no se puede leer: elige otra")
	}
	a.prev, a.info.PrevTime = s, s.Time
	in := a.info
	return &in, nil
}

func makeSnapshot(t *Tree) *Snapshot {
	s := &Snapshot{Root: t.RootPath, Time: time.Now().Unix(), Total: t.Nodes[t.Root].Alloc, Dirs: map[string]int64{},
		Names: map[string]string{}, Min: snapMinSize}
	type item struct {
		id    int32
		path  string
		depth int
	}
	stack := []item{{t.Root, "", 0}}
	for len(stack) > 0 {
		it := stack[len(stack)-1]
		stack = stack[:len(stack)-1]
		if it.id != t.Root {
			s.Dirs[it.path] = t.Nodes[it.id].Alloc
		}
		if it.depth >= snapMaxDepth {
			continue
		}
		t.children(it.id, func(c int32) {
			n := &t.Nodes[c]
			if !n.dir() || n.Alloc < snapMinSize {
				return
			}
			name := t.name(c)
			p := strings.ToLower(name)
			low := p
			if it.path != "" {
				p = it.path + `\` + p
			}
			if name != low {
				s.Names[p] = name
			}
			stack = append(stack, item{c, p, it.depth + 1})
		})
	}
	return s
}

// Como mucho se guardan los análisis de las últimas maxSnapshots unidades o carpetas. Los de un
// disco entero ocupan unos 50 KB por fecha.
const maxSnapshots = 30

func saveSnapshot(s *Snapshot) error {
	if err := guardaCache(snapPath(s.Root), s); err != nil {
		return err
	}
	pruneSnapshots(filepath.Dir(snapPath(s.Root)), maxSnapshots)
	return nil
}

// pruneSnapshots borra lo guardado de las unidades o carpetas que hace más que no se
// analizan, si hay más de max.
func pruneSnapshots(dir string, max int) {
	ents, err := os.ReadDir(dir)
	if err != nil {
		return
	}
	type root struct {
		paths []string
		mod   time.Time
	}
	by := map[string]*root{}
	var roots []*root
	for _, e := range ents {
		if e.IsDir() || !strings.HasSuffix(e.Name(), ".json") {
			continue
		}
		info, err := e.Info()
		if err != nil {
			continue
		}
		key := strings.TrimSuffix(strings.TrimSuffix(e.Name(), ".json"), "-antes")
		r := by[key]
		if r == nil {
			r = &root{}
			by[key] = r
			roots = append(roots, r)
		}
		r.paths = append(r.paths, filepath.Join(dir, e.Name()))
		if info.ModTime().After(r.mod) {
			r.mod = info.ModTime()
		}
	}
	if len(roots) <= max {
		return
	}
	sort.Slice(roots, func(i, j int) bool { return roots[i].mod.After(roots[j].mod) })
	for _, old := range roots[max:] {
		for _, p := range old.paths {
			_ = os.Remove(p)
		}
		dates := strings.TrimSuffix(strings.TrimSuffix(old.paths[0], ".json"), "-antes")
		gz, _ := filepath.Glob(filepath.Join(dates, "*.gz"))
		for _, p := range gz {
			_ = os.Remove(p)
		}
		_ = os.Remove(dates)
	}
}

type Growth struct {
	ID    int32  `json:"id"` // -1 si la carpeta ya no existe
	Path  string `json:"path"`
	Size  int64  `json:"size"`
	Delta int64  `json:"delta"`
	Gone  bool   `json:"gone,omitempty"`
	New   bool   `json:"new,omitempty"`
}

// growth compara el árbol actual con el escaneo anterior y se queda con las
// carpetas más concretas que explican cada cambio.
//
// existed dice si una carpeta que no está en el historial ya existía entonces: puede que
// fuera demasiado pequeña para guardarla, y no es «nueva».
func growth(t *Tree, prev *Snapshot, measure func(*Node) int64, minDelta int64, existed func(rel string) bool) []Growth {
	if prev == nil {
		return nil
	}
	cur := makeSnapshot(t)
	var all []Growth
	for p, sz := range cur.Dirs {
		old, ok := prev.Dirs[p]
		if !ok {
			// carpeta nueva: solo si su padre ya existía (si no, ya lo cuenta el padre)
			parent := ""
			if i := strings.LastIndexByte(p, '\\'); i >= 0 {
				parent = p[:i]
			}
			if _, pok := prev.Dirs[parent]; !pok && parent != "" {
				continue
			}
			if sz >= minDelta && sz >= prev.min() {
				all = append(all, Growth{Path: p, Size: sz, Delta: sz, New: true})
			}
			continue
		}
		if d := sz - old; d >= minDelta || d <= -minDelta {
			all = append(all, Growth{Path: p, Size: sz, Delta: d})
		}
	}
	for p, old := range prev.Dirs {
		if _, ok := cur.Dirs[p]; ok {
			continue
		}
		id := t.findPath(p)
		if id == none {
			if old >= minDelta {
				all = append(all, Growth{Path: p, Size: 0, Delta: -old, Gone: true})
			}
			continue
		}
		// Sigue ahí, pero ahora es tan pequeña que no entra en el historial.
		if now := t.Nodes[id].Alloc; now-old <= -minDelta {
			all = append(all, Growth{Path: p, Size: now, Delta: now - old})
		}
	}
	sort.Slice(all, func(i, j int) bool { return abs64(all[i].Delta) > abs64(all[j].Delta) })
	if len(all) > 400 {
		all = all[:400]
	}
	// Quita una carpeta si un hijo suyo explica ya el 75 % de su cambio.
	keep := make([]bool, len(all))
	for i := range all {
		keep[i] = true
		for j := range all {
			if i == j || !strings.HasPrefix(all[j].Path, all[i].Path+`\`) {
				continue
			}
			if (all[j].Delta > 0) == (all[i].Delta > 0) && abs64(all[j].Delta)*4 >= abs64(all[i].Delta)*3 {
				keep[i] = false
				break
			}
		}
	}
	out := []Growth{} // nunca nil: si no ha cambiado nada, la ventana recibía «null» y la pestaña se quedaba vacía
	for i, g := range all {
		if !keep[i] {
			continue
		}
		g.ID = none
		if !g.Gone {
			g.ID = t.findPath(g.Path)
			if g.ID != none {
				g.Size = measure(&t.Nodes[g.ID])
			}
			if g.New && existed != nil && existed(g.Path) {
				g.New = false
			}
		} else {
			g.Path = prev.realPath(g.Path)
		}
		out = append(out, g)
		if len(out) >= 40 {
			break
		}
	}
	return out
}

// existedBefore dice si la carpeta ya estaba creada en ese momento (segundos Unix).
func existedBefore(path string, when int64) bool {
	st, err := os.Lstat(longPath(path))
	if err != nil {
		return false
	}
	d, ok := st.Sys().(*syscall.Win32FileAttributeData)
	return ok && time.Unix(0, d.CreationTime.Nanoseconds()).Unix() < when
}

func abs64(v int64) int64 {
	if v < 0 {
		return -v
	}
	return v
}
