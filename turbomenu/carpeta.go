package main

// Reducir carpetas y selecciones mezcladas a un peso. Tres formas: el ZIP de siempre si
// cabe; el ZIP con las fotos, vídeos y audios de dentro más ligeros; o varios ZIP sueltos,
// cada uno por debajo del peso y que se abre por su cuenta.

import (
	"archive/zip"
	"cmp"
	"context"
	"errors"
	"fmt"
	"io"
	"maps"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"sync"
	"sync/atomic"

	"turbomenu/internal/docs"
	"turbomenu/internal/media"
)

// Hasta aquí se comprime de verdad para saber el peso exacto; con más, se calcula con muestras.
const packWhole int64 = 1 << 30

const maxParts = 30 // más ZIP sueltos que estos no los quiere nadie

// packed es lo que va a ocupar en el ZIP cada cosa.
type packed struct {
	list    []zipEntryIn
	skipped []string
	total   int64   // lo que pesa fuera
	sizes   []int64 // lo que ocupa cada entrada, con su ficha
	exact   bool
}

func (p *packed) size() int64 {
	n := int64(256) // el cierre del ZIP
	for _, s := range p.sizes {
		n += s
	}
	return n
}

// room es el peso en el que cabe seguro: si se ha calculado con muestras, con margen.
func (p *packed) room() int64 {
	if p.exact {
		return p.size()
	}
	return p.size() + p.size()/20
}

// entryCost son los bytes de las fichas de una entrada (la suya y la del índice).
func entryCost(name string) int64 { return int64(2*len(name) + 128) }

type sizeWriter struct{ n int64 }

func (c *sizeWriter) Write(p []byte) (int, error) { c.n += int64(len(p)); return len(p), nil }

// packZip mide lo que ocuparía cada archivo dentro del ZIP.
func packZip(ctx context.Context, files []FileInfo) (*packed, error) {
	list, total, skipped, err := listZip(files)
	if err != nil {
		return nil, err
	}
	p := &packed{list: list, total: total, skipped: skipped, sizes: make([]int64, len(list)), exact: true}
	var soft int64
	for _, e := range list {
		if !e.dir && zipMethod(e.name) == zip.Deflate {
			soft += e.size
		}
	}
	limit := int64(0) // bytes que se leen de cada archivo (0 = entero)
	if soft > packWhole {
		p.exact, limit = false, 1<<20
	}
	var wg sync.WaitGroup
	sem := make(chan struct{}, max(runtime.NumCPU()/2, 1))
	for i, e := range list {
		p.sizes[i] = entryCost(e.name)
		if e.dir {
			continue
		}
		if zipMethod(e.name) == zip.Store {
			p.sizes[i] += e.size
			continue
		}
		if ctx.Err() != nil {
			break
		}
		wg.Add(1)
		sem <- struct{}{}
		go func() {
			defer wg.Done()
			defer func() { <-sem }()
			p.sizes[i] += deflated(ctx, e, limit)
		}()
	}
	wg.Wait()
	return p, ctx.Err()
}

func deflated(ctx context.Context, e zipEntryIn, limit int64) int64 {
	f, err := os.Open(e.path)
	if err != nil {
		return 0 // no se va a poder meter
	}
	defer f.Close()
	var src io.Reader = f
	if limit > 0 && e.size > limit {
		src = io.LimitReader(io.NewSectionReader(f, (e.size-limit)/2, limit), limit)
	}
	var out sizeWriter
	z, _ := fastDeflate(&out)
	buf := make([]byte, 256<<10)
	var read int64
	for ctx.Err() == nil {
		n, err := src.Read(buf)
		read += int64(n)
		z.Write(buf[:n])
		if err != nil {
			break
		}
	}
	z.Close()
	if read > 0 && read < e.size {
		return int64(float64(out.n) / float64(read) * float64(e.size) * 1.03)
	}
	return out.n
}

// ---------- lo de dentro ----------

// inner es un archivo de dentro que se puede hacer más ligero.
type inner struct {
	i     int // su sitio en la lista
	f     FileInfo
	share int64
}

// Por debajo de esto no compensa tocarlos.
const smallInner = 60 << 10

