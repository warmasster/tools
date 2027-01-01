package main

// Copias de seguridad automáticas: cada vez que cambia el contenido de la bóveda
// (no con usarla) se deja una copia del archivo cifrado en las carpetas elegidas;
// cada minuto se mira si se acaba de conectar un disco que la esperaba. El archivo ya va cifrado: la copia sirve sin
// TurboVAULT abierto y no enseña nada sin la contraseña maestra.
//
// Las carpetas de discos externos se recuerdan por el número de serie del
// volumen, así que se encuentran aunque Windows le dé otra letra al USB.

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"golang.org/x/sys/windows"

	"turbovault/internal/vault"
)

const (
	backupPrefix    = "TurboVAULT-"
	backupExt       = ".tvault"
	errNotConnected = "no conectado"
)

// autoSuffix acaba el nombre de las copias automáticas de este PC. Al limpiar solo
// se miran esas: ni las hechas a mano ni las de otro PC en el mismo USB.
func autoSuffix() string {
	id := getSettings().BackupID
	if id == "" {
		id = updateSettings(func(s *Settings) {
			if s.BackupID == "" {
				s.BackupID = vault.NewID()[:6]
			}
		}).BackupID
	}
	return "_auto-" + id + backupExt
}

func hasBackup(dir string) bool {
	es, err := os.ReadDir(dir)
	if err != nil {
		return false
	}
	suf := autoSuffix()
	for _, e := range es {
		if strings.HasPrefix(e.Name(), backupPrefix) && strings.HasSuffix(e.Name(), suf) {
			return true
		}
	}
	return false
}

func (a *Agent) requestBackup() {
	a.noteRev() // con la bóveda cerrada también hay que saber por qué versión va
	select {
	case a.backupCh <- struct{}{}:
	default:
	}
}

func (a *Agent) backupLoop() {
	tick := time.NewTicker(time.Minute)
	defer tick.Stop()
	for {
		select {
		case <-a.quit:
			return
		case <-a.backupCh:
			time.Sleep(2 * time.Second) // juntar varios cambios seguidos
			a.runBackups(false)
		case <-tick.C:
			a.runBackups(false)
		}
	}
}

func fileHash(b []byte) string {
	h := sha256.Sum256(b)
	return hex.EncodeToString(h[:8])
}

// contentMark cambia solo si cambia lo guardado (o la contraseña maestra), no con
// cada uso ni con el registro de actividad: así diez usos no son diez copias.
func (a *Agent) contentMark() string {
	rev := a.v.Rev()
	if rev == 0 { // cerrada: la última que se vio
		rev = getSettings().MaxRev
	}
	return fmt.Sprintf("%s-r%d", a.v.KeyMark(), rev)
}

// runBackups copia la bóveda a cada destino que no tenga ya la última versión.
func (a *Agent) runBackups(force bool) {
	s := getSettings()
	if len(s.Backups) == 0 || !a.v.Exists() {
		return
	}
	raw, err := a.v.Bytes()
	if err != nil {
		return
	}
	mark := a.contentMark()
	changed := false
	for _, t := range s.Backups {
		if !force && t.LastError == "" && t.LastHash == mark {
			continue
		}
		dir, ok := resolveTarget(t)
		if !ok {
			if t.LastError != errNotConnected {
				updateTarget(t.ID, func(b *BackupTarget) { b.LastError = errNotConnected })
				changed = true
			}
			continue
		}
		// El disco ha vuelto y su última copia sigue siendo la buena: no hace falta otra.
		if !force && t.LastHash == mark && hasBackup(dir) {
			updateTarget(t.ID, func(b *BackupTarget) { b.LastError = "" })
			changed = true
			continue
		}
		_, err := a.writeBackup(dir, raw, t.Keep)
		if err == nil || err.Error() != t.LastError {
			changed = true
		}
		updateTarget(t.ID, func(b *BackupTarget) {
			if err != nil {
				b.LastError = err.Error()
				return
			}
			b.LastError = ""
			b.LastCopy = time.Now().UnixMilli()
			b.LastHash = mark
		})
		if err == nil {
			logf("copia en %s", dir)
		}
	}
	if changed { // sin nada nuevo que contar no se avisa: esto pasa cada minuto
		a.broadcast()
	}
}

