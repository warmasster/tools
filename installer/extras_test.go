package main

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// ---------- borrar los datos al desinstalar ----------

func TestDatosALaPapelera(t *testing.T) {
	m := nuevoMundo(t)
	m.instala("turbocut")
	m.instala("turbocam")
	m.escribe("Roaming/TurboCUT/ajustes.json", strings.Repeat("x", 1000))
	m.escribe("Roaming/TurboCUT/historial/c.json", strings.Repeat("x", 500))
	aparte := m.escribe("Roaming/Otra cosa/importante.txt", "x")
	m.escribe("Roaming/TurboCAM/settings.json", "{}")
	m.escribe("Roaming/TurboCAM/Fotos/1.jpg", "x")
	m.escribe("Roaming/TurboCAM/Fotos/2.jpg", "x")

	v := m.app.UninstallInfo("turbocut")
	if v.Bytes != 1500 || len(v.Carpetas) != 1 || v.Confirma != "" || v.Abierta {
		t.Errorf("%+v", v)
	}
	if v := m.app.UninstallInfo("turbocam"); !strings.Contains(v.Confirma, "2 fotos") {
		t.Errorf("no avisa de las fotos: %+v", v)
	}
	if v := m.app.UninstallInfo("turbosend"); len(v.Carpetas) != 0 || v.Confirma == "" {
		t.Errorf("sin datos: %+v", v)
	}

	var tirado []string
	cambia(t, &aPapelera, func(p []string) error { tirado = append(tirado, p...); return nil })
	// Sin marcar, no se toca nada.
	r, err := m.app.Uninstall("turbocut", false, false)
	if err != nil || len(tirado) != 0 || r.Detail != "" || !existe(filepath.Join(m.base, "Roaming", "TurboCUT", "ajustes.json")) {
		t.Errorf("sin marcar: %+v %v %v", r, err, tirado)
	}
	m.instala("turbocut")
	r, err = m.app.Uninstall("turbocut", false, true)
	if err != nil || len(tirado) != 1 || tirado[0] != filepath.Join(m.base, "Roaming", "TurboCUT") || !strings.Contains(r.Detail, "papelera") {
		t.Errorf("marcado: %+v %v %v", r, err, tirado)
	}
	if !existe(aparte) {
		t.Error("toca lo que no es suyo")
	}
	// Lo suyo suele decir dónde se quedan los datos: si también se van, no se repite.
	m.instala("turbovault")
	m.setup = func(string, string) (string, string, error) {
		return "TurboVAULT desinstalado. Tu bóveda sigue en C:\\x.", "", nil
	}
	boveda := m.escribe("Roaming/TurboVAULT/boveda.tvault", "x")
	if r, err = m.app.Uninstall("turbovault", false, true); err != nil || strings.Contains(r.Message, "sigue") || !strings.Contains(r.Message, "Quita también la extensión") || !strings.Contains(r.Detail, "papelera") {
		t.Errorf("con sus datos: %+v %v", r, err)
	}
	os.RemoveAll(filepath.Dir(boveda))
	m.instala("turbovault")
	if r, err = m.app.Uninstall("turbovault", false, true); err != nil || r.Detail != "" {
		t.Errorf("no había nada que tirar: %+v %v", r, err)
	}
	m.setup = nil
	// Si Windows no puede, se dice y no se borra por otro camino.
	cambia(t, &aPapelera, func([]string) error { return errors.New("Has dicho que no se borren.") })
	if r, err = m.app.Uninstall("turbocam", false, true); err != nil || !strings.Contains(r.Detail, "Sus datos siguen en") || !existe(filepath.Join(m.base, "Roaming", "TurboCAM", "Fotos", "1.jpg")) {
		t.Errorf("sin papelera: %+v %v", r, err)
	}
}

// Una carpeta de datos que en realidad es un acceso a otra no se mide ni se borra.
func TestDatosQueSonUnAcceso(t *testing.T) {
	m := nuevoMundo(t)
	destino := filepath.Join(m.base, "Fotos de la boda")
	os.MkdirAll(destino, 0o755)
	if _, _, err := runHidden(filepath.Join(os.Getenv("SystemRoot"), "System32", "cmd.exe"), "/d", "/c", "mklink", "/J", filepath.Join(m.base, "Roaming", "TurboCUT"), destino); err != nil {
		t.Skip("no se puede crear el acceso: ", err)
	}
	if c := carpetasDe("turbocut"); len(c) != 0 {
		t.Errorf("%v", c)
	}
}

