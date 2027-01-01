package main

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

type ShareFile struct {
	Path    string `json:"path"`    // ruta absoluta en este PC
	Rel     string `json:"rel"`     // ruta relativa que ve el receptor (con "/")
	Size    int64  `json:"size"`    // bytes
	ModTime int64  `json:"modTime"` // unix
}

type Share struct {
	ID        string      `json:"id"`
	Name      string      `json:"name"`
	Kind      string      `json:"kind"` // "file" | "multi"
	Files     []ShareFile `json:"files"`
	Total     int64       `json:"total"`
	Created   int64       `json:"created"`
	Downloads int         `json:"downloads"`
	Sources   []string    `json:"sources"` // lo que se arrastró originalmente
	RoomID    string      `json:"roomId"`
}

type ShareStore struct {
	mu     sync.RWMutex
	path   string
	shares map[string]*Share
	order  []string
}

func newShareStore(dir string) *ShareStore {
	s := &ShareStore{path: filepath.Join(dir, "bundles.json"), shares: map[string]*Share{}}
	var list []*Share
	if loadJSON(s.path, &list) == nil {
		for _, sh := range list {
			if sh == nil || sh.ID == "" {
				continue
			}
			s.shares[sh.ID] = sh
			s.order = append(s.order, sh.ID)
		}
	}
	return s
}

func (s *ShareStore) saveLocked() {
	list := make([]*Share, 0, len(s.order))
	for _, id := range s.order {
		list = append(list, s.shares[id])
	}
	guardaOAvisa(s.path, list)
}

func (s *ShareStore) Get(id string) *Share {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.shares[id]
}

// List devuelve los envíos del más reciente al más antiguo.
func (s *ShareStore) List() []*Share {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := make([]*Share, 0, len(s.order))
	for i := len(s.order) - 1; i >= 0; i-- {
		out = append(out, s.shares[s.order[i]])
	}
	return out
}

func (s *ShareStore) Delete(id string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, ok := s.shares[id]; !ok {
		return
	}
	delete(s.shares, id)
	for i, v := range s.order {
		if v == id {
			s.order = append(s.order[:i], s.order[i+1:]...)
			break
		}
	}
	s.saveLocked()
}

func (s *ShareStore) Rename(id, name string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if sh, ok := s.shares[id]; ok {
		name = strings.TrimSpace(name)
		if name != "" {
			sh.Name = name
			s.saveLocked()
		}
	}
}

func (s *ShareStore) IncDownloads(id string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if sh, ok := s.shares[id]; ok {
		sh.Downloads++
		s.saveLocked()
	}
}

func newID() string {
	b := make([]byte, 12)
	_, _ = rand.Read(b)
	return base64.RawURLEncoding.EncodeToString(b)
}

// DeleteRoom borra todos los envíos de un chat.
func (s *ShareStore) DeleteRoom(roomID string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	keep := s.order[:0]
	for _, id := range s.order {
		if sh := s.shares[id]; sh != nil && sh.RoomID == roomID {
			delete(s.shares, id)
			continue
		}
		keep = append(keep, id)
	}
	s.order = keep
	s.saveLocked()
}

// Add registra un envío ya construido (importación desde la v1).
func (s *ShareStore) Add(sh *Share) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.shares[sh.ID] = sh
	s.order = append(s.order, sh.ID)
	s.saveLocked()
}

// Create construye un envío a partir de archivos y/o carpetas y lo guarda.
func (s *ShareStore) Create(paths []string, roomID string) (*Share, error) {
	sh, err := buildShare(paths)
	if err != nil {
		return nil, err
	}
	sh.RoomID = roomID
	s.Add(sh)
	return sh, nil
}

// uniqueRel da un nombre que no esté ya en used («a (2).txt» si lo está) y lo apunta.
// Windows no distingue mayúsculas, así que aquí tampoco.
func uniqueRel(rel string, used map[string]bool) string {
	ext := path.Ext(rel)
	cand := rel
	for n := 2; used[strings.ToLower(cand)]; n++ {
		cand = fmt.Sprintf("%s (%d)%s", strings.TrimSuffix(rel, ext), n, ext)
	}
	used[strings.ToLower(cand)] = true
	return cand
}

// liveFile es un archivo de un envío tal como está ahora en el disco.
type liveFile struct {
	ShareFile
	Missing bool   // ya no está (o no se deja leer)
	Tag     string // para notar si cambia mientras lo bajan
}

func fileTag(size int64, mod time.Time) string {
	return strconv.FormatInt(size, 10) + "-" + strconv.FormatInt(mod.UnixNano(), 10)
}

// tagChanged: el archivo ya no es el que se anunció. Si solo ha crecido vale: es un
// registro o un vídeo que se está grabando, y se manda lo que había.
func tagChanged(tag string, size int64, mod time.Time) bool {
	a, b, _ := strings.Cut(tag, "-")
	was, err1 := strconv.ParseInt(a, 10, 64)
	when, err2 := strconv.ParseInt(b, 10, 64)
	if err1 != nil || err2 != nil {
		return false
	}
	return size < was || size == was && mod.UnixNano() != when
}

