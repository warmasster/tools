package main

// El menú, en un registro de usar y tirar (un archivo cargado solo para este proceso) y
// preguntándole a Windows qué enseñaría con él. Ni se toca el de verdad ni sale nada en pantalla.

import (
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"syscall"
	"testing"
	"unsafe"

	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"

	"turbomenu/internal/win11menu"
)

const exePrueba = `C:\Prueba\TurboMENU.exe`

// registroDePrueba pone raizMenu en un registro propio y vacío.
func registroDePrueba(t *testing.T) {
	t.Helper()
	d := t.TempDir()
	t.Setenv("LOCALAPPDATA", d)
	p, _ := windows.UTF16PtrFromString(filepath.Join(d, "registro.dat"))
	var k registry.Key
	r, _, _ := windows.NewLazySystemDLL("advapi32.dll").NewProc("RegLoadAppKeyW").Call(
		uintptr(unsafe.Pointer(p)), uintptr(unsafe.Pointer(&k)), registry.ALL_ACCESS, 1, 0)
	if r != 0 {
		t.Fatalf("RegLoadAppKey: %v", syscall.Errno(r))
	}
	raizMenu, raizTurbo = k, k
	t.Cleanup(func() { k.Close(); raizMenu, raizTurbo = registry.CURRENT_USER, registry.CURRENT_USER })
}

// ponTurboSEND hace como si TurboSEND estuviera instalado, en el registro de la prueba.
func ponTurboSEND(t *testing.T) {
	t.Helper()
	k, _, err := registry.CreateKey(raizTurbo, `Software\Microsoft\Windows\CurrentVersion\Uninstall\Turbo.turbosend`, registry.SET_VALUE)
	if err != nil {
		t.Fatal(err)
	}
	defer k.Close()
	k.SetStringValue("DisplayIcon", escribe(t, filepath.Join(t.TempDir(), "TurboSEND.exe"), []byte("x")))
	k.SetStringValue("DisplayVersion", "2.3.0")
}

// menuDePrueba deja menu.json como lo habría dejado el usuario.
func menuDePrueba(t *testing.T, p menuPrefs) {
	t.Helper()
	os.Remove(menuFile())
	if p.Orden != nil || p.Fuera != nil {
		if err := saveJSON(menuFile(), p); err != nil {
			t.Fatal(err)
		}
	}
	t.Cleanup(func() { os.Remove(menuFile()); os.Remove(menuFile() + ".bak") })
}

var (
	pSHParse    = shell32.NewProc("SHParseDisplayName")
	pSHBind     = shell32.NewProc("SHBindToParent")
	pSHContext  = shell32.NewProc("SHCreateDefaultContextMenu")
	pCreateMenu = user32.NewProc("CreatePopupMenu")
	pDelMenu    = user32.NewProc("DestroyMenu")
	pSubMenu    = user32.NewProc("GetSubMenu")
	pMenuCount  = user32.NewProc("GetMenuItemCount")
	pMenuText   = user32.NewProc("GetMenuStringW")
	pMenuState  = user32.NewProc("GetMenuState")
)

type comObj struct{ v *[32]uintptr }

func (o *comObj) call(i int, a ...uintptr) uintptr {
	r, _, _ := syscall.SyscallN(o.v[i], append([]uintptr{uintptr(unsafe.Pointer(o))}, a...)...)
	return r
}

