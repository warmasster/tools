package csvio

import (
	"reflect"
	"strings"
	"testing"
)

const bwJSON = `{
  "encrypted": false,
  "folders": [{"id": "f1", "name": "Trabajo"}],
  "items": [
    {"type": 1, "name": "Tienda", "notes": "una\nnota", "favorite": true, "folderId": "f1",
     "fields": [{"name": "PIN", "value": "12", "type": 1}, {"name": "Socio", "value": "true", "type": 2}, {"name": "Enlazado", "value": null, "type": 3}],
     "login": {"uris": [{"match": null, "uri": "https://tienda.example"}, {"uri": "androidapp://com.tienda"}], "username": "ana", "password": " con espacio ", "totp": "JBSWY3DPEHPK3PXP"},
     "passwordHistory": [{"lastUsedDate": "2025-03-01T10:00:00.000Z", "password": "la-de-antes"}]},
    {"type": 1, "name": "Con llave", "login": {"username": "b", "password": "x", "uris": null, "fido2Credentials": [{"credentialId": "z"}]}},
    {"type": 2, "name": "Nota", "notes": "texto", "secureNote": {"type": 0}},
    {"type": 3, "name": "Visa", "card": {"cardholderName": "ANA", "brand": "Visa", "number": "4111 1111 1111 1111", "expMonth": "8", "expYear": "2030", "code": "123"}},
    {"type": 4, "name": "Yo", "identity": {"firstName": "Ana", "passportNumber": "X1", "city": null}},
    {"type": 5, "name": "Servidor", "sshKey": {"privateKey": "PRIV", "publicKey": "PUB"}},
    {"type": 1, "name": "Vacía", "login": {}},
    {"type": 1, "name": "En su papelera", "deletedDate": "2025-01-01T00:00:00Z", "login": {"password": "x"}}
  ]
}`

func TestBitwardenJSON(t *testing.T) {
	r, err := Read(strings.NewReader("\xef\xbb\xbf" + bwJSON))
	if err != nil {
		t.Fatal(err)
	}
	if r.Source != "Bitwarden" || len(r.Records) != 6 || r.Skipped != 1 || len(r.Left) != 2 {
		t.Fatalf("%+v", r)
	}
	want := Record{Title: "Tienda", URLs: []string{"https://tienda.example"}, Username: "ana", Password: " con espacio ", Notes: "una\nnota", TOTP: "JBSWY3DPEHPK3PXP",
		Fav: true, Tags: []string{"Trabajo"}, History: []Old{{"la-de-antes", 1740823200}},
		Fields: []Field{{"PIN", "12", true}, {"Socio", "Sí", false}, {"App", "androidapp://com.tienda", false}}}
	if !reflect.DeepEqual(r.Records[0], want) {
		t.Errorf("inicio de sesión:\n%+v\n%+v", r.Records[0], want)
	}
	if !strings.HasPrefix(r.Left[0], "Con llave") || r.Left[1] != "Vacía" {
		t.Errorf("lo que se queda fuera: %q", r.Left)
	}
	if n := r.Records[2]; !n.Note || n.Notes != "texto" {
		t.Errorf("nota: %+v", n)
	}
	if c := r.Records[3].Card; c == nil || *c != (Card{"ANA", "4111 1111 1111 1111", "8", "2030", "123"}) {
		t.Errorf("tarjeta: %+v", r.Records[3])
	}
	if x := r.Records[4]; !x.Note || !reflect.DeepEqual(x.Fields, []Field{{"Nombre", "Ana", false}, {"Pasaporte", "X1", true}}) {
		t.Errorf("identidad: %+v", x)
	}
	if x := r.Records[5]; len(x.Fields) != 2 || !x.Fields[0].Hidden {
		t.Errorf("clave SSH: %+v", x)
	}
}

func TestBadJSON(t *testing.T) {
	for in, want := range map[string]string{
		`{"encrypted": true, "data": "2.x"}`: "cifrado",
		`{"items": [`:                        "cortado",
		`{"otra": "cosa"}`:                   "no es una exportación de Bitwarden",
	} {
		if _, err := Read(strings.NewReader(in)); err == nil || !strings.Contains(err.Error(), want) {
			t.Errorf("%s: %v", in, err)
		}
	}
	if _, err := Read(strings.NewReader("name,password\n\"a\"b\"c,1\n\"sin cerrar")); err != nil && strings.Contains(err.Error(), "quote") {
		t.Errorf("error en inglés: %v", err)
	}
}
