package main

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
)

const zomboid = 108600

// numbers saca los números de una lista separada por lo que sea.
func numbers(s string) []uint64 {
	var out []uint64
	for _, n := range reNumber.FindAllString(s, -1) {
		if id, err := strconv.ParseUint(n, 10, 64); err == nil {
			out = append(out, id)
		}
	}
	return out
}

// choose elige el texto de uno o el de varios (con %d).
func choose(n int, one, many string) string {
	if n == 1 {
		return one
	}
	return fmt.Sprintf(many, n)
}

func count(n int, word string) string {
	if n == 1 {
		return "1 " + word
	}
	return strconv.Itoa(n) + " " + word + "s"
}

// ServerList es la lista de mods de un preset como la piden los servidores.
type ServerList struct {
	Text    string   `json:"text"`
	Missing []string `json:"missing"` // Project Zomboid: mods sin bajar, de los que no se sabe su nombre interno
}

// PresetServerList saca los números de un preset separados por punto y coma. Los servidores
// de Project Zomboid piden además el nombre interno de cada mod (Mods=), que solo está
// dentro de los que ya se han bajado: de los demás, se dice cuáles son.
func (a *App) PresetServerList(id string) (ServerList, error) {
	l := ServerList{Missing: []string{}}
	p, ok := a.presetByID(id)
	if !ok {
		return l, errors.New("Ese preset ya no existe")
	}
	ids := make([]string, len(p.Mods))
	for i, m := range p.Mods {
		ids[i] = strconv.FormatUint(m.ID, 10)
	}
	l.Text = strings.Join(ids, ";")
	if p.AppID != zomboid {
		return l, nil
	}
	dirs := map[uint64]string{}
	if in := a.steam(); in != nil {
		if w := in.WorkshopOf(p.AppID); w != nil {
			for _, it := range w.Items {
				dirs[it.ID] = it.Dir
			}
		}
	}
	var names []string
	for _, m := range p.Mods {
		found := zomboidNames(dirs[m.ID])
		if len(found) == 0 {
			l.Missing = append(l.Missing, firstNonEmpty(m.Title, "Mod "+strconv.FormatUint(m.ID, 10)))
		}
		for _, n := range found {
			if !slices.Contains(names, n) {
				names = append(names, n)
			}
		}
	}
	l.Text = "WorkshopItems=" + l.Text + "\nMods=" + strings.Join(names, ";") + "\n"
	return l, nil
}

// zomboidNames lee los nombres internos (id= de cada mod.info) de un mod ya bajado. Un mismo
// artículo del Workshop puede traer varios mods.
func zomboidNames(dir string) []string {
	if dir == "" {
		return nil
	}
	root := filepath.Join(dir, "mods")
	var out []string
	_ = filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return fs.SkipDir
		}
		rel, _ := filepath.Rel(root, p)
		if d.IsDir() {
			if strings.Count(rel, string(filepath.Separator)) >= 2 {
				return fs.SkipDir // mods\<nombre>\<versión>\mod.info es lo más hondo
			}
			return nil
		}
		if !strings.EqualFold(d.Name(), "mod.info") {
			return nil
		}
		b, err := os.ReadFile(p)
		if err != nil || len(b) > 1<<20 {
			return nil
		}
		for _, line := range strings.Split(string(b), "\n") {
			k, v, ok := strings.Cut(strings.TrimPrefix(strings.TrimSpace(line), "\ufeff"), "=")
			if v = strings.TrimSpace(v); ok && strings.EqualFold(strings.TrimSpace(k), "id") && v != "" && !slices.Contains(out, v) {
				out = append(out, v)
			}
		}
		return nil
	})
	return out
}
