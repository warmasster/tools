package main

// La ventana de elegir carpeta y la Papelera, con las interfaces COM de Windows a mano
// para no traer ninguna librería.

import (
	"errors"
	"log"
	"os"
	"runtime"
	"sync"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
)

var (
	ole32   = windows.NewLazySystemDLL("ole32.dll")
	shell32 = windows.NewLazySystemDLL("shell32.dll")
	user32  = windows.NewLazySystemDLL("user32.dll")

	procCoCreateInstance  = ole32.NewProc("CoCreateInstance")
	procItemFromName      = shell32.NewProc("SHCreateItemFromParsingName")
	procCreateWindowEx    = user32.NewProc("CreateWindowExW")
	procDestroyWindow     = user32.NewProc("DestroyWindow")
	procGetWindowRect     = user32.NewProc("GetWindowRect")
	procSetForeground     = user32.NewProc("SetForegroundWindow")
	procAttachThreadInput = user32.NewProc("AttachThreadInput")
	procThreadDPI         = user32.NewProc("SetThreadDpiAwarenessContext")

	clsidFileOpenDialog = guid("{DC1C5A9C-E88A-4DDE-A5A1-60F82A20AEF7}")
	iidFileOpenDialog   = guid("{D57C7288-D4AD-4768-BE02-9D969532D960}")
	clsidFileOperation  = guid("{3AD05575-8857-4850-9277-11B85BDB8E09}")
	iidFileOperation    = guid("{947AAB5F-0A5C-4C13-B4D6-4BF7836FC9F8}")
	iidShellItem        = guid("{43826D1E-E718-42EE-BC55-A1E261C37BFE}")
	iidUnknown          = guid("{00000000-0000-0000-C000-000000000046}")
	iidProgressSink     = guid("{04B0F1A7-9490-44BC-96E1-4296A31252E2}")
)

func guid(s string) *windows.GUID {
	g, err := windows.GUIDFromString(s)
	if err != nil {
		panic(err)
	}
	return &g
}

// comObject es un objeto COM: un puntero a su tabla de funciones.
type comObject struct{ vtbl *[64]uintptr }

// call llama a la función número i de la interfaz.
//
//go:uintptrescapes
func (o *comObject) call(i int, args ...uintptr) error {
	r, _, _ := syscall.SyscallN(o.vtbl[i], append([]uintptr{uintptr(unsafe.Pointer(o))}, args...)...)
	if int32(r) < 0 {
		return syscall.Errno(uint32(r))
	}
	return nil
}

func (o *comObject) release() { o.call(2) }

// withCOM ejecuta f en un hilo con COM puesto.
func withCOM(f func() error) error {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	const apartment, noOle1 = 0x2, 0x4
	if err := windows.CoInitializeEx(0, apartment|noOle1); err != nil && err != syscall.Errno(1) { // 1: ya estaba
		return err
	}
	defer windows.CoUninitialize()
	return f()
}

func create(clsid, iid *windows.GUID) (*comObject, error) {
	var o *comObject
	const inproc = 1
	r, _, _ := procCoCreateInstance.Call(uintptr(unsafe.Pointer(clsid)), 0, inproc, uintptr(unsafe.Pointer(iid)), uintptr(unsafe.Pointer(&o)))
	if int32(r) < 0 || o == nil {
		return nil, syscall.Errno(uint32(r))
	}
	return o, nil
}

func shellItem(path string) (*comObject, error) {
	p, err := windows.UTF16PtrFromString(path)
	if err != nil {
		return nil, err
	}
	var o *comObject
	r, _, _ := procItemFromName.Call(uintptr(unsafe.Pointer(p)), 0, uintptr(unsafe.Pointer(iidShellItem)), uintptr(unsafe.Pointer(&o)))
	if int32(r) < 0 || o == nil {
		return nil, syscall.Errno(uint32(r))
	}
	return o, nil
}

// itemPath es la ruta de un elemento del Explorador.
func itemPath(item *comObject) (string, error) {
	const fileSystemPath = 0x80058000
	var p *uint16
	if err := item.call(5, fileSystemPath, uintptr(unsafe.Pointer(&p))); err != nil {
		return "", err
	}
	defer windows.CoTaskMemFree(unsafe.Pointer(p))
	return windows.UTF16PtrToString(p), nil
}

