package vault

import (
	"os"
	"path/filepath"
	"testing"
)

// La bóveda se daña: se vuelve a la copia automática y no se borra nada.
func TestRescue(t *testing.T) {
	path := filepath.Join(t.TempDir(), "boveda.dat")
	v := Open(path)
	if err := v.Create("maestra de prueba"); err != nil {
		t.Fatal(err)
	}
	if err := v.Set("ana", Entry{Password: "uno"}); err != nil {
		t.Fatal(err)
	}
	if err := v.Set("ana", Entry{Password: "dos"}); err != nil {
		t.Fatal(err)
	}
	if v.CanRescue() {
		t.Error("una bóveda sana no se recupera")
	}
	if err := os.WriteFile(path, []byte("basura"), 0o600); err != nil {
		t.Fatal(err)
	}
	v = Open(path)
	if v.Damaged() == nil || !v.CanRescue() {
		t.Fatal("debería verse dañada y con copia")
	}
	if err := v.Rescue("otra contraseña"); err != ErrWrong {
		t.Fatalf("con otra maestra: %v", err)
	}
	if b, _ := os.ReadFile(path); string(b) != "basura" {
		t.Error("con la maestra mal no se toca nada")
	}
	if err := v.Rescue("maestra de prueba"); err != nil {
		t.Fatal(err)
	}
	if e, _, err := v.Get("ana"); err != nil || e.Password != "uno" {
		t.Errorf("la copia es la versión anterior: %+v %v", e, err)
	}
	if v.Damaged() != nil || v.CanRescue() {
		t.Error("ya no está dañada")
	}
	if l, _ := filepath.Glob(path + ".dañado-*"); len(l) != 1 {
		t.Errorf("el archivo dañado se guarda al lado: %v", l)
	}
	v = Open(path)
	if err := v.Unlock("maestra de prueba"); err != nil {
		t.Error("al volver a abrir el programa:", err)
	}
}

// Falta el archivo pero está la copia: crear otra bóveda no se la lleva por delante.
func TestCreateKeepsOldBackup(t *testing.T) {
	path := filepath.Join(t.TempDir(), "boveda.dat")
	v := Open(path)
	if err := v.Create("maestra de prueba"); err != nil {
		t.Fatal(err)
	}
	if err := v.Set("ana", Entry{Password: "uno"}); err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(path); err != nil {
		t.Fatal(err)
	}
	v = Open(path)
	if !v.CanRescue() {
		t.Fatal("se puede recuperar la copia")
	}
	if err := v.Create("otra maestra nueva"); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 2; i++ {
		if err := v.Set("luis", Entry{Password: "tres"}); err != nil {
			t.Fatal(err)
		}
	}
	if l, _ := filepath.Glob(path + ".anterior-*"); len(l) != 1 {
		t.Errorf("la copia vieja se aparta: %v", l)
	}
}
