package main

import (
	"os"
	"path/filepath"
	"slices"
	"testing"
)

// Archivos guardados con cada formato que ha habido (qa/datos): la versión de ahora los
// lee enteros, también después de guardarlos ella. Estas muestras no se rehacen nunca.
func TestSavedFormats(t *testing.T) {
	files, _ := filepath.Glob("../qa/datos/turbogames/preferidos-*.json")
	if len(files) == 0 {
		t.Fatal("faltan las muestras de qa/datos/turbogames")
	}
	for _, f := range files {
		t.Run(filepath.Base(f), func(t *testing.T) {
			b, err := os.ReadFile(f)
			if err != nil {
				t.Fatal(err)
			}
			p := filepath.Join(t.TempDir(), "preferidos.json")
			if err := os.WriteFile(p, b, 0o600); err != nil {
				t.Fatal(err)
			}
			for _, when := range []string{"tal cual", "guardado con esta versión"} {
				s := loadPrefStore(p)
				if s.account(294100) != "ana_juega" || s.account(108600) != "segunda" || !slices.Equal(s.Order, []string{"segunda", "ana_juega"}) || len(s.Played["294100"]) != 2 {
					t.Errorf("%s: faltan datos: %+v", when, s.prefData)
				}
				if err := s.saveLocked(); err != nil {
					t.Fatal(err)
				}
			}
		})
	}
}
