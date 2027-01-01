package main

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// Si entre dos análisis no ha cambiado nada, «Crecido» recibe una lista vacía, no null
// (con null la pestaña se quedaba en blanco).
func TestGrowthWithoutChangesIsAList(t *testing.T) {
	d := t.TempDir()
	if err := os.WriteFile(filepath.Join(d, "a.txt"), []byte("hola"), 0o644); err != nil {
		t.Fatal(err)
	}
	ctx, stop := context.WithTimeout(context.Background(), 20*time.Second)
	defer stop()
	tr, err := walkScan(ctx, d, &Progress{})
	if err != nil {
		t.Fatal(err)
	}
	b, err := json.Marshal(growth(tr, makeSnapshot(tr), func(n *Node) int64 { return n.Alloc }, 1<<20, nil))
	if err != nil || strings.TrimSpace(string(b)) != "[]" {
		t.Errorf("a la ventana le llega %s (%v)", b, err)
	}
}
