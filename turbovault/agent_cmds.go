package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"runtime/debug"
	"sort"
	"strings"
	"time"

	"turbovault/internal/csvio"
	"turbovault/internal/gen"
	"turbovault/internal/match"
	"turbovault/internal/totp"
	"turbovault/internal/vault"
	"turbovault/internal/winsec"
)

// Órdenes que admite el puente del navegador. Todo lo demás es solo para la
// ventana de TurboVAULT.
var extCmds = map[string]bool{
	"hello": true, "state": true, "matches": true, "fill": true, "totp": true, "check": true,
	"save": true, "never": true, "generate": true, "copy": true, "search": true, "pairRequest": true,
	"lock": true, "strength": true, "copyText": true, "cards": true, "fillCard": true, "aspecto": true,
}

// Órdenes del navegador que tocan datos de la bóveda: solo si la extensión
// cargada es la original.
var needsSecretOK = map[string]bool{
	"matches": true, "fill": true, "totp": true, "check": true, "save": true, "copy": true, "search": true, "pairRequest": true,
	"cards": true, "fillCard": true,
}

// Órdenes que funcionan con la bóveda cerrada.
var lockedOK = map[string]bool{
	"hello": true, "state": true, "create": true, "unlock": true, "lock": true, "generate": true,
	"strength": true, "suggest": true, "settings": true, "setSettings": true, "pairRequest": true, "checkBackup": true,
	"restore": true, "backupTargets": true, "addBackupTarget": true, "removeBackupTarget": true,
	"backupNow": true, "quit": true, "copyText": true, "aspecto": true,
}

func decode(raw json.RawMessage, v any) error {
	if len(raw) == 0 {
		return nil
	}
	if err := json.Unmarshal(raw, v); err != nil {
		return errCode("invalid", "Petición mal formada.")
	}
	return nil
}

func (a *Agent) dispatch(cs *connState, cmd string, raw json.RawMessage) (any, error) {
	if cs.peer.Role == roleLauncher {
		if cmd != "openWindow" {
			return nil, errDenied
		}
		var p struct{ Mode string }
		decode(raw, &p)
		return nil, a.openWindow(p.Mode)
	}
	if cs.peer.Role != roleApp && cs.peer.Role != roleExt {
		return nil, errDenied
	}
	ext := cs.peer.Role == roleExt
	if ext && !extCmds[cmd] {
		return nil, errDenied
	}
	if !lockedOK[cmd] {
		if a.expired() || !a.v.Unlocked() {
			return nil, errLocked
		}
		if ext && cmd != "pairRequest" && !cs.isPaired() && !a.checkPaired(cs) {
			return nil, errUnpaired
		}
	}
	if ext {
		if needsSecretOK[cmd] {
			bad := extensionModified(cs.peer.UserData)
			if cs.peer.LoadExt {
				bad = "el navegador carga extensiones por línea de órdenes"
			}
			if strings.HasPrefix(bad, notFoundMsg) {
				// No es que esté cambiada: aún no se puede comprobar (recién cargada). Sin
				// alarma ni aviso; se vuelve a mirar en unos segundos.
				return nil, errCode("notfound", "TurboVAULT aún no encuentra la extensión en los perfiles del navegador (si acabas de cargarla, el navegador tarda unos segundos en apuntarla). Vuelve a intentarlo en un momento.")
			}
			if bad != "" {
				a.warnExtension(bad)
				return nil, errCode("tampered", "La extensión de TurboVAULT ha sido modificada ("+bad+"). Por seguridad no recibe contraseñas: reinstálala desde TurboVAULT → Ajustes → Navegador.")
			}
		}
		return a.extCmd(cs, cmd, raw)
	}
	return a.appCmd(cmd, raw)
}

// ======================= ventana =======================

type itemArgs struct {
	ID    string        `json:"id"`
	Trash bool          `json:"trash"`
	On    bool          `json:"on"`
	Item  vault.Item    `json:"item"`
	Sec   *vault.Secret `json:"secret"`
	Field string        `json:"field"`
	Force bool          `json:"force"` // guardar encima aunque haya cambiado mientras se editaba
}

type TOTPInfo struct {
	Code   string `json:"code"`
	Left   int    `json:"left"`
	Period int    `json:"period"`
}

func totpOf(secret string) (*TOTPInfo, error) {
	if secret == "" {
		return nil, nil
	}
	k, err := totp.Parse(secret)
	if err != nil {
		return nil, err
	}
	code, left := k.Code(time.Now())
	return &TOTPInfo{Code: code, Left: left, Period: k.Period}, nil
}

