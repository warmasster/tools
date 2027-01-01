package ocr

import (
	"errors"
	"fmt"
	"runtime"
	"syscall"
	"time"
	"unsafe"
)

// Lo justo de Windows Runtime para llegar a Windows.Media.Ocr sin librerías. Cada objeto es
// un puntero a una tabla de funciones: las tres primeras son las de siempre (preguntar por
// otra cara, coger y soltar), las tres siguientes son iguales en todos, y a partir de la 6
// van las suyas, en el orden en que las declara Windows.

var (
	combase = syscall.NewLazyDLL("combase.dll")

	pRoInitialize   = combase.NewProc("RoInitialize")
	pRoGetFactory   = combase.NewProc("RoGetActivationFactory")
	pCreateString   = combase.NewProc("WindowsCreateString")
	pDeleteString   = combase.NewProc("WindowsDeleteString")
	pStringRawBufer = combase.NewProc("WindowsGetStringRawBuffer")
)

type guid struct {
	a    uint32
	b, c uint16
	d    [8]byte
}

var (
	iidOcrEngineStatics      = guid{0x5bffa85a, 0x3384, 0x3540, [8]byte{0x99, 0x40, 0x69, 0x91, 0x20, 0xd4, 0x28, 0xa8}}
	iidSoftwareBitmapStatics = guid{0xdf0385db, 0x672f, 0x4a9d, [8]byte{0x80, 0x6e, 0xc2, 0x44, 0x2f, 0x34, 0x3e, 0x86}}
	iidBufferFactory         = guid{0x71af914d, 0xc10f, 0x484b, [8]byte{0xbc, 0x50, 0x14, 0xbc, 0x62, 0x3b, 0x3a, 0x27}}
	iidBufferByteAccess      = guid{0x905a0fef, 0xbc53, 0x11df, [8]byte{0x8c, 0x49, 0x00, 0x1e, 0x4f, 0xc6, 0x86, 0xda}}
	iidAsyncInfo             = guid{0x00000036, 0x0000, 0x0000, [8]byte{0xc0, 0, 0, 0, 0, 0, 0, 0x46}}
)

const (
	pixelGray8 = 62 // BitmapPixelFormat.Gray8

	asyncStarted   = 0
	asyncCompleted = 1
)

// obj es un objeto de Windows.
type obj struct{ p unsafe.Pointer }

func hr(r uintptr, que string) error {
	if int32(r) < 0 {
		return fmt.Errorf("%s (0x%08X)", que, uint32(r))
	}
	return nil
}

// call llama a la función número i de un objeto.
//
//go:uintptrescapes
func (o obj) call(i int, args ...uintptr) error {
	tabla := *(*unsafe.Pointer)(o.p)
	fn := *(*uintptr)(unsafe.Add(tabla, uintptr(i)*unsafe.Sizeof(uintptr(0))))
	r, _, _ := syscall.SyscallN(fn, append([]uintptr{uintptr(o.p)}, args...)...)
	return hr(r, "el lector de textos de Windows ha fallado")
}

func (o obj) release() {
	if o.p != nil {
		_ = o.call(2)
	}
}

// get es call para las funciones que solo devuelven otro objeto.
func (o obj) get(i int) (obj, error) {
	var out unsafe.Pointer
	err := o.call(i, uintptr(unsafe.Pointer(&out)))
	return obj{out}, err
}

func (o obj) as(iid *guid) (obj, error) {
	var out unsafe.Pointer
	err := o.call(0, uintptr(unsafe.Pointer(iid)), uintptr(unsafe.Pointer(&out)))
	return obj{out}, err
}

func (o obj) uint(i int) (int, error) {
	var n uint32
	err := o.call(i, uintptr(unsafe.Pointer(&n)))
	return int(n), err
}

func (o obj) text(i int) (string, error) {
	var h unsafe.Pointer
	if err := o.call(i, uintptr(unsafe.Pointer(&h))); err != nil || h == nil {
		return "", err
	}
	defer pDeleteString.Call(uintptr(h))
	var n uint32
	p, _, _ := pStringRawBufer.Call(uintptr(h), uintptr(unsafe.Pointer(&n)))
	if p == 0 || n == 0 {
		return "", nil
	}
	return syscall.UTF16ToString(unsafe.Slice((*uint16)(*(*unsafe.Pointer)(unsafe.Pointer(&p))), n)), nil
}

// each recorre una lista (IVectorView).
func (o obj) each(fn func(obj) error) error {
	n, err := o.uint(7)
	if err != nil {
		return err
	}
	for i := 0; i < n; i++ {
		var out unsafe.Pointer
		if err := o.call(6, uintptr(i), uintptr(unsafe.Pointer(&out))); err != nil {
			return err
		}
		x := obj{out}
		err := fn(x)
		x.release()
		if err != nil {
			return err
		}
	}
	return nil
}

func factory(clase string, iid *guid) (obj, error) {
	u, err := syscall.UTF16FromString(clase)
	if err != nil {
		return obj{}, err
	}
	var h unsafe.Pointer
	if r, _, _ := pCreateString.Call(uintptr(unsafe.Pointer(&u[0])), uintptr(len(u)-1), uintptr(unsafe.Pointer(&h))); int32(r) < 0 {
		return obj{}, hr(r, "Windows no contesta")
	}
	defer pDeleteString.Call(uintptr(h))
	var out unsafe.Pointer
	r, _, _ := pRoGetFactory.Call(uintptr(h), uintptr(unsafe.Pointer(iid)), uintptr(unsafe.Pointer(&out)))
	return obj{out}, hr(r, "este Windows no trae el lector de textos")
}

