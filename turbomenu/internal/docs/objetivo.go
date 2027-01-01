package docs

// Reducir una imagen a un peso: para cada formato se busca la mejor mezcla de calidad y
// tamaño que quepa, y se mide cómo queda. Primero siempre lo que no pierde nada.

import (
	"bytes"
	"context"
	"fmt"
	"image"
	"os"
	"slices"
	"strings"
	"time"
)

// Codec hace los formatos que este paquete no sabe escribir (WEBP y AVIF). Lo pone quien
// tenga el motor de vídeo; sin él, esos formatos no se ofrecen.
type Codec interface {
	// EncodeStill codifica píxeles RGBA (sin premultiplicar). sharp: letras y dibujos.
	EncodeStill(ctx context.Context, format string, pix []byte, w, h, q int, alpha, lossless, sharp bool) ([]byte, error)
	// DecodeStill abre lo que ha salido de EncodeStill y devuelve los píxeles RGBA.
	DecodeStill(ctx context.Context, format string, data []byte, w, h int) ([]byte, error)
}

// Fit es una imagen ya reducida, en memoria.
type Fit struct {
	Format     string // jpeg, png, webp, avif, gif
	Data       []byte
	W, H       int
	OrigW      int
	OrigH      int
	Quality    int
	Lossless   bool
	Resized    bool
	LosesAlpha bool
	Reached    bool // cabe en el peso pedido
	Score      float64
	Before     int64
	exif       bool
	deep       bool // el original traía más matices de los que se guardan
}

// Size son los bytes del resultado.
func (f *Fit) Size() int64 { return int64(len(f.Data)) }

// Look dice cómo queda.
func (f *Fit) Look() Look {
	if f.Lossless && !f.Resized && !f.deep {
		return LookExact
	}
	return lookOf(f.Score)
}

// Name es el nombre del formato para enseñarlo.
func (f *Fit) Name() string { return formatName(f.Format) }

// Ext es la extensión que le toca, sin punto.
func (f *Fit) Ext() string { return strings.TrimPrefix(extFor(f.Format), ".") }

// FitOptions es lo que se pide al reducir a un peso.
type FitOptions struct {
	Target  int64  // bytes como mucho
	Format  string // jpeg, png, webp, avif, gif; "" = el de siempre para ese archivo
	MaxSide int    // lado mayor máximo (0 = libre)
	Clean   bool   // sin lugar ni cámara
	// MaxQuality es el tope de calidad (0 = 95): para reducir solo el ancho sin pedir un peso.
	MaxQuality int
}

// KeepFormat es el formato en que se queda una imagen si no se cambia (JPG para lo que no
// se puede volver a escribir, como HEIC).
func KeepFormat(path string, codec Codec) (string, error) {
	d, err := loadImage(context.Background(), path)
	if err != nil {
		return "", err
	}
	return keepFormat(d, codec), nil
}

func keepFormat(d *decoded, codec Codec) string {
	if codec != nil && (d.format == "webp" || d.format == "avif") {
		return d.format
	}
	return autoFormat(d, 100)
}

// FitFormats son los formatos que tiene sentido probar para una imagen, el suyo primero.
func FitFormats(path string, codec Codec) ([]string, error) {
	d, err := loadImage(context.Background(), path)
	if err != nil {
		return nil, err
	}
	out := []string{keepFormat(d, codec)}
	add := func(f string) {
		if !slices.Contains(out, f) {
			out = append(out, f)
		}
	}
	add("jpeg")
	if !lossySource(d) {
		add("png")
	}
	if codec != nil {
		add("webp")
		if !d.alpha && plainColor(d.icc) {
			add("avif")
		}
	}
	return out, nil
}

// lossySource: el original ya perdió calidad al guardarse; pasarlo a algo «sin pérdida»
// solo lo engorda.
func lossySource(d *decoded) bool {
	switch d.format {
	case "jpeg", "heic", "heif", "avif", "jxl":
		return true
	case "webp":
		_, yuv := d.img.(*image.YCbCr)
		return yuv
	}
	return false
}

