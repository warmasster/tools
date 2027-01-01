package media

import (
	"context"
	"math"
	"os"
	"testing"
	"time"
)

// Un vídeo de móvil y un audio inventados: lo que se calcula sin motor.
var (
	movil   = Info{Kind: "video", Duration: 60, Size: 120 << 20, Width: 1920, Height: 1080, FPS: 30, VideoCodec: "h264", VideoBitrate: 16e6, HasAudio: true, AudioCodec: "aac", AudioBitrate: 192e3, Channels: 2, SampleRate: 48000, Bitrate: 16.2e6}
	cancion = Info{Kind: "audio", Duration: 180, Size: 31 << 20, HasAudio: true, AudioCodec: "pcm_s16le", AudioBitrate: 1411e3, Channels: 2, SampleRate: 44100, Container: "wav"}
)

func TestNotaDeVideo(t *testing.T) {
	last := -1.0
	for _, s := range []float64{0, 0.5, 0.8, 0.9, 0.95, 0.98, 1} {
		n := ssimToScore(s)
		if n < last || n < 0 || n > 100 {
			t.Errorf("SSIM %v da %v", s, n)
		}
		last = n
	}
	for score, want := range map[float64]int{99: LookSame, 88: LookAlmost, 70: LookWorse, 30: LookBad} {
		if lookOf(score) != want {
			t.Errorf("%v se cuenta como %d", score, lookOf(score))
		}
	}
}

// Una película con dos idiomas y subtítulos se reduce con uno y sin ellos: hay que decirlo.
func TestLoQueNoCabeEnElReducido(t *testing.T) {
	v, a, s := Stream{Type: "video"}, Stream{Type: "audio"}, Stream{Type: "subtitle"}
	for _, c := range []struct {
		streams []Stream
		want    string
	}{
		{[]Stream{v, a}, ""}, {[]Stream{v}, ""},
		{[]Stream{v, a, a}, "solo con la primera de sus 2 pistas de sonido"},
		{[]Stream{v, a, s}, "sin los subtítulos"},
		{[]Stream{v, a, a, a, s, s}, "solo con la primera de sus 3 pistas de sonido y sin los subtítulos"},
	} {
		if got := Leaves(&Info{Kind: "video", Streams: c.streams}); got != c.want {
			t.Errorf("%d pistas: %q", len(c.streams), got)
		}
	}
	if Leaves(nil) != "" || Leaves(&Info{Kind: "audio", Streams: []Stream{a, a}}) != "" {
		t.Error("solo es cosa de los vídeos")
	}
}

func TestVideoAlMomento(t *testing.T) {
	last := 0
	for _, mb := range []int64{60, 25, 10, 3} {
		g, err := GuessVideo(&movil, ReduceOptions{TargetBytes: mb << 20, Codec: "h264"})
		if err != nil {
			t.Fatal(err)
		}
		if g.Size > mb<<20 || g.Look < last {
			t.Errorf("a %d MB: %+v", mb, g)
		}
		last = g.Look
	}
	// En el mismo peso, un trozo queda mejor que el vídeo entero.
	all, _ := GuessVideo(&movil, ReduceOptions{TargetBytes: 5 << 20, Codec: "h264"})
	cut, err := GuessVideo(&movil, ReduceOptions{TargetBytes: 5 << 20, Codec: "h264", Start: 10, Length: 10})
	if err != nil || cut.Look >= all.Look {
		t.Errorf("entero %+v, trozo %+v (%v)", all, cut, err)
	}
	for _, in := range []*Info{&movil, &cancion} {
		least := Least(in, ReduceOptions{})
		_, no := in.plan(least * 9 / 10)
		_, yes := in.plan(least)
		if least <= 0 || no == nil || yes != nil {
			t.Errorf("%s: el mínimo es %d, pero por debajo %v y con él %v", in.Kind, least, no, yes)
		}
	}
	if a, b := Least(&movil, ReduceOptions{}), Least(&movil, ReduceOptions{Length: 6}); b >= a/5 {
		t.Errorf("con un trozo el mínimo casi no baja: %d y %d", a, b)
	}
}

// plan dice si ese peso se puede.
func (in *Info) plan(target int64) (any, error) {
	if in.Kind == "audio" {
		return planAudio(in, ReduceOptions{TargetBytes: target, Format: KeepAudio(in)}, 1)
	}
	return targetPlan(in, ReduceOptions{TargetBytes: target, Codec: "h264"}, 1)
}

func TestComoSuena(t *testing.T) {
	for _, c := range []struct {
		format string
		target int64
		look   int
	}{{"m4a", 6 << 20, LookSame}, {"opus", 2 << 20, LookAlmost}, {"mp3", 900 << 10, LookBad}} {
		r, err := TryAudio(context.Background(), "", &cancion, ReduceOptions{TargetBytes: c.target, Format: c.format})
		if err != nil || r.Size > c.target || r.Look != c.look {
			t.Errorf("%+v: %+v %v", c, r, err)
		}
	}
	// Lo que ya sonaba así no se cuenta como si se notara.
	mal := cancion
	mal.AudioCodec, mal.AudioBitrate, mal.Size = "mp3", 96e3, 2200<<10
	if r, err := TryAudio(context.Background(), "", &mal, ReduceOptions{TargetBytes: 2 << 20, Format: "mp3"}); err != nil || r.Look > LookAlmost {
		t.Errorf("%+v %v", r, err)
	}
}

