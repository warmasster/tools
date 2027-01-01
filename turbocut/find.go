package main

import (
	"bytes"
	"container/heap"
	"strings"
	"time"
	"unicode"
)

// Búsqueda por nombre en todo lo analizado, con filtros. Se hace en memoria
// sobre el árbol del último análisis, así que va al instante mientras se escribe.

type FindQuery struct {
	Text    string `json:"text"`
	Scope   int32  `json:"scope"`   // carpeta donde buscar (la raíz = todo)
	Cat     int    `json:"cat"`     // -1: cualquier tipo
	Kind    string `json:"kind"`    // "", "files" o "dirs"
	MinSize int64  `json:"minSize"` // bytes (0: sin límite)
	MaxSize int64  `json:"maxSize"`
	After   int64  `json:"after"` // modificado después de (unix, 0: sin límite)
	Before  int64  `json:"before"`
	Sort    string `json:"sort"`    // "size", "name" o "mtime"
	Reverse bool   `json:"reverse"` // al revés: de la Z a la A, el más pequeño primero…
}

type FindResult struct {
	Items  []Item  `json:"items"`
	Total  int     `json:"total"`  // coincidencias en total (se devuelven las primeras)
	Size   int64   `json:"size"`   // lo que suman los archivos que coinciden
	Ms     float64 `json:"ms"`     // lo que ha tardado
	Base   string  `json:"base"`   // carpeta donde se ha buscado
	Tokens int     `json:"tokens"` // palabras que se han buscado
}

const findLimit = 500

// foldInPlace pasa a minúsculas sin cambiar la longitud en bytes: ASCII y las
// letras con tilde y la Ñ (Á→á, Ñ→ñ…), que en UTF-8 ocupan lo mismo.
func foldInPlace(b []byte) {
	for i := 0; i < len(b); i++ {
		c := b[i]
		if c >= 'A' && c <= 'Z' {
			b[i] = c + 32
		} else if c == 0xC3 && i+1 < len(b) && b[i+1] >= 0x80 && b[i+1] <= 0x9E && b[i+1] != 0x97 {
			b[i+1] += 0x20
			i++
		}
	}
}

// lowerNames devuelve los nombres en minúsculas, con los mismos desplazamientos
// que t.names. Se calcula una vez y se amplía si el árbol ha crecido.
func (t *Tree) lowerNames() []byte {
	if len(t.lower) < len(t.names) {
		start := len(t.lower)
		t.lower = append(t.lower, t.names[start:]...)
		foldInPlace(t.lower[start:])
	}
	return t.lower
}

// lowerName es el nombre de un elemento en minúsculas (lower viene de lowerNames).
func (t *Tree) lowerName(lower []byte, id int32) []byte {
	n := &t.Nodes[id]
	return lower[n.NameOff : n.NameOff+uint32(n.NameLen)]
}

type findWord struct {
	text  []byte // como se ha escrito, en minúsculas
	plain []byte // y sin tildes, que es como se busca
	glob  bool   // lleva «*» o «?»: tiene que encajar con el nombre entero
}

// findBuf deja sin tildes el nombre que se está mirando, y solo si hace falta.
type findBuf struct {
	b    []byte
	done bool
}

func (f *findBuf) plain(name []byte) []byte {
	if !f.done {
		f.b, f.done = plainName(f.b[:0], name), true
	}
	return f.b
}

func (w *findWord) in(name []byte, buf *findBuf) bool {
	if w.glob {
		if isASCII(name) {
			return matchName(name, w.plain)
		}
		return matchName(buf.plain(name), w.plain)
	}
	return bytes.Contains(name, w.plain) || !isASCII(name) && bytes.Contains(buf.plain(name), w.plain)
}

// parseFind separa el texto en palabras ("entre comillas" vale como una) y
// extensiones (".mp4", "*.mp4" o "ext:mp4,mkv").
func parseFind(text string) (words []findWord, exts map[string]bool) {
	var parts []string
	var cur strings.Builder
	quoted := false
	flush := func() {
		if cur.Len() > 0 {
			parts = append(parts, cur.String())
			cur.Reset()
		}
	}
	for _, r := range text {
		switch {
		case r == '"':
			quoted = !quoted
			if !quoted {
				flush()
			}
		case unicode.IsSpace(r) && !quoted:
			flush()
		default:
			cur.WriteRune(r)
		}
	}
	flush()
	for _, p := range parts {
		lp := strings.ToLower(p)
		var list []string
		switch {
		case strings.HasPrefix(lp, "ext:"):
			list = strings.Split(lp[4:], ",")
		case strings.HasPrefix(lp, "*.") && len(lp) > 2 && !strings.ContainsAny(lp[2:], ".*?"):
			list = []string{lp[2:]}
		case strings.HasPrefix(lp, ".") && len(lp) > 1 && !strings.ContainsAny(lp[1:], ".*?"):
			list = []string{lp[1:]}
		case strings.HasPrefix(lp, ".") && strings.ContainsAny(lp, "*?"):
			p = "*" + p // «.jp*» es una terminación, no un nombre que empieza por punto
		}
		if list != nil {
			if exts == nil {
				exts = map[string]bool{}
			}
			for _, e := range list {
				if e = strings.TrimPrefix(strings.TrimSpace(e), "."); e != "" {
					exts[e] = true
				}
			}
			continue
		}
		w := findWord{text: []byte(p), glob: strings.ContainsAny(p, "*?")}
		foldInPlace(w.text)
		w.plain = plainName(nil, w.text)
		words = append(words, w)
	}
	return words, exts
}

