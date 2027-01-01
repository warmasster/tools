package ocr

import (
	"bytes"
	"encoding/base64"
	"image"
	"image/color"
	"image/png"
	"sync"
)

// numero es la palabra «Número» escrita con una letra normal, de altoCopia puntos de alto.
// Va aquí dentro, y no en un archivo aparte, para que el paquete se pueda copiar sin más.
var numero = sync.OnceValue(func() *image.Gray {
	b, _ := base64.StdEncoding.DecodeString(numeroPNG)
	img, err := png.Decode(bytes.NewReader(b))
	if err != nil {
		return image.NewGray(image.Rect(0, 0, 1, 1))
	}
	g := image.NewGray(img.Bounds())
	for y := g.Rect.Min.Y; y < g.Rect.Max.Y; y++ {
		for x := g.Rect.Min.X; x < g.Rect.Max.X; x++ {
			g.SetGray(x, y, color.GrayModel.Convert(img.At(x, y)).(color.Gray))
		}
	}
	return g
})

const numeroPNG = "" +
	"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" +
	"h/+w8oafbANvAexQAAAABJRU5ErkJggg=="
