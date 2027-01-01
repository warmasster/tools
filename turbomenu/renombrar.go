package main

// «Cambiar nombres»: cambiar un trozo de texto, numerar o poner la fecha a muchos archivos a
// la vez. Se ve antes cómo queda cada uno, nunca se pisa otro archivo y se puede deshacer
// también después de cerrar la ventana.

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf16"
	"unicode/utf8"
	"unsafe"

	"golang.org/x/sys/windows"

	"turbomenu/internal/docs"
)

type RenameReq struct {
	Mode string `json:"mode"` // "text", "number" o "date"

	Find string `json:"find"`
	Put  string `json:"put"`
	Case bool   `json:"case"` // distinguir mayúsculas de minúsculas
	Ext  bool   `json:"ext"`  // cambiar también la extensión

	Name string `json:"name"`
	From int    `json:"from"`
	By   string `json:"by"` // en qué orden se numeran: "name" o "date"

	Where string `json:"where"` // la fecha: "before", "after" o "only"
	Style string `json:"style"` // "ymd" (2026-08-14) o "dmy" (14-08-2026)
}

type RenameRow struct {
	From string `json:"from"`
	To   string `json:"to"` // igual que From si no cambia
	Note string `json:"note,omitempty"`
	Err  string `json:"err,omitempty"`
}

type RenameView struct {
	Rows    []RenameRow `json:"rows"`
	Changes int         `json:"changes"`
	Bad     int         `json:"bad"`
}

// renItem es un archivo o carpeta de la selección.
type renItem struct {
	path, dir, name string
	isDir           bool
	mod             time.Time
}

// renPlan es lo que le va a pasar.
type renPlan struct {
	renItem
	to, note, err string
}

func (p renPlan) changes() bool { return p.err == "" && p.to != p.name }

// partes separa el nombre de la extensión. Una carpeta no tiene («Viaje 1.2» se queda entero).
func (i renItem) partes() (stem, ext string) {
	if i.isDir {
		return i.name, ""
	}
	ext = filepath.Ext(i.name)
	if stem = strings.TrimSuffix(i.name, ext); stem == "" {
		return i.name, ""
	}
	return stem, ext
}

// renItems lee lo elegido. Lo que está dentro de una carpeta también elegida no se toca.
func renItems(paths []string) []renItem {
	var out []renItem
	elegido := make(map[string]bool, len(paths))
	for _, p := range paths {
		elegido[strings.ToLower(filepath.Clean(p))] = true
	}
	for _, p := range paths {
		p = filepath.Clean(p)
		st, err := os.Lstat(p)
		if err != nil || len(p) <= 3 {
			continue
		}
		dentro := false
		for q := strings.ToLower(p); !dentro; {
			up := filepath.Dir(q)
			if up == q {
				break
			}
			q, dentro = up, elegido[up]
		}
		if !dentro {
			out = append(out, renItem{path: p, dir: filepath.Dir(p), name: filepath.Base(p), isDir: st.IsDir(), mod: st.ModTime()})
		}
	}
	return out
}

// ---------- fechas ----------

type fechaCache struct {
	mod time.Time
	t   time.Time
}

var fechas sync.Map // ruta → fechaCache

// fecha de un archivo: la de la foto, la que lleve en el nombre («IMG_20260814») o la del día
// en que se guardó.
func (i renItem) fecha() time.Time {
	if c, ok := fechas.Load(i.path); ok && c.(fechaCache).mod.Equal(i.mod) {
		return c.(fechaCache).t
	}
	t := i.mod
	if d, ok := dateFromName(i.name); ok {
		t = d
	}
	if !i.isDir && kindOf(i.path) == "image" {
		if d, ok := docs.PhotoTaken(i.path); ok {
			t = d
		}
	}
	fechas.Store(i.path, fechaCache{i.mod, t})
	return t
}

// leeFechas las deja leídas, varias a la vez: con cientos de fotos, de una en una se nota.
func leeFechas(ps []renPlan) {
	var wg sync.WaitGroup
	sem := make(chan struct{}, 8)
	for _, p := range ps {
		wg.Add(1)
		sem <- struct{}{}
		go func() {
			defer wg.Done()
			p.fecha()
			<-sem
		}()
	}
	wg.Wait()
}

