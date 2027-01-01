package main

import (
	"bufio"
	"encoding/binary"
	"encoding/json"
	"io"
	"os"
	"strings"
	"testing"
)

// hablar arranca el programa como lo hace Chrome: mensajes con su longitud por la entrada y
// respuestas por la salida. Devuelve una función que manda una orden y espera la respuesta.
func hablar(t *testing.T) func(msg map[string]any) map[string]any {
	inR, inW, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	outR, outW, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	oldIn, oldOut := os.Stdin, os.Stdout
	os.Stdin, os.Stdout = inR, outW
	done := make(chan struct{})
	go func() { runHost(); close(done) }()
	t.Cleanup(func() {
		inW.Close()
		<-done
		os.Stdin, os.Stdout = oldIn, oldOut
		inR.Close()
		outR.Close()
		outW.Close()
	})
	answers := bufio.NewReader(outR)
	id := 0
	return func(msg map[string]any) map[string]any {
		t.Helper()
		id++
		msg["id"] = id
		raw, _ := json.Marshal(msg)
		go func() {
			binary.Write(inW, binary.LittleEndian, uint32(len(raw)))
			inW.Write(raw)
		}()
		var n uint32
		if err := binary.Read(answers, binary.LittleEndian, &n); err != nil {
			t.Fatal(err)
		}
		if n > 1<<20 {
			t.Fatalf("Chrome no admite respuestas de más de 1 MB, y esta es de %d", n)
		}
		buf := make([]byte, n)
		if _, err := io.ReadFull(answers, buf); err != nil {
			t.Fatal(err)
		}
		r := map[string]any{}
		if err := json.Unmarshal(buf, &r); err != nil || int(r["id"].(float64)) != id {
			t.Fatalf("respuesta rara: %v %.200s", err, buf)
		}
		return r
	}
}

// Las copias, como las pide la extensión (lib/updater.js).
func TestCopiasPorMensajes(t *testing.T) {
	t.Setenv("LOCALAPPDATA", t.TempDir())
	ask := hablar(t)
	if r := ask(map[string]any{"cmd": "copias"}); r["ok"] != true || r["copias"] == nil || !strings.HasSuffix(r["dir"].(string), `TurboBLOCK\copias`) {
		t.Fatalf("sin ninguna: %v", r)
	}
	filters := strings.Repeat("web.com##div > p > a[href*=\"<&>\"]\n", 20000) // cientos de KB, llenos de «>»
	data := map[string]any{"app": "TurboBLOCK", "settings": map[string]any{"allow": []string{"mañana.es"}, "popupAllow": []string{}, "userFilters": filters}}
	if r := ask(map[string]any{"cmd": "copia", "data": data}); r["ok"] != true || r["saved"] != true {
		t.Fatalf("no la guarda: %v", r)
	}
	if r := ask(map[string]any{"cmd": "copia", "data": data}); r["ok"] != true || r["saved"] != false {
		t.Errorf("la misma otra vez no hace falta: %v", r)
	}
	l := ask(map[string]any{"cmd": "copias"})["copias"].([]any)
	if len(l) != 1 {
		t.Fatalf("lista: %v", l)
	}
	name, text, from := l[0].(map[string]any)["name"], "", 0.0
	for {
		r := ask(map[string]any{"cmd": "copia-lee", "name": name, "from": from})
		if r["ok"] != true {
			t.Fatalf("no la lee: %v", r)
		}
		text += r["text"].(string)
		if from, _ = r["next"].(float64); from == 0 {
			break
		}
	}
	var back struct {
		Settings struct {
			Allow       []string
			UserFilters string
		}
	}
	if err := json.Unmarshal([]byte(text), &back); err != nil || back.Settings.UserFilters != filters || back.Settings.Allow[0] != "mañana.es" {
		t.Errorf("no vuelve igual: %v", err)
	}
	if r := ask(map[string]any{"cmd": "copia-lee", "name": `..\..\secreto.json`}); r["ok"] != false || r["error"] == "" {
		t.Errorf("se sale de su carpeta: %v", r)
	}
	if r := ask(map[string]any{"cmd": "no-existe"}); r["ok"] != false {
		t.Errorf("orden desconocida: %v", r)
	}
}
