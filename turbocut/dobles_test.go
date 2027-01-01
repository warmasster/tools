package main

import (
	"context"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
	"unicode/utf16"

	"golang.org/x/sys/windows"
)

// En las pruebas (también en las de botones) nada llega a la papelera, al registro, a los
// desinstaladores ni a los otros discos de verdad: todo va a una carpeta temporal.

var (
	baseMu    sync.Mutex
	baseFalsa string
)

func carpetaFalsa(parte string) string {
	baseMu.Lock()
	defer baseMu.Unlock()
	if baseFalsa == "" {
		if baseFalsa = os.Getenv("TURBOQA"); baseFalsa == "" {
			baseFalsa = filepath.Join(os.TempDir(), fmt.Sprintf("turbocut-prueba-%d", os.Getpid()))
		}
	}
	d := filepath.Join(baseFalsa, parte)
	_ = os.MkdirAll(d, 0o755)
	return d
}

// otraBase cambia, para una prueba, la carpeta donde van la papelera y el otro disco de mentira.
func otraBase(t *testing.T) string {
	t.Helper()
	d := t.TempDir()
	baseMu.Lock()
	antes := baseFalsa
	baseFalsa = d
	baseMu.Unlock()
	t.Cleanup(func() { baseMu.Lock(); baseFalsa = antes; baseMu.Unlock() })
	return d
}

func init() {
	papeleraCarpeta = func(string) string { return carpetaFalsa("Papelera de mentira") }
	papeleraEnvia = tiraDeMentira
	papeleraMide = func(string) (size, items int64) {
		es, _ := os.ReadDir(carpetaFalsa("Papelera de mentira"))
		for _, e := range es {
			if strings.HasPrefix(e.Name(), "$R") {
				n, _ := folderSize(filepath.Join(carpetaFalsa("Papelera de mentira"), e.Name()))
				size += n
				items++
			}
		}
		return size, items
	}
	papeleraVacia = func(string) error { return os.RemoveAll(carpetaFalsa("Papelera de mentira")) }

	programEvery = 60 * time.Millisecond
	programsRead = programasDeMentira
	programThere = func(p *Program) bool {
		for _, x := range programasDeMentira() {
			if x.Key == p.Key {
				return true
			}
		}
		return false
	}
	programLaunch = func(p *Program) error {
		if strings.Contains(p.Name, "sin desinstalador") {
			return errors.New("No se ha podido abrir el desinstalador de «" + p.Name + "». Prueba desde Configuración de Windows → Aplicaciones")
		}
		return apunta("desinstalador " + p.Key)
	}
	openLink = func(url string) error { return apunta("enlace " + url) }

	moveDrives = func(bool) []Drive {
		d := carpetaFalsa("Otro disco")
		return []Drive{{Path: filepath.VolumeName(d) + `\`, Label: "Este", Free: 1 << 40, Total: 2 << 40, Kind: "fijo", FS: "NTFS"},
			{Path: d, Label: "Copias", Free: 1 << 40, Total: 2 << 40, Kind: "usb", FS: "NTFS"}, {Path: d + ` lleno`, Label: "Lleno", Free: 1 << 20, Total: 2 << 40, Kind: "fijo", FS: "NTFS"}}
	}
	sameVolume = func(a, b string) bool {
		otro := strings.ToLower(carpetaFalsa("Otro disco"))
		return strings.HasPrefix(strings.ToLower(a), otro) == strings.HasPrefix(strings.ToLower(b), otro)
	}
	askSave = func(_ context.Context, name string) (string, error) {
		if _, err := os.Stat(filepath.Join(carpetaFalsa(""), "no-guardar")); err == nil {
			return "", nil
		}
		return filepath.Join(carpetaFalsa("Guardado"), name), nil
	}
	askFolder = func(context.Context) (string, error) { return carpetaFalsa(`Otro disco\Elegida`), nil }
}

func apunta(s string) error {
	f, err := os.OpenFile(filepath.Join(carpetaFalsa(""), "abierto.txt"), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644)
	if err != nil {
		return err
	}
	defer f.Close()
	_, err = fmt.Fprintln(f, s)
	return err
}

// programasDeMentira lee la lista de «programas.json», que escribe cada prueba.
func programasDeMentira() []*Program {
	b, err := os.ReadFile(filepath.Join(carpetaFalsa(""), "programas.json"))
	if err != nil {
		return nil
	}
	var l []struct {
		Key, Name, Publisher, Kind, Path, Icon string
		Size, When                             int64
	}
	if json.Unmarshal(b, &l) != nil {
		return nil
	}
	var out []*Program
	for _, x := range l {
		out = append(out, &Program{Key: x.Key, Name: x.Name, Publisher: x.Publisher, Kind: x.Kind, Path: x.Path, ID: none, declared: x.Size, icon: x.Icon, When: x.When})
	}
	return out
}

var tiradas struct {
	sync.Mutex
	n int
}

// tiraDeMentira hace lo mismo que Windows: «$R…» con lo tirado y «$I…» con la ruta de antes.
func tiraDeMentira(paths []string) error {
	dir := carpetaFalsa("Papelera de mentira")
	for _, p := range paths {
		tiradas.Lock()
		tiradas.n++
		code := fmt.Sprintf("%06d", tiradas.n)
		tiradas.Unlock()
		if strings.Contains(p, "para siempre") { // lo que no cabe en la papelera, Windows lo borra del todo
			if err := os.RemoveAll(longPath(p)); err != nil {
				return err
			}
			continue
		}
		ext := filepath.Ext(p)
		if err := windows.MoveFileEx(ptr(longPath(p)), ptr(longPath(filepath.Join(dir, "$R"+code+ext))), 0); err != nil {
			if errors.Is(err, windows.ERROR_SHARING_VIOLATION) || errors.Is(err, windows.ERROR_ACCESS_DENIED) {
				continue // en uso: se queda en su sitio
			}
			return err
		}
		u := append(utf16.Encode([]rune(p)), 0)
		b := make([]byte, 28+2*len(u))
		binary.LittleEndian.PutUint64(b, 2)
		binary.LittleEndian.PutUint32(b[24:], uint32(len(u)))
		for i, c := range u {
			binary.LittleEndian.PutUint16(b[28+2*i:], c)
		}
		if err := os.WriteFile(filepath.Join(dir, "$I"+code+ext), b, 0o644); err != nil {
			return err
		}
	}
	return nil
}

// Lo que el puente de las pruebas de botones no deja llamar, contra la papelera de mentira.
func (a *App) QABorra(ids []int32, para bool) (*DeleteResult, error) { return a.Delete(ids, para) }
func (a *App) QAPapelera() (*BinInfo, error)                         { return a.Bin() }
func (a *App) QAVacia() (*DeleteResult, error)                       { return a.EmptyBin() }
