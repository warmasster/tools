package media

import (
	"context"
	"fmt"
	"math"
	"strconv"
	"strings"
)

// vplan es cómo recodificar el vídeo.
type vplan struct {
	codec   string  // "" o "h264", "hevc", "av1"
	w, h    int     // 0 = sin cambiar
	fps     float64 // 0 = sin cambiar
	crf     int     // calidad constante (escala x264) si bitrate == 0
	bitrate int64   // bits/s para modo peso objetivo
}

// h264Args devuelve las opciones del codificador H.264 elegido.
func h264Args(enc string, p vplan) []string {
	if p.bitrate > 0 && enc != "libx264" {
		// Los codificadores por hardware tienden a pasarse un poco del bitrate.
		p.bitrate = p.bitrate * 96 / 100
	}
	b := strconv.FormatInt(p.bitrate, 10)
	maxr := func(f float64) string { return strconv.FormatInt(int64(float64(p.bitrate)*f), 10) }
	switch enc {
	case "h264_nvenc":
		a := []string{"-c:v", "h264_nvenc", "-preset", "p5", "-tune", "hq", "-profile:v", "high",
			"-spatial-aq", "1", "-rc-lookahead", "20", "-bf", "3", "-b_ref_mode", "middle"}
		if p.bitrate > 0 {
			return append(a, "-rc", "vbr", "-multipass", "qres", "-b:v", b, "-maxrate", maxr(1.5), "-bufsize", maxr(2))
		}
		return append(a, "-rc", "vbr", "-cq", strconv.Itoa(p.crf+1), "-b:v", "0")
	case "h264_qsv":
		a := []string{"-c:v", "h264_qsv", "-preset", "medium", "-profile:v", "high"}
		if p.bitrate > 0 {
			return append(a, "-b:v", b, "-maxrate", maxr(1.5), "-bufsize", maxr(2))
		}
		return append(a, "-global_quality", strconv.Itoa(p.crf))
	case "h264_amf":
		a := []string{"-c:v", "h264_amf", "-quality", "balanced", "-profile:v", "high"}
		if p.bitrate > 0 {
			return append(a, "-rc", "vbr_peak", "-b:v", b, "-maxrate", maxr(1.5), "-bufsize", maxr(2))
		}
		q := strconv.Itoa(p.crf)
		return append(a, "-rc", "cqp", "-qp_i", q, "-qp_p", q, "-qp_b", q)
	}
	a := []string{"-c:v", "libx264", "-preset", "faster", "-profile:v", "high"}
	if p.bitrate > 0 {
		return append(a, "-b:v", b, "-maxrate", maxr(2), "-bufsize", maxr(4))
	}
	return append(a, "-crf", strconv.Itoa(p.crf))
}

// encArgs devuelve las opciones de cualquiera de los codificadores.
func encArgs(enc string, p vplan) []string {
	if strings.HasPrefix(enc, "h264") || enc == "libx264" {
		return h264Args(enc, p)
	}
	hw := !strings.HasPrefix(enc, "lib")
	if p.bitrate > 0 && hw {
		p.bitrate = p.bitrate * 96 / 100
	}
	b := strconv.FormatInt(p.bitrate, 10)
	maxr := func(f float64) string { return strconv.FormatInt(int64(float64(p.bitrate)*f), 10) }
	hevc := strings.Contains(enc, "hevc") || enc == "libx265"
	// Misma calidad que el número de x264, en la escala de cada uno.
	crf := p.crf + 3
	if !hevc {
		crf = p.crf + 9
	}
	a := []string{"-c:v", enc}
	switch {
	case strings.HasSuffix(enc, "_nvenc"):
		a = append(a, "-preset", "p5", "-tune", "hq", "-spatial-aq", "1", "-rc-lookahead", "20", "-rc", "vbr")
		if p.bitrate > 0 {
			a = append(a, "-multipass", "qres", "-b:v", b, "-maxrate", maxr(1.5), "-bufsize", maxr(2))
		} else {
			a = append(a, "-cq", strconv.Itoa(crf), "-b:v", "0")
		}
	case strings.HasSuffix(enc, "_qsv"):
		a = append(a, "-preset", "medium")
		if p.bitrate > 0 {
			a = append(a, "-b:v", b, "-maxrate", maxr(1.5), "-bufsize", maxr(2))
		} else {
			a = append(a, "-global_quality", strconv.Itoa(crf))
		}
	case strings.HasSuffix(enc, "_amf"):
		a = append(a, "-quality", "balanced")
		if p.bitrate > 0 {
			a = append(a, "-rc", "vbr_peak", "-b:v", b, "-maxrate", maxr(1.5), "-bufsize", maxr(2))
		} else {
			q := strconv.Itoa(crf)
			a = append(a, "-rc", "cqp", "-qp_i", q, "-qp_p", q)
		}
	case enc == "libx265":
		a = append(a, "-preset", "fast", "-x265-params", "log-level=error")
		if p.bitrate > 0 {
			a = append(a, "-b:v", b, "-maxrate", maxr(2), "-bufsize", maxr(4))
		} else {
			a = append(a, "-crf", strconv.Itoa(crf))
		}
	default: // libsvtav1
		a = append(a, "-preset", "8")
		if p.bitrate > 0 {
			a = append(a, "-b:v", b)
		} else {
			a = append(a, "-crf", strconv.Itoa(crf))
		}
	}
	if hevc {
		a = append(a, "-tag:v", "hvc1") // la etiqueta que entienden los móviles de Apple
	}
	return a
}

