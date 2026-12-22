package main

import (
	"fmt"
	"io"
	"os"
	"testing"
)

// La página del móvil con el servidor de verdad, pero con memoria compartida, ajustes y
// carpetas de prueba (los pone main_test.go): Discord no ve nada y los ajustes no se tocan.
func TestMovilQA(t *testing.T) {
	r := newRig(t)
	fmt.Printf("PUENTE %s\n", r.url("http", "/c/"+r.tok+"/"))
	io.Copy(io.Discard, os.Stdin) // hasta que el QA cierre
}
