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
		// Ni se mira ni se vacía la papelera de verdad.
		"Bin": &BinInfo{Drive: `C:\`, Size: 5 << 20, Items: 3}, "EmptyBin": &DeleteResult{Failed: []Failure{}, Removed: []int32{}},
		// Nunca a la papelera de verdad: lo de muestra se borra de su carpeta temporal, y se
		// contesta como si estuviera en la papelera.
		"Delete": func(d []json.RawMessage) (any, error) {
			var ids []int32
			para := false
			if len(d) > 1 {
				json.Unmarshal(d[0], &ids)
				json.Unmarshal(d[1], &para)
			}
			r, err := a.Delete(ids, true)
			if err == nil && !para {
				r.Binned, r.Freed = r.Freed, 0
			}
			if err != nil {
				return nil, err
			}
			return r, nil
		},
	}}
}
