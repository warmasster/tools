package vault

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"
)

func put(t *testing.T, v *Vault, it Item, s Secret) Item {
	t.Helper()
	out, err := v.Put(it, &s)
	if err != nil {
		t.Fatal(err)
	}
	return out
}

func get(t *testing.T, v *Vault, id string) (Item, Secret) {
	t.Helper()
	it, s, err := v.Get(id)
	if err != nil {
		t.Fatal(err)
	}
	return it, s
}

func score4(string) int { return 4 }

var someCodes = []RecoveryCode{{Code: "a1b2c-3d4e5"}, {Code: "1234 5678", Used: true}, {Code: "ZZZZ-9999"}}

// secretoViejo es lo que conocía de una entrada TurboVAULT hasta la 1.0.8: al guardar
// solo queda esto.
type secretoViejo struct {
	Password string        `json:"password,omitempty"`
	Notes    string        `json:"notes,omitempty"`
	TOTP     string        `json:"totp,omitempty"`
	Fields   []Field       `json:"fields,omitempty"`
	History  []OldPassword `json:"history,omitempty"`
	Card     *Card         `json:"card,omitempty"`
}

func TestRecoveryCodes(t *testing.T) {
	v := newVault(t)
	pin := Field{Name: "PIN", Value: "0000", Hidden: true}
	it := put(t, v, Item{Title: "GitHub"}, Secret{Password: "x", Fields: []Field{pin}, Recovery: someCodes})
	if it.Fields != 1 {
		t.Errorf("los códigos cuentan como campo: %d", it.Fields)
	}
	for _, when := range []string{"recién puesta", "tras cambiar la maestra", "al volver a abrir"} {
		switch when {
		case "tras cambiar la maestra":
			if err := v.ChangeMaster(master, master+"-otra"); err != nil {
				t.Fatal(err)
			}
		case "al volver a abrir":
			v.Lock()
			if err := v.Unlock(master + "-otra"); err != nil {
				t.Fatal(err)
			}
		}
		_, s := get(t, v, it.ID)
		if !reflect.DeepEqual(s.Recovery, someCodes) || !reflect.DeepEqual(s.Fields, []Field{pin}) {
			t.Errorf("%s: %+v", when, s)
		}
	}
	// Guardar solo la ficha (sin secreto) no los toca.
	it.Title = "GitHub 2"
	if _, err := v.Put(it, nil); err != nil {
		t.Fatal(err)
	}
	if _, s := get(t, v, it.ID); len(s.Recovery) != 3 {
		t.Error("se pierden al guardar la ficha")
	}
}

// Un TurboVAULT de antes no sabe lo que son: los tiene que ver como un campo más, y al
// guardar no puede perderlos.
func TestRecoverySurvivesOldVersion(t *testing.T) {
	in := Secret{Password: "x", Fields: []Field{{Name: "PIN", Value: "1"}}, Recovery: someCodes}
	p := in.packed()
	b, _ := json.Marshal(&p)
	var old secretoViejo
	if err := json.Unmarshal(b, &old); err != nil {
		t.Fatal(err)
	}
	if len(old.Fields) != 2 || !old.Fields[1].Hidden || !strings.Contains(old.Fields[1].Value, "a1b2c-3d4e5") || strings.ContainsAny(old.Fields[1].Value, "\r\n") {
		t.Fatalf("la versión vieja no los ve en un campo de una línea: %+v", old.Fields)
	}
	old.Password = "cambiada con la vieja"
	b, _ = json.Marshal(&old)
	var back Secret
	if err := json.Unmarshal(b, &back); err != nil {
		t.Fatal(err)
	}
	back.unpack()
	if !reflect.DeepEqual(back.Recovery, someCodes) || len(back.Fields) != 1 {
		t.Errorf("no vuelven: %+v", back)
	}
	// Un campo hecho a mano con ese nombre y otra forma se queda como estaba.
	hand := Secret{Fields: []Field{{Name: recoveryField, Value: "a,b ;  c", Hidden: true}}}
	hand.unpack()
	if len(hand.Recovery) != 0 || hand.Fields[0].Value != "a,b ;  c" {
		t.Errorf("cambia un campo que no es suyo: %+v", hand)
	}
}

