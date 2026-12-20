package main

import (
	"encoding/json"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
)

var (
	unsafeKey = regexp.MustCompile(`[^a-z0-9.-]+`)
	moving    sync.Mutex
	moved     = map[string]bool{}
)

func serverKey(addr string) string {
	if k := strings.Trim(unsafeKey.ReplaceAllString(strings.ToLower(host(addr)), "_"), "._"); k != "" {
		return k
	}
	return "_"
}

func serversDir() (string, error) {
	base, err := os.UserConfigDir()
	if err != nil {
		return "", err
	}
	base = filepath.Join(base, "HomeTeX")
	dst := filepath.Join(base, "servers")
	moving.Lock()
	defer moving.Unlock()
	if moved[base] {
		return dst, nil
	}
	states, _ := filepath.Glob(filepath.Join(base, "sync", "*.json"))
	for _, f := range states {
		if err := adopt(base, dst, f); err != nil {
			return "", trErr("não foi possível organizar os projetos por servidor: {0}", err)
		}
	}
	moved[base] = true
	return dst, nil
}

func adopt(base, dst, state string) error {
	b, err := os.ReadFile(state)
	if err != nil {
		return err
	}
	st := syncState{}
	if json.Unmarshal(b, &st) != nil || st.Addr == "" {
		return nil
	}
	name := strings.TrimSuffix(filepath.Base(state), ".json")
	from, to := filepath.Join(base, "projects", name), filepath.Join(dst, serverKey(st.Addr), "projects", name)
	if _, err := os.Stat(syncFile(to)); err == nil {
		return nil
	}
	if err := os.MkdirAll(filepath.Dir(syncFile(to)), 0o755); err != nil {
		return err
	}
	if _, err := os.Stat(to); errors.Is(err, fs.ErrNotExist) {
		if err := os.MkdirAll(filepath.Dir(to), 0o755); err != nil {
			return err
		}
		if err := os.Rename(from, to); err != nil && !errors.Is(err, fs.ErrNotExist) {
			files, err := walkFiles(from)
			if err != nil {
				return err
			}
			tmp := to + ".tmp"
			if err := os.RemoveAll(tmp); err != nil {
				return err
			}
			if err := copyFiles(from, tmp, files); err != nil {
				return err
			}
			if err := os.Rename(tmp, to); err != nil {
				return err
			}
		}
	}
	return os.Rename(state, syncFile(to))
}
