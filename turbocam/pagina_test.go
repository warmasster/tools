package main

import (
	"compress/gzip"
	"crypto/sha256"
	"encoding/base64"
	"io"
	"net/http"
	"regexp"
	"strings"
	"testing"
)

// Sin que el cliente descomprima por su cuenta.
func getRaw(t *testing.T, url string, h map[string]string) (*http.Response, []byte) {
	t.Helper()
	req, _ := http.NewRequest("GET", url, nil)
	req.Header.Set("Accept-Encoding", "identity")
	for k, v := range h {
		req.Header.Set(k, v)
	}
	resp, err := insecure.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	b, _ := io.ReadAll(resp.Body)
	return resp, b
}

// La página va en un solo documento y todo el código que lleva dentro está permitido por
// su huella: si una no cuadrara, el móvil se quedaría con la pantalla vacía.
func TestPhonePageAllInOne(t *testing.T) {
	r := newRig(t)
	u := r.url("https", "/c/"+r.tok+"/")
	resp, body := getRaw(t, u, nil)
	doc, csp := string(body), resp.Header.Get("Content-Security-Policy")
	for _, bad := range []string{`rel="stylesheet"`, "<script src"} {
		if strings.Contains(doc, bad) {
			t.Errorf("la página sigue pidiendo archivos aparte: %s", bad)
		}
	}
	n := 0
	for _, tag := range []string{"style", "script"} {
		for _, m := range regexp.MustCompile(`(?s)<`+tag+`>(.*?)</`+tag+`>`).FindAllStringSubmatch(doc, -1) {
			n++
			sum := sha256.Sum256([]byte(m[1]))
			if !strings.Contains(csp, "'sha256-"+base64.StdEncoding.EncodeToString(sum[:])+"'") {
				t.Errorf("un <%s> no está permitido por la CSP (%d bytes)", tag, len(m[1]))
			}
		}
	}
	if n < 3 || strings.Contains(csp, "unsafe-inline") {
		t.Errorf("%d bloques dentro, CSP: %s", n, csp)
	}
	if strings.Contains(doc, "\r") {
		t.Error("finales de línea de Windows: las huellas no cuadran en el navegador")
	}

	// Comprimida, y si no ha cambiado, ni se manda.
	resp, gz := getRaw(t, u, map[string]string{"Accept-Encoding": "gzip"})
	if resp.Header.Get("Content-Encoding") != "gzip" || len(gz) > len(body)/2 {
		t.Fatalf("sin comprimir: %d de %d bytes", len(gz), len(body))
	}
	z, err := gzip.NewReader(strings.NewReader(string(gz)))
	if err != nil {
		t.Fatal(err)
	}
	if un, _ := io.ReadAll(z); string(un) != doc {
		t.Error("comprimida no es la misma página")
	}
	resp, b := getRaw(t, u, map[string]string{"If-None-Match": resp.Header.Get("ETag")})
	if resp.StatusCode != 304 || len(b) != 0 {
		t.Errorf("sin cambios: %d y %d bytes", resp.StatusCode, len(b))
	}
}