// newFolderDialog prepara la ventana de elegir carpeta, sin enseñarla.
func newFolderDialog(title, initial string) (*comObject, error) {
	d, err := create(clsidFileOpenDialog, iidFileOpenDialog)
	if err != nil {
		return nil, err
	}
	const (
		noChangeDir     = 0x8
		pickFolders     = 0x20
		forceFileSystem = 0x40
		pathMustExist   = 0x800
	)
	if err := d.call(9, noChangeDir|pickFolders|forceFileSystem|pathMustExist); err != nil {
		d.release()
		return nil, err
	}
	if t, err := windows.UTF16PtrFromString(title); err == nil && title != "" {
		d.call(17, uintptr(unsafe.Pointer(t)))
	}
	if ok, err := windows.UTF16PtrFromString("Elegir esta carpeta"); err == nil {
		d.call(18, uintptr(unsafe.Pointer(ok)))
	}
	if initial != "" {
		if it, err := shellItem(initial); err == nil {
			d.call(12, uintptr(unsafe.Pointer(it)))
			it.release()
		}
	}
	return d, nil
}

// dialogOwner crea una ventanita invisible que pone la de elegir delante de Chrome. No se
// usa la de Chrome como dueña: si este proceso cayera, Chrome se quedaría bloqueado.
func dialogOwner() uintptr {
	front := windows.GetForegroundWindow()
	var r struct{ left, top, right, bottom int32 }
	procGetWindowRect.Call(uintptr(front), uintptr(unsafe.Pointer(&r)))
	const topmost, toolWindow, popup = 0x8, 0x80, 0x80000000
	class, _ := windows.UTF16PtrFromString("Static")
	name, _ := windows.UTF16PtrFromString("TurboDL")
	w, _, _ := procCreateWindowEx.Call(topmost|toolWindow, uintptr(unsafe.Pointer(class)), uintptr(unsafe.Pointer(name)), popup,
		uintptr((r.left+r.right)/2), uintptr((r.top+r.bottom)/2), 0, 0, 0, 0, 0, 0)
	if w == 0 {
		return 0
	}
	// Windows solo deja pasar delante a quien comparte teclado con la ventana de delante.
	me := uintptr(windows.GetCurrentThreadId())
	if other, _ := windows.GetWindowThreadProcessId(front, nil); other != 0 && uintptr(other) != me {
		procAttachThreadInput.Call(me, uintptr(other), 1)
		defer procAttachThreadInput.Call(me, uintptr(other), 0)
	}
	procSetForeground.Call(w)
	return w
}

var dialogOpen sync.Mutex

func folderDialog(title, initial string) (dir string, err error) {
	if !dialogOpen.TryLock() {
		return "", errors.New("Ya hay una ventana abierta para elegir carpeta.")
	}
	defer dialogOpen.Unlock()
	err = withCOM(func() error {
		if procThreadDPI.Find() == nil {
			old, _, _ := procThreadDPI.Call(^uintptr(3)) // nítida en cada pantalla
			defer procThreadDPI.Call(old)
		}
		d, err := newFolderDialog(title, initial)
		if err != nil {
			return err
		}
		defer d.release()
		owner := dialogOwner()
		if owner != 0 {
			defer procDestroyWindow.Call(owner)
		}
		if err := d.call(3, owner); err != nil {
			if err == syscall.Errno(0x800704C7) { // se ha cerrado sin elegir
				return nil
			}
			return err
		}
		var item *comObject
		if err := d.call(20, uintptr(unsafe.Pointer(&item))); err != nil {
			return err
		}
		defer item.release()
		dir, err = itemPath(item)
		return err
	})
	if err != nil {
		log.Printf("elegir carpeta: %v", err)
		return "", errors.New("Windows no ha podido abrir la ventana de elegir carpeta. Vuelve a probar.")
	}
	return dir, nil
}

