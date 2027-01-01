package main

// «Reducir tamaño» y «Convertir»: decide qué opciones enseñar según lo seleccionado y
// ejecuta el trabajo con el motor que toque (vídeo/audio, imagen, PDF, documentos o ZIP).

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"

	"turbomenu/internal/docs"
	"turbomenu/internal/lock"
	"turbomenu/internal/media"
)

type PlanOpt struct {
	ID       string `json:"id"`
	Title    string `json:"title"`
	Sub      string `json:"sub,omitempty"`
	Est      int64  `json:"est,omitempty"`
	Icon     string `json:"icon,omitempty"`
	Brand    string `json:"brand,omitempty"`
	Rec      bool   `json:"rec,omitempty"`
	Disabled bool   `json:"disabled,omitempty"`
	Needs    string `json:"needs,omitempty"`
}

type PlanTarget struct {
	ID       string `json:"id"`
	Ext      string `json:"ext"`
	Name     string `json:"name"`
	Desc     string `json:"desc"`
	Group    string `json:"group"`
	Recent   bool   `json:"recent,omitempty"`
	GIF      bool   `json:"gif,omitempty"`
	Disabled bool   `json:"disabled,omitempty"`
	Needs    string `json:"needs,omitempty"`
	engine   string // media | docs | pdfjoin
	kind     string
}

type PlanScale struct {
	ID    string `json:"id"`
	Title string `json:"title"`
	Sub   string `json:"sub,omitempty"`
}

type PlanNote struct {
	Kind string `json:"kind,omitempty"`
	Text string `json:"text"`
}

type Plan struct {
	Mode      string       `json:"mode"`
	Kind      string       `json:"kind"` // video | audio | image | pdf | zip | doc | mixed
	Info      string       `json:"info,omitempty"`
	Needs     string       `json:"needs,omitempty"` // ffmpeg | office
	OrigSize  int64        `json:"origSize"`
	Presets   []PlanOpt    `json:"presets,omitempty"`
	Qualities []PlanOpt    `json:"qualities,omitempty"`
	Custom    bool         `json:"custom,omitempty"`
	Image     *ImagePlan   `json:"image,omitempty"`
	Targets   []PlanTarget `json:"targets,omitempty"`
	Notes     []PlanNote   `json:"notes,omitempty"`
	NoBin     bool         `json:"noBin,omitempty"`  // la unidad no tiene papelera: no se puede reemplazar el original
	Goals     []Goal       `json:"goals,omitempty"`  // pesos que se ofrecen
	FitsIn    []string     `json:"fitsIn,omitempty"` // sitios en los que ya cabe tal cual
	Change    bool         `json:"change,omitempty"` // tiene sentido cambiar de formato
	Better    bool         `json:"better,omitempty"` // con el motor de vídeo se podrían probar más formatos
	Cut       *CutInfo     `json:"cut,omitempty"`    // se puede recortar
	Photo     *PhotoPlan   `json:"photo,omitempty"`  // datos privados que llevan las fotos
	Last      *LastPick    `json:"last,omitempty"`   // lo que se eligió la última vez
	Packed    bool         `json:"packed,omitempty"` // ya está comprimido: no hay nada que hacer
	side      int          // lado largo de la imagen o el vídeo
	Error     string       `json:"error,omitempty"`
}

type ImagePlan struct {
	Quality int         `json:"quality"`
	Scales  []PlanScale `json:"scales"`
}

// planKind decide cómo tratar la selección.
func planKind(files []FileInfo) string {
	count := map[string]int{}
	for _, f := range files {
		count[f.Kind]++
	}
	n := len(files)
	switch {
	case n == 0:
		return "zip"
	case count["video"]+count["audio"] == n && count["video"] > 0:
		return "video"
	case count["audio"] == n:
		return "audio"
	case count["image"] == n:
		return "image"
	case count["pdf"] == n:
		return "pdf"
	case count["doc"] == n:
		return "doc"
	}
	return "zip"
}