func TestTablaDeDatos(t *testing.T) {
	nuevoMundo(t)
	for id, d := range datos {
		if len(d.Carpetas) == 0 || d.Que == "" {
			t.Errorf("%s: falta algo", id)
		}
		for _, c := range d.Carpetas {
			// Siempre una carpeta suya dentro de las de Windows, nunca la de Windows entera.
			if p := carpetaReal(c); p == "" || len(filepath.Base(p)) < 5 || filepath.Dir(p) != os.Getenv("APPDATA") && filepath.Dir(p) != os.Getenv("LOCALAPPDATA") {
				t.Errorf("%s: %q → %q", id, c, p)
			}
		}
		for _, p := range d.Piezas {
			for _, a := range p.Archivos {
				if strings.ContainsAny(a, `\:`) || strings.Contains(a, "..") || len(p.Sin) > 0 && !strings.HasSuffix(a, ".json") {
					t.Errorf("%s: %q", id, a)
				}
			}
		}
	}
	t.Setenv("APPDATA", "")
	if carpetaReal(`%APPDATA%\TurboCUT`) != "" {
		t.Error("sin APPDATA no hay carpeta que valga")
	}
}

func TestSoloCincoCopias(t *testing.T) {
	m := nuevoMundo(t)
	m.instala("turbocut")
	m.escribe("Roaming/TurboCUT/ajustes.json", "{}")
	for _, f := range []string{"1.9.0 20260101-000000", "1.10.0 20260102-000000", "1.2.0 20260103-000000", "1.2.0 20260104-000000", "1.2.0 20260105-000000"} {
		m.escribe("Roaming/Turbo/copias/TurboCUT "+f+"/ajustes.json", "{}")
	}
	m.escribe("Roaming/Turbo/copias/TurboSEND 1.0.0 20250101-000000/settings.json", "{}")
	if _, err := copiaAjustes("turbocut", "1.3.0"); err != nil {
		t.Fatal(err)
	}
	entries, _ := os.ReadDir(carpetaCopias())
	if len(entries) != 6 || existe(filepath.Join(carpetaCopias(), "TurboCUT 1.9.0 20260101-000000")) {
		t.Errorf("quedan %d", len(entries))
	}
}

// ---------- novedades ----------

func TestNovedades(t *testing.T) {
	m := nuevoMundo(t)
	m.instala("turbosend")
	for _, v := range []string{"2.1.0", "2.2.0"} {
		m.saca("turbosend", v)
	}
	m.man.Tools[0].Novedades = []Novedad{{"2.2.0", []string{"Va más rápido"}}, {"2.1.0", []string{"Se ve mejor"}}, {"2.0.0", []string{"Ya la tenía"}}}
	m.app.Catalog()
	n, err := m.app.News("turbosend")
	if err != nil || len(n) != 2 || n[0].Version != "2.2.0" || n[1].Cambios[0] != "Se ve mejor" {
		t.Errorf("%v %v", n, err)
	}
	m.instala("turbosend")
	if n, _ = m.app.News("turbosend"); len(n) != 1 || n[0].Version != "2.2.0" {
		t.Errorf("al día, lo de la última: %v", n)
	}
	// Con el catálogo de antes se le pregunta a GitHub.
	m.exes["/api/releases/tags/turbocut-v1.0.0"], _ = json.Marshal(map[string]string{"body": "Analiza.\r\n\r\n### Novedades\r\n\r\n- Ahora **entiende** `C:\\\\` y \\#1\r\n- Otra cosa\r\n\r\n### Descarga\r\n- TurboCUT.exe\r\n"})
	n, err = m.app.News("turbocut")
	if err != nil || len(n) != 1 || len(n[0].Cambios) != 2 || n[0].Cambios[0] != `Ahora entiende C:\ y #1` {
		t.Errorf("de GitHub: %q %v", n, err)
	}
	if n, err = m.app.News("turbocam"); err == nil && len(n) > 0 {
		t.Errorf("se inventa algo: %v", n)
	}
}

