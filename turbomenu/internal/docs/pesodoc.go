package docs

// Reducir un PDF o un documento de Office a un peso: el texto no se toca, solo las
// imágenes de dentro. Se busca la calidad más alta que cabe y se mide cómo quedan.

import (
	"archive/zip"
	"bytes"
	"context"
	"fmt"
	"image"
	"io"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/klauspost/compress/flate"
	"github.com/pdfcpu/pdfcpu/pkg/api"
	"github.com/pdfcpu/pdfcpu/pkg/pdfcpu/model"
	"github.com/pdfcpu/pdfcpu/pkg/pdfcpu/types"
)

// docSteps son los escalones para las imágenes de dentro, de más a menos calidad.
var docSteps = []pdfLevelCfg{
	{4000, 90}, {3500, 85}, {3000, 80}, {2400, 76}, {2000, 72}, {1800, 66}, {1600, 60}, {1400, 55},
	{1200, 50}, {1000, 45}, {850, 40}, {700, 35}, {560, 30}, {420, 25},
}

// DocFit es un documento ya reducido, en memoria.
type DocFit struct {
	Data    []byte
	Before  int64
	Exact   bool // no se ha tocado ninguna imagen
	Reached bool // cabe en el peso pedido
	Images  int  // imágenes que se pueden reducir
	Score   float64
	MaxSide int
	ext     string
}

// Size son los bytes del resultado.
func (d *DocFit) Size() int64 { return int64(len(d.Data)) }

// Look dice cómo quedan las imágenes (el texto, siempre igual).
func (d *DocFit) Look() Look {
	if d.Exact {
		return LookExact
	}
	return lookOf(d.Score)
}

// SaveDoc guarda el resultado junto al original: «informe (reducido).pdf».
func SaveDoc(p string, d *DocFit) (string, error) {
	out, err := writeOut(p, "reducido", d.ext, d.Data)
	if err != nil {
		return "", err
	}
	if st, err := os.Stat(p); err == nil {
		os.Chtimes(out, time.Now(), st.ModTime())
	}
	return out, nil
}

// searchStep busca el primer escalón (el de más calidad) que cabe. size da lo que
// ocuparía cada uno; -1 si no cabe ninguno.
func searchStep(n int, size func(i int) (int64, error), target int64) (int, error) {
	lo, hi, found := 0, n-1, -1
	for lo <= hi {
		mid := (lo + hi) / 2
		s, err := size(mid)
		if err != nil {
			return -1, err
		}
		if s <= target {
			found, hi = mid, mid-1
		} else {
			lo = mid + 1
		}
	}
	return found, nil
}

// DocOptions es lo que se pide al reducir un documento: un peso, un ancho para sus
// imágenes o las dos cosas.
type DocOptions struct {
	Target  int64 // bytes como mucho (0 = solo el ancho)
	MaxSide int   // lado mayor máximo de las imágenes (0 = libre)
}

func (o DocOptions) steps(size int64) (steps []pdfLevelCfg, target int64) {
	if o.Target <= 0 {
		return []pdfLevelCfg{{o.MaxSide, 82}}, size - 1
	}
	for _, s := range docSteps {
		if o.MaxSide > 0 {
			s.maxSide = min(s.maxSide, o.MaxSide)
		}
		steps = append(steps, s)
	}
	return steps, o.Target
}

