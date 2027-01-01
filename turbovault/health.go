package main

// Salud de las contraseñas: débiles, repetidas, viejas, en webs sin https y
// (si se pide) aparecidas en filtraciones conocidas.
//
// Filtraciones: se usa el servicio "Pwned Passwords" de Have I Been Pwned con
// k-anonimato. De cada contraseña solo se mandan los 5 primeros caracteres de
// su SHA-1 (de 40); el servicio devuelve cientos de hashes que empiezan igual y
// la comparación se hace aquí. Con relleno (Add-Padding) para que ni el tamaño
// de la respuesta dé pistas. Ni la contraseña ni su hash completo salen del PC.

import (
	"bufio"
	"context"
	"crypto/sha1"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"math"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"turbovault/internal/match"
	"turbovault/internal/vault"
)

type HealthItem struct {
	ID       string `json:"id"`
	Title    string `json:"title"`
	Username string `json:"username"`
	Host     string `json:"host"`
	Score    int    `json:"score"`
	Note     string `json:"note,omitempty"`
}

type Health struct {
	Total    int            `json:"total"`
	Score    int            `json:"score"` // 0-100
	Weak     []HealthItem   `json:"weak"`
	Reused   [][]HealthItem `json:"reused"`
	Old      []HealthItem   `json:"old"`
	Insecure []HealthItem   `json:"insecure"`
	Breached []HealthItem   `json:"breached"`
	Cards    []HealthItem   `json:"cards"`   // tarjetas caducadas o a punto
	Fix      []FixItem      `json:"fix"`     // lo que hay que arreglar, de peor a mejor
	Ignored  []string       `json:"ignored"` // entradas con algún aviso que se pidió no ver
	NoTOTP   int            `json:"noTotp"`
	BreachAt int64          `json:"breachAt"`
}

// FixItem es una entrada del repaso guiado y por qué está en él.
type FixItem struct {
	HealthItem
	Times   int      `json:"times,omitempty"` // veces que sale en filtraciones
	With    []string `json:"with,omitempty"`  // otras entradas con la misma contraseña
	Weak    bool     `json:"weak,omitempty"`
	Pending bool     `json:"pending,omitempty"` // se quedó a medias: hay una nueva sin confirmar
}

// soonMonths es con cuántos meses se avisa de que caduca una tarjeta.
const soonMonths = 2

// monthsLeft dice cuántos meses faltan para el último de una tarjeta ("2028-08"):
// 0 es este mes, negativo ya ha caducado.
func monthsLeft(exp string, now time.Time) (int, bool) {
	t, err := time.Parse("2006-01", exp)
	if err != nil {
		return 0, false
	}
	return (t.Year()-now.Year())*12 + int(t.Month()) - int(now.Month()), true
}

func healthItem(it vault.Item) HealthItem {
	h := HealthItem{ID: it.ID, Title: it.Title, Username: it.Username, Score: it.Score}
	if len(it.URLs) > 0 {
		h.Host = match.Host(it.URLs[0])
	}
	return h
}

