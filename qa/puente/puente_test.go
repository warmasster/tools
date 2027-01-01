// Puente del QA: pone en marcha el Go de verdad de una herramienta SIN ventana y lo
// sirve en 127.0.0.1 para que lo use Chrome invisible. No está en la carpeta de cada
// herramienta: lo añade qa/puente.mjs al compilar (go test -overlay), así que no
// puede acabar en ningún .exe.
package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"io/fs"
	"net"
	"net/http"
	"os"
	"reflect"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/wailsapp/wails/v2/pkg/menu"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/qa"
)

// qaApp es lo que dice de cada herramienta su archivo qa/puente/<id>_test.go.
type qaApp struct {
	app      any
	startup  func(context.Context)
	domReady func(context.Context)
	shutdown func(context.Context)
	handler  http.Handler
	// vetados: funciones que tocarían Windows o la pantalla. Se apuntan y no se ejecutan.
	vetados map[string]any
}

type ventanaQA struct {
	mu   sync.Mutex
	subs map[chan []byte]bool
	on   map[string][]func(...any)
	log  []string
}

func (v *ventanaQA) anota(s string) { v.mu.Lock(); v.log = append(v.log, s); v.mu.Unlock() }
func (v *ventanaQA) manda(tipo, nombre string, data any) {
	b, err := json.Marshal(map[string]any{"tipo": tipo, "nombre": nombre, "datos": data})
	if err != nil {
		return
	}
	v.mu.Lock()
	defer v.mu.Unlock()
	for c := range v.subs {
		select {
		case c <- b:
		default:
		}
	}
}

// ---------- eventos ----------

func (v *ventanaQA) On(n string, f func(...any)) func() {
	v.mu.Lock()
	v.on[n] = append(v.on[n], f)
	v.mu.Unlock()
	return func() {}
}
func (v *ventanaQA) OnMultiple(n string, f func(...any), _ int) func() { return v.On(n, f) }
func (v *ventanaQA) Once(n string, f func(...any)) func()              { return v.On(n, f) }
func (v *ventanaQA) Emit(n string, d ...any)                           { v.manda("evento", n, d) }
func (v *ventanaQA) Off(string)                                        {}
func (v *ventanaQA) OffAll()                                           {}
func (v *ventanaQA) Notify(_ qa.Frontend, n string, d ...any)          { v.recibe(n, d...) }
func (v *ventanaQA) recibe(n string, d ...any) {
	v.mu.Lock()
	fs := append([]func(...any){}, v.on[n]...)
	v.mu.Unlock()
	for _, f := range fs {
		go f(d...)
	}
}

// ---------- ventana de mentira ----------

type marcoQA struct{ *ventanaQA }