// softEncoder es el que hace el trabajo cuando no hay por hardware.
func softEncoder(codec string) string {
	switch codec {
	case "hevc":
		return "libx265"
	case "av1":
		return "libsvtav1"
	}
	return "libx264"
}

// videoFilter monta el filtro: escalar, limitar fps, pasar HDR a SDR y dejar
// el formato de píxel compatible (4:2:0 de 8 bits).
func videoFilter(in *Info, p vplan, pix string) string {
	var f []string
	// Primero los fps: así se escalan menos fotogramas.
	if p.fps > 0 && in.FPS > p.fps+0.5 {
		f = append(f, "fps="+strconv.FormatFloat(p.fps, 'f', -1, 64))
	}
	w, h := p.w, p.h
	if w == 0 || h == 0 {
		w, h = in.Width, in.Height
	}
	if w > 0 && h > 0 {
		w, h = even(w), even(h)
		if w != in.Width || h != in.Height {
			f = append(f, fmt.Sprintf("scale=%d:%d:flags=bicubic", w, h))
		}
	} else {
		f = append(f, "scale=trunc(iw/2)*2:trunc(ih/2)*2")
	}
	if in.HDR {
		f = append(f, "zscale=t=linear:npl=100", "format=gbrpf32le", "zscale=p=bt709",
			"tonemap=tonemap=hable:desat=0", "zscale=t=bt709:m=bt709:r=tv")
	}
	f = append(f, "format="+pix)
	return strings.Join(f, ",")
}

func pixFor(enc string) string {
	if strings.HasSuffix(enc, "_qsv") {
		return "nv12"
	}
	return "yuv420p"
}

func even(n int) int {
	if n < 2 {
		return 2
	}
	return n &^ 1
}

// fitShort escala (w,h) para que el lado corto no pase de short.
func fitShort(w, h, short int) (int, int) {
	s := min(w, h)
	if short <= 0 || s <= short || s == 0 {
		return w, h
	}
	f := float64(short) / float64(s)
	return even(int(math.Round(float64(w) * f))), even(int(math.Round(float64(h) * f)))
}

// fitLong escala (w,h) para que el lado largo no pase de long.
func fitLong(w, h, long int) (int, int) {
	l := max(w, h)
	if long <= 0 || l <= long || l == 0 {
		return w, h
	}
	f := float64(long) / float64(l)
	return max(int(math.Round(float64(w)*f)), 1), max(int(math.Round(float64(h)*f)), 1)
}

func firstStream(in *Info, typ string) int {
	for _, s := range in.Streams {
		if s.Type == typ && !s.AttachedPic {
			return s.Index
		}
	}
	return -1
}

func streamsOf(in *Info, typ string) []Stream {
	var out []Stream
	for _, s := range in.Streams {
		if s.Type == typ && !s.AttachedPic {
			out = append(out, s)
		}
	}
	return out
}

// encodeH264 ejecuta una codificación de vídeo con el codificador por
// hardware si lo hay; si falla (y no se ha cancelado), repite con x264, y si
// x264 sí funciona se deja de usar el hardware. build recibe el codificador y
// devuelve los argumentos completos.
func encodeH264(ctx context.Context, ffmpeg string, dur float64, rep *reporter,
	build func(enc string) []string) (string, error) {
	return encodeVideo(ctx, ffmpeg, "h264", dur, rep, build)
}

func encodeVideo(ctx context.Context, ffmpeg, codec string, dur float64, rep *reporter,
	build func(enc string) []string) (string, error) {
	enc, soft := hardwareFor(ctx, ffmpeg, codec), softEncoder(codec)
	if enc != "" {
		err := runFF(ctx, ffmpeg, build(enc), dur, rep, "No se pudo procesar el vídeo.")
		if err == nil || IsCanceled(err) {
			return enc, err
		}
		if rep != nil {
			rep.phase(rep.base, rep.span, rep.stage)
		}
		if err := runFF(ctx, ffmpeg, build(soft), dur, rep, "No se pudo procesar el vídeo."); err != nil {
			return soft, err
		}
		forgetHardware(ffmpeg, codec)
		return soft, nil
	}
	return soft, runFF(ctx, ffmpeg, build(soft), dur, rep, "No se pudo procesar el vídeo.")
}

func kbps(b int64) string { return strconv.FormatInt(b/1000, 10) + "k" }
