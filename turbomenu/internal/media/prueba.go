package media

// Probar antes de hacer: cómo quedaría un vídeo, un audio o un GIF en cada formato, medido
// con trocitos cortos y comparado con el original.

import (
	"context"
	"math"
	"os"
	"regexp"
	"runtime"
	"slices"
	"strings"
	"sync"
)

// Cómo queda frente al original (los mismos números que en docs.Look).
const (
	LookExact  = 0 // no se ha perdido nada
	LookSame   = 1
	LookAlmost = 2
	LookWorse  = 3
	LookBad    = 4
)

// Try es lo que saldría con un formato.
type Try struct {
	Format string // h264, hevc, av1; mp3, m4a, opus, flac; mp4, webp
	Size   int64
	Look   int
	Score  float64 // nota de 0 a 100 (0 = sin medir)
	W, H   int     // 0 = sin cambiar
	FPS    float64 // 0 = sin cambiar
	Bps    int64   // del audio
	Mono   bool
	Path   string // archivo ya hecho (GIF): lo borra quien lo pide
}

// --- lo que sabe hacer este FFmpeg ---

type abilities struct {
	encoders, filters string
}

var (
	ableMu sync.Mutex
	ableOf = map[string]abilities{}
)

func ableFor(ctx context.Context, ffmpeg string) abilities {
	ableMu.Lock()
	defer ableMu.Unlock()
	key := hwKey(ffmpeg)
	if a, ok := ableOf[key]; ok {
		return a
	}
	e, _, _ := output(ctx, ffmpeg, "-hide_banner", "-encoders")
	f, _, _ := output(ctx, ffmpeg, "-hide_banner", "-filters")
	a := abilities{string(e), string(f)}
	if ctx.Err() == nil {
		ableOf[key] = a
	}
	return a
}

// CanEncode dice si este FFmpeg trae ese codificador.
func CanEncode(ctx context.Context, ffmpeg, enc string) bool {
	return strings.Contains(ableFor(ctx, ffmpeg).encoders, " "+enc+" ")
}

// VideoCodecs son los formatos de vídeo que se pueden ofrecer, el que lo abre todo primero.
func VideoCodecs(ctx context.Context, ffmpeg string) []string {
	out := []string{"h264"}
	for _, c := range []string{"hevc", "av1"} {
		if CanEncode(ctx, ffmpeg, softEncoder(c)) || hardwareFor(ctx, ffmpeg, c) != "" {
			out = append(out, c)
		}
	}
	return out
}

// --- comparar ---

var (
	vmafRe = regexp.MustCompile(`VMAF score: ([0-9.]+)`)
	ssimRe = regexp.MustCompile(`SSIM.* All:([0-9.]+)`)
)

// compare da una nota de 0 a 100 a dist frente al trozo de in (0 = no se ha podido).
func compare(ctx context.Context, ffmpeg string, in *Info, dist string, fps float64) float64 {
	// Los dos al tamaño del original (como se ven), sin pasar de 1080.
	w, h := fitShort(in.Width, in.Height, 1080)
	w, h = even(w), even(h)
	if w < 16 || h < 16 {
		return 0
	}
	ref := vplan{w: w, h: h, fps: fps}
	size := "scale=" + itoa(w) + ":" + itoa(h) + ":flags=bicubic,format=yuv420p"
	able := ableFor(ctx, ffmpeg)
	filter := "ssim"
	if strings.Contains(able.filters, " libvmaf ") {
		filter = "libvmaf=n_subsample=3:n_threads=" + itoa(halfThreads())
	} else if !strings.Contains(able.filters, " ssim ") {
		return 0
	}
	args := append([]string{"-hide_banner", "-nostdin", "-nostats", "-loglevel", "info", "-i", dist}, in.input()...)
	args = append(args, "-lavfi", "[0:v]"+size+",setpts=PTS-STARTPTS[d];[1:"+itoa(firstStream(in, "video"))+"]"+
		videoFilter(in, ref, "yuv420p")+",setpts=PTS-STARTPTS[r];[d][r]"+filter+":shortest=1", "-an", "-f", "null", "-")
	if filter == "ssim" {
		args[slices.Index(args, "-lavfi")+1] = strings.Replace(args[slices.Index(args, "-lavfi")+1], "ssim:shortest=1", "ssim=shortest=1", 1)
	}
	_, log, err := output(ctx, ffmpeg, args...)
	if err != nil {
		return 0
	}
	if m := vmafRe.FindSubmatch(log); m != nil {
		return parseF(string(m[1]))
	}
	if m := ssimRe.FindSubmatch(log); m != nil {
		return ssimToScore(parseF(string(m[1])))
	}
	return 0
}

