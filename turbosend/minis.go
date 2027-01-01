package main

// Miniaturas de fotos y vídeos. Las hace este PC cuando alguien las va a ver (con las de
// Windows, las mismas que enseña el Explorador), de dos en dos y con un tope de memoria.

import (
	"bytes"
	"container/list"
	"encoding/base64"
	"errors"
	"fmt"
	"image"
	"image/draw"
	_ "image/gif"
	"image/jpeg"
	_ "image/png"
	"io"
	"net/http"
	"os"
	"path"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

const (
	miniPeq   = 320  // lado mayor de la miniatura
	miniGra   = 1600 // lado mayor de la foto en grande
	miniTope  = 32 << 20
	miniCola  = 64
	miniPlazo = 25 * time.Second
	miniCuant = 4 // por envío

	puntosPropia = 50_000_000 // tope de una foto de este PC…
	puntosSubida = 1 << 20    // …y de la que manda otra persona, que debería venir ya pequeña
)

var (
	extFoto  = extSet("jpg jpeg jfif png gif webp bmp tif tiff")
	extVideo = extSet("mp4 mov mkv avi webm wmv m4v mpg mpeg 3gp")
)

func extSet(s string) map[string]bool {
	m := map[string]bool{}
	for _, e := range strings.Fields(s) {
		m["."+e] = true
	}
	return m
}

// conMini: de ese archivo se puede enseñar una miniatura.
func conMini(rel string) bool {
	e := strings.ToLower(path.Ext(rel))
	return extFoto[e] || extVideo[e]
}

func esVideo(rel string) bool { return extVideo[strings.ToLower(path.Ext(rel))] }

var (
	errSinMini = errors.New("sin miniatura")
	errTarda   = errors.New("tarda demasiado")
)

type miniJob struct {
	key, path string
	lado      int
	done      chan struct{}
	data      []byte
}

type miniItem struct {
	key  string
	data []byte
}

type minis struct {
	mu      sync.Mutex
	hechas  map[string]*list.Element
	orden   *list.List // delante, lo último que se ha usado
	pesa    int
	curso   map[string]*miniJob
	cola    chan *miniJob
	indices map[string][]int // envío → cuáles se enseñan en su tarjeta
	abre    sync.Mutex       // abriendo una que ha mandado otra persona
}

func newMinis() *minis {
	return &minis{hechas: map[string]*list.Element{}, orden: list.New(), curso: map[string]*miniJob{}, indices: map[string][]int{}}
}

func (m *minis) lee(key string) ([]byte, bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if e := m.hechas[key]; e != nil {
		m.orden.MoveToFront(e)
		return e.Value.(*miniItem).data, true
	}
	return nil, false
}

func (m *minis) guarda(key string, data []byte) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if e := m.hechas[key]; e != nil {
		m.pesa += len(data) - len(e.Value.(*miniItem).data)
		e.Value.(*miniItem).data = data
		m.orden.MoveToFront(e)
	} else {
		m.hechas[key] = m.orden.PushFront(&miniItem{key, data})
		m.pesa += len(data) + len(key)
	}
	for m.pesa > miniTope && m.orden.Len() > 1 {
		e := m.orden.Back()
		it := e.Value.(*miniItem)
		m.orden.Remove(e)
		delete(m.hechas, it.key)
		m.pesa -= len(it.data) + len(it.key)
	}
}

