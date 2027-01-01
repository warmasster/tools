package steam

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"

	"golang.org/x/sys/windows/registry"

	"turbogames/internal/vdf"
)

// ErrRunning: hay que cerrar Steam antes de tocar sus archivos (al salir los
// reescribe y desharía el cambio).
var ErrRunning = errors.New("Steam no se deja cerrar. Ciérralo tú (clic derecho en su icono, junto al reloj › Salir) y prueba otra vez")

// Shutdown cierra Steam: primero se lo pide (steam.exe -shutdown, que guarda
// todo y cierra la sesión limpia) y, si no ha cerrado en el tiempo dado, lo
// cierra a la fuerza.
func (in *Install) Shutdown(timeout time.Duration) error { return closeHook(in, timeout) }

func (in *Install) shutdown(timeout time.Duration) error {
	if len(in.ownPIDs(true)) == 0 {
		// pueden quedar restos (steamwebhelper) de un cierre anterior
		for _, pid := range in.ownPIDs(false) {
			killPID(pid)
		}
		return nil
	}
	if err := in.checkSigned(); err != nil {
		return err
	}
	cmd := exec.Command(in.Exe, "-shutdown")
	cmd.Dir = in.Dir
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	_ = cmd.Start()
	if cmd.Process != nil {
		go cmd.Wait()
	}
	if in.waitOwnGone(true, timeout) {
		// el resto de procesos suele irse solo un momento después
		if !in.waitOwnGone(false, 4*time.Second) {
			for _, pid := range in.ownPIDs(false) {
				killPID(pid)
			}
		}
		return nil
	}
	for _, pid := range in.ownPIDs(false) {
		killPID(pid)
	}
	// basta con que se haya ido steam.exe, que es quien escribe sus archivos: si se queda
	// colgada una ventana suya y se diera por fallado, Steam se quedaría cerrado
	if !in.waitOwnGone(true, 6*time.Second) {
		return ErrRunning
	}
	return nil
}

// Running dice si steam.exe está abierto.
func (in *Install) Running() bool { return runningHook() }

// Se pueden cambiar en las pruebas para no tocar el Steam ni el registro de verdad.
var (
	runningHook   = func() bool { return len(steamPIDs(true)) > 0 }
	autoLoginHook = setAutoLoginUser
	autoLoginGet  = currentAutoLogin
	closeHook     = (*Install).shutdown
	openHook      = (*Install).start
)

// Fake hace de Steam y de registro en las pruebas de fuera de este paquete: nada de lo que
// pase llega al Steam de verdad.
type Fake struct {
	Status
	CloseErr, OpenErr, AutoErr error      // qué falla
	Opened                     [][]string // con qué se ha abierto
	OnOpen                     func(f *Fake)
}

// Use pone f en lugar de Steam y devuelve cómo quitarlo.
func (f *Fake) Use(localVDF string) (undo func()) {
	a, b, c, d, e, g, h, i, j := runningHook, autoLoginHook, autoLoginGet, closeHook, openHook, resetActiveHook, checkSignedHook, localVDFHook, StatusHook
	runningHook = func() bool { return f.Running }
	StatusHook = func() Status { return f.Status }
	autoLoginGet = func() string { return f.AutoLogin }
	autoLoginHook = func(s string) error {
		if f.AutoErr == nil {
			f.AutoLogin = s
		}
		return f.AutoErr
	}
	closeHook = func(*Install, time.Duration) error {
		if f.CloseErr == nil {
			f.Running = false
		}
		return f.CloseErr
	}
	openHook = func(_ *Install, args []string) error {
		if f.OpenErr != nil {
			return f.OpenErr
		}
		f.Opened = append(f.Opened, args)
		f.Running = true
		if f.OnOpen != nil {
			f.OnOpen(f)
		}
		return nil
	}
	resetActiveHook = func() error { f.ActiveUser = 0; return nil }
	checkSignedHook = func(string) error { return nil }
	localVDFHook = func() string { return localVDF }
	return func() {
		runningHook, autoLoginHook, autoLoginGet, closeHook, openHook, resetActiveHook, checkSignedHook, localVDFHook, StatusHook = a, b, c, d, e, g, h, i, j
	}
}