// innerMedia son las fotos, vídeos y audios de dentro, con lo que le toca a cada uno.
func innerMedia(p *packed, target int64) (items []inner, ok bool) {
	ff := ffmpegPath() != ""
	left := target - 256
	var sizes []int64
	for i, e := range p.list {
		f := FileInfo{Path: e.path, Name: filepath.Base(e.path), Size: e.size, Kind: kindOf(e.path), Mod: e.mod.Unix(), Ext: lowerExt(e.path)}
		if !e.dir && e.size > smallInner && (f.Kind == "image" || ff && (f.Kind == "video" || f.Kind == "audio")) {
			items = append(items, inner{i: i, f: f})
			sizes = append(sizes, e.size)
			left -= entryCost(e.name)
		} else {
			left -= p.sizes[i]
		}
	}
	if len(items) == 0 || left < int64(len(items))*2048 {
		return nil, false
	}
	for k, s := range share(left-left/100, sizes) {
		items[k].share = s
	}
	return items, true
}

func countKinds(items []inner) string {
	n := map[string]int{}
	for _, it := range items {
		if it.share < it.f.Size {
			n[it.f.Kind]++
		}
	}
	var p []string
	for _, k := range [][3]string{{"image", "imagen", "imágenes"}, {"video", "vídeo", "vídeos"}, {"audio", "audio", "audios"}} {
		switch c := n[k[0]]; {
		case c == 1:
			p = append(p, "1 "+k[1])
		case c > 1:
			p = append(p, fmt.Sprintf("%d %s", c, k[2]))
		}
	}
	if len(p) > 1 {
		return strings.Join(p[:len(p)-1], ", ") + " y " + p[len(p)-1]
	}
	return strings.Join(p, "")
}

// errIlegible: está dañado o no se puede abrir. No impide hacer más ligero lo demás.
var errIlegible = errors.New("no se puede abrir")

// tryInner dice cómo quedaría el más pesado de cada tipo con lo que le toca; se da la peor
// nota. Si ese está dañado se mira el siguiente.
func (w *chooser) tryInner(ctx context.Context, items []inner) (look int, err error) {
	err = errIlegible
	for _, kind := range []string{"image", "video", "audio"} {
		var big []inner
		for _, it := range items {
			if it.f.Kind == kind && it.share < it.f.Size {
				big = append(big, it)
			}
		}
		slices.SortStableFunc(big, func(a, b inner) int { return cmp.Compare(b.f.Size, a.f.Size) })
		for _, it := range big[:min(len(big), 5)] {
			l, e := w.a.tryOne(ctx, it.f, it.share, w.req.Change)
			if ctx.Err() != nil {
				return 0, ctx.Err()
			}
			if errors.Is(e, errIlegible) {
				continue
			}
			if e != nil {
				return 0, e
			}
			look, err = max(look, l), nil
			break
		}
	}
	return look, err
}

func (a *App) tryOne(ctx context.Context, f FileInfo, target int64, change bool) (int, error) {
	if f.Kind == "image" {
		var r *docs.Fit
		err := docs.FitImages(ctx, f.Path, docs.FitOptions{Target: target}, codec(), innerFormats(f, change), func(x *docs.Fit) {
			if r == nil || x.Rank() > r.Rank() {
				r = x
			}
		})
		if err != nil {
			return 0, fmt.Errorf("%w: %w", errIlegible, err)
		}
		if !r.Reached {
			return 0, tooBig(r.Size())
		}
		return int(r.Look()), nil
	}
	in, err := probe(ctx, f)
	if err != nil {
		return 0, fmt.Errorf("%w: %w", errIlegible, err)
	}
	opt := media.ReduceOptions{TargetBytes: target}
	var t *media.Try
	if f.Kind == "video" {
		t, err = media.TryVideo(ctx, ffmpegPath(), in, opt)
	} else {
		if opt.Format = media.KeepAudio(in); change {
			opt.Format = bestAudio(ctx, ffmpegPath(), in, opt)
		}
		t, err = media.TryAudio(ctx, ffmpegPath(), in, opt)
	}
	if err != nil {
		return 0, err
	}
	return t.Look, nil
}

// innerFormats: dentro de un ZIP solo se cambia a formatos que abre todo el mundo.
func innerFormats(f FileInfo, change bool) []string {
	if !change || docs.Animated(f.Path) {
		return []string{""}
	}
	out := []string{}
	if all, err := docs.FitFormats(f.Path, nil); err == nil {
		out = all
	}
	if len(out) == 0 {
		return []string{""}
	}
	return out
}

