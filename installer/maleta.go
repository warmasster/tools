package main

// «Mis Turbo»: un archivo con la lista de lo que se tiene y los ajustes de cada herramienta,
// para dejar otro PC igual. Es un .zip con turbo.json y los archivos de datos.go; no lleva
// claves, y la bóveda y los chats solo si se marcan. Al traerlo no se pisa nada sin copia.

import (
	"archive/zip"
	"bytes"
	"cmp"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path"
	"path/filepath"
	"slices"
	"sort"
	"strings"
	"time"
)

const (
	formatoMaleta = 1
	topeMaleta    = 512 << 20 // de todo lo de dentro, ya descomprimido
	topeCuantos   = 20_000
	indiceMaleta  = "turbo.json"
	aspectoMaleta = "aspecto.json"
)

var topeArchivo int64 = 128 << 20

type indice struct {
	Formato      int          `json:"formato"`
	Fecha        int64        `json:"fecha"`
	Casa         string       `json:"casa"` // la carpeta del usuario, para cambiarla por la de aquí
	Herramientas []enLaMaleta `json:"herramientas"`
}

type enLaMaleta struct {
	ID      string `json:"id"`
	Nombre  string `json:"nombre"`
	Version string `json:"version"`
}

// PiezaVista es una casilla de la ventana al guardar o al traer.
type PiezaVista struct {
	ID       string `json:"id"`
	Nombre   string `json:"nombre"`
	Nota     string `json:"nota"`
	Delicada bool   `json:"delicada"`
	Bytes    int64  `json:"bytes"`
	// Hay: aquí ya hay algo que se cambiaría (al traer).
	Hay bool `json:"hay"`
	// Suma: no se cambia, se añade a lo que hay.
	Suma bool `json:"suma"`
}

type MaletaTool struct {
	ID        string       `json:"id"`
	Nombre    string       `json:"nombre"`
	Version   string       `json:"version"`
	Piezas    []PiezaVista `json:"piezas"`
	Navegador bool         `json:"navegador"` // sus ajustes están en el navegador
	Puesta    bool         `json:"puesta"`    // al traer: ya está instalada aquí
}

type MaletaVista struct {
	Ruta         string       `json:"ruta"` // al traer: el archivo elegido ("" si no se ha elegido)
	Fecha        int64        `json:"fecha"`
	Aspecto      bool         `json:"aspecto"` // lleva los colores
	Herramientas []MaletaTool `json:"herramientas"`
}

// eleccion: de cada herramienta, qué piezas. Una herramienta sin piezas va solo en la lista.
type eleccion struct {
	Herramientas map[string][]string `json:"herramientas"`
	Aspecto      bool                `json:"aspecto"`
}

// suyos: los archivos de una pieza que existen en la carpeta de datos.
func (p pieza) suyos(dir string) []string {
	var out []string
	if dir == "" {
		return out
	}
	for _, pat := range p.Archivos {
		carpeta, nombre := path.Split(pat)
		entries, _ := os.ReadDir(filepath.Join(dir, filepath.FromSlash(carpeta)))
		for _, e := range entries {
			if ok, _ := path.Match(strings.ToLower(nombre), strings.ToLower(e.Name())); ok && e.Type().IsRegular() {
				out = append(out, carpeta+e.Name())
			}
		}
	}
	return out
}

func (p pieza) admite(rel string) bool {
	for _, pat := range p.Archivos {
		if ok, _ := path.Match(strings.ToLower(pat), strings.ToLower(rel)); ok {
			return true
		}
	}
	return false
}

// carpetaPrincipal: donde están los archivos que viajan (exista ya o no).
func carpetaPrincipal(id string) string {
	if c := datos[id].Carpetas; len(c) > 0 {
		return carpetaReal(c[0])
	}
	return ""
}