// loQueEnseña Windows dentro de «Turbo» para un elemento. Las líneas salen como «—».
func loQueEnseña(t *testing.T, root, path string) []string {
	t.Helper()
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	if windows.CoInitializeEx(0, windows.COINIT_APARTMENTTHREADED) == nil {
		defer windows.CoUninitialize()
	}
	k, err := registry.OpenKey(raizMenu, classesKey+root, registry.READ)
	if err != nil {
		return nil
	}
	defer k.Close()
	p, _ := windows.UTF16PtrFromString(path)
	var pidl, child unsafe.Pointer
	if r, _, _ := pSHParse.Call(uintptr(unsafe.Pointer(p)), 0, uintptr(unsafe.Pointer(&pidl)), 0, 0); r != 0 {
		t.Fatalf("%s: 0x%08X", path, uint32(r))
	}
	iid := func(d uint32) *windows.GUID { return &windows.GUID{Data1: d, Data4: [8]byte{0xC0, 7: 0x46}} }
	var folder, menu, menu2 *comObj
	if r, _, _ := pSHBind.Call(uintptr(pidl), uintptr(unsafe.Pointer(iid(0x000214E6))), uintptr(unsafe.Pointer(&folder)), uintptr(unsafe.Pointer(&child))); r != 0 {
		t.Fatalf("SHBindToParent: 0x%08X", uint32(r))
	}
	defer folder.call(2)
	dcm := struct {
		hwnd  uintptr
		cb    uintptr
		pidl  unsafe.Pointer
		psf   *comObj
		cidl  uint32
		apidl *unsafe.Pointer
		assoc uintptr
		cKeys uint32
		aKeys *registry.Key
	}{psf: folder, cidl: 1, apidl: &child, cKeys: 1, aKeys: &k}
	if r, _, _ := pSHContext.Call(uintptr(unsafe.Pointer(&dcm)), uintptr(unsafe.Pointer(iid(0x000214E4))), uintptr(unsafe.Pointer(&menu))); r != 0 {
		t.Fatalf("SHCreateDefaultContextMenu: 0x%08X", uint32(r))
	}
	defer menu.call(2)
	h, _, _ := pCreateMenu.Call()
	defer pDelMenu.Call(h)
	menu.call(3, h, 0, 1, 0x7fff, 0) // QueryContextMenu, CMF_NORMAL
	if menu.call(0, uintptr(unsafe.Pointer(iid(0x000214F4))), uintptr(unsafe.Pointer(&menu2))) != 0 {
		t.Fatal("sin IContextMenu2")
	}
	defer menu2.call(2)
	n, _, _ := pMenuCount.Call(h)
	for i := uintptr(0); i < n; i++ {
		sub, _, _ := pSubMenu.Call(h, i)
		if sub == 0 || textoMenu(h, i) != "Turbo" {
			continue
		}
		menu2.call(6, 0x117, sub, i) // WM_INITMENUPOPUP: lo que hace el Explorador al desplegarlo
		out := []string{}
		m, _, _ := pMenuCount.Call(sub)
		for j := uintptr(0); j < m; j++ {
			out = append(out, textoMenu(sub, j))
		}
		return out
	}
	return nil
}

func textoMenu(h, i uintptr) string {
	if st, _, _ := pMenuState.Call(h, i, 0x400); st&0x800 != 0 && st&0x10 == 0 { // MF_SEPARATOR y no es un submenú
		return "—"
	}
	buf := make([]uint16, 200)
	pMenuText.Call(h, i, uintptr(unsafe.Pointer(&buf[0])), 200, 0x400)
	return windows.UTF16ToString(buf)
}

// loQueEnseñaElNuevo es lo mismo en el menú nuevo de Windows 11.
func loQueEnseñaElNuevo(s win11menu.Selection) []string {
	out := []string{}
	grupo := 0
	for _, c := range modernCommands(exePrueba) {
		if !c.Show(s) {
			continue
		}
		if g := c.Group(s); len(out) > 0 && g != grupo {
			out = append(out, "—")
		}
		grupo = c.Group(s)
		if c.TitleFor != nil {
			c.Title = c.TitleFor(s)
		}
		out = append(out, c.Title)
	}
	return out
}

func TestLosDosMenusEnseñanLoMismo(t *testing.T) {
	t.Run("con TurboSEND", func(t *testing.T) { losDosMenus(t, true) })
	t.Run("sin TurboSEND", func(t *testing.T) { losDosMenus(t, false) })
}

