package vault

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"turbovault/internal/match"
	"turbovault/internal/secmem"
)

// Juntar otra bóveda (una copia, o la de otro PC) con la abierta. Primero se mira qué
// cambiaría (PlanMerge) y después se trae solo lo elegido (ApplyMerge).
//
// Reglas: en cada entrada gana lo más nuevo, la otra contraseña se queda en las
// anteriores, y lo de aquí que se iría a perder (una nota, un campo, el 2FA) se conserva.
// Lo que se borró en un sitio y sigue en el otro no se toca si no se pide.

// Qué pasaría con cada entrada.
const (
	MergeNew     = "new"     // no está aquí
	MergeUpdate  = "update"  // está en los dos y cambiaría la de aquí
	MergeHistory = "history" // la de aquí es más nueva: solo se guarda la otra contraseña
	MergeGone    = "gone"    // borrada aquí, pero viva en la copia
	MergeTrash   = "trash"   // viva aquí, pero borrada en la copia
)

// MergeRow es una entrada que cambiaría al juntar. Sin secretos.
type MergeRow struct {
	Key     string   `json:"key"`
	Kind    string   `json:"kind"`
	Item    Item     `json:"item"`
	Changes []string `json:"changes"` // qué cambiaría de la de aquí
	Mine    int64    `json:"mine,omitempty"`
	Theirs  int64    `json:"theirs,omitempty"`
}

// MergePlan es lo que cambiaría al juntar una copia, y lo que se perdería al ponerla en
// lugar de la bóveda.
type MergePlan struct {
	Rows    []MergeRow `json:"rows"`
	Same    int        `json:"same"`    // iguales en los dos sitios
	Missing []Item     `json:"missing"` // están aquí y no en la copia
	Newer   int        `json:"newer"`   // están en los dos, pero aquí son más nuevas
}

// OpenCopy abre la bóveda de otro archivo solo para mirarla. Hay que cerrarla con Lock.
func OpenCopy(path, master string) (*Vault, error) {
	b, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	f, err := parseFile(b)
	if err != nil {
		return nil, err
	}
	dek, err := unwrap(f, master)
	if err != nil {
		return nil, err
	}
	data, err := decryptPayload(dek, f)
	if err != nil {
		secmem.Wipe(dek)
		return nil, err
	}
	key, err := secmem.New(dek)
	if err != nil {
		return nil, err
	}
	return &Vault{path: path, file: f, key: key, data: data, now: time.Now, ro: true}, nil
}

// Info dice cuántas entradas tiene y por qué versión va.
func (v *Vault) Info() FileInfo {
	v.mu.Lock()
	defer v.mu.Unlock()
	if v.data == nil {
		return FileInfo{}
	}
	n := 0
	for _, r := range v.data.Items {
		if r.Deleted == 0 {
			n++
		}
	}
	return FileInfo{Items: n, Created: v.data.Created, Rev: v.data.Rev}
}

type mergePair struct {
	row    MergeRow
	mine   *record // nil: es nueva
	theirs *record
	item   Item   // cómo quedaría
	secret Secret // cómo quedaría
}

// account identifica la misma cuenta en dos bóvedas que no vienen una de otra.
func account(it Item, s *Secret) string {
	switch it.Type {
	case TypeCard:
		if s.Card != nil && s.Card.Number != "" {
			return "card\x00" + s.Card.Number
		}
	case TypeNote:
	default:
		host := ""
		if len(it.URLs) > 0 {
			host = match.Host(it.URLs[0])
		}
		if host != "" || it.Username != "" {
			return "login\x00" + host + "\x00" + strings.ToLower(it.Username)
		}
	}
	return it.Type + "\x00" + strings.ToLower(it.Title)
}

func recordIDs(p *payload, live bool) []string {
	var ids []string
	for id, r := range p.Items {
		if (r.Deleted == 0) == live {
			ids = append(ids, id)
		}
	}
	sort.Strings(ids)
	return ids
}