// reduceKind es planKind para «Reducir»: los documentos de Office de antes (.doc, .xls…) no se
// pueden reducir por dentro, así que van en ZIP.
func reduceKind(files []FileInfo) string {
	k := planKind(files)
	if k == "doc" {
		for _, f := range files {
			if !docs.OfficeZip(f.Path) {
				return "zip"
			}
		}
	}
	return k
}

func ffmpegPath() string {
	ff, _ := media.Find(binDir())
	return ff
}

func ffprobePath() string {
	_, fp := media.Find(binDir())
	return fp
}

func (a *App) jobFiles() ([]FileInfo, *Job) {
	job := a.currentJob()
	if job == nil {
		return nil, nil
	}
	var files []FileInfo
	for _, p := range job.Paths {
		files = append(files, statFile(p))
	}
	return files, job
}

var probeCache sync.Map // ruta|fecha → *media.Info

func probe(ctx context.Context, f FileInfo) (*media.Info, error) {
	key := fmt.Sprintf("%s|%d|%d", f.Path, f.Mod, f.Size)
	if v, ok := probeCache.Load(key); ok {
		return v.(*media.Info), nil
	}
	fp := ffprobePath()
	if fp == "" {
		return nil, media.ErrNoFFmpeg
	}
	in, err := media.Probe(ctx, fp, f.Path)
	if err == nil {
		probeCache.Store(key, in)
	}
	return in, err
}

func mediaSub(in *media.Info) string {
	var parts []string
	label := "Vídeo"
	if in.Kind == "audio" {
		label = "Audio"
	}
	parts = append(parts, fmt.Sprintf("%s %s · <b>%s</b>", label, strings.ToUpper(in.Container), humanSize(in.Size)))
	if in.Kind == "video" && in.Height > 0 {
		short := min(in.Width, in.Height)
		res := fmt.Sprintf("%dp", short)
		if short >= 2100 {
			res = "4K"
		}
		parts = append(parts, res)
	}
	if in.Duration > 0 {
		d := int(in.Duration + .5)
		if d >= 3600 {
			parts = append(parts, fmt.Sprintf("%d:%02d:%02d", d/3600, d%3600/60, d%60))
		} else {
			parts = append(parts, fmt.Sprintf("%d:%02d", d/60, d%60))
		}
	}
	return strings.Join(parts, " · ")
}

func humanSize(b int64) string {
	units := []string{"B", "KB", "MB", "GB", "TB"}
	f := float64(b)
	i := 0
	for f >= 1024 && i < len(units)-1 {
		f /= 1024
		i++
	}
	if i == 0 {
		return fmt.Sprintf("%d B", b)
	}
	s := fmt.Sprintf("%.1f", f)
	if f >= 100 {
		s = fmt.Sprintf("%.0f", f)
	}
	return strings.Replace(strings.TrimSuffix(s, ".0"), ".", ",", 1) + " " + units[i]
}

// Plan prepara las opciones de «Reducir tamaño» (mode "reduce") o «Convertir».
func (a *App) Plan(mode string) Plan {
	files, job := a.jobFiles()
	if job == nil || len(files) == 0 {
		return Plan{Error: "No hay nada seleccionado"}
	}
	gen := a.generacion()
	p := Plan{Mode: mode, Kind: planKind(files)}
	for _, f := range files {
		p.OrigSize += f.Size
		if f.Err != "" {
			return Plan{Error: f.Name + ": no se encuentra"}
		}
	}
	if mode == "convert" {
		a.planConvert(&p, files)
	} else {
		p.Kind = reduceKind(files)
		a.planReduce(&p, files, gen)
		for _, f := range files {
			p.NoBin = p.NoBin || !lock.HasRecycleBin(f.Path)
		}
	}
	if l, ok := getReduce().Last[lastKey(mode, p.Kind)]; ok {
		p.Last = &l
	}
	return p
}