// FitPDF reduce un PDF hasta el peso pedido. Si no se llega, devuelve lo más ligero que ha
// salido con Reached = false.
func FitPDF(ctx context.Context, p string, opts DocOptions, progress Progress) (*DocFit, error) {
	docSteps, target := opts.steps(fileSize(p))
	progress.set(0.02)
	pc, err := readPDF(ctx, p, pdfConf(model.OPTIMIZE), true)
	if err != nil {
		return nil, err
	}
	fit := &DocFit{Before: fileSize(p), ext: ".pdf"}
	cands := pdfImages(pc)
	fit.Images = len(cands)
	if err := recompressStreams(ctx, pc); err != nil {
		return nil, cleanErr(ctx, err, "No se ha podido reducir el PDF")
	}
	progress.set(0.15)
	// Lo que ocupa todo menos las imágenes: se escribe una vez y se resta.
	base, err := writePDF(ctx, pc)
	if err != nil {
		return nil, err
	}
	if int64(len(base)) <= target && opts.Target > 0 || len(cands) == 0 {
		return checkPDF(ctx, fit, base, true, target)
	}
	rest := int64(len(base))
	for _, c := range cands {
		rest -= int64(len(c.sd.Raw))
	}
	levels := make([][]*types.StreamDict, len(docSteps))
	tried := 0
	size := func(i int) (int64, error) {
		if levels[i] == nil {
			out, err := shrinkAll(ctx, cands, docSteps[i])
			if err != nil {
				return 0, err
			}
			levels[i] = out
			tried++
			progress.set(0.15 + 0.6*min(float64(tried)/4, 1))
		}
		s := rest
		for k, sd := range levels[i] {
			if sd != nil {
				s += int64(len(sd.Raw))
			} else {
				s += int64(len(cands[k].sd.Raw))
			}
		}
		return s, nil
	}
	i, err := searchStep(len(docSteps), size, target-target/200)
	if err != nil {
		return nil, cleanErr(ctx, err, "No se ha podido reducir el PDF")
	}
	if i < 0 {
		i = len(docSteps) - 1
	}
	for ; ; i++ {
		if _, err := size(i); err != nil {
			return nil, cleanErr(ctx, err, "No se ha podido reducir el PDF")
		}
		// Se vuelve a abrir: al escribirlo, pdfcpu deja el documento a medias por dentro.
		if pc, err = readPDF(ctx, p, pdfConf(model.OPTIMIZE), true); err != nil {
			return nil, err
		}
		if err := recompressStreams(ctx, pc); err != nil {
			return nil, cleanErr(ctx, err, "No se ha podido reducir el PDF")
		}
		for k, sd := range levels[i] {
			if e := pc.Table[cands[k].objNr]; sd != nil && e != nil && !e.Free {
				e.Object = *sd
			}
		}
		data, err := writePDF(ctx, pc)
		if err != nil {
			return nil, err
		}
		progress.set(0.85)
		if int64(len(data)) <= target || i == len(docSteps)-1 {
			for _, c := range cands {
				if max(c.w, c.h) > docSteps[i].maxSide {
					fit.MaxSide = docSteps[i].maxSide
				}
			}
			fit.Score = pdfScore(cands, levels[i])
			return checkPDF(ctx, fit, data, false, target)
		}
	}
}

func writePDF(ctx context.Context, pc *model.Context) ([]byte, error) {
	var buf bytes.Buffer
	if err := api.WriteContext(ctx, pc, &buf); err != nil {
		return nil, cleanErr(ctx, err, "No se ha podido reducir el PDF")
	}
	return buf.Bytes(), nil
}

// checkPDF comprueba que el resultado se abre bien antes de darlo por bueno.
func checkPDF(ctx context.Context, fit *DocFit, data []byte, exact bool, target int64) (*DocFit, error) {
	if _, err := api.ReadAndValidate(ctx, bytes.NewReader(data), pdfConf(model.VALIDATE)); err != nil {
		return nil, cleanErr(ctx, err, "No se ha podido reducir este PDF")
	}
	fit.Data, fit.Exact, fit.Reached = data, exact, int64(len(data)) <= target
	return fit, nil
}

// pdfImages son las imágenes del PDF que se pueden recomprimir sin riesgo.
func pdfImages(pc *model.Context) []imgCand {
	masks := map[int]bool{}
	for _, e := range pc.Table {
		if e == nil || e.Free || e.Object == nil {
			continue
		}
		if sd, ok := e.Object.(types.StreamDict); ok {
			if ir := sd.IndirectRefEntry("SMask"); ir != nil {
				masks[ir.ObjectNumber.Value()] = true
			}
		}
	}
	var out []imgCand
	for nr, e := range pc.Table {
		if e == nil || e.Free || e.Object == nil {
			continue
		}
		if sd, ok := e.Object.(types.StreamDict); ok {
			if c, ok := candidate(pc, nr, sd, masks[nr]); ok {
				out = append(out, c)
			}
		}
	}
	return out
}