// ssimToScore pone la nota de SSIM en la misma escala, a ojo.
func ssimToScore(s float64) float64 {
	pts := [][2]float64{{0, 0}, {0.80, 40}, {0.90, 65}, {0.95, 82}, {0.98, 93}, {1, 100}}
	for i := 1; i < len(pts); i++ {
		if s <= pts[i][0] {
			a, b := pts[i-1], pts[i]
			return a[1] + (b[1]-a[1])*(s-a[0])/(b[0]-a[0])
		}
	}
	return 100
}

func lookOf(score float64) int {
	switch {
	case score >= 93:
		return LookSame
	case score >= 82:
		return LookAlmost
	case score >= 65:
		return LookWorse
	}
	return LookBad
}

// halfThreads: la mitad de los hilos del PC, que se calcula por detrás.
func halfThreads() int { return min(max(runtime.NumCPU()/2, 1), 8) }

// --- vídeo ---

// GuessVideo dice al momento, sin probar nada, cómo quedaría un vídeo en un peso.
func GuessVideo(in *Info, opt ReduceOptions) (*Try, error) {
	in = in.Cut(opt.Start, opt.Length)
	j, err := targetPlan(in, opt, 1)
	if err != nil {
		return nil, err
	}
	t := tryOf(in, j)
	w, h := t.W, t.H
	if w == 0 {
		w, h = in.Width, in.Height
	}
	fps := in.FPS
	if t.FPS > 0 {
		fps = t.FPS
	}
	bpp := float64(j.v.bitrate) / math.Max(float64(w*h)*math.Max(fps, 1), 1) / minBPP[j.v.codec]
	short := float64(min(w, h)) / float64(max(min(in.Width, in.Height, 1080), 1))
	switch {
	case in.VideoBitrate > 0 && j.v.bitrate >= in.VideoBitrate*8/10, bpp >= 2 && short >= 0.95:
		t.Look = LookSame
	case short >= 0.65:
		t.Look = LookAlmost
	case short >= 0.4:
		t.Look = LookWorse
	default:
		t.Look = LookBad
	}
	return t, nil
}

func tryOf(in *Info, j videoJob) *Try {
	t := &Try{Format: j.v.codec, W: j.v.w, H: j.v.h, Bps: j.abps, Mono: j.mono}
	if j.v.fps > 0 && in.FPS > j.v.fps+0.5 {
		t.FPS = j.v.fps
	}
	t.Size = int64(float64(j.v.bitrate+j.abps)*in.Duration/8) + muxOverhead
	return t
}

// Least es el peso más pequeño en el que cabe, aunque quede mal.
func Least(in *Info, opt ReduceOptions) int64 {
	in = in.Cut(opt.Start, opt.Length)
	if in.Kind == "audio" {
		f := opt.Format
		if lowBps[f] == 0 {
			f = KeepAudio(in)
		}
		return int64((float64(lowBps[f])*1.06*in.Duration/8 + 8<<10) / 0.97)
	}
	bps := float64(minVideoBps)
	if in.HasAudio {
		bps += 40_000
	}
	return int64((bps*in.Duration/8 + muxOverhead) * 1.02 / targetMargin)
}

