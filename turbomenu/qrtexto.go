package main

// Textos y enlaces entre el móvil y el PC, en la misma página del código QR. En «Recibir del
// móvil» van en los dos sentidos; en «Pasar al móvil» solo hacia él: ese enlace se le puede
// haber dado a otra persona.

import (
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

const (
	maxTexto      = 100_000 // letras de un texto
	maxTextos     = 50      // en cada sentido, por sesión
	textoALaVista = 600     // letras que se enseñan en la ventana; «Copiar» se lleva todo
)

// qrText es un texto que ha pasado de un lado a otro.
type qrText struct {
	ID     string `json:"id"`
	Text   string `json:"text"`
	URL    string `json:"url"` // si lleva un enlace, y solo uno
	FromPC bool   `json:"fromPC"`
	Seen   bool   `json:"seen"` // el móvil ya lo tiene (o lo ha mandado él)
	Long   bool   `json:"long"` // Text va recortado
	Time   int64  `json:"time"`
}

var enlaceRe = regexp.MustCompile(`(?i)\b(?:https?://|www\.)[^\s<>"«»]+`)

// enlaceDe da el enlace que lleva el texto, si lleva uno solo. Nunca se abre sin pulsarlo.
func enlaceDe(text string) string {
	m := enlaceRe.FindAllString(text, 2)
	if len(m) != 1 {
		return ""
	}
	l := strings.TrimRight(m[0], ".,;:!?)]}'")
	if strings.HasPrefix(strings.ToLower(l), "www.") {
		l = "https://" + l
	}
	if u := asURL(l); u != nil {
		return u.String()
	}
	return ""
}

func textoValido(t string) error {
	switch {
	case strings.TrimSpace(t) == "":
		return errors.New("No hay nada escrito")
	case utf8.RuneCountInString(t) > maxTexto:
		return errors.New("Es demasiado largo: caben 100.000 letras. Mándalo como archivo")
	}
	return nil
}

// addText apunta un texto. El mismo id dos veces (el móvil reintenta) cuenta una.
func (s *qrSession) addText(id, text string, fromPC bool) error {
	if err := textoValido(text); err != nil {
		return err
	}
	s.mu.Lock()
	n := 0
	for _, t := range s.texts {
		if t.ID == id {
			s.mu.Unlock()
			return nil
		}
		if t.FromPC == fromPC {
			n++
		}
	}
	if n >= maxTextos {
		s.mu.Unlock()
		return errors.New("Ya han pasado " + strconv.Itoa(maxTextos) + " textos. Cierra esta ventana en el PC y ábrela otra vez para seguir")
	}
	s.texts = append(s.texts, qrText{ID: id, Text: text, URL: enlaceDe(text), FromPC: fromPC, Seen: !fromPC, Time: time.Now().Unix()})
	s.mu.Unlock()
	s.changed()
	return nil
}

// handleTextIn recibe lo que se escribe o se pega en el móvil.
func (s *qrSession) handleTextIn(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	no := func(code int, msg string) {
		w.WriteHeader(code)
		json.NewEncoder(w).Encode(map[string]string{"error": msg})
	}
	if s.mode != "receive" {
		no(http.StatusForbidden, "Este enlace es solo para descargar")
		return
	}
	var req struct{ ID, Text string }
	// Una letra puede ocupar hasta seis bytes escrita en JSON.
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 6*maxTexto+1024)).Decode(&req); err != nil {
		var big *http.MaxBytesError
		if errors.As(err, &big) {
			no(http.StatusRequestEntityTooLarge, "Es demasiado largo: caben 100.000 letras. Mándalo como archivo")
		} else {
			no(http.StatusBadRequest, "No ha llegado bien")
		}
		return
	}
	id := cleanID(req.ID)
	if id == "" {
		no(http.StatusBadRequest, "No ha llegado bien")
		return
	}
	if err := s.addText(id, req.Text, false); err != nil {
		code := http.StatusTooManyRequests
		if textoValido(req.Text) != nil {
			code = http.StatusRequestEntityTooLarge
		}
		no(code, err.Error())
		return
	}
	json.NewEncoder(w).Encode(map[string]bool{"ok": true})
}

// handleTextOut le da al móvil lo que se ha escrito en el PC, desde el que ya tiene (?n=).
func (s *qrSession) handleTextOut(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	from, _ := strconv.Atoi(r.URL.Query().Get("n"))
	type out struct {
		ID   string `json:"id"`
		Text string `json:"text"`
		URL  string `json:"url"`
	}
	list, n, news := []out{}, 0, false
	s.mu.Lock()
	for i := range s.texts {
		t := &s.texts[i]
		if !t.FromPC {
			continue
		}
		if n++; n > from {
			list = append(list, out{t.ID, t.Text, t.URL})
			news = news || !t.Seen
			t.Seen = true
		}
	}
	s.mu.Unlock()
	if news {
		s.changed()
	}
	json.NewEncoder(w).Encode(map[string]any{"texts": list, "n": n})
}

// textsView es lo que ve la ventana: lo último arriba y lo largo, recortado.
func (s *qrSession) textsView() []qrText {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make([]qrText, 0, len(s.texts))
	for i := len(s.texts) - 1; i >= 0; i-- {
		t := s.texts[i]
		if r := []rune(t.Text); len(r) > textoALaVista {
			t.Text, t.Long = string(r[:textoALaVista])+"…", true
		}
		out = append(out, t)
	}
	return out
}

// QRSendText manda un texto al móvil que tenga la página abierta (o a la que se abra después).
func (a *App) QRSendText(text string) error {
	a.mu.Lock()
	s := a.qr
	a.mu.Unlock()
	if s == nil {
		return errors.New("El enlace ya está cerrado")
	}
	return s.addText(randHex(8), text, true)
}

// QRText da un texto entero, para copiarlo.
func (a *App) QRText(id string) string {
	a.mu.Lock()
	s := a.qr
	a.mu.Unlock()
	if s == nil {
		return ""
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, t := range s.texts {
		if t.ID == id {
			return t.Text
		}
	}
	return ""
}