// queLlevar: lo que se puede guardar ahora mismo.
func queLlevar() MaletaVista {
	v := MaletaVista{Herramientas: []MaletaTool{}}
	for id, in := range entradas() {
		t := MaletaTool{ID: id, Nombre: in.nombre(id), Version: in.Version, Piezas: []PiezaVista{}, Navegador: datos[id].Navegador}
		dir := carpetaPrincipal(id)
		for _, p := range datos[id].Piezas {
			var n int64
			archivos := p.suyos(dir)
			for _, a := range archivos {
				if st, err := os.Stat(filepath.Join(dir, filepath.FromSlash(a))); err == nil {
					n += st.Size()
				}
			}
			if len(archivos) > 0 {
				t.Piezas = append(t.Piezas, PiezaVista{ID: p.ID, Nombre: p.Nombre, Nota: p.Nota, Delicada: p.Delicada, Bytes: n})
			}
		}
		v.Herramientas = append(v.Herramientas, t)
	}
	sort.Slice(v.Herramientas, func(i, j int) bool { return v.Herramientas[i].Nombre < v.Herramientas[j].Nombre })
	_, err := os.Stat(aspectoRuta())
	v.Aspecto = err == nil
	return v
}

func casa() string { return filepath.Clean(os.Getenv("USERPROFILE")) }

// haceMaleta escribe el archivo con lo elegido.
func haceMaleta(dst string, e eleccion) error {
	var buf bytes.Buffer
	z, van := zip.NewWriter(&buf), 0
	mete := func(nombre string, b []byte) error {
		w, err := z.CreateHeader(&zip.FileHeader{Name: nombre, Method: zip.Deflate, Modified: time.Now()})
		if err == nil {
			_, err = w.Write(b)
		}
		return err
	}
	ind := indice{Formato: formatoMaleta, Fecha: time.Now().Unix(), Casa: casa(), Herramientas: []enLaMaleta{}}
	puestas := entradas()
	ids := make([]string, 0, len(e.Herramientas))
	for id := range e.Herramientas {
		ids = append(ids, id)
	}
	sort.Strings(ids)
	for _, id := range ids {
		in, ok := puestas[id]
		if !ok {
			continue
		}
		ind.Herramientas = append(ind.Herramientas, enLaMaleta{id, in.nombre(id), in.Version})
		dir := carpetaPrincipal(id)
		for _, p := range datos[id].Piezas {
			if !contiene(e.Herramientas[id], p.ID) {
				continue
			}
			for _, a := range p.suyos(dir) {
				b, err := leeConPaciencia(filepath.Join(dir, filepath.FromSlash(a)))
				if err != nil {
					return claro(err, "No se ha podido leer «"+path.Base(a)+"» de "+in.nombre(id)+". Cierra la herramienta y vuelve a intentarlo.")
				}
				if len(p.Sin) > 0 {
					if b, err = sinClaves(b, p.Sin); err != nil {
						return claro(err, "Los ajustes de "+in.nombre(id)+" están dañados: ábrela una vez y vuelve a intentarlo, o quítala de la lista.")
					}
				}
				if err := mete(id+"/"+p.ID+"/"+a, b); err != nil {
					return err
				}
				van++
			}
		}
	}
	if e.Aspecto {
		if b, err := os.ReadFile(aspectoRuta()); err == nil {
			if err := mete(aspectoMaleta, b); err != nil {
				return err
			}
		}
	}
	b, err := json.MarshalIndent(ind, "", " ")
	if err != nil {
		return err
	}
	if err := mete(indiceMaleta, b); err != nil {
		return err
	}
	if err := z.Close(); err != nil {
		return err
	}
	// Se abre antes de darlo por bueno: quien lo guarda puede estar a punto de formatear.
	if m, err := abreMaleta(buf.Bytes()); err != nil || m.cuantos() != van {
		return claro(errNoEsMaleta, "Es demasiado para un solo archivo, así que no se ha guardado nada. Quita algo de lo marcado (los chats, por ejemplo) y vuelve a intentarlo.")
	}
	return explica(escribeSeguro(dst, buf.Bytes()))
}

func contiene(l []string, s string) bool {
	for _, x := range l {
		if x == s {
			return true
		}
	}
	return false
}

// leeSuelto lee JSON sin perder cifras de los números largos.
func leeSuelto(b []byte) (any, error) {
	d := json.NewDecoder(bytes.NewReader(bytes.TrimPrefix(b, []byte("\xef\xbb\xbf"))))
	d.UseNumber()
	var v any
	if err := d.Decode(&v); err != nil {
		return nil, err
	}
	return v, nil
}

