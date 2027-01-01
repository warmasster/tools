package main

// Traer contraseñas de otro gestor. Primero se lee el archivo y se enseña qué entraría
// (importPlan); después se guarda solo lo elegido (importFile). El archivo tiene que ser el
// mismo las dos veces.

import (
	"bytes"
	"fmt"
	"os"
	"strings"

	"turbovault/internal/csvio"
	"turbovault/internal/gen"
	"turbovault/internal/match"
	"turbovault/internal/totp"
	"turbovault/internal/vault"
)

type ImportResult struct {
	Source  string   `json:"source"`
	Added   int      `json:"added"`
	Dupes   int      `json:"dupes"`
	Skipped int      `json:"skipped"`
	Left    []string `json:"left"`    // filas con algo escrito que no se han podido traer
	Wiped   bool     `json:"wiped"`   // el archivo ya no está
	WipeErr bool     `json:"wipeErr"` // se pidió borrarlo y no se pudo
}

// ImportRow es una entrada que entraría, sin su contraseña.
type ImportRow struct {
	I        int    `json:"i"`
	Type     string `json:"type"`
	Title    string `json:"title"`
	Username string `json:"username,omitempty"`
	Host     string `json:"host,omitempty"`
	Password bool   `json:"password,omitempty"`
	TOTP     bool   `json:"totp,omitempty"`
	Other    bool   `json:"other,omitempty"` // esa cuenta ya está, con otra contraseña
	More     bool   `json:"more,omitempty"`  // ya está tal cual, pero esta trae algo que le falta
}

type ImportPlan struct {
	Source  string      `json:"source"`
	Mark    string      `json:"mark"` // huella del archivo: se importa el que se ha enseñado
	Rows    []ImportRow `json:"rows"`
	Dupes   int         `json:"dupes"`
	Skipped int         `json:"skipped"`
	Left    []string    `json:"left"`
}

// imported es cada dato suelto de una entrada, aparte de su web, usuario y contraseña: el
// 2FA, las webs, los campos, cada línea de la nota y lo de la tarjeta.
type imported map[string]bool

// covers: lo nuevo no trae nada que no esté ya. Se compara dato a dato y entero: lo que se
// da por repetido se pierde con el archivo.
func (h imported) covers(n imported) bool {
	for x := range n {
		if !h[x] {
			return false
		}
	}
	return true
}

func importedOf(it vault.Item, s vault.Secret) (string, imported) {
	u, x := "", imported{}
	add := func(kind, v string) {
		if v = strings.TrimSpace(v); v != "" {
			x[kind+"\x00"+v] = true
		}
	}
	for i, w := range it.URLs {
		h := strings.ToLower(match.Host(w))
		if i == 0 {
			u = h
		}
		if h == "" {
			h = w
		}
		add("web", h)
	}
	for _, f := range s.Fields {
		add("campo", f.Name+"="+f.Value)
	}
	for _, l := range strings.Split(s.Notes, "\n") {
		add("nota", l)
	}
	add("2fa", s.TOTP)
	if c := s.Card; c != nil {
		add("titular", strings.ToLower(c.Holder))
		add("caduca", c.ExpMonth+c.ExpYear)
		add("cvc", c.CVC)
		add("pin", c.PIN)
	}
	k := u + "\x00" + strings.ToLower(it.Username) + "\x00" + s.Password
	switch {
	case it.Type == vault.TypeCard && s.Card != nil:
		k = "tarjeta\x00" + s.Card.Number
	case s.Password == "" && u == "" && it.Username == "": // notas y entradas con solo 2FA: por su nombre
		k = "nota\x00" + strings.ToLower(it.Title)
	}
	return k, x
}

// entryOf pasa un registro del archivo a una entrada de la bóveda.
func entryOf(r csvio.Record) vault.Entry {
	it := vault.Item{Title: r.Title, Username: r.Username, Fav: r.Fav, Tags: vault.CleanTags(r.Tags), URLs: normalizeURLs(r.URLs)}
	if it.Title == "" && len(it.URLs) > 0 {
		it.Title = match.Host(it.URLs[0])
	}
	sec := &vault.Secret{Password: r.Password, Notes: r.Notes}
	for _, x := range r.Fields {
		sec.Fields = append(sec.Fields, vault.Field{Name: x.Name, Value: x.Value, Hidden: x.Hidden})
	}
	if r.TOTP != "" {
		if _, err := totp.Parse(r.TOTP); err == nil {
			sec.TOTP = r.TOTP
		} else {
			sec.Notes = strings.TrimSpace(sec.Notes + "\n2FA: " + r.TOTP)
		}
	}
	for _, h := range r.History {
		sec.History = append(sec.History, vault.OldPassword{Password: h.Password, Until: h.Until})
	}
	if r.Card != nil {
		it.Type = vault.TypeCard
		sec.Card = &vault.Card{Holder: r.Card.Holder, Number: r.Card.Number, ExpMonth: r.Card.ExpMonth, ExpYear: r.Card.ExpYear, CVC: r.Card.CVC}
		if cleanCard(&it, sec) != nil {
			// Un número a medias o una fecha rara: no vale como tarjeta, pero no se tira.
			it.Type, sec.Card = vault.TypeNote, nil
			for _, f := range [][2]string{{"Titular", r.Card.Holder}, {"Número", r.Card.Number}, {"Caducidad", strings.Trim(r.Card.ExpMonth+"/"+r.Card.ExpYear, "/")}, {"CVC", r.Card.CVC}} {
				if f[1] != "" {
					sec.Fields = append(sec.Fields, vault.Field{Name: f[0], Value: f[1], Hidden: true})
				}
			}
		}
	} else if r.Note || (r.Password == "" && len(it.URLs) == 0 && r.Username == "" && sec.TOTP == "") {
		it.Type = vault.TypeNote
	}
	if it.Title == "" {
		it.Title = "Importada"
	}
	if r.Password != "" {
		host := ""
		if len(it.URLs) > 0 {
			host = match.Host(it.URLs[0])
		}
		it.Score = gen.Check(r.Password, false, r.Username, host).Score
	}
	return vault.Entry{Item: it, Secret: sec}
}