func (m marcoQA) Notify(n string, d ...any)   { m.recibe(n, d...) }
func (m marcoQA) Run(context.Context) error   { return nil }
func (m marcoQA) RunMainLoop()                {}
func (m marcoQA) ExecJS(js string)            { m.manda("js", js, nil) }
func (m marcoQA) Hide()                       { m.anota("Hide") }
func (m marcoQA) Show()                       { m.anota("Show") }
func (m marcoQA) Quit()                       { m.anota("Quit") }
func (m marcoQA) OpenFileDialog(o qa.OpenDialogOptions) (string, error) {
	m.anota("OpenFileDialog " + o.Title)
	return os.Getenv("TURBOQA_ARCHIVO"), nil
}
func (m marcoQA) OpenMultipleFilesDialog(o qa.OpenDialogOptions) ([]string, error) {
	m.anota("OpenMultipleFilesDialog " + o.Title)
	if f := os.Getenv("TURBOQA_ARCHIVO"); f != "" {
		return []string{f}, nil
	}
	return nil, nil
}
func (m marcoQA) OpenDirectoryDialog(o qa.OpenDialogOptions) (string, error) {
	m.anota("OpenDirectoryDialog " + o.Title)
	return os.Getenv("TURBOQA_CARPETA"), nil
}
func (m marcoQA) SaveFileDialog(o qa.SaveDialogOptions) (string, error) {
	m.anota("SaveFileDialog " + o.Title)
	return os.Getenv("TURBOQA_GUARDAR"), nil
}
func (m marcoQA) MessageDialog(o qa.MessageDialogOptions) (string, error) {
	m.anota("MessageDialog " + o.Title + ": " + o.Message)
	return o.DefaultButton, nil
}
func (m marcoQA) WindowSetTitle(string)                    {}
func (m marcoQA) WindowShow()                              { m.anota("WindowShow") }
func (m marcoQA) WindowHide()                              {}
func (m marcoQA) WindowCenter()                            {}
func (m marcoQA) WindowToggleMaximise()                    { m.anota("WindowToggleMaximise") }
func (m marcoQA) WindowMaximise()                          {}
func (m marcoQA) WindowUnmaximise()                        {}
func (m marcoQA) WindowMinimise()                          { m.anota("WindowMinimise") }
func (m marcoQA) WindowUnminimise()                        {}
func (m marcoQA) WindowSetAlwaysOnTop(bool)                {}
func (m marcoQA) WindowSetPosition(int, int)               {}
func (m marcoQA) WindowGetPosition() (int, int)            { return 0, 0 }
func (m marcoQA) WindowSetSize(w, h int)                   { m.anota(fmt.Sprintf("WindowSetSize %d %d", w, h)) }
func (m marcoQA) WindowGetSize() (int, int)                { return 1280, 800 }
func (m marcoQA) WindowSetMinSize(int, int)                {}
func (m marcoQA) WindowSetMaxSize(int, int)                {}
func (m marcoQA) WindowFullscreen()                        {}
func (m marcoQA) WindowUnfullscreen()                      {}
func (m marcoQA) WindowSetBackgroundColour(*options.RGBA)  {}
func (m marcoQA) WindowReload()                            {}
func (m marcoQA) WindowReloadApp()                         {}
func (m marcoQA) WindowSetSystemDefaultTheme()             {}
func (m marcoQA) WindowSetLightTheme()                     {}
func (m marcoQA) WindowSetDarkTheme()                      {}
func (m marcoQA) WindowIsMaximised() bool                  { return false }
func (m marcoQA) WindowIsMinimised() bool                  { return false }
func (m marcoQA) WindowIsNormal() bool                     { return true }
func (m marcoQA) WindowIsFullscreen() bool                 { return false }
func (m marcoQA) WindowClose()                             {}
func (m marcoQA) WindowPrint()                             {}
func (m marcoQA) ScreenGetAll() ([]qa.Screen, error)       { return nil, nil }
func (m marcoQA) MenuSetApplicationMenu(*menu.Menu)        {}
func (m marcoQA) MenuUpdateApplicationMenu()               {}
func (m marcoQA) BrowserOpenURL(u string)                  { m.anota("BrowserOpenURL " + u) }
func (m marcoQA) ClipboardGetText() (string, error)        { return "", nil }
func (m marcoQA) ClipboardSetText(string) error            { m.anota("ClipboardSetText"); return nil }
func (m marcoQA) InitializeNotifications() error           { return nil }
func (m marcoQA) CleanupNotifications()                    {}
func (m marcoQA) IsNotificationAvailable() bool            { return false }
func (m marcoQA) RequestNotificationAuthorization() (bool, error) { return false, nil }
func (m marcoQA) CheckNotificationAuthorization() (bool, error)   { return false, nil }
func (m marcoQA) OnNotificationResponse(func(qa.NotificationResult))   {}
func (m marcoQA) SendNotification(qa.NotificationOptions) error        { return nil }
func (m marcoQA) SendNotificationWithActions(qa.NotificationOptions) error { return nil }
func (m marcoQA) RegisterNotificationCategory(qa.NotificationCategory) error { return nil }
func (m marcoQA) RemoveNotificationCategory(string) error  { return nil }
func (m marcoQA) RemoveAllPendingNotifications() error     { return nil }
func (m marcoQA) RemovePendingNotification(string) error   { return nil }
func (m marcoQA) RemoveAllDeliveredNotifications() error   { return nil }
func (m marcoQA) RemoveDeliveredNotification(string) error { return nil }
func (m marcoQA) RemoveNotification(string) error          { return nil }

// ---------- servidor ----------

