package main

// Bajar un archivo de la Release: si se corta la conexión, se vuelve a conectar y sigue
// por donde iba. Nunca se da por bueno sin comprobar el tamaño y la huella (SHA-256).

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"hash"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

// Progreso es lo que se le cuenta a la ventana de algo que está en marcha.
type Progreso struct {
	Done  int64
	Total int64
	// Fase: "" bajando, "reconecta", "espera" (a que la cierre quien la usa), "cierra" (se le
	// ha pedido que se cierre), "admin" (está abierta como administrador: solo la puede cerrar
	// quien la abrió), "copia" (guardando sus ajustes), "instala" o "quita".
	Fase string
}

type progressFunc func(Progreso)

// errMismatch: lo descargado no es lo que dice el catálogo. Pasa un momento
// mientras se publica una versión nueva (los .exe suben antes que el manifest).
var errMismatch = errors.New("Lo que ha llegado no es lo que se había publicado, así que no se ha instalado. Si está saliendo una versión nueva, prueba otra vez en un minuto.")

// errIncomplete: llegó otro tamaño del que dice el catálogo (también puede ser una
// versión nueva publicándose en ese momento).
var errIncomplete = errors.New("La descarga no ha llegado entera. Vuelve a intentarlo.")

var errSinHuella = errors.New("A este archivo le falta su huella de seguridad en la lista de GitHub: no se instala sin poder comprobarlo.")

// errCortada: se fue la conexión con la descarga empezada.
var errCortada = errors.New("Se ha cortado la conexión. Vuelve a intentarlo: sigue por donde iba.")

var errStalled = errors.New("La descarga se ha quedado parada. Mira la conexión y vuelve a intentarlo: sigue por donde iba.")

// errGone: el archivo ya no está en la Release (el catálogo leído es de hace rato
// y desde entonces se han publicado dos versiones).
var errGone = errors.New("Esa versión ya no está publicada. Pulsa «Buscar actualizaciones» y vuelve a intentarlo.")

var (
	// stallTimeout: si en este tiempo no llega ni un byte, se corta y se vuelve a conectar.
	stallTimeout = 30 * time.Second
	// esperasReconexion: lo que se espera antes de cada intento. Si entre medias llega
	// algo, se empieza a contar otra vez.
	esperasReconexion = []time.Duration{time.Second, 2 * time.Second, 5 * time.Second, 10 * time.Second, 20 * time.Second, 30 * time.Second}
)

// errOtraVez: el servidor no sigue por donde se le pide; se empieza de cero.
var errOtraVez = errors.New("se empieza de cero")

// bajada es una descarga en marcha, con lo que ya se tiene y su huella hasta ahí.
type bajada struct {
	a    Asset
	dst  string
	done int64
	h    hash.Hash
}

// download deja en dst el archivo del catálogo. Si dst ya tenía un trozo, sigue desde ahí.
// Al cancelar lo borra; si falla la conexión lo deja, para seguir la próxima vez.
func download(ctx context.Context, a Asset, dst string, onProgress progressFunc) error {
	if len(a.SHA256) != 64 {
		return errSinHuella
	}
	if err := os.MkdirAll(filepath.Dir(dst), 0o755); err != nil {
		return explica(err)
	}
	b := &bajada{a: a, dst: dst, h: sha256.New()}
	b.aprovecha()
	for fallos := 0; a.Size <= 0 || b.done < a.Size; {
		antes := b.done
		err := b.tramo(ctx, onProgress)
		if err == nil {
			break
		}
		if ctx.Err() != nil {
			os.Remove(dst)
			return context.Canceled
		}
		if errors.Is(err, errOtraVez) && antes > 0 {
			b.deCero()
			continue
		}
		if b.done > antes {
			fallos = 0
		}
		// Sin nada bajado no hay nada que continuar: se dice ya, en vez de insistir un minuto.
		if b.done == 0 || errors.Is(err, errGone) || !esDeRed(err) || fallos >= len(esperasReconexion) {
			return explica(err)
		}
		onProgress(Progreso{Done: b.done, Total: a.Size, Fase: "reconecta"})
		select {
		case <-ctx.Done():
			os.Remove(dst)
			return context.Canceled
		case <-time.After(esperasReconexion[fallos]):
		}
		fallos++
	}
	if a.Size > 0 && b.done != a.Size {
		os.Remove(dst)
		return errIncomplete
	}
	if !strings.EqualFold(hex.EncodeToString(b.h.Sum(nil)), a.SHA256) {
		os.Remove(dst)
		return errMismatch
	}
	onProgress(Progreso{Done: b.done, Total: max(a.Size, b.done)})
	return nil
}