func dateFromName(name string) (time.Time, bool) {
	m := dateInName.FindString(name)
	if m == "" {
		return time.Time{}, false
	}
	d := strings.Map(func(r rune) rune {
		if unicode.IsDigit(r) {
			return r
		}
		return -1
	}, m)
	t, err := time.ParseInLocation("20060102", d, time.Local)
	return t, err == nil
}

// ---------- el nombre nuevo ----------

var procStrCmpLogical = windows.NewLazySystemDLL("shlwapi.dll").NewProc("StrCmpLogicalW")

// antes ordena como el Explorador: «Foto 2» va delante de «Foto 10».
func antes(a, b string) int {
	x, err1 := windows.UTF16PtrFromString(a)
	y, err2 := windows.UTF16PtrFromString(b)
	if err1 != nil || err2 != nil {
		return strings.Compare(a, b)
	}
	r, _, _ := procStrCmpLogical.Call(uintptr(unsafe.Pointer(x)), uintptr(unsafe.Pointer(y)))
	return int(int32(r))
}

// cambia pone put donde ponga find.
func cambia(s, find, put string, exacto bool) string {
	if find == "" {
		return s
	}
	if exacto {
		return strings.ReplaceAll(s, find, put)
	}
	return regexp.MustCompile("(?i)"+regexp.QuoteMeta(find)).ReplaceAllLiteralString(s, put)
}

// planRename dice cómo queda cada uno, sin tocar nada.
func planRename(items []renItem, req RenameReq) []renPlan {
	ps := make([]renPlan, len(items))
	for i, it := range items {
		ps[i] = renPlan{renItem: it, to: it.name}
	}
	if req.Mode == "date" || req.Mode == "number" && req.By == "date" {
		leeFechas(ps)
	}
	switch req.Mode {
	case "text":
		for i := range ps {
			stem, ext := ps[i].partes()
			if req.Ext {
				stem, ext = ps[i].name, ""
			}
			if n := cambia(stem, req.Find, req.Put, req.Case); n != stem {
				if n = strings.TrimSpace(n); n == "" {
					ps[i].err = sinNombre
				}
				ps[i].to = n + ext
			}
		}
	case "number":
		orden := make([]int, len(ps))
		for i := range orden {
			orden[i] = i
		}
		slices.SortStableFunc(orden, func(a, b int) int {
			if req.By == "date" {
				if c := ps[a].fecha().Compare(ps[b].fecha()); c != 0 {
					return c
				}
			}
			return antes(ps[a].name, ps[b].name)
		})
		from := max(req.From, 0)
		ancho := max(2, len(strconv.Itoa(from+len(ps)-1)))
		sorted := make([]renPlan, 0, len(ps))
		for n, i := range orden {
			_, ext := ps[i].partes()
			ps[i].to = strings.TrimSpace(fmt.Sprintf("%s %0*d", strings.TrimSpace(req.Name), ancho, from+n)) + ext
			sorted = append(sorted, ps[i]) // se enseñan en el orden en que se numeran
		}
		ps = sorted
	case "date":
		f := "2006-01-02"
		if req.Style == "dmy" {
			f = "02-01-2006"
		}
		for i := range ps {
			stem, ext := ps[i].partes()
			d := ps[i].fecha().Format(f)
			switch {
			case req.Where == "only":
				stem = d
			case strings.Contains(stem, d): // ya la lleva
			case req.Where == "after":
				stem += " " + d
			default:
				stem = d + " " + stem
			}
			ps[i].to = stem + ext
		}
	}
	for i := range ps {
		if ps[i].err == "" && ps[i].to != ps[i].name {
			ps[i].err = nombreMalo(ps[i].dir, ps[i].to, ps[i].isDir)
		}
	}
	sinRepetir(ps)
	return ps
}

const sinNombre = "Se quedaría sin nombre"

