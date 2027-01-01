package steam

import (
	"bytes"
	"cmp"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"math"
	"os"
	"strconv"
	"strings"
	"unicode/utf16"

	"turbogames/internal/vdf"
)

// appinfo.vdf es la caché binaria donde Steam guarda los datos de cada juego que
// conoce (los de todas las cuentas que han entrado en este PC). De ahí sacamos
// el nombre y el tipo de los juegos que no están instalados.
//
// Formato (versiones 27, 28 y 29):
//
//	uint32 magic, uint32 universo, [int64 posición de la tabla de cadenas (v29)]
//	por cada app: uint32 appid (0 = fin), uint32 tamaño, uint32 estado,
//	  uint32 actualizado, uint64 token, 20 bytes sha1, uint32 cambio,
//	  [20 bytes sha1 del binario (v28+)], KeyValues binario
//	(v29) tabla de cadenas: uint32 número, cadenas terminadas en 0
const (
	appInfoV27 = 0x07564427
	appInfoV28 = 0x07564428
	appInfoV29 = 0x07564429
)

// AppMeta son los datos de un juego que nos interesan.
type AppMeta struct {
	Name     string
	Type     string // "game", "demo", "tool", "application", "dlc", "music"…
	Icon     string // hash del icono pequeño (clienticon)
	Assets   map[string]string
	Parent   uint32 // demos y DLC: el juego principal
	OSList   string
	Released int64
	Workshop bool // tiene Workshop (mods de la comunidad)
}

// ParseAppInfo lee appinfo.vdf y devuelve el bloque "common" de cada app.
//
// El archivo puede pasar de 200 MB, y casi todo son depósitos y versiones que no
// miramos: de cada ficha solo se lee el principio, que es donde está "common".
func ParseAppInfo(path string) (map[uint32]AppMeta, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil {
		return nil, err
	}
	return readAppInfo(f, st.Size())
}

func parseAppInfo(b []byte) (map[uint32]AppMeta, error) {
	return readAppInfo(bytes.NewReader(b), int64(len(b)))
}

type binReader struct {
	b       []byte
	pos     int
	strings []string // v29: las claves son índices en esta tabla
}

var errShort = errors.New("appinfo: archivo cortado")

func (r *binReader) u32() (uint32, error) {
	if r.pos+4 > len(r.b) {
		return 0, errShort
	}
	v := binary.LittleEndian.Uint32(r.b[r.pos:])
	r.pos += 4
	return v, nil
}

func (r *binReader) cstr() (string, error) {
	for i := r.pos; i < len(r.b); i++ {
		if r.b[i] == 0 {
			s := string(r.b[r.pos:i])
			r.pos = i + 1
			return s, nil
		}
	}
	return "", errShort
}

func (r *binReader) key() (string, error) {
	if r.strings == nil {
		return r.cstr()
	}
	i, err := r.u32()
	if err != nil {
		return "", err
	}
	if int(i) >= len(r.strings) {
		return "", fmt.Errorf("appinfo: índice de cadena %d fuera de la tabla", i)
	}
	return r.strings[i], nil
}

// appInfoChunk es lo que se lee de cada ficha de primeras; si "common" no cabe, se lee entera.
const appInfoChunk = 8 << 10

