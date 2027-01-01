package main

import (
	"hash/fnv"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"turbogames/internal/steam"
)

// imageServer sirve a la interfaz las fotos de perfil y las imágenes de los
// juegos. Primero mira lo que Steam ya tiene en su caché; si no está, lo baja
// de los servidores de imágenes de Steam una vez y lo guarda en
// %APPDATA%\TurboGAMES\cache\img.
//
//	/img/avatar/<steamid64>
//	/img/app/<appid>/<cover|header|hero|logo|icon>
type imageServer struct {
	app    *App
	dir    string
	client *http.Client
	sem    chan struct{}

	mu       sync.Mutex
	missing  map[string]time.Time // lo que no hay, y hasta cuándo no se vuelve a pedir
	inflight map[string]*sync.WaitGroup
}

func newImageServer(a *App) *imageServer {
	return &imageServer{
		app: a,
		dir: filepath.Join(dataDir(), "cache", "img"),
		client: &http.Client{Timeout: 15 * time.Second,
			// Solo los servidores de imágenes de Steam, siempre por https.
			CheckRedirect: func(req *http.Request, via []*http.Request) error {
				if len(via) >= 5 || req.URL.Scheme != "https" || !strings.HasSuffix(req.URL.Hostname(), ".steamstatic.com") {
					return http.ErrUseLastResponse
				}
				return nil
			}},
		sem:      make(chan struct{}, 6),
		missing:  map[string]time.Time{},
		inflight: map[string]*sync.WaitGroup{},
	}
}

var imgKinds = map[string]bool{"cover": true, "header": true, "hero": true, "logo": true, "icon": true}

func (s *imageServer) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	parts := strings.Split(strings.Trim(r.URL.Path, "/"), "/")
	if len(parts) < 3 || parts[0] != "img" {
		http.NotFound(w, r)
		return
	}
	in := s.app.steam()
	switch {
	case parts[1] == "avatar" && len(parts) == 3:
		if in == nil || steam.AccountID(parts[2]) == 0 {
			http.NotFound(w, r)
			return
		}
		serveFile(w, r, in.AvatarPath(parts[2]), "max-age=300")
	case parts[1] == "app" && len(parts) == 4 && imgKinds[parts[3]]:
		id, err := strconv.ParseUint(parts[2], 10, 32)
		if err != nil || id == 0 {
			http.NotFound(w, r)
			return
		}
		p := s.find(in, uint32(id), parts[3])
		if p == "" {
			w.Header().Set("Cache-Control", "no-store") // aquí ya se recuerda lo que no hay
			http.NotFound(w, r)
			return
		}
		serveFile(w, r, p, "max-age=86400")
	case parts[1] == "mod" && len(parts) == 3:
		id, err := strconv.ParseUint(parts[2], 10, 64)
		if err != nil || id == 0 {
			http.NotFound(w, r)
			return
		}
		p := s.findMod(id)
		if p == "" {
			w.Header().Set("Cache-Control", "no-store")
			http.NotFound(w, r)
			return
		}
		serveFile(w, r, p, "max-age=86400")
	default:
		http.NotFound(w, r)
	}
}

func serveFile(w http.ResponseWriter, r *http.Request, p, cache string) {
	f, err := os.Open(p)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer f.Close()
	switch strings.ToLower(filepath.Ext(p)) {
	case ".png":
		w.Header().Set("Content-Type", "image/png")
	case ".jpg", ".jpeg":
		w.Header().Set("Content-Type", "image/jpeg")
	case ".webp":
		w.Header().Set("Content-Type", "image/webp")
	case ".gif":
		w.Header().Set("Content-Type", "image/gif")
	}
	w.Header().Set("Cache-Control", cache)
	io.Copy(w, f)
}

// find devuelve la ruta local de la imagen, bajándola si hace falta.
func (s *imageServer) find(in *steam.Install, appid uint32, kind string) string {
	var meta steam.AppMeta
	if in != nil {
		meta = in.AppInfo()[appid]
		if p := in.LocalImage(appid, kind, meta); p != "" {
			return p
		}
	}
	key := strconv.FormatUint(uint64(appid), 10) + "_" + kind
	for _, ext := range []string{".jpg", ".png"} {
		p := filepath.Join(s.dir, key+ext)
		if fi, err := os.Stat(p); err == nil && fi.Size() > 0 {
			return p
		}
	}

	s.mu.Lock()
	if t, ok := s.missing[key]; ok && time.Now().Before(t) {
		s.mu.Unlock()
		return ""
	}
	if wg, ok := s.inflight[key]; ok {
		s.mu.Unlock()
		wg.Wait()
		return s.cached(key)
	}
	wg := &sync.WaitGroup{}
	wg.Add(1)
	s.inflight[key] = wg
	s.mu.Unlock()

	p, wait := s.download(appid, kind, meta, key)

	s.mu.Lock()
	delete(s.inflight, key)
	if p == "" {
		s.missing[key] = time.Now().Add(wait)
	}
	s.mu.Unlock()
	wg.Done()
	return p
}

func (s *imageServer) cached(key string) string {
	for _, ext := range []string{".jpg", ".png"} {
		p := filepath.Join(s.dir, key+ext)
		if fi, err := os.Stat(p); err == nil && fi.Size() > 0 {
			return p
		}
	}
	return ""
}

// Cuánto se espera para volver a pedir una imagen: mucho si no existe, y poco si es que no hay
// conexión (al volver Internet tienen que salir sin reiniciar nada).
const (
	imgNone    = 30 * time.Minute
	imgOffline = 20 * time.Second
)

