package main

import (
	"strings"

	"golang.org/x/sys/windows"
)

// Las carpetas del usuario (Documentos, Imágenes…) pueden estar en cualquier disco: se le
// pregunta a Windows, y se cuentan también las de siempre dentro de su carpeta.

type YourFolder struct {
	Path string `json:"path"`
	Name string `json:"name"`
}

var folderIDs = []struct {
	key, name, usual string
	id               *windows.KNOWNFOLDERID
}{
	{"docs", "Documentos", "Documents", windows.FOLDERID_Documents},
	{"pictures", "Imágenes", "Pictures", windows.FOLDERID_Pictures},
	{"desktop", "Escritorio", "Desktop", windows.FOLDERID_Desktop},
	{"downloads", "Descargas", "Downloads", windows.FOLDERID_Downloads},
	{"music", "Música", "Music", windows.FOLDERID_Music},
	{"videos", "Vídeos", "Videos", windows.FOLDERID_Videos},
}

func knownFolder(key string) string {
	for _, f := range folderIDs {
		if f.key == key {
			p, _ := windows.KnownFolderPath(f.id, 0)
			return p
		}
	}
	return ""
}

// yourFolders son las carpetas donde está todo lo del usuario: borrar una entera se pregunta aparte.
func yourFolders() []YourFolder {
	out := []YourFolder{}
	seen := map[string]bool{}
	add := func(p, name string) {
		p = strings.TrimRight(p, `\`)
		if low := strings.ToLower(p); p != "" && !seen[low] {
			seen[low] = true
			out = append(out, YourFolder{p, name})
		}
	}
	home := env("USERPROFILE")
	for _, f := range folderIDs {
		add(knownFolder(f.key), f.name)
		if home != "" {
			add(home+`\`+f.usual, f.name)
		}
	}
	add(env("OneDrive"), "OneDrive")
	return out
}