// pairs compara las dos bóvedas. Se llama con las dos cogidas y abiertas.
func (v *Vault) pairs(o *Vault) (list []mergePair, plan MergePlan, err error) {
	plan = MergePlan{Rows: []MergeRow{}, Missing: []Item{}}
	now := v.now().Unix()
	seen := map[string]bool{} // las de aquí que ya tienen pareja
	compare := func(m, t *record, sameID bool) error {
		seen[m.ID] = true
		ms, err := v.decryptSecret(m)
		if err != nil {
			return err
		}
		ts, err := o.decryptSecret(t)
		if err != nil {
			return err
		}
		it, sec := mergeEntry(m.Item, ms, t.Item, ts, sameID, now)
		ch := changes(m.Item, ms, it, sec)
		p := mergePair{mine: m, theirs: t, item: it, secret: sec}
		p.row = MergeRow{Key: t.ID, Kind: MergeUpdate, Item: cloneItem(m.Item), Changes: ch, Mine: m.Updated, Theirs: t.Updated}
		if m.Updated > t.Updated && len(changes(t.Item, ts, m.Item, ms)) > 0 {
			plan.Newer++
		}
		switch {
		case m.Deleted != 0:
			p.row.Kind, p.row.Mine = MergeGone, m.Deleted
		case len(ch) == 0:
			plan.Same++
			return nil
		case len(ch) == 1 && ch[0] == chHistory:
			p.row.Kind = MergeHistory
		}
		list = append(list, p)
		return nil
	}

	// Primero, las que son la misma entrada en los dos sitios.
	var rest []*record
	for _, id := range recordIDs(o.data, true) {
		t := o.data.Items[id]
		if m := v.data.Items[id]; m != nil && m.Type == t.Type {
			if err := compare(m, t, true); err != nil {
				return nil, plan, err
			}
			continue
		} else if m != nil { // era una nota y ahora es otra cosa: se quedan las dos
			seen[id] = true
		}
		rest = append(rest, t)
	}
	// Después, las de la misma cuenta, si no hay duda de cuál es cuál.
	mine := map[string][]*record{}
	for _, id := range recordIDs(v.data, true) {
		if m := v.data.Items[id]; !seen[id] && o.data.Items[id] == nil {
			s, err := v.decryptSecret(m)
			if err != nil {
				return nil, plan, err
			}
			k := account(m.Item, &s)
			mine[k] = append(mine[k], m)
		}
	}
	theirs := map[string]int{}
	keys := make([]string, len(rest))
	for i, t := range rest {
		s, err := o.decryptSecret(t)
		if err != nil {
			return nil, plan, err
		}
		keys[i] = account(t.Item, &s)
		theirs[keys[i]]++
	}
	for i, t := range rest {
		if l := mine[keys[i]]; len(l) == 1 && theirs[keys[i]] == 1 {
			if err := compare(l[0], t, false); err != nil {
				return nil, plan, err
			}
			continue
		}
		ts, err := o.decryptSecret(t)
		if err != nil {
			return nil, plan, err
		}
		// Varias de la misma cuenta: si una de aquí ya lo tiene todo, es la misma.
		same := false
		for _, m := range mine[keys[i]] {
			ms, err := v.decryptSecret(m)
			if err != nil {
				return nil, plan, err
			}
			it, sec := mergeEntry(m.Item, ms, t.Item, ts, false, now)
			if !seen[m.ID] && ms.Password == ts.Password && len(changes(m.Item, ms, it, sec)) == 0 {
				seen[m.ID], same = true, true
				break
			}
		}
		if same {
			plan.Same++
			continue
		}
		it := cloneItem(t.Item)
		if v.data.Items[it.ID] != nil {
			it.ID = NewID()
		}
		list = append(list, mergePair{theirs: t, item: it, secret: ts,
			row: MergeRow{Key: t.ID, Kind: MergeNew, Item: cloneItem(t.Item), Changes: []string{}, Theirs: t.Updated}})
	}
	// Por último, las que aquí siguen y allí se borraron, y las que allí no están.
	for _, id := range recordIDs(v.data, true) {
		m := v.data.Items[id]
		if seen[id] {
			continue
		}
		plan.Missing = append(plan.Missing, cloneItem(m.Item))
		if t := o.data.Items[id]; t != nil && t.Deleted > m.Updated {
			list = append(list, mergePair{mine: m, theirs: t,
				row: MergeRow{Key: id, Kind: MergeTrash, Item: cloneItem(m.Item), Changes: []string{}, Mine: m.Updated, Theirs: t.Deleted}})
		}
	}
	title := func(a, b Item) bool {
		if x, y := strings.ToLower(a.Title), strings.ToLower(b.Title); x != y {
			return x < y
		}
		return a.ID < b.ID
	}
	sort.SliceStable(list, func(i, j int) bool { return title(list[i].row.Item, list[j].row.Item) })
	sort.SliceStable(plan.Missing, func(i, j int) bool { return title(plan.Missing[i], plan.Missing[j]) })
	for _, p := range list {
		plan.Rows = append(plan.Rows, p.row)
	}
	return list, plan, nil
}

