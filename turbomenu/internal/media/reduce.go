package media

import (
	"context"
	"math"
	"os"
	"strings"
	"time"
)

// Calidades para Reduce.
const (
	QualityHigh   = "alta"
	QualityMedium = "media"
	QualityLow    = "baja"
)

// Pesos objetivo habituales.
const (
	SizeDiscord  int64 = 10 << 20
	SizeWhatsApp int64 = 16 << 20
)

// ReduceOptions elige cómo reducir: por peso objetivo (TargetBytes > 0) o por
// calidad (Quality).
type ReduceOptions struct {
	TargetBytes int64  `json:"targetBytes"` // el resultado quedará por debajo de esto
	Quality     string `json:"quality"`     // QualityHigh | QualityMedium | QualityLow
	Out         string `json:"out"`         // ruta de salida; "" = «nombre (reducido).ext» junto al original
	// Codec del vídeo: "" o "h264" (lo abre todo), "hevc" o "av1" (más calidad en el mismo peso).
	Codec string `json:"codec"`
	// Format del audio: "" (el suyo si se puede), "mp3", "m4a", "opus" o "flac".
	Format  string  `json:"format"`
	Start   float64 `json:"start"`   // segundos que se saltan del principio
	Length  float64 `json:"length"`  // duración del trozo; 0 = hasta el final
	MaxSide int     `json:"maxSide"` // lado largo máximo del vídeo en píxeles (0 = libre)
	// Short fija el lado corto del vídeo (lo que haya salido mejor en TryVideo); 0 = se elige.
	Short int `json:"short"`
}

// Cut es el mismo archivo mirando solo un trozo: dura y pesa lo que le toca. Todo lo que
// se haga con el resultado sale recortado.
func (in *Info) Cut(start, length float64) *Info {
	if in == nil || in.Duration <= 0 {
		return in
	}
	start = min(max(start, 0), in.Duration)
	rest := in.Duration - start
	if length <= 0 || length > rest {
		length = rest
	}
	if start < 0.01 && length > in.Duration-0.05 || length <= 0 {
		return in
	}
	c := *in
	c.start, c.length = in.start+start, length
	c.Duration = length
	c.Size = int64(float64(in.Size) * length / in.Duration)
	return &c
}

// input son las opciones para abrir el archivo (o solo su trozo).
func (in *Info) input() []string {
	var a []string
	if in.start > 0 {
		a = append(a, "-ss", ftoa(in.start))
	}
	if in.length > 0 {
		a = append(a, "-t", ftoa(in.length))
	}
	return append(a, "-i", in.Path)
}

// Margen del primer intento en modo peso objetivo (variable para las pruebas).
var targetMargin = 0.955

// Sobrecoste del contenedor y mínimos en modo peso objetivo.
const (
	muxOverhead    = 24 << 10
	minVideoBps    = 80_000
	minAudioBpsAll = 24_000
)

// Reduce crea una copia más ligera del vídeo o audio (el original no se toca).
// Vídeo: MP4 H.264 + AAC. Audio: MP3 si ya lo era, si no M4A (AAC).
func Reduce(ctx context.Context, ffmpeg string, in *Info, opt ReduceOptions, progress func(Progress)) (*Result, error) {
	if ffmpeg == "" {
		return nil, ErrNoFFmpeg
	}
	if in == nil || (in.Kind != "video" && in.Kind != "audio") {
		return nil, userErr("Esta opción es para vídeos y audios.", nil)
	}
	if opt.TargetBytes > 0 && in.Duration <= 0 {
		return nil, userErr("No se sabe cuánto dura el archivo: prueba con una calidad en vez de un peso.", nil)
	}
	if opt.TargetBytes == 0 && opt.Quality == "" {
		opt.Quality = QualityMedium
	}
	t0 := time.Now()
	ext := "mp4"
	if in.Kind == "audio" {
		if opt.Format == "" {
			opt.Format = KeepAudio(in)
		}
		ext = opt.Format
	}
	out := opt.Out
	if out == "" {
		label := "reducido"
		if opt.Length > 0 || opt.Start > 0 {
			label = "recortado"
		}
		out = OutputPath(in.Path, label, ext)
	}
	in = in.Cut(opt.Start, opt.Length)
	rep := newReporter(progress)
	var res *Result
	var err error
	if in.Kind == "video" {
		res, err = reduceVideo(ctx, ffmpeg, in, opt, out, rep)
	} else {
		res, err = reduceAudio(ctx, ffmpeg, in, opt, out, rep)
	}
	if err != nil {
		return nil, err
	}
	res.Seconds = time.Since(t0).Seconds()
	if s := Leaves(in); s != "" && res.Note == "" {
		res.Note = "Va " + s + "."
	}
	return res, nil
}

