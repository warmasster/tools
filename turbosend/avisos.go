package main

// Avisos de Windows cuando te mandan algo y no tienes la ventana delante. Los de los
// envíos llevan «Descargar» y «Rechazar»: se contesta sin abrir TurboSEND.

import (
	"encoding/xml"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	"git.sr.ht/~jackmordaunt/go-toast/v2/wintoast"
)

// aviso es lo que se enseña fuera de la ventana.
type aviso struct {
	Titulo, Texto string
	Room, Bundle  string
	Botones       []botonAviso
	Callado       bool
}

type botonAviso struct{ Texto, Hace string }

// Lo que puede pedir un aviso al pulsarlo.
const (
	hazAbrir     = "abrir"
	hazDescargar = "descargar"
	hazRechazar  = "rechazar"
	hazCarpeta   = "carpeta"
)

func avisoArgs(hace, room, bundle string) string { return hace + "|" + room + "|" + bundle }

func leeArgs(s string) (hace, room, bundle string) {
	hace, s, _ = strings.Cut(s, "|")
	room, bundle, _ = strings.Cut(s, "|")
	return
}

// avisoXML es el aviso tal como lo quiere Windows. Los nombres los pone otra persona:
// todo va escapado y sin caracteres que el XML no admite.
func avisoXML(v aviso) string {
	esc := func(s string) string {
		var b strings.Builder
		xml.EscapeText(&b, []byte(cleanTo(s, 200)))
		return b.String()
	}
	var b strings.Builder
	b.WriteString(`<toast activationType="foreground" launch="` + esc(avisoArgs(hazAbrir, v.Room, v.Bundle)) + `"><visual><binding template="ToastGeneric">`)
	b.WriteString(`<text hint-maxLines="1">` + esc(v.Titulo) + `</text>`)
	if v.Texto != "" {
		b.WriteString(`<text>` + esc(v.Texto) + `</text>`)
	}
	b.WriteString(`</binding></visual>`)
	if v.Callado {
		b.WriteString(`<audio silent="true"/>`)
	}
	if len(v.Botones) > 0 {
		b.WriteString(`<actions>`)
		for _, x := range v.Botones {
			b.WriteString(`<action activationType="foreground" content="` + esc(x.Texto) + `" arguments="` + esc(avisoArgs(x.Hace, v.Room, v.Bundle)) + `"/>`)
		}
		b.WriteString(`</actions>`)
	}
	b.WriteString(`</toast>`)
	return b.String()
}

// avisador manda los avisos a Windows, siempre desde el mismo hilo (lo pide Windows).
type avisador struct {
	cola  chan aviso
	falla func(aviso) // si Windows no deja: el aviso sencillo del icono
}

func newAvisador(dir string, pulsa func(args string), falla func(aviso)) *avisador {
	s := &avisador{cola: make(chan aviso, 20), falla: falla}
	go func() {
		runtime.LockOSThread()
		listo := false
		for v := range s.cola {
			if !listo {
				icono := filepath.Join(dir, "aviso.png")
				if _, err := os.Stat(icono); err != nil {
					if png := imageFromICO(icoApp, 128); len(png) == 0 || guardaBytes(icono, png) != nil {
						icono = ""
					}
				}
				wintoast.SetActivationCallback(func(_, args string, _ []wintoast.UserData) { go pulsa(args) })
				listo = wintoast.SetAppData(wintoast.AppData{AppID: "TurboSEND", GUID: "{6E0B4C0B-7A3C-4A0E-9E58-0F6F1B7F2C41}", IconPath: icono}) == nil
			}
			if !listo || wintoast.Push("TurboSEND", avisoXML(v)) != nil {
				s.falla(v)
			}
		}
	}()
	return s
}

func (s *avisador) manda(v aviso) {
	select {
	case s.cola <- v:
	default: // una avalancha: los que no caben no aportan nada
	}
}

// ventanaDelante: el usuario está mirando TurboSEND ahora mismo.
func (a *App) ventanaDelante() bool {
	if a.hidden.Load() {
		return false
	}
	fg, _, _ := procGetForeground.Call()
	return fg != 0 && fg == findOwnWindow(windowClass)
}

