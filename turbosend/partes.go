package main

// Elegir solo unos archivos de un envío: la lista, por partes (puede haber miles), y lo
// elegido, escrito como «0-3,7,9».

import (
	"errors"
	"slices"
	"strconv"
	"strings"
)

const listaMax = 500 // archivos por cada trozo de la lista

var errLista = errors.New("lista de archivos no válida")

// leePartes entiende «0-3,7,9» (n: cuántos archivos hay). Vacío: todos (nil).
func leePartes(s string, n int) ([]int, error) {
	if s == "" {
		return nil, nil
	}
	if len(s) > 1<<20 {
		return nil, errLista
	}
	out := []int{}
	for _, t := range strings.Split(s, ",") {
		a, b, rango := strings.Cut(t, "-")
		x, err := strconv.Atoi(a)
		if err != nil {
			return nil, errLista
		}
		y := x
		if rango {
			if y, err = strconv.Atoi(b); err != nil {
				return nil, errLista
			}
		}
		if x < 0 || y < x || y >= n || len(out)+y-x >= n {
			return nil, errLista
		}
		for i := x; i <= y; i++ {
			out = append(out, i)
		}
	}
	slices.Sort(out)
	return slices.Compact(out), nil
}

// ListaFile es una línea de la lista de archivos de un envío.
type ListaFile struct {
	I     int    `json:"i"`
	Rel   string `json:"rel"`
	Size  int64  `json:"size"`
	State string `json:"state,omitempty"` // in: guardado | saltado; out: falta
}

type Lista struct {
	Name  string      `json:"name"`
	Files []ListaFile `json:"files"`
	Next  int         `json:"next"` // por dónde seguir (-1: no hay más)
}

// trozo recorre los archivos desde from y para en cuanto sabe por dónde seguir: con
// 100.000, repasarlos todos en cada trozo hacía esperar segundos.
func trozo(n, from, max int, q string, file func(int) ListaFile) Lista {
	l := Lista{Files: []ListaFile{}, Next: -1}
	if max <= 0 || max > listaMax {
		max = listaMax
	}
	if from < 0 { // viene de fuera
		from = 0
	}
	q = llano(q)
	for i := from; i < n; i++ {
		f := file(i)
		if q != "" && !strings.Contains(llano(f.Rel), q) {
			continue
		}
		if len(l.Files) == max {
			l.Next = i
			break
		}
		f.I = i
		l.Files = append(l.Files, f)
	}
	return l
}

// ListFiles da a la ventana un trozo de la lista de un envío. kind: out | in.
func (a *App) ListFiles(kind, room, bundle string, from int, q string) (Lista, error) {
	cabe := 200
	if q != "" {
		cabe = listaMax // para marcar todo lo encontrado se piden todos: cuantas menos veces, mejor
	}
	if kind == "out" {
		sh := a.shares.Get(bundle)
		if sh == nil {
			return Lista{Files: []ListaFile{}, Next: -1}, errors.New("Ese envío ya no existe.")
		}
		l := trozo(len(sh.Files), from, cabe, q, func(i int) ListaFile { return ListaFile{Rel: sh.Files[i].Rel, Size: sh.Files[i].Size} })
		l.Name = sh.Name
		return l, nil
	}
	l := Lista{Files: []ListaFile{}, Next: -1}
	err := errors.New("Ese envío ya no existe.")
	a.rooms.With(room, func(r *Room) bool {
		b := r.inBundle(bundle)
		if b == nil {
			return false
		}
		err = nil
		l = trozo(len(b.Files), from, cabe, q, func(i int) ListaFile {
			f := ListaFile{Rel: b.Files[i].Rel, Size: b.Files[i].Size}
			if b.Files[i].Done {
				f.State = "guardado"
			}
			return f
		})
		l.Name = b.Name
		return false
	})
	return l, err
}

