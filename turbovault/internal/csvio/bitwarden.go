package csvio

import (
	"encoding/json"
	"errors"
	"strings"
	"time"
)

// Card son los datos de una tarjeta importada (solo el JSON de Bitwarden las trae).
type Card struct{ Holder, Number, ExpMonth, ExpYear, CVC string }

// Old es una contraseña anterior.
type Old struct {
	Password string
	Until    int64
}

var errEncrypted = errors.New("ese archivo está cifrado por Bitwarden. Al exportar, elige el formato «.json» normal (no «.json (Encrypted)»)")

type bwItem struct {
	Type       int      `json:"type"`
	Name       string   `json:"name"`
	Notes      *string  `json:"notes"`
	Favorite   bool     `json:"favorite"`
	FolderID   *string  `json:"folderId"`
	DeletedAt  *string  `json:"deletedDate"`
	Collection []string `json:"collectionIds"`
	Fields     []struct {
		Name  *string `json:"name"`
		Value *string `json:"value"`
		Type  int     `json:"type"` // 0 texto, 1 oculto, 2 casilla, 3 enlazado
	} `json:"fields"`
	Login *struct {
		URIs []struct {
			URI *string `json:"uri"`
		} `json:"uris"`
		Username *string           `json:"username"`
		Password *string           `json:"password"`
		TOTP     *string           `json:"totp"`
		Passkeys []json.RawMessage `json:"fido2Credentials"`
	} `json:"login"`
	Card *struct {
		Holder *string `json:"cardholderName"`
		Number *string `json:"number"`
		Month  *string `json:"expMonth"`
		Year   *string `json:"expYear"`
		Code   *string `json:"code"`
	} `json:"card"`
	Identity map[string]any `json:"identity"`
	SSH      map[string]any `json:"sshKey"`
	History  []struct {
		Date     string `json:"lastUsedDate"`
		Password string `json:"password"`
	} `json:"passwordHistory"`
}

// Nombres en español de los datos de una identidad y de una clave SSH.
var bwNames = [][2]string{
	{"title", "Tratamiento"}, {"firstName", "Nombre"}, {"middleName", "Segundo nombre"}, {"lastName", "Apellidos"},
	{"username", "Usuario"}, {"company", "Empresa"}, {"email", "Correo"}, {"phone", "Teléfono"},
	{"address1", "Dirección"}, {"address2", "Dirección (2)"}, {"address3", "Dirección (3)"}, {"postalCode", "Código postal"},
	{"city", "Ciudad"}, {"state", "Provincia"}, {"country", "País"},
	{"ssn", "Seguridad social"}, {"passportNumber", "Pasaporte"}, {"licenseNumber", "Permiso de conducir"},
	{"privateKey", "Clave privada"}, {"publicKey", "Clave pública"}, {"keyFingerprint", "Huella de la clave"},
}

var bwSecret = map[string]bool{"ssn": true, "passportNumber": true, "licenseNumber": true, "privateKey": true}

func str(p *string) string {
	if p == nil {
		return ""
	}
	return strings.TrimSpace(*p)
}

// readBitwarden lee la exportación en JSON, que a diferencia del CSV trae las tarjetas y
// las contraseñas anteriores.
func readBitwarden(raw []byte) (*Result, error) {
	var f struct {
		Encrypted   bool `json:"encrypted"`
		Folders     []struct{ ID, Name string }
		Collections []struct{ ID, Name string }
		Items       []bwItem `json:"items"`
	}
	if err := json.Unmarshal(raw, &f); err != nil {
		return nil, errors.New("ese JSON no se puede leer: puede estar cortado o ser de otro programa. Vuelve a exportarlo")
	}
	if f.Encrypted {
		return nil, errEncrypted
	}
	if f.Items == nil {
		return nil, errors.New("ese JSON no es una exportación de Bitwarden")
	}
	folders := map[string]string{}
	for _, x := range append(f.Folders, f.Collections...) {
		folders[x.ID] = x.Name
	}
	res := &Result{Source: "Bitwarden"}
	for _, it := range f.Items {
		if str(it.DeletedAt) != "" { // estaba en su papelera
			res.Skipped++
			continue
		}
		rec := Record{Title: strings.TrimSpace(it.Name), Fav: it.Favorite}
		if it.Notes != nil {
			rec.Notes = strings.TrimRight(*it.Notes, "\r\n ")
		}
		for _, id := range append([]string{str(it.FolderID)}, it.Collection...) {
			if n := folders[id]; n != "" {
				rec.Tags = append(rec.Tags, n)
			}
		}
		for _, x := range it.Fields {
			name, val := str(x.Name), str(x.Value)
			if x.Type == 3 || (name == "" && val == "") { // enlazado: apunta a otro dato que ya viene
				continue
			}
			if x.Type == 2 {
				val = map[string]string{"true": "Sí", "false": "No"}[strings.ToLower(val)]
			}
			if name == "" {
				name = "Campo"
			}
			rec.Fields = append(rec.Fields, Field{Name: name, Value: val, Hidden: x.Type == 1})
		}
		switch {
		case it.Type == 1 && it.Login != nil:
			l := it.Login
			rec.Username, rec.TOTP = str(l.Username), str(l.TOTP)
			if l.Password != nil {
				rec.Password = *l.Password
			}
			for _, u := range l.URIs {
				webs, apps := splitURLs(str(u.URI))
				rec.URLs = append(rec.URLs, webs...)
				for _, a := range apps {
					rec.Fields = append(rec.Fields, Field{Name: "App", Value: a})
				}
			}
			for _, h := range it.History {
				if h.Password != "" {
					t, _ := time.Parse(time.RFC3339, h.Date)
					rec.History = append(rec.History, Old{Password: h.Password, Until: max(0, t.Unix())})
				}
			}
			if len(l.Passkeys) > 0 {
				res.Left = append(res.Left, rec.Title+" (su llave de acceso no se puede sacar de Bitwarden; lo demás sí entra)")
			}
		case it.Type == 3 && it.Card != nil:
			c := it.Card
			rec.Card = &Card{Holder: str(c.Holder), Number: str(c.Number), ExpMonth: str(c.Month), ExpYear: str(c.Year), CVC: str(c.Code)}
			if *rec.Card == (Card{}) && rec.Notes == "" && len(rec.Fields) == 0 {
				res.Left = append(res.Left, rec.Title)
				continue
			}
		default: // notas, identidades, claves SSH y lo que inventen
			rec.Note = true
			for _, n := range bwNames {
				for _, m := range []map[string]any{it.Identity, it.SSH} {
					if v, _ := m[n[0]].(string); strings.TrimSpace(v) != "" {
						rec.Fields = append(rec.Fields, Field{Name: n[1], Value: strings.TrimSpace(v), Hidden: bwSecret[n[0]]})
					}
				}
			}
		}
		if rec.Card == nil && rec.Password == "" && rec.Username == "" && rec.Notes == "" && rec.TOTP == "" && len(rec.URLs) == 0 && len(rec.Fields) == 0 {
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