// --- con FFmpeg ---

func TestProbarVideo(t *testing.T) {
	ff, _ := tools(t)
	ctx := context.Background()
	in := probe(t, "grande.mp4")
	score := map[string]float64{}
	for _, c := range VideoCodecs(ctx, ff) {
		opt := ReduceOptions{TargetBytes: 3 << 20, Codec: c}
		t0 := time.Now()
		r, err := TryVideo(ctx, ff, in, opt)
		if err != nil {
			t.Fatalf("%s: %v (%s)", c, err, detail(err))
		}
		score[c] = r.Score
		t.Logf("%s: nota %.1f, %dx%d, %.2f MB (en %v)", c, r.Score, r.W, r.H, float64(r.Size)/(1<<20), time.Since(t0).Round(time.Millisecond))
		if r.Score <= 0 || r.Size > opt.TargetBytes {
			t.Errorf("%+v", r)
		}
		if r.H > 0 {
			opt.Short = min(r.W, r.H)
		}
		res, err := Reduce(ctx, ff, in, opt, nil)
		if err != nil {
			t.Fatalf("%s: %v (%s)", c, err, detail(err))
		}
		if d := math.Abs(float64(res.Size)/float64(r.Size) - 1); res.Size > opt.TargetBytes || d > 0.25 {
			t.Errorf("%s: se dijo %d y pesa %d", c, r.Size, res.Size)
		}
		os.Remove(res.Path)
	}
	if s, ok := score["hevc"]; ok && s < score["h264"] {
		t.Errorf("H.265 sale peor que H.264: %v", score)
	}
}

func TestProbarAudio(t *testing.T) {
	ff, _ := tools(t)
	ctx := context.Background()
	in := probe(t, "musica.wav")
	for _, f := range AudioFormats(ctx, ff, in) {
		opt := ReduceOptions{TargetBytes: 700 << 10, Format: f}
		r, err := TryAudio(ctx, ff, in, opt)
		if err != nil {
			t.Errorf("%s: %v", f, err)
			continue
		}
		if f == "flac" && r.Look != LookExact {
			t.Errorf("%+v", r)
		}
		if r.Size > opt.TargetBytes {
			continue
		}
		res, err := Reduce(ctx, ff, in, opt, nil)
		if err != nil {
			t.Errorf("%s: %v (%s)", f, err, detail(err))
			continue
		}
		if res.Size > opt.TargetBytes || float64(res.Size) > float64(r.Size)*1.1 {
			t.Errorf("%s: se dijo %d y pesa %d", f, r.Size, res.Size)
		}
		os.Remove(res.Path)
	}
}

func TestTrozoYFotogramas(t *testing.T) {
	ff, _ := tools(t)
	ctx := context.Background()
	in := probe(t, "grande.mp4")
	res, err := Reduce(ctx, ff, in, ReduceOptions{TargetBytes: 2 << 20, Start: 5.3, Length: 4}, nil)
	if err != nil {
		t.Fatal(err, detail(err))
	}
	defer os.Remove(res.Path)
	_, fp := tools(t)
	out, err := Probe(ctx, fp, res.Path)
	if err != nil || math.Abs(out.Duration-4) > 0.15 || res.Size > 2<<20 {
		t.Errorf("%+v %v", out, err)
	}
	if res, err := Reduce(ctx, ff, in, ReduceOptions{Quality: QualityMedium, Start: 5.3, Length: 4}, nil); err != nil {
		t.Error(err, detail(err))
	} else {
		if out, err := Probe(ctx, fp, res.Path); err != nil || math.Abs(out.Duration-4) > 0.15 {
			t.Errorf("por calidad, el trozo dura %v (%v)", out.Duration, err)
		}
		os.Remove(res.Path)
	}
	for i, b := range Strip(ctx, ff, in, 8, 120) {
		if len(b) < 100 || b[0] != 0xFF {
			t.Errorf("fotograma %d de la tira: %d bytes", i, len(b))
		}
	}
	for _, at := range []float64{-1, 0, 7.77, 1e6} {
		if b, err := Frame(ctx, ff, in, at, 640, false); err != nil || len(b) < 100 {
			t.Errorf("fotograma en %v: %d %v", at, len(b), err)
		}
	}
	// Al convertir un trozo no se cuela nada de antes del corte: ni sonido ni subtítulos.
	pista := probe(t, "pista.mkv")
	for _, id := range []string{"mkv", "mp4", "webm", "gif", "m4a", "opus", "mp3"} {
		r, err := Convert(ctx, ff, pista, id, ConvertOptions{Start: 1.3, Length: 2}, nil)
		if err != nil {
			t.Errorf("%s: %v (%s)", id, err, detail(err))
			continue
		}
		if out, err := Probe(ctx, fp, r.Path); err != nil || math.Abs(out.Duration-2) > 0.2 {
			t.Errorf("%s: el trozo dura %v (%v)", id, out.Duration, err)
		}
		if (r.Note != "") != (id == "mkv" || id == "mp4" || id == "webm") {
			t.Errorf("%s: dice %q", id, r.Note)
		}
		os.Remove(r.Path)
	}
	stop, cancel := context.WithCancel(ctx)
	cancel()
	if _, err := TryVideo(stop, ff, in, ReduceOptions{TargetBytes: 3 << 20, Codec: "h264"}); err == nil {
		t.Error("cancelado, y sigue")
	}
}
