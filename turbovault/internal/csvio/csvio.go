// Package csvio lee las contraseñas exportadas por otros gestores (Chrome,
// Edge, Firefox, Bitwarden, KeePass/KeePassXC, 1Password, LastPass, Proton
// Pass...) y escribe una exportación compatible con Chrome. De Bitwarden también lee el
// JSON, que además trae las tarjetas.
package csvio

import (
	"bytes"
	"encoding/csv"
	"errors"
	"fmt"
	"io"
	"strings"
	"unicode/utf8"
)

// Record es una entrada importada.
type Record struct {
	Title    string
	URLs     []string
	Username string
	Password string
	Notes    string
	TOTP     string
	Fav      bool
	Note     bool     // es una nota, no un inicio de sesión
	Tags     []string // la carpeta donde estaba
	Fields   []Field
	Card     *Card
	History  []Old
}

// Field es un campo extra.
type Field struct {
	Name, Value string
	Hidden      bool
}

// Result es lo que sale de leer un archivo.
type Result struct {
	Records []Record
	Source  string   // "Chrome", "Bitwarden"... o "CSV"
	Skipped int      // filas vacías
	Left    []string // filas con un nombre y nada más: no hay qué guardar, pero se dice cuáles
}

const maxFile = 64 << 20

var ErrNoHeader = errors.New("no se reconoce el archivo: la primera fila debe tener los nombres de las columnas (url, usuario, contraseña...)")

// Nombres de columna de cada gestor, en minúsculas.
var columns = map[string][]string{
	"title":    {"name", "title", "nombre", "título", "titulo", "account", "item name"},
	"url":      {"url", "login_uri", "website", "web site", "uri", "web", "sitio", "origin", "hostname", "login url", "urls"},
	"username": {"username", "login_username", "user", "login", "usuario", "nombre de usuario", "login name", "user name", "email"},
	"email":    {"email", "e-mail", "correo"},
	"password": {"password", "login_password", "contraseña", "contrasena", "pass", "clave"},
	"notes":    {"note", "notes", "extra", "comments", "notas", "nota", "comment"},
	"totp":     {"totp", "login_totp", "otpauth", "one-time password", "otp", "2fa", "otp secret"},
	"fav":      {"favorite", "fav", "favourite", "favorita"},
	"type":     {"type", "tipo"},
	"folder":   {"folder", "grouping", "group", "tags", "carpeta"},
	"fields":   {"fields"},
}

// Columnas que no dicen nada de la cuenta. Cualquier otra que no se conozca y traiga
// algo escrito se guarda como campo extra: así no se pierde.
var ignored = map[string]bool{
	"reprompt": true, "httprealm": true, "formactionorigin": true, "guid": true, "timecreated": true, "timelastused": true,
	"timepasswordchanged": true, "createtime": true, "modifytime": true, "vault": true, "archived": true, "icon": true,
	"last modified": true, "created": true, "modified": true, "uuid": true, "autotype": true, "scope": true,
}

func detectSource(h []string) string {
	has := func(s string) bool {
		for _, x := range h {
			if x == s {
				return true
			}
		}
		return false
	}
	switch {
	case has("login_uri") && has("login_password"):
		return "Bitwarden"
	case has("httprealm") || has("formactionorigin"):
		return "Firefox"
	case has("grouping") && has("extra"):
		return "LastPass"
	case has("group") && has("title"):
		return "KeePass"
	case has("otpauth"):
		return "1Password"
	case has("name") && has("url") && has("username") && has("password"):
		return "Chrome"
	}
	return "CSV"
}

