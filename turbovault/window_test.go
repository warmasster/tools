package main

import "testing"

// La ventana completa no se puede encoger tanto como la de desbloquear: con 400 de ancho
// la lista y la ficha se montaban y los botones quedaban fuera.
func TestWindowSizes(t *testing.T) {
	for _, m := range []string{"", "unlock", "pair", "quick"} {
		w, h, mw, mh := windowSize(m)
		if mw > w || mh > h {
			t.Errorf("%q: el mínimo (%d × %d) no cabe en el tamaño normal (%d × %d)", m, mw, mh, w, h)
		}
	}
	if _, _, mw, mh := windowSize(""); mw < 840 || mh < 560 {
		t.Errorf("la completa se puede encoger demasiado: %d × %d", mw, mh)
	}
}
