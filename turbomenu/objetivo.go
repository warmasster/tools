package main

// Reducir a un peso: los pesos que se ofrecen (los de siempre y los propios), cómo
// quedaría en cada formato (calculado por detrás) y hacerlo de verdad.

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"turbomenu/internal/docs"
	"turbomenu/internal/media"
)

// ---------- pesos ----------

// OwnSize es un tamaño guardado por el usuario: un peso o un ancho en píxeles.
type OwnSize struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Bytes int64  `json:"bytes,omitempty"`
	Side  int    `json:"side,omitempty"`
}

// LastPick es lo último que se eligió con un tipo de archivo. Nunca lleva «Reemplazar el
// original»: eso se decide cada vez.
type LastPick struct {
	Goal     string `json:"goal,omitempty"`   // tarjeta de peso ("discord", "own:…", "cust")
	Bytes    int64  `json:"bytes,omitempty"`  // el peso escrito a mano
	Preset   string `json:"preset,omitempty"` // o la calidad
	Quality  int    `json:"quality,omitempty"`
	Scale    string `json:"scale,omitempty"`
	Change   bool   `json:"change,omitempty"` // la casilla de cambiar de formato
	All      bool   `json:"all,omitempty"`    // el peso era para todo junto
	Clean    bool   `json:"clean,omitempty"`  // quitar lugar y cámara
	Target   string `json:"target,omitempty"` // al convertir, el formato
	GIFFps   int    `json:"gifFps,omitempty"`
	GIFWidth int    `json:"gifWidth,omitempty"`
}

// reduceData es reducir.json: los tamaños propios y lo último de cada cosa. Va aparte de
// settings.json para que una versión anterior, que no lo conoce, no lo borre al guardar.
type reduceData struct {
	Sizes []OwnSize           `json:"sizes"`
	Last  map[string]LastPick `json:"last"`
}

var reduceMu sync.Mutex

func reduceFile() string { return filepath.Join(dataDir(), "reducir.json") }

func readReduce() (reduceData, bool) {
	var d reduceData
	ok := loadJSON(reduceFile(), &d) != errNoLeido
	if d.Last == nil {
		d.Last = map[string]LastPick{}
	}
	if d.Sizes == nil {
		d.Sizes = []OwnSize{}
	}
	return d, ok
}

func getReduce() reduceData {
	reduceMu.Lock()
	defer reduceMu.Unlock()
	d, _ := readReduce()
	return d
}

func updateReduce(f func(d *reduceData)) error {
	reduceMu.Lock()
	defer reduceMu.Unlock()
	d, ok := readReduce()
	if !ok {
		return errors.New("No se pueden leer tus tamaños guardados: no se guarda encima para no perderlos")
	}
	f(&d)
	b, _ := json.MarshalIndent(d, "", "  ")
	if err := guardaBytes(reduceFile(), b); err != nil {
		return errors.New("No se ha podido guardar (¿disco lleno?)")
	}
	return nil
}

// Goal es una tarjeta de peso.
type Goal struct {
	ID    string `json:"id"`
	Title string `json:"title"`
	Sub   string `json:"sub"`
	Bytes int64  `json:"bytes,omitempty"`
	Side  int    `json:"side,omitempty"`
	Brand string `json:"brand,omitempty"`
	Icon  string `json:"icon,omitempty"`
	Own   bool   `json:"own,omitempty"`
	Rec   bool   `json:"rec,omitempty"`
	All   bool   `json:"all,omitempty"` // con varios archivos, lo normal es que sea para todos juntos
}

const sizeMail int64 = 25 << 20

var knownGoals = []Goal{
	{ID: "discord", Title: "Discord", Bytes: media.SizeDiscord, Brand: "D"},
	{ID: "whatsapp", Title: "WhatsApp", Bytes: media.SizeWhatsApp, Brand: "W"},
	{ID: "correo", Title: "Correo", Bytes: sizeMail, Icon: "mail", All: true},
}

// Pesos redondos para lo que ya cabe en los de arriba.
var roundGoals = []int64{5 << 20, 2 << 20, 1 << 20, 500 << 10, 200 << 10, 100 << 10, 50 << 10}

// planGoals pone las tarjetas de peso que tienen sentido y apunta dónde cabe ya tal cual.
func planGoals(p *Plan, files []FileInfo) {
	var biggest, total int64
	for _, f := range files {
		biggest = max(biggest, f.Size)
		total += f.Size
	}
	if p.Kind == "zip" {
		biggest = p.OrigSize
		total = p.OrigSize
	}
	add := func(g Goal) {
		size := biggest
		if g.All {
			size = total
		}
		if g.Bytes > 0 && size <= g.Bytes {
			p.FitsIn = append(p.FitsIn, g.Title)
			return
		}
		if g.Sub == "" {
			g.Sub = "Menos de " + humanSize(g.Bytes)
		}
		p.Goals = append(p.Goals, g)
	}
	for _, g := range knownGoals {
		add(g)
	}
	if n := len(p.Goals); n < 2 {
		for _, b := range roundGoals {
			if b <= biggest*6/10 && n < 2 {
				add(Goal{ID: "kb" + strconv.FormatInt(b>>10, 10), Title: humanSize(b), Sub: "Para webs y formularios", Bytes: b, Icon: "gauge"})
				n++
			}
		}
	}
	if len(p.Goals) > 0 {
		p.Goals[0].Rec = p.Kind == "video"
	}
	for _, s := range getReduce().Sizes {
		g := Goal{ID: "own:" + s.ID, Title: s.Name, Bytes: s.Bytes, Side: s.Side, Icon: "pen", Own: true}
		if s.Side > 0 {
			if p.Kind == "zip" || p.Kind == "audio" || p.Kind == "doc" || p.side > 0 && p.side <= s.Side {
				continue
			}
			g.Sub = fmt.Sprintf("%d píxeles de ancho como mucho", s.Side)
		}
		add(g)
	}
}

