package docs

import (
	"io"
	"os"
	"strings"
	"time"
)

// PhotoTaken dice cuándo se hizo una foto, si lo lleva apuntado. Solo lee el principio del
// archivo, que es donde va: se pregunta por cientos de fotos seguidas.
func PhotoTaken(path string) (time.Time, bool) {
	f, err := os.Open(path)
	if err != nil {
		return time.Time{}, false
	}
	defer f.Close()
	data, _ := io.ReadAll(io.LimitReader(f, 1<<20))
	if len(data) < 32 {
		return time.Time{}, false
	}
	t := rawExif(data, sniff(data[:32]))
	bo := tiffOrder(t)
	if bo == nil {
		return time.Time{}, false
	}
	var shot, saved string
	tiffWalk(t, bo, int(bo.Uint32(t[4:])), 0, func(e int, tag uint16) {
		if tag != 0x9003 && tag != 0x9004 || bo.Uint16(t[e+2:]) != 2 {
			return
		}
		n, at := int(bo.Uint32(t[e+4:])), int(bo.Uint32(t[e+8:]))
		if n < 19 || n > 64 || at < 0 || at+n > len(t) {
			return
		}
		if s := strings.TrimRight(string(t[at:at+n]), "\x00 "); tag == 0x9003 {
			shot = s
		} else {
			saved = s
		}
	})
	for _, s := range []string{shot, saved} {
		if len(s) >= 19 {
			if d, err := time.ParseInLocation("2006:01:02 15:04:05", s[:19], time.Local); err == nil && d.Year() > 1900 {
				return d, true
			}
		}
	}
	return time.Time{}, false
}