// aprovecha mira si ya había un trozo bajado y calcula su huella.
func (b *bajada) aprovecha() {
	st, err := os.Stat(b.dst)
	if err != nil || b.a.Size <= 0 || st.Size() > b.a.Size {
		return
	}
	f, err := os.Open(b.dst)
	if err != nil {
		return
	}
	defer f.Close()
	n, err := io.Copy(b.h, f)
	if err != nil {
		b.deCero()
		return
	}
	b.done = n
	if n == b.a.Size && !strings.EqualFold(hex.EncodeToString(b.h.Sum(nil)), b.a.SHA256) {
		b.deCero() // era de otra versión
	}
}

func (b *bajada) deCero() { b.done = 0; b.h.Reset() }

// esDeRed: un fallo de la conexión (se puede reintentar), no del disco.
func esDeRed(err error) bool {
	var disco *os.PathError
	return !errors.As(err, &disco)
}

// tramo se conecta y baja hasta el final o hasta que se corte.
func (b *bajada) tramo(ctx context.Context, onProgress progressFunc) error {
	ctx, cancel := context.WithCancelCause(ctx)
	defer cancel(nil)
	idle := time.AfterFunc(stallTimeout, func() { cancel(errStalled) })
	defer idle.Stop()
	porque := func(err error) error { // si lo ha cortado el reloj, eso es lo que ha pasado
		if errors.Is(context.Cause(ctx), errStalled) {
			return errStalled
		}
		return err
	}

	req, err := httpNewRequest(ctx, b.a.remoteURL())
	if err != nil {
		return err
	}
	if b.done > 0 {
		req.Header.Set("Range", fmt.Sprintf("bytes=%d-", b.done))
	}
	resp, err := httpClient.Do(req)
	if err != nil {
		return porque(err)
	}
	defer resp.Body.Close()
	switch {
	case resp.StatusCode == http.StatusPartialContent && b.done > 0 && empiezaEn(resp.Header.Get("Content-Range")) == b.done:
	case resp.StatusCode == http.StatusPartialContent, resp.StatusCode == http.StatusRequestedRangeNotSatisfiable:
		return errOtraVez
	case resp.StatusCode == http.StatusOK:
		b.deCero()
	case resp.StatusCode == http.StatusNotFound && b.a.pinned():
		return errGone
	default:
		return errServidor(resp.StatusCode)
	}
	total := b.a.Size
	if total <= 0 {
		total = resp.ContentLength
	}

	modo := os.O_CREATE | os.O_WRONLY | os.O_TRUNC
	if b.done > 0 {
		modo = os.O_WRONLY | os.O_APPEND
	}
	f, err := os.OpenFile(b.dst, modo, 0o644)
	if err != nil {
		return err
	}
	buf := make([]byte, 256<<10)
	var ultimo time.Time
	for {
		n, rerr := resp.Body.Read(buf)
		if n > 0 {
			idle.Reset(stallTimeout)
			if _, err := f.Write(buf[:n]); err != nil {
				f.Close()
				os.Remove(b.dst) // no se sabe hasta dónde se ha escrito
				b.deCero()
				return err
			}
			b.h.Write(buf[:n])
			b.done += int64(n)
			if time.Since(ultimo) > 80*time.Millisecond {
				onProgress(Progreso{Done: b.done, Total: total})
				ultimo = time.Now()
			}
		}
		if rerr == io.EOF {
			return f.Close()
		}
		if rerr != nil {
			f.Close()
			return porque(errCortada)
		}
	}
}

// empiezaEn saca de «bytes 1000-1999/2000» el 1000 (-1 si no se entiende).
func empiezaEn(rango string) int64 {
	s, _, ok := strings.Cut(strings.TrimPrefix(rango, "bytes "), "-")
	n, err := strconv.ParseInt(s, 10, 64)
	if !ok || err != nil {
		return -1
	}
	return n
}

// errServidor: GitHub contesta, pero no con el archivo.
func errServidor(codigo int) error {
	switch {
	case codigo == http.StatusForbidden || codigo == http.StatusTooManyRequests:
		return errors.New("GitHub ha dicho que esperes un poco (demasiadas peticiones). Prueba dentro de unos minutos.")
	case codigo >= 500:
		return fmt.Errorf("GitHub no funciona bien ahora mismo (error %d). Prueba dentro de un rato.", codigo)
	}
	return fmt.Errorf("GitHub no ha dado el archivo (error %d). Prueba dentro de un rato.", codigo)
}

// yaEsta dice si en path está exactamente el archivo del catálogo.
func yaEsta(path string, a Asset) bool {
	st, err := os.Stat(path)
	if err != nil || a.Size <= 0 || st.Size() != a.Size {
		return false
	}
	f, err := os.Open(path)
	if err != nil {
		return false
	}
	defer f.Close()
	h := sha256.New()
	if _, err := io.Copy(h, f); err != nil {
		return false
	}
	return strings.EqualFold(hex.EncodeToString(h.Sum(nil)), a.SHA256)
}