// TryVideo prueba un vídeo en un peso: codifica trocitos con el formato pedido y los
// compara con el original. Si bajar un escalón de tamaño queda mejor, se queda con ese.
func TryVideo(ctx context.Context, ffmpeg string, in *Info, opt ReduceOptions) (*Try, error) {
	if ffmpeg == "" {
		return nil, ErrNoFFmpeg
	}
	in = in.Cut(opt.Start, opt.Length)
	opt.Start, opt.Length = 0, 0
	j, err := targetPlan(in, opt, 1)
	if err != nil {
		return nil, err
	}
	if opt.TargetBytes <= 0 || in.Duration <= 0 {
		return nil, userErr("No se sabe cuánto dura el archivo: prueba con una calidad en vez de un peso.", nil)
	}
	parts := []float64{0.5, 0.2, 0.8}
	switch {
	case in.Duration < 3:
		parts = []float64{0}
	case in.Duration < 12:
		parts = []float64{0.65, 0.25}
	}
	first, err := sampleVideo(ctx, ffmpeg, in, j, parts[:1])
	if err != nil {
		return nil, err
	}
	if first <= 0 { // no se puede medir: se queda la estimación
		return GuessVideo(in, opt)
	}
	if first < 88 {
		// Un escalón más grande o más pequeño puede quedar mejor: depende de lo que se vea.
		for _, short := range nearShorts(in, j) {
			o := opt
			o.Short = short
			alt, err := targetPlan(in, o, 1)
			if err != nil {
				continue
			}
			s, err := sampleVideo(ctx, ffmpeg, in, alt, parts[:1])
			if err != nil {
				return nil, err
			}
			if s > first+1 {
				first, j = s, alt
			}
		}
	}
	t := tryOf(in, j)
	t.Score = first
	if len(parts) > 1 {
		rest, err := sampleVideo(ctx, ffmpeg, in, j, parts[1:])
		if err != nil {
			return nil, err
		}
		if rest > 0 {
			n := float64(len(parts))
			t.Score = (first + rest*(n-1)) / n
		}
	}
	t.Look = lookOf(t.Score)
	return t, nil
}

// nearShorts son los tamaños (lado corto) vecinos del que se ha elegido.
func nearShorts(in *Info, j videoJob) []int {
	top := min(in.Width, in.Height)
	now := top
	if j.v.w > 0 {
		now = min(j.v.w, j.v.h)
	}
	var up, down int
	for _, s := range ladder {
		if s > now+8 && s < top {
			up = s
		}
		if s < now-8 && down == 0 {
			down = s
		}
	}
	if up == 0 && now < top {
		up = top
	}
	out := []int{}
	for _, s := range []int{up, down} {
		if s > 0 {
			out = append(out, s)
		}
	}
	return out
}

// sampleVideo codifica trocitos de in y devuelve su nota media. Se codifica de uno en uno
// (las gráficas admiten pocos a la vez) y se compara a la vez.
func sampleVideo(ctx context.Context, ffmpeg string, in *Info, j videoJob, at []float64) (float64, error) {
	const long = 1.4
	scores := make([]float64, len(at))
	var wg sync.WaitGroup
	defer wg.Wait()
	for i, p := range at {
		piece := in.Cut(p*in.Duration, min(long, in.Duration))
		tmp, err := encodeSample(ctx, ffmpeg, piece, j)
		if err != nil {
			return 0, err
		}
		wg.Add(1)
		go func() {
			defer wg.Done()
			defer os.Remove(tmp)
			scores[i] = compare(ctx, ffmpeg, piece, tmp, j.v.fps)
		}()
	}
	wg.Wait()
	var sum float64
	for _, s := range scores {
		if s <= 0 {
			return 0, ctx.Err()
		}
		sum += s
	}
	return sum / float64(len(at)), ctx.Err()
}

func encodeSample(ctx context.Context, ffmpeg string, piece *Info, j videoJob) (string, error) {
	tmp, err := tempWith("turbomenu-prueba-*.mp4", nil)
	if err != nil {
		return "", err
	}
	j.noAud = true
	_, err = encodeVideo(ctx, ffmpeg, j.v.codec, piece.Duration, nil, func(enc string) []string {
		a := videoArgs(piece, j, enc, tmp)
		if strings.HasPrefix(enc, "lib") { // sin comerse el procesador
			a = slices.Insert(a, len(a)-1, "-threads", itoa(halfThreads()))
		}
		return a
	})
	if err != nil {
		os.Remove(tmp)
		return "", err
	}
	return tmp, nil
}

