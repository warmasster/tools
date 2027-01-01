package vault

import (
	"sort"
	"strings"

	"turbovault/internal/card"
)

// Avisos de Salud que se pueden dejar de ver en una entrada.
const (
	IgnoreWeak     = "weak"
	IgnoreReused   = "reused"
	IgnoreOld      = "old"
	IgnoreInsecure = "insecure"
	IgnoreBreached = "breached"
	IgnoreCard     = "card"
)

var ignorable = map[string]bool{IgnoreWeak: true, IgnoreReused: true, IgnoreOld: true, IgnoreInsecure: true, IgnoreBreached: true, IgnoreCard: true}

// Ignores dice si en esta entrada se pidió no ver ese aviso.
func (it *Item) Ignores(kind string) bool {
	for _, k := range it.Ignore {
		if k == kind {
			return true
		}
	}
	return false
}

// forgetIgnored olvida los avisos ignorados que ya no son del mismo problema: con otra
// contraseña, otra web u otra tarjeta hay que volver a avisar.
func (it *Item) forgetIgnored(old *Item) {
	var out []string
	for _, k := range it.Ignore {
		switch k {
		case IgnoreInsecure:
			if strings.Join(it.URLs, "\n") != strings.Join(old.URLs, "\n") {
				continue
			}
		case IgnoreCard:
			if it.Exp != old.Exp || it.Last4 != old.Last4 {
				continue
			}
		default:
			if it.PwChanged != old.PwChanged {
				continue
			}
		}
		out = append(out, k)
	}
	it.Ignore = out
}

// summarize pone en la ficha lo que se enseña en las listas sin abrir el secreto.
func summarize(it *Item, s *Secret) {
	it.Brand, it.Last4, it.Exp = "", "", ""
	if it.Type != TypeCard {
		s.Card = nil
	} else if s.Card != nil {
		c := *s.Card
		s.Card = &c
		it.Brand, it.Last4 = card.Brand(c.Number), card.Last4(c.Number)
		if c.ExpYear != "" && c.ExpMonth != "" {
			it.Exp = c.ExpYear + "-" + c.ExpMonth
		}
	}
	if len(s.History) > maxPwHist {
		s.History = s.History[:maxPwHist]
	}
	it.HasPassword = s.Password != ""
	it.HasTOTP = s.TOTP != ""
	it.HasNotes = s.Notes != ""
	it.Fields = len(s.Fields)
	if !it.HasPassword {
		it.Score = -1
	}
}

// Edit cambia una entrada con sus secretos a la vista y la guarda. fn no puede usar la
// bóveda. A diferencia de Put, no toca el historial: es cosa de fn.
func (v *Vault) Edit(id string, fn func(it *Item, s *Secret) error) (Item, error) {
	v.mu.Lock()
	defer v.mu.Unlock()
	if v.key == nil {
		return Item{}, ErrLocked
	}
	r, ok := v.data.Items[id]
	if !ok {
		return Item{}, ErrNotFound
	}
	s, err := v.decryptSecret(r)
	if err != nil {
		return Item{}, err
	}
	defer s.wipe()
	it := cloneItem(r.Item)
	if err := fn(&it, &s); err != nil {
		return Item{}, err
	}
	it.ID, it.Updated = id, v.now().Unix()
	summarize(&it, &s)
	it.forgetIgnored(&r.Item)
	b, err := v.encryptSecret(id, &s)
	if err != nil {
		return Item{}, err
	}
	next := v.data.clone()
	next.Items[id] = &record{Item: it, Secret: b}
	if err := v.commit(next, true); err != nil {
		return Item{}, err
	}
	return cloneItem(it), nil
}

// Revert vuelve a una contraseña anterior; la de ahora pasa al historial. until dice cuál
// es además de su posición: si la lista ha cambiado mientras tanto, no se toca nada.
func (v *Vault) Revert(id string, i int, until int64, score func(string) int) (Item, error) {
	now := v.now().Unix()
	return v.Edit(id, func(it *Item, s *Secret) error {
		if i < 0 || i >= len(s.History) || s.History[i].Until != until {
			return ErrNotFound
		}
		back := s.History[i].Password
		hist := append([]OldPassword(nil), s.History[:i]...)
		hist = append(hist, s.History[i+1:]...)
		if s.Password != "" && s.Password != back {
			hist = append([]OldPassword{{Password: s.Password, Until: now}}, hist...)
		}
		s.Password, s.History = back, hist
		it.PwChanged = now
		it.Score = score(back)
		return nil
	})
}

