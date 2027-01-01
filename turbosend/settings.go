package main

import (
	"errors"
	"os"
	"os/user"
	"path/filepath"
	"strings"
	"unicode"

	"golang.org/x/sys/windows"
)

// Settings son las preferencias persistentes de la app.
type Settings struct {
	HostName           string  `json:"hostName"`
	Port               int     `json:"port"`
	Tunnel             bool    `json:"tunnel"`
	UPnP               bool    `json:"upnp"`
	ShowDirectOnTunnel bool    `json:"showDirectOnTunnel"`
	ForceDirect        bool    `json:"forceDirect"`
	Connections        int     `json:"connections"`
	RecvDir            string  `json:"recvDir"`
	AutoAccept         bool    `json:"autoAccept"`
	AutoLimitGB        float64 `json:"autoLimitGB"` // 0 = sin límite
	Sounds             bool    `json:"sounds"`
	// LANLink: enlace para la misma red (Wi-Fi de casa). Sin él, ni UPnP ni directo
	// forzado, TurboSEND solo escucha en este PC (el túnel de Cloudflare llega por ahí).
	LANLink bool `json:"lanLink"`
	// Dominio propio (túnel con nombre de Cloudflare). Vacío = túnel temporal.
	TunnelToken string `json:"tunnelToken"`
	TunnelHost  string `json:"tunnelHost"`
	// OnClose: qué hacer al cerrar la ventana («tray»: seguir junto al reloj, «quit»: cerrar
	// del todo). Vacío: aún no se ha elegido, se pregunta.
	OnClose string `json:"onClose"`
	// AutoStart: abrirse con Windows, sin sacar la ventana.
	AutoStart bool `json:"autoStart"`
	// Minis: enseñar miniaturas de las fotos y los vídeos.
	Minis bool `json:"minis"`
	// Rev: versión de los ajustes guardados, para ponerlos al día (ver migrate).
	Rev int `json:"rev"`
}

const settingsRev = 1

// migrate pone al día los ajustes guardados por versiones anteriores.
func (s *Settings) migrate() {
	if s.Rev < 1 {
		// Hasta la 2.1.1 se ofrecía por defecto el enlace directo a quien entraba por
		// Cloudflare, y ese enlace lleva tu IP pública. Ahora se activa a propósito.
		s.ShowDirectOnTunnel = false
	}
	s.Rev = settingsRev
}

// needsNetwork: hay que escuchar en todas las redes (directo o red local). Si no,
// basta con este PC, que es por donde llega el túnel de Cloudflare.
func (s Settings) needsNetwork() bool { return s.UPnP || s.ForceDirect || s.LANLink }

func defaultSettings() Settings {
	return Settings{
		HostName:           defaultHostName(),
		Port:               47831,
		Tunnel:             true,
		UPnP:               true,
		ShowDirectOnTunnel: false,
		LANLink:            true,
		Connections:        4,
		RecvDir:            filepath.Join(downloadsDir(), "TurboSEND"),
		Sounds:             true,
		Minis:              true,
	}
}

// check dice qué está mal en lo que se acaba de escribir en Ajustes. (normalize lo
// arregla sin preguntar: eso es para lo que ya está en el disco.)
func (s Settings) check() error {
	host, token := strings.TrimSpace(s.TunnelHost), strings.TrimSpace(s.TunnelToken)
	switch {
	case s.Port < 1024 || s.Port > 65535:
		return errors.New("El puerto tiene que estar entre 1024 y 65535.")
	case s.AutoLimitGB < 0:
		return errors.New("El límite no puede ser negativo (0 es sin límite).")
	case host != "" && token == "":
		return errors.New("Falta el token del túnel: sin él, tu dominio no se usa.")
	case host == "" && token != "":
		return errors.New("Falta la dirección pública de tu dominio.")
	}
	return nil
}

func (s *Settings) normalize() {
	if s.Port < 1024 || s.Port > 65535 {
		s.Port = 47831
	}
	if s.Connections < 1 {
		s.Connections = 1
	}
	if s.Connections > 16 {
		s.Connections = 16
	}
	s.HostName = strings.TrimSpace(s.HostName)
	if s.HostName == "" {
		s.HostName = defaultHostName()
	}
	if len([]rune(s.HostName)) > 40 {
		s.HostName = string([]rune(s.HostName)[:40])
	}
	if strings.TrimSpace(s.RecvDir) == "" {
		s.RecvDir = filepath.Join(downloadsDir(), "TurboSEND")
	}
	if s.AutoLimitGB < 0 {
		s.AutoLimitGB = 0
	}
	if s.OnClose != cierraReloj && s.OnClose != cierraTodo {
		s.OnClose = ""
	}
	s.TunnelToken = strings.TrimSpace(s.TunnelToken)
	h := strings.TrimSpace(s.TunnelHost)
	h = strings.TrimPrefix(strings.TrimPrefix(h, "https://"), "http://")
	s.TunnelHost = strings.TrimRight(h, "/")
}

func defaultHostName() string {
	if u, err := user.Current(); err == nil {
		n := u.Username
		if i := strings.LastIndex(n, `\`); i >= 0 {
			n = n[i+1:]
		}
		if n != "" {
			r := []rune(n)
			r[0] = unicode.ToUpper(r[0])
			return string(r)
		}
	}
	return "Yo"
}

func downloadsDir() string {
	if p, err := windows.KnownFolderPath(windows.FOLDERID_Downloads, 0); err == nil && p != "" {
		return p
	}
	h, _ := os.UserHomeDir()
	return filepath.Join(h, "Downloads")
}

// dataDir devuelve %APPDATA%\EnviadorV2, creándolo si hace falta.
func dataDir() string {
	base, err := os.UserConfigDir()
	if err != nil {
		base = os.TempDir()
	}
	dir := filepath.Join(base, "EnviadorV2")
	_ = os.MkdirAll(dir, 0o755)
	return dir
}