// AddSize guarda un tamaño propio: un peso en bytes o un ancho en píxeles.
func (a *App) AddSize(name string, bytes int64, side int) (OwnSize, error) {
	name = strings.TrimSpace(name)
	switch {
	case name == "":
		return OwnSize{}, errors.New("Ponle un nombre")
	case len([]rune(name)) > 24:
		return OwnSize{}, errors.New("El nombre es muy largo: 24 letras como mucho")
	case bytes <= 0 && side <= 0:
		return OwnSize{}, errors.New("Pon un número mayor que 0")
	case bytes > 0 && bytes < 10<<10:
		return OwnSize{}, errors.New("Es muy poco: pon 10 KB o más")
	case side > 0 && (side < 32 || side > 20000):
		return OwnSize{}, errors.New("El ancho tiene que estar entre 32 y 20000 píxeles")
	}
	s := OwnSize{ID: strconv.FormatInt(time.Now().UnixNano(), 36), Name: name, Bytes: bytes, Side: side}
	full := false
	err := updateReduce(func(st *reduceData) {
		if full = len(st.Sizes) >= 12; !full {
			// El reloj de Windows va a saltos: dos seguidos podrían llamarse igual.
			for slices.ContainsFunc(st.Sizes, func(o OwnSize) bool { return o.ID == s.ID }) {
				s.ID += "a"
			}
			st.Sizes = append(st.Sizes, s)
		}
	})
	if full {
		return OwnSize{}, errors.New("Ya tienes 12 tamaños: quita alguno antes")
	}
	return s, err
}

// RemoveSize quita un tamaño propio y devuelve el que era, para poder deshacerlo.
func (a *App) RemoveSize(id string) (OwnSize, error) {
	var gone OwnSize
	id = strings.TrimPrefix(id, "own:")
	err := updateReduce(func(s *reduceData) {
		left := []OwnSize{}
		for _, o := range s.Sizes {
			if o.ID == id {
				gone = o
			} else {
				left = append(left, o)
			}
		}
		s.Sizes = left
	})
	return gone, err
}

func lastKey(mode, kind string) string { return mode + "-" + kind }

func rememberPick(mode, kind string, l LastPick) {
	updateReduce(func(d *reduceData) { d.Last[lastKey(mode, kind)] = l })
}

// ---------- cómo quedaría ----------

// FitReq es lo que se quiere: un peso (o un ancho) y qué se puede cambiar para llegar.
type FitReq struct {
	Target int64   `json:"target"`
	Side   int     `json:"side"`
	All    bool    `json:"all"`    // con varios archivos, el peso es para todos juntos
	Change bool    `json:"change"` // se puede cambiar de formato
	Clean  bool    `json:"clean"`  // sin lugar ni cámara
	Start  float64 `json:"start"`
	Length float64 `json:"length"`
}

// Choice es una forma de llegar al peso.
type Choice struct {
	ID       string `json:"id"` // el formato: jpeg, h264, flac, zip, split…
	Title    string `json:"title"`
	Size     int64  `json:"size"`
	Target   int64  `json:"target"` // lo que hay que pedir para que salga esto
	Look     int    `json:"look"`   // 0 no pierde nada … 4 se nota mucho
	LookText string `json:"lookText"`
	Detail   string `json:"detail,omitempty"`
	Note     string `json:"note,omitempty"` // lo que hay que saber antes de elegirlo
	Rec      bool   `json:"rec,omitempty"`
	Fits     bool   `json:"fits"`
	Ready    bool   `json:"ready"`           // ya está medido
	About    bool   `json:"about,omitempty"` // peso aproximado
	View     bool   `json:"view,omitempty"`  // se puede ver el antes y el después
	Short    int    `json:"short,omitempty"` // vídeo: lado corto que mejor ha quedado
	rank     float64
}

// ChoiceList son las formas de llegar que hay por ahora.
type ChoiceList struct {
	ID    int      `json:"id"`
	Items []Choice `json:"items"`
	Done  bool     `json:"done"`
	Msg   string   `json:"msg,omitempty"`
	Least int64    `json:"least,omitempty"` // no se puede llegar: lo mínimo es esto
}

var lookWords = []string{"No pierde nada", "Se ve igual", "Casi igual", "Se nota", "Se nota mucho"}
var hearWords = []string{"No pierde nada", "Suena igual", "Suena casi igual", "Se nota", "Se nota mucho"}

func (c *Choice) look(n int, audio bool) {
	c.Look, c.LookText = n, lookWords[n]
	if audio {
		c.LookText = hearWords[n]
	}
}

