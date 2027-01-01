package main

// Buscar también dentro de las notas y en el nombre de los campos. Es lo único de la parte
// secreta que se mira al buscar, y solo se dice dónde está: nunca el texto.

import (
	"strings"
	"unicode"

	"turbovault/internal/vault"
)

var folds = strings.NewReplacer(
	"á", "a", "à", "a", "ä", "a", "â", "a", "ã", "a", "å", "a", "ā", "a", "æ", "ae",
	"é", "e", "è", "e", "ë", "e", "ê", "e", "ē", "e", "ę", "e",
	"í", "i", "ì", "i", "ï", "i", "î", "i", "ī", "i",
	"ó", "o", "ò", "o", "ö", "o", "ô", "o", "õ", "o", "ø", "o", "ō", "o", "œ", "oe",
	"ú", "u", "ù", "u", "ü", "u", "û", "u", "ū", "u",
	"ñ", "n", "ç", "c", "ł", "l", "ß", "ss", "ý", "y", "ÿ", "y",
	"\u0300", "", "\u0301", "", "\u0302", "", "\u0303", "", "\u0308", "", "\u0327", "",
)

// fold deja un texto sin mayúsculas, tildes ni eñes, para comparar.
func fold(s string) string { return folds.Replace(strings.ToLower(s)) }

// hasAll dice si en hay están todas las palabras, en cualquier orden.
func hasAll(hay string, words []string) bool {
	for _, w := range words {
		if !strings.Contains(hay, w) {
			return false
		}
	}
	return true
}

func itemText(it vault.Item) string {
	return fold(strings.Join([]string{it.Title, it.Username, strings.Join(it.URLs, " "), strings.Join(it.Tags, " ")}, " "))
}

// Found es una entrada encontrada por algo que no se ve en la lista.
type Found struct {
	ID    string `json:"id"`
	Where string `json:"where"`
}

// plainWords deja de una nota solo las palabras de letras. Es lo que puede buscar el
// navegador: así una extensión manipulada no puede ir adivinando, letra a letra, un PIN o
// una contraseña apuntados en una nota.
func plainWords(s string) string {
	var out []string
	for _, w := range strings.Fields(s) {
		w = strings.TrimFunc(w, func(r rune) bool { return unicode.IsPunct(r) || unicode.IsSymbol(r) })
		if len([]rune(w)) >= 3 && strings.IndexFunc(w, func(r rune) bool { return !unicode.IsLetter(r) }) < 0 {
			out = append(out, w)
		}
	}
	return strings.Join(out, " ")
}

// hasWords es como hasAll, pero cada palabra tiene que ser el principio de una entera.
func hasWords(hay string, words []string) bool {
	for _, w := range words {
		if len(w) < 3 || !strings.Contains(" "+hay, " "+w) {
			return false
		}
	}
	return true
}

// deepSearch busca en las notas y en los nombres de los campos. limited: para el navegador.
func (a *Agent) deepSearch(q string, limited bool) ([]Found, error) {
	words := strings.Fields(fold(q))
	out := []Found{}
	if len(words) == 0 || len([]rune(strings.TrimSpace(q))) < 2 {
		return out, nil
	}
	err := a.v.Each(func(it vault.Item, s vault.Secret) {
		base := itemText(it)
		if hasAll(base, words) {
			return // ya sale por lo que se ve
		}
		for _, f := range s.Fields {
			if hasAll(base+" "+fold(f.Name), words) {
				out = append(out, Found{ID: it.ID, Where: "encontrado en el campo «" + f.Name + "»"})
				return
			}
		}
		if s.Notes == "" {
			return
		}
		var hit bool
		if limited {
			hit = hasWords(fold(plainWords(s.Notes)), words)
		} else {
			hit = hasAll(base+" "+fold(s.Notes), words)
		}
		if hit {
			out = append(out, Found{ID: it.ID, Where: "encontrado en las notas"})
		}
	})
	return out, err
}