// Leaves dice lo que trae un vídeo y se queda fuera al reducirlo (una película con dos idiomas
// o con subtítulos), para no quitarlo sin avisar. Vacío si va todo.
func Leaves(in *Info) string {
	if in == nil || in.Kind != "video" {
		return ""
	}
	var p []string
	if n := len(streamsOf(in, "audio")); n > 1 {
		p = append(p, "solo con la primera de sus "+itoa(n)+" pistas de sonido")
	}
	if len(streamsOf(in, "subtitle")) > 0 {
		p = append(p, "sin los subtítulos")
	}
	return strings.Join(p, " y ")
}

// --- vídeo ---

type videoJob struct {
	v     vplan
	abps  int64 // 0 = copiar el audio
	mono  bool
	noAud bool
}

func qualityCRF(q string) int {
	switch q {
	case QualityHigh:
		return 23
	case QualityLow:
		return 29
	}
	return 26
}

func qualityPlan(in *Info, q string) videoJob {
	j := videoJob{v: vplan{crf: qualityCRF(q)}}
	switch q {
	case QualityHigh:
		j.abps = 160_000
	case QualityLow:
		j.v.w, j.v.h = fitShort(in.Width, in.Height, 720)
		j.v.fps = 30
		j.abps = 96_000
	default:
		j.v.w, j.v.h = fitShort(in.Width, in.Height, 1080)
		j.abps = 128_000
	}
	j.noAud = !in.HasAudio
	if in.VideoBitrate > 0 && in.length > 0 && q == QualityHigh {
		j.v.crf = 21 // un recorte: que se note lo menos posible
	}
	// Si el audio ya es AAC ligero se copia tal cual (más rápido y sin pérdida), menos al
	// cortar: copiado traería lo de antes del corte.
	if in.length == 0 && in.AudioCodec == "aac" && in.AudioBitrate > 0 && in.AudioBitrate <= j.abps*11/10 && in.Channels <= 2 {
		j.abps = 0
	}
	return j
}

// Escalones de resolución (lado corto) para el modo peso objetivo.
var ladder = []int{2160, 1440, 1080, 720, 540, 480, 360, 270, 240}

// Bits por píxel por debajo de los que cada códec se emborrona.
var minBPP = map[string]float64{"h264": 0.05, "hevc": 0.034, "av1": 0.028}

// targetPlan reparte el peso objetivo entre vídeo y audio y elige la
// resolución más alta que se vea bien con ese bitrate.
func targetPlan(in *Info, opt ReduceOptions, factor float64) (videoJob, error) {
	target := opt.TargetBytes
	j := videoJob{noAud: !in.HasAudio}
	j.v.codec = opt.Codec
	if minBPP[j.v.codec] == 0 {
		j.v.codec = "h264"
	}
	minBPP := minBPP[j.v.codec]
	total := (float64(target)*targetMargin - muxOverhead) * 8 / in.Duration * factor
	if !j.noAud {
		switch {
		case total >= 3_000_000:
			j.abps = 128_000
		case total >= 1_000_000:
			j.abps = 96_000
		case total >= 400_000:
			j.abps = 64_000
		default:
			j.abps, j.mono = 40_000, true
		}
	}
	vb := int64(total) - j.abps
	if vb < minVideoBps {
		return j, userErr("No cabe: el vídeo es demasiado largo para ese peso. Prueba con un peso mayor.", nil)
	}
	if in.VideoBitrate > 0 && vb > in.VideoBitrate {
		vb = in.VideoBitrate
	}
	j.v.bitrate = vb
	fps := in.FPS
	if fps <= 0 {
		fps = 30
	}
	// Por debajo de ese mínimo el vídeo se emborrona: se baja la resolución (y a 30
	// fotogramas si iba a 60) hasta llegar a él.
	srcShort := min(in.Width, in.Height)
	w, h := in.Width, in.Height
	if opt.MaxSide > 0 && max(w, h) > opt.MaxSide {
		w, h = fitLong(w, h, opt.MaxSide)
		w, h = even(w), even(h)
		srcShort = min(w, h)
	}
	mw, mh := w, h
	if fps > 31 && float64(vb)/(float64(w*h)*fps) < minBPP {
		fps = 30
		j.v.fps = 30
	}
	for _, s := range ladder {
		if opt.Short > 0 {
			w, h = fitShort(mw, mh, opt.Short)
			break
		}
		if s > srcShort {
			continue
		}
		w, h = fitShort(mw, mh, s)
		if float64(vb)/(float64(w*h)*fps) >= minBPP {
			break
		}
	}
	if w != in.Width || h != in.Height {
		j.v.w, j.v.h = w, h
	}
	return j, nil
}