// El catálogo publicado hoy no lleva lo nuevo, y uno futuro puede llevar cosas que no se
// conocen: los dos valen.
func TestCatalogosDeAntesYDeDespues(t *testing.T) {
	var m Manifest
	if err := json.Unmarshal([]byte(`{"updated":"2026-12-31","futuro":{"a":1},"setup":{"asset":"TurboSETUP.exe","version":"1.0.12"},
		"tools":[{"id":"turbocut","name":"TurboCUT","asset":"TurboCUT.exe","version":"1.2.1","nuevo":true}]}`), &m); err != nil {
		t.Fatal(err)
	}
	m.clean()
	if len(m.Tools) != 1 || m.Tools[0].Anterior != nil || m.Tools[0].Novedades != nil {
		t.Errorf("%+v", m)
	}
	// Una anterior que no se puede comprobar, o que no es anterior, no se ofrece.
	ok := Asset{Version: "1.0.0", Asset: "TurboCUT.exe", SHA256: strings.Repeat("a", 64), Release: "turbocut-v1.0.0"}
	for nombre, cambia := range map[string]func(*Asset){
		"":            func(*Asset) {},
		"sin huella":  func(a *Asset) { a.SHA256 = "" },
		"sin página":  func(a *Asset) { a.Release = "../x" },
		"otro nombre": func(a *Asset) { a.Asset = "otro.exe" },
		"más nueva":   func(a *Asset) { a.Version = "9.0.0" },
	} {
		a := ok
		cambia(&a)
		m := Manifest{Tools: []Tool{{ID: "turbocut", Name: "TurboCUT", Asset: Asset{Version: "1.1.0", Asset: "TurboCUT.exe"}, Anterior: &a}}}
		m.clean()
		if (m.Tools[0].Anterior != nil) != (nombre == "") {
			t.Errorf("%q: %+v", nombre, m.Tools[0].Anterior)
		}
	}
}

// ---------- extensiones ----------

func TestExtensionEnElNavegador(t *testing.T) {
	m := nuevoMundo(t)
	id := extensiones["turbodl"]
	settings := func(s string) string { return `{"extensions":{"settings":{` + s + `}}}` }
	otra := `"aaaa":{"path":"x","state":1}`
	casos := []struct {
		que, seguras, normales, quiero string
	}{
		{"puesta", settings(otra + `,"` + id + `":{"path":"C:\\x","state":1}`), "{}", extPuesta},
		{"puesta (formato de ahora)", settings(`"` + id + `":{"path":"C:\\x","disable_reasons":[]}`), "{}", extPuesta},
		{"apagada", settings(`"` + id + `":{"path":"C:\\x","state":0}`), "{}", extApagada},
		{"apagada (motivos)", settings(`"` + id + `":{"path":"C:\\x","disable_reasons":[1]}`), "{}", extApagada},
		{"apagada (número)", settings(`"` + id + `":{"path":"C:\\x","disable_reasons":8192}`), "{}", extApagada},
		{"en el otro archivo", "", settings(`"` + id + `":{"path":"C:\\x","state":1}`), extPuesta},
		{"falta", settings(otra), "{}", extFalta},
		{"sin lista de extensiones", `{"otra":1}`, "{}", extNoSe},
		{"dañado", `{"extensions":`, `{`, extNoSe},
		{"formato desconocido", settings(`"` + id + `":{"path":"C:\\x","disable_reasons":{"a":1}}`), "{}", extNoSe},
		{"formato desconocido 2", settings(`"` + id + `":"sí"`), "{}", extNoSe},
	}
	m.instala("turbodl")
	for _, c := range casos {
		datos := "nav " + c.que
		if c.seguras != "" {
			m.escribe(datos+"/Default/Secure Preferences", c.seguras)
		}
		m.escribe(datos+"/Default/Preferences", c.normales)
		m.escribe(datos+"/Crashpad/nada.txt", "x") // no es un perfil
		cambia(t, &navegadoresPC, func() []navegador {
			return []navegador{{ID: "chrome", Nombre: "Chrome", Exe: "chrome.exe", Datos: filepath.Join(m.base, datos), Pagina: "chrome://extensions/"}}
		})
		v := m.app.Extensions()
		if len(v) != 1 || v[0].Estado != c.quiero {
			t.Errorf("%s: %+v", c.que, v)
		}
	}
}

func TestExtensionEnVariosNavegadores(t *testing.T) {
	m := nuevoMundo(t)
	m.instala("turbovault")
	m.instala("turbocut")
	nav := func(id string) navegador {
		return navegador{ID: id, Nombre: id, Exe: id + ".exe", Datos: filepath.Join(m.base, id), Pagina: id + "://extensions/"}
	}
	cambia(t, &navegadoresPC, func() []navegador { return []navegador{nav("chrome"), nav("edge")} })
	ver := func() ExtensionVista { return m.app.Extensions()[0] }
	if v := ver(); v.Estado != extFalta || len(v.Navegadores) != 2 {
		t.Errorf("sin abrir nunca los navegadores: %+v", v)
	}
	m.escribe("chrome/Default/Preferences", `{"no":"se entiende"}`)
	if v := ver(); v.Estado != extNoSe {
		t.Errorf("con uno que no se entiende no se puede decir que falte: %+v", v)
	}
	// Se carga en el segundo perfil de Edge: se ve sin reiniciar nada.
	m.escribe("edge/Default/Preferences", `{"extensions":{"settings":{}}}`)
	m.escribe("edge/Profile 1/Preferences", `{"extensions":{"settings":{"`+extensiones["turbovault"]+`":{"path":"x","state":1}}}}`)
	if v := ver(); v.Estado != extPuesta || v.Donde[0] != "edge" {
		t.Errorf("%+v", v)
	}
	m.hizo()
	if err := m.app.OpenExtensionPage("turbovault", "edge"); err != nil {
		t.Fatal(err)
	}
	m.app.OpenExtensionPage("turbovault", "chrome")
	m.igual(m.hizo(), "abre edge.exe edge://extensions/?id="+extensiones["turbovault"]+" · abre chrome.exe chrome://extensions/", "página")
	if m.app.OpenExtensionPage("turbovault", "firefox") == nil {
		t.Error("uno que no está")
	}
	// Quitarla del navegador también se nota.
	p := m.escribe("edge/Profile 1/Preferences", `{"extensions":{"settings":{}}}`)
	os.Chtimes(p, time.Now(), time.Now().Add(time.Second))
	if v := ver(); v.Estado == extPuesta {
		t.Errorf("sigue saliendo puesta: %+v", v)
	}
}