// planCut dice si se puede elegir un trozo (un solo vídeo que dure algo).
func planCut(p *Plan, files []FileInfo, in *media.Info) {
	if len(files) == 1 && in != nil && in.Kind == "video" && in.Duration >= 2 && in.Width > 0 && in.Container != "gif" {
		p.Cut = &CutInfo{Path: files[0].Path, Duration: in.Duration, Width: in.Width, Height: in.Height}
	}
}

func (a *App) planReduce(p *Plan, files []FileInfo, gen int) {
	switch p.Kind {
	case "video", "audio":
		if ffmpegPath() == "" {
			p.Needs = "ffmpeg"
			return
		}
		ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
		defer cancel()
		var first *media.Info
		if len(files) == 1 {
			in, err := probe(ctx, files[0])
			if err != nil {
				p.Error = err.Error()
				return
			}
			first = in
			p.Info = mediaSub(in)
			p.side = max(in.Width, in.Height)
			planCut(p, files, in)
		}
		p.Change = true
		planGoals(p, files)
		p.Qualities = []PlanOpt{{ID: "alta", Title: "Alta"}, {ID: "media", Title: "Media"}, {ID: "baja", Title: "Baja"}}
		if first != nil {
			for i := range p.Qualities {
				p.Qualities[i].Est = media.Estimate(first, media.ReduceOptions{Quality: p.Qualities[i].ID})
			}
			if p.Kind == "audio" {
				p.Qualities[1].Rec = true
			}
			if p.Kind == "audio" && !media.LosslessAudio(first) && first.AudioBitrate > 0 && first.AudioBitrate < 80_000 {
				p.Notes = append(p.Notes, PlanNote{Text: "Este audio ya está muy comprimido: si se reduce más, se notará."})
			}
			if s := media.Leaves(first); s != "" {
				p.Notes = append(p.Notes, PlanNote{Kind: "warn", Text: "El reducido irá " + s + "."})
			}
			// Estimaciones buenas (codificando unos segundos de muestra) en segundo plano.
			go a.sampleEstimates(first, gen)
		}
		if len(files) > 1 {
			p.Notes = append(p.Notes, PlanNote{Text: fmt.Sprintf("Se aplicará lo mismo a los %d archivos, uno detrás de otro.", len(files))})
		}
	case "image":
		a.planImageReduce(p, files)
		p.Change = true
		p.Better = ffmpegPath() == ""
		planGoals(p, files)
	case "doc":
		p.Presets = []PlanOpt{
			{ID: "screen", Title: "Para leer en pantalla", Sub: "Hace más ligeras sus imágenes; el texto no se toca", Icon: "phone", Rec: true},
			{ID: "zip", Title: "Comprimir en «" + zipName(files) + "»", Sub: "Sin tocar nada, pero casi no ahorra: por dentro ya va comprimido", Icon: "archive"},
		}
		planGoals(p, files)
	case "pdf":
		planGoals(p, files)
		p.Presets = []PlanOpt{
			{ID: "screen", Title: "Para leer en pantalla", Sub: "Lo más ligero: ideal para enviarlo", Icon: "phone", Rec: true},
			{ID: "print", Title: "Para imprimir", Sub: "Mantiene la nitidez de las imágenes", Icon: "doc"},
		}
	default:
		p.Kind = "zip"
		if allPacked(files) {
			p.Packed = len(files) == 1
			p.Notes = append(p.Notes, PlanNote{Text: "Ya están comprimidos: en ZIP van juntos, pero no pesarán menos."})
		} else if len(files) > 0 {
			a.planFolder(p, files)
		}
		name := zipName(files)
		p.Presets = []PlanOpt{{ID: "zip", Title: "Comprimir en «" + name + "»", Icon: "archive", Rec: true,
			Sub: "Lo empaqueta todo en un único archivo comprimido, que se abre en cualquier PC."}}
		if len(files) == 1 && !files[0].IsDir && !p.Packed {
			p.Notes = append(p.Notes, PlanNote{Text: "Este tipo de archivo no se puede reducir por dentro; comprimirlo en ZIP es lo único que ayuda (a veces poco)."})
		}
	}
}

