package main

import (
	"os"
	"path/filepath"
	"sync"

	"turbovault/internal/gen"
)

// dataDir es la carpeta de TurboVAULT (%APPDATA%\TurboVAULT). Solo la puede
// abrir el usuario. TURBOVAULT_DIR la cambia (pruebas).
func dataDir() string {
	if d := testEnv("TURBOVAULT_DIR"); d != "" {
		return d
	}
	base, err := os.UserConfigDir()
	if err != nil {
		base = os.TempDir()
	}
	return filepath.Join(base, "TurboVAULT")
}

func vaultPath() string { return filepath.Join(dataDir(), "boveda.tvault") }

// rescuePath es la copia que se guarda sola justo antes de cada cambio de la bóveda.
func rescuePath() string   { return vaultPath() + ".bak" }
func settingsPath() string { return filepath.Join(dataDir(), "ajustes.json") }

// localDir es para lo que no hace falta que viaje con el perfil (la extensión,
// la caché del navegador interno).
func localDir() string {
	if d := testEnv("TURBOVAULT_DIR"); d != "" {
		return filepath.Join(d, "local")
	}
	base, err := os.UserCacheDir()
	if err != nil {
		base = os.TempDir()
	}
	return filepath.Join(base, "TurboVAULT")
}

// BackupTarget es una carpeta (normalmente en un disco externo o USB) donde se
// deja una copia cifrada cada vez que cambia la bóveda.
type BackupTarget struct {
	ID        string `json:"id"`
	Path      string `json:"path"`
	Label     string `json:"label"`  // nombre del disco
	Serial    uint32 `json:"serial"` // número de serie del volumen, para encontrarlo aunque cambie de letra
	Keep      int    `json:"keep"`   // cuántas copias guardar
	LastCopy  int64  `json:"lastCopy"`
	LastHash  string `json:"lastHash"` // qué contenido tenía la bóveda en la última copia (contentMark)
	LastError string `json:"lastError,omitempty"`
}

// Settings son los ajustes que no son secretos (ajustes.json). Si alguien los
// toca a mano, al leerlos se recortan a valores seguros.
type Settings struct {
	SessionMin   int            `json:"sessionMin"`   // vida de la sesión desde que se abre
	ClipSeconds  int            `json:"clipSeconds"`  // borrar el portapapeles tras copiar
	NotifyFill   bool           `json:"notifyFill"`   // aviso en la bandeja al rellenar
	Autostart    bool           `json:"autostart"`    // arrancar con Windows
	HideCapture  bool           `json:"hideCapture"`  // ventana fuera de capturas
	Gen          gen.Options    `json:"gen"`          // cómo se generan las contraseñas nuevas (nunca un PIN)
	Backups      []BackupTarget `json:"backups"`      // copias automáticas
	BackupID     string         `json:"backupId"`     // va en el nombre de las copias automáticas de este PC
	Fails        int            `json:"fails"`        // intentos fallidos seguidos
	WaitUntil    int64          `json:"waitUntil"`    // no aceptar otro intento hasta (ms)
	BreachCheck  bool           `json:"breachCheck"`  // se ha aceptado consultar filtraciones
	LastBreachAt int64          `json:"lastBreachAt"` // última comprobación
	MaxRev       int64          `json:"maxRev"`       // versión más alta de la bóveda vista (avisa si vuelve atrás)
	AutoBreach   bool           `json:"autoBreach"`   // comprobar filtraciones cada vez que se abre
	LockOnClose  bool           `json:"lockOnClose"`  // cerrar la bóveda al cerrar la ventana
	LockOnMin    bool           `json:"lockOnMin"`    // cerrar la bóveda al minimizar la ventana
	RevealSec    int            `json:"revealSec"`    // segundos que se ve una contraseña mostrada
	Cards        bool           `json:"cards"`        // rellenar tarjetas en el navegador
	CardAsk      bool           `json:"cardAsk"`      // pedir la contraseña maestra para rellenar una tarjeta
	CardMask     bool           `json:"cardMask"`     // tapar en la página los datos de la tarjeta rellenados
	SessionFixed bool           `json:"sessionFixed"` // cerrar siempre a su hora, sin ofrecer seguir abierta
	SortBy       string         `json:"sortBy"`       // orden de la lista
	BackupQuiet  int64          `json:"backupQuiet"`  // no avisar de que faltan copias hasta (ms)
	QuickKey     string         `json:"quickKey"`     // atajo del buscador rápido ("ctrl+shift+space"); vacío, apagado
}

func defaultSettings() Settings {
	return Settings{SessionMin: 10, ClipSeconds: 20, Autostart: true, HideCapture: true, RevealSec: 30, Gen: gen.Default(),
		Cards: true, CardAsk: true, CardMask: true, SortBy: "name", QuickKey: defaultQuickKey}
}

// Minutos que puede durar la sesión (hasta 8 h). Se cierra antes igualmente al
// bloquear Windows, suspender el PC o cerrar sesión.
var allowedSessions = []int{1, 2, 5, 10, 15, 30, 60, 120, 240, 480}

// usableGen dice si unas opciones del generador valen para las contraseñas de las
// webs: un PIN no, ni las que no dejan ningún tipo de letra.
func usableGen(o gen.Options) bool {
	switch o.Mode {
	case "words":
		return true
	case "random":
		return o.Lower || o.Upper || o.Digits || o.Symbols
	}
	return false
}

func (s *Settings) sanitize() {
	ok := false
	for _, v := range allowedSessions {
		if s.SessionMin == v {
			ok = true
		}
	}
	if !ok {
		s.SessionMin = 10
	}
	if s.ClipSeconds < 5 || s.ClipSeconds > 120 {
		s.ClipSeconds = 20
	}
	switch s.RevealSec {
	case 10, 30, 60:
	default:
		s.RevealSec = 30
	}
	switch s.SortBy {
	case "name", "used", "updated", "weak":
	default:
		s.SortBy = "name"
	}
	if s.QuickKey != "" {
		if _, err := parseHotkey(s.QuickKey); err != nil {
			s.QuickKey = defaultQuickKey
		}
	}
	if !usableGen(s.Gen) {
		s.Gen = gen.Default()
	}
	if s.Fails < 0 {
		s.Fails = 0
	}
	for i := range s.Backups {
		if s.Backups[i].Keep < 1 || s.Backups[i].Keep > 100 {
			s.Backups[i].Keep = 10
		}
	}
}

var (
	settingsMu sync.Mutex
	settings   *Settings
)

func getSettings() Settings {
	settingsMu.Lock()
	defer settingsMu.Unlock()
	if settings == nil {
		s := defaultSettings()
		_ = loadJSON(settingsPath(), &s)
		s.sanitize()
		settings = &s
	}
	c := *settings
	c.Backups = append([]BackupTarget(nil), settings.Backups...)
	return c
}

// updateSettings cambia los ajustes y los guarda.
func updateSettings(fn func(s *Settings)) Settings {
	getSettings()
	settingsMu.Lock()
	defer settingsMu.Unlock()
	fn(settings)
	settings.sanitize()
	os.MkdirAll(dataDir(), 0o700)
	guardaOAvisa(settingsPath(), settings)
	c := *settings
	c.Backups = append([]BackupTarget(nil), settings.Backups...)
	return c
}