func (a *Agent) appCmd(cmd string, raw json.RawMessage) (any, error) {
	switch cmd {
	case "state":
		return a.stateFor(nil), nil

	case "create":
		var p struct{ Master string }
		if err := decode(raw, &p); err != nil {
			return nil, err
		}
		if s := gen.Check(p.Master, true); s.Score < 3 {
			return nil, errCode("weak", "Esa contraseña maestra es demasiado fácil de adivinar. "+s.Warning)
		}
		gen := a.lockGen.Load()
		s := getSettings()
		a.mu.Lock()
		a.expires = time.Now().Add(time.Duration(s.SessionMin) * time.Minute)
		a.mu.Unlock()
		if err := a.v.Create(p.Master); err != nil {
			return nil, err
		}
		debug.FreeOSMemory()
		_ = secureDataDir()
		if a.lockGen.Load() != gen {
			a.lockNow("windows")
			return nil, errCode("interrupted", "Se bloqueó el equipo mientras se creaba. La bóveda está creada: ábrela con tu contraseña maestra.")
		}
		a.mu.Lock()
		a.masterAt = time.Now()
		if a.timer != nil {
			a.timer.Stop()
		}
		a.timer = time.AfterFunc(time.Until(a.expires), func() { a.lockNow("tiempo") })
		a.mu.Unlock()
		a.event(vault.Event{Kind: "create", Src: "app"})
		a.broadcast()
		a.requestBackup()
		return a.stateFor(nil), nil

	case "unlock":
		var p struct{ Master string }
		if err := decode(raw, &p); err != nil {
			return nil, err
		}
		if err := a.unlock(p.Master); err != nil {
			return nil, err
		}
		return a.stateFor(nil), nil

	case "lock":
		a.lockNow("manual")
		return nil, nil

	case "quit":
		go func() { time.Sleep(100 * time.Millisecond); a.shutdown() }()
		return nil, nil

	case "items":
		var p itemArgs
		decode(raw, &p)
		return a.v.Items(p.Trash)

	case "get":
		var p itemArgs
		decode(raw, &p)
		it, sec, err := a.v.Get(p.ID)
		if err != nil {
			return nil, err
		}
		out := map[string]any{"item": it, "secret": sec}
		if t, err := totpOf(sec.TOTP); err == nil && t != nil {
			out["totp"] = t
		}
		return out, nil

	case "totp":
		var p itemArgs
		decode(raw, &p)
		_, sec, err := a.v.Get(p.ID)
		if err != nil {
			return nil, err
		}
		t, err := totpOf(sec.TOTP)
		if err != nil {
			return nil, errCode("invalid", err.Error())
		}
		return t, nil

	case "save":
		var p itemArgs
		if err := decode(raw, &p); err != nil {
			return nil, err
		}
		if err := a.checkEdit(p); err != nil {
			return nil, err
		}
		it, err := a.saveItem(p.Item, p.Sec, "app")
		if err != nil {
			return nil, err
		}
		return it, nil

	case "delete", "untrash", "purge", "fav":
		var p itemArgs
		decode(raw, &p)
		var err error
		switch cmd {
		case "delete":
			err = a.v.Delete(p.ID)
		case "untrash":
			err = a.v.Restore(p.ID)
		case "purge":
			err = a.v.Purge(p.ID)
		case "fav":
			err = a.v.SetFav(p.ID, p.On)
		}
		if err == nil {
			a.broadcast()
			a.requestBackup()
		}
		return nil, err

	case "bulk":
		var p struct {
			IDs []string
			Do  string
			Tag string
		}
		if err := decode(raw, &p); err != nil {
			return nil, err
		}
		return a.bulk(p.Do, p.IDs, p.Tag)

	case "ignore":
		var p struct {
			IDs, Kinds []string
			On         bool
		}
		if err := decode(raw, &p); err != nil {
			return nil, err
		}
		n, err := a.v.SetIgnore(p.IDs, p.Kinds, p.On)
		if err == nil && n > 0 {
			a.broadcast()
			a.requestBackup()
		}
		return n, err

	case "revert":
		var p struct {
			ID    string
			Index int
			Until int64
		}
		decode(raw, &p)
		return a.revert(p.ID, p.Index, p.Until)

	case "recovery":
		var p struct {
			ID, Code string
			Used     bool
		}
		decode(raw, &p)
		return a.useRecovery(p.ID, p.Code, p.Used)

	case "pending":
		var p struct{ ID, Password string }
		decode(raw, &p)
		return a.setPending(p.ID, p.Password)

	case "find":
		var p struct{ Q string }
		decode(raw, &p)
		return a.deepSearch(p.Q, false)

	case "codes":
		return a.codes(time.Now())

	case "testTotp":
		var p struct{ Secret string }
		decode(raw, &p)
		return testTOTP(p.Secret)

	case "extend":
		// Solo la ventana, y solo si no se ha pedido que la sesión acabe siempre a su hora.
		s := getSettings()
		if s.SessionFixed {
			return nil, errCode("denied", "En Ajustes está puesto que la bóveda se cierre siempre a su hora.")
		}
		a.resetSession(s.SessionMin)
		a.broadcast()
		return nil, nil

	case "quickInfo":
		return a.quickInfo(), nil

	case "quickWrite":
		var p struct{ ID, Target string }
		decode(raw, &p)
		return nil, a.quickWrite(p.ID, p.Target)

	case "emptyTrash":
		n, err := a.v.EmptyTrash()
		if err == nil {
			a.requestBackup()
		}
		return n, err

	case "copy":
		var p itemArgs
		decode(raw, &p)
		return a.copyField(p.ID, p.Field, "", "app")

	case "copyText":
		var p struct {
			Text   string
			Secret bool
		}
		decode(raw, &p)
		if p.Secret {
			secs, err := a.copySecret(p.Text)
			return map[string]int{"clearIn": secs}, err
		}
		_, err := clipSet(p.Text, false)
		return nil, err

	case "generate":
		var p gen.Options
		if len(raw) > 0 {
			if err := decode(raw, &p); err != nil {
				return nil, err
			}
			// Lo último del Generador es también lo que usan el dado del editor, la bandeja
			// y el navegador: un PIN o nada marcado no vale para una web.
			if usableGen(p) {
				updateSettings(func(s *Settings) { s.Gen = p })
			}
		} else {
			p = getSettings().Gen
		}
		return generate(p)

	case "suggest":
		// Frase para la contraseña maestra (no cambia las opciones guardadas).
		return generate(gen.Options{Mode: "words", Words: 5, Sep: "-", Capitalize: true, Number: true})

	case "strength":
		var p struct {
			Password string
			Master   bool
			Inputs   []string
		}
		decode(raw, &p)
		return gen.Check(p.Password, p.Master, p.Inputs...), nil

	case "health":
		return a.health()

	case "breach":
		return a.breachCheck()

	case "events":
		return a.v.Events()

	case "clearEvents":
		return nil, a.v.ClearEvents()

	case "never":
		return a.v.Never()

	case "setNever":
		var p struct {
			Host string
			On   bool
		}
		decode(raw, &p)
		return nil, a.v.SetNever(p.Host, p.On)

	case "pairs":
		return a.v.Pairs()

	case "unpair":
		var p struct{ Hash string }
		decode(raw, &p)
		if err := a.v.RemovePair(p.Hash); err != nil {
			return nil, err
		}
		a.event(vault.Event{Kind: "unpair", Src: "app"})
		a.mu.Lock()
		for _, cs := range a.conns {
			if cs.hash() == p.Hash {
				cs.setPair(p.Hash, false)
			}
		}
		a.mu.Unlock()
		a.broadcast()
		return nil, nil

	case "approvePair", "rejectPair":
		var p struct{ Code string }
		decode(raw, &p)
		a.mu.Lock()
		pend := a.pending
		a.pending = nil
		a.mu.Unlock()
		if pend == nil {
			return nil, errCode("notfound", "No hay ninguna vinculación pendiente.")
		}
		if cmd == "approvePair" {
			if p.Code != pend.Code {
				return nil, errCode("invalid", "El código no coincide.")
			}
			if err := a.v.AddPair(pend.Hash, pend.Browser); err != nil {
				return nil, err
			}
			a.event(vault.Event{Kind: "pair", Title: pend.Browser, Src: "app"})
		}
		a.broadcast()
		return nil, nil

	case "settings":
		return a.settingsForUI(), nil

	case "setSettings":
		var p struct {
			SessionMin  *int
			ClipSeconds *int
			NotifyFill  *bool
			Autostart   *bool
			HideCapture *bool
			BreachCheck *bool
			AutoBreach  *bool
			LockOnClose *bool
			LockOnMin   *bool
			RevealSec   *int
			Cards       *bool
			CardAsk     *bool
			CardMask    *bool

			SessionFixed *bool
			SortBy       *string
			BackupQuiet  *int64
			QuickKey     *string
		}
		if err := decode(raw, &p); err != nil {
			return nil, err
		}
		if p.QuickKey != nil {
			if err := a.setQuickKey(*p.QuickKey); err != nil {
				return nil, err
			}
		}
		s := updateSettings(func(s *Settings) {
			if p.SessionMin != nil {
				s.SessionMin = *p.SessionMin
			}
			if p.ClipSeconds != nil {
				s.ClipSeconds = *p.ClipSeconds
			}
			if p.NotifyFill != nil {
				s.NotifyFill = *p.NotifyFill
			}
			if p.Autostart != nil {
				s.Autostart = *p.Autostart
			}
			if p.HideCapture != nil {
				s.HideCapture = *p.HideCapture
			}
			if p.BreachCheck != nil {
				s.BreachCheck = *p.BreachCheck
			}
			if p.AutoBreach != nil {
				s.AutoBreach = *p.AutoBreach
			}
			if p.LockOnClose != nil {
				s.LockOnClose = *p.LockOnClose
			}
			if p.LockOnMin != nil {
				s.LockOnMin = *p.LockOnMin
			}
			if p.RevealSec != nil {
				s.RevealSec = *p.RevealSec
			}
			if p.Cards != nil {
				s.Cards = *p.Cards
			}
			if p.CardAsk != nil {
				s.CardAsk = *p.CardAsk
			}
			if p.CardMask != nil {
				s.CardMask = *p.CardMask
			}
			if p.SessionFixed != nil {
				s.SessionFixed = *p.SessionFixed
			}
			if p.SortBy != nil {
				s.SortBy = *p.SortBy
			}
			if p.BackupQuiet != nil {
				s.BackupQuiet = *p.BackupQuiet
			}
		})
		if p.Cards != nil && !s.Cards {
			a.cancelCard() // si había una tarjeta esperando, ya no se rellena
		}
		if p.Autostart != nil {
			setAutostart(*p.Autostart)
		}
		if p.SessionMin != nil {
			a.resetSession(s.SessionMin)
		}
		if p.SortBy == nil && p.BackupQuiet == nil {
			a.broadcast() // el orden de la lista no le importa a nadie más
		}
		return a.settingsForUI(), nil

	case "verifyMaster":
		var p struct{ Master string }
		decode(raw, &p)
		if err := a.verifyMaster(p.Master); err != nil {
			return nil, err
		}
		a.mu.Lock()
		a.masterAt = time.Now()
		a.mu.Unlock()
		return nil, nil

	case "approveCard", "rejectCard":
		var p struct{ Nonce, Master string }
		decode(raw, &p)
		return nil, a.answerCard(p.Nonce, cmd == "approveCard", p.Master)

	case "changeMaster":
		var p struct{ Old, New string }
		if err := decode(raw, &p); err != nil {
			return nil, err
		}
		if s := gen.Check(p.New, true); s.Score < 3 {
			return nil, errCode("weak", "La contraseña maestra nueva es demasiado fácil de adivinar. "+s.Warning)
		}
		if err := a.masterTry(func() error { return a.v.ChangeMaster(p.Old, p.New) }); err != nil {
			return nil, err
		}
		a.forgetFails()
		a.event(vault.Event{Kind: "master", Src: "app"})
		a.requestBackup()
		return nil, nil

	case "importPlan":
		var p struct{ Path string }
		decode(raw, &p)
		_, plan, err := a.readImport(p.Path)
		return plan, err

	case "import":
		var p struct {
			Path string
			Mark string
			Pick []int
			Wipe bool
		}
		if err := decode(raw, &p); err != nil {
			return nil, err
		}
		return a.importFile(p.Path, p.Mark, p.Pick, p.Wipe)

	case "exportInfo":
		return a.exportInfo()

	case "export":
		var p struct{ Path, Master string }
		decode(raw, &p)
		return a.exportCSV(p.Path, p.Master)

	case "backupTargets":
		return a.backupStatus(), nil

	case "addBackupTarget":
		var p struct {
			Path string
			Keep int
		}
		decode(raw, &p)
		return a.addBackupTarget(p.Path, p.Keep)

	case "setBackupKeep":
		var p struct {
			ID   string
			Keep int
		}
		decode(raw, &p)
		if p.Keep < 1 || p.Keep > 100 {
			return nil, errCode("invalid", "Se pueden guardar entre 1 y 100 copias.")
		}
		updateTarget(p.ID, func(b *BackupTarget) { b.Keep = p.Keep })
		return a.backupStatus(), nil

	case "removeBackupTarget":
		var p struct{ ID string }
		decode(raw, &p)
		updateSettings(func(s *Settings) {
			out := s.Backups[:0]
			for _, b := range s.Backups {
				if b.ID != p.ID {
					out = append(out, b)
				}
			}
			s.Backups = out
		})
		return a.backupStatus(), nil

	case "backupNow":
		var p struct{ Path string }
		decode(raw, &p)
		if p.Path == "" {
			a.runBackups(true)
			return a.backupStatus(), nil
		}
		file, err := a.backupTo(p.Path, 0)
		if err == nil {
			a.event(vault.Event{Kind: "backup", Title: file, Src: "app"})
		}
		return file, err

	case "checkBackup":
		var p struct{ Path, Master string }
		decode(raw, &p)
		return a.checkBackup(p.Path, p.Master)

	case "merge":
		var p struct {
			Path, Master string
			Keys         []string
		}
		if err := decode(raw, &p); err != nil {
			return nil, err
		}
		return a.mergeCopy(p.Path, p.Master, p.Keys)

	case "restore":
		var p struct{ Path, Master string }
		decode(raw, &p)
		if p.Path == "auto" {
			p.Path = rescuePath()
		}
		if winsec.SamePath(p.Path, vaultPath()) {
			return nil, errCode("invalid", "Esa es la bóveda que ya estás usando.")
		}
		var saved string
		gen := a.lockGen.Load()
		err := a.masterTry(func() error {
			var e error
			saved, e = a.v.ReplaceWith(p.Path, p.Master)
			return e
		})
		if errors.Is(err, vault.ErrWrong) {
			return nil, errCode("wrong", "La contraseña maestra de esa copia no es esa.")
		}
		if err != nil {
			return nil, err
		}
		a.lockNow("restaurar")
		_ = secureDataDir()
		updateSettings(func(s *Settings) { s.MaxRev = 0 }) // la restaurada es la buena desde ahora
		// Solo se abre si nada más la ha cerrado mientras se restauraba.
		if err := a.unlockGen(p.Master, gen+1); err == nil {
			a.event(vault.Event{Kind: "restore", Title: filepath.Base(p.Path), Src: "app"})
		}
		return map[string]string{"saved": saved}, nil
	}
	return nil, errCode("invalid", "Orden desconocida: "+cmd)
}