func (a *App) sampleEstimates(in *media.Info, gen int) {
	ff := ffmpegPath()
	ctx, fin := a.newTask("estimate")
	defer fin()
	var wg sync.WaitGroup
	for _, q := range []string{"alta", "media", "baja"} {
		wg.Add(1)
		go func(q string) {
			defer wg.Done()
			if est, err := media.EstimateSampled(ctx, ff, in, media.ReduceOptions{Quality: q}); err == nil && a.actual(gen) {
				a.emit("plan-est", map[string]any{"id": q, "est": est})
			}
		}(q)
	}
	wg.Wait()
}

func groupName(t media.Target, inKind string) string {
	switch t.Kind {
	case "gif":
		return "Animación"
	case "audio":
		if inKind == "video" {
			return "Solo audio"
		}
		return "Audio"
	case "image":
		return "Imagen"
	}
	return "Vídeo"
}

func (a *App) planConvert(p *Plan, files []FileInfo) {
	switch p.Kind {
	case "video", "audio":
		if ffmpegPath() == "" {
			p.Needs = "ffmpeg"
			return
		}
		ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
		defer cancel()
		in, err := probe(ctx, files[0])
		if err != nil {
			p.Error = err.Error()
			return
		}
		if len(files) == 1 {
			p.Info = mediaSub(in)
			planCut(p, files, in)
		} else {
			in = commonMedia(in, files)
		}
		for _, t := range media.Targets(in) {
			p.Targets = append(p.Targets, PlanTarget{ID: t.ID, Ext: t.Ext, Name: t.Name, Desc: stripPrefix(t.Desc, t.Name), Group: groupName(t, in.Kind), GIF: t.Kind == "gif", engine: "media", kind: in.Kind})
		}
	case "image":
		a.planImageConvert(p, files)
	case "pdf":
		a.planPDFConvert(p, files)
	case "doc":
		a.planDocConvert(p, files)
	default:
		p.Kind = "mixed"
	}
	// Los formatos usados hace poco, arriba.
	recent := getSettings().Recent[p.Kind]
	rank := func(id string) int {
		for i, r := range recent {
			if r == id {
				return i
			}
		}
		return 99
	}
	for i := range p.Targets {
		p.Targets[i].Recent = rank(p.Targets[i].ID) < 99
	}
	if len(recent) > 0 {
		groupOrder := map[string]int{}
		for _, t := range p.Targets {
			if _, ok := groupOrder[t.Group]; !ok {
				groupOrder[t.Group] = len(groupOrder)
			}
		}
		sort.SliceStable(p.Targets, func(i, j int) bool {
			gi, gj := groupOrder[p.Targets[i].Group], groupOrder[p.Targets[j].Group]
			if gi != gj {
				return gi < gj
			}
			return rank(p.Targets[i].ID) < rank(p.Targets[j].ID)
		})
	}
}

// commonMedia es el archivo que se usa para saber a qué se pueden pasar varios a la vez: un
// formato solo se quita si ya lo tienen todos, y si hay algún audio solo quedan los de audio.
func commonMedia(first *media.Info, files []FileInfo) *media.Info {
	in := *first
	for _, f := range files {
		if lowerExt(f.Path) != lowerExt(files[0].Path) {
			in.Container = ""
		}
		if f.Kind == "audio" {
			in.Kind = "audio"
		}
	}
	return &in
}

// alreadyIn dice si el archivo ya está en el formato pedido (con varios mezclados, los que
// ya lo están se dejan como están).
func alreadyIn(f FileInfo, target string) bool {
	if f.Kind == "image" {
		return docs.SameFormat(f.Path, target)
	}
	return lowerExt(f.Path) == target
}

// stripPrefix quita «MP4: » del principio de la descripción (el nombre ya se ve al lado).
func stripPrefix(desc, name string) string {
	if i := strings.Index(desc, ": "); i > 0 && i < 16 {
		d := desc[i+2:]
		if d != "" {
			return strings.ToUpper(d[:1]) + d[1:]
		}
	}
	return desc
}

