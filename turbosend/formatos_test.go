package main

import (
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
				rs.Flush()
			}
		})
	}
}