func generate(o gen.Options) (map[string]any, error) {
	r, err := gen.Generate(o)
	if err != nil {
		return nil, errCode("invalid", err.Error())
	}
	return map[string]any{"password": r.Password, "bits": r.Bits, "strength": gen.Check(r.Password, false)}, nil
}

func normalizeURLs(in []string) []string {
	var out []string
	seen := map[string]bool{}
	for _, u := range in {
		u = strings.TrimSpace(u)
		if u == "" {
			continue
		}
		if !strings.Contains(u, "://") {
			u = "https://" + u
		}
		if seen[strings.ToLower(u)] {
			continue
		}
		seen[strings.ToLower(u)] = true
		out = append(out, u)
	}
	return out
}

// checkEdit mira lo que llega del editor antes de guardarlo: que la entrada no haya
// cambiado mientras se editaba (el navegador actualiza contraseñas por su cuenta) y que
// las webs nuevas lo sean de verdad.
func (a *Agent) checkEdit(p itemArgs) error {
	had := map[string]bool{}
	if p.Item.ID != "" {
		old, _, err := a.v.Get(p.Item.ID)
		if err == nil {
			if !p.Force && p.Item.Updated != 0 && p.Item.Updated != old.Updated {
				return errCode("stale", "Esta entrada ha cambiado mientras la editabas.")
			}
			for _, u := range old.URLs {
				had[u] = true
			}
		}
	}
	for _, u := range p.Item.URLs {
		u = strings.TrimSpace(u)
		if u == "" || had[u] || match.Valid(u) {
			continue
		}
		if match.Host(u) != "" && !strings.Contains(u, "*") {
			return errCode("badurl", fmt.Sprintf("«%s» no parece una web: le falta el final (.es, .com…). Si es un aparato de tu red, escribe http://%s", u, u))
		}
		return errCode("badurl", fmt.Sprintf("«%s» no es una web. Escribe algo como ejemplo.com.", u))
	}
	return nil
}

