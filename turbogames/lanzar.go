package main

import (
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"syscall"
	"unsafe"

	"github.com/go-ole/go-ole"
	"golang.org/x/sys/windows"
)

// ---------- con qué se ha abierto ----------

// launchArgs es lo que pide un acceso directo: «--cuenta X» entra con esa cuenta y
// «--jugar N» abre ese juego con la cuenta que toque (o con la que se diga).
type launchArgs struct {
	Account string `json:"account"`
	AppID   uint32 `json:"appid"`
}

func parseLaunch(args []string) launchArgs {
	var l launchArgs
	for i := 0; i+1 < len(args); i++ {
		switch args[i] {
		case "--cuenta":
			l.Account = clip(strings.TrimSpace(args[i+1]), 64)
			i++
		case "--jugar":
			if n, err := strconv.ParseUint(args[i+1], 10, 32); err == nil {
				l.AppID = uint32(n)
			}
			i++
		}
	}
	return l
}

func (l launchArgs) empty() bool { return l.Account == "" && l.AppID == 0 }

// ---------- accesos directos ----------

// AccountShortcut deja en el escritorio un acceso directo que entra con esa cuenta.
func (a *App) AccountShortcut(name string) (string, error) {
	if !a.knownAccount(name) {
		return "", errors.New("Esa cuenta ya no está en la lista")
	}
	show := name
	if m, ok := a.metas.get(name); ok {
		show = firstNonEmpty(m.Alias, m.Persona, m.Name)
	}
	return a.desktopLink("Entrar como "+show, "Cambia Steam a la cuenta "+show, "", "--cuenta", name)
}

// GameShortcut deja en el escritorio un acceso directo que abre un juego con su cuenta.
func (a *App) GameShortcut(appid uint32) (string, error) {
	in := a.steam()
	if in == nil {
		return "", errors.New("No encuentro Steam en este PC")
	}
	m := in.AppInfo()[appid]
	name := firstNonEmpty(m.Name, "Juego "+appKey(appid))
	icon := ""
	if p := in.Path("steam", "games", m.Icon+".ico"); m.Icon != "" && filepath.Base(m.Icon) == m.Icon {
		if st, err := os.Stat(p); err == nil && !st.IsDir() {
			icon = p
		}
	}
	return a.desktopLink(name+" (TurboGAMES)", "Abre "+name+" con su cuenta de Steam", icon, "--jugar", appKey(appid))
}

func (a *App) desktopLink(name, desc, icon string, args ...string) (string, error) {
	dir, err := windows.KnownFolderPath(windows.FOLDERID_Desktop, 0)
	if err != nil {
		return "", errors.New("No encuentro tu escritorio")
	}
	exe, err := os.Executable()
	if err != nil {
		return "", err
	}
	p := filepath.Join(dir, fileName(name)+".lnk")
	if err := createLink(p, link{Title: desc, Exe: exe, Args: args, Icon: icon}); err != nil {
		return "", errors.New("No se ha podido crear el acceso directo en el escritorio")
	}
	return filepath.Base(p), nil
}

// fileName deja un nombre que valga para un archivo.
func fileName(s string) string {
	s = strings.Map(func(r rune) rune {
		if strings.ContainsRune(`<>:"/\|?*`, r) || r < 32 {
			return '_'
		}
		return r
	}, s)
	return strings.TrimRight(clip(s, 100), " .")
}

// link es un acceso directo: qué abre, con qué y con qué icono.
type link struct {
	Title, Exe, Icon string
	Args             []string
}

func (l link) args() string {
	q := make([]string, len(l.Args))
	for i, a := range l.Args {
		q[i] = syscall.EscapeArg(a)
	}
	return strings.Join(q, " ")
}

// ---------- la lista del icono de la barra de tareas ----------

// updateJumpList pone (o quita) las tres últimas cuentas en el menú que sale con el clic
// derecho en el icono de la barra de tareas. Solo si se ha pedido en Ajustes.
func (a *App) updateJumpList() {
	exe, err := os.Executable()
	if err != nil {
		return
	}
	if !a.getSettings().TaskbarAccounts {
		_ = jumpList(nil, true)
		return
	}
	_ = jumpList(recentLinks(a.metas.all(), exe), true)
}

func recentLinks(metas map[string]Meta, exe string) []link {
	var list []Meta
	for _, m := range metas {
		if !m.Hidden && m.LastUsed > 0 {
			list = append(list, m)
		}
	}
	sort.Slice(list, func(i, j int) bool { return list[i].LastUsed > list[j].LastUsed })
	var out []link
	for _, m := range list[:min(3, len(list))] {
		out = append(out, link{Title: "Entrar como " + firstNonEmpty(m.Alias, m.Persona, m.Name), Exe: exe, Args: []string{"--cuenta", m.Name}})
	}
	return out
}

// ---------- COM ----------

// comCall llama al método n de un objeto COM. Los punteros se convierten en la propia
// llamada: así Go no los mueve ni los suelta hasta que termina.
//
//go:uintptrescapes
func comCall(u *ole.IUnknown, n int, args ...uintptr) error {
	vt := *(*[32]uintptr)(unsafe.Pointer(u.RawVTable))
	r, _, _ := syscall.SyscallN(vt[n], append([]uintptr{uintptr(unsafe.Pointer(u))}, args...)...)
	if int32(r) < 0 {
		return ole.NewError(r)
	}
	return nil
}

