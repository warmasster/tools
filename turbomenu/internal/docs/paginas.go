package docs

import (
	"context"
	"errors"
	"fmt"
	"image"
	"image/draw"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

// Páginas de una foto o de un PDF como imagen, para leer lo que pone en ellas.

// Páginas a 200 puntos por pulgada: la letra de un folio se lee de sobra y no pesa de más.
const (
	lecturaDPI = 200
	lecturaMax = 4000 // píxeles del lado largo
)

// EachPage abre cada página (una foto es una sola) y se la da a fn, en orden. Nada se escribe
// junto al original. Si fn da un error, se para y lo devuelve.
func EachPage(ctx context.Context, path string, fn func(page, pages int, img *image.RGBA) error) error {
	if ctx == nil {
		ctx = context.Background()
	}
	if lowerExt(path) != "pdf" {
		d, err := loadImage(ctx, path)
		if err != nil {
			return err
		}
		n := max(1, len(d.sheets))
		if err := fn(1, n, toRGBA(d.img)); err != nil {
			return err
		}
		for i := 1; i < n; i++ { // un TIFF escaneado puede traer varias hojas
			img, err := d.sheet(ctx, i)
			if err == nil {
				err = fn(i+1, n, toRGBA(img))
			}
			if err != nil {
				return err
			}
		}
		return nil
	}
	dir, err := os.MkdirTemp("", "TurboMENU-leer-*")
	if err != nil {
		return uerr(err, "No hay sitio para abrir el PDF")
	}
	defer os.RemoveAll(dir)
	cctx, cancel := context.WithCancel(ctx)
	defer cancel()
	var sb strings.Builder
	sb.WriteString(psWinRT)
	sb.WriteString("$in = " + psQuote(path) + "\n")
	fmt.Fprintf(&sb, "$dpi = %d\n$maxpx = %d\n$digits = 1\n$jpg = $false\n$single = ''\n", lecturaDPI, lecturaMax)
	sb.WriteString("$dir = " + psQuote(dir) + "\n$base = 'p'\n$ext = '.png'\n")
	sb.WriteString(psRenderPDF)
	pages := 1
	var failed error
	err = runPS(cctx, sb.String(), func(line string) {
		if n, err := strconv.Atoi(strings.TrimPrefix(line, "PAGES ")); err == nil && n > 0 {
			pages = n
			return
		}
		n, err := strconv.Atoi(strings.TrimPrefix(line, "PAGE "))
		if err != nil || failed != nil || cctx.Err() != nil {
			return
		}
		p := filepath.Join(dir, fmt.Sprintf("p - página %d.png", n))
		d, err := decodeFile(cctx, p)
		os.Remove(p)
		if err == nil {
			err = fn(n, pages, toRGBA(d.img))
		}
		if err != nil {
			failed = err
			cancel()
		}
	})
	switch {
	case ctx.Err() != nil:
		return ErrCanceled
	case failed != nil:
		return failed
	case err != nil:
		return renderErr(err, "No se ha podido abrir el PDF")
	}
	return nil
}

// renderErr traduce lo que dice el motor de PDF de Windows.
func renderErr(err error, otro string) error {
	if errors.Is(err, ErrCanceled) {
		return err
	}
	msg := psMessage(err)
	switch {
	case strings.Contains(msg, "password"):
		return uerr(err, "El PDF está protegido con contraseña")
	case strings.HasPrefix(msg, "open"):
		return uerr(err, "Windows no puede abrir este PDF (¿está dañado?)")
	}
	return uerr(err, "%s", otro)
}

// toRGBA pone la imagen sobre blanco, en color y desde la esquina.
func toRGBA(img image.Image) *image.RGBA {
	b := img.Bounds()
	out := image.NewRGBA(image.Rect(0, 0, b.Dx(), b.Dy()))
	draw.Draw(out, out.Bounds(), image.White, image.Point{}, draw.Src)
	draw.Draw(out, out.Bounds(), img, b.Min, draw.Over)
	return out
}