func TestPuenteQA(t *testing.T) {
	base := os.Getenv("TURBOQA")
	if base == "" {
		t.Skip("solo lo lanza qa/puente.mjs")
	}
	// Seguro: si los datos no van a la carpeta de pruebas, no se arranca.
	for _, v := range []string{"APPDATA", "LOCALAPPDATA", "TEMP"} {
		if !strings.HasPrefix(strings.ToLower(os.Getenv(v)), strings.ToLower(base)) {
			t.Fatalf("%s no apunta a la carpeta de pruebas", v)
		}
	}
	os.Args = os.Args[:1] // que no tome las opciones de la prueba por archivos
	d := nuevaQA(t)
	v := &ventanaQA{subs: map[chan []byte]bool{}, on: map[string][]func(...any){}}
	ctx := context.WithValue(context.Background(), "frontend", qa.Frontend(marcoQA{v}))
	ctx = context.WithValue(ctx, "events", qa.Events(v))
	ctx = context.WithValue(ctx, "logger", qa.Logger())
	ctx, cancela := context.WithCancel(ctx)
	defer cancela()

	obj := reflect.ValueOf(d.app)
	metodos := map[string]bool{}
	for i := 0; i < obj.NumMethod(); i++ {
		metodos[obj.Type().Method(i).Name] = true
	}
	nombres, _ := json.Marshal(metodos)
	raiz, err := fs.Sub(assets, "frontend")
	if err != nil {
		t.Fatal(err)
	}
	fin := make(chan struct{})
	mux := http.NewServeMux()
	mux.HandleFunc("/__go/", func(w http.ResponseWriter, r *http.Request) {
		n := strings.TrimPrefix(r.URL.Path, "/__go/")
		res, err := llamaQA(obj, d.vetados, v, n, r.Body)
		w.Header().Set("Content-Type", "application/json")
		if err != nil {
			json.NewEncoder(w).Encode(map[string]any{"error": err.Error()})
			return
		}
		json.NewEncoder(w).Encode(map[string]any{"ok": res})
	})
	mux.HandleFunc("/__ventana", func(w http.ResponseWriter, r *http.Request) {
		v.mu.Lock()
		defer v.mu.Unlock()
		json.NewEncoder(w).Encode(v.log)
	})
	mux.HandleFunc("/__emite/", func(w http.ResponseWriter, r *http.Request) {
		var a []any
		json.NewDecoder(r.Body).Decode(&a)
		v.recibe(strings.TrimPrefix(r.URL.Path, "/__emite/"), a...)
	})
	mux.HandleFunc("/__fin", func(w http.ResponseWriter, r *http.Request) { close(fin) })
	mux.HandleFunc("/__eventos", func(w http.ResponseWriter, r *http.Request) {
		c := make(chan []byte, 512)
		v.mu.Lock()
		v.subs[c] = true
		v.mu.Unlock()
		defer func() { v.mu.Lock(); delete(v.subs, c); v.mu.Unlock() }()
		w.Header().Set("Content-Type", "text/event-stream")
		f := w.(http.Flusher)
		fmt.Fprint(w, ": hola\n\n")
		f.Flush()
		for {
			select {
			case b := <-c:
				fmt.Fprintf(w, "data: %s\n\n", b)
				f.Flush()
			case <-r.Context().Done():
				return
			}
		}
	})
	est := aspectoServir(os.Getenv("TURBOQA_ID"))(http.FileServer(http.FS(raiz)))
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		p := strings.TrimPrefix(r.URL.Path, "/")
		if p == "" || p == "index.html" {
			b, _ := fs.ReadFile(raiz, "index.html")
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			b = bytes.Replace(b, []byte("<head>"), []byte("<head><script>window.__qaMetodos="+string(nombres)+"</script><script src=\"/__puente.js\"></script>"), 1)
			w.Write(b)
			return
		}
		if p == "favicon.ico" {
			w.WriteHeader(204)
			return
		}
		if p == "__puente.js" {
			b, _ := os.ReadFile(os.Getenv("TURBOQA_PUENTEJS"))
			w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
			w.Write(b)
			return
		}
		if _, err := fs.Stat(raiz, p); err != nil && d.handler != nil {
			d.handler.ServeHTTP(w, r)
			return
		}
		est.ServeHTTP(w, r)
	})
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	if d.startup != nil {
		d.startup(ctx)
	}
	if d.domReady != nil {
		d.domReady(ctx)
	}
	srv := &http.Server{Handler: mux}
	go srv.Serve(l)
	fmt.Printf("PUENTE http://%s/\n", l.Addr())
	go func() { io.Copy(io.Discard, os.Stdin); select { case <-fin: default: close(fin) } }() // si se cierra el QA, se cierra esto
	select {
	case <-fin:
	case <-time.After(20 * time.Minute):
	}
	if d.shutdown != nil {
		d.shutdown(ctx)
	}
	srv.Close()
}