// plainColor dice si los colores son los normales (sin perfil o con sRGB): los que se
// guardan sin perfil saldrían cambiados.
func plainColor(icc []byte) bool {
	return len(icc) == 0 || bytes.Contains(icc, []byte("sRGB")) || bytes.Contains(icc, []byte("s\x00R\x00G\x00B"))
}

// Animated dice si la imagen se mueve (GIF con varios fotogramas).
func Animated(path string) bool {
	if lowerExt(path) != "gif" {
		return false
	}
	info, err := InspectImage(path)
	return err == nil && info.Frames > 1
}

// fitter prueba formatos con una misma imagen.
type fitter struct {
	d      *decoded
	src    image.Image // el original, ya limitado a MaxSide
	base   *viewPlanes // el original como se ve en pantalla
	codec  Codec
	opts   FitOptions
	exif   []byte
	sharp  bool
	sized  map[int]image.Image
	ow, oh int
	near   int // escalón de tamaño que mejor fue en JPG: los formatos lentos empiezan cerca
}

func newFitter(ctx context.Context, path string, opts FitOptions, codec Codec) (*fitter, error) {
	d, err := loadImage(ctx, path)
	if err != nil {
		return nil, err
	}
	if d.more != "" {
		return nil, uerr(nil, "%s", strings.TrimSuffix(d.more, "."))
	}
	b := d.img.Bounds()
	f := &fitter{d: d, codec: codec, opts: opts, ow: b.Dx(), oh: b.Dy(), sized: map[int]image.Image{}}
	w, h := fitSize(f.ow, f.oh, opts.MaxSide, 0)
	f.src = resizeImage(d.img, w, h)
	vw, vh := fitSize(w, h, viewSide, 0)
	f.base = planesAt(f.src, vw, vh)
	// Una foto que ya guardó el color a media resolución no gana nada con más.
	if m, ok := d.img.(*image.YCbCr); !ok || m.SubsampleRatio != image.YCbCrSubsampleRatio420 {
		f.sharp = sharpGraphic(f.base)
	}
	f.exif = d.exif
	if opts.Clean {
		f.exif = cleanExif(d.exif)
	}
	return f, nil
}

func (f *fitter) at(pct int) image.Image {
	if m, ok := f.sized[pct]; ok {
		return m
	}
	b := f.src.Bounds()
	w, h := fitSize(b.Dx(), b.Dy(), 0, pct)
	m := resizeImage(f.src, w, h)
	f.sized[pct] = m
	return m
}

// result junta un intento con su nota.
func (f *fitter) result(format string, data []byte, view image.Image, w, h, q int, lossless bool) *Fit {
	r := &Fit{Format: format, Data: data, W: w, H: h, OrigW: f.ow, OrigH: f.oh, Quality: q, Lossless: lossless,
		Resized: w != f.ow || h != f.oh, Before: f.d.size, exif: len(f.exif) > 0, deep: f.d.deep,
		LosesAlpha: f.d.alpha && format == "jpeg", Reached: int64(len(data)) <= f.opts.Target}
	if lossless && w == f.base.w && h == f.base.h {
		r.Score = 1
	} else {
		r.Score = similar(f.base, planesAt(normalize(view), f.base.w, f.base.h))
	}
	return r
}

// encode codifica a una escala y calidad. view solo se rellena si se pide.
func (f *fitter) encode(ctx context.Context, format string, pct, q int, lossless, view bool) (data []byte, seen image.Image, w, h int, err error) {
	img := f.at(pct)
	b := img.Bounds()
	w, h = b.Dx(), b.Dy()
	switch format {
	case "jpeg":
		side := 0
		if view {
			side = max(f.base.w, f.base.h)
		}
		r, err := encodeJPEGSharp(ctx, flatten(img), q, f.d.icc, side, f.sharp)
		if err != nil {
			return nil, nil, 0, 0, err
		}
		return withExif(r.data, exifFor(f.exif, w, h)), r.recon, w, h, nil
	case "png":
		if lossless {
			q = 100
		}
		data, seen, err := encodePNG(ctx, img, q, f.d.icc, view)
		return data, seen, w, h, err
	case "gif":
		pm := gifPaletted(img, q)
		e, err := encodeGIF(pm)
		return e, pm, w, h, err
	case "webp", "avif":
		if f.codec == nil {
			return nil, nil, 0, 0, uerr(nil, "Para guardar en %s hace falta el motor de vídeo", formatName(format))
		}
		m := toNRGBA(img)
		if lossless {
			m = cleanTransparent(m)
		}
		data, err := f.codec.EncodeStill(ctx, format, compactNRGBA(m).Pix, w, h, q, f.d.alpha, lossless, f.sharp)
		if err != nil {
			return nil, nil, 0, 0, err
		}
		if view {
			if seen, err = f.open(ctx, format, data, w, h); err != nil {
				return nil, nil, 0, 0, err
			}
		}
		if format == "webp" {
			data = webpWith(data, w, h, f.d.alpha, f.d.icc, exifFor(f.exif, w, h))
		}
		return data, seen, w, h, nil
	}
	return nil, nil, 0, 0, uerr(nil, "No se puede guardar en formato %s", formatName(format))
}