func (w *chooser) measureZip(ctx context.Context) error {
	p, err := packZip(ctx, w.files)
	if err != nil {
		return err
	}
	target := w.req.Target
	size := p.size()
	whole := Choice{ID: "zip", Title: "Un ZIP normal", Size: size, Target: target, Fits: p.room() <= target, Ready: true, About: !p.exact, rank: 100}
	whole.look(0, false)
	whole.Detail = "Todo dentro, sin tocar nada"
	w.put(whole, whole.Fits)
	if whole.Fits {
		return nil
	}
	parts, ok := splitZip(p, target)
	if ok {
		c := Choice{ID: "split", Title: fmt.Sprintf("%d ZIP sueltos", len(parts)), Size: size, Target: target, Fits: true, Ready: true, About: !p.exact, rank: 90}
		c.look(0, false)
		c.Detail = "Cada uno pesa menos de " + humanSize(target) + " y se abre por su cuenta"
		if len(parts) > 5 { // tantos envíos ya no compensan: se deja, pero no el primero
			c.rank = 45
		}
		w.put(c, true)
	}
	var look int
	items, can := innerMedia(p, target)
	if can {
		look, err = w.tryInner(ctx, items)
		can = err == nil
	}
	if ctx.Err() != nil {
		return ctx.Err()
	}
	if !can {
		if !ok {
			w.reachable(ctx, p, target)
		}
		return ctx.Err()
	}
	c := Choice{ID: "inside", Title: "Un ZIP con lo de dentro más ligero", Size: target - target/50, Target: target, Fits: true, Ready: true, About: true}
	c.look(look, false)
	c.rank = 100 - 20*float64(look)
	c.Detail = "Reduce " + countKinds(items)
	c.Note = "Lo demás va tal cual. Los originales no se tocan."
	w.put(c, true)
	return nil
}

// reachable busca hasta dónde se llega reduciendo lo de dentro, cuando en target no cabe.
func (w *chooser) reachable(ctx context.Context, p *packed, target int64) {
	for t := target * 5 / 4; t < p.size() && ctx.Err() == nil; t = t * 5 / 4 {
		items, can := innerMedia(p, t)
		if !can {
			continue
		}
		if _, err := w.tryInner(ctx, items); err == nil {
			w.mu.Lock()
			w.list.Least = t
			w.mu.Unlock()
			return
		}
	}
}

// splitZip reparte lo de dentro en varios ZIP que no pasen del peso. ok es false si algo
// pesa demasiado él solo o saldrían demasiados.
func splitZip(p *packed, target int64) (parts [][]int, ok bool) {
	room := target - 256
	if !p.exact { // calculado con muestras: con margen
		room -= target / 20
	}
	order := []int{}
	for i, e := range p.list {
		if !e.dir {
			if p.sizes[i] > room {
				return nil, false
			}
			order = append(order, i)
		}
	}
	slices.SortStableFunc(order, func(a, b int) int {
		switch d := p.sizes[b] - p.sizes[a]; {
		case d > 0:
			return 1
		case d < 0:
			return -1
		}
		return 0
	})
	var left []int64
	for _, i := range order {
		put := false
		for k := range parts {
			if left[k] >= p.sizes[i] {
				parts[k], left[k], put = append(parts[k], i), left[k]-p.sizes[i], true
				break
			}
		}
		if !put {
			if len(parts) == maxParts {
				return nil, false
			}
			parts, left = append(parts, []int{i}), append(left, room-p.sizes[i])
		}
	}
	for _, q := range parts {
		slices.Sort(q) // en el orden de la carpeta
	}
	return parts, len(parts) > 1
}

// ---------- hacerlo ----------