// sinClaves quita del primer nivel lo que no viaja.
func sinClaves(b []byte, claves []string) ([]byte, error) {
	v, err := leeSuelto(b)
	if err != nil {
		return nil, err
	}
	if m, ok := v.(map[string]any); ok {
		for _, k := range claves {
			delete(m, k)
		}
	}
	return json.MarshalIndent(v, "", " ")
}

// cambiaCasa pone la carpeta de usuario de este PC donde ponía la del otro.
func cambiaCasa(v any, vieja, nueva string) any {
	switch x := v.(type) {
	case string:
		if len(x) >= len(vieja) && strings.EqualFold(x[:len(vieja)], vieja) && (len(x) == len(vieja) || x[len(vieja)] == '\\' || x[len(vieja)] == '/') {
			return nueva + x[len(vieja):]
		}
	case map[string]any:
		for k, e := range x {
			x[k] = cambiaCasa(e, vieja, nueva)
		}
	case []any:
		for i, e := range x {
			x[i] = cambiaCasa(e, vieja, nueva)
		}
	}
	return v
}

// ---------- traer ----------

type maleta struct {
	ind indice
	// archivos: por herramienta y pieza, los que valen.
	archivos map[string]map[string]map[string]*zip.File
	aspecto  *zip.File
}

func (m *maleta) cuantos() int {
	n := 0
	for _, piezas := range m.archivos {
		for _, a := range piezas {
			n += len(a)
		}
	}
	return n
}

var errNoEsMaleta = errors.New("Ese archivo no es de «Mis Turbo», o está dañado.")

// abreMaleta comprueba el archivo entero antes de enseñar nada. Lo que no se conoce se ignora.
func abreMaleta(b []byte) (*maleta, error) {
	z, err := zip.NewReader(bytes.NewReader(b), int64(len(b)))
	if err != nil || len(z.File) > topeCuantos {
		return nil, errNoEsMaleta
	}
	m := &maleta{archivos: map[string]map[string]map[string]*zip.File{}}
	var total uint64
	hayIndice := false
	for _, f := range z.File {
		total += f.UncompressedSize64
		if f.UncompressedSize64 > uint64(topeArchivo) || total > topeMaleta {
			return nil, errNoEsMaleta
		}
		switch f.Name {
		case indiceMaleta:
			b, err := lee(f)
			if err != nil || json.Unmarshal(b, &m.ind) != nil {
				return nil, errNoEsMaleta
			}
			hayIndice = true
			continue
		case aspectoMaleta:
			m.aspecto = f
			continue
		}
		id, resto, _ := strings.Cut(f.Name, "/")
		piezaID, rel, _ := strings.Cut(resto, "/")
		for _, p := range datos[id].Piezas {
			// Solo lo que está en la lista de datos.go: ni «..», ni rutas, ni otros nombres.
			if p.ID == piezaID && p.admite(rel) && filepath.IsLocal(filepath.FromSlash(rel)) && !strings.ContainsAny(rel, `\:`) {
				if m.archivos[id] == nil {
					m.archivos[id] = map[string]map[string]*zip.File{}
				}
				if m.archivos[id][piezaID] == nil {
					m.archivos[id][piezaID] = map[string]*zip.File{}
				}
				m.archivos[id][piezaID][rel] = f
			}
		}
	}
	if !hayIndice || m.ind.Formato < 1 {
		return nil, errNoEsMaleta
	}
	if m.ind.Formato > formatoMaleta {
		return nil, errors.New("Ese archivo es de un TurboSETUP más nuevo. Actualiza este y vuelve a intentarlo.")
	}
	return m, nil
}

func lee(f *zip.File) ([]byte, error) {
	r, err := f.Open()
	if err != nil {
		return nil, err
	}
	defer r.Close()
	b, err := io.ReadAll(io.LimitReader(r, topeArchivo+1))
	if err == nil && int64(len(b)) > topeArchivo {
		err = errNoEsMaleta
	}
	return b, err
}