func TestCleanRecovery(t *testing.T) {
	got := CleanRecovery([]RecoveryCode{{Code: " a1 "}, {Code: ""}, {Code: "a1", Used: true}, {Code: "b,2;3"}, {Code: strings.Repeat("x", 200)}, {Code: "(usado) c9"}})
	want := []RecoveryCode{{Code: "a1", Used: true}, {Code: "b 2 3"}, {Code: "c9"}}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("%+v", got)
	}
}

func TestRevert(t *testing.T) {
	v := newVault(t)
	clock := time.Unix(1_800_000_000, 0)
	v.SetNowForTests(func() time.Time { clock = clock.Add(time.Hour); return clock })
	it := put(t, v, Item{Title: "Web"}, Secret{Password: "uno"})
	for _, p := range []string{"dos", "tres"} {
		_, s := get(t, v, it.ID)
		s.Password = p
		put(t, v, it, s)
	}
	_, s := get(t, v, it.ID)
	if _, err := v.Revert(it.ID, 1, 5, score4); !errors.Is(err, ErrNotFound) {
		t.Errorf("con otra fecha: %v", err)
	}
	out, err := v.Revert(it.ID, 1, s.History[1].Until, score4)
	if err != nil {
		t.Fatal(err)
	}
	_, s = get(t, v, it.ID)
	if s.Password != "uno" || len(s.History) != 2 || s.History[0].Password != "tres" || s.History[1].Password != "dos" || out.Score != 4 {
		t.Errorf("queda %+v %+v", out, s)
	}
}

func TestManyAndTags(t *testing.T) {
	v := newVault(t)
	a := put(t, v, Item{Title: "A"}, Secret{Password: "1"})
	b := put(t, v, Item{Title: "B", Tags: []string{"Trabajo"}}, Secret{Password: "2"})
	c := put(t, v, Item{Title: "C"}, Secret{Password: "3"})
	rev := v.Rev()
	if n, err := v.DeleteMany([]string{a.ID, b.ID, "no-existe"}); n != 2 || err != nil || v.Rev() != rev+1 {
		t.Fatalf("borrar: %d %v (revisión %d)", n, err, v.Rev()-rev)
	}
	if n, _ := v.PurgeMany([]string{a.ID, c.ID}); n != 1 {
		t.Errorf("borrar del todo toca una viva: %d", n)
	}
	if n, _ := v.RestoreMany([]string{b.ID, c.ID}); n != 1 {
		t.Errorf("restaurar: %d", n)
	}
	if n, _ := v.SetFavMany([]string{b.ID, c.ID}, true); n != 2 {
		t.Errorf("favoritas: %d", n)
	}
	if n, _ := v.SetTag([]string{b.ID, c.ID}, " trabajo ", true); n != 1 {
		t.Errorf("etiqueta repetida: %d", n)
	}
	it, _ := get(t, v, b.ID)
	if !reflect.DeepEqual(it.Tags, []string{"Trabajo"}) || !it.Fav {
		t.Errorf("%+v", it)
	}
	if n, _ := v.SetTag([]string{b.ID}, "TRABAJO", false); n != 1 {
		t.Error("no la quita")
	}
	rev = v.Rev()
	if n, _ := v.DeleteMany(nil); n != 0 || v.Rev() != rev {
		t.Error("sin nada que hacer, guarda")
	}
	if got := CleanTags([]string{" Mis   cosas ", "", "mis cosas", "Ocio"}); !reflect.DeepEqual(got, []string{"Mis cosas", "Ocio"}) {
		t.Errorf("%q", got)
	}
}