// runZipFit hace el ZIP (o los ZIP) por debajo de un peso.
func (a *App) runZipFit(ctx context.Context, req RunReq, files []FileInfo, pr progressFn) ([]RunItem, error) {
	pr(0, 0, -1, "Mirando lo de dentro…")
	p, err := packZip(ctx, files)
	if err != nil {
		return nil, err
	}
	target := req.TargetBytes
	name := strings.TrimSuffix(zipName(files), ".zip")
	if req.Format == "" && p.room() > target { // sin esperar a las pruebas: la que habría salido marcada
		if c, ok := a.elige(ctx, req, files); ok {
			req.Format = c.ID
		} else if ctx.Err() != nil {
			return nil, ctx.Err()
		}
	}
	switch req.Format {
	case "split":
		parts, ok := splitZip(p, target)
		if !ok {
			return nil, errors.New("Algo de dentro pesa más que eso él solo: no se puede repartir. Elige otro peso.")
		}
		return a.runSplit(ctx, p, parts, files, name, target, pr)
	case "inside":
		return a.runInside(ctx, req, p, files, name, pr)
	}
	no := func(n int64) error {
		return fmt.Errorf("En ZIP se queda en %s: no cabe en %s. Prueba con un peso mayor.", humanSize(n), humanSize(target))
	}
	if p.exact && p.size() > target {
		return nil, no(p.size())
	}
	out := uniquePath(files[0].Dir, name+".zip")
	out, n, more, err := saveZip(ctx, out, p.list, p.total, pr)
	if err != nil {
		return nil, err
	}
	after := sizeOf(out)
	if after > target { // se había calculado con muestras, o lo de dentro ha crecido mientras tanto
		os.Remove(out)
		return nil, no(after)
	}
	return []RunItem{{In: files[0].Path, Out: out, Before: n, After: after, Skipped: append(p.skipped, more...)}}, nil
}

func sizeOf(p string) int64 {
	st, err := os.Stat(p)
	if err != nil {
		return 0
	}
	return st.Size()
}

func (a *App) runSplit(ctx context.Context, p *packed, parts [][]int, files []FileInfo, name string, target int64, pr progressFn) ([]RunItem, error) {
	var items []RunItem
	undo := func() {
		for _, r := range items {
			os.Remove(r.Out) // recién hechos: a medias no sirven
		}
	}
	var done int64
	for k, idx := range parts {
		var list []zipEntryIn
		var total int64
		for _, i := range idx {
			list = append(list, p.list[i])
			total += p.list[i].size
		}
		out := uniquePath(files[0].Dir, fmt.Sprintf("%s (%d de %d).zip", name, k+1, len(parts)))
		out, n, more, err := saveZip(ctx, out, list, total, func(f, s, e float64, st string) {
			pr((float64(done)+f*float64(total))/float64(max(p.total, 1)), 0, -1, fmt.Sprintf("ZIP %d de %d", k+1, len(parts)))
		})
		if err != nil {
			undo()
			return nil, err
		}
		it := RunItem{In: files[0].Path, Out: out, Before: n, After: sizeOf(out), Skipped: more}
		if k == 0 {
			it.Skipped = append(it.Skipped, p.skipped...)
		}
		items = append(items, it)
		if it.After > target {
			undo()
			return nil, errors.New("Los archivos han cambiado mientras se comprimían. Vuelve a intentarlo.")
		}
		done += total
	}
	return items, nil
}