// de da la miniatura de un archivo de este PC. Vacía y sin error: ese no tiene.
func (m *minis) de(p string, lado int) ([]byte, error) {
	st, err := os.Stat(p)
	if err != nil || st.IsDir() {
		return nil, errSinMini
	}
	key := fmt.Sprintf("%d|%d|%d|%s", lado, st.Size(), st.ModTime().UnixNano(), strings.ToLower(p))
	if b, ok := m.lee(key); ok {
		if len(b) == 0 {
			return nil, errSinMini
		}
		return b, nil
	}
	m.mu.Lock()
	if m.cola == nil {
		m.cola = make(chan *miniJob, miniCola)
		for range 2 {
			go m.obrero(m.cola)
		}
	}
	j, ya := m.curso[key]
	if !ya {
		j = &miniJob{key: key, path: p, lado: lado, done: make(chan struct{})}
		m.curso[key] = j
	}
	m.mu.Unlock()
	plazo := time.NewTimer(miniPlazo)
	defer plazo.Stop()
	if !ya {
		// Con la cola llena se espera a que haya hueco: rendirse dejaría la foto sin enseñar.
		select {
		case m.cola <- j:
		case <-plazo.C:
			m.mu.Lock()
			delete(m.curso, key)
			m.mu.Unlock()
			close(j.done)
			return nil, errTarda
		}
	}
	select {
	case <-j.done:
	case <-plazo.C:
		return nil, errTarda
	}
	if len(j.data) == 0 {
		return nil, errSinMini
	}
	return j.data, nil
}

func (m *minis) obrero(cola chan *miniJob) {
	runtime.LockOSThread()
	windows.CoInitializeEx(0, windows.COINIT_APARTMENTTHREADED|windows.COINIT_DISABLE_OLE1DDE)
	for j := range cola {
		func() {
			defer func() { recover() }() // un códec roto no se lleva la app por delante
			if img, err := miniDe(j.path, j.lado); err == nil {
				j.data = enJPEG(img, j.lado)
			}
		}()
		m.guarda(j.key, j.data)
		m.mu.Lock()
		delete(m.curso, j.key)
		m.mu.Unlock()
		close(j.done)
	}
}

func enJPEG(img image.Image, lado int) []byte {
	q := 74
	if lado > 1000 {
		q = 82
	}
	var b bytes.Buffer
	if jpeg.Encode(&b, img, &jpeg.Options{Quality: q}) != nil {
		return nil
	}
	return b.Bytes()
}

// miniDe hace la miniatura: con Windows, que sabe de vídeos y de fotos giradas, y si no
// puede, a mano.
func miniDe(p string, lado int) (image.Image, error) {
	if !enPruebas() {
		if img, err := miniWindows(p, lado); err == nil {
			return img, nil
		}
	}
	f, err := os.Open(p)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	return miniAMano(f, lado, puntosPropia)
}

// miniAMano abre la foto y la reduce. tope: cuántos puntos puede tener (abierta ocupa mucho
// más que el archivo, y uno pequeño puede decir que es enorme).
func miniAMano(f io.ReadSeeker, lado, tope int) (image.Image, error) {
	c, _, err := image.DecodeConfig(f)
	if err != nil {
		return nil, err
	}
	if c.Width <= 0 || c.Height <= 0 || c.Width*c.Height > tope {
		return nil, errSinMini
	}
	if _, err := f.Seek(0, io.SeekStart); err != nil {
		return nil, err
	}
	img, _, err := image.Decode(f)
	if err != nil {
		return nil, err
	}
	return encoge(img, lado), nil
}

// encoge reduce una imagen a lado como mucho, haciendo la media de lo que cae en cada punto,
// sobre blanco si tenía transparencia.
func encoge(img image.Image, lado int) image.Image {
	b := img.Bounds()
	w, h := b.Dx(), b.Dy()
	// enBlanco copia en dst las filas que empiezan en y.
	enBlanco := func(dst *image.RGBA, y int) {
		draw.Draw(dst, dst.Rect, image.White, image.Point{}, draw.Src)
		draw.Draw(dst, dst.Rect, img, b.Min.Add(image.Pt(0, y)), draw.Over)
	}
	if w <= lado && h <= lado {
		src := image.NewRGBA(image.Rect(0, 0, w, h))
		enBlanco(src, 0)
		return src
	}
	nw, nh := lado, max(1, h*lado/w)
	if h > w {
		nw, nh = max(1, w*lado/h), lado
	}
	dst := image.NewRGBA(image.Rect(0, 0, nw, nh))
	// Por tiras: una copia entera de una foto de móvil son 200 MB.
	tira := image.NewRGBA(image.Rect(0, 0, w, h/nh+1))
	for y := range nh {
		y0, y1 := y*h/nh, max((y+1)*h/nh, y*h/nh+1)
		src := tira.SubImage(image.Rect(0, 0, w, y1-y0)).(*image.RGBA)
		enBlanco(src, y0)
		for x := range nw {
			x0, x1 := x*w/nw, max((x+1)*w/nw, x*w/nw+1)
			var r, g, bl, n int
			for sy := range y1 - y0 {
				o := src.PixOffset(x0, sy)
				for sx := x0; sx < x1; sx++ {
					r, g, bl, n = r+int(src.Pix[o]), g+int(src.Pix[o+1]), bl+int(src.Pix[o+2]), n+1
					o += 4
				}
			}
			o := dst.PixOffset(x, y)
			dst.Pix[o], dst.Pix[o+1], dst.Pix[o+2], dst.Pix[o+3] = uint8(r/n), uint8(g/n), uint8(bl/n), 255
		}
	}
	return dst
}