// --- audio ---

// AudioLook dice cómo sonaría un audio con ese plan, según lo que ya había perdido.
func (j audioJob) look(in *Info) int {
	clear := clearBps[j.format]
	if j.mono || in.Channels == 1 {
		clear *= 0.6
	}
	now := float64(j.bps) / clear
	look := LookBad
	switch {
	case now >= 1:
		look = LookSame
	case now >= 0.62:
		look = LookAlmost
	case now >= 0.36:
		look = LookWorse
	}
	if j.mono && in.Channels != 1 && look < LookAlmost {
		look = LookAlmost // deja de ser estéreo
	}
	if !LosslessAudio(in) && in.AudioBitrate > 0 {
		had := float64(in.AudioBitrate) / clearFor(in.AudioCodec)
		if in.Channels == 1 {
			had /= 0.6
		}
		if now >= had*0.8 && look > LookAlmost {
			look = LookAlmost // el original ya sonaba así
		}
	}
	return look
}

// AudioFormats son los que tiene sentido probar para un audio, el suyo primero.
func AudioFormats(ctx context.Context, ffmpeg string, in *Info) []string {
	out := []string{KeepAudio(in)}
	if LosslessAudio(in) && in.AudioCodec != "flac" {
		out = append([]string{"flac"}, out...)
	}
	for _, f := range []string{"m4a", "mp3", "opus"} {
		if f == "opus" && !CanEncode(ctx, ffmpeg, "libopus") {
			continue
		}
		if !slices.Contains(out, f) {
			out = append(out, f)
		}
	}
	return out
}

// TryAudio dice qué saldría con un formato. El FLAC se hace de verdad (o tres trozos, si
// es largo), que su peso no se puede saber sin probar.
func TryAudio(ctx context.Context, ffmpeg string, in *Info, opt ReduceOptions) (*Try, error) {
	in = in.Cut(opt.Start, opt.Length)
	if opt.Format == "flac" {
		size, err := flacSize(ctx, ffmpeg, in)
		if err != nil {
			return nil, err
		}
		return &Try{Format: "flac", Size: size, Look: LookExact, Score: 100}, nil
	}
	j, err := planAudio(in, opt, 1)
	if err != nil {
		return nil, err
	}
	return &Try{Format: j.format, Size: int64(float64(j.bps)*in.Duration/8) + 6<<10, Look: j.look(in), Bps: j.bps,
		Mono: j.mono && in.Channels != 1}, nil
}

func flacSize(ctx context.Context, ffmpeg string, in *Info) (int64, error) {
	tmp, err := tempWith("turbomenu-prueba-*.flac", nil)
	if err != nil {
		return 0, err
	}
	defer os.Remove(tmp)
	one := func(p *Info) (int64, error) {
		err := runFF(ctx, ffmpeg, audioJob{format: "flac"}.args(plain(p), tmp), p.Duration, nil, "No se pudo leer el audio.")
		return fileSize(tmp), err
	}
	if in.Duration < 900 {
		return one(in)
	}
	var sum int64
	for _, at := range []float64{0.15, 0.5, 0.85} {
		n, err := one(in.Cut(at*in.Duration, 20))
		if err != nil {
			return 0, err
		}
		sum += n
	}
	return int64(float64(sum) / 60 * in.Duration * 1.02), nil
}

// --- GIF ---