func shrinkAll(ctx context.Context, cands []imgCand, cfg pdfLevelCfg) ([]*types.StreamDict, error) {
	out := make([]*types.StreamDict, len(cands))
	var wg sync.WaitGroup
	sem := make(chan struct{}, max(workers()/2, 1))
	for i, c := range cands {
		wg.Add(1)
		sem <- struct{}{}
		go func() {
			defer wg.Done()
			defer func() { <-sem }()
			if ctx.Err() == nil {
				out[i] = shrinkImage(ctx, c, cfg)
			}
		}()
	}
	wg.Wait()
	return out, ctxErr(ctx)
}

// pdfScore es la nota de las imágenes más grandes, que son las que se miran.
func pdfScore(cands []imgCand, out []*types.StreamDict) float64 {
	order := make([]int, 0, len(cands))
	for i := range cands {
		if out[i] != nil && !cands[i].isMask {
			order = append(order, i)
		}
	}
	slices.SortFunc(order, func(a, b int) int { return cands[b].w*cands[b].h - cands[a].w*cands[a].h })
	return scoreOf(min(len(order), 3), func(k int) (image.Image, image.Image) {
		i := order[k]
		return pdfPixels(cands[i]), pdfPixels(imgCand{sd: *out[i], w: *out[i].IntEntry("Width"), h: *out[i].IntEntry("Height"),
			comps: cands[i].comps, filter: out[i].FilterPipeline[0].Name})
	})
}

func scoreOf(n int, pair func(i int) (before, after image.Image)) float64 {
	sum, got := 0.0, 0
	for i := range n {
		a, b := pair(i)
		if a == nil || b == nil {
			continue
		}
		w, h := fitSize(a.Bounds().Dx(), a.Bounds().Dy(), 1600, 0)
		sum += similar(planesAt(a, w, h), planesAt(b, w, h))
		got++
	}
	if got == 0 {
		return 1
	}
	return sum / float64(got)
}

// --- Office ---

// OfficeZip dice si el documento es de los que por dentro son un ZIP (docx, xlsx, pptx,
// odt…): en esos se pueden reducir las imágenes sin tocar el texto.
func OfficeZip(p string) bool {
	switch lowerExt(p) {
	case "docx", "docm", "dotx", "xlsx", "xlsm", "xltx", "pptx", "pptm", "potx", "ppsx", "odt", "ods", "odp", "odg":
		return true
	}
	return false
}

// officePart es una imagen de dentro del documento.
type officePart struct {
	name   string
	raw    []byte
	d      *decoded
	jpgOK  bool // es un PNG sin transparencia de un documento de Microsoft: puede pasar a JPG
	before int  // lo que ocupa ahora comprimida
}

type officeOut struct {
	name string // nombre nuevo si ha cambiado de tipo
	data []byte // nil = se queda como estaba
	view image.Image
}