// Read lee un CSV (detecta el separador, coma o punto y coma, y la cabecera) o la
// exportación en JSON de Bitwarden.
func Read(r io.Reader) (*Result, error) {
	raw, err := io.ReadAll(io.LimitReader(r, maxFile+1))
	if err != nil {
		return nil, err
	}
	if len(raw) > maxFile { // a medias no: lo que faltara se perdería con el archivo
		return nil, errors.New("ese archivo es demasiado grande para ser una lista de contraseñas")
	}
	raw = bytes.TrimPrefix(raw, []byte("\xef\xbb\xbf"))
	if !utf8.Valid(raw) {
		raw = latin1ToUTF8(raw)
	}
	if t := bytes.TrimSpace(raw); len(t) > 0 && t[0] == '{' {
		return readBitwarden(t)
	}
	first := string(raw)
	if i := strings.IndexByte(first, '\n'); i >= 0 {
		first = first[:i]
	}
	sep := ','
	if strings.Count(first, ";") > strings.Count(first, ",") {
		sep = ';'
	}
	rows, lines, err := cells(raw, sep, false)
	lax := err != nil
	if lax { // unas comillas sueltas en una contraseña, sin escribir como manda el formato
		if rows, lines, err = cells(raw, sep, true); err != nil {
			return nil, errors.New("no se puede leer ese archivo: vuelve a exportarlo")
		}
	}
	if len(rows) == 0 {
		return nil, ErrNoHeader
	}
	head := make([]string, len(rows[0]))
	for i, h := range rows[0] {
		head[i] = strings.ToLower(strings.TrimSpace(h))
	}
	idx := map[string]int{}
	for field, names := range columns {
		idx[field] = -1
		for _, n := range names {
			for i, h := range head {
				if h == n {
					idx[field] = i
					break
				}
			}
			if idx[field] >= 0 {
				break
			}
		}
	}
	if idx["password"] < 0 || (idx["url"] < 0 && idx["title"] < 0 && idx["username"] < 0) {
		return nil, ErrNoHeader
	}
	res := &Result{Source: detectSource(head)}
	get := func(row []string, f string) string {
		i := idx[f]
		if i < 0 || i >= len(row) {
			return ""
		}
		return unguard(strings.TrimSpace(row[i]))
	}
	getRaw := func(row []string, f string) string {
		i := idx[f]
		if i < 0 || i >= len(row) {
			return ""
		}
		return strings.TrimRight(row[i], "\r\n")
	}
	known := map[int]bool{}
	for _, i := range idx {
		known[i] = true
	}
	short := map[int]bool{idx["title"]: true, idx["username"]: true, idx["email"]: true, idx["password"]: true, idx["totp"]: true} // de una sola línea
	for n, row := range rows[1:] {
		if swallowed(row, len(head), sep, lax, short) {
			return nil, fmt.Errorf("el archivo está mal escrito en la línea %d: hay unas comillas sin cerrar y lo de debajo no se puede leer. No se ha traído nada. Vuelve a exportarlo o corrige esa línea", lines[n+1])
		}
		rec := Record{
			Title:    get(row, "title"),
			Username: get(row, "username"),
			Password: getRaw(row, "password"), // un espacio al principio o al final es parte de la contraseña
			Notes:    get(row, "notes"),
			TOTP:     get(row, "totp"),
		}
		rawURL := get(row, "url")
		kind := strings.ToLower(get(row, "type"))
		// LastPass guarda las notas como si fueran la web «http://sn».
		rec.Note = strings.EqualFold(rawURL, "http://sn") || kind == "note" || kind == "securenote" || kind == "nota"
		var apps []string
		if !strings.EqualFold(rawURL, "http://sn") {
			rec.URLs, apps = splitURLs(rawURL)
		}
		for _, u := range apps { // androidapp://…: no es una web, pero dice de qué app era
			rec.Fields = append(rec.Fields, Field{Name: "App", Value: u})
		}
		switch strings.ToLower(get(row, "fav")) {
		case "1", "true", "yes", "sí", "si":
			rec.Fav = true
		}
		if f := get(row, "folder"); f != "" && !strings.EqualFold(f, "root") {
			rec.Tags = []string{f}
		}
		if mail := get(row, "email"); mail != "" && !strings.EqualFold(mail, rec.Username) {
			if rec.Username == "" {
				rec.Username = mail
			} else {
				rec.Fields = append(rec.Fields, Field{Name: "Correo", Value: mail})
			}
		}
		rec.Fields = append(rec.Fields, bitwardenFields(get(row, "fields"))...)
		for i, h := range head {
			if known[i] || ignored[h] || i >= len(row) {
				continue
			}
			if v := unguard(strings.TrimSpace(row[i])); v != "" {
				name := strings.TrimSpace(rows[0][i])
				if name == "" {
					name = "Otro dato"
				}
				rec.Fields = append(rec.Fields, Field{Name: name, Value: v, Hidden: true})
			}
		}
		if rec.Password == "" && rec.Username == "" && rec.Notes == "" && rec.TOTP == "" && len(rec.URLs) == 0 && len(rec.Fields) == 0 {
			if rec.Title != "" {
				res.Left = append(res.Left, rec.Title)
			} else {
				res.Skipped++
			}
			continue
		}
		res.Records = append(res.Records, rec)
	}
	return res, nil
}

