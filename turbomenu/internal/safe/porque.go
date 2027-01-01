package safe

import (
	"fmt"
	"strings"
	"time"
)

var meses = [...]string{"enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"}

// cuando dice un día como se diría hablando. Vacío si no se sabe.
func cuando(t, now time.Time) string {
	if t.IsZero() || t.Year() < 1980 {
		return ""
	}
	t = t.In(now.Location())
	dia := func(x time.Time) time.Time { return time.Date(x.Year(), x.Month(), x.Day(), 12, 0, 0, 0, x.Location()) }
	switch d := int(dia(now).Sub(dia(t)).Hours()+12) / 24; {
	case d < 0:
		return ""
	case d == 0:
		return "hoy"
	case d == 1:
		return "ayer"
	case d < 7:
		return fmt.Sprintf("hace %d días", d)
	}
	s := fmt.Sprintf("el %d de %s", t.Day(), meses[t.Month()-1])
	if t.Year() != now.Year() {
		s += fmt.Sprintf(" de %d", t.Year())
	}
	return s
}

// porque explica el veredicto en dos o tres frases, sin repetir la principal.
func porque(e Evidence, v Verdict, now time.Time) []string {
	out := []string{}
	frase := func(s string) {
		s = strings.TrimRight(s, ". ")
		if s == "" || strings.EqualFold(s, v.Summary) || len(out) == 3 {
			return
		}
		out = append(out, strings.ToUpper(s[:1])+s[1:]+".")
	}
	sig, def, o := e.Signature, e.Defender, e.Origin
	sinFirma := sig != nil && sig.Status == SignUnsigned && Signable(e.Path)
	deInternet := o != nil && o.Marked && o.ZoneID >= 3
	dudoso := v.Level == Unknown // su frase ya cuenta la firma y de dónde vino

	// Lo que no es ni la firma ni Defender limpio ni el origen: antivirus en la nube, avisos…
	for _, r := range v.Reasons {
		if sig != nil && r == sig.Summary && (sig.Status == SignValid || sig.Status == SignUnsigned) ||
			def != nil && r == def.Summary && (def.Clean || !def.Available) || o != nil && r == o.Summary || e.VirusTotal != nil && !e.VirusTotal.Found && r == e.VirusTotal.Summary {
			continue
		}
		frase(r)
	}

	var partes []string
	if sinFirma && !dudoso {
		partes = append(partes, "no está firmado")
	}
	if sig != nil && sig.Status == SignValid && sig.Summary != v.Summary && sig.Signer != "" {
		partes = append(partes, "está firmado por "+sig.Signer)
	}
	if deInternet {
		c := cuando(o.Created, now)
		switch {
		case dudoso && c != "":
			partes = append(partes, "llegó "+c)
		case dudoso:
		case o.Site != "":
			partes = append(partes, strings.TrimSpace("se descargó de "+o.Site+" "+c))
		default:
			partes = append(partes, strings.TrimSpace("llegó de internet "+c))
		}
	}
	frase(strings.Join(partes, " y "))

	switch {
	case def != nil && def.Available && def.Clean && sinFirma && dudoso:
		frase(def.Summary + ", pero sin firma no se sabe quién lo ha hecho")
	case def != nil && (def.Clean || !def.Available):
		frase(def.Summary)
	}
	return out
}