func updateTarget(id string, fn func(*BackupTarget)) {
	updateSettings(func(s *Settings) {
		for i := range s.Backups {
			if s.Backups[i].ID == id {
				fn(&s.Backups[i])
			}
		}
	})
}

// writeBackup deja una copia con la fecha. Con keep>0 es una automática: lleva el
// nombre de este PC y después se limpian las viejas. Con 0 es una hecha a mano y no
// se borra nunca sola.
func (a *Agent) writeBackup(dir string, raw []byte, keep int) (string, error) {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return "", err
	}
	name := backupPrefix + time.Now().Format(backupTime) + backupExt
	if keep > 0 {
		name = strings.TrimSuffix(name, backupExt) + autoSuffix()
	}
	path := filepath.Join(dir, name)
	tmp := path + ".tmp"
	f, err := os.OpenFile(tmp, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o600)
	if err != nil {
		return "", err
	}
	_, werr := f.Write(raw)
	serr := f.Sync()
	cerr := f.Close()
	if werr != nil || serr != nil || cerr != nil {
		os.Remove(tmp)
		return "", errors.Join(werr, serr, cerr)
	}
	// Comprobar que lo escrito se lee bien antes de darlo por bueno.
	if back, err := os.ReadFile(tmp); err != nil || fileHash(back) != fileHash(raw) {
		os.Remove(tmp)
		return "", errors.New("la copia no se leyó igual que el original")
	}
	if err := os.Rename(tmp, path); err != nil {
		os.Remove(tmp)
		return "", err
	}
	if keep > 0 {
		pruneBackups(dir, keep)
	}
	return path, nil
}

const backupTime = "2006-01-02_15-04-05"

// Además de las últimas, se guarda una de cada semana y una de cada mes: si se borra
// algo sin querer, sigue estando en alguna aunque hayan pasado semanas.
const (
	keepWeeks  = 8
	keepMonths = 12
)

func pruneBackups(dir string, keep int) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return
	}
	suf := autoSuffix()
	var names []string
	for _, e := range entries {
		if n := e.Name(); !e.IsDir() && strings.HasPrefix(n, backupPrefix) && strings.HasSuffix(n, suf) {
			names = append(names, n)
		}
	}
	for _, n := range oldBackups(names, keep) {
		os.Remove(filepath.Join(dir, n))
	}
}

// oldBackups dice cuáles sobran: todas menos las keep últimas, la última de cada una
// de las semanas pasadas y la última de cada uno de los meses pasados.
func oldBackups(names []string, keep int) []string {
	names = append([]string(nil), names...)
	sort.Sort(sort.Reverse(sort.StringSlice(names))) // la fecha va en el nombre: la más nueva, primero
	weeks, months := map[string]bool{}, map[string]bool{}
	var out []string
	for i, n := range names {
		s := strings.TrimPrefix(n, backupPrefix)
		if len(s) < len(backupTime) {
			continue
		}
		t, err := time.Parse(backupTime, s[:len(backupTime)])
		if err != nil {
			continue // no es un nombre nuestro: no se toca
		}
		y, w := t.ISOWeek()
		week, month := fmt.Sprintf("%d-%d", y, w), t.Format("2006-01")
		stay := i < keep
		if !weeks[week] && len(weeks) < keepWeeks {
			weeks[week], stay = true, true
		}
		if !months[month] && len(months) < keepMonths {
			months[month], stay = true, true
		}
		if !stay {
			out = append(out, n)
		}
	}
	return out
}

// backupTo hace una copia puntual en una carpeta.
func (a *Agent) backupTo(dir string, keep int) (string, error) {
	dir = filepath.Clean(strings.TrimSpace(dir))
	if !filepath.IsAbs(dir) || strings.HasPrefix(dir, `\\`) || driveKind(dir) == "red" {
		return "", errCode("invalid", "Elige una carpeta de un disco o un USB (las de red no se admiten).")
	}
	raw, err := a.v.Bytes()
	if err != nil {
		return "", err
	}
	return a.writeBackup(dir, raw, keep)
}

