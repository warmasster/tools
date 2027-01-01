package main

// Avisar de versiones nuevas sin abrir TurboSETUP. Si se ha dicho que sí, Windows lanza
// «TurboSETUP.exe --avisos» al encender el PC: mira como mucho una vez al día, enseña un
// aviso si hay algo nuevo y se cierra. No se queda nada abierto.

import (
	"context"
	"errors"
	"os"
	"sort"
	"strings"
	"time"
)

const (
	valorRun = "TurboSETUP"
	// Donde Windows apunta lo que se apaga en el Administrador de tareas › Inicio.
	claveRunAprobado = `Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run`
	argAvisos        = "--avisos"
	argNuevas        = "--nuevas"
	argVer           = "--ver"
	vecesPorVersion  = 2 // si la primera vez no se vio, se repite otro día y ya está
)

func ordenAvisos() string { return `"` + setupPath() + `" ` + argAvisos }

// avisosPuestos: se ha pedido y Windows lo va a lanzar.
func avisosPuestos() bool {
	return strings.EqualFold(reg.Texto(claveRun, valorRun), ordenAvisos()) && !apagadoEnWindows()
}

// apagadoEnWindows: se ha quitado desde el Administrador de tareas. Se respeta.
func apagadoEnWindows() bool {
	b := reg.Bytes(claveRunAprobado, valorRun)
	return len(b) > 0 && b[0]&1 == 1
}

func ponAvisos(si bool) error {
	if !si {
		quitaAvisos()
		return nil
	}
	if !quedaAlguna() {
		return errors.New("Instala antes alguna herramienta: no hay nada de lo que avisar.")
	}
	// Lo que se lanza es la copia instalada, y tiene que ser una que sepa avisar.
	ensureSetupCopy()
	if _, err := os.Stat(setupPath()); err != nil || newer(version, installedSetupVersion()) {
		return errors.New("No se ha podido dejar TurboSETUP preparado para avisar. Cierra otros TurboSETUP que tengas abiertos y vuelve a intentarlo.")
	}
	reg.Quita(claveRunAprobado, valorRun) // se acaba de pedir a mano: ya no está apagado
	if err := reg.Pon(claveRun, valorRun, ordenAvisos()); err != nil {
		return claro(err, "Windows no ha dejado ponerlo al encender el PC. Puede ser el antivirus.")
	}
	return nil
}

func quitaAvisos() {
	reg.Quita(claveRun, valorRun)
	reg.Quita(claveRunAprobado, valorRun)
}

// Se cambian en las pruebas.
var (
	enseñaGlobo     = globo       // true si se ha pulsado
	sePuedeAvisar   = sinMolestar // false: hay un juego o una presentación a pantalla completa
	esperaAlEntrar  = 90 * time.Second
	esperaReintento = 5 * time.Minute
	ahora           = time.Now
)

// cliAvisos es «TurboSETUP.exe --avisos».
func cliAvisos() int {
	if !quedaAlguna() {
		quitaAvisos()
		return 0
	}
	hoy := ahora()
	if p := leePrefs(); p.Mirado > 0 && hoy.Unix()-p.Mirado < 20*3600 && p.Mirado <= hoy.Unix() {
		return 0 // ya se ha mirado hoy
	}
	time.Sleep(esperaAlEntrar) // que Windows acabe de arrancar y haya internet
	var m *Manifest
	for i := 0; ; i++ {
		var err error
		if m, err = fetchManifest(context.Background()); err == nil {
			break
		}
		if i == 3 {
			return 0 // sin internet: otro día será
		}
		time.Sleep(esperaReintento)
	}
	guardaCatalogo(m, ahora())
	nombres, claves := porAvisar(buildView(m, nil), leePrefs().Avisado)
	if len(nombres) == 0 {
		cambiaPrefs(func(p *preferencias) { p.Mirado = ahora().Unix() })
		return 0
	}
	for i := 0; !sePuedeAvisar(); i++ {
		if i == 12 {
			return 0 // una hora jugando: se deja para la próxima vez
		}
		time.Sleep(esperaReintento)
	}
	pulsado := enseñaGlobo(textoAviso(nombres), "Pulsa aquí para ver qué traen y actualizar.")
	cambiaPrefs(func(p *preferencias) {
		p.Mirado = ahora().Unix()
		antes := p.Avisado
		p.Avisado = map[string]int{} // las versiones de antes ya no hacen falta
		for _, c := range claves {
			p.Avisado[c] = antes[c] + 1
			if pulsado {
				p.Avisado[c] = vecesPorVersion
			}
		}
	})
	if pulsado {
		if self, err := os.Executable(); err == nil {
			lanza(self, argNuevas)
		}
	}
	return 0
}

// porAvisar: las que tienen versión nueva, si de alguna no se ha avisado ya bastante.
func porAvisar(v *CatalogView, avisado map[string]int) (nombres, claves []string) {
	alguna := false
	for _, t := range v.Tools {
		if !t.Update {
			continue
		}
		c := t.ID + " " + t.Version
		nombres, claves = append(nombres, t.Name), append(claves, c)
		alguna = alguna || avisado[c] < vecesPorVersion
	}
	if !alguna {
		return nil, nil
	}
	sort.Strings(nombres)
	return nombres, claves
}

func textoAviso(nombres []string) string {
	switch len(nombres) {
	case 1:
		return nombres[0] + " tiene versión nueva"
	case 2, 3, 4:
		return strings.Join(nombres[:len(nombres)-1], ", ") + " y " + nombres[len(nombres)-1] + " tienen versión nueva"
	}
	return "Hay versiones nuevas de " + numero(len(nombres)) + " herramientas"
}

func numero(n int) string {
	if s := []string{"cinco", "seis", "siete", "ocho", "nueve", "diez"}; n >= 5 && n-5 < len(s) {
		return s[n-5]
	}
	return "varias"
}