func readAppInfo(f io.ReaderAt, total int64) (map[uint32]AppMeta, error) {
	// at lee n bytes desde off (o los que queden)
	buf := make([]byte, appInfoChunk)
	at := func(off, n int64) ([]byte, error) {
		n = min(n, total-off)
		if n <= 0 {
			return nil, errShort
		}
		if int64(cap(buf)) < n {
			buf = make([]byte, n)
		}
		b := buf[:n]
		if k, err := f.ReadAt(b, off); int64(k) < n {
			if err == nil || err == io.EOF {
				err = errShort
			}
			return nil, err
		}
		return b, nil
	}
	head, err := at(0, 16)
	if err != nil || len(head) < 8 {
		return nil, errShort
	}
	magic := binary.LittleEndian.Uint32(head)
	pos := int64(8)
	var table []string
	switch magic {
	case appInfoV27, appInfoV28:
	case appInfoV29:
		if len(head) < 16 {
			return nil, errShort
		}
		off := int64(binary.LittleEndian.Uint64(head[8:]))
		pos = 16
		if off <= 16 || off >= total {
			return nil, errors.New("appinfo: tabla de cadenas no válida")
		}
		b := make([]byte, total-off)
		if k, err := f.ReadAt(b, off); k < len(b) {
			return nil, cmp.Or(err, errShort)
		}
		t := &binReader{b: b}
		n, err := t.u32()
		if err != nil {
			return nil, err
		}
		if n > 10_000_000 {
			return nil, errors.New("appinfo: tabla de cadenas no válida")
		}
		table = make([]string, 0, min(int(n), len(b)))
		for i := uint32(0); i < n; i++ {
			s, err := t.cstr()
			if err != nil {
				return nil, err
			}
			table = append(table, s)
		}
	default:
		return nil, fmt.Errorf("appinfo: versión desconocida %#x", magic)
	}

	// cabecera fija antes del KeyValues
	hdr := 4 + 4 + 8 + 20 + 4
	if magic != appInfoV27 {
		hdr += 20
	}
	out := make(map[uint32]AppMeta, 1024)
	for {
		b, err := at(pos, appInfoChunk)
		if err != nil {
			return out, err
		}
		if len(b) < 4 {
			return out, errShort
		}
		appid := binary.LittleEndian.Uint32(b)
		if appid == 0 {
			return out, nil
		}
		if len(b) < 8 {
			return out, errShort
		}
		size := int64(binary.LittleEndian.Uint32(b[4:]))
		body := pos + 8
		if body+size > total || size < int64(hdr) {
			return out, errShort
		}
		b = b[8:]
		if int64(len(b)) > size {
			b = b[:size]
		}
		r := &binReader{strings: table}
		var c *vdf.Node
		if len(b) >= hdr {
			r.b = b[hdr:]
			c, err = r.common()
		}
		if (len(b) < hdr || err != nil) && int64(len(b)) < size { // no ha cabido: entera
			if b, err = at(body, size); err != nil {
				return out, err
			}
			r = &binReader{strings: table, b: b[hdr:]}
			c, err = r.common()
		}
		if err == nil && c != nil {
			if m, ok := metaFrom(c); ok {
				out[appid] = m
			}
		}
		pos = body + size
	}
}

// common busca el bloque appinfo\common y lo lee; lo que va antes se salta sin guardarlo.
func (r *binReader) common() (*vdf.Node, error) {
	return r.find([]string{"appinfo", "common"})
}

func (r *binReader) find(path []string) (*vdf.Node, error) {
	for r.pos < len(r.b) {
		t := r.b[r.pos]
		r.pos++
		if t == 0x08 || t == 0x0B {
			return nil, nil
		}
		k, err := r.key()
		if err != nil {
			return nil, err
		}
		if t == 0x00 && strings.EqualFold(k, path[0]) {
			if len(path) > 1 {
				return r.find(path[1:])
			}
			n := vdf.NewObject(k)
			return n, r.readObject(n, len(r.b), 0)
		}
		if err := r.skip(t, 0); err != nil {
			return nil, err
		}
	}
	return nil, errShort
}

// skip salta un valor (o un bloque entero) sin guardarlo.
func (r *binReader) skip(t byte, depth int) error {
	switch t {
	case 0x00:
		if depth > 32 {
			return errors.New("appinfo: demasiado anidado")
		}
		for r.pos < len(r.b) {
			t := r.b[r.pos]
			r.pos++
			if t == 0x08 || t == 0x0B {
				return nil
			}
			if _, err := r.key(); err != nil {
				return err
			}
			if err := r.skip(t, depth+1); err != nil {
				return err
			}
		}
		return errShort
	case 0x01:
		_, err := r.cstr()
		return err
	case 0x02, 0x03, 0x04, 0x06:
		r.pos += 4
	case 0x07, 0x0A:
		r.pos += 8
	case 0x05:
		for r.pos+2 <= len(r.b) {
			r.pos += 2
			if r.b[r.pos-2] == 0 && r.b[r.pos-1] == 0 {
				return nil
			}
		}
		return errShort
	default:
		return fmt.Errorf("appinfo: tipo %#x desconocido", t)
	}
	if r.pos > len(r.b) {
		return errShort
	}
	return nil
}