// PrepareLogin deja todo listo para que, al abrir Steam, entre directamente
// con esa cuenta. Steam tiene que estar cerrado.
//
// En loginusers.vdf la cuenta queda como la de inicio automático (AutoLogin, y
// también MostRecent/AllowAutoLogin si el archivo es de una versión antigua) y
// las demás no. En el registro, AutoLoginUser apunta a ella. O se cambian las dos cosas
// o ninguna: si falla la segunda, la primera vuelve a como estaba.
func (in *Install) PrepareLogin(account string, offline bool) error {
	if in.Running() {
		return ErrRunning
	}
	undo, err := in.editLoginUsers(func(u *vdf.Node, isTarget bool) {
		if isTarget {
			u.Set("RememberPassword", "1")
			u.Set("AutoLogin", "1")
			u.SetIfPresent("MostRecent", "1")
			u.SetIfPresent("AllowAutoLogin", "1")
			if offline {
				u.Set("WantsOfflineMode", "1")
				u.Set("SkipOfflineModeWarning", "1")
			} else {
				u.SetIfPresent("WantsOfflineMode", "0")
				u.SetIfPresent("SkipOfflineModeWarning", "0")
			}
			return
		}
		u.SetIfPresent("AutoLogin", "0")
		u.SetIfPresent("MostRecent", "0")
	}, account)
	if err != nil {
		return err
	}
	prev := autoLoginGet()
	if autoLoginHook(account) != nil {
		undo()
		_ = autoLoginHook(prev)
		return errors.New("Windows no ha dejado decirle a Steam con qué cuenta entrar. No se ha cambiado nada")
	}
	return nil
}

// Forget hace que Steam olvide una cuenta en este PC: la quita de
// loginusers.vdf y borra su sesión guardada de local.vdf. Steam tiene que
// estar cerrado. La cuenta no se toca en los servidores de Steam.
func (in *Install) Forget(account string) error {
	if in.Running() {
		return ErrRunning
	}
	p := in.LoginUsersPath()
	undo := func() {}
	if was, root, err := readKeep(p); err == nil {
		users := root.Get("users")
		changed := false
		if users != nil {
			for _, u := range append([]*vdf.Node(nil), users.Children...) {
				if strings.EqualFold(u.Str("AccountName"), account) {
					users.Remove(u.Key)
					changed = true
				}
			}
		}
		if changed {
			if err := in.backup(p); err != nil {
				return err
			}
			if err := vdf.WriteFile(p, root); err != nil {
				return fileErr(p, err)
			}
			undo = func() { _ = vdf.WriteBytes(p, was) }
		}
	} else if !os.IsNotExist(err) {
		return fileErr(p, err)
	}

	lp := LocalVDF()
	if root, err := vdf.ParseFile(lp); err == nil {
		if cc := root.Path(connectCachePath...); cc != nil {
			n := 0
			for _, k := range tokenKeyVariants(account) {
				n += cc.Remove(k)
			}
			if n > 0 {
				err := in.backup(lp)
				if err == nil {
					err = fileErr(lp, vdf.WriteFile(lp, root))
				}
				if err != nil {
					undo() // olvidada a medias no: o del todo, o como estaba
					return err
				}
			}
		}
	}

	// Las copias de local.vdf de antes guardan la sesión de esta cuenta: se quita de
	// ellas también (lo demás de cada copia se queda igual).
	in.scrubBackups(account)

	if strings.EqualFold(autoLoginGet(), account) {
		_ = autoLoginHook("") // si no se puede, Steam pedirá entrar: ya no tiene su sesión
	}
	return nil
}

// scrubBackups quita la sesión guardada de una cuenta de las copias de local.vdf.
func (in *Install) scrubBackups(account string) {
	if in.BackupDir == "" {
		return
	}
	ents, _ := os.ReadDir(in.BackupDir)
	for _, e := range ents {
		name := e.Name()
		if e.IsDir() || !strings.HasPrefix(name, "local-") || !strings.HasSuffix(strings.ToLower(name), ".vdf") {
			continue
		}
		p := filepath.Join(in.BackupDir, name)
		root, err := vdf.ParseFile(p)
		if err != nil {
			continue
		}
		cc := root.Path(connectCachePath...)
		if cc == nil {
			continue
		}
		n := 0
		for _, k := range tokenKeyVariants(account) {
			n += cc.Remove(k)
		}
		if n > 0 {
			vdf.WriteFile(p, root)
		}
	}
}