// saveItem valida y guarda una entrada.
func (a *Agent) saveItem(it vault.Item, sec *vault.Secret, src string) (vault.Item, error) {
	it.URLs = normalizeURLs(it.URLs)
	it.Title = strings.TrimSpace(it.Title)
	it.Username = strings.TrimSpace(it.Username)
	it.Tags = vault.CleanTags(it.Tags)
	if it.Type == vault.TypeCard {
		if err := cleanCard(&it, sec); err != nil {
			return vault.Item{}, err
		}
	}
	if it.Title == "" {
		if len(it.URLs) > 0 {
			it.Title = match.Host(it.URLs[0])
		}
		if it.Title == "" {
			it.Title = "Sin título"
		}
	}
	if sec != nil {
		sec.TOTP = strings.TrimSpace(sec.TOTP)
		if sec.TOTP != "" {
			if _, err := totp.Parse(sec.TOTP); err != nil {
				return vault.Item{}, errCode("invalid", err.Error())
			}
		}
		if sec.Password != "" {
			inputs := []string{it.Username}
			for _, u := range it.URLs {
				inputs = append(inputs, match.Host(u))
			}
			it.Score = gen.Check(sec.Password, false, inputs...).Score
		}
		sec.Recovery = vault.CleanRecovery(sec.Recovery)
		var fields []vault.Field
		for _, f := range sec.Fields {
			if strings.TrimSpace(f.Name) != "" || f.Value != "" {
				fields = append(fields, f)
			}
		}
		sec.Fields = fields
	}
	isNew := it.ID == ""
	newPw := ""
	if !isNew && sec != nil {
		if _, old, err := a.v.Get(it.ID); err == nil && old.Password != sec.Password {
			newPw = sec.Password
			sec.Fields = dropPending(sec.Fields) // ya se ha cambiado: la que esperaba no hace falta
			a.forgetBreach(it.ID)                // lo que se supo era de la contraseña de antes
		}
	} else if isNew && sec != nil {
		newPw = sec.Password
	}
	saved, err := a.v.Put(it, sec)
	if err != nil {
		return vault.Item{}, err
	}
	if newPw != "" && saved.Type == vault.TypeLogin {
		a.checkOneBreach(saved.ID, newPw)
	}
	kind := "edit"
	if isNew {
		kind = "add"
	}
	a.event(vault.Event{Kind: kind, Item: saved.ID, Title: saved.Title, Src: src})
	a.broadcast()
	a.requestBackup()
	return saved, nil
}