// open abre lo que se acaba de codificar, para mirarlo de verdad.
func (f *fitter) open(ctx context.Context, format string, data []byte, w, h int) (image.Image, error) {
	if format == "webp" {
		if m, err := decodeWebP(data); err == nil {
			return normalize(m), nil
		}
	}
	pix, err := f.codec.DecodeStill(ctx, format, data, w, h)
	if err != nil {
		return nil, err
	}
	if len(pix) < w*h*4 {
		return nil, uerr(nil, "No se ha podido comprobar la imagen")
	}
	return &image.NRGBA{Pix: pix[:w*h*4], Stride: w * 4, Rect: image.Rect(0, 0, w, h)}, nil
}

// Escalones de tamaño, en % del original.
var fitScales = []int{100, 85, 72, 60, 50, 42, 35, 29, 24, 20, 16, 13, 10, 8, 6, 5, 4, 3}

// fit busca lo mejor que cabe en un formato.
func (f *fitter) fit(ctx context.Context, format string) (*Fit, error) {
	target := f.opts.Target
	b := f.src.Bounds()
	long := max(b.Dx(), b.Dy())
	// Sin perder nada, si cabe.
	if (format == "png" || format == "webp") && !lossySource(f.d) {
		data, _, w, h, err := f.encode(ctx, format, 100, 100, true, false)
		if err != nil {
			return nil, err
		}
		if int64(len(data)) <= target {
			return f.result(format, data, f.src, w, h, 100, true), nil
		}
	}
	external := format == "webp" || format == "avif"
	var best, least *Fit
	last := 0 // el escalón más pequeño que tiene sentido
	for i, pct := range fitScales {
		if i == 0 || long*pct/100 >= 64 {
			last = i
		}
	}
	try := func(i int) (*Fit, error) {
		if ctx.Err() != nil {
			return nil, ErrCanceled
		}
		pct := fitScales[i]
		q, data, err := f.bestQuality(ctx, format, pct, external)
		if err != nil {
			return nil, err
		}
		if data == nil { // ni con la calidad más baja
			if i < last {
				return nil, nil
			}
			q = minQuality(format)
		}
		data, seen, w, h, err := f.encode(ctx, format, pct, q, false, true)
		if err != nil {
			return nil, err
		}
		r := f.result(format, data, seen, w, h, q, false)
		if !r.Reached {
			least = r
			return nil, nil
		}
		return r, nil
	}
	if external {
		// Cada intento cuesta: se empieza donde mejor fue el JPG y se va hacia más píxeles
		// mientras mejore; si no, hacia menos.
		i := min(f.near, last)
		for ; i <= last && best == nil; i++ {
			r, err := try(i)
			if err != nil {
				return nil, err
			}
			best = r
		}
		start := i - 1
		up := false
		for i := start - 1; i >= 0 && best != nil && best.Quality < 90; i-- {
			r, err := try(i)
			if err != nil {
				return nil, err
			}
			if r == nil || r.Score <= best.Score {
				break
			}
			best, up = r, true
		}
		for i := start + 1; i <= last && best != nil && !up && best.Quality < 80; i++ {
			r, err := try(i)
			if err != nil {
				return nil, err
			}
			if r == nil || r.Score <= best.Score+0.002 {
				break
			}
			best = r
		}
	} else {
		worse := 0
		for i := 0; i <= last; i++ {
			r, err := try(i)
			if err != nil {
				return nil, err
			}
			if r == nil {
				continue
			}
			if best == nil || r.Score > best.Score+0.002 {
				best, worse = r, 0
				if format == "jpeg" {
					f.near = i
				}
			} else if worse++; worse >= 2 {
				break
			}
			if r.Quality >= 90 { // con menos píxeles ya solo puede ir a peor
				break
			}
		}
	}
	if best == nil {
		best = least
	}
	if best == nil {
		return nil, uerr(nil, "No se ha podido reducir la imagen")
	}
	return best, nil
}