// ---------- las de Windows ----------

var (
	gdi32                 = windows.NewLazySystemDLL("gdi32.dll")
	procSHCreateItem      = shell32.NewProc("SHCreateItemFromParsingName")
	procGetObject         = gdi32.NewProc("GetObjectW")
	procGetDIBits         = gdi32.NewProc("GetDIBits")
	procCreateCompatibleD = gdi32.NewProc("CreateCompatibleDC")
	procDeleteDC          = gdi32.NewProc("DeleteDC")
	procDeleteObject      = gdi32.NewProc("DeleteObject")
	iidImageFactory       = windows.GUID{Data1: 0xbcc18b79, Data2: 0xba16, Data3: 0x442f, Data4: [8]byte{0x80, 0xc4, 0x8a, 0x59, 0xc3, 0x0c, 0x46, 0x3b}}
)

// llama a una función de un objeto de Windows.
func llama(fn uintptr, args ...uintptr) uintptr {
	r, _, _ := syscall.SyscallN(fn, args...)
	return r
}

type comObj struct{ vtbl *[8]uintptr }

type bitmapT struct {
	Type, Width, Height, WidthBytes int32
	Planes, BitsPixel               uint16
	Bits                            uintptr
}

type bitmapInfo struct {
	Size                         uint32
	Width, Height                int32
	Planes, BitCount             uint16
	Compression, SizeImage       uint32
	XPels, YPels                 int32
	ClrUsed, ClrImportant, Color uint32
}

func miniWindows(p string, lado int) (image.Image, error) {
	w, err := windows.UTF16PtrFromString(p)
	if err != nil {
		return nil, err
	}
	var it *comObj
	hr, _, _ := procSHCreateItem.Call(uintptr(unsafe.Pointer(w)), 0, uintptr(unsafe.Pointer(&iidImageFactory)), uintptr(unsafe.Pointer(&it)))
	if int32(hr) < 0 || it == nil {
		return nil, errSinMini
	}
	defer llama(it.vtbl[2], uintptr(unsafe.Pointer(it))) // Release
	var hbm uintptr
	const soloMini = 0x08 // SIIGBF_THUMBNAILONLY: nada de iconos
	size := uintptr(uint32(lado)) | uintptr(uint32(lado))<<32
	if hr := llama(it.vtbl[3], uintptr(unsafe.Pointer(it)), size, soloMini, uintptr(unsafe.Pointer(&hbm))); int32(hr) < 0 || hbm == 0 {
		return nil, errSinMini
	}
	defer procDeleteObject.Call(hbm)
	var bm bitmapT
	if n, _, _ := procGetObject.Call(hbm, unsafe.Sizeof(bm), uintptr(unsafe.Pointer(&bm))); n == 0 || bm.Width <= 0 || bm.Height <= 0 || bm.Width > 8192 || bm.Height > 8192 {
		return nil, errSinMini
	}
	bi := bitmapInfo{Width: bm.Width, Height: -bm.Height, Planes: 1, BitCount: 32}
	bi.Size = 40
	img := image.NewRGBA(image.Rect(0, 0, int(bm.Width), int(bm.Height)))
	dc, _, _ := procCreateCompatibleD.Call(0)
	if dc == 0 {
		return nil, errSinMini
	}
	defer procDeleteDC.Call(dc)
	if n, _, _ := procGetDIBits.Call(dc, hbm, 0, uintptr(bm.Height), uintptr(unsafe.Pointer(&img.Pix[0])), uintptr(unsafe.Pointer(&bi)), 0); n == 0 {
		return nil, errSinMini
	}
	// Viene como azul, verde, rojo y transparencia (ya multiplicada). Sin transparencia,
	// ese cuarto va a cero en todos.
	conAlfa := false
	for i := 3; i < len(img.Pix); i += 4 {
		if img.Pix[i] != 0 {
			conAlfa = true
			break
		}
	}
	for i := 0; i < len(img.Pix); i += 4 {
		px := img.Pix[i : i+4 : i+4]
		var luz uint8
		if conAlfa {
			luz = 255 - px[3]
		}
		px[0], px[1], px[2], px[3] = sumaTope(px[2], luz), sumaTope(px[1], luz), sumaTope(px[0], luz), 255
	}
	if int(bm.Width) > lado || int(bm.Height) > lado {
		return encoge(img, lado), nil
	}
	return img, nil
}