func wstr(s string) *uint16 {
	p, _ := windows.UTF16PtrFromString(strings.ReplaceAll(s, "\x00", ""))
	return p
}

var (
	clsidShellLink   = ole.NewGUID("{00021401-0000-0000-C000-000000000046}")
	iidShellLink     = ole.NewGUID("{000214F9-0000-0000-C000-000000000046}")
	iidPersistFile   = ole.NewGUID("{0000010B-0000-0000-C000-000000000046}")
	iidPropertyStore = ole.NewGUID("{886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99}")
	clsidDestList    = ole.NewGUID("{77F10CF0-3DB5-4966-B520-B7C54FD35ED6}")
	iidDestList      = ole.NewGUID("{6332DEBF-87B5-4670-90C0-5E57B408A49E}")
	clsidObjects     = ole.NewGUID("{2D3468C1-36A7-43B6-AC24-D3F02FD9607A}")
	iidObjects       = ole.NewGUID("{5632B1A4-E38A-400A-928A-D4CD63230295}")
	iidObjectArray   = ole.NewGUID("{92CA9DCD-5622-4BBA-A805-5E9F541BD8C9}")
)

// withCOM hace algo con COM en un hilo propio.
func withCOM(fn func() error) error {
	done := make(chan error, 1)
	go func() {
		runtime.LockOSThread()
		defer runtime.UnlockOSThread()
		if err := ole.CoInitializeEx(0, ole.COINIT_APARTMENTTHREADED); err != nil {
			if e, ok := err.(*ole.OleError); !ok || e.Code() != 1 { // S_FALSE: ya estaba
				done <- err
				return
			}
		}
		defer ole.CoUninitialize()
		done <- fn()
	}()
	return <-done
}

func newLink(l link) (*ole.IUnknown, error) {
	u, err := ole.CreateInstance(clsidShellLink, iidShellLink)
	if err != nil {
		return nil, err
	}
	for _, c := range []struct {
		n int
		s string
	}{{20, l.Exe}, {11, l.args()}, {9, filepath.Dir(l.Exe)}, {7, l.Title}, {17, firstNonEmpty(l.Icon, l.Exe)}} {
		if err := comCall(u, c.n, uintptr(unsafe.Pointer(wstr(c.s))), 0); err != nil { // el 0 es el número del icono (17); los demás no lo miran
			u.Release()
			return nil, err
		}
	}
	return u, nil
}

func createLink(path string, l link) error {
	return withCOM(func() error {
		u, err := newLink(l)
		if err != nil {
			return err
		}
		defer u.Release()
		f, err := queryUnknown(u, iidPersistFile)
		if err != nil {
			return err
		}
		defer f.Release()
		return comCall(f, 6, uintptr(unsafe.Pointer(wstr(path))), 1)
	})
}

func queryUnknown(u *ole.IUnknown, iid *ole.GUID) (*ole.IUnknown, error) {
	var out *ole.IUnknown
	err := comCall(u, 0, uintptr(unsafe.Pointer(iid)), uintptr(unsafe.Pointer(&out)))
	return out, err
}

// jumpList escribe la lista del icono. Con commit=false la prepara y no la deja puesta.
func jumpList(links []link, commit bool) error {
	return withCOM(func() error {
		d, err := ole.CreateInstance(clsidDestList, iidDestList)
		if err != nil {
			return err
		}
		defer d.Release()
		if len(links) == 0 {
			if !commit {
				return nil
			}
			return comCall(d, 10, 0) // DeleteList
		}
		var slots uint32
		var removed *ole.IUnknown
		if err := comCall(d, 4, uintptr(unsafe.Pointer(&slots)), uintptr(unsafe.Pointer(iidObjectArray)), uintptr(unsafe.Pointer(&removed))); err != nil {
			return err
		}
		if removed != nil {
			removed.Release()
		}
		ok := false
		defer func() {
			if !ok {
				_ = comCall(d, 11) // AbortList
			}
		}()
		objs, err := ole.CreateInstance(clsidObjects, iidObjects)
		if err != nil {
			return err
		}
		defer objs.Release()
		for _, l := range links {
			u, err := newLink(l)
			if err != nil {
				return err
			}
			err = setTitle(u, l.Title)
			if err == nil {
				err = comCall(objs, 5, uintptr(unsafe.Pointer(u)))
			}
			u.Release()
			if err != nil {
				return err
			}
		}
		if err := comCall(d, 7, uintptr(unsafe.Pointer(objs))); err != nil { // AddUserTasks
			return err
		}
		if !commit {
			return nil
		}
		ok = true
		return comCall(d, 8) // CommitList
	})
}

// setTitle pone el nombre con el que sale en la lista (System.Title).
func setTitle(u *ole.IUnknown, title string) error {
	ps, err := queryUnknown(u, iidPropertyStore)
	if err != nil {
		return err
	}
	defer ps.Release()
	key := struct {
		ID  ole.GUID
		PID uint32
	}{*ole.NewGUID("{F29F85E0-4FF9-1068-AB91-08002B27B3D9}"), 2}
	text, err := windows.UTF16PtrFromString(title)
	if err != nil {
		return err
	}
	val := struct {
		VT   uint16
		_    [3]uint16
		Text *uint16
		_    uintptr
	}{VT: 31, Text: text} // VT_LPWSTR
	if err := comCall(ps, 6, uintptr(unsafe.Pointer(&key)), uintptr(unsafe.Pointer(&val))); err != nil {
		return err
	}
	runtime.KeepAlive(&val)
	return comCall(ps, 7)
}
