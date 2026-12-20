package main

import (
	"archive/zip"
	"encoding/json"
	"io"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"slices"
	"sort"
	"strings"
	"time"
)

func isBuild(p string) bool {
	return slices.ContainsFunc(hidden, func(x string) bool { return strings.HasSuffix(p, x) })
}

func walkFiles(dir string) ([]string, error) {
	out := []string{}
	err := filepath.WalkDir(dir, func(p string, d fs.DirEntry, err error) error {
		if err != nil || p == dir {
			return err
		}
		r, _ := filepath.Rel(dir, p)
		r = filepath.ToSlash(r)
		if d.IsDir() {
			r += "/"
		}
		out = append(out, r)
		return nil
	})
	sort.Strings(out)
	return out, err
}

func projectFiles(dir string) ([]string, error) {
	st := syncState{}
	b, _ := os.ReadFile(syncFile(dir))
	_ = json.Unmarshal(b, &st)
	all, err := walkFiles(dir)
	return slices.DeleteFunc(all, func(f string) bool {
		_, mine := st.Base[f]
		return isBuild(f) && !mine
	}), err
}

func zipFiles(w io.Writer, files []string, read func(f string) ([]byte, error)) error {
	z := zip.NewWriter(w)
	for _, f := range files {
		w, err := z.CreateHeader(&zip.FileHeader{Name: f, Method: zip.Deflate, Modified: time.Now()})
		if err != nil {
			return err
		}
		if strings.HasSuffix(f, "/") {
			continue
		}
		data, err := read(f)
		if err != nil {
			return err
		}
		if _, err := w.Write(data); err != nil {
			return err
		}
	}
	return z.Close()
}

func copyFiles(src, dst string, files []string) error {
	for _, f := range files {
		to := filepath.Join(dst, filepath.FromSlash(f))
		if strings.HasSuffix(f, "/") {
			if err := os.MkdirAll(to, 0o755); err != nil {
				return err
			}
			continue
		}
		b, err := os.ReadFile(filepath.Join(src, filepath.FromSlash(f)))
		if err != nil {
			return err
		}
		if err := write(to, b); err != nil {
			return err
		}
	}
	return nil
}

func cacheDir(parts ...string) (string, error) {
	base, err := os.UserCacheDir()
	return filepath.Join(append([]string{base, "HomeTeX"}, parts...)...), err
}

func texts(dir string, files []string) (map[string]string, error) {
	out := map[string]string{}
	for _, f := range files {
		if path.Ext(f) != ".tex" {
			continue
		}
		b, err := os.ReadFile(filepath.Join(dir, filepath.FromSlash(f)))
		if err != nil {
			return nil, err
		}
		out[f] = strings.ToValidUTF8(strings.ReplaceAll(string(b), "\r\n", "\n"), "\uFFFD")
	}
	return out, nil
}
