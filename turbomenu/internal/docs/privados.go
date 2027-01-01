package docs

// Los datos que lleva una foto por dentro (dónde se hizo, cuándo y con qué cámara) y cómo
// quitarlos sin tocar la imagen.

import (
	"bytes"
	"encoding/binary"
	"fmt"
	"hash/crc32"
	"math"
	"os"
	"strings"
	"time"
)

// PhotoData es lo que cuenta una foto de quien la hizo.
type PhotoData struct {
	Place  bool    `json:"place"`  // lleva el lugar
	Lat    float64 `json:"lat"`    // grados (0 si no se entiende)
	Lon    float64 `json:"lon"`    //
	Date   string  `json:"date"`   // «14/08/2024 18:30»
	Camera string  `json:"camera"` // marca y modelo
	Other  bool    `json:"other"`  // más datos (quién la hizo, con qué programa…)
}

// Any dice si hay algo que quitar.
func (p PhotoData) Any() bool { return p.Place || p.Camera != "" || p.Other }

// InspectPrivate mira qué datos lleva una foto (vacío si no lleva o no se entienden).
func InspectPrivate(path string) PhotoData {
	data, err := os.ReadFile(path)
	if err != nil {
		return PhotoData{}
	}
	format := sniff(data[:min(len(data), 32)])
	p := readPrivate(rawExif(data, format))
	if !p.Place && hasXMPPlace(data) {
		p.Place = true
	}
	return p
}

// rawExif es como photoExif, pero también mira en los PNG.
func rawExif(data []byte, format string) []byte {
	if format == "png" {
		for _, c := range pngChunks(data) {
			if c.typ == "eXIf" {
				return data[c.at+8 : c.at+8+c.n]
			}
		}
		return nil
	}
	return photoExif(data, format)
}

func hasXMPPlace(data []byte) bool {
	i := bytes.Index(data, []byte("<x:xmpmeta"))
	if i < 0 {
		return false
	}
	return bytes.Contains(data[i:min(len(data), i+256<<10)], []byte("exif:GPSLatitude"))
}

func readPrivate(t []byte) PhotoData {
	var p PhotoData
	bo := tiffOrder(t)
	if bo == nil {
		return p
	}
	text := func(e int) string {
		n := int(bo.Uint32(t[e+4:]))
		at := e + 8
		if n > 4 {
			at = int(bo.Uint32(t[e+8:]))
		}
		if bo.Uint16(t[e+2:]) != 2 || n <= 0 || n > 1<<12 || at < 0 || at+n > len(t) {
			return ""
		}
		return strings.TrimSpace(strings.TrimRight(string(t[at:at+n]), "\x00 "))
	}
	degrees := func(e int) (float64, bool) {
		at := int(bo.Uint32(t[e+8:]))
		if bo.Uint16(t[e+2:]) != 5 || bo.Uint32(t[e+4:]) != 3 || at < 0 || at+24 > len(t) {
			return 0, false
		}
		var v float64
		for i, div := range []float64{1, 60, 3600} {
			num, den := bo.Uint32(t[at+i*8:]), bo.Uint32(t[at+i*8+4:])
			if den == 0 {
				if num == 0 {
					continue
				}
				return 0, false
			}
			v += float64(num) / float64(den) / div
		}
		return v, true
	}
	var maker, model, date, shot, latRef, lonRef string
	var latOK, lonOK, gps bool
	first := int(bo.Uint32(t[4:]))
	// Las etiquetas del lugar (1 a 4) solo valen dentro de su tabla: primero se busca.
	var gpsAt int
	tiffWalk(t, bo, first, 0, func(e int, tag uint16) {
		switch tag {
		case 0x010F:
			maker = text(e)
		case 0x0110:
			model = text(e)
		case 0x0132:
			date = text(e)
		case 0x9003:
			shot = text(e)
		case 0x8825:
			gpsAt = int(bo.Uint32(t[e+8:]))
		case 0x013B, 0x8298, 0x0131, 0xA430, 0xA431, 0x927C, 0x010E, 0x9286:
			p.Other = p.Other || text(e) != "" || tag == 0x927C || tag == 0x9286
		}
	})
	if gpsAt > 0 {
		tiffWalk(t, bo, gpsAt, 4, func(e int, tag uint16) {
			switch tag {
			case 1:
				latRef = text(e)
			case 2:
				p.Lat, latOK = degrees(e)
				gps = true
			case 3:
				lonRef = text(e)
			case 4:
				p.Lon, lonOK = degrees(e)
			}
		})
	}
	p.Place = gps && !(latOK && lonOK && p.Lat == 0 && p.Lon == 0)
	if !latOK || !lonOK || math.Abs(p.Lat) > 90 || math.Abs(p.Lon) > 180 {
		p.Lat, p.Lon = 0, 0
	}
	if strings.EqualFold(latRef, "S") {
		p.Lat = -p.Lat
	}
	if strings.EqualFold(lonRef, "W") {
		p.Lon = -p.Lon
	}
	if shot != "" {
		date = shot
	}
	if d, err := time.Parse("2006:01:02 15:04:05", date); err == nil {
		p.Date = d.Format("02/01/2006 15:04")
	}
	p.Camera = strings.TrimSpace(maker + " " + model)
	if maker != "" && strings.HasPrefix(strings.ToLower(model), strings.ToLower(maker)) {
		p.Camera = model
	}
	return p
}