// topK guarda los k mejores según less (el peor arriba del montón para echarlo).
type topK struct {
	ids  []int32
	less func(a, b int32) bool // a va antes que b
	k    int
}

func (h *topK) Len() int           { return len(h.ids) }
func (h *topK) Less(i, j int) bool { return h.less(h.ids[j], h.ids[i]) }
func (h *topK) Swap(i, j int)      { h.ids[i], h.ids[j] = h.ids[j], h.ids[i] }
func (h *topK) Push(x any)         { h.ids = append(h.ids, x.(int32)) }
func (h *topK) Pop() any {
	n := len(h.ids) - 1
	x := h.ids[n]
	h.ids = h.ids[:n]
	return x
}
func (h *topK) offer(id int32) {
	if len(h.ids) < h.k {
		heap.Push(h, id)
	} else if h.less(id, h.ids[0]) {
		h.ids[0] = id
		heap.Fix(h, 0)
	}
}

func (a *App) Find(q FindQuery) (*FindResult, error) {
	start := time.Now()
	a.mu.Lock() // lowerNames puede ampliar el almacén de nombres
	defer a.mu.Unlock()
	if a.tree == nil {
		return nil, errNoScan
	}
	t := a.tree
	scope := q.Scope
	if !t.alive(scope) || !t.Nodes[scope].dir() {
		scope = t.Root
	}
	m := a.measureFn()
	showHidden := a.getSettings().ShowHidden
	words, exts := parseFind(q.Text)
	lower := t.lowerNames()

	less := func(x, y int32) bool { return m(&t.Nodes[x]) > m(&t.Nodes[y]) }
	switch q.Sort {
	case "name":
		less = func(x, y int32) bool {
			c := compareNames(t.lowerName(lower, x), t.lowerName(lower, y))
			return c < 0 || c == 0 && x < y
		}
	case "mtime":
		less = func(x, y int32) bool { return t.Nodes[x].MTime > t.Nodes[y].MTime }
	}
	if q.Reverse {
		first := less
		less = func(x, y int32) bool { return first(y, x) }
	}
	// Si se han escrito tildes, lo que las lleva igual va delante de lo que no.
	accents := false
	for _, w := range words {
		accents = accents || !bytes.Equal(w.text, w.plain)
	}
	exact := map[int32]bool{}
	if accents {
		first := less
		less = func(x, y int32) bool {
			if exact[x] != exact[y] {
				return exact[x]
			}
			return first(x, y)
		}
	}
	top := &topK{less: less, k: findLimit}
	var buf findBuf
	res := &FindResult{Base: t.pathOf(scope), Tokens: len(words) + len(exts)}

	t.preorder(scope, func(n int32) bool {
		nd := &t.Nodes[n]
		isDir := nd.dir()
		if n == scope {
			return true
		}
		if !showHidden && nd.Flags&(fHidden|fSystem) != 0 {
			return false
		}
		ok := true
		switch {
		case q.Kind == "files" && isDir, q.Kind == "dirs" && !isDir:
			ok = false
		case (exts != nil || q.Cat >= 0) && isDir:
			ok = false
		}
		if ok && !isDir && (exts != nil || q.Cat >= 0) {
			e := t.exts[nd.Ext]
			if exts != nil && !exts[e] || q.Cat >= 0 && int(categoryOf(e)) != q.Cat {
				ok = false
			}
		}
		if ok && (q.MinSize > 0 || q.MaxSize > 0) {
			s := m(nd)
			if s < q.MinSize || q.MaxSize > 0 && s > q.MaxSize {
				ok = false
			}
		}
		if ok && (q.After > 0 && int64(nd.MTime) < q.After || q.Before > 0 && int64(nd.MTime) > q.Before) {
			ok = false
		}
		if ok && len(words) > 0 {
			name := t.lowerName(lower, n)
			buf.done = false
			same := accents
			for i := range words {
				w := &words[i]
				if !w.in(name, &buf) {
					ok = false
					break
				}
				same = same && (w.glob && matchName(name, w.text) || !w.glob && bytes.Contains(name, w.text))
			}
			if ok && same {
				exact[n] = true
			}
		}
		if ok {
			res.Total++
			if !isDir {
				res.Size += m(nd)
			}
			top.offer(n)
		}
		return isDir && nd.Flags&fLink == 0
	})

	ids := top.ids
	sortIDs(ids, less)
	res.Items = make([]Item, 0, len(ids))
	parents := map[int32]string{}
	for _, id := range ids {
		it := makeItem(t, id, m)
		p := t.Nodes[id].Parent
		path, ok := parents[p]
		if !ok {
			path = t.pathOf(p)
			parents[p] = path
		}
		it.Path = path
		res.Items = append(res.Items, it)
	}
	res.Ms = float64(time.Since(start).Microseconds()) / 1000
	return res, nil
}

func sortIDs(ids []int32, less func(a, b int32) bool) {
	// inserción binaria: son como mucho findLimit elementos
	for i := 1; i < len(ids); i++ {
		x := ids[i]
		lo, hi := 0, i
		for lo < hi {
			mid := (lo + hi) / 2
			if less(x, ids[mid]) {
				hi = mid
			} else {
				lo = mid + 1
			}
		}
		copy(ids[lo+1:i+1], ids[lo:i])
		ids[lo] = x
	}
}
