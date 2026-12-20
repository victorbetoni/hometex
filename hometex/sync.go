package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"maps"
	"os"
	"path"
	"path/filepath"
	"slices"
	"strings"
	"time"
)

type syncState struct {
	Addr string            `json:"addr"`
	Full bool              `json:"full"`
	Base map[string]string `json:"base"`
}

type errOffline struct{ error }

func isOffline(err error) bool { var e errOffline; return errors.As(err, &e) }

func hash(b []byte) string { return fmt.Sprintf("%x", sha256.Sum256(b)) }

func host(addr string) string {
	if _, h, ok := strings.Cut(addr, "://"); ok {
		return h
	}
	return addr
}

func syncFile(dir string) string {
	return filepath.Join(dir, "..", "..", "sync", filepath.Base(dir)+".json")
}

func readState(addr, project string) (*syncState, error) {
	dir, err := projDir(addr, project)
	if err != nil {
		return nil, err
	}
	b, err := os.ReadFile(syncFile(dir))
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	st := &syncState{}
	if json.Unmarshal(b, st) != nil || st.Base == nil || serverKey(st.Addr) != serverKey(addr) {
		return nil, nil
	}
	return st, nil
}

func (a *App) state(addr, project string, fn func(*syncState) error) error {
	a.mu.Lock()
	defer a.mu.Unlock()
	st, err := readState(addr, project)
	if err != nil {
		return err
	}
	if st == nil {
		st = &syncState{Base: map[string]string{}}
	}
	st.Addr = addr
	before, full := maps.Clone(st.Base), st.Full
	err = fn(st)
	if maps.Equal(before, st.Base) && full == st.Full {
		return err
	}
	dir, _ := projDir(addr, project)
	f := syncFile(dir)
	b, _ := json.Marshal(st)
	if e := write(f+".tmp", b); e != nil {
		return errors.Join(err, e)
	}
	return errors.Join(err, os.Rename(f+".tmp", f))
}

func (a *App) goOffline(addr string) {
	a.offline.Store(serverKey(addr), true)
	emit(a.ctx, "offline", addr)
}

func (a *App) isOffline(addr string) bool {
	_, off := a.offline.Load(serverKey(addr))
	return off
}

func (a *App) cloud(addr, token, method, path string, body []byte) (bool, error) {
	if a.isOffline(addr) {
		return false, nil
	}
	_, err := call(addr, token, method, path, body)
	if isOffline(err) {
		a.goOffline(addr)
		return false, nil
	}
	return err == nil, err
}

func (st *syncState) sent(rel string, data []byte, ok bool) {
	if ok {
		st.Base[rel] = hash(data)
	} else if _, known := st.Base[rel]; !known {
		st.Base[rel] = ""
	}
}

func (a *App) needCloud(addr string) error {
	if a.isOffline(addr) {
		return trErr("sem conexão com o servidor; tente de novo quando ela voltar")
	}
	return nil
}

func localProjects(addr string) []string {
	out := []string{}
	base, err := serversDir()
	if err != nil {
		return out
	}
	files, _ := filepath.Glob(filepath.Join(base, serverKey(addr), "sync", "*.json"))
	for _, f := range files {
		p := strings.TrimSuffix(filepath.Base(f), ".json")
		if st, err := readState(addr, p); err == nil && st != nil && st.Full {
			out = append(out, p)
		}
	}
	return out
}

func conflictName(rel string) string {
	ext, tail := path.Ext(rel), tr("conflito")+time.Now().Format("-2006-01-02-150405.000")
	if ext == ".tex" {
		return rel + "." + tail + ".txt"
	}
	return strings.TrimSuffix(rel, ext) + "." + tail + ext
}

type SyncResult struct {
	Files     []string    `json:"files"`
	Offline   bool        `json:"offline"`
	Changed   []string    `json:"changed"`
	Conflicts [][2]string `json:"conflicts"`
}

func (a *App) OpenProject(addr, token, project string) (*SyncResult, error) {
	dir, err := projDir(addr, project)
	if err != nil {
		return nil, err
	}
	res := &SyncResult{Changed: []string{}, Conflicts: [][2]string{}}
	tree, err := remoteTree(addr, token, project)
	if err == nil {
		err = a.state(addr, project, func(st *syncState) error { return a.sync(st, res, addr, token, project, dir, tree) })
	}
	if isOffline(err) {
		if st, e := readState(addr, project); e != nil || st == nil || !st.Full {
			return nil, err
		}
		a.goOffline(addr)
		res.Offline = true
	} else if err != nil {
		return nil, err
	} else {
		a.offline.Delete(serverKey(addr))
	}
	res.Files, err = a.LocalTree(addr, project)
	return res, err
}