// runInside hace más ligero lo de dentro en una carpeta temporal y luego el ZIP.
func (a *App) runInside(ctx context.Context, req RunReq, p *packed, files []FileInfo, name string, pr progressFn) ([]RunItem, error) {
	items, ok := innerMedia(p, req.TargetBytes)
	if !ok {
		return nil, errors.New("No cabe en ese peso: lo de dentro no se puede hacer tan ligero.")
	}
	tmp, err := os.MkdirTemp("", "TurboMENU-zip-*")
	if err != nil {
		return nil, errors.New("No se puede escribir en la carpeta temporal (¿disco lleno?)")
	}
	defer os.RemoveAll(tmp)
	list := slices.Clone(p.list)
	sizes := slices.Clone(p.sizes)
	var work, done atomic.Int64
	for _, it := range items {
		if it.share < it.f.Size {
			work.Add(it.f.Size)
		}
	}
	var mu sync.Mutex
	light := map[int]inner{} // los que ya van más ligeros
	failed := 0
	one := func(it inner, share int64, sub progressFn) {
		r, err := a.shrinkInner(ctx, it.f, share, req.Change, filepath.Join(tmp, fmt.Sprintf("%d", it.i)), sub)
		mu.Lock()
		defer mu.Unlock()
		if err != nil {
			if _, before := light[it.i]; !before {
				failed++
			}
			return
		}
		light[it.i] = it
		e := &list[it.i]
		e.path, e.size = r, sizeOf(r)
		if ext := filepath.Ext(r); !strings.EqualFold(ext, filepath.Ext(e.name)) {
			e.name = freeName(list, it.i, strings.TrimSuffix(e.name, filepath.Ext(e.name))+strings.ToLower(ext))
		}
		sizes[it.i] = e.size + entryCost(e.name)
	}
	step := func(extra float64) {
		pr(0.9*min((float64(done.Load())+extra)/float64(max(work.Load(), 1)), 1), 0, -1, "Reduciendo lo de dentro")
	}
	// Primero las imágenes y los audios, varios a la vez; los vídeos al final y de uno en
	// uno, que se quedan con lo que haya sobrado.
	several := func(list []inner) {
		var wg sync.WaitGroup
		sem := make(chan struct{}, min(max(runtime.NumCPU()/4, 1), 4))
		for _, it := range list {
			wg.Add(1)
			sem <- struct{}{}
			go func() {
				defer wg.Done()
				defer func() { <-sem }()
				if ctx.Err() == nil {
					one(it, it.share, func(float64, float64, float64, string) {})
					done.Add(it.f.Size)
					step(0)
				}
			}()
		}
		wg.Wait()
	}
	var videos, small []inner
	for _, it := range items {
		switch {
		case it.share >= it.f.Size:
		case it.f.Kind == "video":
			videos = append(videos, it)
		default:
			small = append(small, it)
		}
	}
	several(small)
	slices.SortFunc(videos, func(a, b inner) int { return int(min(max(a.f.Size-b.f.Size, -1), 1)) })
	for k, it := range videos {
		if ctx.Err() != nil {
			break
		}
		left := req.TargetBytes - req.TargetBytes/200 - 256
		open := map[int]bool{}
		var weigh []int64
		for _, v := range videos[k:] {
			open[v.i] = true
			weigh = append(weigh, v.f.Size)
			left -= entryCost(list[v.i].name)
		}
		for i, s := range sizes {
			if !open[i] {
				left -= s
			}
		}
		one(it, max(share(left, weigh)[0], 1), func(f, _, _ float64, _ string) { step(f * float64(it.f.Size)) })
		done.Add(it.f.Size)
		step(0)
	}
	over := func() int64 {
		n := 256 - req.TargetBytes
		for _, s := range sizes {
			n += s
		}
		return n
	}
	// Una foto dañada, o una que no da más de sí, no cabe en lo que le tocaba: lo que falta se
	// quita de las que más pesan, sin volver a hacerlas todas.
	for turn := 0; turn < 3 && ctx.Err() == nil && p.exact && over() > 0; turn++ {
		need, more := over(), heaviest(light, sizes, over())
		if len(more) == 0 {
			break
		}
		var sum int64
		for _, it := range more {
			sum += sizes[it.i]
		}
		for k := range more {
			more[k].share = int64(float64(sizes[more[k].i]) * (1 - float64(need)*1.1/float64(sum)))
		}
		several(more)
	}
	if ctx.Err() != nil {
		return nil, ctx.Err()
	}
	var total int64
	for i := range list {
		total += list[i].size
	}
	if p.exact && over() > 0 {
		return nil, tooBig(over() + req.TargetBytes)
	}
	out := uniquePath(files[0].Dir, name+" (reducido).zip")
	out, _, more, err := saveZip(ctx, out, list, total, func(f, s, e float64, st string) { pr(0.9+0.1*f, 0, -1, st) })
	if err != nil {
		return nil, err
	}
	after := sizeOf(out)
	if after > req.TargetBytes {
		os.Remove(out)
		return nil, tooBig(after)
	}
	note := ""
	if len(light) > 0 {
		note = fmt.Sprintf("Dentro van más ligeros %s: guarda los originales si los quieres con toda su calidad.", countKinds(slices.Collect(maps.Values(light))))
		if failed > 0 {
			note += fmt.Sprintf(" %s tal cual: no se %s podido aligerar.", map[bool]string{true: "Uno va", false: fmt.Sprintf("%d van", failed)}[failed == 1], map[bool]string{true: "ha", false: "han"}[failed == 1])
		}
	}
	return []RunItem{{In: files[0].Path, Out: out, Before: p.total, After: after, Skipped: append(p.skipped, more...), Note: note}}, nil
}