func sumaTope(a, b uint8) uint8 {
	if n := int(a) + int(b); n < 255 {
		return uint8(n)
	}
	return 255
}

// ---------- cuáles se enseñan ----------

// tarjeta devuelve los índices de las fotos y vídeos que salen en la tarjeta de un envío.
func (m *minis) tarjeta(id string, n int, rel func(int) string) []int {
	if m == nil {
		return nil
	}
	m.mu.Lock()
	idx, ok := m.indices[id]
	m.mu.Unlock()
	if ok {
		return idx
	}
	for i := 0; i < n && len(idx) < miniCuant; i++ {
		if conMini(rel(i)) {
			idx = append(idx, i)
		}
	}
	m.mu.Lock()
	if len(m.indices) > 5000 {
		m.indices = map[string][]int{}
	}
	m.indices[id] = idx
	m.mu.Unlock()
	return idx
}

func (a *App) minisDe(sh *Share) []int {
	if !a.getSettings().Minis {
		return nil
	}
	return a.minis.tarjeta(sh.ID, len(sh.Files), func(i int) string { return sh.Files[i].Rel })
}

// ---------- las de lo que te ofrecen (las hace su navegador) ----------

const miniSubida = 300 << 10

func claveSubida(bid string, i int) string { return "in|" + bid + "|" + strconv.Itoa(i) }