// cells lee las casillas de cada fila y en qué línea empieza.
func cells(raw []byte, sep rune, lazy bool) (rows [][]string, lines []int, err error) {
	cr := csv.NewReader(bytes.NewReader(raw))
	cr.Comma, cr.LazyQuotes, cr.FieldsPerRecord = sep, lazy, -1
	for {
		row, err := cr.Read()
		if err == io.EOF {
			return rows, lines, nil
		}
		if err != nil {
			return nil, nil, err
		}
		l, _ := cr.FieldPos(0)
		rows, lines = append(rows, row), append(lines, l)
	}
}

// swallowed: unas comillas sin cerrar han metido las filas de debajo dentro de una casilla.
// Hay que decirlo: si no, esas contraseñas se perderían sin que nadie se enterara. lax es
// que el archivo no está bien escrito; en uno que sí, una nota puede llevar lo que quiera.
func swallowed(row []string, cols int, sep rune, lax bool, short map[int]bool) bool {
	for i, c := range row {
		ls := strings.Split(c, "\n")
		if len(ls) == 1 || (!lax && !short[i]) {
			continue
		}
		if lax && (short[i] || len(row) != cols) {
			return true
		}
		most := cols - 1
		if short[i] {
			most = 2 // en una contraseña o un nombre, una línea con varias comas ya es otra fila
		}
		for _, l := range ls[1:] {
			if strings.Count(l, string(sep)) >= most {
				return true
			}
		}
	}
	return false
}

// splitURLs separa las webs que algunos gestores meten en la misma casilla (Bitwarden,
// con comas; otros, con saltos de línea). Una coma dentro de una dirección no separa:
// solo si detrás empieza otra. Lo que no es http(s) (androidapp://…) va aparte.
func splitURLs(s string) (webs, apps []string) {
	add := func(u string) {
		u = strings.TrimSpace(u)
		i := strings.Index(u, "://")
		switch {
		case u == "" || strings.EqualFold(u, "http://") || strings.EqualFold(u, "https://"):
		case i > 0 && !strings.EqualFold(u[:i], "http") && !strings.EqualFold(u[:i], "https"):
			apps = append(apps, u)
		default:
			webs = append(webs, u)
		}
	}
	for _, line := range strings.Split(s, "\n") {
		parts := strings.Split(line, ",")
		cur := parts[0]
		for _, p := range parts[1:] {
			if startsURL(strings.TrimSpace(p)) {
				add(cur)
				cur = p
			} else {
				cur += "," + p
			}
		}
		add(cur)
	}
	return webs, apps
}

func startsURL(s string) bool {
	i := strings.Index(s, "://")
	if i > 0 {
		return !strings.ContainsAny(s[:i], "/?=& ")
	}
	host := s
	if j := strings.IndexAny(host, "/:?"); j >= 0 {
		host = host[:j]
	}
	k := strings.LastIndexByte(host, '.')
	return k > 0 && k < len(host)-1 && !strings.ContainsAny(host, " =&%")
}