// readKeep lee un .vdf y devuelve también sus bytes, para poder volver a dejarlo igual.
func readKeep(p string) ([]byte, *vdf.Node, error) {
	b, err := os.ReadFile(p)
	if err != nil {
		return nil, nil, err
	}
	root, err := vdf.Parse(b)
	return b, root, err
}

// editLoginUsers cambia loginusers.vdf y devuelve cómo volver a dejarlo como estaba.
func (in *Install) editLoginUsers(fn func(u *vdf.Node, isTarget bool), account string) (undo func(), err error) {
	p, undo := in.LoginUsersPath(), func() {}
	was, root, err := readKeep(p)
	if err != nil {
		if os.IsNotExist(err) {
			return undo, nil // Steam aún no recuerda ninguna cuenta
		}
		return undo, fileErr(p, err)
	}
	users := root.Get("users")
	if users == nil {
		return undo, nil
	}
	for _, u := range users.Children {
		if !u.IsObject() {
			continue
		}
		fn(u, account != "" && strings.EqualFold(u.Str("AccountName"), account))
	}
	if err := in.backup(p); err != nil {
		return undo, err
	}
	if err := vdf.WriteFile(p, root); err != nil {
		return undo, fileErr(p, err)
	}
	return func() { _ = vdf.WriteBytes(p, was) }, nil
}

// CheckAccounts mira si la lista de cuentas de Steam se puede leer, para no cerrar Steam y
// descubrirlo después. Steam puede estar escribiéndola justo ahora: se prueba varias veces.
func (in *Install) CheckAccounts() (err error) {
	p := in.LoginUsersPath()
	for i := 0; i < 5; i++ {
		if _, _, err = readKeep(p); err == nil || os.IsNotExist(err) {
			return nil
		}
		time.Sleep(150 * time.Millisecond)
	}
	return fileErr(p, err)
}

func currentAutoLogin() string {
	k, err := registry.OpenKey(registry.CURRENT_USER, steamKey, registry.QUERY_VALUE)
	if err != nil {
		return ""
	}
	defer k.Close()
	v, _, _ := k.GetStringValue("AutoLoginUser")
	return v
}

func setAutoLoginUser(account string) error {
	k, _, err := registry.CreateKey(registry.CURRENT_USER, steamKey, registry.SET_VALUE)
	if err != nil {
		return err
	}
	defer k.Close()
	if err := k.SetStringValue("AutoLoginUser", account); err != nil {
		return err
	}
	_ = k.SetDWordValue("RememberPassword", 1) // solo lo miran las versiones antiguas de Steam
	return nil
}

// ResetActiveUser pone a 0 la cuenta abierta en el registro. Si Steam se cerró
// a la fuerza, se queda la de antes y parecería que ya ha entrado.
func (in *Install) ResetActiveUser() error {
	if in.Running() {
		return ErrRunning
	}
	return resetActiveHook()
}

var resetActiveHook = func() error {
	k, err := registry.OpenKey(registry.CURRENT_USER, steamKey+`\ActiveProcess`, registry.SET_VALUE)
	if err != nil {
		return nil // sin esa clave no hay nada que limpiar
	}
	defer k.Close()
	return k.SetDWordValue("ActiveUser", 0)
}

// Start abre Steam con los argumentos dados (por ejemplo "-silent").
func (in *Install) Start(args ...string) error { return openHook(in, args) }

func (in *Install) start(args []string) error {
	if err := in.checkSigned(); err != nil {
		return err
	}
	cmd := exec.Command(in.Exe, args...)
	cmd.Dir = in.Dir
	if err := cmd.Start(); err != nil {
		return err
	}
	go cmd.Wait()
	return nil
}

// RunGameArgs son los argumentos para que Steam abra un juego en cuanto pueda
// (si ya está abierto se lo pasa a la ventana que hay).
func RunGameArgs(appid uint32) []string {
	return []string{"--", "steam://rungameid/" + strconv.FormatUint(uint64(appid), 10)}
}

// OpenURL le pasa a Steam una dirección steam:// (abrir la tienda, validar
// archivos…).
func (in *Install) OpenURL(u string) error {
	return in.Start("--", u)
}
