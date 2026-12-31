package main

import (
	"context"
	"image"
	"sync"
	"sync/atomic"
	"time"
)

// jpegHub reparte el último JPEG a quien lo esté mirando (vistas previas de la
// ventana). Nadie espera a nadie: quien llega tarde se salta fotogramas.
type jpegHub struct {
	mu    sync.Mutex
	data  []byte
	seq   uint64
	ready chan struct{} // se cierra al publicar
	subs  atomic.Int32
}

func newJPEGHub() *jpegHub { return &jpegHub{ready: make(chan struct{})} }

func (h *jpegHub) publish(b []byte) {
	if len(b) == 0 {
		return
	}
	h.mu.Lock()
	h.data = b
	h.seq++
	close(h.ready)
	h.ready = make(chan struct{})
	h.mu.Unlock()
}

// watching dice si alguien está mirando (para no codificar en balde).
func (h *jpegHub) watching() bool { return h.subs.Load() > 0 }

func (h *jpegHub) latest() []byte {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.data
}

// pace deja pasar como mucho un fotograma cada gap. No vale mirar si ha pasado gap desde el
// último: a 30 por segundo dos fotogramas son 66,6 ms, y con un tope de 66,7 se tiraba el
// segundo casi siempre y se veía a tirones, a 10 por segundo.
type pace struct{ next time.Time }

func (p *pace) ok(now time.Time, gap time.Duration) bool {
	if now.Before(p.next.Add(-gap / 4)) {
		return false
	}
	if p.next = p.next.Add(gap); p.next.Before(now) {
		p.next = now.Add(gap)
	}
	return true
}

// rawHub reparte la imagen que sale por la cámara a la ventana, sin comprimir (NV12). Se
// guarda solo la última: quien llega tarde se salta fotogramas.
type rawHub struct {
	mu    sync.Mutex
	buf   []byte
	w, h  int
	seq   uint64
	ready chan struct{}
	subs  atomic.Int32
}

func newRawHub() *rawHub { return &rawHub{ready: make(chan struct{})} }

func (h *rawHub) watching() bool { return h.subs.Load() > 0 }

func (h *rawHub) publish(m *image.YCbCr) {
	w, ht := m.Rect.Dx(), m.Rect.Dy()
	h.mu.Lock()
	defer h.mu.Unlock()
	if n := w * ht * 3 / 2; cap(h.buf) < n {
		h.buf = make([]byte, n)
	} else {
		h.buf = h.buf[:n]
	}
	writeNV12(h.buf, m)
	h.w, h.h = w, ht
	h.seq++
	close(h.ready)
	h.ready = make(chan struct{})
}

// next espera una imagen posterior a last y la copia en dst, detrás de su cabecera de 8
// bytes (ancho y alto).
func (h *rawHub) next(ctx context.Context, last uint64, dst []byte) ([]byte, uint64, bool) {
	for {
		h.mu.Lock()
		if h.seq != last && len(h.buf) > 0 {
			dst = append(dst[:0], byte(h.w), byte(h.w>>8), 0, 0, byte(h.h), byte(h.h>>8), 0, 0)
			dst = append(dst, h.buf...)
			s := h.seq
			h.mu.Unlock()
			return dst, s, true
		}
		ready := h.ready
		h.mu.Unlock()
		select {
		case <-ready:
		case <-ctx.Done():
			return dst, last, false
		}
	}
}

// next espera un fotograma posterior a last.
func (h *jpegHub) next(ctx context.Context, last uint64) ([]byte, uint64, bool) {
	for {
		h.mu.Lock()
		if h.seq != last && h.data != nil {
			d, s := h.data, h.seq
			h.mu.Unlock()
			return d, s, true
		}
		ready := h.ready
		h.mu.Unlock()
		select {
		case <-ready:
		case <-ctx.Done():
			return nil, last, false
		}
	}
}
