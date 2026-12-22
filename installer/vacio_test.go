package main

import (
	"encoding/json"
	"errors"
	"strings"
	"testing"
)

// Sin internet la lista puede ir vacía, pero nunca «null»: la ventana se quedaba en
// blanco la primera vez, sin decir qué pasaba.
func TestViewListIsNeverNull(t *testing.T) {
	b, err := json.Marshal(buildView(nil, errors.New("sin conexión")))
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(b), `"tools":null`) || !strings.Contains(string(b), "sin conexión") {
		t.Errorf("la ventana no podría pintar esto: %s", b)
	}
}