// nombreMalo dice por qué Windows no deja ese nombre ("" si vale).
func nombreMalo(dir, n string, isDir bool) string {
	stem := n
	if ext := filepath.Ext(n); !isDir && ext != n {
		stem = strings.TrimSuffix(n, ext)
	}
	if strings.Trim(stem, " .") == "" {
		return sinNombre
	}
	for _, r := range n {
		if strings.ContainsRune(`<>:"/\|?*`, r) {
			return "Windows no deja usar " + string(r) + " en un nombre"
		}
		if r < 32 || invisibleMark(r) {
			return "Lleva un carácter que no se ve"
		}
	}
	if strings.HasSuffix(n, ".") || strings.HasSuffix(n, " ") {
		return "No puede acabar en punto ni en espacio"
	}
	if reservedWinName(n) {
		return "Windows se reserva ese nombre"
	}
	if len(utf16.Encode([]rune(n))) > 255 || len(utf16.Encode([]rune(filepath.Join(dir, n)))) >= windows.MAX_PATH {
		return "Queda demasiado largo"
	}
	return ""
}

// sinRepetir pone «(2)» a los que acabarían llamándose igual que otro, sea de la selección o
// de los que ya había en la carpeta.
func sinRepetir(ps []renPlan) {
	cogido := map[string]bool{} // rutas en minúsculas que van a seguir ocupadas
	clave := func(dir, n string) string { return strings.ToLower(filepath.Join(dir, n)) }
	visto, mueve := map[string]bool{}, map[string]bool{}
	for _, p := range ps {
		if p.changes() {
			mueve[clave(p.dir, p.name)] = true
		}
	}
	for _, p := range ps {
		if k := strings.ToLower(p.dir); !visto[k] {
			visto[k] = true
			ents, _ := os.ReadDir(p.dir)
			for _, e := range ents {
				if k := clave(p.dir, e.Name()); !mueve[k] {
					cogido[k] = true
				}
			}
		}
	}
	// Por dónde se va en cada nombre. Lo ocupado no se libera, así que no hay que volver a
	// empezar en el (2): con miles de fotos del mismo día serían millones de vueltas.
	vamos := map[string]int{}
	for i := range ps {
		p := &ps[i]
		if !p.changes() {
			continue
		}
		if cogido[clave(p.dir, p.to)] {
			n := renItem{name: p.to, isDir: p.isDir}
			stem, ext := n.partes()
			cual := clave(p.dir, stem) + "|" + strings.ToLower(ext)
			for k := max(2, vamos[cual]); ; k++ {
				vamos[cual] = k
				if to := fmt.Sprintf("%s (%d)%s", stem, k, ext); !cogido[clave(p.dir, to)] {
					p.to, p.note = to, "Ya hay otro que se llama así"
					break
				}
			}
			if p.err = nombreMalo(p.dir, p.to, p.isDir); p.err != "" {
				cogido[clave(p.dir, p.name)] = true
				continue
			}
		}
		cogido[clave(p.dir, p.to)] = true
	}
}

// ---------- hacerlo ----------

// RenMove es un cambio apuntado para poder deshacerlo.
type RenMove struct {
	From string `json:"from"`
	To   string `json:"to"`
	ID   string `json:"id,omitempty"` // qué archivo es, para no tocar otro que se llame igual
}

