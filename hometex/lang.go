package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"sync/atomic"

	"golang.org/x/sys/windows/registry"
)

var langs = []string{"pt", "en", "es", "ru", "zh"}

var langKey = `Software\HomeTeX`

var langIndex atomic.Int32

var dict = func() map[string][]string {
	b, err := assets.ReadFile("frontend/dist/i18n.js")
	if err != nil {
		panic(err)
	}
	_, b, _ = bytes.Cut(b, []byte("const I18N = "))
	d := map[string][]string{}
	if err := json.NewDecoder(bytes.NewReader(b)).Decode(&d); err != nil {
		panic(err)
	}
	return d
}()

func tr(s string, args ...any) string {
	if i := langIndex.Load(); i > 0 && len(dict[s]) >= int(i) {
		s = dict[s][i-1]
	}
	for i, a := range args {
		s = strings.ReplaceAll(s, fmt.Sprintf("{%d}", i), fmt.Sprint(a))
	}
	return s
}

func trErr(s string, args ...any) error { return errors.New(tr(s, args...)) }

func loadLang() {
	for _, root := range []registry.Key{registry.CURRENT_USER, registry.LOCAL_MACHINE} {
		k, err := registry.OpenKey(root, langKey, registry.QUERY_VALUE)
		if err != nil {
			continue
		}
		v, _, _ := k.GetStringValue("Language")
		k.Close()
		if i := slices.Index(langs, v); i >= 0 {
			langIndex.Store(int32(i))
			return
		}
	}
	langIndex.Store(0)
}

func (a *App) Lang() string { return langs[langIndex.Load()] }

func (a *App) SetLang(lang string) error {
	i := slices.Index(langs, lang)
	if i < 0 {
		return errors.New(lang)
	}
	k, _, err := registry.CreateKey(registry.CURRENT_USER, langKey, registry.SET_VALUE)
	if err != nil {
		return err
	}
	defer k.Close()
	if err := k.SetStringValue("Language", lang); err != nil {
		return err
	}
	langIndex.Store(int32(i))
	return nil
}