// recycleSink escucha el borrado: es la única forma de saber, antes de que pase, si un
// archivo va a la Papelera o se borra para siempre (discos de red, Papelera apagada, no
// cabe). En ese caso se para.
type recycleSink struct {
	vtbl  *[19]uintptr
	allow func(toBin bool) bool
}

var (
	sink     recycleSink // fija en memoria: la usa Windows
	sinkOnce sync.Once
	sinkMu   sync.Mutex
)

func initSink() {
	const abort, noInterface = 0x80004004, 0x80004002
	nothing := syscall.NewCallback(func(this uintptr) uintptr { return 0 })
	var t [19]uintptr
	for i := range t {
		t[i] = nothing
	}
	t[0] = syscall.NewCallback(func(this uintptr, iid *windows.GUID, out *uintptr) uintptr {
		if *iid == *iidUnknown || *iid == *iidProgressSink {
			*out = this
			return 0
		}
		*out = 0
		return noInterface
	})
	one := syscall.NewCallback(func(this uintptr) uintptr { return 1 })
	t[1], t[2] = one, one
	t[11] = syscall.NewCallback(func(this uintptr, flags uint32, item uintptr) uintptr {
		const recycleIfPossible = 0x80
		if sink.allow(flags&recycleIfPossible != 0) {
			return 0
		}
		return abort
	})
	sink.vtbl = &t
}

// recycleWith manda un archivo a la Papelera si allow lo acepta al saber si cabe en ella.
func recycleWith(path string, allow func(toBin bool) bool) error {
	sinkMu.Lock()
	defer sinkMu.Unlock()
	sinkOnce.Do(initSink)
	sink.allow = allow
	return withCOM(func() error {
		op, err := create(clsidFileOperation, iidFileOperation)
		if err != nil {
			return err
		}
		defer op.release()
		const (
			noUI          = 0x4 | 0x10 | 0x200 | 0x400
			recycleBin    = 0x80000
			earlyFailure  = 0x100000
			addUndoRecord = 0x20000000
		)
		if err := op.call(5, noUI|recycleBin|earlyFailure|addUndoRecord); err != nil {
			return err
		}
		item, err := shellItem(path)
		if err != nil {
			return err
		}
		defer item.release()
		if err := op.call(18, uintptr(unsafe.Pointer(item)), uintptr(unsafe.Pointer(&sink))); err != nil {
			return err
		}
		return op.call(21)
	})
}

func recycle(path string) error {
	fits := true
	err := recycleWith(path, func(toBin bool) bool { fits = toBin; return toBin })
	if _, serr := os.Lstat(path); os.IsNotExist(serr) {
		return nil
	}
	switch {
	case !fits:
		return errNoTrash
	case lockedFile(path):
		return errBusy
	}
	if err != nil {
		log.Printf("papelera: %v", err)
	}
	return errTrash
}

// fileBusy: lo tiene abierto otro programa.
func fileBusy(err error) bool {
	return errors.Is(err, windows.ERROR_SHARING_VIOLATION) || errors.Is(err, windows.ERROR_LOCK_VIOLATION)
}

// lockedFile prueba si se puede borrar ahora mismo, sin borrarlo.
func lockedFile(path string) bool {
	p, err := windows.UTF16PtrFromString(path)
	if err != nil {
		return false
	}
	const share = windows.FILE_SHARE_READ | windows.FILE_SHARE_WRITE | windows.FILE_SHARE_DELETE
	h, err := windows.CreateFile(p, windows.DELETE, share, nil, windows.OPEN_EXISTING, 0, 0)
	if err != nil {
		return fileBusy(err)
	}
	windows.CloseHandle(h)
	return false
}

// moveFile mueve sin pisar lo que haya; a otro disco, copia y luego borra.
func moveFile(from, to string) error {
	a, err := windows.UTF16PtrFromString(from)
	if err != nil {
		return err
	}
	b, err := windows.UTF16PtrFromString(to)
	if err != nil {
		return err
	}
	return windows.MoveFileEx(a, b, windows.MOVEFILE_COPY_ALLOWED|windows.MOVEFILE_WRITE_THROUGH)
}