// lector es lo que se queda abierto entre una lectura y la siguiente.
type lector struct {
	motores obj
	bitmaps obj
	bufers  obj
	por     map[string]obj // el motor de cada idioma
	idiomas []Language
	tope    int
}

func abre() (*lector, error) {
	if err := pRoGetFactory.Find(); err != nil {
		return nil, errors.New("este Windows no trae el lector de textos (hace falta Windows 10 o 11)")
	}
	pRoInitialize.Call(1) // si ya lo estaba, da igual
	l := &lector{por: map[string]obj{}}
	var err error
	if l.motores, err = factory("Windows.Media.Ocr.OcrEngine", &iidOcrEngineStatics); err != nil {
		return nil, err
	}
	if l.bitmaps, err = factory("Windows.Graphics.Imaging.SoftwareBitmap", &iidSoftwareBitmapStatics); err != nil {
		return nil, err
	}
	if l.bufers, err = factory("Windows.Storage.Streams.Buffer", &iidBufferFactory); err != nil {
		return nil, err
	}
	if l.tope, err = l.motores.uint(6); err != nil {
		return nil, err
	}
	return l, l.mira()
}

// mira apunta qué idiomas sabe leer este Windows ahora mismo y prepara su motor.
func (l *lector) mira() error {
	lista, err := l.motores.get(7)
	if err != nil {
		return err
	}
	defer lista.release()
	l.idiomas = nil
	return lista.each(func(x obj) error {
		tag, err := x.text(6)
		if err != nil {
			return err
		}
		nombre, _ := x.text(7)
		if _, ok := l.por[tag]; !ok {
			var m unsafe.Pointer
			if l.motores.call(9, uintptr(x.p), uintptr(unsafe.Pointer(&m))) != nil || m == nil {
				return nil // está en la lista pero no se deja abrir: como si no estuviera
			}
			l.por[tag] = obj{m}
		}
		l.idiomas = append(l.idiomas, Language{Tag: tag, Name: nombre})
		return nil
	})
}

// bitmap mete una imagen en grises en un objeto de Windows.
func (l *lector) bitmap(g gris) (obj, error) {
	var b unsafe.Pointer
	if err := l.bufers.call(6, uintptr(len(g.pix)), uintptr(unsafe.Pointer(&b))); err != nil {
		return obj{}, err
	}
	buf := obj{b}
	defer buf.release()
	acc, err := buf.as(&iidBufferByteAccess)
	if err != nil {
		return obj{}, err
	}
	defer acc.release()
	var dst unsafe.Pointer
	if err := acc.call(3, uintptr(unsafe.Pointer(&dst))); err != nil {
		return obj{}, err
	}
	copy(unsafe.Slice((*byte)(dst), len(g.pix)), g.pix)
	if err := buf.call(8, uintptr(len(g.pix))); err != nil {
		return obj{}, err
	}
	var out unsafe.Pointer
	err = l.bitmaps.call(9, uintptr(buf.p), pixelGray8, uintptr(g.w), uintptr(g.h), uintptr(unsafe.Pointer(&out)))
	return obj{out}, err
}

// lee pasa el lector de un idioma por una imagen en grises.
func (l *lector) lee(motor obj, g gris) ([]Line, error) {
	bmp, err := l.bitmap(g)
	if err != nil {
		return nil, err
	}
	defer bmp.release()
	var o unsafe.Pointer
	if err := motor.call(6, uintptr(bmp.p), uintptr(unsafe.Pointer(&o))); err != nil {
		return nil, err
	}
	op := obj{o}
	defer op.release()
	info, err := op.as(&iidAsyncInfo)
	if err != nil {
		return nil, err
	}
	defer info.release()
	for fin := time.Now().Add(plazo); ; time.Sleep(time.Millisecond) {
		st, err := info.uint(7)
		if err != nil {
			return nil, err
		}
		if st == asyncCompleted {
			break
		}
		if st != asyncStarted {
			return nil, errors.New("el lector de textos de Windows ha fallado")
		}
		if time.Now().After(fin) {
			_ = info.call(9)
			return nil, errors.New("el lector de textos de Windows no contesta")
		}
	}
	res, err := op.get(8)
	if err != nil {
		return nil, err
	}
	defer res.release()
	ls, err := res.get(6)
	if err != nil {
		return nil, err
	}
	defer ls.release()
	var out []Line
	err = ls.each(func(x obj) error {
		ln := Line{}
		if ln.Text, err = x.text(7); err != nil {
			return err
		}
		ws, err := x.get(6)
		if err != nil {
			return err
		}
		defer ws.release()
		err = ws.each(func(w obj) error {
			var r struct{ x, y, w, h float32 }
			if err := w.call(6, uintptr(unsafe.Pointer(&r))); err != nil {
				return err
			}
			t, err := w.text(7)
			ln.Words = append(ln.Words, Word{Text: t, Rect: g.vuelta(float64(r.x), float64(r.y), float64(r.w), float64(r.h))})
			return err
		})
		out = append(out, ln)
		return err
	})
	return out, err
}

// Windows ata estos objetos al hilo que los crea: todo pasa por uno solo, que se abre la
// primera vez que hace falta y ya no se cierra.
type encargo struct {
	fn    func(*lector) error
	error chan error
}

func trabaja(cola <-chan encargo) {
	runtime.LockOSThread()
	var l *lector
	for e := range cola {
		var err error
		if l == nil {
			l, err = abre()
		}
		if err == nil {
			err = e.fn(l)
		} else {
			l = nil // que se pueda volver a intentar
		}
		e.error <- err
	}
}
