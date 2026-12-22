package main

import "testing"

// Sin túnel, sin router y solo en este PC: los ajustes los deja escritos qa/puente.mjs.
func nuevaQA(t *testing.T) qaApp {
	a := NewApp()
	if a.settings.Tunnel || a.settings.UPnP || a.settings.LANLink || a.settings.ForceDirect {
		t.Fatal("el QA no puede abrir TurboSEND a la red")
	}
	return qaApp{app: a, startup: a.startup, shutdown: a.shutdown, vetados: map[string]any{
		"OpenDataDir": nil, "OpenRecvDir": nil, "OpenBundle": nil, "RevealBundle": nil, "RevealOut": nil, "FlashTaskbar": nil,
	}}
}