// FitOffice reduce un documento de Office hasta el peso pedido recomprimiendo sus imágenes.
func FitOffice(ctx context.Context, p string, opts DocOptions, progress Progress) (*DocFit, error) {
	docSteps, target := opts.steps(fileSize(p))
	zr, err := zip.OpenReader(p)
	if err != nil {
		if os.IsNotExist(err) || os.IsPermission(err) {
			return nil, cleanErr(ctx, err, "No se puede leer el documento")
		}
		return nil, uerr(err, "El documento está dañado o protegido con contraseña")
	}
	defer zr.Close()
	fit := &DocFit{Before: fileSize(p), ext: filepath.Ext(p)}
	files := map[string][]byte{}
	var parts []*officePart
	ms := false
	for _, f := range zr.File {
		if strings.HasPrefix(f.Name, "_xmlsignatures/") || f.Name == "META-INF/documentsignatures.xml" {
			return nil, uerr(nil, "El documento está firmado: si se cambia, la firma deja de valer")
		}
		if f.FileInfo().IsDir() {
			continue
		}
		if f.UncompressedSize64 > 1<<30 {
			return nil, uerr(nil, "El documento lleva dentro algo demasiado grande")
		}
		r, err := f.Open()
		if err != nil {
			return nil, uerr(err, "El documento está dañado o protegido con contraseña")
		}
		b, err := io.ReadAll(r)
		r.Close()
		if err != nil {
			return nil, uerr(err, "El documento está dañado y no se puede leer entero")
		}
		files[f.Name] = b
		ms = ms || f.Name == "[Content_Types].xml"
		if ctx.Err() != nil {
			return nil, ErrCanceled
		}
		if len(b) < 8<<10 || !strings.Contains(f.Name, "media/") && !strings.HasPrefix(f.Name, "Pictures/") {
			continue
		}
		if format := sniff(b[:32]); format == "jpeg" || format == "png" {
			if d, err := decodeNative(b, format); err == nil && d.img.Bounds().Dx() >= 16 && d.img.Bounds().Dy() >= 16 {
				parts = append(parts, &officePart{name: f.Name, raw: b, d: d, before: int(f.CompressedSize64)})
			}
		}
	}
	for _, q := range parts {
		q.jpgOK = ms && q.d.format == "png" && !q.d.alpha && strings.EqualFold(path.Ext(q.name), ".png")
	}
	fit.Images = len(parts)
	progress.set(0.15)

	// Primero sin perder nada: mejor comprimido y los PNG optimizados.
	exact := make([]officeOut, len(parts))
	for i, q := range parts {
		if q.d.format != "png" {
			continue
		}
		data, _, err := encodePNG(ctx, q.d.img, 100, q.d.icc, false)
		if err == nil && len(data) < len(q.raw) {
			exact[i].data = data
		}
		if ctx.Err() != nil {
			return nil, ErrCanceled
		}
	}
	progress.set(0.3)
	data, err := writeOffice(ctx, zr.File, files, parts, exact)
	if err != nil {
		return nil, err
	}
	if int64(len(data)) <= target && opts.Target > 0 || len(parts) == 0 {
		fit.Data, fit.Exact, fit.Reached = data, true, int64(len(data)) <= target
		return fit, nil
	}
	rest := int64(len(data))
	for i, q := range parts {
		rest -= int64(partSize(q, exact[i]))
	}
	levels := make([][]officeOut, len(docSteps))
	size := func(i int) (int64, error) {
		if levels[i] == nil {
			levels[i] = make([]officeOut, len(parts))
			for k, q := range parts {
				levels[i][k] = shrinkPart(ctx, q, exact[k], docSteps[i])
				if ctx.Err() != nil {
					return 0, ErrCanceled
				}
			}
		}
		s := rest
		for k, q := range parts {
			s += int64(partSize(q, levels[i][k]))
		}
		return s, nil
	}
	i, err := searchStep(len(docSteps), size, target-target/200)
	if err != nil {
		return nil, cleanErr(ctx, err, "No se ha podido reducir el documento")
	}
	if i < 0 {
		i = len(docSteps) - 1
	}
	progress.set(0.8)
	for ; ; i++ {
		if _, err := size(i); err != nil {
			return nil, cleanErr(ctx, err, "No se ha podido reducir el documento")
		}
		data, err := writeOffice(ctx, zr.File, files, parts, levels[i])
		if err != nil {
			return nil, err
		}
		if int64(len(data)) > target && i < len(docSteps)-1 {
			continue
		}
		fit.Data, fit.Reached = data, int64(len(data)) <= target
		for _, q := range parts {
			if b := q.d.img.Bounds(); max(b.Dx(), b.Dy()) > docSteps[i].maxSide {
				fit.MaxSide = docSteps[i].maxSide
			}
		}
		order := make([]int, 0, len(parts))
		for k := range parts {
			if levels[i][k].view != nil {
				order = append(order, k)
			}
		}
		slices.SortFunc(order, func(a, b int) int { return len(parts[b].raw) - len(parts[a].raw) })
		fit.Score = scoreOf(min(len(order), 3), func(k int) (image.Image, image.Image) {
			return parts[order[k]].d.img, normalize(levels[i][order[k]].view)
		})
		if _, err := zip.NewReader(bytes.NewReader(data), int64(len(data))); err != nil {
			return nil, uerr(err, "No se ha podido reducir este documento")
		}
		return fit, nil
	}
}

func partSize(q *officePart, o officeOut) int {
	if o.data == nil {
		return q.before
	}
	return len(o.data)
}