// fuera enseña un aviso de Windows si la ventana no está delante. Dice si lo ha hecho.
func (a *App) fuera(v aviso) bool {
	if a.avisa == nil || a.delante != nil && a.delante() {
		return false
	}
	v.Callado = !a.getSettings().Sounds
	a.avisa(v)
	return true
}

// avisaOferta: alguien quiere mandar algo y hay que contestar.
func (a *App) avisaOferta(room, bid string) bool {
	var v aviso
	a.rooms.With(room, func(r *Room) bool {
		b := r.inBundle(bid)
		if b == nil || b.Status != "offered" {
			return false
		}
		who := "Alguien"
		if m := r.member(b.From); m != nil {
			who = m.Name
		}
		v = aviso{Titulo: who + " quiere mandarte algo", Texto: b.Name + " · " + humanBytes(b.Total), Room: room, Bundle: bid,
			Botones: []botonAviso{{"Descargar", hazDescargar}, {"Rechazar", hazRechazar}}}
		if b.Kind == "multi" && !strings.HasSuffix(b.Name, " archivos") {
			v.Texto = b.Name + " · " + cuantos(len(b.Files), "archivo", "archivos") + " · " + humanBytes(b.Total)
		}
		return false
	})
	return v.Titulo != "" && a.fuera(v)
}

// avisaMensaje: uno por chat cada dos minutos; si la conversación va rápida, el primero basta.
func (a *App) avisaMensaje(room, who, text string) bool {
	a.mu.Lock()
	if a.avisado == nil {
		a.avisado = map[string]time.Time{}
	}
	reciente := time.Since(a.avisado[room]) < 2*time.Minute
	a.mu.Unlock()
	if reciente || !a.escondida() || !a.fuera(aviso{Titulo: who, Texto: text, Room: room}) {
		return false
	}
	a.mu.Lock()
	a.avisado[room] = time.Now()
	a.mu.Unlock()
	return true
}

// avisoPulsado hace lo que pide el aviso (o uno de sus botones).
func (a *App) avisoPulsado(args string) {
	hace, room, bid := leeArgs(args)
	ofrecido := false
	a.rooms.With(room, func(r *Room) bool {
		b := r.inBundle(bid)
		ofrecido = b != nil && b.Status == "offered"
		return false
	})
	switch hace {
	case hazDescargar:
		if !ofrecido { // ya se contestó (o ya no está): se enseña cómo ha quedado
			break
		}
		if err := a.AcceptIn(room, bid); err != nil {
			a.toast("error", "No se ha podido descargar: "+err.Error())
			break
		}
		a.MarkRead(room)
		return
	case hazRechazar:
		if ofrecido {
			a.RejectIn(room, bid)
			a.MarkRead(room)
		}
		return
	case hazCarpeta:
		if a.RevealBundle(room, bid) == nil {
			a.MarkRead(room)
			return
		}
	}
	a.showWindow()
	if a.rooms.Exists(room) {
		a.emit("open", room)
	}
}

// cuantos: «1 archivo», «3 archivos».
func cuantos(n int, uno, varios string) string {
	if n == 1 {
		return "1 " + uno
	}
	return miles(n) + " " + varios
}

// miles: 12400 → «12.400».
func miles(n int) string {
	s := []byte{}
	for i := 0; n > 0 || i == 0; i++ {
		if i > 0 && i%3 == 0 {
			s = append(s, '.')
		}
		s = append(s, byte('0'+n%10))
		n /= 10
	}
	for i, j := 0, len(s)-1; i < j; i, j = i+1, j-1 {
		s[i], s[j] = s[j], s[i]
	}
	return string(s)
}

// avisaLlegado: ha terminado de llegar algo y la ventana está escondida (minimizada ya
// parpadea en la barra de tareas).
func (a *App) avisaLlegado(room, bid string) bool {
	if !a.hidden.Load() {
		return false
	}
	name := ""
	a.rooms.With(room, func(r *Room) bool {
		if b := r.inBundle(bid); b != nil {
			name = b.Name
		}
		return false
	})
	return a.fuera(aviso{Titulo: "Ya está en tu PC", Texto: name, Room: room, Bundle: bid, Botones: []botonAviso{{"Ver en su carpeta", hazCarpeta}}})
}
