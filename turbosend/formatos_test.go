package main

import (
	"crypto/pbkdf2"
	"crypto/sha256"
	"encoding/base64"
	"os"
	"path/filepath"
	"testing"
)

// Chats, envíos y ajustes guardados con el código de cada versión publicada (qa/datos).
// La de ahora los lee enteros, también después de guardarlos ella. Estas muestras no se
// borran ni se rehacen nunca.
func TestPublishedFormats(t *testing.T) {
	dirs, _ := filepath.Glob("../qa/datos/turbosend/*")
	if len(dirs) == 0 {
		t.Fatal("faltan las muestras de qa/datos/turbosend")
	}
	for _, src := range dirs {
		t.Run(filepath.Base(src), func(t *testing.T) {
			d := t.TempDir()
			if err := os.CopyFS(d, os.DirFS(src)); err != nil {
				t.Fatal(err)
			}
			for _, when := range []string{"tal cual", "guardado con esta versión"} {
				rs := newRoomStore(d)
				ids := rs.IDs()
				if len(ids) != 1 {
					t.Fatalf("%s: hay %d chats", when, len(ids))
				}
				rs.With(ids[0], func(r *Room) bool {
					var texts []string
					for _, m := range r.Messages {
						if m.Kind == "text" {
							texts = append(texts, m.Text)
						}
					}
					if r.Name != "Fotos del viaje" || len(r.Members) != 1 || r.Members[0].Name != "Luis" {
						t.Errorf("%s: chat distinto: %q %+v", when, r.Name, r.Members)
					}
					if len(texts) != 2 || texts[0] != "Hola, ñ € 🎉" || texts[1] != "¿Qué tal?" {
						t.Errorf("%s: mensajes distintos: %q", when, texts)
					}
					return true
				})
				// quien ya había entrado sigue siendo la misma persona, sin volver a poner su nombre
				if m := rs.MemberByMid(ids[0], "0123456789abcdef0123456789abcdef"); m == nil || m.Name != "Luis" {
					t.Errorf("%s: no se reconoce a quien ya estaba", when)
				}
				ss := newShareStore(d)
				l := ss.List()
				if len(l) != 1 || len(l[0].Files) != 1 || l[0].Files[0].Rel != "vídeo.mp4" {
					t.Fatalf("%s: envíos distintos: %+v", when, l)
				}
				ss.IncDownloads(l[0].ID)
				var set Settings
				if err := loadJSON(filepath.Join(d, "settings.json"), &set); err != nil {
					t.Fatal(err)
				}
				set.normalize()
				if set.HostName != "Ana" || set.Port != 48931 || set.Connections != 7 || set.Tunnel || set.RecvDir != `C:\Recibidos` {
					t.Errorf("%s: ajustes distintos: %+v", when, set)
				}
				if err := saveJSON(filepath.Join(d, "settings.json"), set); err != nil {
					t.Fatal(err)
				}
				if _, err := os.Stat(filepath.Join(src, "accesos.json")); err == nil {
					muestraNovedades(t, when, d, rs, ids[0], l[0].ID)
				}
				rs.Flush()
			}
		})
	}
}

// Lo que se guarda desde que hay clave, gente a la que se ha quitado, envíos elegidos a
// medias y a quién le ha llegado cada cosa.
func muestraNovedades(t *testing.T, when, dir string, rs *RoomStore, room, share string) {
	c := newAccesoStore(dir).De(room)
	if c.Code != "codigoNuevo12345" || len(c.Antes) != 1 || c.Hasta != 4102444800000 || len(c.Fuera) != 1 || c.Fuera[0].Name != "Pablo" {
		t.Errorf("%s: quién puede entrar ha cambiado: %+v", when, c)
	}
	if c.Clave == nil || !claveVale(c.Clave, "playa 2026") || claveVale(c.Clave, "otra") {
		t.Errorf("%s: la clave guardada ya no vale", when)
	}
	if e := newEntregaStore(dir).De(share)["MFsx3xPoXj"]; e.Name != "Luis" || !e.Entero {
		t.Errorf("%s: no se sabe a quién le llegó: %+v", when, e)
	}
	rs.With(room, func(r *Room) bool {
		b := r.inBundle("aMedias123456789")
		if b == nil {
			t.Errorf("%s: falta el envío a medias", when)
		} else if n, total := b.pedido(); n != 1 || total != 3 || b.Status != "done" || !b.aceptable() {
			t.Errorf("%s: el envío a medias ha cambiado: %d %d %+v", when, n, total, b)
		}
		return false
	})
	if s, ok := (&App{dir: dir}).leeSitio(); !ok || s.W != 1100 || s.Max {
		t.Errorf("%s: sitio de la ventana distinto: %+v", when, s)
	}
	var set Settings
	if err := loadJSON(filepath.Join(dir, "settings.json"), &set); err != nil || set.OnClose != "tray" || set.Minis || set.AutoStart {
		t.Errorf("%s: ajustes nuevos distintos: %+v (%v)", when, set, err)
	}
}

// claveVale comprueba una clave con lo que hay guardado de ella.
func claveVale(c *Clave, clave string) bool {
	sal, _ := base64.StdEncoding.DecodeString(c.Sal)
	k, err := pbkdf2.Key(sha256.New, clave, sal, c.Vueltas, 32)
	h := sha256.Sum256(k)
	return err == nil && base64.StdEncoding.EncodeToString(h[:]) == c.Llave
}