func (v *Vault) both(o *Vault, fn func() error) error {
	v.mu.Lock()
	defer v.mu.Unlock()
	o.mu.Lock()
	defer o.mu.Unlock()
	if v.key == nil || o.key == nil {
		return ErrLocked
	}
	return fn()
}

// PlanMerge dice qué cambiaría al traer lo de o, sin tocar nada.
func (v *Vault) PlanMerge(o *Vault) (plan MergePlan, err error) {
	err = v.both(o, func() error {
		_, plan, err = v.pairs(o)
		return err
	})
	return plan, err
}

// MergeResult cuenta lo que se ha hecho al juntar.
type MergeResult struct {
	Added   int `json:"added"`
	Updated int `json:"updated"`
	Trashed int `json:"trashed"`
}

// ApplyMerge trae de o las entradas elegidas (las claves de PlanMerge), en una escritura.
func (v *Vault) ApplyMerge(o *Vault, keys []string) (res MergeResult, err error) {
	want := map[string]bool{}
	for _, k := range keys {
		want[k] = true
	}
	err = v.both(o, func() error {
		list, _, err := v.pairs(o)
		if err != nil {
			return err
		}
		next := v.data.clone()
		now := v.now().Unix()
		for _, p := range list {
			if !want[p.row.Key] {
				continue
			}
			if p.row.Kind == MergeTrash {
				next.Items[p.mine.ID].Deleted = now
				res.Trashed++
				continue
			}
			it, s := p.item, p.secret
			it.Deleted = 0
			summarize(&it, &s)
			if p.mine != nil {
				it.forgetIgnored(&p.mine.Item)
			}
			b, err := v.encryptSecret(it.ID, &s)
			s.wipe()
			if err != nil {
				return err
			}
			next.Items[it.ID] = &record{Item: it, Secret: b}
			if p.row.Kind == MergeNew {
				res.Added++
			} else {
				res.Updated++
			}
		}
		if res == (MergeResult{}) {
			return nil
		}
		return v.commit(next, true)
	})
	if err != nil {
		res = MergeResult{}
	}
	return res, err
}

// mergeEntry junta la entrada de aquí (m) con la de la copia (t). sameID: es la misma
// entrada en dos momentos; si no, son dos apuntadas por separado y no sobra nada de
// ninguna.
func mergeEntry(m Item, ms Secret, t Item, ts Secret, sameID bool, now int64) (Item, Secret) {
	theirsNewer := t.Updated > m.Updated
	win, ws, lose, ls := m, ms, t, ts
	if theirsNewer {
		win, ws, lose, ls = t, ts, m, ms
	}
	it, s := cloneItem(win), ws
	s.Fields = append([]Field(nil), ws.Fields...)
	s.Recovery = append([]RecoveryCode(nil), ws.Recovery...)
	// Lo de cada PC sigue siendo de cada PC.
	it.ID, it.Fav, it.Created, it.Used, it.Uses, it.Deleted = m.ID, m.Fav, m.Created, m.Used, m.Uses, m.Deleted
	it.Ignore = append([]string(nil), m.Ignore...)
	it.Type = m.Type
	if !sameID {
		it.Title = m.Title
	}

	// La contraseña buena es la que se cambió la última, aunque la nota de la otra se
	// tocara después.
	good, gi, other := ms.Password, m, ts.Password
	if other != "" && (good == "" || t.PwChanged > m.PwChanged || (t.PwChanged == m.PwChanged && theirsNewer)) {
		good, gi, other = ts.Password, t, ms.Password
	}
	s.Password, it.PwChanged, it.Score = good, gi.PwChanged, gi.Score
	s.History = mergeHistory(good, other, gi.PwChanged, now, ms.History, ts.History)

	// Los códigos de recuperación gastados están gastados en los dos sitios.
	for i, c := range s.Recovery {
		for _, x := range ls.Recovery {
			if x.Code == c.Code && x.Used {
				s.Recovery[i].Used = true
			}
		}
	}
	if theirsNewer || !sameID {
		absorb(&it, &s, lose, ls, !sameID)
	}
	switch {
	case len(changes(m, ms, it, s)) == 0 || onlyHistory(changes(m, ms, it, s)):
		it.Updated = m.Updated
	case len(changes(t, ts, it, s)) == 0:
		it.Updated = t.Updated
	default:
		it.Updated = now
	}
	return it, s
}