// ofrecidas: de qué archivos de un envío entrante ha mandado miniatura quien lo ofrece.
func (m *minis) ofrecidas(bid string) []int {
	if m == nil {
		return nil
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.indices["in|"+bid]
}

func (m *minis) subida(bid string, i int, data []byte) error {
	// Se abre y se vuelve a hacer: lo que llega lo ha hecho otra persona.
	m.abre.Lock() // de una en una: nadie puede llenar la memoria mandando muchas a la vez
	img, err := miniAMano(bytes.NewReader(data), miniPeq, puntosSubida)
	m.abre.Unlock()
	if err != nil {
		return errSinMini
	}
	m.guarda(claveSubida(bid, i), enJPEG(img, miniPeq))
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, x := range m.indices["in|"+bid] {
		if x == i {
			return nil
		}
	}
	m.indices["in|"+bid] = append(slices.Clone(m.indices["in|"+bid]), i)
	return nil
}

// handleInMini recibe la miniatura de algo que ofrece un invitado.
func (p *PublicServer) handleInMini(w http.ResponseWriter, r *http.Request) {
	room, bid := r.PathValue("room"), r.PathValue("bid")
	me, err := p.member(r, "")
	if err != nil {
		jsonErr(w, 403, err.Error())
		return
	}
	i, err := strconv.Atoi(r.PathValue("i"))
	vale := false
	p.app.rooms.With(room, func(rm *Room) bool {
		b := rm.inBundle(bid)
		vale = err == nil && b != nil && b.From == me.PID && i >= 0 && i < len(b.Files) && conMini(b.Files[i].Rel)
		return false
	})
	ya := p.app.minis.ofrecidas(bid)
	if !vale || !p.app.getSettings().Minis || len(ya) >= miniCuant || !allow("mini|"+room+"|"+me.PID, 40, time.Minute) {
		w.WriteHeader(204) // no hace falta: su página no tiene que hacer nada
		return
	}
	http.NewResponseController(w).SetReadDeadline(time.Now().Add(upIdle))
	data, err := io.ReadAll(io.LimitReader(r.Body, miniSubida+1))
	if err != nil || len(data) > miniSubida || p.app.minis.subida(bid, i, data) != nil {
		jsonErr(w, 400, "miniatura no válida")
		return
	}
	p.app.emit("roomchg", room)
	w.WriteHeader(204)
}

// ---------- pedirlas ----------

func ladoDe(s string) int {
	if s == "g" {
		return miniGra
	}
	return miniPeq
}

// handleMini da la miniatura (o la foto en grande) de un archivo de un envío.
func (p *PublicServer) handleMini(w http.ResponseWriter, r *http.Request) {
	sh, i, ok := p.fileFor(w, r)
	if !ok {
		return
	}
	if !p.app.getSettings().Minis || !conMini(sh.Files[i].Rel) {
		http.Error(w, "sin miniatura", 404)
		return
	}
	b, err := p.app.minis.de(sh.Files[i].Path, ladoDe(r.URL.Query().Get("s")))
	if err != nil { // no sale: la página se queda con el icono
		w.Header().Set("Cache-Control", "no-store")
		w.WriteHeader(204)
		return
	}
	h := w.Header()
	h.Set("Content-Type", "image/jpeg")
	h.Set("Content-Length", strconv.Itoa(len(b)))
	h.Set("Cache-Control", "private, max-age=604800") // la dirección lleva la versión del archivo
	w.Write(b)
}

// Mini da a la ventana una miniatura como dirección «data:» («» si no hay). kind: out | in.
func (a *App) Mini(kind, room, bundle string, i int, grande bool) string {
	lado := miniPeq
	if grande {
		lado = miniGra
	}
	p := ""
	var data []byte
	if kind == "out" {
		if sh := a.shares.Get(bundle); sh != nil && i >= 0 && i < len(sh.Files) {
			p = sh.Files[i].Path
		}
	} else {
		a.rooms.With(room, func(r *Room) bool {
			if b := r.inBundle(bundle); b != nil && i >= 0 && i < len(b.Files) && b.Files[i].Done {
				p = b.Files[i].Final
			}
			return false
		})
		if p == "" {
			data, _ = a.minis.lee(claveSubida(bundle, i))
		}
	}
	if p != "" && conMini(p) {
		data, _ = a.minis.de(p, lado)
	}
	if len(data) == 0 {
		return ""
	}
	return "data:image/jpeg;base64," + base64.StdEncoding.EncodeToString(data)
}

func soloVideos(idx []int, rel func(int) string) []int {
	var out []int
	for _, i := range idx {
		if esVideo(rel(i)) {
			out = append(out, i)
		}
	}
	return out
}

// recibidas: de lo que ya está guardado, las que salen en su tarjeta.
func (m *minis) recibidas(b *InBundle) []int {
	n := 0
	for _, f := range b.Files {
		if f.Done {
			n++
		}
	}
	// Con lo guardado en la clave: si después se piden más, se vuelve a mirar.
	return m.tarjeta(fmt.Sprintf("done|%s|%d", b.ID, n), len(b.Files), func(i int) string {
		if !b.Files[i].Done {
			return ""
		}
		return b.Files[i].Rel
	})
}