// Un aviso ignorado vuelve cuando el problema es otro.
func TestIgnore(t *testing.T) {
	v := newVault(t)
	clock := time.Unix(1_800_000_000, 0)
	v.SetNowForTests(func() time.Time { clock = clock.Add(time.Hour); return clock })
	it := put(t, v, Item{Title: "Web", URLs: []string{"http://a.example"}}, Secret{Password: "uno"})
	if n, err := v.SetIgnore([]string{it.ID}, []string{IgnoreWeak, IgnoreInsecure, "inventado"}, true); n != 1 || err != nil {
		t.Fatal(n, err)
	}
	is := func(want ...string) {
		t.Helper()
		got, _ := get(t, v, it.ID)
		if strings.Join(got.Ignore, " ") != strings.Join(want, " ") {
			t.Errorf("quedan %q, quería %q", got.Ignore, want)
		}
	}
	is(IgnoreInsecure, IgnoreWeak)
	it.Title = "Otro nombre"
	put(t, v, it, Secret{Password: "uno"}) // la ventana no manda los ignorados: se conservan
	is(IgnoreInsecure, IgnoreWeak)
	put(t, v, it, Secret{Password: "dos"})
	is(IgnoreInsecure)
	it.URLs = []string{"http://b.example"}
	put(t, v, it, Secret{Password: "dos"})
	is()
}

// twin hace una segunda bóveda a partir del archivo de la primera, como la del otro PC.
func twin(t *testing.T, v *Vault) *Vault {
	t.Helper()
	b, err := v.Bytes()
	if err != nil {
		t.Fatal(err)
	}
	p := filepath.Join(t.TempDir(), "otra.tvault")
	if err := os.WriteFile(p, b, 0o600); err != nil {
		t.Fatal(err)
	}
	o := Open(p)
	if err := o.Unlock(master); err != nil {
		t.Fatal(err)
	}
	return o
}

func planOf(t *testing.T, v, o *Vault) (MergePlan, *Vault) {
	t.Helper()
	c, err := OpenCopy(o.Path(), master)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(c.Lock)
	p, err := v.PlanMerge(c)
	if err != nil {
		t.Fatal(err)
	}
	return p, c
}

func kinds(p MergePlan) map[string]string {
	m := map[string]string{}
	for _, r := range p.Rows {
		m[r.Item.Title] = r.Kind + ":" + strings.Join(r.Changes, ",")
	}
	return m
}

func TestMergeSameVault(t *testing.T) {
	v := newVault(t)
	clock := time.Unix(1_800_000_000, 0)
	tick := func() time.Time { clock = clock.Add(time.Hour); return clock }
	v.SetNowForTests(tick)
	igual := put(t, v, Item{Title: "Igual"}, Secret{Password: "x"})
	aqui := put(t, v, Item{Title: "Nueva aquí"}, Secret{Password: "a1"})
	alli := put(t, v, Item{Title: "Nueva allí"}, Secret{Password: "b1", Notes: "nota mía"})
	borradaAqui := put(t, v, Item{Title: "Borrada aquí"}, Secret{Password: "c"})
	borradaAlli := put(t, v, Item{Title: "Borrada allí"}, Secret{Password: "d"})
	o := twin(t, v)
	o.SetNowForTests(tick)

	put(t, v, aqui, Secret{Password: "a2"})
	put(t, o, aqui, Secret{Password: "a0"}) // después, pero…
	put(t, v, aqui, Secret{Password: "a3"}) // …aquí se cambió la última
	put(t, v, alli, Secret{Password: "b1", Notes: "nota mía", Fields: []Field{{Name: "PIN", Value: "77"}}})
	put(t, o, alli, Secret{Password: "b2"})
	soloAlli := put(t, o, Item{Title: "Solo allí", Tags: []string{"casa"}}, Secret{Password: "z", Recovery: someCodes})
	soloAqui := put(t, v, Item{Title: "Solo aquí"}, Secret{Password: "y"})
	v.Delete(borradaAqui.ID)
	o.Delete(borradaAlli.ID)

	plan, c := planOf(t, v, o)
	want := map[string]string{
		"Nueva aquí":   "history:contraseñas anteriores",
		"Nueva allí":   "update:contraseña",
		"Solo allí":    "new:",
		"Borrada aquí": "gone:",
		"Borrada allí": "trash:",
	}
	if got := kinds(plan); !reflect.DeepEqual(got, want) {
		t.Fatalf("plan: %q", got)
	}
	if plan.Same != 1 || plan.Newer != 1 || len(plan.Missing) != 2 {
		t.Errorf("iguales %d, más nuevas aquí %d, faltan allí %+v", plan.Same, plan.Newer, plan.Missing)
	}

	// Sin elegir nada, nada cambia.
	rev := v.Rev()
	if r, err := v.ApplyMerge(c, nil); err != nil || r != (MergeResult{}) || v.Rev() != rev {
		t.Fatalf("%+v %v", r, err)
	}
	r, err := v.ApplyMerge(c, []string{aqui.ID, alli.ID, soloAlli.ID, borradaAlli.ID})
	if err != nil || r != (MergeResult{Added: 1, Updated: 2, Trashed: 1}) {
		t.Fatalf("%+v %v", r, err)
	}
	if _, s := get(t, v, aqui.ID); s.Password != "a3" || !hasOld(s, "a0") || !hasOld(s, "a2") || !hasOld(s, "a1") {
		t.Errorf("la de aquí: %+v", s)
	}
	_, s := get(t, v, alli.ID)
	if s.Password != "b2" || !hasOld(s, "b1") {
		t.Errorf("la de allí: %+v", s)
	}
	if s.Notes != "nota mía" || len(s.Fields) != 1 || s.Fields[0].Value != "77" {
		t.Errorf("se pierde lo de aquí: %+v", s)
	}
	it, s := get(t, v, soloAlli.ID)
	if s.Password != "z" || len(s.Recovery) != 3 || it.Tags[0] != "casa" {
		t.Errorf("la nueva: %+v %+v", it, s)
	}
	if it, _ := get(t, v, borradaAqui.ID); it.Deleted == 0 {
		t.Error("vuelve una borrada sin pedirlo")
	}
	if it, _ := get(t, v, borradaAlli.ID); it.Deleted == 0 {
		t.Error("no se borra la que se pidió")
	}
	get(t, v, soloAqui.ID)
	get(t, v, igual.ID)
	// Juntar otra vez lo mismo no hace nada más.
	plan, _ = planOf(t, v, o)
	if got := kinds(plan); !reflect.DeepEqual(got, map[string]string{"Borrada aquí": "gone:"}) {
		t.Errorf("al repetir: %q", got)
	}
	// La copia se ha abierto solo para mirar.
	if _, err := c.Put(Item{Title: "x"}, &Secret{}); err == nil {
		t.Error("deja escribir en la copia")
	}
}