func minQuality(format string) int {
	switch format {
	case "png", "gif":
		return 5
	case "avif":
		return 15
	}
	return 12
}

// bestQuality es la calidad más alta que cabe a esa escala (data nil = no cabe ninguna).
func (f *fitter) bestQuality(ctx context.Context, format string, pct int, external bool) (int, []byte, error) {
	target := f.opts.Target
	try := func(q int) ([]byte, bool, error) {
		data, _, _, _, err := f.encode(ctx, format, pct, q, false, false)
		return data, err == nil && int64(len(data)) <= target, err
	}
	if format == "png" || format == "gif" {
		// Aquí la calidad son los colores: 256, 128, 64…
		for _, q := range []int{95, 45, 30, 15, 5} {
			data, ok, err := try(q)
			if err != nil {
				return 0, nil, err
			}
			if ok {
				return q, data, nil
			}
		}
		return 0, nil, nil
	}
	lo, hi := minQuality(format), 95
	if f.opts.MaxQuality > lo {
		hi = min(hi, f.opts.MaxQuality)
	}
	steps := 6
	if external { // cada intento abre un proceso: menos vueltas
		steps = 4
	}
	first, ok, err := try(lo)
	if err != nil || !ok {
		return 0, nil, err
	}
	bestQ, best := lo, first
	// Se prueba primero por el medio alto, que es donde suele acabar.
	q := 75
	for range steps {
		if q <= lo || q > hi {
			q = (lo + hi + 1) / 2
		}
		if q <= lo {
			break
		}
		data, ok, err := try(q)
		if err != nil {
			return 0, nil, err
		}
		if ok {
			bestQ, best, lo = q, data, q
		} else {
			hi = q - 1
		}
		if lo >= hi {
			break
		}
		q = (lo + hi + 1) / 2
	}
	return bestQ, best, nil
}

// FitImage reduce una imagen a un peso, en memoria (el original no se toca). Si no se
// puede llegar devuelve lo más ligero que ha salido con Reached = false.
func FitImage(ctx context.Context, path string, opts FitOptions, codec Codec) (*Fit, error) {
	f, err := newFitter(ctx, path, opts, codec)
	if err != nil {
		return nil, err
	}
	return f.run(ctx, opts.Format)
}

func (f *fitter) run(ctx context.Context, format string) (*Fit, error) {
	format = normFormat(format)
	if format == "" {
		format = keepFormat(f.d, f.codec)
	}
	if f.d.anim != nil && format == "gif" {
		return f.fitAnim(ctx)
	}
	r, err := f.fit(ctx, format)
	if err != nil {
		return nil, cleanErr(ctx, err, "No se ha podido reducir la imagen")
	}
	return r, nil
}

// FitImages prueba varios formatos con la misma imagen y va avisando según salen.
func FitImages(ctx context.Context, path string, opts FitOptions, codec Codec, formats []string, each func(*Fit)) error {
	f, err := newFitter(ctx, path, opts, codec)
	if err != nil {
		return err
	}
	var last error
	n := 0
	for _, format := range formats {
		r, err := f.run(ctx, format)
		if ctx.Err() != nil {
			return ErrCanceled
		}
		if err != nil {
			last = err
			continue
		}
		n++
		each(r)
	}
	if n == 0 {
		return last
	}
	return nil
}

