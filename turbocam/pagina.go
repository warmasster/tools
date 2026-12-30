package main

// La página del móvil, en un solo documento: la letra, los estilos y el código van
// dentro y comprimidos. Pedir cada archivo aparte cuesta un viaje de ida y vuelta (o
// varios, con el saludo del certificado), y con datos móviles se nota al entrar. Los
// archivos sueltos se siguen sirviendo: los usan las páginas guardadas de antes.

import (
	"bytes"
	"compress/gzip"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"net/http"
	"regexp"
	"strings"
	"sync"
)

// webFile es un archivo listo para mandar.
type webFile struct {
	ct    string
	body  []byte
	gz    []byte // comprimido (nil si no compensa)
	etag  string
	cache string
}

func newWebFile(ct, cache string, body []byte) *webFile {
	sum := sha256.Sum256(body)
	f := &webFile{ct: ct, body: body, cache: cache, etag: `"` + hex.EncodeToString(sum[:8]) + `"`}
	if !strings.HasPrefix(ct, "font/") && !strings.HasPrefix(ct, "image/png") {
		var b bytes.Buffer
		z, _ := gzip.NewWriterLevel(&b, gzip.BestCompression)
		z.Write(body)
		z.Close()
		if b.Len() < len(body) {
			f.gz = b.Bytes()
		}
	}
	return f
}

func (f *webFile) serve(w http.ResponseWriter, r *http.Request) {
	h := w.Header()
	h.Set("Content-Type", f.ct)
	h.Set("Cache-Control", f.cache)
	h.Set("ETag", f.etag)
	h.Set("Vary", "Accept-Encoding")
	if strings.Contains(r.Header.Get("If-None-Match"), f.etag) {
		w.WriteHeader(http.StatusNotModified)
		return
	}
	if f.gz != nil && strings.Contains(r.Header.Get("Accept-Encoding"), "gzip") {
		h.Set("Content-Encoding", "gzip")
		w.Write(f.gz)
		return
	}
	w.Write(f.body)
}

var (
	reCSS = regexp.MustCompile(`<link rel="stylesheet" href="([a-z.]+)">`)
	reJS  = regexp.MustCompile(`<script src="([a-z.]+)"></script>`)
)

// phonePage arma el documento y su política de seguridad. Lo que va dentro se permite
// por su huella: cualquier otro código metido en la página no se ejecuta.
var phonePage = sync.OnceValues(func() (*webFile, string) {
	read := func(name string) string {
		b, _ := webFS.ReadFile("web/" + name)
		// El navegador calcula la huella con los finales de línea ya normalizados.
		return strings.ReplaceAll(string(b), "\r\n", "\n")
	}
	var styles, scripts []string
	inline := func(re *regexp.Regexp, tag string, hashes *[]string) func(string) string {
		return func(m string) string {
			src := read(re.FindStringSubmatch(m)[1])
			sum := sha256.Sum256([]byte(src))
			*hashes = append(*hashes, "'sha256-"+base64.StdEncoding.EncodeToString(sum[:])+"'")
			return "<" + tag + ">" + src + "</" + tag + ">"
		}
	}
	doc := read("phone.html")
	doc = reCSS.ReplaceAllStringFunc(doc, inline(reCSS, "style", &styles))
	doc = reJS.ReplaceAllStringFunc(doc, inline(reJS, "script", &scripts))
	csp := "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob: mediastream:; " +
		"connect-src 'self'; style-src 'self' " + strings.Join(styles, " ") + "; script-src 'self' " + strings.Join(scripts, " ") +
		"; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"
	return newWebFile("text/html; charset=utf-8", "no-cache", []byte(doc)), csp
})

// phoneFiles: los archivos de la página y su tipo. Se fija a mano: en algunos Windows
// el registro dice que .js es texto, y el navegador no ejecuta así un worker.
var phoneFiles = map[string]string{
	"phone.js":     "text/javascript; charset=utf-8",
	"paint.js":     "text/javascript; charset=utf-8",
	"encoder.js":   "text/javascript; charset=utf-8",
	"sw.js":        "text/javascript; charset=utf-8",
	"phone.css":    "text/css; charset=utf-8",
	"tinta.css":    "text/css; charset=utf-8",
	"hanken.woff2": "font/woff2",
	"logo.svg":     "image/svg+xml",
	"icon-192.png": "image/png",
	"icon-512.png": "image/png",
}

var phoneAssets = sync.OnceValue(func() map[string]*webFile {
	out := map[string]*webFile{}
	for name, ct := range phoneFiles {
		b, err := webFS.ReadFile("web/" + name)
		if err != nil {
			continue
		}
		cache := "no-cache"
		if strings.HasPrefix(ct, "font/") || strings.HasPrefix(ct, "image/") {
			cache = "max-age=604800" // no cambian casi nunca
		}
		out[name] = newWebFile(ct, cache, b)
	}
	return out
})

func (s *Server) handlePage(w http.ResponseWriter, r *http.Request) {
	page, csp := phonePage()
	w.Header().Set("Content-Security-Policy", csp)
	page.serve(w, r)
}

func (s *Server) handleAsset(w http.ResponseWriter, r *http.Request) {
	name := r.PathValue("file")
	if name == "manifest.webmanifest" {
		s.handleManifest(w, r)
		return
	}
	f := phoneAssets()[name]
	if f == nil {
		notFound(w)
		return
	}
	f.serve(w, r)
}
