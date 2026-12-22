package main

import (
	"encoding/json"
	"os"
	"testing"
)

func nuevaQA(t *testing.T) qaApp {
	a := NewApp()
	a.startScan = os.Getenv("TURBOQA_CARPETA")
	return qaApp{app: a, startup: a.startup, vetados: map[string]any{
		"RestartAdmin": nil, "Reveal": nil, "RevealPath": nil, "Open": nil,
		// Las unidades de verdad no se tocan: se analiza una carpeta de muestra.
		"Drives": []Drive{}, "Clean": &DeleteResult{},
		// Nunca a la papelera de verdad: lo de muestra se borra de su carpeta temporal.
		"Delete": func(d []json.RawMessage) (any, error) {
			var ids []int32
			if len(d) > 0 {
				json.Unmarshal(d[0], &ids)
			}
			return a.Delete(ids, true)
		},
	}}
}