// bulk hace lo mismo con varias entradas a la vez, en una sola escritura.
func (a *Agent) bulk(do string, ids []string, tag string) (int, error) {
	var n int
	var err error
	switch do {
	case "delete":
		n, err = a.v.DeleteMany(ids)
	case "untrash":
		n, err = a.v.RestoreMany(ids)
	case "purge":
		n, err = a.v.PurgeMany(ids)
	case "fav", "unfav":
		n, err = a.v.SetFavMany(ids, do == "fav")
	case "tag", "untag":
		n, err = a.v.SetTag(ids, tag, do == "tag")
	default:
		return 0, errCode("invalid", "Orden desconocida: "+do)
	}
	if err == nil && n > 0 {
		a.broadcast()
		a.requestBackup()
	}
	return n, err
}

// revert vuelve a una contraseña anterior de la entrada.
func (a *Agent) revert(id string, i int, until int64) (any, error) {
	it, _, err := a.v.Get(id)
	if err != nil {
		return nil, err
	}
	inputs := []string{it.Username}
	for _, u := range it.URLs {
		inputs = append(inputs, match.Host(u))
	}
	now := ""
	out, err := a.v.Revert(id, i, until, func(pw string) int {
		now = pw
		return gen.Check(pw, false, inputs...).Score
	})
	if errors.Is(err, vault.ErrNotFound) {
		return nil, errCode("stale", "Las contraseñas anteriores han cambiado mientras tanto. Vuelve a mirarlas.")
	}
	if err != nil {
		return nil, err
	}
	a.forgetBreach(id)
	a.checkOneBreach(id, now)
	a.event(vault.Event{Kind: "edit", Item: id, Title: out.Title, Src: "app"})
	a.broadcast()
	a.requestBackup()
	return out, nil
}

