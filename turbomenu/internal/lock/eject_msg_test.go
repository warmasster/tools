//go:build windows

package lock

import (
	"strings"
	"testing"
)

// El mensaje de expulsar no puede mandar a la ventana en la que ya se está.
func TestMensajeAlNoExpulsar(t *testing.T) {
	for veto := range 14 {
		m := vetoMessage(veto, "", 0)
		if m == "" || strings.Contains(m, "¿Qué lo bloquea?") {
			t.Errorf("motivo %d: %q", veto, m)
		}
	}
	if m := vetoMessage(3, "VLC", 0); m != "«VLC» está usando la unidad." {
		t.Errorf("%q", m)
	}
	if m := vetoMessage(5, `STORAGE\Volume\{1234}`, 0); strings.Contains(m, "STORAGE") {
		t.Errorf("enseña el nombre interno: %q", m)
	}
}