// Live mira cómo están ahora los archivos de un envío: puede hacer días que se mandó y
// que alguno haya cambiado o ya no esté. changed: hay tamaños nuevos (ya guardados).
func (s *ShareStore) Live(id string) (sh *Share, files []liveFile, total int64, changed bool) {
	sh = s.Get(id)
	if sh == nil {
		return nil, nil, 0, false
	}
	files = make([]liveFile, len(sh.Files))
	var wg sync.WaitGroup
	var next atomic.Int64
	for w := 0; w < min(8, len(files)); w++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for {
				i := int(next.Add(1)) - 1
				if i >= len(files) {
					return
				}
				f := liveFile{ShareFile: sh.Files[i]}
				if st, err := os.Stat(f.Path); err != nil || st.IsDir() {
					f.Missing = true
				} else {
					f.Size, f.ModTime, f.Tag = st.Size(), st.ModTime().Unix(), fileTag(st.Size(), st.ModTime())
				}
				files[i] = f
			}
		}()
	}
	wg.Wait()
	next2 := make([]ShareFile, len(files))
	var all int64
	for i, f := range files {
		next2[i] = f.ShareFile
		all += f.Size
		if !f.Missing {
			total += f.Size
		}
		changed = changed || f.Size != sh.Files[i].Size || f.ModTime != sh.Files[i].ModTime
	}
	if changed {
		s.mu.Lock()
		if cur := s.shares[id]; cur != nil {
			cp := *cur // otra petición puede estar leyendo el de antes
			cp.Files, cp.Total = next2, all
			s.shares[id] = &cp
			sh = &cp
			s.saveLocked()
		}
		s.mu.Unlock()
	}
	return sh, files, total, changed
}

func buildShare(paths []string) (*Share, error) {
	sh, _, err := buildShareCon(context.Background(), paths, nil)
	return sh, err
}

// buildShareCon mira qué hay que mandar. Con una carpeta enorme tarda: va contando
// (progreso, si no es nil) y se puede parar con ctx. faltan: los que no se dejan leer.
func buildShareCon(ctx context.Context, paths []string, progreso func(n int)) (sh *Share, faltan int, err error) {
	last := time.Now()
	paso := func(n int) error {
		if progreso != nil && time.Since(last) > 150*time.Millisecond {
			last = time.Now()
			progreso(n)
		}
		return ctx.Err()
	}
	var files []ShareFile
	var sources []string
	used := map[string]bool{}
	uniq := func(rel string) string { return uniqueRel(rel, used) }

	dirs := 0
	for _, p := range paths {
		p = filepath.Clean(strings.TrimSpace(p))
		if p == "" || p == "." {
			continue
		}
		abs, err := filepath.Abs(p)
		if err != nil {
			continue
		}
		st, err := os.Stat(abs)
		if err != nil {
			faltan++
			continue
		}
		sources = append(sources, abs)
		if !st.IsDir() {
			files = append(files, ShareFile{Path: abs, Rel: uniq(st.Name()), Size: st.Size(), ModTime: st.ModTime().Unix()})
			continue
		}
		dirs++
		root := filepath.Base(abs)
		if root == "" || root == string(filepath.Separator) || strings.HasSuffix(root, ":\\") {
			root = "carpeta"
		}
		root = uniq(root)
		if err := filepath.WalkDir(abs, func(fp string, d fs.DirEntry, err error) error {
			if e := paso(len(files)); e != nil {
				return e
			}
			if err != nil {
				faltan++
				if d != nil && d.IsDir() {
					return fs.SkipDir
				}
				return nil
			}
			if d.Type()&fs.ModeSymlink != 0 || !d.Type().IsRegular() {
				return nil
			}
			info, err := d.Info()
			if err != nil {
				faltan++
				return nil
			}
			rel, err := filepath.Rel(abs, fp)
			if err != nil {
				return nil
			}
			files = append(files, ShareFile{
				Path:    fp,
				Rel:     root + "/" + filepath.ToSlash(rel),
				Size:    info.Size(),
				ModTime: info.ModTime().Unix(),
			})
			return nil
		}); err != nil {
			return nil, 0, err
		}
	}
	if len(files) == 0 {
		return nil, 0, errors.New("no hay archivos que enviar (¿carpeta vacía o sin permisos?)")
	}

	sh = &Share{ID: newID(), Created: time.Now().Unix(), Files: files, Sources: sources}
	for _, f := range files {
		sh.Total += f.Size
	}
	switch {
	case len(files) == 1 && dirs == 0:
		sh.Kind = "file"
		sh.Name = files[0].Rel
	case len(sources) == 1 && dirs == 1:
		sh.Kind = "multi"
		sh.Name = filepath.Base(sources[0])
	default:
		sh.Kind = "multi"
		sh.Name = fmt.Sprintf("%d archivos", len(files))
	}
	if sh.Kind == "multi" {
		sort.SliceStable(sh.Files, func(i, j int) bool {
			return strings.ToLower(sh.Files[i].Rel) < strings.ToLower(sh.Files[j].Rel)
		})
	}
	return sh, faltan, nil
}