// copyField copia al portapapeles un campo de una entrada.
func (a *Agent) copyField(id, field, origin, src string) (any, error) {
	it, sec, err := a.v.Get(id)
	if err != nil {
		return nil, err
	}
	var text string
	secret := true
	switch {
	case field == "password":
		text = sec.Password
	case field == "username":
		text, secret = it.Username, false
	case field == "notes":
		text = sec.Notes
	case field == "totp":
		t, err := totpOf(sec.TOTP)
		if err != nil || t == nil {
			return nil, errCode("invalid", "Esta entrada no tiene 2FA.")
		}
		text = t.Code
	case field == "totp:next": // al de ahora le quedan segundos: el siguiente
		k, err := totp.Parse(sec.TOTP)
		if err != nil {
			return nil, errCode("invalid", "Esta entrada no tiene 2FA.")
		}
		text = nextCode(k, time.Now())
	case strings.HasPrefix(field, "field:"):
		var i int
		fmt.Sscanf(field, "field:%d", &i)
		if i < 0 || i >= len(sec.Fields) {
			return nil, errCode("notfound", "Ese campo no existe.")
		}
		text, secret = sec.Fields[i].Value, sec.Fields[i].Hidden
	case strings.HasPrefix(field, "history:"):
		var i int
		fmt.Sscanf(field, "history:%d", &i)
		if i < 0 || i >= len(sec.History) {
			return nil, errCode("notfound", "No existe.")
		}
		text = sec.History[i].Password
	case strings.HasPrefix(field, "card:"):
		c := sec.Card
		if it.Type != vault.TypeCard || c == nil {
			return nil, errCode("invalid", "Esta entrada no es una tarjeta.")
		}
		switch field {
		case "card:number":
			text = c.Number
		case "card:holder":
			text, secret = c.Holder, false
		case "card:exp":
			if c.ExpMonth != "" {
				text = c.ExpMonth + "/" + c.ExpYear[len(c.ExpYear)-2:]
			}
			secret = false
		case "card:cvc":
			text = c.CVC
		case "card:pin":
			text = c.PIN
		default:
			return nil, errCode("invalid", "Campo desconocido.")
		}
	default:
		return nil, errCode("invalid", "Campo desconocido.")
	}
	if text == "" {
		return nil, errCode("invalid", "Está vacío.")
	}
	if !secret {
		_, err := clipSet(text, false)
		return map[string]int{"clearIn": 0}, err
	}
	secs, err := a.copySecret(text)
	if err != nil {
		return nil, err
	}
	if field == "password" || field == "totp" || field == "totp:next" || field == "card:number" || field == "card:cvc" {
		a.v.Touch(id)
		a.event(vault.Event{Kind: "copy", Item: id, Title: it.Title, Origin: origin, Src: src})
	}
	return map[string]int{"clearIn": secs}, nil
}

// ======================= importar y exportar =======================

// wipeFile sobrescribe un archivo con ceros antes de borrarlo (en un SSD no hay
// garantía total, pero no se deja el texto tal cual).
func wipeFile(path string) error {
	st, err := os.Stat(path)
	if err != nil {
		return err
	}
	f, err := os.OpenFile(path, os.O_WRONLY, 0)
	if err == nil {
		zero := make([]byte, 64<<10)
		for left := st.Size(); left > 0; {
			n := int64(len(zero))
			if left < n {
				n = left
			}
			if _, err := f.Write(zero[:n]); err != nil {
				break
			}
			left -= n
		}
		f.Sync()
		f.Close()
	}
	return os.Remove(path)
}

// ExportInfo cuenta lo que va y lo que no cabe en el CSV, para decirlo antes.
type ExportInfo struct {
	Entries int `json:"entries"`
	Cards   int `json:"cards"`
	History int `json:"history"` // contraseñas anteriores
	Trash   int `json:"trash"`
}

func (a *Agent) exportInfo() (ExportInfo, error) {
	var out ExportInfo
	if err := a.v.Each(func(it vault.Item, s vault.Secret) {
		if it.Type == vault.TypeCard {
			out.Cards++
			return
		}
		out.Entries++
		out.History += len(s.History)
	}); err != nil {
		return out, err
	}
	trash, err := a.v.Items(true)
	out.Trash = len(trash)
	return out, err
}

func (a *Agent) exportCSV(path, master string) (any, error) {
	if err := a.verifyMaster(master); err != nil {
		if errors.Is(err, vault.ErrWrong) {
			return nil, errCode("wrong", "Contraseña maestra incorrecta.")
		}
		return nil, err
	}
	var recs []csvio.Record
	err := a.v.Each(func(it vault.Item, s vault.Secret) {
		if it.Type == vault.TypeCard {
			return // el CSV de contraseñas no tiene sitio para tarjetas (y mejor que no viajen sin cifrar)
		}
		for _, c := range s.Recovery {
			name := "Código de recuperación"
			if c.Used {
				name += " (usado)"
			}
			s.Fields = append(s.Fields, vault.Field{Name: name, Value: c.Code, Hidden: true})
		}
		r := csvio.Record{Title: it.Title, URLs: it.URLs, Username: it.Username, Password: s.Password, Notes: s.Notes, TOTP: s.TOTP,
			Fav: it.Fav, Note: it.Type == vault.TypeNote}
		for _, f := range s.Fields {
			r.Fields = append(r.Fields, csvio.Field{Name: f.Name, Value: f.Value, Hidden: f.Hidden})
		}
		recs = append(recs, r)
	})
	if err != nil {
		return nil, err
	}
	f, err := os.OpenFile(path, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o600)
	if err != nil {
		return nil, errCode("invalid", "No se pudo crear el archivo.")
	}
	werr := csvio.Write(f, recs)
	cerr := f.Close()
	for i := range recs {
		recs[i] = csvio.Record{}
	}
	if werr != nil || cerr != nil {
		os.Remove(path)
		return nil, errCode("error", "No se pudo escribir el archivo.")
	}
	a.event(vault.Event{Kind: "export", Title: filepath.Base(path), Src: "app"})
	return len(recs), nil
}

