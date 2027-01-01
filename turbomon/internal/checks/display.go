package checks

// Cambiar los hercios o la resolución de una pantalla.

import (
	"errors"
	"fmt"
	"unsafe"

	"golang.org/x/sys/windows"

	"turbomon/internal/parts"
)

var (
	modUser         = windows.NewLazySystemDLL("user32.dll")
	pChangeSettings = modUser.NewProc("ChangeDisplaySettingsExW")
)

// Monitor es una pantalla (ver parts.Monitor).
type Monitor = parts.Monitor

// Monitors devuelve las pantallas encendidas.
func Monitors() []Monitor { return parts.Monitors() }

const (
	dmPelsWidth  = 0x00080000
	dmPelsHeight = 0x00100000
	dmFrequency  = 0x00400000
	dmInterlaced = 0x2
	cdsTest      = 0x2
	cdsUpdateReg = 0x1
)

func changeMode(device string, w, h, hz int, flags uintptr) error {
	devp, _ := windows.UTF16PtrFromString(device)
	dm, ok := parts.EnumMode(devp, parts.EnumCurrent)
	if !ok {
		return errors.New("no se encuentra la pantalla")
	}
	dm.Fields = dmPelsWidth | dmPelsHeight | dmFrequency
	dm.PelsWidth, dm.PelsHeight, dm.Frequency = uint32(w), uint32(h), uint32(hz)
	if r, _, _ := pChangeSettings.Call(uintptr(unsafe.Pointer(devp)), uintptr(unsafe.Pointer(&dm)), 0, cdsTest, 0); int32(r) != 0 {
		return fmt.Errorf("la pantalla no acepta %d×%d a %d Hz", w, h, hz)
	}
	if r, _, _ := pChangeSettings.Call(uintptr(unsafe.Pointer(devp)), uintptr(unsafe.Pointer(&dm)), 0, flags, 0); int32(r) != 0 {
		return fmt.Errorf("Windows no ha podido cambiar la pantalla (código %d)", int32(r))
	}
	return nil
}
