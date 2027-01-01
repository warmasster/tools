package main

import (
	"context"
	"errors"
	"io/fs"
	"math/rand"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

// Comprimir sin borrar, con la compresión que trae Windows 10 y 11 para los programas (la de
// «compact /exe»). Los archivos siguen en su sitio y se abren igual; al escribir en uno, Windows
// lo devuelve solo a como estaba.

const (
	fsctlSetBacking    = 0x9030C
	fsctlGetBacking    = 0x90310
	fsctlDeleteBacking = 0x90314
	wofAlgorithm       = 2       // XPRESS8K: buen ahorro y casi nada de trabajo al leer
	wofChunk           = 8 << 10 // Windows comprime por separado cada trozo de este tamaño
	compressMinFile    = 8 << 10
	compressSampleSize = 256 << 10
	compressSamples    = 128
)

// wofRequest: WOF_EXTERNAL_INFO y FILE_PROVIDER_EXTERNAL_INFO_V1 seguidos.
type wofRequest struct{ version, provider, fileVersion, algorithm, flags uint32 }

// Lo que ya viene comprimido no baja nada: ni se intenta.
var packed = map[string]bool{}

func init() {
	for _, e := range strings.Fields("mp4 mkv avi mov wmv webm m4v flv mpg mpeg m2ts jpg jpeg png gif webp heic heif avif jxl mp3 aac ogg m4a wma opus flac zip rar 7z gz tgz bz2 xz zst lz4 cab apk xapk nupkg whl jar docx xlsx pptx odt ods odp epub msix msixbundle appx appxbundle esd wim bk2 bik usm wem") {
		packed[e] = true
	}
}

// canCompress: solo en discos de este ordenador con NTFS.
func canCompress(path string) bool {
	vol := volumeOf(path)
	if windows.GetDriveType(ptr(vol)) != windows.DRIVE_FIXED {
		return false
	}
	_, fsName := volumeLabel(vol)
	return fsName == "NTFS"
}

type CompressPlan struct {
	Path     string `json:"path"`
	Name     string `json:"name"`
	Size     int64  `json:"size"`     // lo que miden los archivos
	OnDisk   int64  `json:"onDisk"`   // lo que ocupan ahora
	Files    int    `json:"files"`    // archivos que se comprimirían
	Save     int64  `json:"save"`     // lo que se ahorraría, según la muestra
	Done     int    `json:"done"`     // los que ya están comprimidos así
	Saved    int64  `json:"saved"`    // lo que se está ahorrando ya
	Free     int64  `json:"free"`     // lo libre en el disco: para descomprimir hace falta sitio
	Programs bool   `json:"programs"` // hay programas o juegos dentro
}

type wofFile struct {
	path string
	size int64
}

// compressible recorre la carpeta en el disco y reparte sus archivos: los que se pueden
// comprimir y los que ya lo están.
func (a *App) compressible(ctx context.Context, root string, p *CompressPlan) (todo, done []wofFile, err error) {
	last := time.Now()
	err = filepath.WalkDir(longPath(root), func(path string, d fs.DirEntry, err error) error {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if err != nil || d.IsDir() {
			return nil // sin permiso: esa parte se queda como está
		}
		st, e := d.Info()
		if e != nil {
			return nil
		}
		s, ok := st.Sys().(*syscall.Win32FileAttributeData)
		if !ok {
			return nil
		}
		size := st.Size()
		p.Size += size
		if time.Since(last) > 150*time.Millisecond {
			last = time.Now()
			emite(a.ctx, "work", WorkProgress{Phase: "mirando", Name: d.Name(), Files: len(todo) + len(done)})
		}
		ext := extOf(d.Name())
		p.Programs = p.Programs || ext == "exe"
		const odd = windows.FILE_ATTRIBUTE_REPARSE_POINT | windows.FILE_ATTRIBUTE_ENCRYPTED | windows.FILE_ATTRIBUTE_SPARSE_FILE | windows.FILE_ATTRIBUTE_COMPRESSED |
			windows.FILE_ATTRIBUTE_OFFLINE | windows.FILE_ATTRIBUTE_SYSTEM | attrRecallOnData | attrRecallOnOpen
		if s.FileAttributes&(windows.FILE_ATTRIBUTE_OFFLINE|attrRecallOnData|attrRecallOnOpen) != 0 {
			return nil // en la nube: no se toca, que lo bajaría
		}
		real := diskSize(path, size)
		p.OnDisk += real
		switch {
		case size < compressMinFile:
		case real < size && s.FileAttributes&(windows.FILE_ATTRIBUTE_SPARSE_FILE|windows.FILE_ATTRIBUTE_COMPRESSED) == 0 && isWof(path):
			done = append(done, wofFile{path, size})
			p.Saved += size - real
		case s.FileAttributes&odd == 0 && !packed[ext]:
			todo = append(todo, wofFile{path, size})
		}
		return nil
	})
	return todo, done, err
}

var procGetCompressedFileSizeW = windows.NewLazySystemDLL("kernel32.dll").NewProc("GetCompressedFileSizeW")

// diskSize es lo que ocupa de verdad un archivo.
func diskSize(path string, size int64) int64 {
	var high uint32
	r, _, err := procGetCompressedFileSizeW.Call(uintptr(unsafe.Pointer(ptr(longPath(path)))), uintptr(unsafe.Pointer(&high)))
	if uint32(r) == 0xFFFFFFFF && err != windows.ERROR_SUCCESS {
		return size
	}
	return int64(high)<<32 | int64(uint32(r))
}

func isWof(path string) bool {
	h, err := windows.CreateFile(ptr(longPath(path)), windows.FILE_READ_ATTRIBUTES, windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE|windows.FILE_SHARE_DELETE,
		nil, windows.OPEN_EXISTING, windows.FILE_FLAG_BACKUP_SEMANTICS, 0)
	if err != nil {
		return false
	}
	defer windows.CloseHandle(h)
	var out [64]byte
	var n uint32
	return windows.DeviceIoControl(h, fsctlGetBacking, nil, 0, &out[0], uint32(len(out)), &n, nil) == nil && n >= 8 && le32(out[:], 4) == 2
}

// wofChange comprime (o devuelve a como estaba) un archivo, sin cambiarle la fecha. Al cancelar,
// Windows deja el archivo como estaba.
func wofChange(ctx context.Context, path string, on bool) error {
	code := uint32(fsctlSetBacking)
	if !on {
		code = fsctlDeleteBacking
	}
	// Sin pedir permiso de escritura: con él, Windows descomprimiría el archivo entero al abrirlo.
	h, err := windows.CreateFile(ptr(longPath(path)), windows.GENERIC_READ|windows.FILE_WRITE_ATTRIBUTES, windows.FILE_SHARE_READ, nil, windows.OPEN_EXISTING,
		windows.FILE_FLAG_BACKUP_SEMANTICS|windows.FILE_FLAG_SEQUENTIAL_SCAN, 0)
	if err != nil {
		return err
	}
	defer windows.CloseHandle(h)
	var c, r, w windows.Filetime
	dated := windows.GetFileTime(h, &c, &r, &w) == nil
	req := wofRequest{1, 2, 1, wofAlgorithm, 0}
	in, size := (*byte)(unsafe.Pointer(&req)), uint32(unsafe.Sizeof(req))
	if !on {
		in, size = nil, 0
	}
	over := make(chan struct{})
	go func() {
		select {
		case <-over:
		case <-ctx.Done():
			for { // la orden puede no haber empezado todavía
				_ = windows.CancelIoEx(h, nil)
				select {
				case <-over:
					return
				case <-time.After(50 * time.Millisecond):
				}
			}
		}
	}()
	var n uint32
	err = windows.DeviceIoControl(h, code, in, size, nil, 0, &n, nil)
	close(over)
	if dated {
		_ = windows.SetFileTime(h, &c, &r, &w)
	}
	return err
}

// ---------- la prueba ----------

var (
	ntdll                 = windows.NewLazySystemDLL("ntdll.dll")
	procRtlCompressBuffer = ntdll.NewProc("RtlCompressBuffer")
	procRtlWorkSpace      = ntdll.NewProc("RtlGetCompressionWorkSpaceSize")
)

// ratioOf comprime en memoria un trozo, como lo haría Windows, y dice en cuánto se queda (1: igual).
func ratioOf(data []byte) float64 {
	const xpressHuff = 4
	var work, frag uint32
	if r, _, _ := procRtlWorkSpace.Call(xpressHuff, uintptr(unsafe.Pointer(&work)), uintptr(unsafe.Pointer(&frag))); r != 0 || len(data) == 0 {
		return 1
	}
	ws, out := make([]byte, work), make([]byte, wofChunk*2)
	var after int
	for at := 0; at < len(data); at += wofChunk {
		in := data[at:min(len(data), at+wofChunk)]
		var n uint32
		r, _, _ := procRtlCompressBuffer.Call(xpressHuff, uintptr(unsafe.Pointer(&in[0])), uintptr(len(in)), uintptr(unsafe.Pointer(&out[0])), uintptr(len(out)),
			4096, uintptr(unsafe.Pointer(&n)), uintptr(unsafe.Pointer(&ws[0])))
		if r != 0 || int(n) > len(in) {
			n = uint32(len(in))
		}
		after += int(n)
	}
	return float64(after) / float64(len(data))
}

func readAt(path string, at int64, buf []byte) int {
	h, err := windows.CreateFile(ptr(longPath(path)), windows.GENERIC_READ, windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE|windows.FILE_SHARE_DELETE,
		nil, windows.OPEN_EXISTING, windows.FILE_FLAG_RANDOM_ACCESS, 0)
	if err != nil {
		return 0
	}
	defer windows.CloseHandle(h)
	var n uint32
	ov := windows.Overlapped{Offset: uint32(at), OffsetHigh: uint32(at >> 32)}
	if windows.ReadFile(h, buf, &n, &ov) != nil {
		return 0
	}
	return int(n)
}

// CompressPlan mira una carpeta y prueba con unos trozos repartidos por ella cuánto se ahorraría.
// No cambia nada.
func (a *App) CompressPlan(id int32) (*CompressPlan, error) {
	path, err := a.compressPath(id)
	if err != nil {
		return nil, err
	}
	ctx, end, err := a.startWork()
	if err != nil {
		return nil, err
	}
	defer end()
	p := &CompressPlan{Path: path, Name: filepath.Base(path)}
	todo, done, err := a.compressible(ctx, path, p)
	if err != nil {
		return nil, errors.New("cancelado")
	}
	_, p.Free = diskSpace(volumeOf(path))
	p.Files, p.Done = len(todo), len(done)
	var total int64
	for _, f := range todo {
		total += f.size
	}
	if total == 0 {
		return p, nil
	}
	// Trozos al azar, con más probabilidad cuanto mayor es el archivo; siempre los mismos para
	// la misma carpeta, para que la cuenta no baile al volver a abrirla.
	rnd := rand.New(rand.NewSource(total))
	buf := make([]byte, compressSampleSize)
	var before, after float64
	for i := 0; i < compressSamples; i++ {
		if ctx.Err() != nil {
			return nil, errors.New("cancelado")
		}
		at := rnd.Int63n(total)
		for _, f := range todo {
			if at >= f.size {
				at -= f.size
				continue
			}
			n := readAt(f.path, max(0, min(at, f.size-compressSampleSize))&^4095, buf)
			before += float64(n)
			after += float64(n) * ratioOf(buf[:n])
			break
		}
		if i%8 == 0 {
			emite(a.ctx, "work", WorkProgress{Phase: "probando", Name: p.Name, Done: int64(i), Total: compressSamples})
		}
		if total <= compressSampleSize*2 && i >= 8 {
			break
		}
	}
	if before > 0 && after < before*0.98 {
		p.Save = int64(float64(total) * (1 - after/before))
	}
	return p, nil
}

func (a *App) compressPath(id int32) (string, error) {
	a.mu.RLock()
	defer a.mu.RUnlock()
	t, err := a.treeFor(id)
	if err != nil {
		return "", err
	}
	path := t.pathOf(id)
	switch {
	case !t.Nodes[id].dir() || t.Nodes[id].Flags&fLink != 0:
		return "", errors.New("Solo se pueden comprimir carpetas")
	case systemPlace(path):
		return "", errors.New("Esa carpeta es de Windows: ahí no se comprime nada")
	case !canCompress(path):
		return "", errors.New("Solo se puede comprimir en discos internos con formato NTFS")
	}
	return path, nil
}

type CompressResult struct {
	Files     int      `json:"files"`
	Saved     int64    `json:"saved"`   // lo que ha quedado libre (negativo al descomprimir)
	Skipped   int      `json:"skipped"` // en uso o sin permiso
	Cancelled bool     `json:"cancelled"`
	ID        int32    `json:"id"`
	Info      ScanInfo `json:"info"`
}

// Compress comprime los archivos de una carpeta, o los devuelve a como estaban si on es false.
func (a *App) Compress(id int32, on bool) (*CompressResult, error) {
	path, err := a.compressPath(id)
	if err != nil {
		return nil, err
	}
	ctx, end, err := a.startWork()
	if err != nil {
		return nil, err
	}
	defer end()
	a.opMu.Lock()
	defer a.opMu.Unlock()
	p := &CompressPlan{}
	files, done, err := a.compressible(ctx, path, p)
	if !on {
		files = done
		if _, free := diskSpace(volumeOf(path)); free < p.Saved+moveMargin {
			return nil, errors.New("No hay sitio en el disco para dejarla como estaba: hacen falta " + sizeText(p.Saved))
		}
	}
	res := &CompressResult{ID: id}
	if err == nil {
		a.changeAll(ctx, files, on, res)
	}
	res.Cancelled = ctx.Err() != nil

	a.mu.Lock()
	defer a.mu.Unlock()
	if a.tree != nil && a.tree.alive(id) && strings.EqualFold(a.tree.pathOf(id), path) {
		res.ID = refreshSubtree(a.tree, id)
		a.afterChange()
	}
	res.Info = a.info
	return res, nil
}

func (a *App) changeAll(ctx context.Context, files []wofFile, on bool, res *CompressResult) {
	phase, start := "comprimiendo", time.Now()
	if !on {
		phase = "descomprimiendo"
	}
	var total int64
	for _, f := range files {
		total += f.size
	}
	var bytes, saved atomic.Int64
	var count, changed, skipped atomic.Int32
	var name atomic.Pointer[string]
	tell := func() {
		n := ""
		if s := name.Load(); s != nil {
			n = *s
		}
		emite(a.ctx, "work", WorkProgress{Phase: phase, Name: n, Done: bytes.Load(), Total: total, Files: int(count.Load()), Of: len(files), Seconds: time.Since(start).Seconds()})
	}
	stop := tick(tell)
	ch := make(chan wofFile)
	var wg sync.WaitGroup
	for w := 0; w < 3; w++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for f := range ch {
				base := filepath.Base(f.path)
				name.Store(&base)
				before := diskSize(f.path, f.size)
				switch err := wofChange(ctx, f.path, on); {
				case err == nil:
					changed.Add(1)
					saved.Add(before - diskSize(f.path, f.size))
				case errors.Is(err, windows.ERROR_COMPRESSION_NOT_BENEFICIAL), errors.Is(err, windows.ERROR_OBJECT_NOT_EXTERNALLY_BACKED), ctx.Err() != nil:
				default:
					skipped.Add(1)
				}
				bytes.Add(f.size)
				count.Add(1)
			}
		}()
	}
	for _, f := range files {
		if ctx.Err() != nil {
			break
		}
		ch <- f
	}
	close(ch)
	wg.Wait()
	stop()
	res.Files, res.Saved, res.Skipped = int(changed.Load()), saved.Load(), int(skipped.Load())
}