func (a *Agent) health() (*Health, error) {
	a.mu.Lock()
	breached := a.breached
	breachAt := a.breachAt
	a.mu.Unlock()
	out := &Health{Weak: []HealthItem{}, Reused: [][]HealthItem{}, Old: []HealthItem{}, Insecure: []HealthItem{}, Breached: []HealthItem{},
		Cards: []HealthItem{}, Fix: []FixItem{}, Ignored: []string{}, BreachAt: breachAt}
	fix := map[string]*FixItem{}
	toFix := func(hi HealthItem) *FixItem {
		if fix[hi.ID] == nil {
			fix[hi.ID] = &FixItem{HealthItem: hi}
		}
		return fix[hi.ID]
	}
	groups := map[string][]HealthItem{}
	now := time.Now()
	oldLimit := now.AddDate(-1, 0, 0).Unix()
	err := a.v.Each(func(it vault.Item, s vault.Secret) {
		if len(it.Ignore) > 0 {
			out.Ignored = append(out.Ignored, it.ID)
		}
		if n, ok := monthsLeft(it.Exp, now); ok && it.Type == vault.TypeCard && n <= soonMonths && !it.Ignores(vault.IgnoreCard) {
			c := healthItem(it)
			c.Note = "Caduca en " + shortExp(it.Exp)
			if n < 0 {
				c.Note = "Caducó en " + shortExp(it.Exp)
			}
			out.Cards = append(out.Cards, c)
		}
		if it.Type != vault.TypeLogin || s.Password == "" {
			return
		}
		out.Total++
		hi := healthItem(it)
		if pendingOf(&s) != "" {
			toFix(hi).Pending = true
		}
		if it.Score <= 1 && !it.Ignores(vault.IgnoreWeak) {
			out.Weak = append(out.Weak, hi)
			toFix(hi).Weak = true
		}
		if !it.Ignores(vault.IgnoreReused) {
			sum := sha256.Sum256([]byte(s.Password))
			k := hex.EncodeToString(sum[:])
			groups[k] = append(groups[k], hi)
		}
		if it.PwChanged != 0 && it.PwChanged < oldLimit && !it.Ignores(vault.IgnoreOld) {
			o := hi
			o.Note = fmt.Sprintf("Sin cambiar desde %s", time.Unix(it.PwChanged, 0).Format("01/2006"))
			out.Old = append(out.Old, o)
		}
		for _, u := range it.URLs {
			if strings.HasPrefix(strings.ToLower(u), "http://") && !match.Home(u) && !it.Ignores(vault.IgnoreInsecure) {
				out.Insecure = append(out.Insecure, hi)
				break
			}
		}
		if !it.HasTOTP {
			out.NoTOTP++
		}
		if n := breached[it.ID]; n > 0 && !it.Ignores(vault.IgnoreBreached) {
			toFix(hi).Times = n
			b := hi
			b.Note = fmt.Sprintf("Aparece %s veces en filtraciones", formatThousands(n))
			out.Breached = append(out.Breached, b)
		}
	})
	if err != nil {
		return nil, err
	}
	reusedCount := 0
	for _, g := range groups {
		if len(g) > 1 {
			sort.Slice(g, func(i, j int) bool { return strings.ToLower(g[i].Title) < strings.ToLower(g[j].Title) })
			out.Reused = append(out.Reused, g)
			reusedCount += len(g)
			for i, hi := range g {
				f := toFix(hi)
				for j, other := range g {
					if j != i {
						f.With = append(f.With, other.Title)
					}
				}
			}
		}
	}
	for _, f := range fix {
		out.Fix = append(out.Fix, *f)
	}
	sort.Slice(out.Fix, func(i, j int) bool { return worse(out.Fix[i], out.Fix[j]) })
	sort.SliceStable(out.Cards, func(i, j int) bool { return strings.ToLower(out.Cards[i].Title) < strings.ToLower(out.Cards[j].Title) })
	sort.Slice(out.Reused, func(i, j int) bool { return len(out.Reused[i]) > len(out.Reused[j]) })
	if out.Total == 0 {
		out.Score = 100
		return out, nil
	}
	// Cada problema resta según lo grave que es.
	bad := float64(len(out.Weak))*1.0 + float64(reusedCount)*0.8 + float64(len(out.Breached))*1.5 +
		float64(len(out.Old))*0.3 + float64(len(out.Insecure))*0.4
	out.Score = int(math.Round(math.Max(0, 100*(1-bad/float64(out.Total)/1.5))))
	return out, nil
}

// worse ordena el repaso: primero lo que se quedó a medias, después las filtradas (las que
// más salen, antes), las repetidas (las de más sitios, antes) y las débiles.
func worse(a, b FixItem) bool {
	if a.Pending != b.Pending {
		return a.Pending
	}
	if a.Times != b.Times {
		return a.Times > b.Times
	}
	if len(a.With) != len(b.With) {
		return len(a.With) > len(b.With)
	}
	if a.Score != b.Score {
		return a.Score < b.Score
	}
	if x, y := strings.ToLower(a.Title), strings.ToLower(b.Title); x != y {
		return x < y
	}
	return a.ID < b.ID
}

func formatThousands(n int) string {
	s := strconv.Itoa(n)
	var b strings.Builder
	for i, c := range s {
		if i > 0 && (len(s)-i)%3 == 0 {
			b.WriteByte('.')
		}
		b.WriteRune(c)
	}
	return b.String()
}

// pwnedURL lo cambian las pruebas.
var pwnedURL = "https://api.pwnedpasswords.com/range/"

var pwnedClient = &http.Client{Timeout: 20 * time.Second}

// pwnedRange pide las huellas que empiezan por esos 5 caracteres y cuántas veces salen.
func pwnedRange(ctx context.Context, prefix string) (map[string]int, error) {
	req, err := http.NewRequestWithContext(ctx, "GET", pwnedURL+prefix, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Add-Padding", "true")
	req.Header.Set("User-Agent", "TurboVAULT")
	resp, err := pwnedClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return nil, fmt.Errorf("el servicio respondió %d", resp.StatusCode)
	}
	m := map[string]int{}
	sc := bufio.NewScanner(resp.Body)
	for sc.Scan() {
		line := strings.TrimSpace(sc.Text())
		i := strings.IndexByte(line, ':')
		if i <= 0 {
			continue
		}
		n, _ := strconv.Atoi(line[i+1:])
		if n > 0 { // las de relleno vienen con 0
			m[line[:i]] = n
		}
	}
	return m, sc.Err()
}