// absorb conserva en s lo que solo tenía la versión que pierde.
func absorb(it *Item, s *Secret, lose Item, ls Secret, union bool) {
	if it.Username == "" {
		it.Username = lose.Username
	}
	if union || len(it.URLs) == 0 {
		it.URLs = unite(it.URLs, lose.URLs)
	}
	if union || len(it.Tags) == 0 {
		it.Tags = CleanTags(append(it.Tags, lose.Tags...))
	}
	switch {
	case ls.Notes == "" || strings.Contains(s.Notes, ls.Notes):
	case strings.Contains(ls.Notes, s.Notes):
		s.Notes = ls.Notes
	default:
		s.Notes += "\n\n— De la otra versión de esta entrada —\n" + ls.Notes
	}
	keep := func(name, value string, hidden bool) {
		if value == "" {
			return
		}
		for _, f := range s.Fields {
			if f.Value == value && (f.Name == name || f.Name == name+" (antes)") {
				return
			}
		}
		s.Fields = append(s.Fields, Field{Name: name, Value: value, Hidden: hidden})
	}
	if s.TOTP == "" {
		s.TOTP = ls.TOTP
	} else if ls.TOTP != "" && !sameTOTP(s.TOTP, ls.TOTP) {
		keep("Clave 2FA (antes)", ls.TOTP, true)
	}
	for _, f := range ls.Fields {
		name := f.Name
		for _, g := range s.Fields {
			if g.Name == f.Name && g.Value != f.Value {
				name = f.Name + " (antes)"
				break
			}
		}
		keep(name, f.Value, f.Hidden)
	}
	have := map[string]bool{}
	for _, c := range s.Recovery {
		have[c.Code] = true
	}
	for _, c := range ls.Recovery {
		if !have[c.Code] {
			s.Recovery = append(s.Recovery, c)
		}
	}
	s.Recovery = CleanRecovery(s.Recovery)
	if ls.Card == nil {
		return
	}
	if s.Card == nil {
		c := *ls.Card
		s.Card = &c
		return
	}
	c, o := *s.Card, *ls.Card
	if c.Number != "" && o.Number != "" && c.Number != o.Number {
		keep("Número de la tarjeta (antes)", o.Number, true)
		s.Card = &c
		return // los datos de una tarjeta no valen para la otra
	}
	fill := func(a *string, b string) {
		if *a == "" {
			*a = b
		}
	}
	fill(&c.Number, o.Number)
	fill(&c.Holder, o.Holder)
	if c.ExpMonth == "" || c.ExpYear == "" {
		c.ExpMonth, c.ExpYear = o.ExpMonth, o.ExpYear
	}
	fill(&c.CVC, o.CVC)
	fill(&c.PIN, o.PIN)
	s.Card = &c
}

func sameTOTP(a, b string) bool {
	clean := func(s string) string { return strings.ToUpper(strings.Join(strings.Fields(s), "")) }
	return clean(a) == clean(b)
}

func unite(a, b []string) []string {
	out := append([]string(nil), a...)
	for _, x := range b {
		dup := false
		for _, y := range out {
			ox := match.Origin(x)
			dup = dup || strings.EqualFold(x, y) || (ox != "" && ox == match.Origin(y))
		}
		if !dup {
			out = append(out, x)
		}
	}
	return out
}