// ======================= navegador =======================

type extArgs struct {
	Token    string      `json:"token"`
	URL      string      `json:"url"`
	Frame    string      `json:"frame"` // marco que pide (el recuadro de pago de Stripe, Adyen…)
	ID       string      `json:"id"`
	Field    string      `json:"field"`
	Q        string      `json:"q"`
	Title    string      `json:"title"`
	Username string      `json:"username"`
	Password string      `json:"password"`
	Gen      gen.Options `json:"gen"`
}

// MatchItem es lo que ve la extensión de una entrada: nunca el secreto.
type MatchItem struct {
	ID       string `json:"id"`
	Title    string `json:"title"`
	Username string `json:"username"`
	Host     string `json:"host"`
	HasTOTP  bool   `json:"hasTotp"`
	HasPass  bool   `json:"hasPassword"`
	Exact    bool   `json:"exact"`
	Where    string `json:"where,omitempty"` // al buscar: dónde estaba, si no se ve
}

func toMatch(it vault.Item, page string) MatchItem {
	m := MatchItem{ID: it.ID, Title: it.Title, Username: it.Username, HasTOTP: it.HasTOTP, HasPass: it.HasPassword}
	for _, u := range it.URLs {
		if h := match.Host(u); h != "" && m.Host == "" {
			m.Host = h
		}
		if page != "" && match.Score(u, page) == 2 {
			m.Exact = true
			m.Host = match.Host(u)
		}
	}
	return m
}

func itemMatches(it vault.Item, page string) bool {
	for _, u := range it.URLs {
		if match.Matches(u, page) {
			return true
		}
	}
	return false
}

// secretGate cuenta una petición que revela un secreto. Si el navegador pide
// demasiados de golpe (lo normal es uno cada mucho), se cierra la bóveda: algo
// raro está pasando.
func (a *Agent) secretGate(cs *connState) error {
	if a.secrets.allow(15, 150) {
		return nil
	}
	a.event(vault.Event{Kind: "abuse", Title: "Demasiadas peticiones desde " + cs.peer.Browser, Src: "navegador"})
	a.lockNow("abuso")
	if a.tray != nil {
		a.tray.notify("TurboVAULT se ha cerrado", "El navegador ha pedido demasiadas contraseñas seguidas. Si no has sido tú, revisa tus extensiones.")
	}
	return errCode("ratelimit", "Demasiadas peticiones: TurboVAULT se ha cerrado por seguridad.")
}

