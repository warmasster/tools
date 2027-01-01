package main

import (
	"context"
	"encoding/json"
	"regexp"
	"strings"
	"time"
)

// Qué trae cada versión. Lo normal es que venga en el catálogo; si es uno de antes, se le
// pregunta a GitHub por la página de esa versión.

// novedadesDe: lo que se gana al pasar de la versión que se tiene a la del catálogo. Si ya
// se tiene la última, lo que trajo esa.
func novedadesDe(a Asset, tengo string) []Novedad {
	out := []Novedad{}
	for _, n := range a.Novedades {
		if len(n.Cambios) > 0 && (tengo != "" && newer(n.Version, tengo) || n.Version == a.Version && (tengo == "" || !newer(a.Version, tengo))) {
			out = append(out, n)
		}
	}
	return out
}

var apiGitHub = "https://api.github.com/repos/" + repo

// pideNovedades lee la página de una versión en GitHub.
func pideNovedades(a Asset) ([]Novedad, error) {
	if a.Release == "" {
		return []Novedad{}, nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	raw, err := pide(ctx, apiGitHub+"/releases/tags/"+a.Release, 1<<20)
	if err != nil {
		return nil, err
	}
	var r struct {
		Body string `json:"body"`
	}
	if json.Unmarshal(raw, &r) != nil {
		return nil, errPideEntrar
	}
	if c := lineasDe(r.Body); len(c) > 0 {
		return []Novedad{{Version: a.Version, Cambios: c}}, nil
	}
	return []Novedad{}, nil
}

var reMarcas = regexp.MustCompile("[`*]|\\\\([^\\w\\s])")

// lineasDe saca del texto de una Release sus líneas «- …» de novedades, sin las marcas.
func lineasDe(cuerpo string) []string {
	out := []string{}
	dentro := false
	for _, l := range strings.Split(strings.ReplaceAll(cuerpo, "\r\n", "\n"), "\n") {
		if strings.HasPrefix(l, "#") {
			dentro = strings.Contains(strings.ToLower(l), "novedades")
			continue
		}
		if t, ok := strings.CutPrefix(l, "- "); ok && dentro {
			out = append(out, strings.TrimSpace(reMarcas.ReplaceAllString(t, "$1")))
		} else if t := strings.TrimSpace(l); dentro && strings.HasPrefix(l, "  ") && t != "" && len(out) > 0 {
			out[len(out)-1] += " " + strings.TrimSpace(reMarcas.ReplaceAllString(t, "$1"))
		}
	}
	return out
}
