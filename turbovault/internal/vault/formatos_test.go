package vault

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// Bóvedas hechas con el código de cada versión publicada (qa/datos, contraseña de
// muestra). La versión de ahora tiene que abrirlas enteras, y seguir pudiendo después de
// guardarlas ella. Estas muestras no se borran ni se rehacen nunca.
func TestPublishedFormats(t *testing.T) {
	files, _ := filepath.Glob("../../../qa/datos/turbovault/*.tvault")
	if len(files) == 0 {
		t.Fatal("faltan las muestras de qa/datos/turbovault")
	}
	for _, f := range files {
		t.Run(filepath.Base(f), func(t *testing.T) {
			b, err := os.ReadFile(f)
			if err != nil {
				t.Fatal(err)
			}
			p := filepath.Join(t.TempDir(), "boveda.tvault")
			if err := os.WriteFile(p, b, 0o600); err != nil {
				t.Fatal(err)
			}
			for _, when := range []string{"tal cual", "guardada con esta versión"} {
				v := Open(p)
				if err := v.Unlock("maestra-de-prueba"); err != nil {
					t.Fatalf("%s: no se abre: %v", when, err)
				}
				checkSample(t, when, v)
				if err := v.AddEvent(Event{Kind: "prueba"}); err != nil {
					t.Fatal(err)
				}
				if _, err := v.Put(Item{Type: TypeNote, Title: "nueva"}, &Secret{Notes: "x"}); err != nil {
					t.Fatal(err)
				}
				v.Lock()
			}
		})
	}
}

// Hace la muestra de esta versión en el archivo que diga TURBOVAULT_MUESTRA. Solo se usa
// al cambiar lo que se guarda, con un nombre nuevo: las que ya hay no se tocan.
func TestMakeSample(t *testing.T) {
	path := os.Getenv("TURBOVAULT_MUESTRA")
	if path == "" {
		t.Skip("solo para hacer la muestra de una versión nueva")
	}
	if _, err := os.Stat(path); err == nil {
		t.Fatal("ese archivo ya existe")
	}
	v := Open(path)
	if err := v.Create("maestra-de-prueba"); err != nil {
		t.Fatal(err)
	}
	it := put(t, v, Item{Title: "Tienda de ejemplo", URLs: []string{"https://tienda.example"}, Username: "ana", Fav: true, Tags: []string{"compras"}}, Secret{Password: "la-primera"})
	put(t, v, it, Secret{Password: "la-segunda", Notes: "ñandú €", TOTP: "JBSWY3DPEHPK3PXP", Fields: []Field{{Name: "PIN", Value: "0000", Hidden: true}},
		Recovery: []RecoveryCode{{Code: "ab12-cd34", Used: true}, {Code: "ef56-gh78"}}})
	if _, err := v.SetIgnore([]string{it.ID}, []string{IgnoreOld}, true); err != nil {
		t.Fatal(err)
	}
	put(t, v, Item{Type: TypeNote, Title: "Una nota"}, Secret{Notes: "texto de la nota"})
	put(t, v, Item{Type: TypeCard, Title: "Tarjeta de muestra"}, Secret{Card: &Card{Number: "4111111111111111", Holder: "ANA EJEMPLO", ExpMonth: "08", ExpYear: "2030", CVC: "123"}})
	gone := put(t, v, Item{Title: "En la papelera"}, Secret{Password: "x"})
	// Borrada dentro de muchos años: si no, a los 30 días se quitaría sola de la muestra.
	v.SetNowForTests(func() time.Time { return time.Date(2099, 1, 1, 0, 0, 0, 0, time.UTC) })
	if err := v.Delete(gone.ID); err != nil {
		t.Fatal(err)
	}
	os.Remove(path + ".bak")
}

func checkSample(t *testing.T, when string, v *Vault) {
	t.Helper()
	items, err := v.Items(false)
	if err != nil {
		t.Fatal(err)
	}
	seen := map[string]Secret{}
	for _, it := range items {
		_, s, err := v.Get(it.ID)
		if err != nil {
			t.Fatalf("%s: %s: %v", when, it.Title, err)
		}
		seen[it.Title] = s
		if it.Title == "Tienda de ejemplo" && (it.Username != "ana" || !it.Fav || len(it.URLs) != 1 || len(it.Tags) != 1) {
			t.Errorf("%s: faltan datos de la ficha: %+v", when, it)
		}
	}
	s := seen["Tienda de ejemplo"]
	if s.Password != "la-segunda" || s.Notes != "ñandú €" || s.TOTP == "" || len(s.Fields) != 1 || s.Fields[0].Value != "0000" {
		t.Errorf("%s: secretos distintos: %+v", when, s)
	}
	if len(s.History) != 1 || s.History[0].Password != "la-primera" {
		t.Errorf("%s: falta la contraseña anterior: %+v", when, s.History)
	}
	if seen["Una nota"].Notes != "texto de la nota" {
		t.Errorf("%s: falta la nota", when)
	}
	if c := seen["Tarjeta de muestra"].Card; c == nil || c.Number != "4111111111111111" || c.ExpYear != "2030" {
		t.Errorf("%s: falta la tarjeta: %+v", when, c)
	}
	if strings.Contains(t.Name(), "1.1.0") { // la primera con códigos de recuperación
		if r := s.Recovery; len(r) != 2 || r[0] != (RecoveryCode{Code: "ab12-cd34", Used: true}) || r[1] != (RecoveryCode{Code: "ef56-gh78"}) {
			t.Errorf("%s: códigos de recuperación distintos: %+v", when, r)
		}
	}
	trash, err := v.Items(true)
	if err != nil || len(trash) != 1 || trash[0].Title != "En la papelera" {
		t.Errorf("%s: la papelera no está igual: %+v %v", when, trash, err)
	}
}