func videoArgs(in *Info, j videoJob, enc, tmp string) []string {
	a := append(in.input(), "-map", "0:"+itoa(firstStream(in, "video")))
	if !j.noAud {
		a = append(a, "-map", "0:"+itoa(firstStream(in, "audio")))
	}
	a = append(a, "-vf", videoFilter(in, j.v, pixFor(enc)))
	a = append(a, encArgs(enc, j.v)...)
	if !j.noAud {
		if j.abps == 0 {
			a = append(a, "-c:a", "copy")
		} else {
			a = append(a, "-c:a", "aac", "-b:a", kbps(j.abps))
			if j.mono {
				a = append(a, "-ac", "1")
			} else if in.Channels > 2 {
				a = append(a, "-ac", "2")
			}
		}
	}
	return append(a, "-map_chapters", "-1", "-movflags", "+faststart", "-f", "mp4", tmp)
}

func reduceVideo(ctx context.Context, ffmpeg string, in *Info, opt ReduceOptions, out string, rep *reporter) (*Result, error) {
	tmp := tempFor(out)
	defer os.Remove(tmp)

	// Si ya cabe y es H.264/AAC, basta con pasarlo a MP4 sin recodificar.
	if opt.TargetBytes > 0 && in.length == 0 && opt.MaxSide == 0 && in.Size <= opt.TargetBytes && in.VideoCodec == "h264" &&
		(!in.HasAudio || in.AudioCodec == "aac" || in.AudioCodec == "mp3") {
		rep.phase(0, 1, "Copiando")
		args := []string{"-i", in.Path, "-map", "0:" + itoa(firstStream(in, "video"))}
		if in.HasAudio {
			args = append(args, "-map", "0:"+itoa(firstStream(in, "audio")))
		}
		args = append(args, "-c", "copy", "-map_chapters", "-1", "-movflags", "+faststart", "-f", "mp4", tmp)
		err := runFF(ctx, ffmpeg, args, in.Duration, rep, "No se pudo procesar el vídeo.")
		if IsCanceled(err) {
			return nil, err
		}
		if sz := fileSize(tmp); err == nil && sz > 0 && sz <= opt.TargetBytes {
			p, err := finalize(tmp, out)
			if err != nil {
				return nil, err
			}
			return &Result{Path: p, Size: sz, Encoder: "copia", Note: "Ya pesaba menos de lo pedido: se ha copiado sin perder calidad."}, nil
		}
	}

	if opt.TargetBytes <= 0 {
		j := qualityPlan(in, opt.Quality)
		if opt.MaxSide > 0 && max(in.Width, in.Height) > opt.MaxSide {
			j.v.w, j.v.h = fitLong(in.Width, in.Height, opt.MaxSide)
			j.v.w, j.v.h = even(j.v.w), even(j.v.h)
		}
		rep.phase(0, 1, "Reduciendo")
		enc, err := encodeH264(ctx, ffmpeg, in.Duration, rep, func(enc string) []string { return videoArgs(in, j, enc, tmp) })
		if err != nil {
			return nil, err
		}
		sz := fileSize(tmp)
		if sz >= fileSize(in.Path) {
			return nil, ErrNotSmaller
		}
		p, err := finalize(tmp, out)
		if err != nil {
			return nil, err
		}
		return &Result{Path: p, Size: sz, Encoder: enc}, nil
	}

	// Peso objetivo: se codifica, se mide y, si se pasa, se repite con menos.
	factor := 1.0
	var enc string
	for attempt := 0; attempt < 3; attempt++ {
		j, err := targetPlan(in, opt, factor)
		if err != nil {
			return nil, err
		}
		stage := "Reduciendo"
		if attempt > 0 {
			stage = "Ajustando para que quepa"
		}
		rep.phase(0, 1, stage)
		enc, err = encodeVideo(ctx, ffmpeg, j.v.codec, in.Duration, rep, func(enc string) []string { return videoArgs(in, j, enc, tmp) })
		if err != nil {
			return nil, err
		}
		sz := fileSize(tmp)
		if sz > 0 && sz <= opt.TargetBytes {
			p, err := finalize(tmp, out)
			if err != nil {
				return nil, err
			}
			return &Result{Path: p, Size: sz, Encoder: enc}, nil
		}
		// Lo que hay que quitar sale solo del vídeo (el audio pesa lo mismo).
		audio := float64(j.abps) * in.Duration / 8
		if j.abps == 0 && in.HasAudio {
			audio = float64(in.AudioBitrate) * in.Duration / 8
		}
		want := float64(opt.TargetBytes)*(0.93-0.03*float64(attempt)) - audio
		got := float64(sz) - audio
		if got <= 0 || want <= 0 {
			break
		}
		factor *= math.Min(want/got, 0.95)
	}
	return nil, userErr("No se ha conseguido que quepa en ese peso. Prueba con un peso mayor.", nil)
}

