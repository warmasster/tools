package events

import (
	"encoding/json"
	"strings"
	"testing"
	"time"
)

// Lee los registros de este equipo (solo lee).
func TestCollect(t *testing.T) {
	r := Collect(Options{Days: 60, IntelRaptor: true})
	b, _ := json.MarshalIndent(r, "", "  ")
	t.Logf("%s", b)
}

func TestClassify(t *testing.T) {
	if title, _, _, _ := classifyCrash("game.exe", "nvwgf2umx.dll", "0xc0000005"); title != "Fallo en el driver de la gráfica" {
		t.Fatal(title)
	}
	if title, _, _, _ := classifyCrash("game.exe", "DiscordHook64.dll", "0xc0000005"); title != "Lo ha tirado un overlay" {
		t.Fatal(title)
	}
	if _, _, _, unst := classifyCrash("game.exe", "game.exe", "0xc000001d"); !unst {
		t.Fatal("instrucción ilegal debería ser inestabilidad")
	}
	if parseBugcheck("0x00000116 (0xffff, 0x0)") != 0x116 {
		t.Fatal("bugcheck")
	}
	if gameLabel("The Perfect Tower II.exe", `C:\Program Files (x86)\Steam\steamapps\common\The Perfect Tower II\The Perfect Tower II.exe`) != "The Perfect Tower II" {
		t.Fatal("nombre")
	}
}

// Un PC sano no tiene ni un aviso: la ventana tiene que recibir una lista vacía, no null.
func TestHealthyPCHasAnEmptyList(t *testing.T) {
	b, err := json.Marshal(analyze(Options{Days: 60}, nil))
	if err != nil || !strings.Contains(string(b), `"incidents":[]`) {
		t.Errorf("a la ventana le llega %s (%v)", b, err)
	}
}

// Un mismo error que se repite se cuenta en su línea aunque entre medias salgan otros avisos,
// y los de la conexión PCIe (inofensivos) no se suman a los del procesador.
func TestRepeatedHardwareErrors(t *testing.T) {
	day := time.Now().Add(-48 * time.Hour).Truncate(24 * time.Hour)
	var all []Event
	at := func(min int, provider string, id int, data ...Data) {
		all = append(all, Event{Provider: provider, ID: id, Time: day.Add(time.Duration(min) * time.Minute), Data: data})
	}
	whea := "Microsoft-Windows-WHEA-Logger"
	at(0, whea, 17)
	for i := 1; i < 40; i++ { // en medio, bastantes avisos más: la lista crece
		at(i*10, "Application Error", 1000, Data{Value: "juego.exe"}, Data{Name: "AppPath", Value: `C:\\Steam\\steamapps\\common\\Juego\\juego.exe`})
		at(i*10+1, whea, 17)
		at(i*10+2, whea, 19)
	}
	rep := analyze(Options{Days: 60}, all)
	n := map[string]int{}
	for _, in := range rep.Incidents {
		if in.Kind == "hw" {
			n[in.Level] = in.Count
		}
	}
	if n["info"] != 40 || rep.PCIe != 40 || rep.HWErrors != 39 {
		t.Errorf("por líneas %v, PCIe %d y procesador %d; tenían que ser 40, 40 y 39", n, rep.PCIe, rep.HWErrors)
	}
}
