package main

// Copias de seguridad automáticas: la extensión manda sus ajustes cuando cambian y aquí se
// guardan en %LOCALAPPDATA%\TurboBLOCK\copias, un archivo por copia (el mismo que sale con
// «Guardar copia», así que también se puede recuperar a mano). Chrome borra lo de una
// extensión al quitarla; esto se queda.

import (
	"bytes"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

const (
	copiasNewest = 5         // las últimas se guardan todas
	copiasDays   = 10        // y de los días anteriores, la última de cada uno
	copiaPart    = 256 << 10 // Chrome no admite respuestas de más de 1 MB: se leen por partes
)

// CopiasDir es la carpeta de las copias. Al desinstalar no se toca.
func CopiasDir() string { return filepath.Join(AppDir(), "copias") }

// CopiaInfo es lo que se enseña de cada copia.
type CopiaInfo struct {
	Name    string `json:"name"`
	Saved   string `json:"saved"`
	Webs    int    `json:"webs"`
	Filters int    `json:"filters"`
}

type copiaFile struct {
	App      string          `json:"app"`
	Saved    string          `json:"saved"`
	Settings json.RawMessage `json:"settings"`
}

type copiaSettings struct {
	Allow       []string `json:"allow"`
	PopupAllow  []string `json:"popupAllow"`
	UserFilters string   `json:"userFilters"`
}

// Solo nombres nuestros: el que pide una copia no puede salirse de la carpeta.
var copiaNameRe = regexp.MustCompile(`^turboblock-\d{8}-\d{6}(-\d{1,2})?\.json$`)

// copiaNames: las copias que hay, la más nueva primero (el nombre lleva la fecha).
func copiaNames(dir string) []string {
	entries, _ := os.ReadDir(dir)
	out := []string{}
	for _, e := range entries {
		if !e.IsDir() && copiaNameRe.MatchString(e.Name()) {
			out = append(out, e.Name())
		}
	}
	sort.Sort(sort.Reverse(sort.StringSlice(out)))
	return out
}

func readCopia(raw []byte) (copiaFile, copiaSettings, error) {
	var f copiaFile
	var s copiaSettings
	if json.Unmarshal(raw, &f) != nil || f.App != "TurboBLOCK" || len(f.Settings) == 0 {
		return f, s, errors.New("no es una copia de TurboBLOCK")
	}
	if json.Unmarshal(f.Settings, &s) != nil {
		return f, s, errors.New("la copia está estropeada")
	}
	return f, s, nil
}

// saveCopia guarda una copia si los ajustes han cambiado desde la última. Las
// estadísticas van dentro, pero por ellas solas no se hace otra copia.
func saveCopia(dir string, raw []byte, now time.Time) (bool, error) {
	f, _, err := readCopia(raw)
	if err != nil {
		return false, err
	}
	names := copiaNames(dir)
	if len(names) > 0 {
		if last, err := os.ReadFile(filepath.Join(dir, names[0])); err == nil {
			if old, _, err := readCopia(last); err == nil && sameJSON(old.Settings, f.Settings) {
				return false, nil
			}
		}
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return false, err
	}
	base := "turboblock-" + now.Format("20060102-150405")
	p := filepath.Join(dir, base+".json")
	for i := 2; i < 100; i++ {
		if _, err := os.Stat(p); err != nil {
			break
		}
		p = filepath.Join(dir, base+"-"+strconv.Itoa(i)+".json")
	}
	if err := writeSynced(p, raw); err != nil {
		return false, err
	}
	pruneCopias(dir)
	return true, nil
}

func sameJSON(a, b []byte) bool {
	var x, y any
	if json.Unmarshal(a, &x) != nil || json.Unmarshal(b, &y) != nil {
		return false
	}
	ra, _ := json.Marshal(x)
	rb, _ := json.Marshal(y)
	return bytes.Equal(ra, rb)
}

// writeSynced escribe en un temporal, lo fuerza al disco y lo pone en su sitio de golpe.
func writeSynced(p string, data []byte) error {
	tmp := p + ".tmp"
	f, err := os.OpenFile(tmp, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o600)
	if err != nil {
		return err
	}
	_, err = f.Write(data)
	if err == nil {
		err = f.Sync()
	}
	if cerr := f.Close(); err == nil {
		err = cerr
	}
	if err == nil {
		err = os.Rename(tmp, p)
	}
	if err != nil {
		os.Remove(tmp)
	}
	return err
}

// pruneCopias deja las últimas y una por cada día anterior.
func pruneCopias(dir string) {
	names := copiaNames(dir)
	if len(names) <= copiasNewest {
		return
	}
	days := map[string]bool{}
	for _, n := range names[copiasNewest:] {
		day := n[len("turboblock-") : len("turboblock-")+8]
		if days[day] || len(days) >= copiasDays {
			os.Remove(filepath.Join(dir, n))
			continue
		}
		days[day] = true
	}
}

// listCopias cuenta lo que lleva cada copia. Las que no se entienden no salen.
func listCopias(dir string) []CopiaInfo {
	out := []CopiaInfo{}
	for _, n := range copiaNames(dir) {
		raw, err := os.ReadFile(filepath.Join(dir, n))
		if err != nil {
			continue
		}
		f, s, err := readCopia(raw)
		if err != nil {
			continue
		}
		out = append(out, CopiaInfo{Name: n, Saved: f.Saved, Webs: len(s.Allow) + len(s.PopupAllow), Filters: countFilters(s.UserFilters)})
	}
	return out
}

func countFilters(text string) int {
	n := 0
	for _, l := range strings.Split(text, "\n") {
		if l = strings.TrimSpace(l); l != "" && !strings.HasPrefix(l, "!") {
			n++
		}
	}
	return n
}

// copiaChunk devuelve un trozo de una copia desde from y dónde empieza el siguiente (0 si
// ya está entera). Nunca parte una letra por la mitad.
func copiaChunk(dir, name string, from int) (string, int, error) {
	if !copiaNameRe.MatchString(name) {
		return "", 0, errors.New("esa copia no existe")
	}
	raw, err := os.ReadFile(filepath.Join(dir, name))
	if err != nil {
		return "", 0, errors.New("esa copia ya no está")
	}
	if from < 0 || from > len(raw) {
		return "", 0, errors.New("la copia ha cambiado mientras se leía")
	}
	end := from + copiaPart
	if end >= len(raw) {
		return string(raw[from:]), 0, nil
	}
	for end > from && !utf8.RuneStart(raw[end]) {
		end--
	}
	return string(raw[from:end]), end, nil
}