// TryAnim pasa un GIF a vídeo ("mp4") o a WEBP con movimiento, con la mejor calidad que
// quepa. Path es el archivo ya hecho, en la carpeta temporal.
func TryAnim(ctx context.Context, ffmpeg string, in *Info, format string, target int64) (*Try, error) {
	if ffmpeg == "" {
		return nil, ErrNoFFmpeg
	}
	type step struct{ q, pct int }
	steps := []step{{18, 100}, {23, 100}, {28, 100}, {32, 100}, {28, 70}, {32, 70}, {30, 50}, {32, 35}, {34, 25}}
	if format == "webp" {
		steps = []step{{90, 100}, {75, 100}, {55, 100}, {35, 100}, {55, 70}, {35, 70}, {45, 50}, {35, 35}, {30, 25}}
	}
	tmp, err := tempWith("turbomenu-anim-*."+format, nil)
	if err != nil {
		return nil, err
	}
	var t *Try
	for _, s := range steps {
		w, h := in.Width*s.pct/100, in.Height*s.pct/100
		if format == "mp4" {
			w, h = even(w), even(h)
		}
		if s.pct < 100 && max(w, h) < 80 {
			break
		}
		a := append(in.input(), "-map", "0:v:0", "-an")
		if format == "mp4" {
			a = append(a, "-vf", "scale="+itoa(w)+":"+itoa(h)+":flags=lanczos,format=yuv420p", "-c:v", "libx264", "-preset", "medium",
				"-threads", itoa(halfThreads()), "-crf", itoa(s.q), "-movflags", "+faststart", "-f", "mp4", tmp)
		} else {
			a = append(a, "-vf", "scale="+itoa(max(w, 1))+":"+itoa(max(h, 1))+":flags=lanczos", "-c:v", "libwebp_anim",
				"-quality", itoa(s.q), "-compression_level", "4", "-loop", "0", "-f", "webp", tmp)
		}
		if err := runFF(ctx, ffmpeg, a, in.Duration, nil, "No se pudo convertir el GIF."); err != nil {
			os.Remove(tmp)
			return nil, err
		}
		t = &Try{Format: format, Size: fileSize(tmp), Path: tmp}
		if s.pct < 100 {
			t.W, t.H = w, h
		}
		if t.Size <= target {
			break
		}
	}
	if t == nil {
		os.Remove(tmp)
		return nil, userErr("No se pudo convertir el GIF.", nil)
	}
	if format == "mp4" {
		if t.Score = compare(ctx, ffmpeg, in, tmp, 0); t.Score > 0 {
			t.Look = lookOf(t.Score)
			return t, ctx.Err()
		}
	}
	// El WEBP con movimiento no lo sabe leer FFmpeg: se juzga por cómo se ha tenido que hacer.
	t.Look = LookSame
	if t.W > 0 {
		t.Look = LookWorse
		if t.W*2 < in.Width {
			t.Look = LookBad
		}
	}
	return t, ctx.Err()
}

// --- fotogramas para elegir el trozo ---

// Frame devuelve un fotograma en JPG (lado largo maxSide como mucho).
func Frame(ctx context.Context, ffmpeg string, in *Info, at float64, maxSide int, quick bool) ([]byte, error) {
	if ffmpeg == "" {
		return nil, ErrNoFFmpeg
	}
	var a []string
	if quick { // el fotograma completo más cercano: mucho más rápido
		a = append(a, "-noaccurate_seek", "-skip_frame", "nokey")
	}
	at = min(max(at, 0), max(in.Duration-0.1, 0))
	w, h := fitLong(in.Width, in.Height, maxSide)
	a = append(a, "-ss", ftoa(at), "-i", in.Path, "-map", "0:"+itoa(firstStream(in, "video")), "-frames:v", "1",
		"-vf", videoFilter(in, vplan{w: even(w), h: even(h)}, "yuvj420p"), "-c:v", "mjpeg", "-q:v", "5", "-f", "image2pipe", "pipe:1")
	b, err := pipeOut(ctx, ffmpeg, nil, a...)
	if (err != nil || len(b) == 0) && quick && ctx.Err() == nil {
		return Frame(ctx, ffmpeg, in, at, maxSide, false)
	}
	if err == nil && len(b) == 0 {
		return nil, userErr("No se pudo leer el vídeo.", nil)
	}
	return b, err
}

// Strip saca n fotogramas repartidos por el vídeo, para la tira de abajo.
func Strip(ctx context.Context, ffmpeg string, in *Info, n, maxSide int) [][]byte {
	out := make([][]byte, n)
	var wg sync.WaitGroup
	sem := make(chan struct{}, 4)
	for i := range n {
		wg.Add(1)
		go func() {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()
			if ctx.Err() == nil {
				out[i], _ = Frame(ctx, ffmpeg, in, (float64(i)+0.5)*in.Duration/float64(n), maxSide, true)
			}
		}()
	}
	wg.Wait()
	return out
}