// heaviest son las que más pesan de las ya hechas, las justas para quitarles need sin que se
// note mucho. Vacío si haría falta quitarles más de la mitad.
func heaviest(done map[int]inner, sizes []int64, need int64) []inner {
	all := []inner{}
	for _, it := range done {
		if it.f.Kind != "video" {
			all = append(all, it)
		}
	}
	slices.SortFunc(all, func(a, b inner) int {
		return cmp.Or(cmp.Compare(sizes[b.i], sizes[a.i]), cmp.Compare(a.i, b.i))
	})
	var sum int64
	for k, it := range all {
		if sum += sizes[it.i]; need*100 <= sum*15 {
			return all[:k+1]
		}
	}
	if need*2 > sum {
		return nil
	}
	return all
}

// freeName evita que dos archivos del ZIP acaben con el mismo nombre al cambiar de tipo.
func freeName(list []zipEntryIn, self int, name string) string {
	ext := filepath.Ext(name)
	base := strings.TrimSuffix(name, ext)
	for n := 2; slices.IndexFunc(list, func(e zipEntryIn) bool { return strings.EqualFold(e.name, name) }) >= 0; n++ {
		name = fmt.Sprintf("%s (%d)%s", base, n, ext)
	}
	return name
}

// shrinkInner deja en dst+ext la versión ligera de un archivo.
func (a *App) shrinkInner(ctx context.Context, f FileInfo, target int64, change bool, dst string, pr progressFn) (string, error) {
	if f.Kind == "image" {
		var r *docs.Fit
		err := docs.FitImages(ctx, f.Path, docs.FitOptions{Target: target}, codec(), innerFormats(f, change), func(x *docs.Fit) {
			if r == nil || x.Rank() > r.Rank() {
				r = x
			}
		})
		if err != nil {
			return "", err
		}
		if r.Size() >= f.Size {
			return "", docs.ErrNotSmaller
		}
		out := dst + "." + r.Ext()
		fh, err := os.Create(out)
		if err != nil {
			return "", err
		}
		_, err = fh.Write(r.Data)
		if e := fh.Close(); err == nil {
			err = e
		}
		return out, err
	}
	in, err := probe(ctx, f)
	if err != nil {
		return "", err
	}
	opt := media.ReduceOptions{TargetBytes: target}
	ext := "mp4"
	if f.Kind == "audio" {
		if opt.Format = media.KeepAudio(in); change {
			if k := bestAudio(ctx, ffmpegPath(), in, opt); k != "" {
				opt.Format = k
			}
		}
		ext = opt.Format
	}
	opt.Out = dst + "." + ext
	r, err := media.Reduce(ctx, ffmpegPath(), in, opt, func(p media.Progress) { pr(p.Fraction, 0, -1, "") })
	if err != nil {
		return "", err
	}
	return r.Path, nil
}

// ---------- lo que se enseña antes de empezar ----------

// Lo que ya es un comprimido: meterlo en un ZIP no le quita peso.
var packedExt = map[string]bool{"zip": true, "rar": true, "7z": true, "gz": true, "xz": true, "bz2": true, "zst": true, "cab": true, "jar": true, "apk": true}

func allPacked(files []FileInfo) bool {
	for _, f := range files {
		if f.IsDir || !packedExt[lowerExt(f.Path)] {
			return false
		}
	}
	return len(files) > 0
}

// planFolder mira por encima lo que hay dentro para saber qué ofrecer.
func (a *App) planFolder(p *Plan, files []FileInfo) {
	list, total, _, err := listZip(files)
	if err != nil {
		return
	}
	p.OrigSize = total
	n := 0
	for _, e := range list {
		if e.dir {
			continue
		}
		n++
		if k := kindOf(e.path); k == "image" || k == "audio" {
			p.Change = true
		}
	}
	if len(files) == 1 && files[0].IsDir {
		p.Info = fmt.Sprintf("Carpeta · <b>%s</b> · %d %s", humanSize(total), n, map[bool]string{true: "archivo", false: "archivos"}[n == 1])
	}
	planGoals(p, files)
}
