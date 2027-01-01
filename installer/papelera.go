package main

import (
	"errors"
	"fmt"
	"runtime"
	"unsafe"

	"golang.org/x/sys/windows"
)

type shFileOpStruct struct {
	hwnd          uintptr
	wFunc         uint32
	pFrom         *uint16
	pTo           *uint16
	fFlags        uint16
	fAnyAborted   int32
	hNameMappings uintptr
	lpszTitle     *uint16
}

const (
	foDelete           = 3
	fofNoConfirmation  = 0x0010
	fofAllowUndo       = 0x0040
	fofNoErrorUI       = 0x0400
	fofWantNukeWarning = 0x4000
)

var (
	shell32              = windows.NewLazySystemDLL("shell32.dll")
	procSHFileOperationW = shell32.NewProc("SHFileOperationW")
)

// toRecycleBin manda carpetas a la papelera. Si algo no cabe en ella, Windows avisa antes de
// borrarlo para siempre y se puede decir que no.
func toRecycleBin(paths []string) error {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	var buf []uint16
	for _, p := range paths {
		u, err := windows.UTF16FromString(p)
		if err != nil {
			return err
		}
		buf = append(buf, u...) // ya trae su 0 final
	}
	if len(buf) == 0 {
		return nil
	}
	buf = append(buf, 0)
	op := shFileOpStruct{wFunc: foDelete, pFrom: &buf[0], fFlags: fofAllowUndo | fofNoConfirmation | fofWantNukeWarning | fofNoErrorUI}
	r, _, _ := procSHFileOperationW.Call(uintptr(unsafe.Pointer(&op)))
	runtime.KeepAlive(buf)
	switch {
	case op.fAnyAborted != 0, r == 0x75, r == 1223: // cancelado en el aviso de Windows
		return errors.New("Has dicho que no se borren.")
	case r == 32, r == 33:
		return errors.New("Algún programa los tiene abiertos. Ciérralo y bórralos desde el Explorador.")
	case r != 0:
		return fmt.Errorf("Windows no los ha podido mandar a la papelera (error 0x%X).", r)
	}
	return nil
}