// ---------- ejecución ----------

type RunReq struct {
	Mode     string  `json:"mode"`
	Preset   string  `json:"preset"`
	TargetMB float64 `json:"targetMB"`
	Quality  int     `json:"quality"`
	Scale    string  `json:"scale"`
	Target   string  `json:"target"`
	GIFFps   int     `json:"gifFps"`
	GIFWidth int     `json:"gifWidth"`
	Replace  bool    `json:"replace"`

	// Reducir a un peso (o a un ancho).
	TargetBytes int64  `json:"targetBytes"`
	All         bool   `json:"all"`    // con varios archivos, el peso es para todos juntos
	Side        int    `json:"side"`   // lado largo máximo
	Change      bool   `json:"change"` // se puede cambiar de formato
	Format      string `json:"format"` // el que se ha elegido de la lista
	Short       int    `json:"short"`  // vídeo: el tamaño que mejor ha quedado al probar
	Goal        string `json:"goal"`   // qué tarjeta era, para recordarla

	Clean  bool    `json:"clean"` // foto: sin lugar ni cámara
	Start  float64 `json:"start"` // vídeo: el trozo elegido
	Length float64 `json:"length"`

	share int64 // lo que le toca al archivo que se está haciendo
	other bool  // es uno de varios, y no el que se enseñó
}

// forFile ajusta lo elegido, que se calculó con el archivo más pesado (big), a otro de la
// selección: sin la casilla cada uno sigue en su formato, y el tamaño probado era de aquel.
func (r RunReq) forFile(f, big FileInfo) RunReq {
	if r.other = f.Path != big.Path; r.other {
		r.Short = 0
	}
	if !r.Change || f.Kind != big.Kind {
		r.Format = ""
	}
	return r
}

// bytes es el peso pedido, venga como venga.
func (r RunReq) bytes() int64 {
	switch {
	case r.TargetBytes > 0:
		return r.TargetBytes
	case r.Mode != "reduce":
		return 0
	case r.Preset == "discord":
		return media.SizeDiscord
	case r.Preset == "whatsapp":
		return media.SizeWhatsApp
	case r.Preset == "target":
		return int64(r.TargetMB * 1048576)
	}
	return 0
}

type RunItem struct {
	In         string   `json:"in"`
	Out        string   `json:"out,omitempty"`
	Before     int64    `json:"before"`
	After      int64    `json:"after"`
	Error      string   `json:"error,omitempty"`
	Note       string   `json:"note,omitempty"`
	Same       bool     `json:"same,omitempty"`       // ya estaba en ese formato: no se ha tocado
	Skipped    []string `json:"skipped,omitempty"`    // ZIP: lo que no se ha podido meter
	Replaced   bool     `json:"replaced,omitempty"`   // está en el sitio del original
	ReplaceErr string   `json:"replaceErr,omitempty"` // por qué no se ha reemplazado
}

type RunResult struct {
	Results  []RunItem `json:"results"`
	Canceled bool      `json:"canceled,omitempty"`
	Replaced bool      `json:"replaced,omitempty"` // se han reemplazado todos los originales
	Error    string    `json:"error,omitempty"`
}

// progressFn recibe el avance de un archivo (0..1), la velocidad y los segundos que faltan.
type progressFn func(frac, speed, eta float64, stage string)

