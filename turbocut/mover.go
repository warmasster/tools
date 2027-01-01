package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"
	"unsafe"

	"github.com/wailsapp/wails/v2/pkg/runtime"
	"golang.org/x/sys/windows"
)

// Mover a otro disco. El original no se toca hasta que la copia está entera, se ha vuelto a leer
// del otro disco y es idéntica byte a byte. Cancelar antes de eso borra la copia y ya está.

type MoveTarget struct {
	Path   string `json:"path"`
	Label  string `json:"label"`
	Kind   string `json:"kind"`
	Free   int64  `json:"free"`
	Total  int64  `json:"total"`
	Enough bool   `json:"enough"`
	Why    string `json:"why,omitempty"` // por qué no se puede ahí
}

type MovePlan struct {
	Size    int64        `json:"size"`
	Files   int          `json:"files"`
	Why     string       `json:"why,omitempty"`  // no se puede mover
	Note    string       `json:"note,omitempty"` // se puede, pero conviene saberlo
	Targets []MoveTarget `json:"targets"`
}

// MovePlan mira si lo elegido se puede mover, cuánto es y a qué discos.
func (a *App) MovePlan(ids []int32) (*MovePlan, error) {
	a.mu.RLock()
	defer a.mu.RUnlock()
	if a.tree == nil {
		return nil, errNoScan
	}
	t, p := a.tree, &MovePlan{Targets: []MoveTarget{}}
	ids = a.topmost(ids)
	if len(ids) == 0 {
		return nil, errors.New("No hay nada seleccionado")
	}
	var biggest int64
	exe := false
	for _, id := range ids {
		if why := a.stays(t, id); why != "" {
			p.Why = "«" + t.name(id) + "» no se puede mover. " + why + "."
			return p, nil
		}
		t.preorder(id, func(n int32) bool {
			nd := &t.Nodes[n]
			if nd.dir() {
				exe = exe || holdsProgram(t, n)
				return true
			}
			p.Files++
			p.Size += nd.Size
			biggest = max(biggest, nd.Size)
			return false
		})
	}
	if exe {
		p.Note = "Dentro hay algún programa. Si lo abres con un acceso directo, tendrás que volver a crearlo."
	}
	if od := env("OneDrive"); od != "" && inside(strings.ToLower(t.pathOf(ids[0])), od) {
		p.Note = "Está en tu OneDrive: al sacarlo de ahí, deja de estar también en la nube."
	}
	for _, d := range a.otherDrives(t.RootPath, true) {
		m := MoveTarget{Path: d.Path, Label: d.Label, Kind: d.Kind, Free: d.Free, Total: d.Total}
		m.Why = noRoom(d.Path, d.FS, d.Free, p.Size, biggest)
		m.Enough = m.Why == ""
		p.Targets = append(p.Targets, m)
	}
	return p, nil
}

const moveMargin = 100 << 20 // siempre se deja algo libre en el otro disco

func noRoom(path, fsName string, free, size, biggest int64) string {
	switch {
	case size+moveMargin > free:
		return "No cabe"
	case strings.HasPrefix(fsName, "FAT") && biggest >= 4<<30:
		return "Ese disco no admite archivos de más de 4 GB"
	}
	return ""
}

// PickMoveFolder pregunta en qué carpeta dejarlo.
func (a *App) PickMoveFolder() (string, error) { return askFolder(a.ctx) }

var askFolder = func(ctx context.Context) (string, error) {
	return runtime.OpenDirectoryDialog(ctx, runtime.OpenDialogOptions{Title: "¿Dónde lo dejo?", CanCreateDirectories: true})
}

type MoveResult struct {
	Moved     int       `json:"moved"`
	Size      int64     `json:"size"`  // lo que ha quedado libre
	Paths     []string  `json:"paths"` // dónde está ahora cada cosa
	Cancelled bool      `json:"cancelled"`
	Failed    []Failure `json:"failed"`
	Removed   []int32   `json:"removed"`
	Info      ScanInfo  `json:"info"`
}