// shrinkPart recomprime una imagen del documento a un escalón.
func shrinkPart(ctx context.Context, q *officePart, exact officeOut, cfg pdfLevelCfg) officeOut {
	b := q.d.img.Bounds()
	w, h := fitSize(b.Dx(), b.Dy(), cfg.maxSide, 0)
	img := resizeImage(q.d.img, w, h)
	best := exact
	now := partSize(q, exact)
	use := func(name string, data []byte, view image.Image) {
		if len(data) < now*95/100 {
			best, now = officeOut{name: name, data: data, view: view}, len(data)
		}
	}
	jpg := func(name string) {
		sharp := q.d.format == "png" && sharpGraphic(planesAt(img, w, h))
		if r, err := encodeJPEGSharp(ctx, flatten(img), cfg.quality, q.d.icc, max(w, h), sharp); err == nil {
			use(name, r.data, r.recon)
		}
	}
	if q.d.format == "jpeg" {
		jpg("")
		return best
	}
	colors := 95
	if cfg.quality < 60 {
		colors = 45
	}
	if data, view, err := encodePNG(ctx, img, colors, q.d.icc, true); err == nil {
		use("", data, view)
	}
	if q.jpgOK {
		jpg(strings.TrimSuffix(q.name, path.Ext(q.name)) + "_t.jpg")
	}
	return best
}

var jpgDefault = regexp.MustCompile(`(?i)<Default[^>]*Extension="jpg"`)

// writeOffice vuelve a montar el documento con las imágenes nuevas. Si alguna pasa de PNG
// a JPG se cambia también su nombre donde se la menciona.
func writeOffice(ctx context.Context, order []*zip.File, files map[string][]byte, parts []*officePart, outs []officeOut) ([]byte, error) {
	repl := map[string]officeOut{}
	renamed := map[string]string{}
	for i, q := range parts {
		if outs[i].data == nil {
			continue
		}
		repl[q.name] = outs[i]
		if outs[i].name != "" {
			renamed[q.name] = outs[i].name
		}
	}
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	zw.RegisterCompressor(zip.Deflate, func(w io.Writer) (io.WriteCloser, error) { return flate.NewWriter(w, 9) })
	for _, f := range order {
		if ctx.Err() != nil {
			return nil, ErrCanceled
		}
		b, ok := files[f.Name]
		if !ok {
			continue
		}
		name, method := f.Name, zip.Deflate
		switch strings.ToLower(path.Ext(f.Name)) {
		case ".jpg", ".jpeg", ".png", ".gif", ".mp4", ".m4a", ".mp3", ".wmv":
			method = zip.Store
			if f.Method == zip.Deflate && int(f.CompressedSize64) < len(b)*97/100 {
				method = zip.Deflate
			}
		}
		if f.Name == "mimetype" { // en los de LibreOffice va el primero y sin comprimir
			method = zip.Store
		}
		if o, ok := repl[f.Name]; ok {
			b, method = o.data, zip.Store
			if o.name != "" {
				name = o.name
			}
		} else if len(renamed) > 0 {
			b = renameRefs(f.Name, b, renamed)
		}
		w, err := zw.CreateHeader(&zip.FileHeader{Name: name, Method: method, Modified: f.Modified})
		if err != nil {
			return nil, uerr(err, "No se ha podido reducir el documento")
		}
		if _, err := w.Write(b); err != nil {
			return nil, uerr(err, "No se ha podido reducir el documento")
		}
	}
	if err := zw.Close(); err != nil {
		return nil, uerr(err, "No se ha podido reducir el documento")
	}
	return buf.Bytes(), nil
}

func renameRefs(name string, b []byte, renamed map[string]string) []byte {
	switch {
	case strings.HasSuffix(name, ".rels"):
		for old, now := range renamed {
			b = bytes.ReplaceAll(b, []byte("/"+path.Base(old)+`"`), []byte("/"+path.Base(now)+`"`))
		}
	case name == "[Content_Types].xml":
		for old, now := range renamed {
			b = bytes.ReplaceAll(b, []byte(`PartName="/`+old+`" ContentType="image/png"`), []byte(`PartName="/`+now+`" ContentType="image/jpeg"`))
		}
		if !jpgDefault.Match(b) { // que el documento sepa qué es un .jpg
			if i := bytes.Index(b, []byte("<Default")); i >= 0 {
				b = slices.Concat(b[:i], []byte(`<Default Extension="jpg" ContentType="image/jpeg"/>`), b[i:])
			}
		}
	}
	return b
}

// Detail resume lo que se ha hecho con las imágenes.
func (d *DocFit) Detail() string {
	if d.Exact || d.MaxSide == 0 {
		return ""
	}
	return fmt.Sprintf("Imágenes a %d píxeles como mucho", d.MaxSide)
}