// mueveTodos cambia los nombres de golpe. Si uno necesita el nombre que otro aún tiene,
// espera su turno; si se lo cruzan entre ellos (a→b y b→a), uno pasa por un nombre
// provisional. Nunca pisa nada. Devuelve qué ha pasado con cada uno (nil = hecho).
func mueveTodos(ms []RenMove, tmp func(i int) string) []error {
	errs := make([]error, len(ms))
	cur := make([]string, len(ms))
	hecho := make([]bool, len(ms))
	baja := strings.ToLower
	tiene := make(map[string]int, len(ms)) // quién tiene ahora cada nombre
	for i, m := range ms {
		cur[i] = m.From
		tiene[baja(m.From)] = i
	}
	espera := make(map[string][]int, len(ms)) // quién quiere cada nombre
	for i, m := range ms {
		espera[baja(m.To)] = append(espera[baja(m.To)], i)
	}
	existe := func(p string) bool { _, err := os.Lstat(p); return err == nil }
	var cola []int
	mueve := func(i int, to string) { // y avisa a quien esperaba el nombre que deja
		if errs[i] = moveNoReplace(cur[i], to); errs[i] != nil {
			return
		}
		old := baja(cur[i])
		cur[i] = to
		delete(tiene, old)
		tiene[baja(to)] = i
		cola = append(cola, espera[old]...)
	}
	vacia := func() {
		for len(cola) > 0 {
			i := cola[0]
			cola = cola[1:]
			if hecho[i] || existe(ms[i].To) && !strings.EqualFold(cur[i], ms[i].To) {
				continue
			}
			hecho[i] = true
			mueve(i, ms[i].To)
		}
	}
	for i := range ms {
		cola = append(cola, i)
	}
	vacia()
	for i := range ms {
		if hecho[i] {
			continue
		}
		// O se lo cruzan en círculo o el nombre lo tiene un extraño: se sigue la cadena.
		circulo, k := false, i
		for range ms {
			j, ok := tiene[baja(ms[k].To)]
			if !ok || hecho[j] {
				break
			}
			if k = j; k == i {
				circulo = true
				break
			}
		}
		if circulo {
			if mueve(i, tmp(i)); errs[i] != nil {
				hecho[i] = true
			}
			vacia()
		}
	}
	for i := range ms {
		if !hecho[i] {
			errs[i] = errOcupado
		}
	}
	for i, m := range ms {
		if errs[i] != nil && cur[i] != m.From { // nadie se queda con el nombre provisional
			to := m.From
			if existe(to) {
				to = uniquePath(filepath.Dir(to), filepath.Base(to))
			}
			moveNoReplace(cur[i], to)
		}
	}
	return errs
}

var errOcupado = errors.New("ya hay otro con ese nombre")

func porQueNo(err error) string {
	switch {
	case errors.Is(err, errOcupado), errors.Is(err, os.ErrExist):
		return "Ya hay otro con ese nombre"
	case errors.Is(err, os.ErrNotExist):
		return "Ya no está ahí"
	case errors.Is(err, windows.ERROR_SHARING_VIOLATION), errors.Is(err, windows.ERROR_LOCK_VIOLATION):
		return "Lo está usando otro programa"
	case errors.Is(err, os.ErrPermission):
		return "No tienes permiso, o lo está usando otro programa"
	case errors.Is(err, windows.ERROR_DISK_FULL), errors.Is(err, windows.ERROR_HANDLE_DISK_FULL):
		return "No queda sitio en el disco"
	}
	return "Windows no ha dejado"
}

// seguido deja un motivo listo para ir detrás de dos puntos.
func seguido(s string) string {
	r, n := utf8.DecodeRuneInString(s)
	if n == 0 || strings.HasPrefix(s, "Windows") {
		return s
	}
	return string(unicode.ToLower(r)) + s[n:]
}

// fileID identifica un archivo aunque cambie de nombre ("" si ese disco no lo sabe decir).
func fileID(p string) string {
	u, err := windows.UTF16PtrFromString(p)
	if err != nil {
		return ""
	}
	h, err := windows.CreateFile(u, 0, windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE|windows.FILE_SHARE_DELETE, nil,
		windows.OPEN_EXISTING, windows.FILE_FLAG_BACKUP_SEMANTICS|windows.FILE_FLAG_OPEN_REPARSE_POINT, 0)
	if err != nil {
		return ""
	}
	defer windows.CloseHandle(h)
	fs := make([]uint16, 32)
	if windows.GetVolumeInformationByHandle(h, nil, 0, nil, nil, nil, &fs[0], uint32(len(fs))) != nil || windows.UTF16ToString(fs) != "NTFS" {
		return ""
	}
	var fi windows.ByHandleFileInformation
	if windows.GetFileInformationByHandle(h, &fi) != nil {
		return ""
	}
	return fmt.Sprintf("%x-%x-%x", fi.VolumeSerialNumber, fi.FileIndexHigh, fi.FileIndexLow)
}

// ---------- deshacer ----------