// readImport lee el archivo y separa lo que entraría de lo que ya está.
func (a *Agent) readImport(path string) ([]vault.Entry, *ImportPlan, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, nil, errCode("invalid", "No se pudo abrir el archivo. Si está abierto en Excel, ciérralo y vuelve a probar.")
	}
	defer clear(raw)
	res, err := csvio.Read(bytes.NewReader(raw))
	if err != nil {
		return nil, nil, errCode("invalid", err.Error())
	}
	have := map[string][]imported{}
	accounts := map[string]bool{}
	account := func(k string) string { // la web y el usuario, sin la contraseña
		p := strings.SplitN(k, "\x00", 3)
		if len(p) < 3 || p[0]+p[1] == "" {
			return ""
		}
		return p[0] + "\x00" + p[1]
	}
	if err := a.v.Each(func(it vault.Item, s vault.Secret) {
		k, x := importedOf(it, s)
		have[k] = append(have[k], x)
		accounts[account(k)] = true
	}); err != nil {
		return nil, nil, err
	}
	plan := &ImportPlan{Source: res.Source, Mark: fileHash(raw), Rows: []ImportRow{}, Skipped: res.Skipped, Left: append([]string{}, res.Left...)}
	var entries []vault.Entry
	for _, r := range res.Records {
		e := entryOf(r)
		k, x := importedOf(e.Item, *e.Secret)
		dupe := false
		for _, h := range have[k] {
			dupe = dupe || h.covers(x)
		}
		if dupe {
			plan.Dupes++
			continue
		}
		acc, more := account(k), len(have[k]) > 0
		row := ImportRow{I: len(entries), Type: e.Item.Type, Title: e.Item.Title, Username: e.Item.Username, Password: e.Secret.Password != "", TOTP: e.Secret.TOTP != "",
			Other: !more && acc != "" && accounts[acc], More: more}
		if row.Type == "" {
			row.Type = vault.TypeLogin
		}
		if len(e.Item.URLs) > 0 {
			row.Host = match.Host(e.Item.URLs[0])
		}
		have[k] = append(have[k], x)
		plan.Rows = append(plan.Rows, row)
		entries = append(entries, e)
	}
	return entries, plan, nil
}

// importFile guarda las entradas elegidas (pick; nil, todas) del archivo. mark es la huella
// del que se enseñó: si ha cambiado, no se toca nada.
func (a *Agent) importFile(path, mark string, pick []int, wipe bool) (*ImportResult, error) {
	entries, plan, err := a.readImport(path)
	if err != nil {
		return nil, err
	}
	if mark != "" && mark != plan.Mark {
		return nil, errCode("stale", "El archivo ha cambiado desde que lo has mirado. Vuelve a elegirlo.")
	}
	if pick != nil {
		var some []vault.Entry
		seen := map[int]bool{}
		for _, i := range pick {
			if i >= 0 && i < len(entries) && !seen[i] {
				seen[i] = true
				some = append(some, entries[i])
			}
		}
		entries = some
	}
	out := &ImportResult{Source: plan.Source, Added: len(entries), Dupes: plan.Dupes, Skipped: plan.Skipped, Left: plan.Left}
	if len(entries) > 0 {
		if _, err := a.v.Snapshot("antes-de-importar"); err != nil {
			return nil, errCode("error", "No se ha podido guardar antes una copia de tu bóveda, así que no se ha importado nada. ¿Está lleno el disco?")
		}
		if _, err := a.v.PutMany(entries); err != nil {
			return nil, err
		}
	}
	a.event(vault.Event{Kind: "import", Title: fmt.Sprintf("%d de %s", out.Added, plan.Source), Src: "app"})
	if wipe && len(out.Left) == 0 { // si algo se ha quedado fuera, solo está en ese archivo
		out.Wiped = wipeFile(path) == nil
		out.WipeErr = !out.Wiped
	}
	a.broadcast()
	a.requestBackup()
	return out, nil
}