// bitwardenFields lee la casilla «fields»: una línea «nombre: valor» por campo. Una línea
// sin nombre es la continuación del valor anterior.
func bitwardenFields(s string) []Field {
	var out []Field
	for _, l := range strings.Split(strings.ReplaceAll(s, "\r", ""), "\n") {
		if strings.TrimSpace(l) == "" {
			continue
		}
		name, val, ok := strings.Cut(l, ": ")
		if !ok && strings.HasSuffix(l, ":") {
			name, ok = strings.TrimSuffix(l, ":"), true
		}
		switch {
		case ok:
			out = append(out, Field{Name: strings.TrimSpace(name), Value: strings.TrimSpace(val), Hidden: true})
		case len(out) > 0:
			out[len(out)-1].Value += "\n" + l
		default:
			out = append(out, Field{Name: "Campo", Value: strings.TrimSpace(l), Hidden: true})
		}
	}
	return out
}

func latin1ToUTF8(b []byte) []byte {
	var out bytes.Buffer
	for _, c := range b {
		out.WriteRune(rune(c))
	}
	return out.Bytes()
}

// Write escribe una exportación con las columnas de Chrome más notas, 2FA y las que
// también entiende Bitwarden (favorita, tipo y campos). Las webs de más van en la nota:
// así las ve cualquier gestor, aunque solo admita una.
//
// Una celda que empieza por =, @, + o - es una fórmula para Excel o LibreOffice:
// un título o una nota puestos por una web («=HYPERLINK(…)») se ejecutarían al
// abrir el CSV. Esas celdas van con un apóstrofo delante (Excel lo oculta y lo trata
// como texto). La contraseña y el 2FA no se tocan, para que se importen bien en
// otros gestores; un teléfono como +34 600… tampoco, porque no es una fórmula.
func Write(w io.Writer, recs []Record) error {
	cw := csv.NewWriter(w)
	if err := cw.Write([]string{"name", "url", "username", "password", "note", "totp", "favorite", "type"}); err != nil {
		return err
	}
	for _, r := range recs {
		url, fav, kind := "", "", "login"
		if len(r.URLs) > 0 {
			url = r.URLs[0]
		}
		if r.Fav {
			fav = "1"
		}
		if r.Note {
			kind = "note"
		}
		note := r.Notes
		var more []string
		if len(r.URLs) > 1 {
			more = append(more, "Otras webs: "+strings.Join(r.URLs[1:], ", "))
		}
		for _, f := range r.Fields {
			more = append(more, f.Name+": "+f.Value)
		}
		if len(more) > 0 {
			if note != "" {
				note += "\n\n"
			}
			note += strings.Join(more, "\n")
		}
		if err := cw.Write([]string{guard(r.Title), guard(url), guard(r.Username), r.Password, guard(note), r.TOTP, fav, kind}); err != nil {
			return err
		}
	}
	cw.Flush()
	return cw.Error()
}

// formula: Excel lo tomaría como fórmula al abrir el CSV.
func formula(s string) bool {
	if s == "" {
		return false
	}
	switch s[0] {
	case '=', '@', '\t', '\r':
		return true
	case '+', '-':
		// +34 600 111 222 o -5: números, no fórmulas.
		for _, r := range s[1:] {
			if (r < '0' || r > '9') && r != ' ' && r != '.' && r != ',' {
				return true
			}
		}
	}
	return false
}

func guard(s string) string {
	if formula(s) {
		return "'" + s
	}
	return s
}

// unguard quita el apóstrofo que pone guard (al volver a importar una exportación).
func unguard(s string) string {
	if strings.HasPrefix(s, "'") && formula(s[1:]) {
		return s[1:]
	}
	return s
}