// ---------- avisar de versiones nuevas ----------

func TestAvisosSePonenYSeQuitan(t *testing.T) {
	m := nuevoMundo(t)
	if _, err := m.app.SetAlerts(true); err == nil {
		t.Error("sin nada instalado no hay de qué avisar")
	}
	if a := m.app.Settings(); a.Ofrecer || a.Puede {
		t.Errorf("%+v", a)
	}
	m.instala("turbocut")
	if a := m.app.Settings(); !a.Ofrecer || a.Avisos || !a.Escritorio {
		t.Errorf("al tener una, se ofrece: %+v", a)
	}
	if m.reg.Texto(claveRun, valorRun) != "" {
		t.Error("se pone sin preguntar")
	}
	a, err := m.app.SetAlerts(true)
	if err != nil || !a.Avisos || a.Ofrecer {
		t.Fatalf("%+v %v", a, err)
	}
	m.igual(m.reg.Texto(claveRun, valorRun), `"`+setupPath()+`" --avisos`, "orden")
	// Apagado en el Administrador de tareas: se respeta y se dice.
	m.reg.Pon(claveRunAprobado, valorRun, []byte{3, 0, 0})
	if a = m.app.Settings(); a.Avisos || !a.Apagado || a.Ofrecer {
		t.Errorf("%+v", a)
	}
	if a, _ = m.app.SetAlerts(true); !a.Avisos {
		t.Errorf("al volver a pedirlo: %+v", a)
	}
	if a, _ = m.app.SetAlerts(false); a.Avisos || a.Ofrecer || m.reg.Texto(claveRun, valorRun) != "" {
		t.Errorf("al quitarlo: %+v", a)
	}
	// Al quitar la última no queda ni la orden ni lo elegido.
	m.app.SetAlerts(true)
	m.app.SetDesktop(false)
	if m.app.Settings().Escritorio || !existe(rutaPrefs()) {
		t.Error("no recuerda la casilla del escritorio")
	}
	m.app.Uninstall("turbocut", false, false)
	m.app.shutdown(nil)
	if m.reg.Texto(claveRun, valorRun) != "" || existe(rutaPrefs()) {
		t.Error("deja restos al quitar la última")
	}
}

// Una copia instalada vieja no entiende «--avisos» y abriría la ventana al encender el PC.
func TestAvisosNecesitanLaCopiaAlDia(t *testing.T) {
	m := nuevoMundo(t)
	m.instala("turbocut")
	setSetupVersion("0.0.1")
	bloquea, err := os.Open(setupPath())
	if err != nil {
		t.Fatal(err)
	}
	defer bloquea.Close()
	os.Remove(startMenuLink("TurboSETUP"))
	if _, err := m.app.SetAlerts(true); err == nil && newer(version, installedSetupVersion()) {
		t.Error("deja puesto un TurboSETUP que no sabe avisar")
	}
}

