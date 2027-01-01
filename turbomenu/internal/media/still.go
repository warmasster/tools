package media

import (
	"bytes"
	"context"
	"os"
	"strings"
)

// Stills escribe y abre WEBP y AVIF con FFmpeg a partir de píxeles en memoria: así se
// pueden probar varias calidades sin volver a leer la foto cada vez.
type Stills struct{ FFmpeg string }

// pipeOut ejecuta ffmpeg dándole los datos por la entrada y devuelve lo que saca.
func pipeOut(ctx context.Context, ffmpeg string, stdin []byte, args ...string) ([]byte, error) {
	cmd := command(ctx, ffmpeg, append([]string{"-hide_banner", "-y", "-loglevel", "error"}, args...)...)
	cmd.Stdin = bytes.NewReader(stdin)
	var out bytes.Buffer
	errBuf := &tailBuffer{max: maxStderrCaptured}
	cmd.Stdout, cmd.Stderr = &out, errBuf
	if err := start(cmd); err != nil {
		return nil, userErr("No se pudo abrir FFmpeg.", err)
	}
	err := cmd.Wait()
	if ctx.Err() != nil {
		return nil, ctx.Err()
	}
	if err != nil {
		return nil, ffmpegErr(errBuf.Bytes(), "No se pudo convertir la imagen.")
	}
	return out.Bytes(), nil
}

// tempWith deja data en un archivo temporal (vacío si solo se quiere el nombre).
func tempWith(pattern string, data []byte) (string, error) {
	f, err := os.CreateTemp("", pattern)
	if err != nil {
		return "", diskErr(err)
	}
	_, err = f.Write(data)
	if e := f.Close(); err == nil {
		err = e
	}
	if err != nil {
		os.Remove(f.Name())
		return "", diskErr(err)
	}
	return f.Name(), nil
}

// EncodeStill codifica píxeles RGBA a "webp" o "avif".
func (s Stills) EncodeStill(ctx context.Context, format string, pix []byte, w, h, q int, _, lossless, sharp bool) ([]byte, error) {
	if s.FFmpeg == "" {
		return nil, ErrNoFFmpeg
	}
	in := []string{"-f", "rawvideo", "-pix_fmt", "rgba", "-s", itoa(w) + "x" + itoa(h), "-i", "pipe:0", "-frames:v", "1"}
	if format == "webp" {
		a := append(in, "-c:v", "libwebp", "-pix_fmt", "bgra") // si todo es opaco, no guarda transparencia
		if lossless {
			a = append(a, "-lossless", "1", "-quality", "75", "-compression_level", "4")
		} else {
			preset := "photo"
			if sharp {
				preset = "text"
			}
			a = append(a, "-preset", preset, "-quality", itoa(q), "-compression_level", "4")
		}
		return pipeOut(ctx, s.FFmpeg, pix, append(a, "-f", "image2pipe", "pipe:1")...)
	}
	if format != "avif" {
		return nil, userErr("Formato de imagen no disponible.", nil)
	}
	tmp, err := tempWith("turbomenu-*.avif", nil)
	if err != nil {
		return nil, err
	}
	defer os.Remove(tmp)
	sub := "yuv420p"
	if sharp { // letras de color: el color a toda resolución
		sub = "yuv444p"
	}
	a := append(in, "-vf", "scale=out_color_matrix=bt709:out_range=full:flags=accurate_rnd+full_chroma_int,format="+sub,
		"-color_range", "pc", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "iec61966-2-1",
		"-c:v", "libaom-av1", "-still-picture", "1", "-usage", "allintra", "-cpu-used", "7", "-row-mt", "1",
		"-tiles", "2x2", "-threads", itoa(halfThreads()), "-crf", itoa(avifCRF(q)), "-f", "avif", tmp)
	if _, err := pipeOut(ctx, s.FFmpeg, pix, a...); err != nil {
		return nil, err
	}
	b, err := os.ReadFile(tmp)
	if err != nil {
		return nil, diskErr(err)
	}
	return b, nil
}

// avifCRF pasa la calidad de 1 a 100 a la escala del códec (63 = la peor).
func avifCRF(q int) int { return min(max(63-q*58/100, 4), 63) }

// DecodeStill abre una imagen y devuelve sus píxeles RGBA.
func (s Stills) DecodeStill(ctx context.Context, format string, data []byte, w, h int) ([]byte, error) {
	if s.FFmpeg == "" {
		return nil, ErrNoFFmpeg
	}
	tmp, err := tempWith("turbomenu-*."+strings.TrimPrefix(format, "."), data)
	if err != nil {
		return nil, err
	}
	defer os.Remove(tmp)
	return pipeOut(ctx, s.FFmpeg, nil, "-i", tmp, "-map", "0:v:0", "-frames:v", "1", "-s", itoa(w)+"x"+itoa(h),
		"-pix_fmt", "rgba", "-f", "rawvideo", "pipe:1")
}
