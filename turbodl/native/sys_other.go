//go:build !windows

package main

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"syscall"
)

func DownloadsDir() string {
	if enPruebas() {
		return filepath.Join(os.Getenv("TURBOQA"), "Descargas")
	}
	home, _ := os.UserHomeDir()
	return filepath.Join(home, "Downloads")
}

func AppDir() string {
	base, err := os.UserConfigDir()
	if err != nil {
		base = os.TempDir()
	}
	return filepath.Join(base, "TurboDL")
}

func freeSpace(dir string) (uint64, bool) {
	var st syscall.Statfs_t
	if syscall.Statfs(dir, &st) != nil {
		return 0, false
	}
	return uint64(st.Bavail) * uint64(st.Bsize), true
}

func diskFull(err error) bool { return errors.Is(err, syscall.ENOSPC) }

func setSparse(*os.File, bool) {} // en Linux/macOS los huecos ya son dispersos

func openPath(p string) error {
	if runtime.GOOS == "darwin" {
		return exec.Command("open", p).Start()
	}
	return exec.Command("xdg-open", p).Start()
}

func showInFolder(p string) error {
	if runtime.GOOS == "darwin" {
		return exec.Command("open", "-R", p).Start()
	}
	return exec.Command("xdg-open", filepath.Dir(p)).Start()
}

// Elegir carpeta y la Papelera solo están hechas para Windows.
func folderDialog(title, initial string) (string, error) {
	return "", errors.New("Elegir carpeta solo funciona en Windows.")
}

func recycle(path string) error { return errNoTrash }

func fileBusy(err error) bool { return errors.Is(err, syscall.ETXTBSY) }

func moveFile(from, to string) error {
	if _, err := os.Lstat(to); err == nil {
		return os.ErrExist
	}
	return os.Rename(from, to)
}

func messageBox(title, text string, isError bool) { println(title + ": " + text) }

func launchedByDoubleClick() bool { return false }

// En Linux/macOS no hay instalación de doble clic: install deja todo y avisa.
func setup() {
	msg, err := install(nil)
	if err != nil {
		println("Error:", err.Error())
		os.Exit(1)
	}
	dir, _ := installExtension()
	println(msg)
	if dir != "" {
		println("Extensión copiada en " + dir + ": cárgala en chrome://extensions → Cargar descomprimida.")
	}
}

func chromeExtensionPaths() []string { return nil }
