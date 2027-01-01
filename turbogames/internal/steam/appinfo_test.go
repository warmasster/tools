package steam

import (
	"encoding/binary"
	"fmt"
	"strings"
	"testing"
)

// appinfoDe escribe un appinfo.vdf de la versión que se diga, con otros bloques antes y
// después de "common" y con un "common" que no cabe en el primer trozo que se lee.
func appinfoDe(version uint32, fichas int) []byte {
	var keys []string
	key := func(b []byte, k string) []byte {
		if version != appInfoV29 {
			return append(append(b, k...), 0)
		}
		for i, x := range keys {
			if x == k {
				return binary.LittleEndian.AppendUint32(b, uint32(i))
			}
		}
		keys = append(keys, k)
		return binary.LittleEndian.AppendUint32(b, uint32(len(keys)-1))
	}
	u32 := func(b []byte, v uint32) []byte { return binary.LittleEndian.AppendUint32(b, v) }
	obj := func(b []byte, k string) []byte { return key(append(b, 0), k) }
	str := func(b []byte, k, v string) []byte { return append(append(key(append(b, 1), k), v...), 0) }
	b := u32(u32(nil, version), 1)
	if version == appInfoV29 {
		b = append(b, make([]byte, 8)...)
	}
	hdr := 40
	if version != appInfoV27 {
		hdr = 60
	}
	for i := 1; i <= fichas; i++ {
		kv := obj(nil, "appinfo")
		kv = u32(key(append(kv, 2), "appid"), uint32(i))
		kv = append(key(append(kv, 7), "token"), make([]byte, 8)...)
		kv = append(key(append(kv, 5), "ancho"), 'a', 0, 0, 0)
		kv = obj(kv, "antes")
		kv = obj(kv, "dentro")
		kv = append(str(kv, "common", "no es este"), 8, 8)
		kv = obj(kv, "common")
		if i%3 == 0 { // no cabe en el primer trozo
			kv = str(kv, "relleno", strings.Repeat("x", appInfoChunk+100))
		}
		kv = str(kv, "name", fmt.Sprintf("Juego %d", i))
		kv = str(kv, "type", "Game")
		kv = append(kv, 8)
		kv = obj(kv, "depots")
		kv = append(str(kv, "x", strings.Repeat("y", 500*(i%5))), 8)
		kv = append(kv, 8, 8)
		b = u32(u32(b, uint32(i)), uint32(hdr+len(kv)))
		b = append(append(b, make([]byte, hdr)...), kv...)
	}
	b = u32(b, 0)
	if version == appInfoV29 {
		binary.LittleEndian.PutUint64(b[8:], uint64(len(b)))
		b = u32(b, uint32(len(keys)))
		for _, k := range keys {
			b = append(append(b, k...), 0)
		}
	}
	return b
}

func TestAppInfo(t *testing.T) {
	for _, v := range []uint32{appInfoV27, appInfoV28, appInfoV29} {
		b := appinfoDe(v, 40)
		m, err := parseAppInfo(b)
		if err != nil || len(m) != 40 {
			t.Fatalf("%#x: %d fichas, %v", v, len(m), err)
		}
		for id, a := range m {
			if a.Name != fmt.Sprintf("Juego %d", id) || a.Type != "game" {
				t.Fatalf("%#x: la %d sale %+v", v, id, a)
			}
		}
		// a medio escribir: ni se cuelga ni se cae, y vale lo que dé tiempo a leer
		for n := 0; n < len(b); n += 997 {
			_, _ = parseAppInfo(b[:n])
		}
	}
	if m, err := parseAppInfo(appinfoDe(appInfoV28, 40)[:20000]); err == nil || len(m) == 0 {
		t.Fatalf("cortado: %d fichas, %v", len(m), err)
	}
}