// renLog es una tanda de cambios. Se guardan las últimas en nombres.json.
type renLog struct {
	ID    string    `json:"id"`
	Time  time.Time `json:"time"`
	Items []RenMove `json:"items"`
}

func (l renLog) tmp(i int) string {
	return filepath.Join(filepath.Dir(l.Items[i].From), fmt.Sprintf("~turbomenu-%s-%d.tmp", l.ID, i))
}

var renMu sync.Mutex

const renLogs = 10

func renFile() string { return filepath.Join(dataDir(), "nombres.json") }

func readRenLogs() ([]renLog, error) {
	var ls []renLog
	err := loadJSON(renFile(), &ls)
	if errors.Is(err, os.ErrNotExist) {
		err = nil
	}
	return ls, err
}

// guardaLog pone l el primero (o lo quita, si se queda sin nada).
func guardaLog(l renLog) error {
	ls, err := readRenLogs()
	if err == errNoLeido {
		return err
	}
	ls = slices.DeleteFunc(ls, func(x renLog) bool { return x.ID == l.ID })
	if len(l.Items) > 0 {
		ls = slices.Insert(ls, 0, l)
	}
	return saveJSON(renFile(), ls[:min(len(ls), renLogs)])
}

// logDe es el último cambio hecho en alguna de esas carpetas que aún se puede deshacer.
func logDe(paths []string) (renLog, bool) {
	ls, _ := readRenLogs()
	for _, l := range ls {
		for _, p := range paths {
			if len(l.Items) > 0 && strings.EqualFold(filepath.Dir(p), filepath.Dir(l.Items[0].To)) &&
				slices.ContainsFunc(l.Items, func(m RenMove) bool { _, err := os.Lstat(m.To); return err == nil }) {
				return l, true
			}
		}
	}
	return renLog{}, false
}

// RenameInfo es lo que necesita la pantalla al abrirse.
type RenameInfo struct {
	Name   string `json:"name"`   // nombre propuesto para numerar
	Undo   int    `json:"undo"`   // cuántos se cambiaron la última vez en esta carpeta
	UndoAt int64  `json:"undoAt"` // y cuándo
	Sample string `json:"sample"` // uno de aquellos («IMG_1.jpg → Playa 01.jpg»)
}

func (a *App) RenameInfo() RenameInfo {
	job := a.currentJob()
	if job == nil {
		return RenameInfo{}
	}
	v := RenameInfo{Name: suggestNames(job.Paths)[0]}
	renMu.Lock()
	defer renMu.Unlock()
	if l, ok := logDe(job.Paths); ok {
		v.Undo, v.UndoAt = len(l.Items), l.Time.Unix()
		v.Sample = filepath.Base(l.Items[0].From) + " → " + filepath.Base(l.Items[0].To)
	}
	return v
}

// RenamePlan enseña el antes y el después. No toca nada.
func (a *App) RenamePlan(req RenameReq) RenameView {
	v := RenameView{Rows: []RenameRow{}}
	job := a.currentJob()
	if job == nil {
		return v
	}
	for _, p := range planRename(renItems(job.Paths), req) {
		r := RenameRow{From: p.name, To: p.to, Note: p.note, Err: p.err}
		if p.err != "" {
			v.Bad++
		} else if p.changes() {
			v.Changes++
		}
		v.Rows = append(v.Rows, r)
	}
	return v
}

type RenameResult struct {
	Done   int         `json:"done"`
	Failed []RenameRow `json:"failed"`
	First  string      `json:"first"` // ruta de uno de los cambiados, para enseñarlo
}