// mergeHistory junta las contraseñas anteriores de los dos sitios, sin repetir y la más
// reciente primero.
func mergeHistory(good, other string, changed, now int64, a, b []OldPassword) []OldPassword {
	until := map[string]int64{}
	add := func(pw string, t int64) {
		if pw != "" && pw != good && t >= until[pw] {
			until[pw] = t
		}
	}
	for _, h := range append(append([]OldPassword(nil), a...), b...) {
		add(h.Password, h.Until)
	}
	if _, ok := until[other]; !ok {
		if changed == 0 {
			changed = now
		}
		add(other, changed)
	}
	var out []OldPassword
	for pw, t := range until {
		out = append(out, OldPassword{Password: pw, Until: t})
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Until != out[j].Until {
			return out[i].Until > out[j].Until
		}
		return out[i].Password < out[j].Password
	})
	if len(out) > maxPwHist {
		out = out[:maxPwHist]
	}
	return out
}

const chHistory = "contraseñas anteriores"

func onlyHistory(ch []string) bool { return len(ch) == 1 && ch[0] == chHistory }

// changes dice, en palabras, en qué se diferencian dos versiones de una entrada.
func changes(a Item, as Secret, b Item, bs Secret) []string {
	out := []string{}
	add := func(diff bool, what string) {
		if diff {
			out = append(out, what)
		}
	}
	js := func(v any) string { b, _ := json.Marshal(v); return string(b) }
	list := func(l []string) string { return strings.Join(l, "\n") }
	add(a.Title != b.Title, "nombre")
	add(as.Password != bs.Password, "contraseña")
	add(a.Username != b.Username, "usuario")
	add(list(a.URLs) != list(b.URLs), "webs")
	add(as.TOTP != bs.TOTP, "2FA")
	add(len(as.Recovery)+len(bs.Recovery) > 0 && js(as.Recovery) != js(bs.Recovery), "códigos de recuperación")
	add(as.Notes != bs.Notes, "notas")
	add(len(as.Fields)+len(bs.Fields) > 0 && js(as.Fields) != js(bs.Fields), "campos")
	add(js(as.Card) != js(bs.Card), "datos de la tarjeta")
	add(list(a.Tags) != list(b.Tags), "etiquetas")
	old := map[string]bool{as.Password: true}
	for _, h := range as.History {
		old[h.Password] = true
	}
	lost := false
	for _, h := range bs.History {
		lost = lost || !old[h.Password]
	}
	add(lost, chHistory)
	return out
}

// Snapshot guarda al lado de la bóveda una copia de como está ahora mismo, antes de un
// cambio grande («antes-de-juntar»…). De cada motivo se quedan las últimas.
func (v *Vault) Snapshot(why string) (string, error) {
	v.mu.Lock()
	defer v.mu.Unlock()
	if v.file == nil {
		return "", ErrNoVault
	}
	raw, err := json.Marshal(v.file)
	if err != nil {
		return "", err
	}
	path := v.beside(why)
	if err := writeChecked(path, raw); err != nil {
		return "", err
	}
	ext := filepath.Ext(v.path)
	base := strings.TrimSuffix(v.path, ext) + "." + why + "-"
	if old, _ := filepath.Glob(globEscape(base) + "*" + ext); len(old) > keepSnapshots {
		sort.Strings(old)
		for _, f := range old[:len(old)-keepSnapshots] {
			os.Remove(f)
		}
	}
	return path, nil
}

const keepSnapshots = 5

// beside da un nombre libre al lado de la bóveda, con el motivo y la fecha.
func (v *Vault) beside(why string) string {
	ext := filepath.Ext(v.path)
	base := strings.TrimSuffix(v.path, ext) + "." + why + "-" + v.now().Format("20060102-150405")
	path := base + ext
	for i := 2; ; i++ {
		if _, err := os.Stat(path); err != nil {
			return path
		}
		path = fmt.Sprintf("%s-%d%s", base, i, ext)
	}
}

// writeChecked escribe una copia y comprueba que se lee igual.
func writeChecked(path string, raw []byte) error {
	if err := writeAtomic(path, raw, nil); err != nil {
		return err
	}
	if back, err := os.ReadFile(path); err != nil || string(back) != string(raw) {
		os.Remove(path)
		return errors.New("la copia no se leyó igual que el original")
	}
	return nil
}

func globEscape(s string) string {
	return strings.NewReplacer("[", "[[]", "*", "[*]", "?", "[?]").Replace(s)
}