// Run ejecuta «Reducir» o «Convertir» sobre la selección, archivo por archivo.
func (a *App) Run(req RunReq) RunResult {
	files, job := a.jobFiles()
	if job == nil {
		return RunResult{Error: "No hay nada seleccionado"}
	}
	for _, t := range []string{"estimate", "choices", "strip", "frame"} {
		a.Cancel(t)
	}
	docs.SetThreads(0)
	ctx, fin := a.newTask("job")
	defer fin()
	kind := planKind(files)
	if req.Mode == "reduce" {
		kind = reduceKind(files)
		req.TargetBytes = req.bytes()
	}
	res := RunResult{}
	var total int64
	for _, f := range files {
		total += max(f.Size, 1)
	}
	// El avance va a la ventana y al icono de la barra de tareas.
	bar := nuevaBarra(a.hwnd)
	defer bar.fin()
	avance := func(overall, frac float64, i int, eta, speed float64, phase string) {
		bar.pon(overall)
		a.emit("job-progress", map[string]any{"overall": overall, "frac": frac, "index": i, "eta": eta, "speed": speed, "phase": phase})
	}
	if pesado(files) {
		suelta, err := pideTurno(ctx, func() {
			bar.pon(barraEspera)
			a.emit("job-progress", map[string]any{"overall": 0, "frac": 0, "index": 0, "eta": -1, "phase": "Empieza en cuanto acabe el otro trabajo", "queued": true})
		})
		if err != nil {
			res.Canceled = true
			return res
		}
		defer suelta()
	}
	var doneBytes int64
	start := time.Now()
	report := func(i int, f FileInfo) progressFn {
		return func(frac, speed, eta float64, stage string) {
			overall := (float64(doneBytes) + frac*float64(max(f.Size, 1))) / float64(total)
			gEta := eta
			if len(files) > 1 && overall > 0.02 {
				el := time.Since(start).Seconds()
				gEta = el/overall - el
			}
			avance(overall, frac, i, gEta, speed, stage)
		}
	}

	// Carpetas y mezclas a un peso: un ZIP (o varios).
	if req.Mode == "reduce" && kind == "zip" && req.TargetBytes > 0 {
		items, err := a.runZipFit(ctx, req, files, func(f, s, e float64, st string) {
			avance(f, f, 0, e, 0, st)
		})
		if err != nil {
			items = []RunItem{{In: files[0].Path, Before: total, Error: err.Error()}}
		}
		res.Results = items
		res.Canceled = ctx.Err() != nil
		a.finishRun(&res, req, kind)
		return res
	}

	// Comprimir en ZIP o unir en PDF: una sola salida para todo.
	if req.Mode == "reduce" && (kind == "zip" || req.Preset == "zip") || req.Mode == "convert" && req.Target == "pdfjoin" {
		var out string
		var err error
		var skipped []string
		before := total
		if req.Target == "pdfjoin" {
			out, err = a.joinToPDF(ctx, files, report(0, FileInfo{Size: total}))
		} else {
			var n int64
			out, n, skipped, err = makeZip(ctx, files, func(f, s, e float64, st string) {
				avance(f, f, 0, e, 0, st)
			})
			if n > 0 {
				before = n
			}
		}
		item := RunItem{In: files[0].Path, Before: before, Skipped: skipped}
		if err != nil {
			item.Error = err.Error()
		} else {
			item.Out = out
			if st, e := os.Stat(out); e == nil {
				item.After = st.Size()
			}
		}
		res.Results = append(res.Results, item)
		res.Canceled = ctx.Err() != nil
		a.finishRun(&res, req, kind)
		return res
	}

	left := req.TargetBytes
	big := files[0]
	for _, f := range files {
		if f.Size > big.Size {
			big = f
		}
	}
	for i, f := range files {
		if ctx.Err() != nil {
			break
		}
		pr := report(i, f)
		pr(0, 0, -1, "")
		item := RunItem{In: f.Path, Before: f.Size}
		if req.All && req.TargetBytes > 0 {
			// Lo que no han gastado los de antes se lo quedan los que faltan.
			sizes := []int64{}
			for _, g := range files[i:] {
				sizes = append(sizes, g.Size)
			}
			req.share = max(share(left, sizes)[0], 1)
		} else {
			req.share = req.TargetBytes
		}
		if req.Mode == "reduce" && len(files) > 1 && req.share > 0 && f.Size <= req.share && req.Side == 0 && !req.Clean {
			item.Same, item.After, item.Note = true, f.Size, "Ya cabía: se queda como está"
			res.Results = append(res.Results, item)
			doneBytes += max(f.Size, 1)
			left -= f.Size
			continue
		}
		if req.Mode == "convert" && len(files) > 1 && alreadyIn(f, req.Target) {
			item.Same, item.After, item.Note = true, f.Size, "Ya estaba en "+strings.ToUpper(req.Target)
			res.Results = append(res.Results, item)
			doneBytes += max(f.Size, 1)
			continue
		}
		one := req
		if req.Mode == "reduce" && len(files) > 1 {
			one = req.forFile(f, big)
		}
		out, note, err := a.runOne(ctx, one, f, pr)
		if err != nil {
			if media.IsCanceled(err) || ctx.Err() != nil {
				res.Canceled = true
				break
			}
			item.Error = err.Error()
			left -= f.Size
		} else {
			item.Out, item.Note = out, note
			if st, e := os.Stat(out); e == nil {
				item.After = st.Size()
				left -= item.After
				if req.Mode == "reduce" && f.Mod > 0 {
					// Con la fecha del original: si no, la galería lo pone en el día de hoy.
					os.Chtimes(out, time.Now(), time.Unix(f.Mod, 0))
				}
			}
		}
		res.Results = append(res.Results, item)
		doneBytes += max(f.Size, 1)
	}
	if !res.Canceled && req.Replace && req.Mode == "reduce" && req.Start == 0 && req.Length == 0 {
		res.Replaced = replaceOriginals(res.Results)
	}
	if res.Canceled {
		a.keepCanceled(res.Results)
	}
	a.finishRun(&res, req, kind)
	return res
}