// llano: minúsculas y sin tildes, para buscar («canción» sale con «cancion» y al revés).
func llano(s string) string {
	return strings.Map(func(r rune) rune {
		switch {
		case r < 0x80:
			return r
		case r >= 0x300 && r <= 0x36F: // tildes sueltas (así las escribe un Mac)
			return -1
		}
		if x, ok := sinTilde[r]; ok {
			return x
		}
		return r
	}, strings.ToLower(s))
}

var sinTilde = func() map[rune]rune {
	m := map[rune]rune{}
	for to, from := range map[rune]string{'a': "áàäâãåā", 'e': "éèëêē", 'i': "íìïîī", 'o': "óòöôõøō", 'u': "úùüûū", 'n': "ñń", 'c': "çćč", 'y': "ýÿ", 's': "šś", 'z': "žźż"} {
		for _, r := range from {
			m[r] = to
		}
	}
	return m
}()

// ---------- buscar en los chats ----------

type Hallazgo struct {
	ID   string `json:"id"`
	Msg  string `json:"msg"`  // mensaje donde está («» si es el nombre del chat)
	Text string `json:"text"` // el trozo encontrado («» si es el nombre)
	File bool   `json:"file"` // es el nombre de un archivo
}

// Search busca en los nombres de los chats y de su gente, en todo lo que se ha escrito y en
// los nombres de los archivos. De cada chat, lo más reciente.
func (a *App) Search(q string) []Hallazgo {
	out := []Hallazgo{}
	q = llano(strings.TrimSpace(q))
	if q == "" {
		return out
	}
	for _, id := range a.rooms.IDs() {
		h := Hallazgo{ID: id}
		found := false
		type envio struct{ msg, bundle string }
		var envios []envio // del más nuevo al más viejo, mientras no salga otra cosa antes
		a.rooms.With(id, func(r *Room) bool {
			if strings.Contains(llano(r.Name), q) {
				found = true
				return false
			}
			for _, m := range r.Members {
				if strings.Contains(llano(m.Name), q) {
					found, h.Text = true, m.Name
					return false
				}
			}
			for i := len(r.Messages) - 1; i >= 0; i-- {
				m := r.Messages[i]
				switch m.Kind {
				case "text":
					if t, ok := recorta(m.Text, q); ok {
						found, h.Msg, h.Text = true, m.ID, t
						return false
					}
				case "out":
					envios = append(envios, envio{m.ID, m.Bundle})
				case "in":
					if b := r.inBundle(m.Bundle); b != nil {
						for _, f := range b.Files {
							if t, ok := recorta(f.Rel, q); ok {
								found, h.Msg, h.Text, h.File = true, m.ID, t, true
								return false
							}
						}
					}
				}
			}
			return false
		})
		for _, e := range envios {
			if found {
				break
			}
			sh := a.shares.Get(e.bundle)
			if sh == nil {
				continue
			}
			for _, f := range sh.Files {
				if t, ok := recorta(f.Rel, q); ok {
					found, h.Msg, h.Text, h.File = true, e.msg, t, true
					break
				}
			}
		}
		if found {
			out = append(out, h)
		}
	}
	return out
}

// recorta devuelve el trozo de s donde sale q (ya en llano), con algo de lo de alrededor.
func recorta(s, q string) (string, bool) {
	l := llano(s)
	at := strings.Index(l, q)
	if at < 0 {
		return "", false
	}
	r := []rune(strings.Join(strings.Fields(s), " "))
	if len([]rune(l)) != len([]rune(s)) || len(r) != len([]rune(s)) {
		// Hay tildes sueltas o saltos de línea: las posiciones no cuadran, se busca otra vez.
		l = llano(string(r))
		if at = strings.Index(l, q); at < 0 {
			return string(r[:min(len(r), 90)]), true
		}
	}
	i := len([]rune(l[:at]))
	from := max(0, i-24)
	to := min(len(r), i+len([]rune(q))+60)
	t := string(r[min(from, len(r)):to])
	if from > 0 {
		t = "…" + t
	}
	if to < len(r) {
		t += "…"
	}
	return t, true
}