func hasOld(s Secret, pw string) bool {
	for _, h := range s.History {
		if h.Password == pw {
			return true
		}
	}
	return false
}

// Dos bóvedas hechas por separado: la misma cuenta se reconoce por la web y el usuario.
func TestMergeOtherVault(t *testing.T) {
	v, o := newVault(t), newVault(t)
	clock := time.Unix(1_800_000_000, 0)
	tick := func() time.Time { clock = clock.Add(time.Hour); return clock }
	v.SetNowForTests(tick)
	o.SetNowForTests(tick)
	put(t, o, Item{Title: "gmail", URLs: []string{"https://www.google.com/x"}, Username: "Ana"}, Secret{Password: "vieja", Notes: "de allí", TOTP: "JBSWY3DPEHPK3PXP"})
	mia := put(t, v, Item{Title: "Google", URLs: []string{"https://google.com"}, Username: "ana"}, Secret{Password: "nueva", Notes: "de aquí"})
	// Dos cuentas iguales por fuera: no se adivina cuál es cuál.
	put(t, v, Item{Title: "Foro A", URLs: []string{"https://foro.example"}}, Secret{Password: "p1"})
	put(t, v, Item{Title: "Foro B", URLs: []string{"https://foro.example"}}, Secret{Password: "p2"})
	put(t, o, Item{Title: "Foro A", URLs: []string{"https://foro.example"}}, Secret{Password: "p1"})
	put(t, o, Item{Title: "Foro C", URLs: []string{"https://foro.example"}}, Secret{Password: "p3"})
	put(t, v, Item{Type: TypeCard, Title: "Visa"}, Secret{Card: &Card{Number: "4111111111111111", Holder: "ANA", PIN: "1234"}})
	put(t, o, Item{Type: TypeCard, Title: "La del banco"}, Secret{Card: &Card{Number: "4111111111111111", CVC: "123"}})

	plan, c := planOf(t, v, o)
	want := map[string]string{"Google": "update:2FA,notas,contraseñas anteriores", "Foro C": "new:", "Visa": "update:datos de la tarjeta"}
	if got := kinds(plan); !reflect.DeepEqual(got, want) || plan.Same != 1 {
		t.Fatalf("plan: %q, iguales %d", got, plan.Same)
	}
	var keys []string
	for _, r := range plan.Rows {
		keys = append(keys, r.Key)
	}
	if _, err := v.ApplyMerge(c, keys); err != nil {
		t.Fatal(err)
	}
	it, s := get(t, v, mia.ID)
	if s.Password != "nueva" || !hasOld(s, "vieja") || s.TOTP == "" || !strings.Contains(s.Notes, "de aquí") || !strings.Contains(s.Notes, "de allí") || it.Title != "Google" {
		t.Errorf("%+v %+v", it, s)
	}
	items, _ := v.Items(false)
	if len(items) != 5 {
		t.Errorf("quedan %d", len(items))
	}
	for _, it := range items {
		if it.Type == TypeCard {
			if _, s := get(t, v, it.ID); s.Card.CVC != "123" || s.Card.PIN != "1234" || s.Card.Holder != "ANA" {
				t.Errorf("tarjeta: %+v", s.Card)
			}
		}
	}
	if plan, _ = planOf(t, v, o); len(plan.Rows) != 0 {
		t.Errorf("al repetir: %q", kinds(plan))
	}
}