// readObject lee un bloque de KeyValues binario hasta su marca de fin.
func (r *binReader) readObject(parent *vdf.Node, end, depth int) error {
	if depth > 32 {
		return errors.New("appinfo: demasiado anidado")
	}
	for r.pos < end {
		t := r.b[r.pos]
		r.pos++
		if t == 0x08 || t == 0x0B {
			return nil
		}
		k, err := r.key()
		if err != nil {
			return err
		}
		switch t {
		case 0x00:
			child := vdf.NewObject(k)
			if err := r.readObject(child, end, depth+1); err != nil {
				return err
			}
			parent.Add(child)
		case 0x01:
			s, err := r.cstr()
			if err != nil {
				return err
			}
			parent.Add(&vdf.Node{Key: k, Value: s})
		case 0x02, 0x04, 0x06:
			v, err := r.u32()
			if err != nil {
				return err
			}
			parent.Add(&vdf.Node{Key: k, Value: strconv.FormatInt(int64(int32(v)), 10)})
		case 0x03:
			v, err := r.u32()
			if err != nil {
				return err
			}
			parent.Add(&vdf.Node{Key: k, Value: strconv.FormatFloat(float64(math.Float32frombits(v)), 'g', -1, 32)})
		case 0x05:
			var u []uint16
			for {
				if r.pos+2 > end {
					return errShort
				}
				c := binary.LittleEndian.Uint16(r.b[r.pos:])
				r.pos += 2
				if c == 0 {
					break
				}
				u = append(u, c)
			}
			parent.Add(&vdf.Node{Key: k, Value: string(utf16.Decode(u))})
		case 0x07, 0x0A:
			if r.pos+8 > end {
				return errShort
			}
			v := binary.LittleEndian.Uint64(r.b[r.pos:])
			r.pos += 8
			s := strconv.FormatUint(v, 10)
			if t == 0x0A {
				s = strconv.FormatInt(int64(v), 10)
			}
			parent.Add(&vdf.Node{Key: k, Value: s})
		default:
			return fmt.Errorf("appinfo: tipo %#x desconocido", t)
		}
	}
	return errShort
}

func metaFrom(c *vdf.Node) (AppMeta, bool) {
	m := AppMeta{
		Name:   strings.TrimSpace(c.Str("name")),
		Type:   strings.ToLower(c.Str("type")),
		Icon:   c.Str("clienticon"),
		OSList: c.Str("oslist"),
	}
	if m.Icon == "" {
		m.Icon = c.Str("icon")
	}
	if p, err := strconv.ParseUint(c.Str("parent"), 10, 32); err == nil {
		m.Parent = uint32(p)
	}
	m.Released, _ = strconv.ParseInt(c.Str("steam_release_date"), 10, 64)
	m.Workshop = c.Str("workshop_visible") == "1"
	// rutas de las imágenes de la biblioteca (pueden llevar un hash delante)
	if la := c.Get("library_assets_full"); la != nil {
		m.Assets = map[string]string{}
		for _, a := range la.Children {
			img := a.Path("image", "english")
			if img == nil {
				if im := a.Get("image"); im != nil && len(im.Children) > 0 {
					img = im.Children[0]
				}
			}
			if img != nil && !img.IsObject() && img.Value != "" {
				m.Assets[strings.ToLower(a.Key)] = img.Value
			}
		}
	}
	if h := c.Path("header_image", "english"); h != nil && h.Value != "" {
		if m.Assets == nil {
			m.Assets = map[string]string{}
		}
		m.Assets["header"] = h.Value
	}
	return m, m.Name != ""
}