func (a *Agent) extCmd(cs *connState, cmd string, raw json.RawMessage) (any, error) {
	var p extArgs
	if err := decode(raw, &p); err != nil {
		return nil, err
	}
	switch cmd {
	case "hello":
		if len(p.Token) >= 32 && len(p.Token) <= 256 {
			cs.setPair(pairHash(p.Token), false)
		}
		return a.stateFor(cs), nil

	case "state":
		return a.stateFor(cs), nil

	case "aspecto": // los colores elegidos en TurboSETUP
		l, err := aspectoDe("turbovault")
		return l.css(), err

	case "lock":
		a.lockNow("navegador")
		return nil, nil

	case "strength":
		return gen.Check(p.Password, false, p.Username, match.Host(p.URL)), nil

	case "generate":
		o := getSettings().Gen
		if p.Gen.Mode != "" {
			o = p.Gen
		}
		return generate(o)

	case "pairRequest":
		h := cs.hash()
		if h == "" || len(p.Token) < 32 || pairHash(p.Token) != h {
			return nil, errCode("invalid", "Falta el código de la extensión.")
		}
		code := pairCode(p.Token)
		a.mu.Lock()
		a.pending = &pairRequest{Hash: h, Code: code, Browser: cs.peer.Browser, Created: time.Now()}
		a.mu.Unlock()
		a.broadcast()
		return map[string]string{"code": code}, nil

	case "matches":
		if !a.lookups.allow(120, 2000) {
			return nil, errCode("ratelimit", "Demasiadas peticiones.")
		}
		if match.Origin(p.URL) == "" {
			return []MatchItem{}, nil
		}
		items, err := a.v.Items(false)
		if err != nil {
			return nil, err
		}
		out := []MatchItem{}
		for _, it := range items {
			if it.Type == vault.TypeLogin && itemMatches(it, p.URL) {
				out = append(out, toMatch(it, p.URL))
			}
		}
		sort.SliceStable(out, func(i, j int) bool {
			if out[i].Exact != out[j].Exact {
				return out[i].Exact
			}
			return strings.ToLower(out[i].Title) < strings.ToLower(out[j].Title)
		})
		return out, nil

	case "search":
		if !a.lookups.allow(120, 2000) {
			return nil, errCode("ratelimit", "Demasiadas peticiones.")
		}
		q := strings.TrimSpace(p.Q)
		words := strings.Fields(fold(q))
		out := []MatchItem{}
		if len([]rune(q)) < 2 {
			return out, nil
		}
		items, err := a.v.Items(false)
		if err != nil {
			return nil, err
		}
		found, err := a.deepSearch(q, true)
		if err != nil {
			return nil, err
		}
		where := map[string]string{}
		for _, f := range found {
			where[f.ID] = f.Where
		}
		for _, deep := range []bool{false, true} { // lo que se ve en la lista, primero
			for _, it := range items {
				if it.Type != vault.TypeLogin || len(out) >= 30 {
					continue
				}
				if deep && where[it.ID] != "" || !deep && hasAll(itemText(it), words) {
					m := toMatch(it, "")
					m.Where = where[it.ID]
					out = append(out, m)
				}
			}
		}
		return out, nil

	case "fill", "totp":
		origin := match.Origin(p.URL)
		if origin == "" {
			return nil, errCode("denied", "Solo se rellena en webs http o https.")
		}
		it, sec, err := a.v.Get(p.ID)
		if err != nil {
			return nil, err
		}
		if it.Deleted != 0 || !itemMatches(it, p.URL) {
			return nil, errCode("denied", "Esa entrada no es de esta web.")
		}
		if err := a.secretGate(cs); err != nil {
			return nil, err
		}
		out := map[string]any{}
		if cmd == "fill" {
			out["username"], out["password"] = it.Username, sec.Password
			a.v.Touch(it.ID)
			a.event(vault.Event{Kind: "fill", Item: it.ID, Title: it.Title, Origin: origin, Src: cs.peer.Browser})
			if getSettings().NotifyFill && a.tray != nil {
				a.tray.notify("Contraseña rellenada", it.Title+" en "+match.Host(p.URL))
			}
		}
		if t, err := totpOf(sec.TOTP); err == nil && t != nil {
			out["totp"] = t.Code
			if cmd == "totp" {
				a.event(vault.Event{Kind: "totp", Item: it.ID, Title: it.Title, Origin: origin, Src: cs.peer.Browser})
			}
		} else if cmd == "totp" {
			return nil, errCode("invalid", "Esta entrada no tiene 2FA.")
		}
		return out, nil

	case "copy":
		it, _, err := a.v.Get(p.ID)
		if err != nil {
			return nil, err
		}
		// Desde el menú se puede copiar de otra web (búsqueda), pero solo lo
		// básico de un inicio de sesión vivo, y cuenta para el límite.
		if it.Deleted != 0 || it.Type != vault.TypeLogin || (p.Field != "username" && p.Field != "password" && p.Field != "totp") {
			return nil, errDenied
		}
		if err := a.secretGate(cs); err != nil {
			return nil, err
		}
		return a.copyField(p.ID, p.Field, match.Origin(p.URL), cs.peer.Browser)

	case "check":
		// ¿Hay que ofrecer guardar lo que se ha escrito en esta web?
		host := match.Host(p.URL)
		if host == "" || p.Password == "" {
			return map[string]string{"status": "skip"}, nil
		}
		if !a.checks.allow(20, 200) {
			return nil, errCode("ratelimit", "Demasiadas peticiones.")
		}
		never, _ := a.v.Never()
		for _, h := range never {
			if h == host {
				return map[string]string{"status": "never"}, nil
			}
		}
		items, err := a.v.Items(false)
		if err != nil {
			return nil, err
		}
		var update *vault.Item
		for i, it := range items {
			if it.Type != vault.TypeLogin || !itemMatches(it, p.URL) {
				continue
			}
			sameUser := strings.EqualFold(it.Username, p.Username)
			if !sameUser && p.Username != "" {
				continue
			}
			_, sec, err := a.v.Get(it.ID)
			if err != nil {
				continue
			}
			if sec.Password == p.Password {
				return map[string]string{"status": "same", "id": it.ID}, nil
			}
			if sameUser && update == nil {
				update = &items[i]
			}
		}
		if update != nil {
			return map[string]string{"status": "update", "id": update.ID, "title": update.Title}, nil
		}
		return map[string]string{"status": "new", "title": host}, nil

	case "save":
		origin := match.Origin(p.URL)
		if origin == "" || p.Password == "" {
			return nil, errCode("invalid", "Nada que guardar.")
		}
		if err := a.secretGate(cs); err != nil {
			return nil, err
		}
		if p.ID != "" {
			it, sec, err := a.v.Get(p.ID)
			if err != nil {
				return nil, err
			}
			if !itemMatches(it, p.URL) {
				return nil, errCode("denied", "Esa entrada no es de esta web.")
			}
			sec.Password = p.Password
			if p.Username != "" {
				it.Username = p.Username
			}
			saved, err := a.saveItem(it, &sec, cs.peer.Browser)
			return toMatch(saved, p.URL), err
		}
		title := strings.TrimSpace(p.Title)
		if title == "" {
			title = match.Host(p.URL)
		}
		saved, err := a.saveItem(vault.Item{Type: vault.TypeLogin, Title: title, URLs: []string{origin}, Username: p.Username},
			&vault.Secret{Password: p.Password}, cs.peer.Browser)
		return toMatch(saved, p.URL), err

	case "copyText":
		// Copiar una contraseña recién generada en el menú de la extensión.
		if !cs.isPaired() && !a.checkPaired(cs) {
			return nil, errUnpaired
		}
		if p.Password == "" || len(p.Password) > 512 {
			return nil, errCode("invalid", "Nada que copiar.")
		}
		secs, err := a.copySecret(p.Password)
		return map[string]int{"clearIn": secs}, err

	case "never":
		host := match.Host(p.URL)
		if host == "" {
			return nil, errCode("invalid", "Web no válida.")
		}
		return nil, a.v.SetNever(host, true)

	case "cards":
		if !a.lookups.allow(120, 2000) {
			return nil, errCode("ratelimit", "Demasiadas peticiones.")
		}
		return a.cardList()

	case "fillCard":
		return a.fillCard(cs, p)
	}
	return nil, errDenied
}