// cleanExif deja solo la fecha y la orientación: ni lugar, ni cámara, ni nada más.
func cleanExif(src []byte) []byte {
	bo := tiffOrder(src)
	if bo == nil {
		return nil
	}
	orient := uint16(1)
	dates := map[uint16][]byte{}
	tiffWalk(src, bo, int(bo.Uint32(src[4:])), 0, func(e int, tag uint16) {
		switch tag {
		case 0x0112:
			if v := bo.Uint16(src[e+8:]); bo.Uint16(src[e+2:]) == 3 && v >= 1 && v <= 8 {
				orient = v
			}
		case 0x0132, 0x9003, 0x9004:
			at := int(bo.Uint32(src[e+8:]))
			if bo.Uint16(src[e+2:]) == 2 && bo.Uint32(src[e+4:]) == 20 && at >= 0 && at+20 <= len(src) {
				dates[tag] = src[at : at+20]
			}
		}
	})
	le := binary.LittleEndian
	type entry struct {
		tag, typ uint16
		n, v     uint32
		data     []byte
	}
	table := func(at int, list []entry) (tab, extra []byte) {
		tab = le.AppendUint16(nil, uint16(len(list)))
		end := at + 2 + len(list)*12 + 4
		for _, e := range list {
			if e.data != nil {
				e.v = uint32(end + len(extra))
				extra = append(extra, e.data...)
			}
			tab = le.AppendUint16(tab, e.tag)
			tab = le.AppendUint16(tab, e.typ)
			tab = le.AppendUint32(tab, e.n)
			tab = le.AppendUint32(tab, e.v)
		}
		return le.AppendUint32(tab, 0), extra
	}
	main := []entry{{0x0112, 3, 1, uint32(orient), nil}}
	if d := dates[0x0132]; d != nil {
		main = append(main, entry{0x0132, 2, 20, 0, d})
	}
	var sub []entry
	for _, tag := range []uint16{0x9003, 0x9004} {
		if d := dates[tag]; d != nil {
			sub = append(sub, entry{tag, 2, 20, 0, d})
		}
	}
	if len(main) == 1 && len(sub) == 0 && orient == 1 {
		return nil
	}
	if len(sub) > 0 {
		main = append(main, entry{0x8769, 4, 1, 0, nil})
	}
	out := []byte("II*\x00\x08\x00\x00\x00")
	tab, extra := table(8, main)
	if len(sub) > 0 {
		at := 8 + len(tab) + len(extra)
		le.PutUint32(tab[len(tab)-8:], uint32(at)) // la última entrada es la que lleva a la otra tabla
		t2, e2 := table(at, sub)
		extra = append(append(extra, t2...), e2...)
	}
	return append(append(out, tab...), extra...)
}

