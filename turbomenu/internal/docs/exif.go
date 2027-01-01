package docs

// Datos de la foto (fecha, lugar, cámara…): se copian del original al JPG nuevo. Sin
// ellos la galería del móvil o del PC pone una foto de hace años en el día de hoy.

import (
	"bytes"
	"encoding/binary"
)

var exifHeader = []byte("Exif\x00\x00")

// photoExif devuelve el bloque de datos (formato TIFF) de una foto JPG, HEIC, AVIF o WEBP.
func photoExif(data []byte, format string) []byte {
	switch format {
	case "jpeg":
		return parseJPEGMeta(data).exif
	case "heic", "avif":
		// Va suelto dentro del archivo, detrás de «Exif\0\0». Se mira que de verdad
		// empiece como un bloque de datos: esas letras podrían salir por casualidad.
		for from := 0; ; {
			i := bytes.Index(data[from:], exifHeader)
			if i < 0 {
				return nil
			}
			from += i + len(exifHeader)
			t := data[from:min(len(data), from+65535)]
			if tiffOrder(t) != nil && exifOrientationSafe(t) {
				return t
			}
		}
	case "webp":
		for i := 12; i+8 <= len(data); {
			l := int(binary.LittleEndian.Uint32(data[i+4:]))
			if l < 0 || i+8+l > len(data) {
				return nil
			}
			if string(data[i:i+4]) == "EXIF" {
				return bytes.TrimPrefix(data[i+8:i+8+l], exifHeader)
			}
			i += 8 + l + l%2
		}
	}
	return nil
}

func tiffOrder(t []byte) binary.ByteOrder {
	if len(t) < 8 {
		return nil
	}
	switch string(t[:4]) {
	case "II*\x00":
		return binary.LittleEndian
	case "MM\x00*":
		return binary.BigEndian
	}
	return nil
}

func exifOrientationSafe(t []byte) bool {
	_, _, ok := tiffWalk(t, tiffOrder(t), int(tiffOrder(t).Uint32(t[4:])), 0, nil)
	return ok
}

// Lo que ocupa cada tipo de dato de TIFF.
var tiffSize = [...]int{0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8, 4}

// tiffWalk recorre una tabla del bloque y las que cuelgan de ella (cámara, lugar…).
// Devuelve dónde acaba lo último que usan y dónde empieza la tabla siguiente.
func tiffWalk(t []byte, bo binary.ByteOrder, off, depth int, visit func(entry int, tag uint16)) (end, next int, ok bool) {
	if off < 8 || off+2 > len(t) || depth > 4 {
		return 0, 0, false
	}
	n := int(bo.Uint16(t[off:]))
	end = off + 2 + n*12 + 4
	if n == 0 || end > len(t) {
		return 0, 0, false
	}
	next = int(bo.Uint32(t[end-4:]))
	for k := range n {
		e := off + 2 + k*12
		tag, typ, cnt := bo.Uint16(t[e:]), int(bo.Uint16(t[e+2:])), int(bo.Uint32(t[e+4:]))
		if visit != nil {
			visit(e, tag)
		}
		if typ < 1 || typ >= len(tiffSize) || cnt < 0 || cnt > len(t) {
			continue
		}
		at := int(bo.Uint32(t[e+8:]))
		if size := cnt * tiffSize[typ]; size > 4 && at+size <= len(t) {
			end = max(end, at+size)
		}
		if tag == 0x8769 || tag == 0x8825 || tag == 0xA005 { // cámara, lugar, compatibilidad
			if e2, _, ok := tiffWalk(t, bo, at, depth+1, visit); ok {
				end = max(end, e2)
			}
		}
	}
	return end, next, true
}

// exifFor prepara los datos para la imagen nueva, de w × h y ya puesta derecha: la
// orientación pasa a normal y se quita la miniatura vieja. nil si no hay o están mal.
func exifFor(src []byte, w, h int) []byte {
	bo := tiffOrder(src)
	if bo == nil {
		return nil
	}
	t := append([]byte(nil), src...)
	first := int(bo.Uint32(t[4:]))
	put := func(e int, v uint32) { // como un número suelto, en el tipo que ya tenga
		if bo.Uint32(t[e+4:]) != 1 {
			return
		}
		switch bo.Uint16(t[e+2:]) {
		case 3:
			if v <= 0xFFFF {
				bo.PutUint16(t[e+8:], uint16(v))
				bo.PutUint16(t[e+10:], 0)
			}
		case 4:
			bo.PutUint32(t[e+8:], v)
		}
	}
	end, next, ok := tiffWalk(t, bo, first, 0, func(e int, tag uint16) {
		switch tag {
		case 0x0112:
			put(e, 1)
		case 0xA002, 0x0100:
			put(e, uint32(w))
		case 0xA003, 0x0101:
			put(e, uint32(h))
		}
	})
	if !ok {
		return nil
	}
	if next != 0 {
		n := int(bo.Uint16(t[first:]))
		bo.PutUint32(t[first+2+n*12:], 0)
	}
	// La miniatura suele ir detrás de todo lo demás: se corta.
	if next == 0 || next >= end {
		t = t[:min(len(t), max(end, 8))]
	}
	if len(t)+len(exifHeader)+2 > 65535 {
		return nil
	}
	return t
}

// withExif mete los datos de la foto en un JPG recién codificado (detrás de la cabecera).
func withExif(jpg, exif []byte) []byte {
	if len(exif) == 0 || len(jpg) < 4 || jpg[2] != 0xFF {
		return jpg
	}
	at := 2
	if jpg[3] == 0xE0 {
		at = 4 + int(binary.BigEndian.Uint16(jpg[4:]))
	}
	n := len(exif) + len(exifHeader) + 2
	out := make([]byte, 0, len(jpg)+n+2)
	out = append(out, jpg[:at]...)
	out = append(out, 0xFF, 0xE1, byte(n>>8), byte(n))
	out = append(append(out, exifHeader...), exif...)
	return append(out, jpg[at:]...)
}
