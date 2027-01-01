package main

// «Copiar el texto»: lee lo que pone en una foto, una captura o un PDF escaneado con el lector
// que trae Windows. No sale nada del PC.

import (
	"errors"
	"image"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"golang.org/x/sys/windows"

	"turbomenu/internal/docs"
	"turbomenu/internal/ocr"
)

// Las pruebas ponen otro lector: el de verdad depende de los idiomas de cada Windows.
var (
	lectorIdiomas = ocr.Languages
	lectorLee     = ocr.Read
)

type TextView struct {
	Text     string         `json:"text"`
	Pages    int            `json:"pages"`  // páginas y fotos leídas
	Empty    int            `json:"empty"`  // en cuántas no había nada escrito
	Failed   []string       `json:"failed"` // «foto.jpg: por qué no se ha leído»
	Langs    []ocr.Language `json:"langs"`  // idiomas que sabe leer este Windows
	Lang     string         `json:"lang"`   // con el que se ha leído
	NoLang   bool           `json:"noLang"` // a Windows le falta el lector del idioma
	Canceled bool           `json:"canceled"`
}

// ReadText lee todo lo elegido y lo junta. lang vacío = el idioma de Windows.
func (a *App) ReadText(lang string) (*TextView, error) {
	files, job := a.jobFiles()
	if job == nil {
		return nil, errors.New("No hay nada seleccionado")
	}
	ctx, fin := a.newTask("text")
	defer fin()
	v := &TextView{Failed: []string{}, Langs: []ocr.Language{}}
	langs, err := lectorIdiomas()
	if errors.Is(err, ocr.ErrNoLanguages) {
		v.NoLang = true
		return v, nil
	}
	if err != nil {
		return nil, errors.New("No se puede usar el lector de textos de Windows: " + err.Error())
	}
	v.Langs, v.Lang = langs, eligeIdioma(langs, append([]string{lang}, idiomasWindows()...))
	var trozos []string
	for i, f := range files {
		if ctx.Err() != nil {
			break
		}
		if f.IsDir || !slices.Contains(textExts(), f.Ext) {
			v.Failed = append(v.Failed, f.Name+": no es una foto ni un PDF")
			continue
		}
		err := docs.EachPage(ctx, f.Path, func(page, pages int, img *image.RGBA) error {
			if err := ctx.Err(); err != nil {
				return err
			}
			a.emit("text-progress", map[string]any{"index": i, "files": len(files), "name": f.Name, "page": page, "pages": pages,
				"frac": (float64(i) + float64(page-1)/float64(max(pages, 1))) / float64(len(files))})
			t, err := lectorLee(img, v.Lang)
			if err != nil {
				return err
			}
			v.Pages++
			if s := strings.TrimSpace(t.String()); s != "" {
				trozos = append(trozos, s)
			} else {
				v.Empty++
			}
			return nil
		})
		if err != nil && ctx.Err() == nil {
			v.Failed = append(v.Failed, f.Name+": "+seguido(err.Error()))
		}
	}
	v.Canceled = ctx.Err() != nil
	v.Text = strings.Join(trozos, "\n\n")
	if v.Pages == 0 && !v.Canceled && len(v.Failed) > 0 {
		return nil, errors.New(v.Failed[0])
	}
	return v, nil
}

// eligeIdioma: el primero de los que se quieren que Windows sepa leer, aunque sea de otro país.
func eligeIdioma(langs []ocr.Language, want []string) string {
	familia := func(t string) string { f, _, _ := strings.Cut(strings.ToLower(t), "-"); return f }
	for _, w := range want {
		for _, igual := range []func(a, b string) bool{strings.EqualFold, func(a, b string) bool { return familia(a) == familia(b) }} {
			for _, l := range langs {
				if w != "" && igual(l.Tag, w) {
					return l.Tag
				}
			}
		}
	}
	if len(langs) == 0 {
		return ""
	}
	return langs[0].Tag
}

func idiomasWindows() []string {
	l, _ := windows.GetUserPreferredUILanguages(windows.MUI_LANGUAGE_NAME)
	return l
}

// SaveText guarda el texto junto al primer archivo (o donde se diga, si ahí no se puede).
// Da la ruta, o "" si se cancela.
func (a *App) SaveText(text string) (string, error) {
	job := a.currentJob()
	if job == nil || len(job.Paths) == 0 {
		return "", errors.New("No hay nada seleccionado")
	}
	dir, name := filepath.Dir(job.Paths[0]), nameStem(job.Paths[0])+".txt"
	p, err := guardaTXT(dir, name, text)
	if errors.Is(err, os.ErrPermission) {
		if dir = a.PickFolder("Ahí no se puede guardar. ¿Dónde lo guardo?", downloadsDir()); dir == "" {
			return "", nil
		}
		p, err = guardaTXT(dir, name, text)
	}
	if err != nil {
		return "", errors.New("No se ha podido guardar el texto: " + seguido(porQueNo(err)))
	}
	notifyCreated(p)
	return p, nil
}

func guardaTXT(dir, name, text string) (string, error) {
	p, f, err := createExclusive(dir, name)
	if err != nil {
		return "", err
	}
	_, err = f.WriteString(strings.ReplaceAll(strings.ReplaceAll(text, "\r\n", "\n"), "\n", "\r\n"))
	if cerr := f.Close(); err == nil {
		err = cerr
	}
	if err != nil {
		os.Remove(p)
		return "", err
	}
	return p, nil
}

// OpenLanguageSettings abre la pantalla de Windows donde se añade el lector de un idioma.
func (a *App) OpenLanguageSettings() {
	if !enPruebas() {
		explorer("ms-settings:regionlanguage")
	}
}