func TestAvisar(t *testing.T) {
	m := nuevoMundo(t)
	m.instala("turbocut")
	m.instala("turbosend")
	m.app.SetAlerts(true)
	hora := time.Now()
	cambia(t, &ahora, func() time.Time { return hora })
	var dicho []string
	pulsa := false
	cambia(t, &enseñaGlobo, func(titulo, _ string) bool { dicho = append(dicho, titulo); return pulsa })
	dia := func() string {
		dicho = nil
		m.hizo()
		if cliAvisos() != 0 {
			t.Error("salida")
		}
		return strings.Join(append(dicho, m.hizo()), "|")
	}
	m.igual(dia(), "", "sin nada nuevo")
	m.saca("turbocut", "1.1.0")
	m.saca("turbosend", "2.1.0")
	m.igual(dia(), "", "ya se ha mirado hoy")
	hora = hora.Add(25 * time.Hour)
	m.igual(dia(), "TurboCUT y TurboSEND tienen versión nueva|", "al día siguiente")
	hora = hora.Add(25 * time.Hour)
	m.igual(dia(), "TurboCUT y TurboSEND tienen versión nueva|", "si no se vio, una vez más")
	hora = hora.Add(25 * time.Hour)
	m.igual(dia(), "", "y ya no se insiste")
	m.saca("turbocut", "1.2.0")
	hora = hora.Add(25 * time.Hour)
	pulsa = true
	m.igual(dia(), "TurboCUT y TurboSEND tienen versión nueva|abre "+filepath.Base(os.Args[0])+" --nuevas", "sale otra y se pulsa")
	hora = hora.Add(25 * time.Hour)
	m.igual(dia(), "", "ya se ha visto")

	// Con un juego a pantalla completa no se molesta, y no cuenta como avisado.
	m.saca("turbocut", "1.3.0")
	hora = hora.Add(25 * time.Hour)
	cambia(t, &sePuedeAvisar, func() bool { return false })
	m.igual(dia(), "", "jugando")
	cambia(t, &sePuedeAvisar, func() bool { return true })
	m.igual(strings.HasPrefix(dia(), "TurboCUT y"), true, "después de jugar")

	// Sin internet se calla, y sin nada instalado se quita.
	m.sinRed.Store(true)
	hora = hora.Add(25 * time.Hour)
	m.igual(dia(), "", "sin internet")
	for id := range entradas() {
		m.reg.Borra(regKeyName(id))
	}
	dia()
	m.igual(m.reg.Texto(claveRun, valorRun), "", "sin herramientas")
}

func TestLlegada(t *testing.T) {
	for in, quiero := range map[string]Llegada{
		"--ver turbosend":   {Ver: "turbosend"},
		"--nuevas":          {Nuevas: true},
		"--ver":             {},
		"--ver ../../malo":  {},
		"otra cosa --nueva": {},
	} {
		if got := leeLlegada(strings.Fields(in)); got != quiero {
			t.Errorf("%q: %+v", in, got)
		}
	}
}

func TestTextoAviso(t *testing.T) {
	for n, quiero := range map[int]string{1: "A tiene versión nueva", 3: "A, B y C tienen versión nueva", 6: "Hay versiones nuevas de seis herramientas"} {
		if got := textoAviso(strings.Split("ABCDEFGH", "")[:n]); got != quiero {
			t.Errorf("%d: %s", n, got)
		}
	}
}

// ---------- mis Turbo ----------

