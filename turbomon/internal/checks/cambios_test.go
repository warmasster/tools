package checks

import "testing"

// Las fichas de los arreglos y los textos con los que se cuentan.
func TestValoresEnPalabras(t *testing.T) {
	for _, c := range []struct{ clave, antes, despues, quiere string }{
		{"pantalla:x", "1920x1080@60", "1920x1080@165", "60 Hz → 165 Hz"},
		{"pantalla:x", "1920x1080@60", "2560x1440@60", "1920×1080 → 2560×1440"},
		{"pantalla:x", "1920x1080@60", "2560x1440@144", "1920×1080 a 60 Hz → 2560×1440 a 144 Hz"},
		{"cpumax:x", "80", "100", "80 % → 100 %"},
		{"raton", "6 10 1", "0 0 0", "activada → desactivada"},
		{"reg:" + regGameBar + "|AutoGameModeEnabled", "0", "1", "desactivado → activado"},
		{"reg:" + regGameDVR + "|HistoricalCaptureEnabled", "1", "0", "grabando siempre → sin grabar"},
		{"arranque:x", "", Apagado, "arranca con Windows → no arranca con Windows"},
		{"arranque:x", "02", "03", "arranca con Windows → no arranca con Windows"},
	} {
		if s := Resume(c.clave, c.antes, c.despues); s != c.quiere {
			t.Errorf("%s: sale «%s» y tenía que salir «%s»", c.clave, s, c.quiere)
		}
	}
	if _, _, _, ok := leeModo("1920x1080"); ok {
		t.Error("da por bueno un modo sin hercios")
	}
}

// Leer cómo está cada cosa no cambia nada; aquí se comprueba que se puede leer.
func TestLeeSinTocar(t *testing.T) {
	w := Windows{}
	for _, f := range []string{"plan", "cpumax", "gamemode", "dvr", "mouse"} {
		a, err := Prepara(w, f)
		if err != nil {
			t.Logf("%s: %v", f, err) // en un servidor sin pantalla puede no haberlo
			continue
		}
		if a.Text == "" || a.Check == "" || a.Title == "" {
			t.Errorf("%s: %+v", f, a)
		}
	}
	if _, err := Prepara(w, "inventado"); err == nil {
		t.Error("acepta un arreglo que no existe")
	}
}