type pngChunk struct {
	typ   string
	at, n int
}

func pngChunks(data []byte) []pngChunk {
	var out []pngChunk
	for i := 8; i+12 <= len(data); {
		n := int(binary.BigEndian.Uint32(data[i:]))
		if n < 0 || i+12+n > len(data) {
			return nil
		}
		out = append(out, pngChunk{string(data[i+4 : i+8]), i, n})
		i += 12 + n
	}
	return out
}

// StripPrivate guarda una copia sin lugar ni cámara («foto (sin datos).jpg»). La imagen
// queda igual, punto por punto: solo cambia lo que lleva escrito por dentro.
func StripPrivate(path string) (Result, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return Result{}, cleanErr(nil, err, "No se puede leer la imagen")
	}
	format := sniff(data[:min(len(data), 32)])
	clean := stripPrivate(data, format)
	if clean == nil {
		return Result{}, uerr(nil, "A este tipo de foto no se le pueden quitar los datos sin tocarla. Marca «Quitar lugar y cámara» y redúcela")
	}
	out, err := writeOut(path, "sin datos", "", clean)
	if err != nil {
		return Result{}, err
	}
	if st, err := os.Stat(path); err == nil {
		os.Chtimes(out, time.Now(), st.ModTime())
	}
	return Result{Out: out, Before: int64(len(data)), After: int64(len(clean))}, nil
}

// CanStrip dice si StripPrivate sabe con ese archivo.
func CanStrip(path string) bool {
	switch lowerExt(path) {
	case "jpg", "jpeg", "jpe", "jfif", "png", "webp":
		return true
	}
	return false
}

func stripPrivate(data []byte, format string) []byte {
	exif := cleanExif(rawExif(data, format))
	switch format {
	case "jpeg":
		out := append(make([]byte, 0, len(data)), data[:2]...)
		i := 2
		for i+4 <= len(data) {
			if data[i] != 0xFF {
				return nil
			}
			m := data[i+1]
			if m == 0xFF { // relleno
				i++
				continue
			}
			if m == 0xDA {
				break
			}
			n := int(binary.BigEndian.Uint16(data[i+2:]))
			if n < 2 || i+2+n > len(data) {
				return nil
			}
			seg := data[i : i+2+n]
			i += 2 + n
			// Se quedan la cabecera, el perfil de color y lo de Adobe (dice cómo leer los
			// colores). Fuera los datos de la foto, los comentarios y las vistas extra.
			if m == 0xFE || m >= 0xE1 && m <= 0xEF && m != 0xEE && !(m == 0xE2 && bytes.HasPrefix(seg[4:], []byte("ICC_PROFILE"))) {
				continue
			}
			out = append(out, seg...)
		}
		// Detrás del final puede ir otra foto entera con sus propios datos: se corta ahí.
		scan := data[i:]
		if end := jpegEnd(scan); end > 0 {
			scan = scan[:end]
		}
		out = append(out, scan...)
		return withExif(out, exif)
	case "png":
		chunks := pngChunks(data)
		if len(chunks) == 0 {
			return nil
		}
		out := append(make([]byte, 0, len(data)), data[:8]...)
		for _, c := range chunks {
			switch c.typ {
			case "eXIf", "tEXt", "iTXt", "zTXt", "tIME":
				continue
			}
			out = append(out, data[c.at:c.at+12+c.n]...)
			if c.typ == "IHDR" && len(exif) > 0 {
				out = appendPNGChunk(out, "eXIf", exif)
			}
		}
		return out
	case "webp":
		return webpClean(data, exif)
	}
	return nil
}

func appendPNGChunk(out []byte, typ string, body []byte) []byte {
	out = binary.BigEndian.AppendUint32(out, uint32(len(body)))
	crc := crc32.NewIEEE()
	crc.Write([]byte(typ))
	crc.Write(body)
	out = append(append(out, typ...), body...)
	return binary.BigEndian.AppendUint32(out, crc.Sum32())
}