// Lo que hay que saber de cada formato que no abre todo el mundo.
var formatNotes = map[string]string{
	"webp": "Lo abren los navegadores y los móviles; algún programa antiguo, no.",
	"avif": "No lo abre todo: mejor para el móvil o una web que para el trabajo.",
	"hevc": "No lo abre todo: va bien en móviles y teles nuevos; en algunos PC, no.",
	"av1":  "No lo abre todo: solo aparatos y programas de los últimos años.",
	"opus": "Se oye en el móvil, el navegador y Discord; en algún reproductor, no.",
	"flac": "Lo abren casi todos los reproductores.",
}

// note es lo que hay que saber de un formato. Sin la casilla no se elige, así que solo se dice
// si aun así sale en otro (un WAV en M4A, un BMP en PNG, un MKV en MP4).
func (w *chooser) note(id, ext string) string {
	if w.req.Change {
		return formatNotes[id]
	}
	f, _ := w.sample()
	if len(w.files) > 1 || lowerExt(f.Path) == ext || f.Kind == "image" && docs.SameFormat(f.Path, ext) {
		return ""
	}
	return fmt.Sprintf("Se guarda en %s: el original está en %s.", strings.ToUpper(ext), strings.ToUpper(lowerExt(f.Path)))
}

var codecNames = map[string]string{"h264": "MP4", "hevc": "MP4 (H.265)", "av1": "MP4 (AV1)"}

// fitStore guarda lo ya calculado para no repetirlo al pulsar «Reducir».
type fitStore struct {
	mu   sync.Mutex
	seq  int
	key  string
	imgs map[string]*docs.Fit
	docs map[string]*docs.DocFit
	anim map[string]*media.Try
}

func (s *fitStore) reset(key string) int {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.seq++
	if s.key != key {
		for _, t := range s.anim {
			os.Remove(t.Path)
		}
		s.key, s.imgs, s.docs, s.anim = key, map[string]*docs.Fit{}, map[string]*docs.DocFit{}, map[string]*media.Try{}
	}
	return s.seq
}

// keep guarda algo calculado si aún sirve (no se ha pedido otra cosa mientras tanto).
func (s *fitStore) keep(seq int, f func()) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.seq != seq {
		return false
	}
	f()
	return true
}

func (s *fitStore) image(id string) *docs.Fit {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.imgs[id]
}

// fitKey identifica un archivo y lo que se pide, para reutilizar lo ya calculado.
func fitKey(f FileInfo, req FitReq) string {
	return fmt.Sprintf("%s|%d|%d|%d|%d|%v|%.2f|%.2f", f.Path, f.Mod, f.Size, req.Target, req.Side, req.Clean, req.Start, req.Length)
}

func codec() docs.Codec {
	if ff := ffmpegPath(); ff != "" {
		return media.Stills{FFmpeg: ff}
	}
	return nil
}

// Choices dice cómo quedaría lo seleccionado en ese peso. Responde al momento con una
// primera idea y sigue probando por detrás (eventos "choices"). Pedir otra cosa cancela lo
// anterior.
func (a *App) Choices(req FitReq) ChoiceList {
	files, job := a.jobFiles()
	if job == nil || len(files) == 0 {
		return ChoiceList{Items: []Choice{}, Done: true, Msg: "No hay nada seleccionado"}
	}
	ctx, fin := a.newTask("choices")
	w := a.newChooser(req, files)
	w.quick(ctx)
	first := w.snapshot()
	docs.SetThreads(max(runtime.NumCPU()/2, 2)) // al reducir de verdad se quita
	go func() {
		if w.finish(ctx) {
			fin()
			w.send()
		}
	}()
	return first
}

func (a *App) newChooser(req FitReq, files []FileInfo) *chooser {
	id := a.fits.reset(fitKey(files[0], req) + "|" + strconv.Itoa(len(files)))
	return &chooser{a: a, req: req, files: files, kind: reduceKind(files), list: ChoiceList{ID: id, Items: []Choice{}}}
}

// finish prueba todo lo que toque. Devuelve false si se ha cancelado.
func (w *chooser) finish(ctx context.Context) bool {
	err := w.measure(ctx)
	if ctx.Err() != nil {
		return false
	}
	w.mu.Lock()
	defer w.mu.Unlock()
	w.list.Done = true
	if err != nil && len(w.list.Items) == 0 {
		w.list.Msg = err.Error()
	}
	w.least()
	return true
}

