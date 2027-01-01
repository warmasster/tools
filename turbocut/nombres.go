package main

import (
	"bytes"
	"unicode"
	"unicode/utf8"
)

// Comparar y buscar nombres como lo haría una persona: sin distinguir mayúsculas ni tildes, y
// con los números por lo que valen (foto 2 va antes que foto 10).

// plainRune quita la tilde (o la diéresis, la virgulilla…) de una letra ya en minúscula.
func plainRune(r rune) rune {
	switch {
	case r < 0xDF:
		return r
	case r >= 'à' && r <= 'å', r == 'ā', r == 'ă', r == 'ą':
		return 'a'
	case r == 'ç', r == 'ć', r == 'č', r == 'ĉ', r == 'ċ':
		return 'c'
	case r >= 'è' && r <= 'ë', r == 'ē', r == 'ĕ', r == 'ė', r == 'ę', r == 'ě':
		return 'e'
	case r >= 'ì' && r <= 'ï', r == 'ī', r == 'ĭ', r == 'į', r == 'ı':
		return 'i'
	case r == 'ñ', r == 'ń', r == 'ň', r == 'ņ':
		return 'n'
	case r >= 'ò' && r <= 'ö', r == 'ø', r == 'ō', r == 'ŏ', r == 'ő':
		return 'o'
	case r >= 'ù' && r <= 'ü', r == 'ū', r == 'ŭ', r == 'ů', r == 'ű', r == 'ų':
		return 'u'
	case r == 'ý', r == 'ÿ':
		return 'y'
	case r == 'š', r == 'ś', r == 'ş', r == 'ș':
		return 's'
	case r == 'ž', r == 'ź', r == 'ż':
		return 'z'
	}
	return r
}

// plainName deja un nombre en minúsculas y sin tildes, también las que van sueltas detrás de
// la letra (así las guardan los Mac).
func plainName(dst, name []byte) []byte {
	for i := 0; i < len(name); {
		if c := name[i]; c < utf8.RuneSelf {
			if c >= 'A' && c <= 'Z' {
				c += 'a' - 'A'
			}
			dst = append(dst, c)
			i++
			continue
		}
		r, n := utf8.DecodeRune(name[i:])
		i += n
		if r >= 0x300 && r <= 0x36F {
			continue
		}
		dst = utf8.AppendRune(dst, plainRune(unicode.ToLower(r)))
	}
	return dst
}

// isASCII va de ocho en ocho letras: se pregunta por cada nombre del disco.
func isASCII(b []byte) bool {
	for ; len(b) >= 8; b = b[8:] {
		if le64(b, 0)&0x8080808080808080 != 0 {
			return false
		}
	}
	for _, c := range b {
		if c >= utf8.RuneSelf {
			return false
		}
	}
	return true
}

// matchName dice si un nombre encaja entero con un patrón de los de Windows: «*» vale por
// cualquier cosa y «?» por una letra. Los dos van en minúsculas y sin tildes.
func matchName(name, pattern []byte) bool {
	star, back := -1, 0
	n, p := 0, 0
	for n < len(name) {
		switch {
		case p < len(pattern) && pattern[p] == '*':
			star, back = p, n
			p++
		case p < len(pattern) && pattern[p] == '?':
			_, w := utf8.DecodeRune(name[n:])
			n += w
			p++
		case p < len(pattern) && pattern[p] == name[n]:
			n++
			p++
		case star >= 0: // no encaja: el último asterisco se come una letra más
			back++
			n, p = back, star+1
		default:
			return false
		}
	}
	for p < len(pattern) && pattern[p] == '*' {
		p++
	}
	return p == len(pattern)
}

// compareNames ordena dos nombres en minúsculas: negativo si x va antes que y.
func compareNames(x, y []byte) int {
	i, j := 0, 0
	for i < len(x) && j < len(y) {
		a, b := x[i], y[j]
		if a >= '0' && a <= '9' && b >= '0' && b <= '9' {
			ni, nj := i, j
			for ni < len(x) && x[ni] >= '0' && x[ni] <= '9' {
				ni++
			}
			for nj < len(y) && y[nj] >= '0' && y[nj] <= '9' {
				nj++
			}
			dx, dy := bytes.TrimLeft(x[i:ni], "0"), bytes.TrimLeft(y[j:nj], "0")
			if len(dx) != len(dy) {
				return len(dx) - len(dy)
			}
			if c := bytes.Compare(dx, dy); c != 0 {
				return c
			}
			i, j = ni, nj
			continue
		}
		if a < utf8.RuneSelf && b < utf8.RuneSelf {
			if a != b {
				return int(a) - int(b)
			}
			i++
			j++
			continue
		}
		ra, wa := utf8.DecodeRune(x[i:])
		rb, wb := utf8.DecodeRune(y[j:])
		if ra, rb = plainRune(ra), plainRune(rb); ra != rb {
			return int(ra) - int(rb)
		}
		i += wa
		j += wb
	}
	if c := (len(x) - i) - (len(y) - j); c != 0 {
		return c
	}
	return bytes.Compare(x, y) // solo se distinguen en las tildes o en los ceros de delante
}