func (m *maleta) vista(ruta string) MaletaVista {
	v := MaletaVista{Ruta: ruta, Fecha: m.ind.Fecha, Aspecto: m.aspecto != nil, Herramientas: []MaletaTool{}}
	puestas := entradas()
	for _, h := range m.ind.Herramientas {
		if _, ok := datos[h.ID]; !ok {
			continue // una que este TurboSETUP no conoce
		}
		_, puesta := puestas[h.ID]
		t := MaletaTool{ID: h.ID, Nombre: h.Nombre, Version: h.Version, Piezas: []PiezaVista{}, Navegador: datos[h.ID].Navegador, Puesta: puesta}
		for _, p := range datos[h.ID].Piezas {
			archivos := m.archivos[h.ID][p.ID]
			if len(archivos) == 0 {
				continue
			}
			pv := PiezaVista{ID: p.ID, Nombre: p.Nombre, Nota: p.Nota, Delicada: p.Delicada, Suma: p.Suma, Hay: len(p.suyos(carpetaPrincipal(h.ID))) > 0}
			for _, f := range archivos {
				pv.Bytes += int64(f.UncompressedSize64)
			}
			t.Piezas = append(t.Piezas, pv)
		}
		v.Herramientas = append(v.Herramientas, t)
	}
	return v
}

// Traido cuenta cómo ha quedado una herramienta.
type Traido struct {
	ID    string `json:"id"`
	Texto string `json:"texto"` // qué hay que saber ("" si nada)
	Mal   bool   `json:"mal"`
}

// trae pone en su sitio lo elegido. Va antes de instalar: así cada herramienta arranca ya con
// sus ajustes. Cada una por su lado: si una falla, las demás siguen.
func (m *maleta) trae(e eleccion) []Traido {
	out := []Traido{}
	for _, h := range m.ind.Herramientas {
		piezas, ok := e.Herramientas[h.ID]
		if !ok || len(piezas) == 0 || len(m.archivos[h.ID]) == 0 {
			continue
		}
		texto, err := m.traeUna(h, piezas)
		if err != nil {
			out = append(out, Traido{h.ID, h.Nombre + ": " + err.Error(), true})
		} else if texto != "" {
			out = append(out, Traido{h.ID, h.Nombre + ": " + texto, false})
		}
	}
	if e.Aspecto && m.aspecto != nil {
		if err := m.traeAspecto(); err != nil {
			out = append(out, Traido{"aspecto", "Los colores no se han podido traer. " + explica(err).Error(), true})
		}
	}
	return out
}

func (m *maleta) traeUna(h enLaMaleta, piezas []string) (string, error) {
	dir := carpetaPrincipal(h.ID)
	if dir == "" {
		return "", errors.New("Windows no dice dónde van sus ajustes.")
	}
	// En marcha, los volvería a guardar encima. TurboMENU no: solo los lee.
	if in, ok := entradas()[h.ID]; ok && in.Exe != "" && h.ID != "turbomenu" && hayProceso(filepath.Dir(in.Exe)) {
		return "", errors.New("está en marcha, así que sus ajustes no se han tocado. Ciérrala del todo (mira junto al reloj) y vuelve a traerlos.")
	}
	// Se lee y se comprueba todo antes de escribir nada.
	type puesto struct {
		dst string
		b   []byte
	}
	var poner []puesto
	aviso, pisa := "", false
	for _, p := range datos[h.ID].Piezas {
		if !contiene(piezas, p.ID) {
			continue
		}
		hay := len(p.suyos(dir)) > 0
		for rel, f := range m.archivos[h.ID][p.ID] {
			b, err := lee(f)
			if err != nil {
				return "", errNoEsMaleta
			}
			dst := filepath.Join(dir, filepath.FromSlash(rel))
			if h.ID == "turbovault" && p.ID == "boveda" && hay {
				// Una bóveda no se cambia nunca por otra: se deja al lado.
				dst = filepath.Join(dir, "traida-"+sello()+".tvault")
				aviso = "aquí ya hay una bóveda y no se ha tocado. La que traes está en " + dst + ": en TurboVAULT, «Restaurar una copia»."
			} else {
				pisa = pisa || hay
				if strings.HasSuffix(strings.ToLower(rel), ".json") {
					if b, err = m.alEstarAqui(b, dst, p); err != nil {
						return "", err
					}
				}
			}
			poner = append(poner, puesto{dst, b})
		}
	}
	if pisa {
		copia, err := copiaAjustes(h.ID, "antes de traer")
		if err != nil {
			return "", claro(err, "no se ha podido guardar una copia de lo que había, así que no se ha cambiado nada. "+explica(err).Error())
		}
		if copia != "" && aviso == "" {
			aviso = "lo que había está guardado en " + copia + "."
		}
	}
	for _, x := range poner {
		if err := escribeSeguro(x.dst, x.b); err != nil {
			return "", explica(err)
		}
	}
	return aviso, nil
}

