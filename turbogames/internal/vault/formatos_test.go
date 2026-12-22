package vault

import (
	"os"
	"path/filepath"
	"testing"
)

// Bóvedas hechas con el código de cada versión publicada (qa/datos, contraseña de
// muestra): la de ahora las abre enteras, también después de guardarlas ella. Estas
// muestras no se borran ni se rehacen nunca.
func TestPublishedFormats(t *testing.T) {
	files, _ := filepath.Glob("../../../qa/datos/turbogames/*.dat")
	if len(files) == 0 {
		t.Fatal("faltan las muestras de qa/datos/turbogames")
	}
	for _, f := range files {
		t.Run(filepath.Base(f), func(t *testing.T) {
			b, err := os.ReadFile(f)
			if err != nil {
				t.Fatal(err)
			}
			p := filepath.Join(t.TempDir(), "boveda.dat")
			if err := os.WriteFile(p, b, 0o600); err != nil {
				t.Fatal(err)
			}
			for _, when := range []string{"tal cual", "guardada con esta versión"} {
				v := Open(p)
				if err := v.Unlock("maestra-de-prueba"); err != nil {
					t.Fatalf("%s: no se abre: %v", when, err)
				}
				v.WaitUpgrade()
				e, ok, err := v.Get("ana_juega")
				if err != nil || !ok || e.Password != "clave ñ €" || e.Email != "ana@correo.example" || e.EmailPassword != "otra" || e.Recovery != "R12345" || e.Notes != "la buena" {
					t.Errorf("%s: faltan datos: %+v %v %v", when, e, ok, err)
				}
				if _, ok, _ := v.Get("segunda"); !ok {
					t.Errorf("%s: falta la segunda cuenta", when)
				}
				if err := v.Set("nueva", Entry{Password: "x"}); err != nil {
					t.Fatal(err)
				}
				v.Lock()
			}
		})
	}
}
