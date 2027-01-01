package main

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	goruntime "runtime"
	"strings"
	"sync/atomic"
	"time"
	"unicode/utf16"
	"unsafe"

	"golang.org/x/sys/windows"
)

// Todo lo que toca la papelera de Windows pasa por aquí (las pruebas ponen otra de mentira).
var (
	papeleraEnvia   = sendToBin
	papeleraMide    = recycleBinSize
	papeleraVacia   = emptyRecycleBin
	papeleraCarpeta = userBinDir
)

// sendToBin manda las rutas a la papelera en un hilo preparado para la shell de Windows.
func sendToBin(paths []string) error {
	done := make(chan error, 1)
	go func() {
		goruntime.LockOSThread()
		defer goruntime.UnlockOSThread()
		_ = windows.CoInitializeEx(0, windows.COINIT_APARTMENTTHREADED|windows.COINIT_DISABLE_OLE1DDE)
		defer windows.CoUninitialize()
		done <- toRecycleBin(paths)
	}()
	return <-done
}

// userBinDir es la carpeta donde Windows guarda lo que tira este usuario en una unidad. Cada
// cosa son dos archivos con el mismo código al azar: «$Rxxxxxx» (lo tirado, tal cual) y
// «$Ixxxxxx» (de dónde salió y cuándo).
func userBinDir(vol string) string {
	u, err := windows.GetCurrentProcessToken().GetTokenUser()
	if err != nil {
		return ""
	}
	return vol + `$Recycle.Bin\` + u.User.Sid.String()
}

type binEntry struct {
	name string // «$Rxxxxxx.ext»
	fid  uint64 // identificador del archivo en su disco: no cambia al moverlo a la papelera
}

func listBin(dir string) (thrown []binEntry, lastThrown int64) {
	if dir == "" {
		return nil, 0
	}
	var ids atomic.Bool
	ids.Store(true)
	ents, _ := readDir(dir, make([]byte, 128*1024), nil, &ids)
	for _, e := range ents {
		switch {
		case strings.HasPrefix(e.name, "$R"):
			thrown = append(thrown, binEntry{e.name, e.fid})
		case strings.HasPrefix(e.name, "$I"):
			lastThrown = max(lastThrown, int64(e.mtime))
		}
	}
	return thrown, lastThrown
}

// binOrigin lee de un «$I…» la ruta de la que salió lo tirado.
func binOrigin(path string) string {
	b, err := os.ReadFile(longPath(path))
	if err != nil || len(b) < 26 {
		return ""
	}
	at := 24 // versión 1 (Windows 7 y 8): la ruta ocupa siempre 260 letras
	if le64(b, 0) == 2 {
		at = 28 // versión 2: delante va lo larga que es
	}
	u := []uint16{}
	for ; at+1 < len(b); at += 2 {
		c := le16(b, at)
		if c == 0 {
			break
		}
		u = append(u, c)
	}
	return string(utf16.Decode(u))
}

// fileID es el identificador que el sistema de archivos da a un archivo o carpeta (0 si no da).
func fileID(path string) uint64 {
	h, err := windows.CreateFile(ptr(longPath(path)), 0, windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE|windows.FILE_SHARE_DELETE,
		nil, windows.OPEN_EXISTING, windows.FILE_FLAG_OPEN_REPARSE_POINT|windows.FILE_FLAG_BACKUP_SEMANTICS, 0)
	if err != nil {
		return 0
	}
	defer windows.CloseHandle(h)
	const fileIDInfo = 18
	var b [3]uint64 // número de serie del volumen (8 bytes) + identificador (16); Windows lo pide alineado
	if windows.GetFileInformationByHandleEx(h, fileIDInfo, (*byte)(unsafe.Pointer(&b)), uint32(unsafe.Sizeof(b))) != nil {
		return 0
	}
	return mixFileID(b[1], b[2])
}

// ---------- deshacer ----------

type undoItem struct {
	from string // de dónde salió
	bin  string // dónde está en la papelera
	fid  uint64
	size int64 // lo que se cuenta en la lista
}

type undoOp struct {
	id    int
	when  time.Time
	size  int64
	items []undoItem
}

// UndoInfo es lo último que se puede devolver de la papelera.
type UndoInfo struct {
	ID    int    `json:"id"`
	Items int    `json:"items"`
	Size  int64  `json:"size"`
	Name  string `json:"name,omitempty"` // si es una sola cosa, cómo se llama
	When  int64  `json:"when"`
}

type UndoResult struct {
	Restored  int       `json:"restored"`
	Size      int64     `json:"size"`
	Conflicts []string  `json:"conflicts"` // en su sitio ya hay otra cosa: todavía no se ha tocado nada
	Paths     []string  `json:"paths"`     // dónde ha quedado cada cosa
	Renamed   int       `json:"renamed"`   // las que han vuelto con otro nombre
	Left      int       `json:"left"`      // las que se han dejado en la papelera
	Gone      int       `json:"gone"`      // las que ya no estaban en la papelera
	Failed    []Failure `json:"failed"`
	Undo      *UndoInfo `json:"undo"` // lo siguiente que se puede deshacer
	Info      ScanInfo  `json:"info"`
}

const maxUndo = 20

// binIDs dice si en ese disco el identificador de un archivo sigue siendo el mismo al cambiarlo de
// carpeta. En los exFAT y FAT (muchos discos externos) no: ahí se mira la ruta que apunta Windows.
var binIDs = linkIDsReliable

// binTrack mira la papelera antes de tirar algo, para saber después qué ha entrado.
type binTrack struct {
	dir    string
	before map[string]bool
	fids   []uint64
}

func trackBin(vol string, paths []string) *binTrack {
	tr := &binTrack{dir: papeleraCarpeta(vol), before: map[string]bool{}, fids: make([]uint64, len(paths))}
	old, _ := listBin(tr.dir)
	for _, e := range old {
		tr.before[e.name] = true
	}
	if binIDs(vol) {
		for i, p := range paths {
			tr.fids[i] = fileID(p)
		}
	}
	return tr
}

// thrown busca en la papelera cada ruta que ha desaparecido de su sitio. Se reconocen por el
// identificador del archivo y, donde no los hay (exFAT), por la ruta que Windows apuntó.
// Lo que no aparece es que Windows lo ha borrado del todo.
func (tr *binTrack) thrown(paths []string, gone []int, sizes []int64) []undoItem {
	now, _ := listBin(tr.dir)
	byID := map[uint64]binEntry{}
	var fresh []binEntry
	for _, e := range now {
		if tr.before[e.name] {
			continue
		}
		fresh = append(fresh, e)
		if e.fid != 0 {
			byID[e.fid] = e
		}
	}
	var byPath map[string]binEntry
	var out []undoItem
	for _, i := range gone {
		e, ok := byID[tr.fids[i]]
		if tr.fids[i] == 0 {
			if byPath == nil {
				byPath = map[string]binEntry{}
				for _, e := range fresh {
					byPath[strings.ToLower(binOrigin(joinPath(tr.dir, "$I"+e.name[2:])))] = e
				}
			}
			e, ok = byPath[strings.ToLower(paths[i])]
		}
		if ok {
			out = append(out, undoItem{from: paths[i], bin: joinPath(tr.dir, e.name), fid: tr.fids[i], size: sizes[i]})
		}
	}
	return out
}

func (a *App) noteUndo(items []undoItem) *UndoInfo {
	if len(items) == 0 {
		return nil
	}
	op := &undoOp{when: time.Now(), items: items}
	for _, it := range items {
		op.size += it.size
	}
	a.undoMu.Lock()
	a.undoSeq++
	op.id = a.undoSeq
	a.undo = append(a.undo, op)
	if len(a.undo) > maxUndo {
		a.undo = a.undo[len(a.undo)-maxUndo:]
	}
	a.undoMu.Unlock()
	return op.info()
}

func (op *undoOp) info() *UndoInfo {
	u := &UndoInfo{ID: op.id, Items: len(op.items), Size: op.size, When: op.when.Unix()}
	if len(op.items) == 1 {
		u.Name = filepath.Base(op.items[0].from)
	}
	return u
}

func (it *undoItem) inBin() bool {
	if _, err := os.Lstat(longPath(it.bin)); err != nil {
		return false
	}
	if it.fid == 0 {
		dir, name := filepath.Split(it.bin)
		return strings.EqualFold(binOrigin(dir+"$I"+strings.TrimPrefix(name, "$R")), it.from)
	}
	return fileID(it.bin) == it.fid
}

// LastUndo dice qué es lo último que se puede devolver. Lo que ya no está en la papelera
// (se ha vaciado, o se ha sacado a mano) deja de contar.
func (a *App) LastUndo() *UndoInfo {
	a.undoMu.Lock()
	defer a.undoMu.Unlock()
	for len(a.undo) > 0 {
		op := a.undo[len(a.undo)-1]
		for i := range op.items {
			if op.items[i].inBin() {
				return op.info()
			}
		}
		a.undo = a.undo[:len(a.undo)-1]
	}
	return nil
}

func exists(path string) bool {
	_, err := os.Lstat(longPath(path))
	return !errors.Is(err, fs.ErrNotExist)
}

// freeName busca un nombre libre al lado: «foto.jpg» → «foto (tag).jpg», «foto (tag 2).jpg»…
func freeName(path, tag string) string {
	dir, name := filepath.Split(path)
	ext := filepath.Ext(name)
	if st, err := os.Lstat(longPath(path)); err == nil && st.IsDir() || ext == name || strings.Contains(ext, " ") {
		ext = ""
	}
	base := strings.TrimSuffix(name, ext)
	for i := 1; ; i++ {
		extra := tag
		if i > 1 {
			extra = strings.TrimSpace(fmt.Sprintf("%s %d", tag, i))
		}
		if extra == "" {
			continue
		}
		if p := dir + base + " (" + extra + ")" + ext; !exists(p) {
			return p
		}
	}
}

// Undo devuelve a su sitio lo que TurboCUT mandó a la papelera (id: qué operación; 0, la última).
// Si en su sitio ya hay otra cosa con ese nombre no toca nada y contesta cuáles son; se vuelve a
// llamar diciendo qué hacer con ellas: "nombre" (devolverlas con otro nombre) o "dejar" (que
// sigan en la papelera). Nunca pisa nada.
func (a *App) Undo(id int, conflict string) (*UndoResult, error) {
	a.opMu.Lock()
	defer a.opMu.Unlock()
	res := &UndoResult{Conflicts: []string{}, Paths: []string{}, Failed: []Failure{}}
	a.undoMu.Lock()
	at := -1
	for i, op := range a.undo {
		if op.id == id || id == 0 {
			at = i
		}
	}
	if at < 0 {
		a.undoMu.Unlock()
		return nil, errors.New("Ya no hay nada que deshacer")
	}
	op := a.undo[at]
	a.undoMu.Unlock()

	var ready []undoItem
	for _, it := range op.items {
		if !it.inBin() {
			res.Gone++
			continue
		}
		ready = append(ready, it)
		if exists(it.from) {
			res.Conflicts = append(res.Conflicts, it.from)
		}
	}
	if len(res.Conflicts) > 0 && conflict == "" {
		res.Undo = op.info()
		return res, nil
	}
	res.Conflicts = []string{}

	emite(a.ctx, "busy", "Devolviendo…")
	defer emite(a.ctx, "busy", "")
	var again []undoItem
	for _, it := range ready {
		to := it.from
		if exists(to) {
			if conflict != "nombre" {
				res.Left++
				continue
			}
			to = freeName(to, "devuelto")
			res.Renamed++
		}
		if err := restore(it, to); err != nil {
			res.Failed = append(res.Failed, Failure{Path: it.from, Reason: err.Error()})
			again = append(again, it)
			continue
		}
		res.Restored++
		res.Size += it.size
		res.Paths = append(res.Paths, to)
	}

	a.undoMu.Lock()
	for i, x := range a.undo {
		if x != op {
			continue
		}
		if len(again) == 0 {
			a.undo = append(a.undo[:i:i], a.undo[i+1:]...)
			break
		}
		op.items, op.size = again, 0
		for _, it := range again {
			op.size += it.size
		}
		break
	}
	a.undoMu.Unlock()

	a.mu.Lock()
	if a.tree != nil {
		for _, p := range res.Paths {
			a.tree.addPath(p)
		}
		a.afterChange()
		res.Info = a.info
	}
	a.mu.Unlock()
	res.Undo = a.LastUndo()
	return res, nil
}

// restore saca una cosa de la papelera. El cambio de sitio falla si «to» existe: no pisa nada.
func restore(it undoItem, to string) error {
	if err := os.MkdirAll(longPath(filepath.Dir(to)), 0o755); err != nil {
		return errors.New("No se puede volver a crear la carpeta donde estaba. Sigue en la papelera")
	}
	err := windows.MoveFileEx(ptr(longPath(it.bin)), ptr(longPath(to)), 0)
	switch {
	case errors.Is(err, windows.ERROR_ALREADY_EXISTS), errors.Is(err, windows.ERROR_FILE_EXISTS):
		return errors.New("Acaba de aparecer otra cosa con ese nombre. Sigue en la papelera")
	case errors.Is(err, windows.ERROR_SHARING_VIOLATION):
		return errors.New("Lo tiene abierto otro programa. Sigue en la papelera")
	case errors.Is(err, windows.ERROR_ACCESS_DENIED):
		return errors.New("Windows no da permiso para devolverlo a esa carpeta. Sigue en la papelera")
	case err != nil:
		return fmt.Errorf("Windows no ha podido devolverlo (%w). Sigue en la papelera", err)
	}
	dir, name := filepath.Split(it.bin)
	_ = os.Remove(longPath(dir + "$I" + strings.TrimPrefix(name, "$R")))
	return nil
}

// ---------- volver a meter algo en el análisis ----------

func (t *Tree) child(id int32, name string) int32 {
	for c := t.Nodes[id].First; c != none; c = t.Nodes[c].Next {
		if strings.EqualFold(t.name(c), name) {
			return c
		}
	}
	return none
}

// addPath mete en el análisis algo que acaba de aparecer en el disco, con las carpetas que
// hagan falta por encima. Si no está dentro de lo analizado, no hace nada.
func (t *Tree) addPath(path string) int32 {
	rel := relTo(path, t.RootPath)
	if rel == "" || rel == path {
		return none
	}
	cur := t.Root
	for _, part := range strings.Split(rel, `\`) {
		next := t.child(cur, part)
		if next == none {
			return t.addFromDisk(cur, part) // con todo lo que lleve dentro
		}
		cur = next
	}
	if t.Nodes[cur].dir() {
		return refreshSubtree(t, cur)
	}
	return cur
}

func (t *Tree) addFromDisk(parent int32, name string) int32 {
	var ids atomic.Bool
	ids.Store(t.trackLinks && !t.noFileIDs.Load())
	ents, _ := readDir(t.pathOf(parent), make([]byte, 128*1024), nil, &ids)
	for i := range ents {
		e := &ents[i]
		if !strings.EqualFold(e.name, name) {
			continue
		}
		id := int32(len(t.Nodes))
		n := e.node(parent)
		n.NameOff, n.NameLen = t.addName(e.name)
		if !n.dir() {
			n.Ext = t.extID(e.name)
		}
		t.Nodes = append(t.Nodes, n)
		t.link(id, parent)
		if n.dir() {
			if n.Flags&fLink != 0 {
				return id
			}
			return refreshSubtree(t, id)
		}
		if t.trackLinks && e.fid != 0 && e.size > 0 {
			t.mergeLinks(&Tree{fids: []fidRef{{e.fid, 0}}}, id) // puede ser otro nombre de algo que ya cuenta
		}
		if t.Nodes[id].Flags&fHardLink != 0 {
			n.Size, n.Alloc = 0, 0
		}
		t.addToAncestors(id, n.Size, n.Alloc, 1)
		return id
	}
	return none
}

// node prepara el nodo de una entrada del disco (sin el nombre ni la extensión).
func (e *rawEntry) node(parent int32) Node {
	n := Node{Size: e.size, Alloc: e.alloc, Parent: parent, First: none, Next: none, MTime: e.mtime}
	if e.attr&windows.FILE_ATTRIBUTE_HIDDEN != 0 {
		n.Flags |= fHidden
	}
	if e.attr&windows.FILE_ATTRIBUTE_SYSTEM != 0 {
		n.Flags |= fSystem
	}
	if e.attr&windows.FILE_ATTRIBUTE_DIRECTORY != 0 {
		n.Flags |= fDir
		n.Size, n.Alloc = 0, 0
		if e.link() {
			n.Flags |= fLink
		}
	} else if e.attr&(attrRecallOnData|attrRecallOnOpen|windows.FILE_ATTRIBUTE_OFFLINE) != 0 {
		n.Flags |= fCloud
	}
	return n
}

// link dice si es una unión, un punto de montaje o un enlace simbólico.
func (e *rawEntry) link() bool {
	return e.attr&windows.FILE_ATTRIBUTE_REPARSE_POINT != 0 && (e.tag == reparseMountPoint || e.tag == reparseSymlink)
}
