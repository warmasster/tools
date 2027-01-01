package main

import (
	"context"
	"errors"
	"strings"
	"time"
)

// Mover y comprimir tardan: van de uno en uno, dicen por dónde van y se pueden cancelar.

type WorkProgress struct {
	Phase   string  `json:"phase"` // "copiando", "quitando", "mirando", "comprimiendo", "descomprimiendo"
	Name    string  `json:"name"`
	Done    int64   `json:"done"` // bytes
	Total   int64   `json:"total"`
	Files   int     `json:"files"`
	Of      int     `json:"of"`
	Seconds float64 `json:"seconds"`
}

func (a *App) startWork() (context.Context, func(), error) {
	a.workMu.Lock()
	defer a.workMu.Unlock()
	if a.workDone != nil {
		return nil, nil, errors.New("Ya hay algo en marcha: espera a que acabe o cancélalo")
	}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	a.workCancel, a.workDone = cancel, done
	return ctx, func() {
		a.workMu.Lock()
		a.workCancel, a.workDone = nil, nil
		a.workMu.Unlock()
		cancel()
		close(done)
	}, nil
}

// CancelWork corta lo que esté en marcha (mover o comprimir).
func (a *App) CancelWork() {
	a.workMu.Lock()
	if a.workCancel != nil {
		a.workCancel()
	}
	a.workMu.Unlock()
}

// shutdown: al cerrar la ventana con algo a medias se cancela y se espera a que recoja.
func (a *App) shutdown(context.Context) {
	a.workMu.Lock()
	cancel, done := a.workCancel, a.workDone
	a.workMu.Unlock()
	if cancel == nil {
		return
	}
	cancel()
	select {
	case <-done:
	case <-time.After(8 * time.Second):
	}
}

// ---------- qué se puede hacer con cada cosa ----------

// Los discos a los que se puede mover (las pruebas ponen otros).
var moveDrives = drivesWith

// inside dice si p es dir o está dentro (los dos en minúsculas y sin barra al final).
func inside(p, dir string) bool {
	return dir != "" && (p == dir || strings.HasPrefix(p, dir+`\`))
}

// systemPlace dice si una ruta es de Windows, o la lleva dentro.
func systemPlace(path string) bool {
	p := strings.ToLower(strings.TrimRight(path, `\`))
	if len(p) <= 2 {
		return true
	}
	win := env("SystemRoot")
	if win == "" {
		win = `c:\windows`
	}
	if inside(p, win) || inside(win, p) {
		return true
	}
	parts := strings.Split(p, `\`)
	if len(parts) > 1 {
		switch parts[1] { // en la raíz de cualquier disco
		case "windows", "$recycle.bin", "system volume information", "recovery", "boot", "$winreagent", "$windows.~bt", "$windows.~ws", "efi":
			return true
		}
	}
	return false
}

// stays dice por qué algo no se puede llevar a otro disco («» si se puede).
func (a *App) stays(t *Tree, id int32) string {
	path := t.pathOf(id)
	p := strings.ToLower(strings.TrimRight(path, `\`))
	if systemPlace(path) || t.Nodes[id].Flags&(fSystem|fHidden) == fSystem|fHidden {
		return "Es de Windows: si se mueve, deja de funcionar"
	}
	home := env("USERPROFILE")
	for _, d := range []string{env("ProgramFiles"), env("ProgramFiles(x86)"), env("ProgramData"), env("APPDATA"), env("LOCALAPPDATA"), parentOf(env("APPDATA"))} {
		if inside(p, d) {
			return "Es de un programa instalado: si se mueve, deja de funcionar"
		}
		if inside(d, p) {
			return "Dentro están tus programas y su configuración: si se mueve, dejan de funcionar"
		}
	}
	if inside(home, p) {
		return "Es tu carpeta de usuario: Windows la necesita donde está"
	}
	for _, f := range yourFolders() {
		if y := strings.ToLower(f.Path); p == y || inside(y, p) {
			return "Windows busca ahí tu carpeta «" + f.Name + "». Para cambiarla de disco: botón derecho sobre ella en el Explorador → Propiedades → Ubicación"
		}
	}
	for _, part := range strings.Split(p, `\`) {
		if part == "steamapps" || part == "steamlibrary" {
			return "Son juegos de Steam. Muévelos desde Steam: Propiedades del juego → Archivos instalados → Mover"
		}
		if gameDirs[part] || part == "windowsapps" {
			return "Son juegos instalados: muévelos desde el programa con el que los instalaste"
		}
	}
	for _, pr := range a.programDirs() {
		if inside(p, pr.dir) || inside(pr.dir, p) {
			return "Es de «" + pr.name + "», que está instalado: si se mueve, deja de funcionar"
		}
	}
	why := ""
	t.preorder(id, func(n int32) bool {
		f := t.Nodes[n].Flags
		switch {
		case why != "":
		case f&fLink != 0:
			why = "Dentro hay un enlace a otra carpeta: movido, dejaría de llevar a su sitio"
		case f&fCloud != 0:
			why = "Hay archivos que solo están en la nube: descárgalos antes"
		case f&fDenied != 0:
			why = "Hay carpetas que no se han podido abrir"
		case f&fDir != 0:
			if nm := strings.ToLower(t.name(n)); n != id && (nm == "steamapps" || gameDirs[nm]) {
				why = "Dentro hay juegos instalados: muévelos desde el programa con el que los instalaste"
			}
		}
		return why == ""
	})
	return why
}

type MenuInfo struct {
	Disks    bool   `json:"disks"` // hay otro disco al que mover
	Move     bool   `json:"move"`
	Compress bool   `json:"compress"`
	Know     string `json:"know"`
}

// MenuFor dice qué se puede hacer con lo elegido: lo que no se puede no sale en el menú.
func (a *App) MenuFor(ids []int32) (*MenuInfo, error) {
	a.programDirs() // la primera vez se lee la lista de programas: antes de coger el análisis
	a.mu.RLock()
	defer a.mu.RUnlock()
	if a.tree == nil {
		return nil, errNoScan
	}
	t, in := a.tree, &MenuInfo{Disks: len(a.otherDrives(a.tree.RootPath, false)) > 0}
	ids = a.topmost(ids)
	if len(ids) == 0 {
		return in, nil
	}
	in.Move = in.Disks
	for _, id := range ids {
		if !in.Move {
			break
		}
		in.Move = a.stays(t, id) == ""
	}
	if len(ids) == 1 {
		n := &t.Nodes[ids[0]]
		path := t.pathOf(ids[0])
		in.Know = newKnownFinder().of(strings.ToLower(path), n.dir())
		in.Compress = n.dir() && n.Flags&fLink == 0 && n.Size > 0 && !systemPlace(path) && canCompress(path)
	}
	return in, nil
}

// otherDrives son los discos que no son el de esa ruta.
func (a *App) otherDrives(path string, data bool) []Drive {
	out := []Drive{}
	for _, d := range moveDrives(data) {
		if !sameVolume(d.Path, path) {
			out = append(out, d)
		}
	}
	return out
}

var sameVolume = func(a, b string) bool { return strings.EqualFold(volumeOf(a), volumeOf(b)) }
