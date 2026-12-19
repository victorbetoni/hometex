package main

import (
	"context"
	"embed"
	"log"

	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
)

//go:embed all:frontend/dist
var assets embed.FS

func main() {
	loadLang()
	app := &App{}
	err := wails.Run(&options.App{
		Title:       "HomeTeX",
		Width:       1200,
		Height:      760,
		AssetServer: &assetserver.Options{Assets: assets},
		OnStartup:   func(ctx context.Context) { app.ctx = ctx },
		Bind:        []interface{}{app},
	})
	if err != nil {
		log.Fatal(err)
	}
}