func pwnedHash(password string) (prefix, suffix string) {
	sum := sha1.Sum([]byte(password))
	h := strings.ToUpper(hex.EncodeToString(sum[:]))
	return h[:5], h[5:]
}

// setBreach apunta (n>0) o quita lo que se sabe de una entrada. Se copia el mapa entero:
// health lo puede estar leyendo.
func (a *Agent) setBreach(id string, n int) (changed bool) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.breachAt == 0 || a.breached[id] == n {
		return false
	}
	next := make(map[string]int, len(a.breached)+1)
	for k, v := range a.breached {
		next[k] = v
	}
	if n > 0 {
		next[id] = n
	} else {
		delete(next, id)
	}
	a.breached = next
	return true
}

func (a *Agent) forgetBreach(id string) { a.setBreach(id, 0) }

// checkOneBreach mira la contraseña que se acaba de poner, solo si en esta sesión ya se
// ha hecho la comprobación (y por tanto se aceptó consultar el servicio).
func (a *Agent) checkOneBreach(id, password string) {
	a.mu.Lock()
	done := a.breachAt != 0
	a.mu.Unlock()
	if !done {
		return
	}
	gen := a.lockGen.Load()
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		prefix, suffix := pwnedHash(password)
		m, err := pwnedRange(ctx, prefix)
		if err != nil || m[suffix] == 0 || a.lockGen.Load() != gen {
			return
		}
		// Puede que la haya vuelto a cambiar mientras tanto.
		if _, s, err := a.v.Get(id); err != nil || s.Password != password {
			return
		}
		if a.setBreach(id, m[suffix]) {
			a.broadcast()
		}
	}()
}

// breachCheck comprueba todas las contraseñas contra Pwned Passwords.
func (a *Agent) breachCheck() (*Health, error) {
	type job struct {
		ids    []string
		prefix string
		suffix string
	}
	byHash := map[string]*job{}
	gen := a.lockGen.Load()
	err := a.v.Each(func(it vault.Item, s vault.Secret) {
		if it.Type != vault.TypeLogin || s.Password == "" {
			return
		}
		prefix, suffix := pwnedHash(s.Password)
		if j := byHash[prefix+suffix]; j != nil {
			j.ids = append(j.ids, it.ID)
		} else {
			byHash[prefix+suffix] = &job{ids: []string{it.ID}, prefix: prefix, suffix: suffix}
		}
	})
	if err != nil {
		return nil, err
	}
	updateSettings(func(s *Settings) { s.BreachCheck = true })
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()
	results := map[string]int{}
	var mu sync.Mutex
	var firstErr error
	sem := make(chan struct{}, 4)
	var wg sync.WaitGroup
	cache := map[string]map[string]int{}
	var cacheMu sync.Mutex
	fetch := func(prefix string) (map[string]int, error) {
		cacheMu.Lock()
		if m, ok := cache[prefix]; ok {
			cacheMu.Unlock()
			return m, nil
		}
		cacheMu.Unlock()
		m, err := pwnedRange(ctx, prefix)
		if err != nil {
			return nil, err
		}
		cacheMu.Lock()
		cache[prefix] = m
		cacheMu.Unlock()
		return m, nil
	}
	for _, j := range byHash {
		wg.Add(1)
		sem <- struct{}{}
		go func(j *job) {
			defer wg.Done()
			defer func() { <-sem }()
			m, err := fetch(j.prefix)
			mu.Lock()
			defer mu.Unlock()
			if err != nil {
				if firstErr == nil {
					firstErr = err
				}
				return
			}
			if n := m[j.suffix]; n > 0 {
				for _, id := range j.ids {
					results[id] = n
				}
			}
		}(j)
	}
	wg.Wait()
	if firstErr != nil {
		return nil, errCode("network", "No se pudo consultar el servicio de filtraciones: "+firstErr.Error())
	}
	a.mu.Lock()
	if a.lockGen.Load() != gen { // se ha cerrado mientras se consultaba: no se queda con nada
		a.mu.Unlock()
		return nil, vault.ErrLocked
	}
	a.breached = results
	a.breachAt = time.Now().UnixMilli()
	a.mu.Unlock()
	updateSettings(func(s *Settings) { s.LastBreachAt = time.Now().UnixMilli() })
	a.event(vault.Event{Kind: "breach", Title: fmt.Sprintf("%d contraseñas en filtraciones", len(results)), Src: "app"})
	return a.health()
}