// --- audio ---

var mp3Rates = []int64{320, 256, 224, 192, 160, 128, 112, 96, 80, 64, 56, 48, 40, 32, 24, 16}

func audioQualityBps(q string) int64 {
	switch q {
	case QualityHigh:
		return 192_000
	case QualityLow:
		return 96_000
	}
	return 128_000
}

func snapMP3(bps int64) int64 {
	for _, r := range mp3Rates {
		if r*1000 <= bps {
			return r * 1000
		}
	}
	return 16_000
}

// --- estimación ---

// Estimate calcula de forma aproximada cuánto pesará Reduce con esas
// opciones (en bytes), para enseñarlo junto a cada botón. Es instantáneo.
func Estimate(in *Info, opt ReduceOptions) int64 {
	if in == nil || in.Duration <= 0 {
		return 0
	}
	if opt.TargetBytes > 0 {
		if in.Size <= opt.TargetBytes {
			return in.Size
		}
		return int64(float64(opt.TargetBytes) * 0.93)
	}
	if opt.Quality == "" {
		opt.Quality = QualityMedium
	}
	if in.Kind == "audio" {
		p, _ := planAudio(in, opt, 1)
		return int64(float64(p.bps)*in.Duration/8) + 16<<10
	}
	if in.Kind != "video" {
		return 0
	}
	j := qualityPlan(in, opt.Quality)
	w, h := j.v.w, j.v.h
	if w == 0 {
		w, h = in.Width, in.Height
	}
	fps := in.FPS
	if fps <= 0 {
		fps = 30
	}
	if j.v.fps > 0 {
		fps = min(fps, j.v.fps)
	}
	// Modelo sencillo de x264 a calidad constante: ~3,5 Mb/s en 1080p30 con
	// CRF 23; la mitad cada 6 puntos de CRF.
	vb := 8.3 * math.Pow(float64(w*h), 0.75) * math.Pow(fps, 0.6) * math.Pow(2, -float64(j.v.crf-23)/6)
	if in.VideoBitrate > 0 {
		// Nunca mucho más que lo que ya tenía (escalado a la nueva resolución).
		scale := float64(w*h) / float64(max(in.Width*in.Height, 1))
		vb = math.Min(vb, float64(in.VideoBitrate)*math.Min(scale, 1)*0.9)
	}
	ab := float64(j.abps)
	if j.abps == 0 {
		ab = float64(in.AudioBitrate)
	}
	if j.noAud {
		ab = 0
	}
	est := int64((vb+ab)*in.Duration/8) + 32<<10
	return min(est, in.Size)
}

// EstimateSampled afina Estimate en vídeos por calidad codificando de verdad
// unos segundos del centro (≈0,5-1 s con GPU) y extrapolando. En el resto de
// casos devuelve Estimate. Pensado para actualizar la cifra tras mostrar la
// rápida.
func EstimateSampled(ctx context.Context, ffmpeg string, in *Info, opt ReduceOptions) (int64, error) {
	quick := Estimate(in, opt)
	if ffmpeg == "" || in == nil || in.Kind != "video" || opt.TargetBytes > 0 || in.Duration <= 0 {
		return quick, nil
	}
	if opt.Quality == "" {
		opt.Quality = QualityMedium
	}
	j := qualityPlan(in, opt.Quality)
	const sample = 4.0
	start, length := 0.0, in.Duration
	if in.Duration > 2*sample {
		start, length = in.Duration*0.4, sample
	}
	f, err := os.CreateTemp("", "turbomenu-muestra-*.mp4")
	if err != nil {
		return quick, nil
	}
	tmp := f.Name()
	f.Close()
	defer os.Remove(tmp)
	_, err = encodeH264(ctx, ffmpeg, length, nil, func(enc string) []string {
		return videoArgs(in.Cut(start, length), j, enc, tmp)
	})
	if err != nil {
		if IsCanceled(err) {
			return 0, err
		}
		return quick, nil
	}
	sz := fileSize(tmp)
	if sz <= 0 {
		return quick, nil
	}
	est := int64(float64(sz) * in.Duration / length)
	return min(est, in.Size), nil
}