// jpegEnd es dónde acaba la imagen dentro de lo que sigue a su última cabecera.
func jpegEnd(b []byte) int {
	for i := 2; i+1 < len(b); i++ {
		if b[i] != 0xFF {
			continue
		}
		switch m := b[i+1]; {
		case m == 0xD9:
			return i + 2
		case m == 0 || m == 0xFF || m >= 0xD0 && m <= 0xD7 || m == 0x01:
		case i+4 <= len(b): // otra pasada (JPG progresivo): se salta su cabecera
			i += 1 + int(binary.BigEndian.Uint16(b[i+2:]))
		}
	}
	return 0
}

// --- WEBP ---

func webpChunk(out []byte, id string, body []byte) []byte {
	out = append(out, id...)
	out = binary.LittleEndian.AppendUint32(out, uint32(len(body)))
	out = append(out, body...)
	if len(body)%2 == 1 {
		out = append(out, 0)
	}
	return out
}

// webpWith añade el perfil de color y los datos de la foto a un WEBP recién hecho.
func webpWith(data []byte, w, h int, alpha bool, icc, exif []byte) []byte {
	if len(icc) == 0 && len(exif) == 0 || len(data) < 20 {
		return data
	}
	var image []byte
	for i := 12; i+8 <= len(data); {
		n := int(binary.LittleEndian.Uint32(data[i+4:]))
		if n < 0 || i+8+n > len(data) {
			return data
		}
		switch string(data[i : i+4]) {
		case "ALPH", "VP8 ", "VP8L":
			image = webpChunk(image, string(data[i:i+4]), data[i+8:i+8+n])
		case "ANIM", "ANMF":
			return data
		}
		i += 8 + n + n%2
	}
	return webpBox(image, w, h, alpha, icc, exif)
}

func webpBox(image []byte, w, h int, alpha bool, icc, exif []byte) []byte {
	var flags byte
	if len(icc) > 0 {
		flags |= 1 << 5
	}
	if alpha {
		flags |= 1 << 4
	}
	if len(exif) > 0 {
		flags |= 1 << 3
	}
	x := []byte{flags, 0, 0, 0, byte(w - 1), byte((w - 1) >> 8), byte((w - 1) >> 16), byte(h - 1), byte((h - 1) >> 8), byte((h - 1) >> 16)}
	body := webpChunk([]byte("WEBP"), "VP8X", x)
	if len(icc) > 0 {
		body = webpChunk(body, "ICCP", icc)
	}
	body = append(body, image...)
	if len(exif) > 0 {
		body = webpChunk(body, "EXIF", exif)
	}
	out := binary.LittleEndian.AppendUint32([]byte("RIFF"), uint32(len(body)))
	return append(out, body...)
}

// webpClean quita de un WEBP los datos de la foto y deja lo demás como está.
func webpClean(data, exif []byte) []byte {
	if len(data) < 20 {
		return nil
	}
	body := []byte("WEBP")
	flagsAt := -1
	for i := 12; i+8 <= len(data); {
		n := int(binary.LittleEndian.Uint32(data[i+4:]))
		if n < 0 || i+8+n > len(data) {
			return nil
		}
		id := string(data[i : i+4])
		if id == "VP8X" {
			flagsAt = len(body) + 8
		}
		if id != "EXIF" && id != "XMP " {
			body = webpChunk(body, id, data[i+8:i+8+n])
		}
		i += 8 + n + n%2
	}
	if flagsAt > 0 && flagsAt < len(body) {
		body[flagsAt] &^= 1<<3 | 1<<2
		if len(exif) > 0 {
			body[flagsAt] |= 1 << 3
			body = webpChunk(body, "EXIF", exif)
		}
	}
	return append(binary.LittleEndian.AppendUint32([]byte("RIFF"), uint32(len(body))), body...)
}

// PlaceText es el lugar en números, para enseñarlo («41,387, 2,170»).
func (p PhotoData) PlaceText() string {
	if p.Lat == 0 && p.Lon == 0 {
		return ""
	}
	return strings.ReplaceAll(fmt.Sprintf("%.3f / %.3f", p.Lat, p.Lon), ".", ",")
}