func TestSnapshot(t *testing.T) {
	v := newVault(t)
	put(t, v, Item{Title: "A"}, Secret{Password: "1"})
	clock := time.Unix(1_800_000_000, 0)
	v.SetNowForTests(func() time.Time { return clock })
	var last string
	for i := 0; i < keepSnapshots+2; i++ {
		clock = clock.Add(time.Minute)
		p, err := v.Snapshot("antes-de-juntar")
		if err != nil {
			t.Fatal(err)
		}
		last = p
	}
	if i, err := CheckFile(last, master); err != nil || i.Items != 1 {
		t.Errorf("%+v %v", i, err)
	}
	l, _ := filepath.Glob(filepath.Join(filepath.Dir(v.Path()), "*.antes-de-juntar-*"))
	if len(l) != keepSnapshots {
		t.Errorf("quedan %d", len(l))
	}
	if _, err := os.Stat(v.Path()); err != nil {
		t.Error("se lleva la bóveda")
	}
}

// Sustituirla por otra no la deja ni un momento sin archivo: si se va la luz a mitad,
// está la de antes o la nueva.
func TestSustituirSinHueco(t *testing.T) {
	v := newVault(t)
	put(t, v, Item{Title: "una"}, Secret{Password: "1"})
	raw, _ := v.Bytes()
	other := filepath.Join(t.TempDir(), "copia.tvault")
	os.WriteFile(other, raw, 0o600)
	stop, gone := make(chan bool), make(chan int)
	go func() {
		n := 0
		for {
			select {
			case <-stop:
				gone <- n
				return
			default:
				if _, err := os.Stat(v.path); errors.Is(err, os.ErrNotExist) {
					n++
				}
			}
		}
	}()
	seen := map[string]bool{}
	for i := 0; i < 5; i++ {
		saved, err := v.ReplaceWith(other, master)
		if err != nil {
			t.Fatal(err)
		}
		if seen[saved] || !LooksLikeVault(saved) {
			t.Errorf("la de antes no está a salvo: %s", saved)
		}
		seen[saved] = true
	}
	close(stop)
	if n := <-gone; n > 0 {
		t.Errorf("%d veces no había ninguna bóveda", n)
	}
	// Si no se puede escribir la nueva, sigue la de siempre y no queda otra copia suelta.
	os.Mkdir(v.path+".tmp", 0o700)
	os.WriteFile(filepath.Join(v.path+".tmp", "x"), nil, 0o600)
	if _, err := v.ReplaceWith(other, master); err == nil {
		t.Fatal("dice que la ha puesto")
	}
	if l, _ := filepath.Glob(filepath.Join(filepath.Dir(v.path), "*.anterior-*")); !LooksLikeVault(v.path) || len(l) != len(seen) {
		t.Errorf("tras fallar: %v", l)
	}
}
