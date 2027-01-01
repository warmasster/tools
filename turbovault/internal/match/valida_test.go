package match

import "testing"

func TestValid(t *testing.T) {
	for _, u := range []string{"mibanco.es", "https://mibanco.es/entrar", "*.google.com", "https://*.google.com", "192.168.1.1", "http://192.168.1.1", "http://router", "localhost", "münchen.de", "nas.local:5000"} {
		if !Valid(u) {
			t.Errorf("«%s» es una web", u)
		}
	}
	for _, u := range []string{"mi banco", "https://mi banco", "mibanco", "*.es", "*.co.uk", "*", "", "androidapp://com.x", "ana@"} {
		if Valid(u) {
			t.Errorf("«%s» no es una web", u)
		}
	}
}

func TestHome(t *testing.T) {
	for _, u := range []string{"http://192.168.1.1", "http://10.0.0.8:8080/x", "http://172.20.1.1", "http://impresora.local", "http://router", "http://localhost:3000", "http://[fe80::1]/", "http://nas.lan"} {
		if !Home(u) {
			t.Errorf("%s es de casa", u)
		}
	}
	for _, u := range []string{"", "http://tienda.example", "http://8.8.8.8", "http://172.40.1.1", "http://local.example", "http://192.168.1.1.example"} {
		if Home(u) {
			t.Errorf("%s no es de casa", u)
		}
	}
}
