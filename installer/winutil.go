package main

import (
	"bytes"
	"context"
	"errors"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"time"

	ole "github.com/go-ole/go-ole"
	"github.com/go-ole/go-ole/oleutil"
	"golang.org/x/sys/windows"
)

func httpNewRequest(ctx context.Context, url string) (*http.Request, error) {
	req, err := http.NewRequestWithContext(ctx, "GET", url, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "TurboSETUP/"+version)
	return req, nil
}

func hideWindow(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: windows.CREATE_NO_WINDOW}
}

// Se cambian en las pruebas: nada de abrir programas, sacar avisos ni crear accesos de verdad.
var (
	ejecuta         = runHidden
	lanza           = startDetached
	creaAcceso      = createShortcut
	avisoWindows    = messageBox
	preguntaWindows = confirmBox
)

// runHidden ejecuta un programa sin ventana de consola y devuelve lo que ha dicho y, aparte,
// aquello de lo que se ha quejado.
func runHidden(exe string, args ...string) (dice, queja string, err error) {
	cmd := exec.Command(exe, args...)
	cmd.Dir = filepath.Dir(exe)
	hideWindow(cmd)
	var out, mal bytes.Buffer
	cmd.Stdout, cmd.Stderr = &out, &mal
	// Si deja algo en marcha con su salida abierta, no se le espera para siempre.
	cmd.WaitDelay = 5 * time.Second
	err = cmd.Run()
	if errors.Is(err, exec.ErrWaitDelay) {
		err = nil
	}
	return strings.TrimSpace(out.String()), strings.TrimSpace(mal.String()), err
}

func startDetached(exe string, args ...string) error {
	cmd := exec.Command(exe, args...)
	cmd.Dir = filepath.Dir(exe)
	return cmd.Start()
}

func knownFolder(id *windows.KNOWNFOLDERID, fallback string) string {
	if p, err := windows.KnownFolderPath(id, 0); err == nil && p != "" {
		return p
	}
	return fallback
}

// startMenuDir cambia la carpeta del menú Inicio en las pruebas, para no tocar la de verdad.
var startMenuDir string

func startMenuLink(name string) string {
	dir := startMenuDir
	if dir == "" {
		dir = knownFolder(windows.FOLDERID_Programs,
			filepath.Join(os.Getenv("APPDATA"), `Microsoft\Windows\Start Menu\Programs`))
	}
	return filepath.Join(dir, name+".lnk")
}

// desktopDir, lo mismo con el escritorio.
var desktopDir string

func desktopLink(name string) string {
	dir := desktopDir
	if dir == "" {
		dir = knownFolder(windows.FOLDERID_Desktop, filepath.Join(os.Getenv("USERPROFILE"), "Desktop"))
	}
	return filepath.Join(dir, name+".lnk")
}

// createShortcut crea un .lnk con WScript.Shell (COM), que viene con Windows.
func createShortcut(lnk, target, description string) error {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	if err := ole.CoInitializeEx(0, ole.COINIT_APARTMENTTHREADED); err != nil {
		if oe, ok := err.(*ole.OleError); !ok || oe.Code() != 1 { // 1 = S_FALSE: ya estaba iniciado
			return err
		}
	}
	defer ole.CoUninitialize()

	unk, err := oleutil.CreateObject("WScript.Shell")
	if err != nil {
		return err
	}
	defer unk.Release()
	shell, err := unk.QueryInterface(ole.IID_IDispatch)
	if err != nil {
		return err
	}
	defer shell.Release()
	v, err := oleutil.CallMethod(shell, "CreateShortcut", lnk)
	if err != nil {
		return err
	}
	sc := v.ToIDispatch()
	defer sc.Release()
	for prop, val := range map[string]string{
		"TargetPath":       target,
		"WorkingDirectory": filepath.Dir(target),
		"Description":      description,
		"IconLocation":     target + ",0",
	} {
		if _, err := oleutil.PutProperty(sc, prop, val); err != nil {
			return err
		}
	}
	_, err = oleutil.CallMethod(sc, "Save")
	return err
}

const (
	mbInfo  = 0x40
	mbError = 0x10
)

func messageBox(title, text string, icon uint32) {
	t, _ := windows.UTF16PtrFromString(title)
	m, _ := windows.UTF16PtrFromString(text)
	windows.MessageBox(0, m, t, icon|windows.MB_SETFOREGROUND)
}

func confirmBox(title, text string) bool {
	t, _ := windows.UTF16PtrFromString(title)
	m, _ := windows.UTF16PtrFromString(text)
	r, _ := windows.MessageBox(0, m, t, windows.MB_YESNO|windows.MB_ICONQUESTION|windows.MB_SETFOREGROUND)
	return r == 6 // IDYES
}