func losDosMenus(t *testing.T, send bool) {
	registroDePrueba(t)
	if send {
		ponTurboSEND(t)
	}
	if hay := detectDeps().TurboSEND != ""; hay != send {
		t.Fatalf("TurboSEND: %v", hay)
	}
	d := t.TempDir()
	rutas := map[string]string{}
	for _, n := range []string{"foto.jpg", "nota.txt", "peli.mp4", "hoja.xlsx", "escaneado.pdf", "sin extension"} {
		rutas[n] = escribe(t, filepath.Join(d, n), []byte("x"))
	}
	rutas["carpeta"] = d
	rutas["unidad"] = filepath.VolumeName(d) + `\`
	sinSend := func(ls ...string) []string {
		return slices.DeleteFunc(ls, func(s string) bool { return !send && s == "Enviar con TurboSEND" })
	}
	// «Enviar con TurboSEND» entre otros grupos los mezcla, y entonces no hay líneas. Sin él, van seguidos y sí.
	mezclado := func(con, sin []string) []string {
		if send {
			return con
		}
		return sin
	}
	casos := []struct {
		nombre string
		prefs  menuPrefs
		quiere map[string][]string
	}{
		{"de fábrica", menuPrefs{}, map[string][]string{
			"foto.jpg": sinSend("Reducir tamaño", "Convertir", "Copiar el texto", "—", "Enviar con TurboSEND", "Pasar al móvil", "—",
				"¿Es seguro?", "¿Qué lo bloquea?", "¿De dónde salió?", "—", "Cambiar nombres", "Nueva carpeta con esto"),
			"peli.mp4": sinSend("Reducir tamaño", "Convertir", "—", "Enviar con TurboSEND", "Pasar al móvil", "—",
				"¿Es seguro?", "¿Qué lo bloquea?", "¿De dónde salió?", "—", "Cambiar nombres", "Nueva carpeta con esto"),
			"nota.txt": sinSend("Reducir tamaño", "—", "Enviar con TurboSEND", "Pasar al móvil", "—",
				"¿Es seguro?", "¿Qué lo bloquea?", "¿De dónde salió?", "—", "Cambiar nombres", "Nueva carpeta con esto"),
			"carpeta": sinSend("Reducir tamaño", "—", "Enviar con TurboSEND", "Pasar al móvil", "—", "¿Qué lo bloquea?", "—",
				"Cambiar nombres", "Nueva carpeta con esto"),
			"unidad": {tituloUsando}, // la de la carpeta temporal no se expulsa
		}},
		{"a su manera", menuPrefs{Orden: []string{"qr", "text", "reduce", "send", "safe", "origin", "lock", "rename", "folder", "convert", "paste", "receive"}, Fuera: []string{"convert", "lock"}},
			map[string][]string{
				"foto.jpg": mezclado([]string{"Pasar al móvil", "Copiar el texto", "Reducir tamaño", "Enviar con TurboSEND", "¿Es seguro?", "¿De dónde salió?", "Cambiar nombres", "Nueva carpeta con esto"},
					[]string{"Pasar al móvil", "—", "Copiar el texto", "Reducir tamaño", "—", "¿Es seguro?", "¿De dónde salió?", "—", "Cambiar nombres", "Nueva carpeta con esto"}),
				"nota.txt": mezclado([]string{"Pasar al móvil", "Reducir tamaño", "Enviar con TurboSEND", "¿Es seguro?", "¿De dónde salió?", "Cambiar nombres", "Nueva carpeta con esto"},
					[]string{"Pasar al móvil", "—", "Reducir tamaño", "—", "¿Es seguro?", "¿De dónde salió?", "—", "Cambiar nombres", "Nueva carpeta con esto"}),
				"unidad":   nil,
			}},
		{"sin lo primero ni lo que hace de borde", menuPrefs{Orden: []string{}, Fuera: []string{"reduce", "qr", "send", "lock", "safe"}}, map[string][]string{
			"foto.jpg": {"Convertir", "Copiar el texto", "—", "¿De dónde salió?", "—", "Cambiar nombres", "Nueva carpeta con esto"},
			"nota.txt": {"¿De dónde salió?", "—", "Cambiar nombres", "Nueva carpeta con esto"},
		}},
	}
	for _, c := range casos {
		menuDePrueba(t, c.prefs)
		if err := registerMenu(exePrueba, false); err != nil {
			t.Fatal(err)
		}
		for n, p := range rutas {
			root := map[string]string{"carpeta": `Directory`, "unidad": `Drive`}[n]
			if root == "" {
				root = `*`
			}
			clasico := loQueEnseña(t, root, p)
			nuevo := loQueEnseñaElNuevo(win11menu.Selection{Paths: []string{p}, Dirs: []bool{root != `*`}})
			if !slices.Equal(clasico, nuevo) && len(clasico)+len(nuevo) > 0 {
				t.Errorf("%s, %s:\n  clásico %q\n  nuevo   %q", c.nombre, n, clasico, nuevo)
			}
			if q, ok := c.quiere[n]; ok && !slices.Equal(clasico, q) && len(clasico)+len(q) > 0 {
				t.Errorf("%s, %s:\n  sale   %q\n  quiero %q", c.nombre, n, clasico, q)
			}
		}
	}
}

func TestMenuNuevoConVarios(t *testing.T) {
	menuDePrueba(t, menuPrefs{})
	sel := func(dirs []bool, ps ...string) []string {
		return loQueEnseñaElNuevo(win11menu.Selection{Paths: ps, Dirs: dirs})
	}
	if l := sel([]bool{false, false}, `C:\a.jpg`, `C:\b.txt`); slices.Contains(l, "Convertir") || slices.Contains(l, "Copiar el texto") || !slices.Contains(l, "¿Es seguro?") {
		t.Errorf("una foto y un texto: %q", l)
	}
	if l := sel([]bool{false, true}, `C:\a.jpg`, `C:\b`); slices.Contains(l, "¿Es seguro?") || !slices.Contains(l, "Cambiar nombres") {
		t.Errorf("una foto y una carpeta: %q", l)
	}
	if l := loQueEnseñaElNuevo(win11menu.Selection{Paths: []string{`C:\b`}, Dirs: []bool{true}, Background: true}); !slices.Equal(l, []string{"Pegar como archivo", "Recibir del móvil"}) {
		t.Errorf("en el hueco de una carpeta: %q", l)
	}
}

func verbosDe(t *testing.T, root string) []string {
	t.Helper()
	k, err := registry.OpenKey(raizMenu, classesKey+root+`\shell\`+verbName+`\shell`, registry.ENUMERATE_SUB_KEYS)
	if err != nil {
		return nil
	}
	defer k.Close()
	names, _ := k.ReadSubKeyNames(-1)
	return names
}

func TestMenuAlActualizar(t *testing.T) {
	registroDePrueba(t)
	menuDePrueba(t, menuPrefs{})
	if menuInstalled(exePrueba) {
		t.Fatal("dice que está puesto en un registro vacío")
	}
	if menuAlDia(exePrueba, menuQueToca(false)) {
		t.Fatal("un registro vacío no puede estar al día")
	}
	// El que escribía la versión anterior: otros números y sin sello.
	for _, v := range []string{`*|01reduce`, `*|02convert`, `*|09folder`, `Directory|01reduce`, `Drive|01lock`} {
		root, id, _ := strings.Cut(v, "|")
		k, _, err := registry.CreateKey(raizMenu, classesKey+root+`\shell\`+verbName+`\shell\`+id+`\command`, registry.ALL_ACCESS)
		if err != nil {
			t.Fatal(err)
		}
		k.SetStringValue("", `"`+exePrueba+`" `+id[2:]+` "%1"`)
		k.Close()
	}
	if !menuInstalled(exePrueba) || menuInstalled(`C:\Otro\TurboMENU.exe`) {
		t.Fatal("no reconoce el menú de la versión anterior")
	}
	if menuAlDia(exePrueba, menuQueToca(false)) {
		t.Fatal("el de la versión anterior no está al día")
	}
	if err := registerMenu(exePrueba, false); err != nil {
		t.Fatal(err)
	}
	if !menuAlDia(exePrueba, menuQueToca(false)) {
		t.Error("recién escrito tiene que estar al día")
	}
	if v := verbosDe(t, `*`); slices.Contains(v, "02convert") && slices.Contains(v, "09folder") && len(v) < 8 {
		t.Errorf("quedan restos del anterior: %q", v)
	}
	// Otro orden, otra lista: ya no vale.
	menuDePrueba(t, menuPrefs{Fuera: []string{"qr"}})
	if menuAlDia(exePrueba, menuQueToca(false)) {
		t.Error("no se entera de que ha cambiado «Tu menú»")
	}
	// Con el menú nuevo de Windows 11, el clásico se queda solo en las unidades.
	if err := registerMenu(exePrueba, true); err != nil {
		t.Fatal(err)
	}
	for _, s := range sitiosClasico {
		if v := verbosDe(t, s.root); (len(v) > 0) != (s.root == `Drive`) {
			t.Errorf("con el menú nuevo, en %s queda %q", s.root, v)
		}
	}
	if !menuAlDia(exePrueba, menuQueToca(true)) || !menuInstalled(exePrueba) {
		t.Error("con el menú nuevo también tiene que contar como puesto y al día")
	}
	unregisterMenu()
	for _, s := range sitiosClasico {
		if v := verbosDe(t, s.root); v != nil {
			t.Errorf("al quitarlo queda %s: %q", s.root, v)
		}
	}
	if menuInstalled(exePrueba) {
		t.Error("dice que sigue puesto")
	}
}

// U14: «(para expulsar)» solo en lo que se expulsa.
func TestMenuDeUnidades(t *testing.T) {
	registroDePrueba(t)
	menuDePrueba(t, menuPrefs{})
	titulos := func(vs []menuVerb) (out []string) {
		for _, v := range vs {
			out = append(out, v.Title)
		}
		return
	}
	if l := titulos(menuLayout(menuPrefs{}, false, nil)[`Drive`]); !slices.Equal(l, []string{tituloExpulsar}) {
		t.Errorf("todas se expulsan: %q", l)
	}
	// Windows decide con la condición de cada una: aquí C:\ hace de fija y de lo contrario.
	c := filepath.VolumeName(os.Getenv("SystemRoot")) + `\`
	for _, x := range []struct {
		fijas  []string
		quiere string
	}{{[]string{c, `Q:\`}, tituloUsando}, {[]string{`Q:\`, `R:\`}, tituloExpulsar}} {
		base := classesKey + `Drive\shell\` + verbName
		deleteTree(raizMenu, base)
		if err := writeVerbs(base, exePrueba, menuLayout(menuPrefs{}, false, x.fijas)[`Drive`]); err != nil {
			t.Fatal(err)
		}
		if l := loQueEnseña(t, `Drive`, c); !slices.Equal(l, []string{x.quiere}) {
			t.Errorf("con %q fijas, en %s sale %q", x.fijas, c, l)
		}
	}
	if !slices.Contains(unidadesFijas(), c) {
		t.Errorf("la unidad de Windows no se expulsa: %q", unidadesFijas())
	}
}

func TestSinTurboSENDNoSale(t *testing.T) {
	for _, s := range sitiosClasico {
		for _, v := range menuLayout(menuPrefs{}, false, nil)[s.root] {
			if v.ID == "send" {
				t.Errorf("sin TurboSEND sigue saliendo en %s", s.root)
			}
		}
	}
	if l := menuLayout(menuPrefs{}, true, nil)[`*`]; !slices.ContainsFunc(l, func(v menuVerb) bool { return v.ID == "send" }) {
		t.Error("con TurboSEND no sale")
	}
}

func TestTodasLasAccionesSeAbren(t *testing.T) {
	icono := map[string]bool{}
	ents, _ := menuIcons.ReadDir("menuicons")
	for _, e := range ents {
		icono[e.Name()] = true
	}
	for _, a := range acciones {
		if !validAction(a.ID) && a.ID != "paste" {
			t.Errorf("%s sale en el menú pero TurboMENU no la reconoce", a.ID)
		}
		if !icono[a.ID+".ico"] {
			t.Errorf("%s no tiene icono", a.ID)
		}
	}
}

func TestTuMenu(t *testing.T) {
	registroDePrueba(t)
	menuDePrueba(t, menuPrefs{})
	exe, _ := os.Executable()
	if err := registerMenu(exe, false); err != nil {
		t.Fatal(err)
	}
	a := &App{}
	ids := func(v MenuView) (on, off []string) {
		for _, x := range v.Actions {
			if x.Off {
				off = append(off, x.ID)
			} else {
				on = append(on, x.ID)
			}
		}
		return
	}
	v := a.MenuActions()
	orden, _ := ids(v)
	if v.Changed || len(orden) != len(acciones) || orden[0] != "reduce" {
		t.Fatalf("de fábrica: %+v", v)
	}
	// Se enciende, se apaga y se ordena, y el clic derecho cambia en ese momento.
	slices.Reverse(orden)
	if err := a.SetMenuActions(orden, []string{"reduce", "inventada"}); err != nil {
		t.Fatal(err)
	}
	v = a.MenuActions()
	if on, off := ids(v); !v.Changed || !slices.Equal(off, []string{"reduce"}) || on[0] != "receive" {
		t.Errorf("guardado: %q, apagadas %q", on, off)
	}
	if l := verbosDe(t, `*`); len(l) == 0 || l[0] != "01folder" || slices.ContainsFunc(l, func(s string) bool { return strings.HasSuffix(s, "reduce") }) {
		t.Errorf("el menú no ha cambiado: %q", l)
	}
	// Todas apagadas no: el menú desaparecería sin saber por qué.
	if err := a.SetMenuActions(orden, orden); err == nil {
		t.Error("deja apagarlas todas")
	}
	if on, _ := ids(a.MenuActions()); len(on) != len(acciones)-1 {
		t.Error("y encima las ha apagado")
	}
	// Otra vez como venía.
	if err := a.SetMenuActions(nil, nil); err != nil {
		t.Fatal(err)
	}
	if v := a.MenuActions(); v.Changed || v.Actions[0].ID != "reduce" {
		t.Errorf("no vuelve a como estaba: %+v", v)
	}
	if l := verbosDe(t, `*`); len(l) == 0 || l[0] != "01reduce" {
		t.Errorf("el menú no ha vuelto: %q", l)
	}
}

// Una versión nueva trae más acciones: salen en su sitio sin tocar lo que había elegido.
func TestAccionesNuevasEnUnMenuGuardado(t *testing.T) {
	p := menuPrefs{Orden: []string{"qr", "reduce", "convert", "send", "safe", "lock", "origin", "folder", "paste", "receive", "yanoexiste"}}
	var ids []string
	for _, a := range p.ordena() {
		ids = append(ids, a.ID)
	}
	if !slices.Equal(ids, []string{"qr", "reduce", "convert", "text", "send", "safe", "lock", "origin", "rename", "folder", "paste", "receive"}) {
		t.Errorf("%q", ids)
	}
}