func llamaQA(obj reflect.Value, vetados map[string]any, v *ventanaQA, n string, cuerpo io.Reader) (res any, err error) {
	if f, ok := vetados[n].(func([]json.RawMessage) (any, error)); ok { // versión de pruebas, que no toca nada de fuera
		var a []json.RawMessage
		json.NewDecoder(cuerpo).Decode(&a)
		return f(a)
	}
	if r, ok := vetados[n]; ok {
		v.anota("vetado " + n)
		if e, ok := r.(error); ok {
			return nil, e
		}
		return r, nil
	}
	m := obj.MethodByName(n)
	if !m.IsValid() {
		return nil, fmt.Errorf("no existe %s en Go", n)
	}
	var crudos []json.RawMessage
	if err := json.NewDecoder(cuerpo).Decode(&crudos); err != nil && err != io.EOF {
		return nil, err
	}
	t := m.Type()
	if len(crudos) != t.NumIn() {
		// Wails lo rechaza igual: aquí se dice claro.
		return nil, fmt.Errorf("QA-ARGUMENTOS: %s recibe %d datos y en Go son %d", n, len(crudos), t.NumIn())
	}
	in := make([]reflect.Value, t.NumIn())
	for i := range in {
		p := reflect.New(t.In(i))
		if err := json.Unmarshal(crudos[i], p.Interface()); err != nil {
			return nil, fmt.Errorf("QA-ARGUMENTOS: el dato %d de %s no vale: %v", i+1, n, err)
		}
		in[i] = p.Elem()
	}
	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("QA-PANICO en %s: %v", n, r)
		}
	}()
	out := m.Call(in)
	esError := func(o reflect.Value) bool { return o.Type().Implements(reflect.TypeOf((*error)(nil)).Elem()) }
	for _, o := range out { // si hay error, a la ventana le llega solo el error
		if esError(o) && !o.IsNil() {
			return nil, o.Interface().(error)
		}
	}
	for i, o := range out {
		if esError(o) {
			continue
		}
		if i == 0 {
			res = o.Interface()
			if donde := listaNula(o, n, 0); donde != "" {
				return nil, fmt.Errorf("QA-LISTA-NULA: %s llega a la ventana como null y no como lista vacía", donde)
			}
		}
	}
	return res, nil
}

// listaNula busca una lista sin crear en lo que Go manda a la ventana: en JSON es «null»
// y cualquier .length o .map de la ventana revienta. Las que llevan omitempty no cuentan.
func listaNula(v reflect.Value, donde string, prof int) string {
	if prof > 6 {
		return ""
	}
	switch v.Kind() {
	case reflect.Pointer, reflect.Interface:
		if !v.IsNil() {
			return listaNula(v.Elem(), donde, prof+1)
		}
	case reflect.Slice:
		if v.IsNil() && v.Type().Elem().Kind() != reflect.Uint8 {
			return donde
		}
		for i := 0; i < min(v.Len(), 20); i++ {
			if d := listaNula(v.Index(i), donde+"[]", prof+1); d != "" {
				return d
			}
		}
	case reflect.Struct:
		for i := 0; i < v.NumField(); i++ {
			f := v.Type().Field(i)
			tag := f.Tag.Get("json")
			if !f.IsExported() || tag == "-" || strings.Contains(tag, "omitempty") {
				continue
			}
			if d := listaNula(v.Field(i), donde+"."+f.Name, prof+1); d != "" {
				return d
			}
		}
	}
	return ""
}
