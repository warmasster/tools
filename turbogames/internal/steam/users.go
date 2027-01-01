package steam

import (
	"errors"
	"fmt"
	"hash/crc32"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"

	"turbogames/internal/vdf"
)

// LoginUser es una cuenta que Steam recuerda en config\loginusers.vdf.
type LoginUser struct {
	SteamID      string `json:"steamId"`
	AccountName  string `json:"accountName"`
	PersonaName  string `json:"personaName"`
	Remember     bool   `json:"remember"`
	AutoLogin    bool   `json:"autoLogin"`
	WantsOffline bool   `json:"wantsOffline"`
	Timestamp    int64  `json:"timestamp"`
	HasToken     bool   `json:"hasToken"` // hay una sesión guardada: entra sin contraseña
}

// LoginUsersPath es config\loginusers.vdf.
func (in *Install) LoginUsersPath() string { return in.Path("config", "loginusers.vdf") }

// AvatarPath es la foto de perfil que Steam guarda de cada cuenta que ha entrado.
func (in *Install) AvatarPath(steamID string) string {
	return in.Path("config", "avatarcache", steamID+".png")
}

// LoginUsers lee las cuentas que recuerda Steam, con la más reciente primero.
func (in *Install) LoginUsers() ([]LoginUser, error) {
	root, err := vdf.ParseFile(in.LoginUsersPath())
	if err != nil {
		if os.IsNotExist(err) {
			return nil, nil
		}
		return nil, err
	}
	tokens := TokenKeys()
	var out []LoginUser
	for _, u := range root.Get("users").Kids() {
		if !u.IsObject() || AccountID(u.Key) == 0 {
			continue
		}
		lu := LoginUser{
			SteamID:      u.Key,
			AccountName:  u.Str("AccountName"),
			PersonaName:  u.Str("PersonaName"),
			Remember:     u.Str("RememberPassword") == "1",
			AutoLogin:    u.Str("AutoLogin") == "1" || u.Str("MostRecent") == "1",
			WantsOffline: u.Str("WantsOfflineMode") == "1",
		}
		lu.Timestamp, _ = strconv.ParseInt(u.Str("Timestamp"), 10, 64)
		if lu.AccountName == "" {
			continue
		}
		lu.HasToken = HasToken(tokens, lu.AccountName)
		out = append(out, lu)
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].Timestamp > out[j].Timestamp })
	return out, nil
}

// ---------- sesiones guardadas ----------

// Steam guarda la sesión de cada cuenta en local.vdf, dentro de
// MachineUserConfigStore\Software\Valve\Steam\ConnectCache, con la clave
// crc32(nombre de la cuenta en minúsculas) en hexadecimal seguido de "1".
// El valor va cifrado y no lo tocamos; solo miramos si está.
var connectCachePath = []string{"MachineUserConfigStore", "Software", "Valve", "Steam", "ConnectCache"}

// tokenKeyVariants son las formas en que puede aparecer la clave de una cuenta.
func tokenKeyVariants(account string) []string {
	var out []string
	for _, name := range []string{strings.ToLower(account), account} {
		c := crc32.ChecksumIEEE([]byte(name))
		out = append(out, fmt.Sprintf("%x1", c), fmt.Sprintf("%08x1", c))
	}
	return out
}

// TokenKeys lee las claves de ConnectCache (en minúsculas).
func TokenKeys() map[string]bool {
	keys := map[string]bool{}
	root, err := vdf.ParseFile(LocalVDF())
	if err != nil {
		return keys
	}
	for _, c := range root.Path(connectCachePath...).Kids() {
		if c.Value != "" {
			keys[strings.ToLower(c.Key)] = true
		}
	}
	return keys
}

// HasToken dice si la cuenta tiene una sesión guardada.
func HasToken(keys map[string]bool, account string) bool {
	for _, k := range tokenKeyVariants(account) {
		if keys[k] {
			return true
		}
	}
	return false
}

// ---------- copias de seguridad ----------

// backup copia un archivo a la carpeta de copias antes de tocarlo. Guarda las
// 10 últimas de cada archivo. Si no se puede copiar, da error: sin copia no se toca.
func (in *Install) backup(path string) error {
	if in.BackupDir == "" {
		return nil
	}
	b, err := os.ReadFile(path)
	if err != nil {
		return fileErr(path, err)
	}
	if err := in.saveCopy(filepath.Base(path), b); err != nil {
		return errors.New("No se ha podido guardar antes una copia de la lista de cuentas de Steam, así que no se ha tocado nada. Mira si queda sitio en el disco")
	}
	return nil
}

func (in *Install) saveCopy(base string, b []byte) error {
	if err := os.MkdirAll(in.BackupDir, 0o755); err != nil {
		return err
	}
	// Con milisegundos y sin pisar nunca una copia que ya exista: «Olvidar» hace dos
	// copias seguidas del mismo archivo y, con segundos, la segunda borraba la
	// primera (justo la que tenía la cuenta olvidada).
	stamp := strings.TrimSuffix(base, filepath.Ext(base)) + "-" + time.Now().Format("20060102-150405.000")
	err := errors.New("sin sitio")
	for i := 0; i < 100; i++ {
		name := fmt.Sprintf("%s-%02d%s", stamp, i, filepath.Ext(base)) // el contador mantiene el orden
		var f *os.File
		if f, err = os.OpenFile(filepath.Join(in.BackupDir, name), os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o644); os.IsExist(err) {
			continue
		}
		if err == nil {
			if _, err = f.Write(b); err == nil {
				err = f.Sync()
			}
			if cerr := f.Close(); err == nil {
				err = cerr
			}
		}
		break
	}
	if err != nil {
		return err
	}
	prefix := strings.TrimSuffix(base, filepath.Ext(base)) + "-"
	ents, _ := os.ReadDir(in.BackupDir)
	var mine []string
	for _, e := range ents {
		if strings.HasPrefix(e.Name(), prefix) {
			mine = append(mine, e.Name())
		}
	}
	sort.Strings(mine)
	for len(mine) > 10 {
		os.Remove(filepath.Join(in.BackupDir, mine[0]))
		mine = mine[1:]
	}
	return nil
}

// fileErr dice con palabras por qué no se ha podido leer o cambiar un archivo de Steam.
func fileErr(path string, err error) error {
	switch {
	case err == nil:
		return nil
	case errors.Is(err, vdf.ErrSyntax):
		return fmt.Errorf("Steam tiene estropeada su lista de cuentas (%s). Abre Steam y entra a mano una vez: la rehace él solo", filepath.Base(path))
	}
	return fmt.Errorf("Windows no deja usar un archivo de Steam (%s). Mira que no esté marcado como «solo lectura» y que no lo tenga abierto otro programa, y prueba otra vez", path)
}
