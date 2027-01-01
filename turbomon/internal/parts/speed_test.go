package parts

import (
	"context"
	"errors"
	"os"
	"testing"
)

// $env:TURBOMON_DISKTEST="1"; go test -run SpeedTest -v ./internal/parts/
func TestSpeedTest(t *testing.T) {
	if os.Getenv("TURBOMON_DISKTEST") == "" {
		t.Skip("TURBOMON_DISKTEST no está puesto")
	}
	r, err := SpeedTest(context.Background(), os.Getenv("SystemDrive"), 256, func(string, float64) {})
	if err != nil {
		t.Fatal(err)
	}
	t.Logf("lee %.0f MB/s, escribe %.0f MB/s", r.Read, r.Write)
}

// Parada antes de empezar, no escribe nada y borra el archivo.
func TestSpeedTestStop(t *testing.T) {
	ctx, para := context.WithCancel(context.Background())
	para()
	dir := t.TempDir()
	t.Setenv("TMP", dir)
	if _, err := SpeedTest(ctx, os.Getenv("SystemDrive"), 64, func(string, float64) {}); !errors.Is(err, ErrStopped) {
		t.Errorf("%v", err)
	}
	if l, _ := os.ReadDir(dir); len(l) != 0 {
		t.Errorf("deja archivos: %v", l)
	}
}