// Move lleva los elementos a la carpeta dest de otro disco.
func (a *App) Move(ids []int32, dest string) (*MoveResult, error) {
	ctx, end, err := a.startWork()
	if err != nil {
		return nil, err
	}
	defer end()
	a.opMu.Lock()
	defer a.opMu.Unlock()
	res := &MoveResult{Paths: []string{}, Failed: []Failure{}, Removed: []int32{}}

	a.mu.RLock()
	if a.tree == nil {
		a.mu.RUnlock()
		return nil, errNoScan
	}
	t, m := a.tree, a.measureFn()
	ids = a.topmost(ids)
	srcs, sizes := make([]string, len(ids)), make([]int64, len(ids))
	why := ""
	for i, id := range ids {
		srcs[i], sizes[i] = t.pathOf(id), m(&t.Nodes[id])
		if w := a.stays(t, id); w != "" && why == "" {
			why = "«" + t.name(id) + "» no se puede mover. " + w + "."
		}
	}
	a.mu.RUnlock()
	dest = cleanRoot(dest)
	switch st, err := os.Stat(longPath(dest)); {
	case len(ids) == 0:
		return nil, errors.New("No hay nada seleccionado")
	case why != "":
		return nil, errors.New(why)
	case err != nil || !st.IsDir() || !filepath.IsAbs(dest):
		return nil, errors.New("No se puede abrir la carpeta de destino")
	case sameVolume(dest, srcs[0]):
		return nil, errors.New("Esa carpeta está en el mismo disco: moverlo ahí no libera nada")
	}

	mv := &mover{ctx: ctx, start: time.Now(), emit: func(p WorkProgress) { emite(a.ctx, "work", p) }}
	plans := make([]*moveJob, len(srcs))
	var biggest int64
	for i, src := range srcs {
		mv.name = filepath.Base(src)
		j, err := mv.plan(src)
		if ctx.Err() != nil {
			a.mu.RLock()
			defer a.mu.RUnlock()
			res.Cancelled, res.Info = true, a.info
			return res, nil
		}
		if err != nil {
			return nil, err
		}
		plans[i] = j
		mv.total += j.size
		mv.of += j.files
		biggest = max(biggest, j.biggest)
	}
	_, fsName := volumeLabel(volumeOf(dest))
	if _, free := diskSpace(volumeOf(dest)); noRoom(dest, fsName, free, mv.total, biggest) != "" {
		return nil, errors.New(noRoom(dest, fsName, free, mv.total, biggest) + " en " + dest)
	}
	for i, j := range plans {
		to, left, err := mv.move(j, dest)
		if errors.Is(err, context.Canceled) {
			res.Cancelled = true
			break
		}
		if err != nil {
			f := Failure{Path: j.src, Reason: err.Error()}
			if errors.Is(err, errInUse) {
				f.Apps = lockingApps(remainingFiles(j.src, 200))
			}
			res.Failed = append(res.Failed, f)
			continue
		}
		if left != "" {
			res.Failed = append(res.Failed, Failure{Path: left, Reason: "La copia está entera en " + to + ", pero aquí ha quedado algo del original que no se ha podido borrar"})
		}
		res.Moved++
		res.Size += sizes[i]
		res.Paths = append(res.Paths, to)
		res.Removed = append(res.Removed, ids[i])
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.tree == t {
		for _, id := range res.Removed {
			if t.alive(id) {
				t.remove(id)
			}
		}
		for _, f := range res.Failed {
			t.addPath(f.Path)
		}
		a.afterChange()
	}
	res.Info = a.info
	return res, nil
}

// ---------- el trabajo ----------

type moveEntry struct {
	rel                      string // relativa a lo que se mueve («» es él mismo)
	dir                      bool
	size                     int64
	attr                     uint32
	created, changed, opened syscall.Filetime
}

type moveJob struct {
	src     string
	entries []moveEntry // cada carpeta va delante de lo que lleva dentro
	size    int64
	biggest int64
	files   int
}

var (
	errInUse   = errors.New("Lo tiene abierto otro programa. No se ha movido nada")
	errChanged = errors.New("Ha cambiado mientras se copiaba, así que se queda donde estaba. Vuelve a intentarlo cuando nada lo esté usando")
)

// plan es planMove diciendo cuánto lleva mirado (con cientos de miles de archivos tarda un rato) y
// dejándose cancelar.
func (m *mover) plan(src string) (*moveJob, error) {
	return planMove(src, func(files int) bool {
		if time.Since(m.last) > 120*time.Millisecond {
			m.last = time.Now()
			m.emit(WorkProgress{Phase: "mirando", Name: m.name, Files: m.of + files})
		}
		return m.ctx.Err() == nil
	})
}

// planMove apunta todo lo que hay que copiar. Si hay algo que no se puede llevar tal cual, no
// se empieza. step dice si se sigue.
func planMove(src string, step func(files int) bool) (*moveJob, error) {
	j := &moveJob{src: src}
	base := longPath(src)
	err := filepath.WalkDir(base, func(p string, d fs.DirEntry, err error) error {
		if step != nil && !step(j.files) {
			return context.Canceled
		}
		if err != nil {
			return fmt.Errorf("No se puede leer %s: no se ha movido nada", strings.TrimPrefix(p, `\\?\`))
		}
		st, err := d.Info()
		if err != nil {
			return errChanged
		}
		s, ok := st.Sys().(*syscall.Win32FileAttributeData)
		if !ok {
			return errors.New("Windows no da los datos de «" + d.Name() + "»: no se ha movido nada")
		}
		if s.FileAttributes&windows.FILE_ATTRIBUTE_REPARSE_POINT != 0 {
			return errors.New("«" + d.Name() + "» es un enlace a otro sitio: movido, dejaría de funcionar. No se ha movido nada")
		}
		if s.FileAttributes&(attrRecallOnData|attrRecallOnOpen|windows.FILE_ATTRIBUTE_OFFLINE) != 0 {
			return errors.New("«" + d.Name() + "» solo está en la nube: descárgalo antes. No se ha movido nada")
		}
		e := moveEntry{rel: strings.TrimPrefix(strings.TrimPrefix(p, base), `\`), dir: d.IsDir(), attr: s.FileAttributes,
			created: s.CreationTime, changed: s.LastWriteTime, opened: s.LastAccessTime}
		if !e.dir {
			e.size = st.Size()
			j.size += e.size
			j.biggest = max(j.biggest, e.size)
			j.files++
		}
		j.entries = append(j.entries, e)
		return nil
	})
	return j, err
}

// same dice si lo de ahora es lo mismo que se apuntó antes de copiar.
func (j *moveJob) same(now *moveJob) bool {
	if len(j.entries) != len(now.entries) {
		return false
	}
	for i := range j.entries {
		x, y := &j.entries[i], &now.entries[i]
		if x.rel != y.rel || x.dir != y.dir || x.size != y.size || !x.dir && x.changed != y.changed {
			return false
		}
	}
	return true
}

type mover struct {
	ctx   context.Context
	start time.Time
	emit  func(WorkProgress)
	total int64
	of    int

	done  atomic.Int64 // cada byte cuenta dos veces: al copiarlo y al comprobarlo
	files int
	last  time.Time
	name  string
}

func (m *mover) tell(phase string, force bool) {
	if !force && time.Since(m.last) < 120*time.Millisecond {
		return
	}
	m.last = time.Now()
	m.emit(WorkProgress{Phase: phase, Name: m.name, Done: m.done.Load() / 2, Total: m.total, Files: m.files, Of: m.of, Seconds: time.Since(m.start).Seconds()})
}

func rename(from, to string) error {
	return windows.MoveFileEx(ptr(longPath(from)), ptr(longPath(to)), 0) // sin permiso para pisar nada
}

// move lleva una cosa. left es lo que no se ha podido quitar del sitio de antes, si queda algo.
func (m *mover) move(j *moveJob, dest string) (to, left string, err error) {
	name := filepath.Base(j.src)
	m.name = name
	temp := freeName(joinPath(dest, name), "copiando")
	drop := func(p string) { removeAllParallel([]string{longPath(p)}) }
	defer func() {
		if err != nil {
			drop(temp)
			if m.ctx.Err() != nil {
				err = context.Canceled
			}
		}
	}()
	m.tell("copiando", true)
	for i := range j.entries {
		e := &j.entries[i]
		if err := m.ctx.Err(); err != nil {
			return "", "", err
		}
		from, into := j.src, temp
		if e.rel != "" {
			from, into = joinPath(j.src, e.rel), joinPath(temp, e.rel)
			m.name = filepath.Base(e.rel)
		}
		if e.dir {
			if err := os.Mkdir(longPath(into), 0o755); err != nil {
				return "", "", destError(err, dest)
			}
			continue
		}
		if err := m.copyFile(from, into, e); err != nil {
			return "", "", destError(err, dest)
		}
		m.files++
		m.tell("copiando", false)
	}
	for i := len(j.entries) - 1; i >= 0; i-- { // las fechas de las carpetas, cuando ya no se escribe en ellas
		if e := &j.entries[i]; e.dir {
			stamp(joinPath(temp, e.rel), e)
		}
	}
	now, err := planMove(j.src, func(int) bool { return m.ctx.Err() == nil })
	if err != nil || !j.same(now) {
		return "", "", errChanged
	}
	if err := m.ctx.Err(); err != nil {
		return "", "", err
	}

	// Desde aquí ya no se cancela: la copia está entera y comprobada.
	m.name = name
	m.tell("quitando", true)
	to = joinPath(dest, name)
	if exists(to) {
		to = freeName(to, "")
	}
	if err := rename(temp, to); err != nil {
		return "", "", destError(err, dest)
	}
	// Cambiar de nombre el original de una vez dice si alguien lo está usando, antes de borrar nada.
	parked := freeName(j.src, "ya movido")
	if err := rename(j.src, parked); err != nil {
		drop(to)
		if errors.Is(err, windows.ERROR_SHARING_VIOLATION) || errors.Is(err, windows.ERROR_ACCESS_DENIED) {
			return "", "", errInUse
		}
		return "", "", fmt.Errorf("Windows no deja quitarlo de su sitio (%w). No se ha movido nada", err)
	}
	// Última mirada antes de borrar: si justo ahora ha entrado algo nuevo, manda el original.
	if now, err := planMove(parked, nil); err != nil || !j.same(now) {
		if err := rename(parked, j.src); err != nil {
			return to, parked, nil // ni se borra ni se puede devolver: se dice dónde está cada cosa
		}
		drop(to)
		return "", "", errChanged
	}
	drop(parked)
	if exists(parked) {
		return to, parked, nil
	}
	return to, "", nil
}

func destError(err error, dest string) error {
	switch {
	case errors.Is(err, context.Canceled), errors.Is(err, errDiffers):
		return err
	case errors.Is(err, windows.ERROR_DISK_FULL), errors.Is(err, windows.ERROR_HANDLE_DISK_FULL):
		return errors.New("Se ha llenado el disco de destino. No se ha movido nada")
	case errors.Is(err, windows.ERROR_ACCESS_DENIED):
		return errors.New("Windows no da permiso para leerlo o para escribir en " + dest + ": prueba con otra carpeta. No se ha movido nada")
	case errors.Is(err, windows.ERROR_SHARING_VIOLATION), errors.Is(err, windows.ERROR_LOCK_VIOLATION):
		return errInUse
	case errors.Is(err, windows.ERROR_NOT_READY), errors.Is(err, windows.ERROR_DEVICE_NOT_CONNECTED), errors.Is(err, windows.ERROR_PATH_NOT_FOUND), errors.Is(err, windows.ERROR_NO_SUCH_DEVICE):
		return errors.New("El disco de destino ha dejado de contestar. No se ha movido nada")
	}
	return fmt.Errorf("No se ha podido copiar (%w). No se ha movido nada", err)
}

var errDiffers = errors.New("La copia no es idéntica al original: puede que el disco de destino falle. No se ha movido nada")

func stamp(path string, e *moveEntry) {
	p := ptr(longPath(path))
	if h, err := windows.CreateFile(p, windows.FILE_WRITE_ATTRIBUTES, windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE|windows.FILE_SHARE_DELETE,
		nil, windows.OPEN_EXISTING, windows.FILE_FLAG_BACKUP_SEMANTICS, 0); err == nil {
		c, a, w := windows.Filetime(e.created), windows.Filetime(e.opened), windows.Filetime(e.changed)
		_ = windows.SetFileTime(h, &c, &a, &w)
		windows.CloseHandle(h)
	}
	const keep = windows.FILE_ATTRIBUTE_READONLY | windows.FILE_ATTRIBUTE_HIDDEN | windows.FILE_ATTRIBUTE_SYSTEM | windows.FILE_ATTRIBUTE_ARCHIVE | windows.FILE_ATTRIBUTE_NOT_CONTENT_INDEXED
	if a := e.attr & keep; a != 0 {
		_ = windows.SetFileAttributes(p, a)
	}
}

var procCopyFileExW = windows.NewLazySystemDLL("kernel32.dll").NewProc("CopyFileExW")

// copyFile copia un archivo con sus fechas y lo compara con el original, leyéndolo otra vez del
// disco de destino y no de la memoria.
func (m *mover) copyFile(from, to string, e *moveEntry) error {
	base := m.done.Load()
	err := copyWithProgress(from, to, func(n int64) bool {
		m.done.Store(base + n)
		m.tell("copiando", false)
		return m.ctx.Err() == nil
	})
	if m.ctx.Err() != nil {
		return context.Canceled
	}
	if err != nil {
		return err
	}
	m.done.Store(base + e.size)
	var sums [2][]byte
	var errs [2]error
	var read atomic.Int64
	var wg sync.WaitGroup
	wg.Add(1)
	go func() {
		defer wg.Done()
		sums[0], errs[0] = hashFile(m.ctx, from, false, nil)
	}()
	stop := make(chan struct{})
	ticked := make(chan struct{})
	go func() {
		defer close(ticked)
		t := time.NewTicker(120 * time.Millisecond)
		defer t.Stop()
		for {
			select {
			case <-stop:
				return
			case <-t.C:
				m.done.Store(base + e.size + read.Load())
				m.tell("copiando", false)
			}
		}
	}()
	sums[1], errs[1] = hashFile(m.ctx, to, true, &read)
	wg.Wait()
	close(stop)
	<-ticked
	if m.ctx.Err() != nil {
		return context.Canceled
	}
	for _, err := range errs {
		if err != nil {
			return err
		}
	}
	if !bytes.Equal(sums[0], sums[1]) {
		return errDiffers
	}
	m.done.Store(base + 2*e.size)
	stamp(to, e)
	return nil
}

// Windows avisa de por dónde va la copia llamando a una sola función: copies dice de quién es.
var (
	copies   sync.Map // número → func(copiado) seguir
	copySeq  atomic.Uintptr
	copyCall = sync.OnceValue(func() uintptr {
		return windows.NewCallback(func(total, done, streamSize, streamDone, stream, reason, src, dst, id uintptr) uintptr {
			if f, ok := copies.Load(id); ok && !f.(func(int64) bool)(int64(done)) {
				return 1 // PROGRESS_CANCEL: Windows borra lo que llevara copiado
			}
			return 0
		})
	})
)

func copyWithProgress(from, to string, step func(int64) bool) error {
	id := copySeq.Add(1)
	copies.Store(id, step)
	defer copies.Delete(id)
	const failIfExists = 1
	r, _, err := procCopyFileExW.Call(uintptr(unsafe.Pointer(ptr(longPath(from)))), uintptr(unsafe.Pointer(ptr(longPath(to)))), copyCall(), id, 0, failIfExists)
	if r == 0 {
		return err
	}
	return nil
}

// hashFile lee un archivo entero. Con direct, sin pasar por la memoria de Windows: lo que se lee
// es lo que de verdad ha quedado escrito en el disco.
func hashFile(ctx context.Context, path string, direct bool, read *atomic.Int64) ([]byte, error) {
	const block = 1 << 20
	open := func(flags uint32) (windows.Handle, error) {
		return windows.CreateFile(ptr(longPath(path)), windows.GENERIC_READ, windows.FILE_SHARE_READ, nil, windows.OPEN_EXISTING, flags, 0)
	}
	h, err := windows.InvalidHandle, error(nil)
	if direct {
		h, err = open(windows.FILE_FLAG_NO_BUFFERING | windows.FILE_FLAG_SEQUENTIAL_SCAN)
	}
	if !direct || err != nil { // algunas unidades de red no saben leer así
		if h, err = open(windows.FILE_FLAG_SEQUENTIAL_SCAN); err != nil {
			return nil, err
		}
	}
	f := os.NewFile(uintptr(h), path)
	defer f.Close()
	raw := make([]byte, block+4096)
	buf := raw[(4096-int(uintptr(unsafe.Pointer(&raw[0]))%4096))%4096:][:block] // alineado, como pide NO_BUFFERING
	sum := sha256.New()
	for {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		n, err := f.Read(buf)
		sum.Write(buf[:n])
		if read != nil {
			read.Add(int64(n))
		}
		if errors.Is(err, io.EOF) || err == nil && n < block && (direct || n == 0) { // sin la memoria de por medio, tras el último trozo ya no se puede leer más
			return sum.Sum(nil), nil
		}
		if err != nil {
			return nil, err
		}
	}
}