// keepCanceled recuerda lo que ya estaba hecho al cancelar: lo único que DiscardCanceled
// puede borrar (no se fía de lo que mande la página).
func (a *App) keepCanceled(items []RunItem) {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.canceled = nil
	for _, r := range items {
		if r.Out != "" && r.Error == "" && !strings.EqualFold(r.Out, r.In) {
			a.canceled = append(a.canceled, r.Out)
		}
	}
}

// DiscardCanceled quita los archivos que ya estaban hechos cuando se canceló un lote (a la
// papelera, si la unidad tiene).
func (a *App) DiscardCanceled() error {
	a.mu.Lock()
	outs := a.canceled
	a.canceled = nil
	a.mu.Unlock()
	if len(outs) == 0 {
		return errors.New("No hay nada que borrar")
	}
	err := aLaPapelera(outs)
	if errors.Is(err, lock.ErrNoRecycleBin) {
		// Son copias recién hechas y el original sigue en su sitio.
		err = nil
		for _, p := range outs {
			if e := os.RemoveAll(p); e != nil {
				err = errors.New("No se ha podido borrar «" + filepath.Base(p) + "»")
			}
		}
	}
	return err
}

func (a *App) finishRun(res *RunResult, req RunReq, kind string) {
	if req.Mode == "convert" && req.Target != "" {
		ok := false
		for _, r := range res.Results {
			ok = ok || r.Error == ""
		}
		if ok {
			rememberFormat(kind, req.Target)
		}
	}
	a.rememberRun(res, req, kind)
	for _, r := range res.Results {
		if r.Out != "" && r.Error == "" {
			notifyCreated(r.Out)
		}
	}
}

// rememberRun apunta lo elegido si ha salido bien, para tenerlo ya puesto la próxima vez.
func (a *App) rememberRun(res *RunResult, req RunReq, kind string) {
	if res.Canceled || req.Mode != "reduce" && req.Mode != "convert" {
		return
	}
	if !slices.ContainsFunc(res.Results, func(r RunItem) bool { return r.Error == "" && r.Out != "" }) {
		return
	}
	l := LastPick{Clean: req.Clean}
	switch {
	case req.Mode == "convert":
		l.Target, l.GIFFps, l.GIFWidth = req.Target, req.GIFFps, req.GIFWidth
	case req.TargetBytes > 0 || req.Side > 0:
		l.Goal, l.Change, l.All = req.Goal, req.Change, req.All
		if req.Goal == "cust" {
			l.Bytes = req.TargetBytes
		}
	default:
		l.Preset, l.Quality, l.Scale = req.Preset, req.Quality, req.Scale
	}
	rememberPick(req.Mode, kind, l)
}