// mutateMany cambia varias entradas en una sola escritura. Las que ya no existen se
// saltan. Devuelve cuántas ha tocado.
func (v *Vault) mutateMany(ids []string, fn func(p *payload, r *record) bool) (int, error) {
	v.mu.Lock()
	defer v.mu.Unlock()
	if v.key == nil {
		return 0, ErrLocked
	}
	next := v.data.clone()
	n := 0
	for _, id := range ids {
		if r := next.Items[id]; r != nil && fn(next, r) {
			n++
		}
	}
	if n == 0 {
		return 0, nil
	}
	return n, v.commit(next, true)
}

// DeleteMany manda varias entradas a la papelera.
func (v *Vault) DeleteMany(ids []string) (int, error) {
	now := v.now().Unix()
	return v.mutateMany(ids, func(_ *payload, r *record) bool {
		if r.Deleted != 0 {
			return false
		}
		r.Deleted = now
		return true
	})
}

// RestoreMany saca varias entradas de la papelera.
func (v *Vault) RestoreMany(ids []string) (int, error) {
	return v.mutateMany(ids, func(_ *payload, r *record) bool {
		was := r.Deleted != 0
		r.Deleted = 0
		return was
	})
}

// PurgeMany borra del todo varias entradas de la papelera (las vivas no se tocan).
func (v *Vault) PurgeMany(ids []string) (int, error) {
	return v.mutateMany(ids, func(p *payload, r *record) bool {
		if r.Deleted == 0 {
			return false
		}
		delete(p.Items, r.ID)
		return true
	})
}

// SetFavMany marca o desmarca varias como favoritas.
func (v *Vault) SetFavMany(ids []string, fav bool) (int, error) {
	return v.mutateMany(ids, func(_ *payload, r *record) bool {
		was := r.Fav
		r.Fav = fav
		return was != fav
	})
}

// CleanTags deja las etiquetas sin vacías ni repetidas («Trabajo» y «trabajo» son la misma).
func CleanTags(l []string) []string {
	var out []string
	seen := map[string]bool{}
	for _, t := range l {
		t = strings.Join(strings.Fields(t), " ")
		if rs := []rune(t); len(rs) > 40 {
			t = strings.TrimSpace(string(rs[:40]))
		}
		if k := strings.ToLower(t); t != "" && !seen[k] {
			seen[k] = true
			out = append(out, t)
		}
	}
	return out
}

// SetTag pone o quita una etiqueta en varias entradas.
func (v *Vault) SetTag(ids []string, tag string, on bool) (int, error) {
	l := CleanTags([]string{tag})
	if len(l) == 0 {
		return 0, nil
	}
	now := v.now().Unix()
	return v.mutateMany(ids, func(_ *payload, r *record) bool {
		var out []string
		had := false
		for _, t := range r.Tags {
			if strings.EqualFold(t, l[0]) {
				had = true
				if !on {
					continue
				}
			}
			out = append(out, t)
		}
		if on && !had {
			out = append(out, l[0])
		}
		if had == on {
			return false
		}
		r.Tags, r.Updated = out, now
		return true
	})
}

// SetIgnore deja de enseñar (o vuelve a enseñar) esos avisos de Salud en unas entradas.
func (v *Vault) SetIgnore(ids, kinds []string, on bool) (int, error) {
	return v.mutateMany(ids, func(_ *payload, r *record) bool {
		set := map[string]bool{}
		for _, k := range r.Ignore {
			set[k] = true
		}
		before := len(set)
		for _, k := range kinds {
			if !ignorable[k] {
				continue
			}
			if on {
				set[k] = true
			} else {
				delete(set, k)
			}
		}
		if len(set) == before {
			return false
		}
		r.Ignore = nil
		for k := range set {
			r.Ignore = append(r.Ignore, k)
		}
		sort.Strings(r.Ignore)
		return true
	})
}
