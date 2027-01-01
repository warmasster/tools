package main

// Leer el QR del 2FA: de la pantalla, solo cuando se pulsa el botón, o de una imagen. Lo
// que se ve se queda en memoria, se busca el QR y se borra: no se guarda ni se apunta.

import (
	"encoding/base64"
	"errors"
	"strings"
	"time"
	"unsafe"

	"github.com/wailsapp/wails/v2/pkg/runtime"
	"golang.org/x/sys/windows"

	"turbovault/internal/qr"
	"turbovault/internal/totp"
)

// shot es lo que se ve en un monitor, en gris.
type shot struct {
	w, h int
	px   []byte
}

var (
	errNoQR    = errors.New("No se ve ningún código QR. Ponlo entero a la vista y vuelve a probar.")
	errOtherQR = errors.New("Hay un código QR, pero no es de los que dan códigos. Busca en la web el que sale al activar la verificación en dos pasos.")
	errManyQR  = errors.New("Se ven varios códigos QR de cuentas distintas. Deja a la vista solo el de esta.")
	errMoveQR  = errors.New("Ese QR es para pasar todas las cuentas de Google Authenticator a otro móvil, y no vale aquí. Usa el que da la web al activar la verificación en dos pasos.")
)

// pickOTP elige, de los QR que se ven, el de 2FA.
func pickOTP(texts []string) (string, error) {
	found, other, move := "", false, false
	for _, t := range texts {
		switch low := strings.ToLower(t); {
		case strings.HasPrefix(low, "otpauth-migration:"):
			move = true
		case strings.HasPrefix(low, "otpauth://"):
			if _, err := totp.Parse(t); err != nil {
				other = true
				continue
			}
			if found != "" && found != t {
				return "", errManyQR
			}
			found = t
		default:
			other = true
		}
	}
	switch {
	case found != "":
		return found, nil
	case move:
		return "", errMoveQR
	case other:
		return "", errOtherQR
	}
	return "", errNoQR
}

func readShots(shots []shot) (string, error) {
	var texts []string
	for _, s := range shots {
		texts = append(texts, qr.Decode(s.px, s.w, s.h)...)
		clear(s.px)
	}
	return pickOTP(texts)
}

// takeShots se cambia en las pruebas.
var takeShots = captureScreens

// ReadScreenQR esconde TurboVAULT un momento, mira la pantalla y devuelve la clave del QR.
func (a *App) ReadScreenQR() (string, error) {
	if a.ctx != nil {
		runtime.WindowHide(a.ctx)
		time.Sleep(400 * time.Millisecond) // que se vea lo que había detrás
	}
	shots, err := takeShots()
	if a.ctx != nil {
		a.front() // vuelve ya: buscar el QR puede tardar un poco
	}
	if err != nil {
		return "", errors.New("Windows no ha dejado mirar la pantalla. Haz una captura y pégala aquí.")
	}
	return readShots(shots)
}

// ReadImageQR lee el QR de una imagen soltada, pegada o elegida. La ventana ya la ha pasado
// a gris: un byte por punto, en base64.
func (a *App) ReadImageQR(gray string, w, h int) (string, error) {
	px, err := base64.StdEncoding.DecodeString(gray)
	if err != nil || w <= 0 || h <= 0 || w > 8192 || h > 8192 || len(px) != w*h {
		return "", errors.New("No se puede leer esa imagen.")
	}
	return readShots([]shot{{w, h, px}})
}

var (
	gdi32                   = windows.NewLazySystemDLL("gdi32.dll")
	procGetDC               = user32.NewProc("GetDC")
	procReleaseDC           = user32.NewProc("ReleaseDC")
	procEnumDisplayMonitors = user32.NewProc("EnumDisplayMonitors")
	procCreateCompatibleDC  = gdi32.NewProc("CreateCompatibleDC")
	procDeleteDC            = gdi32.NewProc("DeleteDC")
	procCreateDIBSection    = gdi32.NewProc("CreateDIBSection")
	procSelectObject        = gdi32.NewProc("SelectObject")
	procDeleteObject        = gdi32.NewProc("DeleteObject")
	procBitBlt              = gdi32.NewProc("BitBlt")
)

type rect struct{ L, T, R, B int32 }

var monitorRects []rect // solo lo usa captureScreens, de una en una

var monitorCallback = windows.NewCallback(func(_, _ uintptr, r *rect, _ uintptr) uintptr {
	monitorRects = append(monitorRects, *r)
	return 1
})

// captureScreens copia lo que se ve en cada monitor. (No se prueba sola: enseñaría la
// pantalla de quien pasa las pruebas.)
func captureScreens() ([]shot, error) {
	monitorRects = nil
	procEnumDisplayMonitors.Call(0, 0, monitorCallback, 0)
	dc, _, err := procGetDC.Call(0)
	if dc == 0 {
		return nil, err
	}
	defer procReleaseDC.Call(0, dc)
	var out []shot
	for _, m := range monitorRects {
		if s, ok := captureRect(dc, m); ok {
			out = append(out, s)
		}
	}
	if len(out) == 0 {
		return nil, errors.New("sin imagen")
	}
	return out, nil
}

func captureRect(dc uintptr, m rect) (shot, bool) {
	w, h := int(m.R-m.L), int(m.B-m.T)
	if w <= 0 || h <= 0 || w > 16384 || h > 16384 {
		return shot{}, false
	}
	mem, _, _ := procCreateCompatibleDC.Call(dc)
	if mem == 0 {
		return shot{}, false
	}
	defer procDeleteDC.Call(mem)
	info := struct {
		Size                   uint32
		W, H                   int32
		Planes, Bits           uint16
		Compression, SizeImage uint32
		X, Y                   int32
		Used, Important        uint32
		Colors                 [4]byte
	}{Size: 40, W: int32(w), H: int32(-h), Planes: 1, Bits: 32}
	var bits unsafe.Pointer
	bmp, _, _ := procCreateDIBSection.Call(dc, uintptr(unsafe.Pointer(&info)), 0, uintptr(unsafe.Pointer(&bits)), 0, 0)
	if bmp == 0 || bits == nil {
		return shot{}, false
	}
	defer procDeleteObject.Call(bmp)
	old, _, _ := procSelectObject.Call(mem, bmp)
	defer procSelectObject.Call(mem, old)
	const srcCopy = 0x00CC0020
	if ok, _, _ := procBitBlt.Call(mem, 0, 0, uintptr(w), uintptr(h), dc, uintptr(m.L), uintptr(m.T), srcCopy); ok == 0 {
		return shot{}, false
	}
	rgb := unsafe.Slice((*byte)(bits), w*h*4)
	defer clear(rgb) // que no quede la pantalla en memoria
	return shot{w, h, toGray(rgb)}, true
}

// toGray pasa puntos de 32 bits (azul, verde, rojo y uno que no cuenta) a gris.
func toGray(bgr []byte) []byte {
	out := make([]byte, len(bgr)/4)
	for i := range out {
		p := bgr[i*4 : i*4+3]
		out[i] = byte((int(p[0])*29 + int(p[1])*150 + int(p[2])*77) >> 8)
	}
	return out
}