func TestLlevarMisTurbo(t *testing.T) {
	m := nuevoMundo(t)
	for _, id := range []string{"turbosend", "turbovault", "turbocam", "turbodl"} {
		m.instala(id)
	}
	casaVieja := casa()
	m.escribe("Roaming/EnviadorV2/settings.json", `{"port":47831,"tunnelToken":"SECRETO","recvDir":`+comoJSON(casaVieja+`\Downloads`)+`,"grande":12345678901234567}`)
	m.escribe("Roaming/EnviadorV2/rooms/abc.json", `{"id":"abc"}`)
	m.escribe("Roaming/EnviadorV2/control.json", `{"clave":"SECRETO"}`)
	m.escribe("Roaming/TurboVAULT/boveda.tvault", "CIFRADA")
	m.escribe("Roaming/TurboVAULT/ajustes.json", `{"sessionMin":15,"maxRev":99,"backups":[{"path":"D:\\"}]}`)
	m.escribe("Roaming/TurboCAM/settings.json", `{"port":1,"token":"SECRETO","cfToken":"SECRETO"}`)
	m.escribe("Roaming/TurboCAM/key.pem", "SECRETO")
	m.escribe("Roaming/Turbo/aspecto.json", `{"todas":{"colores":{"--acento":"#ff0000"}}}`)

	v := m.app.PackInfo()
	if len(v.Herramientas) != 4 || !v.Aspecto {
		t.Fatalf("%+v", v)
	}
	for _, h := range v.Herramientas {
		for _, p := range h.Piezas {
			if p.Delicada != (p.ID == "chats" || p.ID == "boveda") {
				t.Errorf("%s %s: delicada %v", h.ID, p.ID, p.Delicada)
			}
		}
		if h.ID == "turbodl" && (!h.Navegador || len(h.Piezas) != 0) {
			t.Errorf("%+v", h)
		}
	}
	archivo := filepath.Join(m.base, "mis.turbo")
	// Sin marcar lo delicado, no va; y las claves no van nunca.
	normal := eleccion{Herramientas: map[string][]string{"turbosend": {"ajustes"}, "turbovault": {"ajustes"}, "turbocam": {"ajustes"}, "turbodl": {}}, Aspecto: true}
	if err := haceMaleta(archivo, normal); err != nil {
		t.Fatal(err)
	}
	dentro := func() string {
		z, err := zip.OpenReader(archivo)
		if err != nil {
			t.Fatal(err)
		}
		defer z.Close()
		todo := ""
		for _, f := range z.File {
			b, _ := lee(f)
			todo += f.Name + "\n" + string(b) + "\n"
		}
		return todo
	}
	if s := dentro(); strings.Contains(s, "SECRETO") || strings.Contains(s, "CIFRADA") || strings.Contains(s, "rooms") || strings.Contains(s, "maxRev") || !strings.Contains(s, "47831") || !strings.Contains(s, "12345678901234567") {
		t.Errorf("lo que lleva:\n%s", s)
	}
	completo := normal
	completo.Herramientas = map[string][]string{"turbosend": {"ajustes", "chats"}, "turbovault": {"ajustes", "boveda"}, "turbocam": {"ajustes"}, "turbodl": {}}
	if err := haceMaleta(archivo, completo); err != nil {
		t.Fatal(err)
	}
	if s := dentro(); strings.Contains(s, "SECRETO") || !strings.Contains(s, "CIFRADA") || !strings.Contains(s, "rooms/abc.json") {
		t.Errorf("lo que lleva marcándolo:\n%s", s)
	}

	// ---------- en el otro PC, sin nada ----------
	b, _ := os.ReadFile(archivo)
	otro := nuevoMundo(t)
	archivo = filepath.Join(otro.base, "mis.turbo")
	os.WriteFile(archivo, b, 0o644)
	v, err := otro.app.abreMaleta(archivo)
	if err != nil || len(v.Herramientas) != 4 || v.Herramientas[0].Puesta {
		t.Fatalf("%+v %v", v, err)
	}
	if r, err := otro.app.PackBring(completo); err != nil || len(r) != 0 {
		t.Errorf("%+v %v", r, err)
	}
	lee := func(ruta string) string {
		b, _ := os.ReadFile(filepath.Join(otro.base, filepath.FromSlash(ruta)))
		return string(b)
	}
	if s := lee("Roaming/EnviadorV2/settings.json"); !strings.Contains(s, comoJSON(casa()+`\Downloads`)) || !strings.Contains(s, "12345678901234567") {
		t.Errorf("no cambia la carpeta del usuario: %s", s)
	}
	otro.igual(lee("Roaming/TurboVAULT/boveda.tvault"), "CIFRADA", "la bóveda, tal cual")
	if !strings.Contains(lee("Roaming/Turbo/aspecto.json"), "#ff0000") {
		t.Error("no trae los colores")
	}

	// ---------- y en uno que ya tiene lo suyo ----------
	otro.instala("turbosend")
	otro.instala("turbovault")
	otro.escribe("Roaming/TurboVAULT/boveda.tvault", "LA MÍA")
	otro.escribe("Roaming/EnviadorV2/settings.json", `{"port":5}`)
	v, _ = otro.app.abreMaleta(archivo)
	for _, h := range v.Herramientas {
		for _, p := range h.Piezas {
			if !p.Hay {
				t.Errorf("no avisa de que ya hay %s en %s", p.ID, h.ID)
			}
		}
	}
	r, err := otro.app.PackBring(completo)
	if err != nil {
		t.Fatal(err)
	}
	otro.igual(lee("Roaming/TurboVAULT/boveda.tvault"), "LA MÍA", "la bóveda de aquí no se toca")
	traidas, _ := filepath.Glob(filepath.Join(otro.base, "Roaming", "TurboVAULT", "traida-*.tvault"))
	copias, _ := filepath.Glob(filepath.Join(carpetaCopias(), "TurboSEND antes de traer *", "settings.json"))
	if len(traidas) != 1 || len(copias) != 1 || len(r) < 2 {
		t.Fatalf("traídas %v, copias %v, dice %+v", traidas, copias, r)
	}
	if c, _ := os.ReadFile(copias[0]); string(c) != `{"port":5}` {
		t.Errorf("la copia no es lo que había: %s", c)
	}
	// Con la herramienta en marcha no se tocan: los volvería a guardar encima.
	otro.escribe("Roaming/EnviadorV2/settings.json", `{"port":6}`)
	cambia(t, &hayProceso, func(string) bool { return true })
	otro.app.abreMaleta(archivo)
	r, _ = otro.app.PackBring(eleccion{Herramientas: map[string][]string{"turbosend": {"ajustes"}}})
	if len(r) != 1 || !r[0].Mal || lee("Roaming/EnviadorV2/settings.json") != `{"port":6}` {
		t.Errorf("en marcha: %+v", r)
	}
}