// FitView devuelve el antes y el después de una de las opciones ya calculadas.
func (a *App) FitView(id string) (map[string]string, error) {
	files, job := a.jobFiles()
	f := a.fits.image(id)
	if job == nil || f == nil || len(files) == 0 {
		return nil, errors.New("Aún se está calculando")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	b, c, err := docs.FitPreview(ctx, files[0].Path, f, codec(), 760)
	if err != nil {
		return nil, err
	}
	return map[string]string{"before": b, "after": c}, nil
}

func jpegURL(b []byte) string {
	if len(b) == 0 {
		return ""
	}
	return "data:image/jpeg;base64," + base64.StdEncoding.EncodeToString(b)
}

type chooser struct {
	a     *App
	req   FitReq
	files []FileInfo
	kind  string
	quiet bool // sin contarlo a la ventana
	mu    sync.Mutex
	list  ChoiceList
}

// elige hace las pruebas cuando se ha pulsado sin esperarlas y da la primera de la lista: la
// misma que habría salido marcada. ok es false si no cabe de ninguna forma o se ha cancelado.
func (a *App) elige(ctx context.Context, req RunReq, files []FileInfo) (c Choice, ok bool) {
	w := a.newChooser(FitReq{Target: req.TargetBytes, Side: req.Side, All: req.All, Change: req.Change, Clean: req.Clean, Start: req.Start, Length: req.Length}, files)
	w.quiet = true
	if !w.finish(ctx) {
		return Choice{}, false
	}
	if l := w.snapshot(); len(l.Items) > 0 && l.Items[0].Fits {
		return l.Items[0], true
	}
	return Choice{}, false
}

func (w *chooser) snapshot() ChoiceList {
	w.mu.Lock()
	defer w.mu.Unlock()
	l := w.list
	l.Items = append([]Choice{}, w.list.Items...)
	if slices.ContainsFunc(l.Items, func(c Choice) bool { return c.Fits }) {
		l.Items = slices.DeleteFunc(l.Items, func(c Choice) bool { return !c.Fits })
	}
	sort.SliceStable(l.Items, func(i, j int) bool { return l.Items[i].rank > l.Items[j].rank })
	// Lo que queda fatal sobra si hay algo mejor, y más de cuatro marean.
	if len(l.Items) > 1 && l.Items[0].Fits && l.Items[0].Look <= 3 && l.Done {
		keep := l.Items[:0:0]
		for i, c := range l.Items {
			if i == 0 || c.Look < 4 || l.Items[0].Look >= 3 {
				keep = append(keep, c)
			}
		}
		l.Items = keep
	}
	l.Items = l.Items[:min(len(l.Items), 4)]
	if len(l.Items) > 1 {
		l.Items[0].Rec = true
	}
	return l
}

// least apunta hasta dónde se puede llegar cuando no cabe de ninguna forma.
func (w *chooser) least() {
	if w.req.Target <= 0 {
		return
	}
	var low int64
	for _, c := range w.list.Items {
		if c.Fits {
			w.list.Least = 0
			return
		}
		if low == 0 || c.Size < low {
			low = c.Size
		}
	}
	if low > 0 && (w.list.Least == 0 || low < w.list.Least) {
		w.list.Least = low
	}
}

func (w *chooser) send() {
	if !w.quiet {
		w.a.emit("choices", w.snapshot())
	}
}

// put añade una opción o cambia la que ya estaba.
func (w *chooser) put(c Choice, tell bool) {
	w.mu.Lock()
	found := false
	for i := range w.list.Items {
		if w.list.Items[i].ID == c.ID {
			w.list.Items[i], found = c, true
		}
	}
	if !found {
		w.list.Items = append(w.list.Items, c)
	}
	w.mu.Unlock()
	if tell {
		w.send()
	}
}

func (w *chooser) drop(id string) {
	w.mu.Lock()
	defer w.mu.Unlock()
	for i, c := range w.list.Items {
		if c.ID == id {
			w.list.Items = append(w.list.Items[:i], w.list.Items[i+1:]...)
			return
		}
	}
}

// sample elige el archivo que representa a todos (el más pesado) y el peso que le toca.
func (w *chooser) sample() (FileInfo, int64) {
	big := 0
	sizes := make([]int64, len(w.files))
	for i, f := range w.files {
		sizes[i] = f.Size
		if f.Size > w.files[big].Size {
			big = i
		}
	}
	t := w.req.Target
	if w.req.All && t > 0 {
		t = share(t, sizes)[big]
	}
	return w.files[big], t
}

// share reparte un peso entre varios archivos: a los grandes les toca más, pero también se
// les quita más. Los que ya caben en su parte se quedan enteros.
func share(budget int64, sizes []int64) []int64 {
	out := append([]int64{}, sizes...)
	left := float64(max(budget, 0))
	open := map[int]bool{}
	for i := range sizes {
		open[i] = true
	}
	for len(open) > 0 {
		var sum float64
		for i := range open {
			sum += math.Pow(float64(max(sizes[i], 1)), 0.75)
		}
		whole := []int{}
		for i := range open {
			if t := left * math.Pow(float64(max(sizes[i], 1)), 0.75) / sum; t >= float64(sizes[i]) {
				whole = append(whole, i)
			} else {
				out[i] = int64(t)
			}
		}
		if len(whole) == 0 {
			break
		}
		for _, i := range whole {
			out[i] = sizes[i]
			left -= float64(sizes[i])
			delete(open, i)
		}
	}
	return out
}

// several completa una opción calculada con un archivo cuando hay más.
func (w *chooser) several(c *Choice) {
	if len(w.files) < 2 {
		return
	}
	c.About, c.View = true, false
	each := "el que más pesa"
	if w.req.All {
		var total int64
		for _, f := range w.files {
			total += f.Size
		}
		c.Size = min(w.req.Target, total)
		each = "todos juntos"
	}
	c.Detail = strings.TrimPrefix(c.Detail+", "+each, ", ")
	c.Target = w.req.Target
}

// quick da la primera idea sin leer casi nada.
func (w *chooser) quick(ctx context.Context) {
	if w.kind != "video" || w.req.Target <= 0 {
		return
	}
	f, target := w.sample()
	in, err := probe(ctx, f)
	if err != nil || f.Kind != "video" {
		return
	}
	for _, c := range w.codecs(ctx) {
		t, err := media.GuessVideo(in, w.videoOpt(target, c))
		if err != nil {
			continue
		}
		w.put(w.videoChoice(in, t, false), false)
	}
}

func (w *chooser) codecs(ctx context.Context) []string {
	if !w.req.Change {
		return []string{"h264"}
	}
	return media.VideoCodecs(ctx, ffmpegPath())
}

func (w *chooser) videoOpt(target int64, codec string) media.ReduceOptions {
	return media.ReduceOptions{TargetBytes: target, Codec: codec, Start: w.req.Start, Length: w.req.Length, MaxSide: w.req.Side}
}

func (w *chooser) videoChoice(in *media.Info, t *media.Try, ready bool) Choice {
	c := Choice{ID: t.Format, Title: codecNames[t.Format], Size: t.Size, Target: w.req.Target, Note: w.note(t.Format, "mp4"), Fits: true, Ready: ready, About: true}
	c.look(t.Look, false)
	c.rank = min(t.Score, 93) // de ahí para arriba se ve igual: gana el que lo abra todo
	if t.Score == 0 {
		c.rank = 100 - 20*float64(t.Look)
	}
	if t.Format != "h264" {
		c.rank -= 6 // tiene que quedar bastante mejor para compensar que no lo abra todo
	}
	if t.Format == "av1" {
		c.rank -= 3
	}
	var d []string
	if t.H > 0 {
		c.Short = min(t.W, t.H)
		d = append(d, fmt.Sprintf("%dp", c.Short))
	}
	if t.FPS > 0 {
		d = append(d, fmt.Sprintf("%.0f fotogramas por segundo", t.FPS))
	}
	c.Detail = strings.Join(d, ", ")
	w.several(&c)
	return c
}

// measure prueba de verdad cada opción.
func (w *chooser) measure(ctx context.Context) error {
	switch w.kind {
	case "video":
		return w.measureVideo(ctx)
	case "audio":
		return w.measureAudio(ctx)
	case "image":
		return w.measureImage(ctx)
	case "pdf", "doc":
		return w.measureDoc(ctx)
	}
	return w.measureZip(ctx)
}

func (w *chooser) measureVideo(ctx context.Context) error {
	ff := ffmpegPath()
	if ff == "" {
		return media.ErrNoFFmpeg
	}
	f, target := w.sample()
	in, err := probe(ctx, f)
	if err != nil {
		return err
	}
	if f.Kind == "audio" { // mezclados y el que más pesa es un audio
		return w.measureAudio(ctx)
	}
	if target <= 0 { // un ancho: calidad alta y se calcula lo que pesará
		opt := w.videoOpt(0, "h264")
		opt.Quality = media.QualityHigh
		n, err := media.EstimateSampled(ctx, ff, in, opt)
		if err != nil {
			return err
		}
		c := w.videoChoice(in, &media.Try{Format: "h264", Size: n, Look: media.LookSame}, true)
		c.Fits = n < f.Size
		w.put(c, false)
		return nil
	}
	var last error
	for _, k := range w.codecs(ctx) {
		t, err := media.TryVideo(ctx, ff, in, w.videoOpt(target, k))
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if err != nil {
			last = err
			w.drop(k)
			w.tooLong(media.Least(in, w.videoOpt(target, k)), target)
			continue
		}
		w.put(w.videoChoice(in, t, true), true)
	}
	return last
}

// tooLong guarda el mínimo de un vídeo o un audio que no cabe por lo que dura.
func (w *chooser) tooLong(least, target int64) {
	if least <= target {
		return
	}
	if w.req.All && target > 0 && len(w.files) > 1 {
		least = int64(float64(least) * float64(w.req.Target) / float64(target))
	}
	w.mu.Lock()
	w.list.Least = least
	w.mu.Unlock()
}

func (w *chooser) measureAudio(ctx context.Context) error {
	ff := ffmpegPath()
	if ff == "" {
		return media.ErrNoFFmpeg
	}
	f, target := w.sample()
	in, err := probe(ctx, f)
	if err != nil {
		return err
	}
	formats := []string{media.KeepAudio(in)}
	if w.req.Change {
		formats = media.AudioFormats(ctx, ff, in)
	}
	var last error
	for _, k := range formats {
		opt := media.ReduceOptions{TargetBytes: target, Format: k, Start: w.req.Start, Length: w.req.Length}
		t, err := media.TryAudio(ctx, ff, in, opt)
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if err != nil {
			last = err
			w.tooLong(media.Least(in, opt), target)
			continue
		}
		if t.Size > target { // el FLAC que no cabe
			if k != "flac" {
				w.tooLong(media.Least(in, opt), target)
			}
			continue
		}
		c := Choice{ID: k, Title: strings.ToUpper(k), Size: t.Size, Target: w.req.Target, Note: w.note(k, k), Fits: true, Ready: true, About: t.Look > 0}
		c.look(t.Look, true)
		if t.Bps > 0 {
			c.Detail = fmt.Sprintf("%d kbps", t.Bps/1000)
			if t.Mono {
				c.Detail += ", en un solo canal"
			}
		}
		c.rank = 100 - 20*float64(t.Look) - map[string]float64{"m4a": 1, "opus": 6}[k]
		w.several(&c)
		w.put(c, true)
	}
	return last
}

func (w *chooser) measureImage(ctx context.Context) error {
	f, target := w.sample()
	opt := docs.FitOptions{Target: target, MaxSide: w.req.Side, Clean: w.req.Clean}
	if target <= 0 {
		opt.Target, opt.MaxQuality = f.Size-1, 85
	}
	cd := codec()
	if docs.Animated(f.Path) {
		return w.measureAnim(ctx, f, opt)
	}
	var formats []string
	if w.req.Change {
		var err error
		if formats, err = docs.FitFormats(f.Path, cd); err != nil {
			return err
		}
	} else if k, err := docs.KeepFormat(f.Path, cd); err == nil {
		formats = []string{k}
	} else {
		return err
	}
	// Lo que ya se calculó con este mismo peso (al marcar o quitar la casilla) no se repite.
	left := []string{}
	for _, k := range formats {
		if r := w.a.fits.image(k); r != nil {
			w.putImage(r)
		} else {
			left = append(left, k)
		}
	}
	if len(left) == 0 {
		return nil
	}
	return docs.FitImages(ctx, f.Path, opt, cd, left, func(r *docs.Fit) { w.putImage(r) })
}

func (w *chooser) putImage(r *docs.Fit) {
	c := Choice{ID: r.Format, Title: r.Name(), Size: r.Size(), Target: w.req.Target, Detail: r.Detail(), Note: w.note(r.Format, r.Ext()), Fits: r.Reached, Ready: true, View: true}
	c.look(int(r.Look()), false)
	c.rank = r.Rank()
	if r.LosesAlpha {
		c.Note = "Pierde el fondo transparente: se queda blanco."
	}
	if !w.a.fits.keep(w.list.ID, func() { w.a.fits.imgs[r.Format] = r }) {
		return
	}
	w.several(&c)
	w.put(c, true)
}

func (w *chooser) measureAnim(ctx context.Context, f FileInfo, opt docs.FitOptions) error {
	r, err := docs.FitImage(ctx, f.Path, opt, nil)
	if err != nil {
		return err
	}
	w.putImage(r)
	ff := ffmpegPath()
	if !w.req.Change || ff == "" {
		return nil
	}
	in, err := probe(ctx, f)
	if err != nil {
		return err
	}
	for _, k := range []string{"mp4", "webp"} {
		t, err := media.TryAnim(ctx, ff, in, k, opt.Target)
		if ctx.Err() != nil {
			if t != nil {
				os.Remove(t.Path)
			}
			return ctx.Err()
		}
		if err != nil {
			continue
		}
		c := Choice{ID: k, Title: map[string]string{"mp4": "MP4 (vídeo)", "webp": "WebP con movimiento"}[k], Size: t.Size, Target: w.req.Target, Fits: t.Size <= opt.Target, Ready: true}
		c.look(t.Look, false)
		// En la escala de docs.Fit.Rank: a igualdad gana el GIF, pero si él queda un escalón
		// peor, no.
		c.rank = []float64{1, 0.967, 0.952, 0.912, 0.78}[t.Look]
		if k == "webp" {
			c.rank -= 0.001
		}
		c.Note = map[string]string{"mp4": "Se mueve igual, pero es un vídeo: en algunos sitios no se repite solo.", "webp": formatNotes["webp"]}[k]
		if t.W > 0 {
			c.Detail = fmt.Sprintf("%d × %d", t.W, t.H)
		}
		if !c.Fits {
			c.rank -= 5
		}
		if !w.a.fits.keep(w.list.ID, func() {
			if old := w.a.fits.anim[k]; old != nil {
				os.Remove(old.Path)
			}
			w.a.fits.anim[k] = t
		}) {
			os.Remove(t.Path)
			return ctx.Err()
		}
		w.several(&c)
		w.put(c, true)
	}
	return nil
}

func (w *chooser) measureDoc(ctx context.Context) error {
	f, target := w.sample()
	r, err := fitDoc(ctx, f, target, w.req.Side, nil)
	if err != nil {
		return err
	}
	w.a.fits.keep(w.list.ID, func() { w.a.fits.docs[f.Path] = r })
	c := Choice{ID: "doc", Title: strings.ToUpper(f.Ext), Size: r.Size(), Target: w.req.Target, Detail: r.Detail(), Fits: r.Reached, Ready: true}
	c.look(int(r.Look()), false)
	switch {
	case r.Images == 0 && !r.Reached:
		c.Note = "Casi todo lo que pesa es texto o dibujos: no hay fotos que reducir."
	case !r.Exact:
		c.Note = "El texto queda igual de nítido: solo se tocan las imágenes."
	}
	w.several(&c)
	w.put(c, false)
	return nil
}

func fitDoc(ctx context.Context, f FileInfo, target int64, side int, pr docs.Progress) (*docs.DocFit, error) {
	if f.Kind == "pdf" {
		return docs.FitPDF(ctx, f.Path, docs.DocOptions{Target: target, MaxSide: side}, pr)
	}
	return docs.FitOffice(ctx, f.Path, docs.DocOptions{Target: target, MaxSide: side}, pr)
}

// ---------- hacerlo ----------

// runFit reduce un archivo al peso que le toca.
func (a *App) runFit(ctx context.Context, req RunReq, f FileInfo, target int64, pr progressFn) (string, string, error) {
	switch f.Kind {
	case "video", "audio":
		return a.fitMedia(ctx, req, f, target, pr)
	case "image":
		return a.fitImage(ctx, req, f, target, pr)
	case "pdf", "doc":
		r := a.savedDoc(f, req, target)
		if r == nil {
			var err error
			if r, err = fitDoc(ctx, f, target, req.Side, docsProgress(pr)); err != nil {
				return "", "", err
			}
		}
		if target > 0 && !r.Reached {
			return "", "", tooBig(r.Size())
		}
		if r.Size() >= f.Size {
			return "", "", errors.New("Ya está todo lo comprimido que se puede: no pesaría menos.")
		}
		out, err := docs.SaveDoc(f.Path, r)
		return out, "", err
	}
	return "", "", errors.New("No se sabe tratar este tipo de archivo")
}

// tooBig avisa de hasta dónde se puede llegar.
func tooBig(least int64) error {
	return fmt.Errorf("No cabe en ese peso: lo mínimo a lo que se puede llegar es %s.", humanSize(least))
}

// saved dice si lo que se calculó para enseñarlo vale para lo que se pide ahora.
func (a *App) saved(f FileInfo, req RunReq, target int64) bool {
	a.fits.mu.Lock()
	defer a.fits.mu.Unlock()
	want := fitKey(f, FitReq{Target: target, Side: req.Side, Clean: req.Clean, Start: req.Start, Length: req.Length}) + "|1"
	return a.fits.key == want
}

func (a *App) savedDoc(f FileInfo, req RunReq, target int64) *docs.DocFit {
	if !a.saved(f, req, target) {
		return nil
	}
	a.fits.mu.Lock()
	defer a.fits.mu.Unlock()
	return a.fits.docs[f.Path]
}

func (a *App) fitMedia(ctx context.Context, req RunReq, f FileInfo, target int64, pr progressFn) (string, string, error) {
	ff := ffmpegPath()
	if ff == "" {
		return "", "", media.ErrNoFFmpeg
	}
	in, err := probe(ctx, f)
	if err != nil {
		return "", "", err
	}
	opt := media.ReduceOptions{TargetBytes: target, Start: req.Start, Length: req.Length, MaxSide: req.Side, Short: req.Short}
	if target <= 0 {
		opt.Quality = media.QualityHigh
	}
	if f.Kind == "video" {
		opt.Codec = req.Format
	} else {
		if opt.Format = req.Format; opt.Format == "flac" && !media.LosslessAudio(in) {
			opt.Format = "" // otro de la selección, que ya había perdido: en FLAC solo engordaría
		}
		if opt.Format == "" && req.Change {
			opt.Format = bestAudio(ctx, ff, in, opt)
		}
	}
	mp := func(p media.Progress) { pr(p.Fraction, p.Speed, p.ETA, p.Stage) }
	r, err := media.Reduce(ctx, ff, in, opt, mp)
	if err != nil && f.Kind == "audio" && opt.Format == "flac" && ctx.Err() == nil {
		// Sin pérdida no ha cabido por poco (se había calculado con trozos): el siguiente.
		opt.Format = "m4a"
		if r, err = media.Reduce(ctx, ff, in, opt, mp); err == nil {
			r.Note = "Sin perder nada no cabía por poco: se ha hecho en M4A."
		}
	}
	if err != nil {
		return "", "", err
	}
	return r.Path, r.Note, nil
}

// bestAudio elige formato cuando se pulsa «Reducir» sin esperar a las pruebas.
func bestAudio(ctx context.Context, ff string, in *media.Info, opt media.ReduceOptions) string {
	best, val := "", -1.0
	for _, k := range media.AudioFormats(ctx, ff, in) {
		opt.Format = k
		t, err := media.TryAudio(ctx, ff, in, opt)
		if err != nil || t.Size > opt.TargetBytes {
			continue
		}
		if v := 100 - 20*float64(t.Look) - map[string]float64{"m4a": 1, "opus": 6}[k]; v > val {
			best, val = k, v
		}
	}
	return best
}

func (a *App) fitImage(ctx context.Context, req RunReq, f FileInfo, target int64, pr progressFn) (string, string, error) {
	opt := docs.FitOptions{Target: target, Format: req.Format, MaxSide: req.Side, Clean: req.Clean}
	if target <= 0 {
		opt.Target, opt.MaxQuality = f.Size-1, 85
	}
	cd := codec()
	moves := docs.Animated(f.Path)
	if moves && req.Change && req.Format == "" {
		pr(0.05, 0, -1, "Buscando cómo queda mejor…")
		one := req
		one.TargetBytes = target
		if c, ok := a.elige(ctx, one, []FileInfo{f}); ok {
			req.Format = c.ID
		} else if ctx.Err() != nil {
			return "", "", ctx.Err()
		}
	}
	saved := a.saved(f, req, target)
	if moves && (req.Format == "mp4" || req.Format == "webp") {
		return a.fitAnim(ctx, req, f, opt.Target, saved)
	}
	pr(0.1, 0, -1, "")
	var r *docs.Fit
	if saved && req.Format != "" {
		r = a.fits.image(req.Format)
	}
	if r == nil {
		formats := []string{req.Format}
		if req.Format == "" && req.Change && !moves {
			var err error
			if formats, err = docs.FitFormats(f.Path, cd); err != nil {
				return "", "", err
			}
		}
		var all []*docs.Fit
		if err := docs.FitImages(ctx, f.Path, opt, cd, formats, func(x *docs.Fit) {
			all = append(all, x)
			pr(0.1+0.8*float64(len(all))/float64(len(formats)), 0, -1, "")
		}); err != nil {
			return "", "", err
		}
		if x := all[0]; req.other && req.Change && req.Format != "" && (!x.Reached || x.LosesAlpha || x.Look() >= docs.LookWorse) {
			// Se eligió por otra imagen de la selección y a esta no le va: se busca el suyo,
			// sin pasar a uno que se abra en menos sitios (salvo que haya transparencia).
			if formats, err := docs.FitFormats(f.Path, cd); err == nil {
				left := slices.DeleteFunc(formats, func(k string) bool {
					return k == req.Format || k == "avif" || k == "webp" && req.Format != "avif" && !x.LosesAlpha
				})
				if err := docs.FitImages(ctx, f.Path, opt, cd, left, func(x *docs.Fit) { all = append(all, x) }); err != nil && ctx.Err() != nil {
					return "", "", err
				}
			}
		}
		docs.Rank(all)
		r = all[0]
	}
	if !r.Reached && target > 0 {
		return "", "", tooBig(r.Size())
	}
	if r.Size() >= f.Size {
		return "", "", errors.New("Ya está todo lo comprimida que se puede: no pesaría menos.")
	}
	out, err := docs.SaveFit(f.Path, r)
	return out, "", err
}

func (a *App) fitAnim(ctx context.Context, req RunReq, f FileInfo, target int64, saved bool) (string, string, error) {
	var t *media.Try
	if saved {
		a.fits.mu.Lock()
		t = a.fits.anim[req.Format]
		delete(a.fits.anim, req.Format)
		a.fits.mu.Unlock()
	}
	if t == nil {
		ff := ffmpegPath()
		if ff == "" {
			return "", "", media.ErrNoFFmpeg
		}
		in, err := probe(ctx, f)
		if err != nil {
			return "", "", err
		}
		if t, err = media.TryAnim(ctx, ff, in, req.Format, target); err != nil {
			if t != nil {
				os.Remove(t.Path)
			}
			return "", "", err
		}
	}
	defer os.Remove(t.Path)
	if t.Size > target {
		return "", "", tooBig(t.Size)
	}
	out, err := copyTo(ctx, t.Path, media.OutputPath(f.Path, "reducido", req.Format))
	return out, "", err
}

// copyTo deja una copia de src en dst, de golpe (a medias no se ve) y sin pisar nada.
func copyTo(ctx context.Context, src, dst string) (string, error) {
	b, err := os.ReadFile(src)
	if err != nil || ctx.Err() != nil {
		return "", errors.New("No se ha podido leer el resultado. Vuelve a intentarlo.")
	}
	f, err := os.CreateTemp(filepath.Dir(dst), filepath.Base(dst)+".*.part")
	if err != nil {
		return "", errors.New("No se puede escribir en esa carpeta")
	}
	_, err = f.Write(b)
	if e := f.Close(); err == nil {
		err = e
	}
	if err == nil {
		dst, err = coloca(f.Name(), dst)
	}
	if err != nil {
		os.Remove(f.Name())
		return "", errors.New("No se ha podido guardar el archivo (¿disco lleno?)")
	}
	return dst, nil
}

// ---------- calidad que sí ahorra ----------

// BetterQuality busca la calidad más alta con la que la imagen pesaría menos que ahora
// (0 si con ninguna).
func (a *App) BetterQuality(path string, quality int, scale string) int {
	sc, _ := strconv.Atoi(scale)
	ctx, fin := a.newTask("quality")
	defer fin()
	return docs.SavingQuality(ctx, path, quality, sc)
}

// ---------- recortar ----------

// CutInfo es lo que hace falta para elegir un trozo.
type CutInfo struct {
	Path     string  `json:"path"`
	Duration float64 `json:"duration"`
	Width    int     `json:"width"`
	Height   int     `json:"height"`
}

// CutStrip saca unos fotogramas repartidos por el vídeo.
func (a *App) CutStrip(path string) ([]string, error) {
	ctx, fin := a.newTask("strip")
	defer fin()
	in, err := probe(ctx, statFile(path))
	if err != nil {
		return nil, err
	}
	out := []string{}
	for _, b := range media.Strip(ctx, ffmpegPath(), in, 8, 110) {
		out = append(out, jpegURL(b))
	}
	return out, ctx.Err()
}

// CutFrame devuelve el fotograma de un momento.
func (a *App) CutFrame(path string, at float64) (string, error) {
	ctx, fin := a.newTask("frame") // otra petición cancela la anterior: solo vale la última
	defer fin()
	in, err := probe(ctx, statFile(path))
	if err != nil {
		return "", err
	}
	b, err := media.Frame(ctx, ffmpegPath(), in, at, 720, false)
	return jpegURL(b), err
}

// ---------- mostrar varios ----------

// RevealAll abre la carpeta con todos los archivos marcados. Si están en varias, la del primero.
func (a *App) RevealAll(paths []string) {
	if len(paths) == 0 {
		return
	}
	dir := filepath.Dir(paths[0])
	var same []string
	for _, p := range paths {
		if strings.EqualFold(filepath.Dir(p), dir) {
			same = append(same, p)
		}
	}
	selectManyInExplorer(dir, same)
}