// RenameRun cambia los nombres tal como los enseña RenamePlan.
func (a *App) RenameRun(req RenameReq) (*RenameResult, error) {
	job := a.currentJob()
	if job == nil {
		return nil, errors.New("No hay nada seleccionado")
	}
	l := renLog{ID: strconv.FormatInt(time.Now().UnixNano(), 36), Time: time.Now()}
	for _, p := range planRename(renItems(job.Paths), req) {
		if p.err != "" {
			return nil, errors.New("«" + p.name + "»: " + seguido(p.err))
		}
		if p.changes() {
			l.Items = append(l.Items, RenMove{From: p.path, To: filepath.Join(p.dir, p.to), ID: fileID(p.path)})
		}
	}
	if len(l.Items) == 0 {
		return nil, errors.New("Así no cambia ningún nombre")
	}
	renMu.Lock()
	defer renMu.Unlock()
	// Se apunta antes de empezar: si se va la luz a medias también se puede deshacer.
	if err := guardaLog(l); err != nil {
		return nil, errors.New("No se ha cambiado nada: no se puede apuntar cómo se llamaban para poder deshacerlo")
	}
	res := &RenameResult{Failed: []RenameRow{}}
	nuevo := map[string]string{}
	hechos := renLog{ID: l.ID, Time: l.Time}
	for i, err := range mueveTodos(l.Items, l.tmp) {
		m := l.Items[i]
		if err != nil {
			res.Failed = append(res.Failed, RenameRow{From: filepath.Base(m.From), To: filepath.Base(m.To), Err: porQueNo(err)})
			continue
		}
		res.Done++
		nuevo[strings.ToLower(m.From)] = m.To
		hechos.Items = append(hechos.Items, m)
	}
	guardaLog(hechos)
	a.renamePaths(nuevo)
	if len(hechos.Items) > 0 {
		res.First = hechos.Items[0].To
	}
	avisaCarpetas(l.Items)
	return res, nil
}

// renamePaths pone las rutas nuevas en el trabajo: la ventana sigue con los mismos archivos.
func (a *App) renamePaths(nuevo map[string]string) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.job == nil {
		return
	}
	ps := slices.Clone(a.job.Paths)
	for i, p := range ps {
		if to, ok := nuevo[strings.ToLower(filepath.Clean(p))]; ok {
			ps[i] = to
		}
	}
	a.job.Paths = ps
}

func avisaCarpetas(ms []RenMove) {
	visto := map[string]bool{}
	for _, m := range ms {
		if d := filepath.Dir(m.To); !visto[strings.ToLower(d)] {
			visto[strings.ToLower(d)] = true
			notifyChanged(d)
		}
	}
}

// RenameUndo devuelve los nombres de antes al último cambio hecho en esta carpeta, sea de esta
// ventana o de una que ya se cerró. Dice cuántos ha devuelto.
func (a *App) RenameUndo() (int, error) {
	job := a.currentJob()
	if job == nil {
		return 0, errors.New("No hay nada que deshacer")
	}
	renMu.Lock()
	defer renMu.Unlock()
	l, ok := logDe(job.Paths)
	if !ok {
		return 0, errors.New("No hay nada que deshacer")
	}
	var ms []RenMove
	for i, m := range l.Items {
		from := m.To
		if _, err := os.Lstat(l.tmp(i)); err == nil {
			from = l.tmp(i) // se quedó a medias
		} else if _, err := os.Lstat(m.To); err != nil || m.ID != "" && fileID(m.To) != m.ID {
			continue // ya no está, o ahí hay otro: ni se toca
		}
		if from != m.From {
			ms = append(ms, RenMove{From: from, To: m.From, ID: m.ID})
		}
	}
	inv := renLog{ID: l.ID + "d", Items: ms}
	nuevo := map[string]string{}
	quedan := renLog{ID: l.ID, Time: l.Time}
	var why []string
	n := 0
	for i, err := range mueveTodos(ms, inv.tmp) {
		if err != nil {
			quedan.Items = append(quedan.Items, RenMove{From: ms[i].To, To: ms[i].From, ID: ms[i].ID})
			why = append(why, "«"+filepath.Base(ms[i].From)+"»: "+seguido(porQueNo(err)))
			continue
		}
		n++
		nuevo[strings.ToLower(ms[i].From)] = ms[i].To
	}
	guardaLog(quedan)
	a.renamePaths(nuevo)
	avisaCarpetas(l.Items)
	if len(why) > 0 {
		return n, errors.New(plural(len(why), "no ha vuelto", "no han vuelto") + " a su nombre. " + why[0] + ". Puedes volver a pulsar «Deshacer»")
	}
	if n == 0 {
		return 0, errors.New("Esos archivos ya no están ahí")
	}
	return n, nil
}