// alEstarAqui deja lo que se trae como tiene que quedar en este PC: con las rutas de aquí, sin
// perder lo que solo valía aquí (claves, carpetas de copias) y, si se suma, junto a lo que había.
func (m *maleta) alEstarAqui(b []byte, dst string, p pieza) ([]byte, error) {
	v, err := leeSuelto(b)
	if err != nil {
		return nil, errNoEsMaleta
	}
	if m.ind.Casa != "" && m.ind.Casa != "." && !strings.EqualFold(m.ind.Casa, casa()) {
		v = cambiaCasa(v, m.ind.Casa, casa())
	}
	traido, _ := v.(map[string]any)
	for _, k := range p.Sin {
		delete(traido, k) // no debería venir
	}
	hay, err := leeConPaciencia(dst)
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return nil, claro(err, "no se ha podido leer lo que ya tenías, así que no se ha cambiado nada. "+explica(err).Error())
	}
	if aqui, e := leeSuelto(hay); err == nil && e == nil {
		mio, _ := aqui.(map[string]any)
		if p.Suma {
			v = junta(aqui, v)
		} else if traido != nil {
			for _, k := range p.Sin {
				if x, ok := mio[k]; ok {
					traido[k] = x
				}
			}
		}
	}
	return json.MarshalIndent(v, "", " ")
}

// junta añade a lo de aquí lo que falte de lo que se trae. Si algo está en los dos, vale lo de
// aquí (con la hora más nueva). En las listas, lo mismo es lo que tiene el mismo «id», y se
// queda entero como estaba: por dentro puede llevar listas que van por orden.
func junta(aqui, trae any) any {
	switch t := trae.(type) {
	case map[string]any:
		a, ok := aqui.(map[string]any)
		if !ok {
			return trae
		}
		for k, v := range t {
			if k == "updated" && comoNumero(a[k]) < comoNumero(v) {
				a[k] = v
			} else if x, hay := a[k]; hay {
				a[k] = junta(x, v)
			} else {
				a[k] = v
			}
		}
		if ms, ok := a["messages"].([]any); ok { // un chat: cada mensaje en su momento
			hora := func(v any) float64 { m, _ := v.(map[string]any); return comoNumero(m["time"]) }
			slices.SortStableFunc(ms, func(x, y any) int { return cmp.Compare(hora(x), hora(y)) })
		}
		return a
	case []any:
		a, ok := aqui.([]any)
		if !ok {
			return trae
		}
		clave := func(v any) string {
			m, _ := v.(map[string]any)
			for _, k := range []string{"id", "pid"} {
				if s, ok := m[k].(string); ok {
					return k + " " + s
				}
			}
			b, _ := json.Marshal(v)
			return string(b)
		}
		esta := map[string]bool{}
		for _, v := range a {
			esta[clave(v)] = true
		}
		for _, v := range t {
			if !esta[clave(v)] {
				a = append(a, v)
			}
		}
		return a
	}
	if aqui == nil || aqui == "" {
		return trae
	}
	return aqui
}

func comoNumero(v any) float64 {
	n, _ := v.(json.Number)
	f, _ := n.Float64()
	return f
}

func (m *maleta) traeAspecto() error {
	b, err := lee(m.aspecto)
	if err != nil {
		return err
	}
	var n archivoAspecto
	if json.Unmarshal(b, &n) != nil {
		return errNoEsMaleta
	}
	return (&App{}).GuardaAspecto(n) // solo entra lo que vale, y deja el de antes en .bak
}

func nombreMaleta() string { return fmt.Sprintf("Mis Turbo %s.turbo", time.Now().Format("2006-01-02")) }