func (a *App) sync(st *syncState, res *SyncResult, addr, token, project, dir string, tree []entry) error {
	trash := trashDir(project, dir)
	push := func(rel string, data []byte) error {
		_, err := call(addr, token, "PUT", fileURL(project, rel), data)
		if err == nil {
			st.Base[rel] = hash(data)
		}
		return err
	}
	remote := map[string]bool{}
	for _, f := range tree {
		remote[f.Path] = true
		dst, err := safe(dir, f.Path)
		if err != nil {
			return err
		}
		if strings.HasSuffix(f.Path, "/") {
			if err := os.MkdirAll(dst, 0o755); err != nil {
				return err
			}
			continue
		}
		theirs, err := call(addr, token, "GET", fileURL(project, f.Path), nil)
		if err != nil {
			return err
		}
		mine, err := os.ReadFile(dst)
		if err != nil && !errors.Is(err, fs.ErrNotExist) {
			return err
		}
		missing := err != nil
		base, known := st.Base[f.Path]
		switch {
		case !missing && bytes.Equal(mine, theirs):
		case missing || !known || hash(mine) == base:
			if !missing && !known {
				if err := aside(dir, trash, f.Path); err != nil {
					return err
				}
			}
			if err := write(dst, theirs); err != nil {
				return err
			}
			if !missing {
				res.Changed = append(res.Changed, f.Path)
			}
		case hash(theirs) == base:
			if err := push(f.Path, mine); err != nil {
				return err
			}
			continue
		default:
			copy, err := a.keepOther(st, addr, token, project, dir, f.Path, theirs)
			if copy != "" {
				res.Conflicts = append(res.Conflicts, [2]string{f.Path, copy})
				remote[copy] = true
				st.Base[f.Path] = hash(theirs)
			}
			if err != nil {
				return err
			}
			if err := push(f.Path, mine); err != nil {
				return err
			}
			continue
		}
		st.Base[f.Path] = hash(theirs)
	}
	for _, rel := range slices.Sorted(maps.Keys(st.Base)) {
		if remote[rel] {
			continue
		}
		f, err := safe(dir, rel)
		if err != nil {
			return err
		}
		if strings.HasSuffix(rel, "/") {
			if _, err := call(addr, token, "POST", itemURL(project, "dir", strings.TrimSuffix(rel, "/")), nil); err != nil && !strings.HasPrefix(err.Error(), "409: ") {
				return err
			}
			delete(st.Base, rel)
			remote[rel] = true
			continue
		}
		mine, err := os.ReadFile(f)
		if err != nil && !errors.Is(err, fs.ErrNotExist) {
			return err
		}
		if err != nil || hash(mine) == st.Base[rel] {
			delete(st.Base, rel)
			continue
		}
		if err := push(rel, mine); err != nil {
			return err
		}
		remote[rel] = true
	}
	st.Full = true
	return retire(a, addr, project, dir, trash, remote)
}

func (a *App) keepOther(st *syncState, addr, token, project, dir, rel string, data []byte) (string, error) {
	name := conflictName(rel)
	f, err := safe(dir, name)
	if err != nil {
		return "", err
	}
	if err := write(f, data); err != nil {
		return "", err
	}
	st.Base[name] = ""
	if _, err := call(addr, token, "PUT", fileURL(project, name), data); err != nil {
		return name, err
	}
	st.Base[name] = hash(data)
	return name, nil
}

func (a *App) Fork(addr, token, project, path string) (name string, err error) {
	rel, f, err := item(addr, project, path)
	if err != nil {
		return "", err
	}
	data, err := os.ReadFile(f)
	if err != nil {
		return "", err
	}
	dir, _ := projDir(addr, project)
	err = a.state(addr, project, func(st *syncState) error {
		var err error
		if name, err = a.keepOther(st, addr, token, project, dir, rel, data); isOffline(err) {
			a.goOffline(addr)
			return nil
		}
		return err
	})
	return name, err
}

func trashDir(project, dir string) string {
	return filepath.Join(filepath.Dir(filepath.Dir(dir)), "removidos", project+"-"+time.Now().Format("20060102-150405.000"))
}

func aside(dir, trash, rel string) error {
	dst := filepath.Join(trash, filepath.FromSlash(rel))
	if err := os.MkdirAll(filepath.Dir(dst), 0o755); err != nil {
		return err
	}
	return os.Rename(filepath.Join(dir, filepath.FromSlash(rel)), dst)
}

func retire(a *App, addr, project, dir, trash string, remote map[string]bool) error {
	keep := map[string]bool{}
	for f := range remote {
		for p := strings.TrimSuffix(f, "/"); p != "."; p = path.Dir(p) {
			keep[p] = true
		}
	}
	local, err := a.LocalTree(addr, project)
	if err != nil {
		return err
	}
	gone := "/"
	for _, f := range local {
		if keep[strings.TrimSuffix(f, "/")] || strings.HasPrefix(f, gone) {
			continue
		}
		if strings.HasSuffix(f, "/") {
			gone = f
		}
		if err := aside(dir, trash, strings.TrimSuffix(f, "/")); err != nil {
			return err
		}
	}
	return nil
}

func (st *syncState) moved(from, to string) {
	for p, h := range maps.Clone(st.Base) {
		if p != from && !strings.HasPrefix(p, from+"/") {
			continue
		}
		delete(st.Base, p)
		if to != "" {
			st.Base[to+strings.TrimPrefix(p, from)] = h
		}
	}
}
