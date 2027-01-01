package csvio

import (
	"bytes"
	"reflect"
	"strings"
	"testing"
)

func read(t *testing.T, in string) *Result {
	t.Helper()
	r, err := Read(strings.NewReader(in))
	if err != nil {
		t.Fatal(err)
	}
	return r
}

// Lo que traen otros gestores llega entero: después se borra el archivo original.
func TestBitwardenEntero(t *testing.T) {
	r := read(t, "folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp\n"+
		"Casa,1,login,Google,una nota,\"PIN: 1234\nPregunta: el perro\",0,\"https://google.com,https://youtube.com/a,b,androidapp://com.google\",ana,clave,\n"+
		",,login,Solo 2FA,,,0,,,,JBSWY3DPEHPK3PXP\n"+
		",,login,Solo web,,,0,https://foro.es,,,\n"+
		",,note,Wifi,Clave: alcachofa,,0,,,,\n"+
		",,login,Sin nada,,,0,,,,\n"+
		",,,,,,,,,,\n")
	if len(r.Records) != 4 || r.Skipped != 1 || !reflect.DeepEqual(r.Left, []string{"Sin nada"}) {
		t.Fatalf("%d registros, %d vacías, fuera %q", len(r.Records), r.Skipped, r.Left)
	}
	g := r.Records[0]
	if !reflect.DeepEqual(g.URLs, []string{"https://google.com", "https://youtube.com/a,b"}) || !g.Fav || !reflect.DeepEqual(g.Tags, []string{"Casa"}) {
		t.Fatalf("%+v", g)
	}
	want := []Field{{Name: "App", Value: "androidapp://com.google"}, {Name: "PIN", Value: "1234", Hidden: true}, {Name: "Pregunta", Value: "el perro", Hidden: true}}
	if !reflect.DeepEqual(g.Fields, want) {
		t.Fatalf("campos: %+v", g.Fields)
	}
	if r.Records[1].TOTP == "" || r.Records[2].URLs[0] != "https://foro.es" || !r.Records[3].Note || r.Records[3].Notes != "Clave: alcachofa" {
		t.Fatalf("%+v", r.Records[1:])
	}
}

func TestLastPassNota(t *testing.T) {
	r := read(t, "url,username,password,totp,extra,name,grouping,fav\nhttp://sn,,,,texto de la nota,Caja fuerte,,1\nhttp://,ana,x,,,Sin web,,0\n")
	n, s := r.Records[0], r.Records[1]
	if r.Source != "LastPass" || !n.Note || len(n.URLs) != 0 || n.Notes != "texto de la nota" || !n.Fav || s.Note || len(s.URLs) != 0 || s.Fav {
		t.Fatalf("%+v", r)
	}
}

func TestProtonCorreo(t *testing.T) {
	r := read(t, "type,name,url,email,username,password,note,totp,createTime,modifyTime,vault\n"+
		"login,Tienda,https://tienda.es,ana@correo.es,ana_99,clave,,,1,1,Personal\nlogin,Otra,https://otra.es,ana@correo.es,,clave,,,1,1,Personal\n")
	if r.Records[0].Username != "ana_99" || !reflect.DeepEqual(r.Records[0].Fields, []Field{{Name: "Correo", Value: "ana@correo.es"}}) || r.Records[1].Username != "ana@correo.es" {
		t.Fatalf("%+v", r.Records)
	}
}

// Una columna que no se conoce no se tira.
func TestColumnaRara(t *testing.T) {
	r := read(t, "Title,Url,Username,Password,Notes,Número de cliente\nLuz,https://luz.es,ana,x,,88121\n")
	if !reflect.DeepEqual(r.Records[0].Fields, []Field{{Name: "Número de cliente", Value: "88121", Hidden: true}}) {
		t.Fatalf("%+v", r.Records[0])
	}
}

func TestExportarNoPierde(t *testing.T) {
	var b bytes.Buffer
	if err := Write(&b, []Record{
		{Title: "Banco", URLs: []string{"https://banco.es", "https://app.banco.es"}, Username: "u", Password: "p", Notes: "n", Fav: true, Fields: []Field{{Name: "PIN", Value: "9876"}}},
		{Title: "Wifi", Notes: "red", Note: true},
	}); err != nil {
		t.Fatal(err)
	}
	r := read(t, b.String())
	x := r.Records[0]
	if !x.Fav || x.URLs[0] != "https://banco.es" || !strings.Contains(x.Notes, "Otras webs: https://app.banco.es") || !strings.Contains(x.Notes, "PIN: 9876") || !r.Records[1].Note {
		t.Fatalf("%+v", r.Records)
	}
}

// Unas comillas sin cerrar se tragan las filas de debajo: se dice, no se da por bueno.
func TestComillasSinCerrar(t *testing.T) {
	const head = "name,url,username,password,note\n"
	rest := "B,https://b.es,u,p2,\nC,https://c.es,u,p3,\n"
	for _, in := range []string{
		"A,https://a.es,u,\"abc,\n" + rest,
		"A,https://a.es,u,\"ab\"c,\n" + rest,
		"A,https://a.es,u,x,\"una nota\n" + rest,
		"A,https://a.es,u,x,\"una nota\nB,https://b.es,\"u\",p2,\nC,https://c.es,u,p3,\n",
		"A,https://a.es,u,\"abc,\nB,https://b.es,u,xyz\",\nC,https://c.es,u,p3,\n",
	} {
		r, err := Read(strings.NewReader(head + "Cero,https://0.es,u,p0,\n" + in))
		if err == nil || !strings.Contains(err.Error(), "línea 3") {
			t.Errorf("%q: %v %+v", in, err, r)
		}
	}
	// Una comilla suelta no estorba, ni una nota larga bien escrita con lo que sea dentro.
	for _, in := range []string{
		"A,https://a.es,u,a\"bc,\n" + rest,
		"A,https://a.es,u,x,\"una nota\nB,https://b.es,u,p2,\"\n" + rest,
		"A,https://a.es,u,x,\"una \"\"nota\"\"\nde dos líneas\"\n" + rest,
		"A,https://a.es,u,a\"bc,\"una nota\nde dos líneas\"\n" + rest,
	} {
		if r := read(t, head+in); len(r.Records) != 3 || r.Records[2].Password != "p3" {
			t.Errorf("%q: %+v", in, r.Records)
		}
	}
}

func TestDemasiadoGrande(t *testing.T) {
	r := strings.NewReader("name,url,username,password\n" + strings.Repeat("a,https://a.es,u,p\n", maxFile/19+1))
	if _, err := Read(r); err == nil {
		t.Error("lee un trozo y se calla el resto")
	}
}
