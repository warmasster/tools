package main

import (
	"encoding/json"
	"math"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/wailsapp/wails/v2/pkg/assetserver"
	"github.com/wailsapp/wails/v2/pkg/options"
	assetopts "github.com/wailsapp/wails/v2/pkg/options/assetserver"
	"github.com/wailsapp/wails/v2/pkg/options/windows"
)

func pideAspecto(t *testing.T, id string) (int, string) {
	t.Helper()
	otra := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.Write([]byte("otra")) })
	r := httptest.NewRecorder()
	aspectoServir(id)(otra).ServeHTTP(r, httptest.NewRequest("GET", "/aspecto.css", nil))
	return r.Code, r.Body.String()
}

// Sin nada elegido se ve como siempre; con algo elegido, cada herramienta recibe lo suyo.
func TestAspectoDeCadaUna(t *testing.T) {
	ruta := filepath.Join(t.TempDir(), "Turbo", "aspecto.json")
	t.Setenv("TURBO_ASPECTO", ruta)
	if c, b := pideAspecto(t, "turbocut"); c != 200 || b != "" {
		t.Fatalf("sin archivo: %d %q", c, b)
	}
	var a App
	curva := 2.0
	err := a.GuardaAspecto(archivoAspecto{Aspectos: Aspectos{
		Todas: &Aspecto{Claro: true, Colores: map[string]string{"--bg": "#F4F2ED"}, Curva: &curva, Letra: "Segoe UI", Sombra: 1},
		Cada:  map[string]*Aspecto{"turbosend": {Colores: map[string]string{"--acento": "#8ab8ff"}, Quieto: true}},
	}, Mios: []EstiloMio{{Nombre: "Mío", Ajustes: json.RawMessage(`{"fondo":"#f4f2ed"}`)}}})
	if err != nil {
		t.Fatal(err)
	}
	_, b := pideAspecto(t, "turbocut")
	for _, x := range []string{"color-scheme: light", "--bg: #f4f2ed", "--curva: 2.00", `--letra: "Segoe UI", "Hanken"`, "--sombra: 0 8px"} {
		if !strings.Contains(b, x) {
			t.Errorf("a TurboCUT le falta %q en %q", x, b)
		}
	}
	_, b = pideAspecto(t, "turbosend")
	if !strings.Contains(b, "--acento: #8ab8ff") || !strings.Contains(b, "animation-duration") || strings.Contains(b, "--bg:") {
		t.Errorf("TurboSEND no recibe el suyo: %q", b)
	}
	v := a.Aspecto()
	if len(v.Mios) != 1 || v.Mios[0].Nombre != "Mío" || v.Todas == nil || len(v.Cada) != 1 {
		t.Errorf("no se vuelve a leer lo guardado: %+v", v)
	}
	if len(v.Letras) == 0 && os.Getenv("GITHUB_ACTIONS") == "" {
		t.Error("no encuentra ninguna letra")
	}
}

// El archivo no puede meter nada que no sea un color, un número o una letra.
func TestAspectoNoCuelaNada(t *testing.T) {
	ruta := filepath.Join(t.TempDir(), "aspecto.json")
	t.Setenv("TURBO_ASPECTO", ruta)
	malo := `{"todas":{"colores":{"--bg":"red;} body{display:none","--txt":"url(http://x)","--otra":"#ffffff","--panel":"#ABCDEF"},"curva":-9,"sombra":77,"zoom":40,"letra":"X\"; } * { display:none","quieto":false}}`
	if err := os.WriteFile(ruta, []byte(malo), 0o600); err != nil {
		t.Fatal(err)
	}
	_, b := pideAspecto(t, "turbocut")
	if strings.ContainsAny(strings.TrimSuffix(strings.TrimPrefix(b, ":root {"), "; }\n"), "{}") || strings.Contains(b, "url(") || strings.Contains(b, "display") || strings.Contains(b, "--otra") || strings.Contains(b, "--letra") {
		t.Errorf("se cuela algo: %q", b)
	}
	if !strings.Contains(b, "--panel: #abcdef") || !strings.Contains(b, "--curva: 0.00") {
		t.Errorf("se pierde lo bueno: %q", b)
	}
	if a, _ := aspectoDe("turbocut"); a.Zoom != 1 || (Aspecto{Zoom: math.NaN()}).limpio().Zoom != 1 {
		t.Error("un tamaño imposible se queda en el normal")
	}
	for _, roto := range []string{"", "{", "[]", "null", `{"todas":7}`} { // a medias o de otra cosa: como siempre
		os.WriteFile(ruta, []byte(roto), 0o600)
		if c, b := pideAspecto(t, "turbocut"); c != 200 || b != "" {
			t.Errorf("con %q: %d %q", roto, c, b)
		}
	}
}

// La ventana sale ya con su color y su tamaño, y nunca más grande que la pantalla.
func TestAspectoVentana(t *testing.T) {
	ruta := filepath.Join(t.TempDir(), "aspecto.json")
	t.Setenv("TURBO_ASPECTO", ruta)
	nueva := func() *options.App {
		return &options.App{Width: 1320, Height: 840, MinWidth: 1020, MinHeight: 660, BackgroundColour: &options.RGBA{R: 16, G: 18, B: 22, A: 255}, Windows: &windows.Options{Theme: windows.Dark}}
	}
	if o := aspectoAplicar("turbocut", nueva()); o.Width != 1320 || o.MinWidth != 1020 || o.Windows.ZoomFactor != 0 || o.Windows.Theme != windows.Dark || o.BackgroundColour.R != 16 {
		t.Errorf("sin elegir nada cambia algo: %+v", o)
	}
	os.WriteFile(ruta, []byte(`{"todas":{"claro":true,"colores":{"--bg":"#f4f2ed"},"zoom":1.5}}`), 0o600)
	o := aspectoAplicar("turbocut", nueva())
	an, al := areaTrabajo()
	if o.Windows.ZoomFactor != 1.5 || o.Windows.Theme != windows.Light || o.BackgroundColour.R != 0xf4 || o.BackgroundColour.B != 0xed {
		t.Errorf("no aplica lo elegido: %+v", o)
	}
	if o.Width > max(an, 1320) || o.Height > max(al, 840) || o.MinWidth > o.Width || o.MinHeight > o.Height {
		t.Errorf("no cabe en %d×%d: %+v", an, al, o)
	}
}

// Con el servidor de Wails de verdad: aspecto.css sale del aspecto elegido y lo demás, del programa.
func TestAspectoConWails(t *testing.T) {
	ruta := filepath.Join(t.TempDir(), "aspecto.json")
	t.Setenv("TURBO_ASPECTO", ruta)
	os.WriteFile(ruta, []byte(`{"cada":{"turbosetup":{"colores":{"--bg":"#112233"}}}}`), 0o600)
	h, err := assetserver.NewAssetHandler(assetopts.Options{Assets: assets, Middleware: aspectoServir("turbosetup")}, nil)
	if err != nil {
		t.Fatal(err)
	}
	pide := func(p string) string {
		r := httptest.NewRecorder()
		h.ServeHTTP(r, httptest.NewRequest("GET", p, nil))
		if r.Code != 200 {
			t.Errorf("%s: %d", p, r.Code)
		}
		return r.Header().Get("Content-Type") + "|" + r.Body.String()
	}
	if b := pide("/aspecto.css"); !strings.HasPrefix(b, "text/css") || !strings.Contains(b, "--bg: #112233") {
		t.Errorf("aspecto.css: %q", b)
	}
	if b := pide("/paleta.js"); !strings.Contains(b, "window.Paleta") {
		t.Error("no sirve el resto de archivos")
	}
}
