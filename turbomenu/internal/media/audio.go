package media

import (
	"context"
	"math"
	"os"
)

// KeepAudio es el formato en que se queda un audio si no se cambia: el suyo cuando ya
// pierde calidad y se puede volver a escribir, y M4A para lo demás.
func KeepAudio(in *Info) string {
	switch in.AudioCodec {
	case "mp3":
		return "mp3"
	case "opus":
		return "opus"
	}
	return "m4a"
}

// LosslessAudio dice si el original guarda el sonido entero (WAV, FLAC, ALAC…).
func LosslessAudio(in *Info) bool {
	switch c := in.AudioCodec; c {
	case "flac", "alac", "ape", "wavpack", "tta":
		return true
	default:
		return len(c) > 4 && c[:4] == "pcm_"
	}
}

// audioJob es cómo recodificar un audio.
type audioJob struct {
	format string
	bps    int64
	mono   bool
	rate   int // 0 = la suya
}

// Kilobits por segundo a partir de los que cada formato suena igual que el original
// (estéreo) y lo máximo que tiene sentido darle.
var (
	clearBps = map[string]float64{"opus": 128_000, "m4a": 192_000, "mp3": 224_000}
	topBps   = map[string]int64{"opus": 192_000, "m4a": 256_000, "mp3": 320_000}
	lowBps   = map[string]int64{"opus": 12_000, "m4a": 24_000, "mp3": 16_000}
	monoBps  = map[string]int64{"opus": 36_000, "m4a": 56_000, "mp3": 72_000}
)

// clearFor es lo mismo para el códec con el que viene el original.
func clearFor(codec string) float64 {
	switch codec {
	case "opus":
		return 128_000
	case "vorbis":
		return 160_000
	case "mp3":
		return 224_000
	}
	return 192_000
}

// planAudio decide los kbps (y si hace falta pasar a un canal) para Reduce.
func planAudio(in *Info, opt ReduceOptions, factor float64) (audioJob, error) {
	j := audioJob{format: opt.Format}
	if clearBps[j.format] == 0 {
		j.format = KeepAudio(in)
	}
	low := lowBps[j.format]
	if opt.TargetBytes > 0 {
		j.bps = int64((float64(opt.TargetBytes)*0.97 - 8<<10) * 8 / in.Duration * factor)
		if j.bps < low {
			return j, userErr("No cabe: el audio es demasiado largo para ese peso. Prueba con un peso mayor.", nil)
		}
		j.bps = min(j.bps, topBps[j.format])
	} else {
		j.bps = audioQualityBps(opt.Quality)
	}
	// Recodificar por encima del original solo engorda: se baja un escalón. Si se pasa a
	// un formato más listo, le basta con bastante menos.
	if in.AudioBitrate > 0 && !LosslessAudio(in) {
		same := float64(in.AudioBitrate) * 0.9 * clearBps[j.format] / clearFor(in.AudioCodec)
		if top := min(same, float64(in.AudioBitrate)*0.9); float64(j.bps) > top {
			if opt.TargetBytes <= 0 {
				top = min(same, float64(in.AudioBitrate)*0.75)
			}
			j.bps = max(int64(top), low)
		}
	}
	// Con pocos kbps, un solo canal suena mejor que dos a medias.
	if j.bps < monoBps[j.format] && in.Channels != 1 {
		j.mono = true
	}
	if j.format != "opus" && j.bps <= 40_000 && (in.SampleRate == 0 || in.SampleRate > 24_000) {
		j.rate = 24_000
	}
	if j.format == "mp3" {
		j.bps = snapMP3(j.bps)
	}
	return j, nil
}

func (j audioJob) args(in *Info, tmp string) []string {
	a := append(in.input(), "-map", "0:"+itoa(firstStream(in, "audio")), "-vn", "-sn", "-dn")
	switch {
	case j.mono:
		a = append(a, "-ac", "1")
	case in.Channels > 2:
		a = append(a, "-ac", "2")
	}
	if j.rate > 0 {
		a = append(a, "-ar", itoa(j.rate))
	}
	switch j.format {
	case "mp3":
		return append(a, "-c:a", "libmp3lame", "-b:a", kbps(j.bps), "-id3v2_version", "3", "-f", "mp3", tmp)
	case "opus":
		return append(a, "-c:a", "libopus", "-b:a", kbps(j.bps), "-vbr", "on", "-f", "opus", tmp)
	case "flac":
		return append(a, "-c:a", "flac", "-compression_level", "8", "-f", "flac", tmp)
	}
	return append(a, "-c:a", "aac", "-b:a", kbps(j.bps), "-movflags", "+faststart", "-f", "ipod", tmp)
}

func reduceAudio(ctx context.Context, ffmpeg string, in *Info, opt ReduceOptions, out string, rep *reporter) (*Result, error) {
	tmp := tempFor(out)
	defer os.Remove(tmp)
	done := func(size int64, enc, note string) (*Result, error) {
		p, err := finalize(tmp, out)
		if err != nil {
			return nil, err
		}
		return &Result{Path: p, Size: size, Encoder: enc, Note: note}, nil
	}
	if opt.Format == "flac" {
		rep.phase(0, 1, "Reduciendo")
		if err := runFF(ctx, ffmpeg, audioJob{format: "flac"}.args(plain(in), tmp), in.Duration, rep, "No se pudo procesar el audio."); err != nil {
			return nil, err
		}
		sz := fileSize(tmp)
		if opt.TargetBytes > 0 && sz > opt.TargetBytes {
			return nil, userErr("Sin perder calidad no cabe en ese peso. Elige otro formato.", nil)
		}
		if sz >= fileSize(in.Path) {
			return nil, ErrNotSmaller
		}
		return done(sz, "flac", "")
	}
	if opt.TargetBytes > 0 && in.length == 0 && in.Size <= opt.TargetBytes && in.Container == opt.Format {
		if err := copyFile(ctx, in.Path, tmp); err != nil {
			return nil, err
		}
		return done(in.Size, "copia", "Ya pesaba menos de lo pedido: se ha copiado sin perder calidad.")
	}
	factor := 1.0
	for attempt := 0; attempt < 3; attempt++ {
		j, err := planAudio(in, opt, factor)
		if err != nil {
			return nil, err
		}
		stage := "Reduciendo"
		if attempt > 0 {
			stage = "Ajustando para que quepa"
		}
		rep.phase(0, 1, stage)
		if err := runFF(ctx, ffmpeg, j.args(in, tmp), in.Duration, rep, "No se pudo procesar el audio."); err != nil {
			return nil, err
		}
		sz := fileSize(tmp)
		if opt.TargetBytes <= 0 {
			if sz >= fileSize(in.Path) {
				return nil, ErrNotSmaller
			}
		} else if sz > opt.TargetBytes {
			factor *= math.Min(float64(opt.TargetBytes)*0.95/float64(sz), 0.95)
			continue
		}
		return done(sz, j.format, "")
	}
	return nil, userErr("No se ha conseguido que quepa en ese peso. Prueba con un peso mayor.", nil)
}

// plain evita bajar a dos canales cuando no se quiere perder nada.
func plain(in *Info) *Info {
	c := *in
	c.Channels = 2
	return &c
}
