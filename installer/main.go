package main

import (
	"embed"
	"encoding/json"
	"os"
	"strconv"

	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
	"github.com/wailsapp/wails/v2/pkg/options/windows"
)

//go:embed all:frontend
var assets embed.FS

//go:embed wails.json
var wailsJSON []byte

// version sale de wails.json, así solo hay un sitio donde subirla.
var version = func() string {
	var w struct {
		Info struct {
			ProductVersion string `json:"productVersion"`
		} `json:"info"`
	}
	json.Unmarshal(wailsJSON, &w)
	return w.Info.ProductVersion
}()

func main() {
	args := os.Args[1:]

	// Tras actualizarse, la copia nueva espera a que la vieja se cierre.
	if len(args) >= 2 && args[0] == "--wait-pid" {
		if pid, err := strconv.Atoi(args[1]); err == nil {
			waitForProcess(pid)
		}
		args = args[2:]
	}
	// Al encender el PC, si se ha pedido: mirar si hay versiones nuevas, avisar y cerrarse.
	if len(args) >= 1 && args[0] == argAvisos {
		os.Exit(cliAvisos())
	}
	apuntaVersion()
	cleanupOldFiles()

	// "Desinstalar" desde Configuración de Windows: sin ventana, solo un aviso.
	if len(args) >= 2 && args[0] == "--uninstall" {
		os.Exit(cliUninstall(args[1]))
	}

	app := NewApp()
	app.llegada = leeLlegada(args)
	err := wails.Run(aspectoAplicar("turbosetup", &options.App{
		Title:            "TurboSETUP",
		Width:            860,
		Height:           640,
		MinWidth:         700,
		MinHeight:        540,
		Frameless:        true,
		BackgroundColour: &options.RGBA{R: 16, G: 18, B: 22, A: 255},
		AssetServer:      &assetserver.Options{Middleware: aspectoServir("turbosetup"), Assets: assets},
		OnStartup:        app.startup,
		OnShutdown:       app.shutdown,
		OnBeforeClose:    app.antesDeCerrar,
		Bind:             []interface{}{app},
		SingleInstanceLock: &options.SingleInstanceLock{
			UniqueId:               "turbosetup-3c9a71",
			OnSecondInstanceLaunch: app.onSecondInstance,
		},
		Windows: &windows.Options{
			Theme:               windows.Dark,
			WebviewUserDataPath: webviewDir(),
			DisablePinchZoom:    true,
		},
	}))
	if err != nil {
		messageBox("TurboSETUP", "No se pudo abrir TurboSETUP:\n\n"+err.Error(), mbError)
	}
}