func (a *App) runOne(ctx context.Context, req RunReq, f FileInfo, pr progressFn) (string, string, error) {
	if req.Mode == "clean" {
		r, err := docs.StripPrivate(f.Path)
		return r.Out, "", err
	}
	if req.Mode == "reduce" && (req.share > 0 || req.Side > 0) {
		return a.runFit(ctx, req, f, req.share, pr)
	}
	switch f.Kind {
	case "video", "audio":
		ff := ffmpegPath()
		if ff == "" {
			return "", "", media.ErrNoFFmpeg
		}
		in, err := probe(ctx, f)
		if err != nil {
			return "", "", err
		}
		mp := func(p media.Progress) { pr(p.Fraction, p.Speed, p.ETA, p.Stage) }
		var r *media.Result
		if req.Mode == "reduce" {
			opt := media.ReduceOptions{Start: req.Start, Length: req.Length}
			switch req.Preset {
			case "alta", "media", "baja":
				opt.Quality = req.Preset
			default:
				opt.Quality = media.QualityMedium
			}
			r, err = media.Reduce(ctx, ff, in, opt, mp)
		} else {
			r, err = media.Convert(ctx, ff, in, req.Target, media.ConvertOptions{GIFFPS: req.GIFFps, GIFSize: req.GIFWidth, Start: req.Start, Length: req.Length}, mp)
		}
		if err != nil {
			return "", "", err
		}
		return r.Path, r.Note, nil
	case "image":
		return a.runImage(ctx, req, f, pr)
	case "pdf":
		return a.runPDF(ctx, req, f, pr)
	case "doc":
		return a.runDoc(ctx, req, f, pr)
	}
	return "", "", errors.New("No se sabe tratar este tipo de archivo")
}

// replaceOriginals manda los originales a la papelera y pone el resultado en su lugar.
// Apunta en cada uno si se ha podido y devuelve si han entrado todos los que había hechos.
func replaceOriginals(items []RunItem) bool {
	all, n := true, 0
	for i, r := range items {
		if r.Error != "" || r.Out == "" { // no hay nada nuevo que poner en su sitio (no se ha podido, o ya cabía)
			continue
		}
		n++
		if err := aLaPapelera([]string{r.In}); err != nil {
			all = false
			items[i].ReplaceErr = err.Error()
			if errors.Is(err, lock.ErrNoRecycleBin) {
				items[i].ReplaceErr = "Está en una unidad sin papelera (USB o red)"
			}
			continue
		}
		dst, err := coloca(r.Out, strings.TrimSuffix(r.In, filepath.Ext(r.In))+filepath.Ext(r.Out))
		if err != nil {
			all = false
			items[i].ReplaceErr = "El original está en la papelera, pero el nuevo se ha quedado con otro nombre"
			continue
		}
		items[i].Out, items[i].Replaced = dst, true
	}
	return all && n > 0
}

// aLaPapelera es lock.Recycle; las pruebas ponen otra: la papelera de verdad no se toca.
var aLaPapelera = lock.Recycle

// DownloadFFmpeg descarga el motor de vídeo con progreso (evento "ffmpeg-dl").
func (a *App) DownloadFFmpeg() error {
	ctx, fin := a.newTask("ffmpeg")
	defer fin()
	var last time.Time
	err := media.Download(ctx, binDir(), func(done, total int64) {
		if time.Since(last) > 120*time.Millisecond || done == total {
			last = time.Now()
			a.emit("ffmpeg-dl", map[string]int64{"done": done, "total": total})
		}
	})
	if err == nil {
		go media.HardwareEncoder(context.Background(), ffmpegPath())
	}
	return err
}