func volumeOf(path string) (root string, serial uint32, label string, ok bool) {
	root = filepath.VolumeName(path)
	if root == "" {
		return "", 0, "", false
	}
	root += `\`
	p, _ := windows.UTF16PtrFromString(root)
	lab := make([]uint16, 261)
	var fsFlags, maxLen uint32
	if err := windows.GetVolumeInformation(p, &lab[0], uint32(len(lab)), &serial, &maxLen, &fsFlags, nil, 0); err != nil {
		return root, 0, "", false
	}
	return root, serial, windows.UTF16ToString(lab), true
}

// resolveTarget encuentra la carpeta de un destino aunque el disco haya
// cambiado de letra. ok=false si el disco no está conectado.
func resolveTarget(t BackupTarget) (string, bool) {
	root, serial, _, ok := volumeOf(t.Path)
	if ok && (t.Serial == 0 || serial == t.Serial) {
		return t.Path, true
	}
	if t.Serial == 0 || root == "" {
		return "", false
	}
	rest := strings.TrimPrefix(t.Path, filepath.VolumeName(t.Path))
	for c := 'D'; c <= 'Z'; c++ {
		drive := string(c) + ":"
		if _, s, _, ok := volumeOf(drive + `\`); ok && s == t.Serial {
			return drive + rest, true
		}
	}
	return "", false
}

// driveKind dice qué tipo de disco es (para avisar si la copia se queda en el
// mismo disco del sistema, que no protege si se pierde o se rompe el PC).
func driveKind(path string) string {
	root := filepath.VolumeName(path)
	if root == "" {
		return "red"
	}
	p, _ := windows.UTF16PtrFromString(root + `\`)
	switch windows.GetDriveType(p) {
	case windows.DRIVE_REMOVABLE:
		return "usb"
	case windows.DRIVE_REMOTE:
		return "red"
	case windows.DRIVE_FIXED:
		sys := os.Getenv("SystemDrive")
		if strings.EqualFold(root, sys) {
			return "sistema"
		}
		return "disco"
	}
	return "otro"
}

func (a *Agent) addBackupTarget(path string, keep int) (any, error) {
	path = filepath.Clean(strings.TrimSpace(path))
	if !filepath.IsAbs(path) {
		return nil, errCode("invalid", "Elige una carpeta.")
	}
	if strings.HasPrefix(path, `\\`) || driveKind(path) == "red" {
		return nil, errCode("invalid", "Las carpetas de red no se admiten: usa un disco o un USB.")
	}
	if strings.HasPrefix(strings.ToLower(path), strings.ToLower(dataDir())) {
		return nil, errCode("invalid", "Elige una carpeta fuera de la de TurboVAULT (mejor en otro disco).")
	}
	if keep <= 0 {
		keep = 10
	}
	_, serial, label, _ := volumeOf(path)
	for _, b := range getSettings().Backups {
		same := strings.EqualFold(filepath.Clean(b.Path), path)
		if now, ok := resolveTarget(b); ok && strings.EqualFold(filepath.Clean(now), path) {
			same = true // el mismo USB con otra letra
		}
		if same {
			return nil, errCode("dupe", "Esa carpeta ya está en la lista.")
		}
	}
	t := BackupTarget{ID: vault.NewID()[:8], Path: path, Label: label, Serial: serial, Keep: keep}
	if k := driveKind(path); k != "usb" && k != "disco" {
		t.Serial = 0 // solo los discos que pueden cambiar de letra se buscan por número de serie
	}
	updateSettings(func(s *Settings) { s.Backups = append(s.Backups, t) })
	a.runBackups(true)
	return a.backupStatus(), nil
}

// TargetStatus es un destino de copia para la ventana.
type TargetStatus struct {
	BackupTarget
	Connected bool   `json:"connected"`
	Kind      string `json:"kind"`
	Current   string `json:"current"` // ruta con la letra de ahora
	Copies    int    `json:"copies"`
}

func (a *Agent) backupStatus() []TargetStatus {
	out := []TargetStatus{}
	for _, t := range getSettings().Backups {
		ts := TargetStatus{BackupTarget: t, Kind: driveKind(t.Path)}
		if dir, ok := resolveTarget(t); ok {
			ts.Connected, ts.Current = true, dir
			if es, err := os.ReadDir(dir); err == nil {
				for _, e := range es {
					if strings.HasPrefix(e.Name(), backupPrefix) && strings.HasSuffix(e.Name(), backupExt) {
						ts.Copies++
					}
				}
			}
		}
		out = append(out, ts)
	}
	return out
}