// Lo que solo vale en este PC sigue aunque se traigan otros ajustes, y los chats se juntan.
func TestTraerNoPierdeLoDeAqui(t *testing.T) {
	m := nuevoMundo(t)
	m.man.Tools = append(m.man.Tools, Tool{ID: "turboblock", Name: "TurboBLOCK", Kind: "setup", Asset: m.asset("TurboBLOCK", "1.0.0"), Dir: "turboblock"})
	for _, id := range []string{"turbosend", "turbovault", "turboblock"} {
		m.instala(id)
	}
	m.escribe("Roaming/TurboVAULT/ajustes.json", `{"sessionMin":15,"backups":[{"path":"E:\\"}],"maxRev":3}`)
	m.escribe("Roaming/EnviadorV2/bundles.json", `[{"id":"a","name":"suyo"},{"id":"c","name":"de los dos"}]`)
	m.escribe("Roaming/EnviadorV2/accesos.json", `{"secreto":"SUYO","chats":{"uno":{"clave":{"llave":"x"}}}}`)
	m.escribe("Roaming/EnviadorV2/entregas.json", `{"a":"pepe"}`)
	m.escribe("Roaming/EnviadorV2/rooms/uno.json", `{"id":"uno","updated":5,"messages":[{"id":"1","time":1},{"id":"3","time":3}],"in":[{"id":"x","files":[{"have":"AA"}]}]}`)
	m.escribe("Roaming/EnviadorV2/rooms/dos.json", `{"id":"dos"}`)
	m.escribe("Local/TurboBLOCK/copias/turboblock-20260101-000000.json", `{"v":1}`)
	archivo := filepath.Join(m.base, "mis.turbo")
	todo := eleccion{Herramientas: map[string][]string{"turbosend": {"chats"}, "turbovault": {"ajustes"}, "turboblock": {"copias"}}}
	if err := haceMaleta(archivo, todo); err != nil {
		t.Fatal(err)
	}
	if b, _ := os.ReadFile(archivo); len(b) == 0 {
		t.Fatal("vacío")
	}

	m.escribe("Roaming/TurboVAULT/ajustes.json", `{"sessionMin":5,"backups":[{"path":"D:\\"}],"maxRev":99}`)
	m.escribe("Roaming/EnviadorV2/bundles.json", `[{"id":"b","name":"mío"},{"id":"c","name":"de aquí"}]`)
	m.escribe("Roaming/EnviadorV2/accesos.json", `{"secreto":"MIO","chats":{"tres":{"hasta":7}}}`)
	m.escribe("Roaming/EnviadorV2/entregas.json", `{"b":"ana"}`)
	m.escribe("Roaming/EnviadorV2/rooms/uno.json", `{"id":"uno","updated":2,"messages":[{"id":"1","time":1},{"id":"2","time":2}],"in":[{"id":"x","files":[{"have":"BB"}]}]}`)
	os.Remove(filepath.Join(m.base, "Roaming", "EnviadorV2", "rooms", "dos.json"))
	m.escribe("Local/TurboBLOCK/copias/turboblock-20260202-000000.json", `{"v":2}`)
	v, err := m.app.abreMaleta(archivo)
	if err != nil {
		t.Fatal(err)
	}
	for _, h := range v.Herramientas {
		for _, p := range h.Piezas {
			if !p.Hay || p.Suma != (h.ID != "turbovault") {
				t.Errorf("%s: %+v", h.ID, p)
			}
		}
	}
	r, err := m.app.PackBring(todo)
	for _, x := range r {
		if x.Mal {
			t.Errorf("%+v", x)
		}
	}
	if err != nil {
		t.Fatal(err)
	}
	sale := func(ruta, quiero string) {
		t.Helper()
		b, _ := os.ReadFile(filepath.Join(m.base, filepath.FromSlash(ruta)))
		var c bytes.Buffer
		json.Compact(&c, b)
		m.igual(c.String(), quiero, ruta)
	}
	sale("Roaming/TurboVAULT/ajustes.json", `{"backups":[{"path":"D:\\"}],"maxRev":99,"sessionMin":15}`)
	sale("Roaming/EnviadorV2/bundles.json", `[{"id":"b","name":"mío"},{"id":"c","name":"de aquí"},{"id":"a","name":"suyo"}]`)
	sale("Roaming/EnviadorV2/accesos.json", `{"chats":{"tres":{"hasta":7},"uno":{"clave":{"llave":"x"}}},"secreto":"MIO"}`)
	sale("Roaming/EnviadorV2/entregas.json", `{"a":"pepe","b":"ana"}`)
	sale("Roaming/EnviadorV2/rooms/uno.json", `{"id":"uno","in":[{"files":[{"have":"BB"}],"id":"x"}],"messages":[{"id":"1","time":1},{"id":"2","time":2},{"id":"3","time":3}],"updated":5}`)
	sale("Roaming/EnviadorV2/rooms/dos.json", `{"id":"dos"}`)
	sale("Local/TurboBLOCK/copias/turboblock-20260101-000000.json", `{"v":1}`)
	sale("Local/TurboBLOCK/copias/turboblock-20260202-000000.json", `{"v":2}`)
	if c, _ := filepath.Glob(filepath.Join(carpetaCopias(), "TurboSEND antes de traer *", "accesos.json")); len(c) != 1 {
		t.Errorf("no guarda copia: %v", c)
	}

	// Si lo de aquí no se puede leer, no se pisa.
	mio := filepath.Join(m.base, "Roaming", "TurboVAULT", "ajustes.json")
	os.Remove(mio)
	os.MkdirAll(filepath.Join(mio, "x"), 0o755)
	m.app.abreMaleta(archivo)
	if r, _ = m.app.PackBring(eleccion{Herramientas: map[string][]string{"turbovault": {"ajustes"}}}); len(r) != 1 || !r[0].Mal {
		t.Errorf("%+v", r)
	}
}