// download baja la primera de esas imágenes que haya; si no hay ninguna, dice cuánto esperar.
func (s *imageServer) download(appid uint32, kind string, meta steam.AppMeta, key string) (string, time.Duration) {
	id := strconv.FormatUint(uint64(appid), 10)
	var urls []string
	if kind == "icon" {
		if meta.Icon == "" || !steam.SafeRel(meta.Icon) || strings.Contains(meta.Icon, "/") {
			return "", imgNone
		}
		urls = []string{"https://cdn.cloudflare.steamstatic.com/steamcommunity/public/images/apps/" + id + "/" + meta.Icon + ".jpg"}
	} else {
		for _, rel := range steam.AssetRel(meta, kind) {
			urls = append(urls,
				"https://shared.cloudflare.steamstatic.com/store_item_assets/steam/apps/"+id+"/"+rel,
				"https://cdn.cloudflare.steamstatic.com/steam/apps/"+id+"/"+rel)
		}
	}
	s.sem <- struct{}{}
	defer func() { <-s.sem }()
	wait := imgNone
	for _, u := range urls {
		resp, err := s.client.Get(u)
		if err != nil {
			wait = imgOffline
			continue
		}
		ct := resp.Header.Get("Content-Type")
		if resp.StatusCode != 200 || !strings.HasPrefix(ct, "image/") {
			if resp.StatusCode >= 500 || resp.StatusCode == 429 {
				wait = imgOffline
			}
			resp.Body.Close()
			continue
		}
		ext := ".jpg"
		if strings.Contains(ct, "png") {
			ext = ".png"
		}
		data, err := io.ReadAll(io.LimitReader(resp.Body, 12<<20))
		resp.Body.Close()
		if err != nil || len(data) == 0 {
			wait = imgOffline
			continue
		}
		_ = os.MkdirAll(s.dir, 0o755)
		p := filepath.Join(s.dir, key+ext)
		tmp := p + ".tmp"
		if os.WriteFile(tmp, data, 0o644) == nil && os.Rename(tmp, p) == nil {
			return p, 0
		}
		os.Remove(tmp)
	}
	return "", wait
}

// modImageHost: las imágenes de los mods solo se bajan de los servidores de
// imágenes de Steam, por https.
func modImageHost(u *url.URL) bool {
	h := u.Hostname()
	return u.Scheme == "https" && (strings.HasSuffix(h, ".steamusercontent.com") || strings.HasSuffix(h, ".steamstatic.com") || h == "steamuserimages-a.akamaihd.net")
}

var modImageClient = &http.Client{Timeout: 20 * time.Second,
	CheckRedirect: func(req *http.Request, via []*http.Request) error {
		if len(via) >= 5 || !modImageHost(req.URL) {
			return http.ErrUseLastResponse
		}
		return nil
	}}

// findMod devuelve la imagen de un mod, bajándola la primera vez. La clave
// lleva un resumen de su dirección: si el autor cambia la imagen, se baja la nueva.
func (s *imageServer) findMod(id uint64) string {
	raw := s.app.modPreviewURL(id)
	u, err := url.Parse(raw)
	if raw == "" || err != nil || !modImageHost(u) {
		return ""
	}
	h := fnv.New32a()
	h.Write([]byte(raw))
	key := "mod_" + strconv.FormatUint(id, 10) + "_" + strconv.FormatUint(uint64(h.Sum32()), 36)
	for _, ext := range []string{".jpg", ".png", ".gif", ".webp"} {
		p := filepath.Join(s.dir, key+ext)
		if fi, err := os.Stat(p); err == nil && fi.Size() > 0 {
			return p
		}
	}
	s.mu.Lock()
	if t, ok := s.missing[key]; ok && time.Now().Before(t) {
		s.mu.Unlock()
		return ""
	}
	if wg, ok := s.inflight[key]; ok {
		s.mu.Unlock()
		wg.Wait()
		return s.findModCached(key)
	}
	wg := &sync.WaitGroup{}
	wg.Add(1)
	s.inflight[key] = wg
	s.mu.Unlock()

	p, wait := s.downloadMod(raw, key)

	s.mu.Lock()
	delete(s.inflight, key)
	if p == "" {
		s.missing[key] = time.Now().Add(wait)
	}
	s.mu.Unlock()
	wg.Done()
	return p
}

func (s *imageServer) findModCached(key string) string {
	for _, ext := range []string{".jpg", ".png", ".gif", ".webp"} {
		p := filepath.Join(s.dir, key+ext)
		if fi, err := os.Stat(p); err == nil && fi.Size() > 0 {
			return p
		}
	}
	return ""
}

func (s *imageServer) downloadMod(raw, key string) (string, time.Duration) {
	s.sem <- struct{}{}
	defer func() { <-s.sem }()
	resp, err := modImageClient.Get(raw)
	if err != nil {
		return "", imgOffline
	}
	defer resp.Body.Close()
	ct := resp.Header.Get("Content-Type")
	if resp.StatusCode >= 500 || resp.StatusCode == 429 {
		return "", imgOffline
	}
	if resp.StatusCode != 200 || !strings.HasPrefix(ct, "image/") {
		return "", imgNone
	}
	ext := ".jpg"
	switch {
	case strings.Contains(ct, "png"):
		ext = ".png"
	case strings.Contains(ct, "gif"):
		ext = ".gif"
	case strings.Contains(ct, "webp"):
		ext = ".webp"
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, 16<<20))
	if err != nil || len(data) == 0 {
		return "", imgOffline
	}
	_ = os.MkdirAll(s.dir, 0o755)
	p := filepath.Join(s.dir, key+ext)
	tmp := p + ".tmp"
	if os.WriteFile(tmp, data, 0o644) == nil && os.Rename(tmp, p) == nil {
		return p, 0
	}
	os.Remove(tmp)
	return "", imgOffline
}