// fitAnim reduce un GIF animado bajando colores y tamaño.
func (f *fitter) fitAnim(ctx context.Context) (*Fit, error) {
	mid := gifFrame(f.d.anim, len(f.d.anim.Image)/2)
	base := planesAt(mid, f.base.w, f.base.h)
	var last *Fit
	for _, s := range [][2]int{{100, 100}, {100, 60}, {85, 60}, {72, 60}, {60, 60}, {50, 60}, {50, 45}, {42, 45}, {35, 45}, {29, 45}, {24, 40}, {20, 40}, {16, 30}, {12, 30}} {
		data, w, h, err := reduceAnimGIF(ctx, f.d.anim, ImageOptions{Quality: s[1], Scale: s[0], MaxSide: f.opts.MaxSide})
		if err != nil {
			return nil, cleanErr(ctx, err, "No se ha podido reducir el GIF")
		}
		view := image.Image(mid)
		if s[1] < 100 || w != f.ow {
			view = gifPaletted(resizeImage(toNRGBA(mid), w, h), s[1])
		}
		last = &Fit{Format: "gif", Data: data, W: w, H: h, OrigW: f.ow, OrigH: f.oh, Quality: s[1], Lossless: s[1] == 100,
			Resized: w != f.ow, Before: f.d.size, Reached: int64(len(data)) <= f.opts.Target}
		last.Score = similar(base, planesAt(normalize(view), base.w, base.h))
		if last.Reached || max(w, h) < 80 {
			break
		}
	}
	return last, nil
}

// SaveFit guarda el resultado junto al original: «foto (reducida).jpg».
func SaveFit(path string, r *Fit) (string, error) {
	out, err := writeOut(path, "reducida", extFor(r.Format), r.Data)
	if err != nil {
		return "", err
	}
	if st, err := os.Stat(path); err == nil {
		os.Chtimes(out, time.Now(), st.ModTime())
	}
	return out, nil
}

// FitPreview hace las miniaturas de antes y después de un resultado ya calculado.
func FitPreview(ctx context.Context, path string, r *Fit, codec Codec, maxSide int) (before, after string, err error) {
	d, err := loadImage(ctx, path)
	if err != nil {
		return "", "", err
	}
	src := d.img
	if d.anim != nil {
		src = gifFrame(d.anim, 0)
	}
	b := src.Bounds()
	w, h := fitSize(b.Dx(), b.Dy(), maxSide, 0)
	var res image.Image
	switch r.Format {
	case "webp", "avif":
		f := &fitter{codec: codec}
		res, err = f.open(ctx, r.Format, r.Data, r.W, r.H)
	default:
		var dd *decoded
		if dd, err = decodeNative(r.Data, r.Format); err == nil {
			res = dd.img
			if dd.anim != nil {
				res = gifFrame(dd.anim, 0)
			}
		}
	}
	if err != nil {
		return "", "", cleanErr(ctx, err, "No se ha podido preparar la vista previa")
	}
	return dataURL(resizeImage(src, w, h)), dataURL(resizeImage(normalize(res), w, h)), nil
}

// Rank es la nota con la que se compara con los demás formatos.
func (f *Fit) Rank() float64 {
	s := min(f.Score, 0.985)
	if f.Look() == LookExact {
		s = 2
	}
	switch f.Format {
	case "webp":
		s -= 0.012
	case "avif":
		s -= 0.025
	}
	if f.LosesAlpha {
		s -= 0.2
	}
	if !f.Reached {
		s -= 5
	}
	return s
}

// Rank ordena de mejor a peor para la mayoría: primero lo que no pierde nada, luego lo
// que mejor se ve, y a igualdad lo que abre todo el mundo.
func Rank(fits []*Fit) {
	slices.SortStableFunc(fits, func(a, b *Fit) int {
		switch x, y := a.Rank(), b.Rank(); {
		case x > y:
			return -1
		case x < y:
			return 1
		}
		return 0
	})
}

// Detail resume lo que se ha hecho: «1600 × 1200, 64 colores».
func (f *Fit) Detail() string {
	var p []string
	if f.Resized {
		p = append(p, fmt.Sprintf("%d × %d", f.W, f.H))
	}
	if (f.Format == "png" || f.Format == "gif") && !f.Lossless {
		p = append(p, fmt.Sprintf("%d colores", paletteSize(f.Quality)))
	}
	return strings.Join(p, ", ")
}