// Lo que no se podría volver a abrir no se da por guardado.
func TestDemasiadoParaUnArchivo(t *testing.T) {
	m := nuevoMundo(t)
	m.instala("turbocut")
	m.escribe("Roaming/TurboCUT/ajustes.json", `{"x":"`+strings.Repeat("a", 2000)+`"}`)
	cambia(t, &topeArchivo, 1000)
	archivo := filepath.Join(m.base, "mis.turbo")
	err := haceMaleta(archivo, eleccion{Herramientas: map[string][]string{"turbocut": {"ajustes"}}})
	if err == nil || !strings.Contains(err.Error(), "demasiado") || existe(archivo) {
		t.Errorf("%v", err)
	}
}

func comoJSON(s string) string { b, _ := json.Marshal(s); return string(b) }

func TestArchivosQueNoSonMisTurbo(t *testing.T) {
	m := nuevoMundo(t)
	hace := func(archivos map[string]string) string {
		p := filepath.Join(m.base, "x.turbo")
		f, _ := os.Create(p)
		z := zip.NewWriter(f)
		for n, s := range archivos {
			w, _ := z.Create(n)
			w.Write([]byte(s))
		}
		z.Close()
		f.Close()
		return p
	}
	if _, err := m.app.abreMaleta(m.escribe("foto.turbo", "no soy un zip")); err == nil {
		t.Error("vale cualquier cosa")
	}
	if _, err := m.app.abreMaleta(hace(map[string]string{"hola.txt": "x"})); err == nil {
		t.Error("vale un zip cualquiera")
	}
	if _, err := m.app.abreMaleta(hace(map[string]string{indiceMaleta: `{"formato":99}`})); err == nil || !strings.Contains(err.Error(), "más nuevo") {
		t.Errorf("de una versión futura: %v", err)
	}
	// Nombres con trampa: no salen de la carpeta de cada herramienta ni entran otros archivos.
	p := hace(map[string]string{
		indiceMaleta:                            `{"formato":1,"herramientas":[{"id":"turbocut","nombre":"TurboCUT"},{"id":"nadie","nombre":"Nadie"},{"id":"turbosend","nombre":"TurboSEND"}]}`,
		"turbocut/ajustes/../../../malo.json":   "{}",
		"turbocut/ajustes/ajustes.json":         `{"history":true}`,
		"turbocut/ajustes/otro.json":            "{}",
		"turbosend/chats/rooms/../../x.json":    "{}",
		`turbosend/chats/rooms/..\..\y.json`:    "{}",
		"nadie/ajustes/ajustes.json":            "{}",
		"turbosend/ajustes/C:settings.json":     "{}",
		"turbosend/chats/rooms/sub/dentro.json": "{}",
	})
	v, err := m.app.abreMaleta(p)
	if err != nil || len(v.Herramientas) != 2 || len(v.Herramientas[1].Piezas) != 0 {
		t.Fatalf("%+v %v", v, err)
	}
	m.app.PackBring(eleccion{Herramientas: map[string][]string{"turbocut": {"ajustes"}, "turbosend": {"ajustes", "chats"}, "nadie": {"ajustes"}}})
	n := 0
	filepath.WalkDir(m.base, func(p string, d os.DirEntry, _ error) error {
		if !d.IsDir() && strings.HasSuffix(p, ".json") {
			n++
		}
		return nil
	})
	if n != 1 || !existe(filepath.Join(m.base, "Roaming", "TurboCUT", "ajustes.json")) {
		t.Errorf("ha escrito %d archivos", n)
	}
}
