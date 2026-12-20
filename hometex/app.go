package main

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/sha256"
	"embed"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"io/fs"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"regexp"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/wailsapp/wails/v2/pkg/runtime"
	"golang.org/x/text/encoding/charmap"
)

//go:embed bin/tectonic.exe
var tectonicExe []byte

//go:embed bin/tools
var toolFiles embed.FS

type App struct {
	ctx     context.Context
	mu      sync.Mutex
	offline sync.Map
}

type CompileResult struct {
	Ok   bool   `json:"ok"`
	Log  string `json:"log"`
	Pdf  string `json:"pdf"`
	Main string `json:"main"`
	Sync string `json:"sync"`

	Chapter string `json:"chapter"`
}

var quick = func() *http.Transport {
	t := http.DefaultTransport.(*http.Transport).Clone()
	t.DialContext = (&net.Dialer{Timeout: 5 * time.Second, KeepAlive: 30 * time.Second}).DialContext
	return t
}()

var cli = &http.Client{Timeout: 60 * time.Second, Transport: quick,
	CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}

func call(addr, token, method, path string, body []byte) ([]byte, error) {
	if !strings.Contains(addr, "://") {
		addr = "http://" + addr
	}
	req, err := http.NewRequest(method, addr+path, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	res, err := cli.Do(req)
	if err != nil {
		return nil, errOffline{trErr("sem conexão: {0}", err)}
	}
	defer res.Body.Close()
	if to, err := res.Location(); err == nil {
		return nil, trErr("o servidor pede outro endereço; conecte em {0}", to.Scheme+"://"+to.Host)
	}
	b, err := io.ReadAll(res.Body)
	if err != nil {
		return nil, errOffline{trErr("sem conexão: {0}", err)}
	}
	if res.StatusCode >= 502 && res.StatusCode <= 504 {
		return nil, errOffline{trErr("sem conexão: {0}", res.Status)}
	}
	if res.StatusCode >= 400 {
		var j struct{ Error string }
		_ = json.Unmarshal(b, &j)
		if j.Error == "" {
			j.Error = string(b)
		}
		return nil, fmt.Errorf("%d: %s", res.StatusCode, tr(j.Error))
	}
	return b, nil
}

func itemURL(project, kind, rel string) string {
	return "/api/projects/" + url.PathEscape(project) + "/" + kind + "?path=" + url.QueryEscape(rel)
}

func fileURL(project, rel string) string { return itemURL(project, "file", rel) }

func projDir(addr, project string) (string, error) {
	if project == "" || strings.ContainsAny(project, `/\`) || strings.HasPrefix(project, ".") {
		return "", trErr("projeto inválido")
	}
	base, err := serversDir()
	if err != nil {
		return "", err
	}
	d := filepath.Join(base, serverKey(addr), "projects", project)
	return d, os.MkdirAll(d, 0o755)
}

func safe(dir, rel string) (string, error) {
	rel = filepath.FromSlash(rel)
	if rel == "" || !filepath.IsLocal(rel) {
		return "", trErr("caminho inválido")
	}
	return filepath.Join(dir, rel), nil
}

var segment = regexp.MustCompile(`^[^<>:"|?*\x00-\x1f]*[^<>:"|?*\x00-\x1f. ]$`)

func cleanRel(p string) (string, error) {
	p = strings.TrimLeft(strings.ReplaceAll(strings.TrimSpace(p), `\`, "/"), "/")
	for _, s := range strings.Split(p, "/") {
		if !segment.MatchString(s) {
			return "", trErr("nome ou diretório inválido")
		}
	}
	return p, nil
}

func write(path string, data []byte) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	return os.WriteFile(path, data, 0o644)
}

func (a *App) Login(addr, password string) (string, error) {
	body, _ := json.Marshal(map[string]string{"password": password})
	b, err := call(addr, "", "POST", "/api/login", body)
	if err != nil {
		return "", err
	}
	var j struct{ Token string }
	if json.Unmarshal(b, &j) != nil || j.Token == "" {
		return "", trErr("resposta inválida")
	}
	return j.Token, nil
}

func (a *App) Logout(addr, token string) error {
	a.offline.Delete(serverKey(addr))
	_, err := call(addr, token, "POST", "/api/logout", nil)
	return err
}

func (a *App) Projects(addr, token string) ([]string, error) {
	b, err := call(addr, token, "GET", "/api/projects", nil)
	if isOffline(err) {
		if v := localProjects(addr); len(v) > 0 {
			a.goOffline(addr)
			return v, nil
		}
	}
	if err != nil {
		return nil, err
	}
	var v []string
	err = json.Unmarshal(b, &v)
	return v, err
}

func (a *App) CreateProject(addr, token, name string) error {
	body, _ := json.Marshal(map[string]string{"name": name})
	_, err := call(addr, token, "POST", "/api/projects", body)
	return err
}

type entry struct{ Path string }

func remoteTree(addr, token, project string) ([]entry, error) {
	b, err := call(addr, token, "GET", "/api/projects/"+url.PathEscape(project)+"/tree", nil)
	if err != nil {
		return nil, err
	}
	var tree []entry
	err = json.Unmarshal(b, &tree)
	return tree, err
}

var hidden = []string{".aux", ".log", ".out", ".toc", ".fls", ".fdb_latexmk", ".synctex.gz", ".pdf", ".bbl", ".blg", ".xdv", ".nls", ".ind", ".gls", ".acr", ".ilg"}

func (a *App) LocalTree(addr, project string) ([]string, error) {
	dir, err := projDir(addr, project)
	if err != nil {
		return nil, err
	}
	out := []string{}
	_ = filepath.WalkDir(dir, func(p string, d fs.DirEntry, err error) error {
		if err != nil || p == dir {
			return nil
		}
		r, _ := filepath.Rel(dir, p)
		r = filepath.ToSlash(r)
		if d.IsDir() {
			out = append(out, r+"/")
			return nil
		}
		if isBuild(p) {
			return nil
		}
		out = append(out, r)
		return nil
	})
	sort.Strings(out)
	return out, nil
}

func readLocal(addr, project, path string) ([]byte, error) {
	dir, err := projDir(addr, project)
	if err != nil {
		return nil, err
	}
	f, err := safe(dir, path)
	if err != nil {
		return nil, err
	}
	return os.ReadFile(f)
}

func (a *App) ReadImage(addr, project, path string) (string, error) {
	b, err := readLocal(addr, project, path)
	return base64.StdEncoding.EncodeToString(b), err
}

func (a *App) ReadFile(addr, project, path string) (string, error) {
	b, err := readLocal(addr, project, path)
	if err != nil {
		return "", err
	}
	if !utf8.Valid(b) {
		return "", trErr("arquivo não é texto")
	}
	return string(b), nil
}

func (a *App) Save(addr, token, project, path, content string) error {
	dir, err := projDir(addr, project)
	if err != nil {
		return err
	}
	f, err := safe(dir, path)
	if err != nil {
		return err
	}
	data := []byte(content)
	return a.state(addr, project, func(st *syncState) error {
		if err := write(f, data); err != nil {
			return err
		}
		ok, err := a.cloud(addr, token, "PUT", fileURL(project, path), data)
		st.sent(path, data, ok)
		return err
	})
}

func (a *App) create(addr, token, project, kind, path string, local func(f string) error) (string, error) {
	dir, err := projDir(addr, project)
	if err != nil {
		return "", err
	}
	rel, err := cleanRel(path)
	if err != nil {
		return "", err
	}
	f, err := safe(dir, rel)
	if err != nil {
		return "", err
	}
	if _, err := os.Lstat(f); err == nil {
		return "", trErr("já existe: {0}", rel)
	}
	return rel, a.state(addr, project, func(st *syncState) error {
		ok, err := a.cloud(addr, token, "POST", itemURL(project, kind, rel), nil)
		if err != nil {
			return err
		}
		if err := local(f); err != nil {
			return err
		}
		if kind == "file" {
			st.sent(rel, nil, ok)
		} else if !ok {
			st.Base[rel+"/"] = ""
		}
		return nil
	})
}

func (a *App) CreateFile(addr, token, project, path string) (string, error) {
	return a.create(addr, token, project, "file", path, func(f string) error { return write(f, nil) })
}

func (a *App) CreateDir(addr, token, project, path string) error {
	_, err := a.create(addr, token, project, "dir", strings.TrimRight(path, `/\ `), func(f string) error { return os.MkdirAll(f, 0o755) })
	return err
}

func item(addr, project, p string) (string, string, error) {
	dir, err := projDir(addr, project)
	if err != nil {
		return "", "", err
	}
	rel, err := cleanRel(strings.TrimSuffix(p, "/"))
	if err != nil {
		return "", "", err
	}
	f, err := safe(dir, rel)
	return rel, f, err
}

func (a *App) Move(addr, token, project, from, to string) error {
	rel, f, err := item(addr, project, from)
	if err != nil {
		return err
	}
	relTo, t, err := item(addr, project, to)
	if err != nil {
		return err
	}
	if strings.HasPrefix(relTo, rel+"/") {
		return trErr("não dá para mover uma pasta para dentro dela mesma")
	}
	st, err := os.Stat(f)
	if err != nil {
		return err
	}
	if st2, err := os.Stat(t); err == nil && !os.SameFile(st, st2) {
		return trErr("já existe: {0}", relTo)
	}
	if err := a.needCloud(addr); err != nil {
		return err
	}
	return a.state(addr, project, func(st *syncState) error {
		if _, err := call(addr, token, "POST", itemURL(project, "move", rel)+"&to="+url.QueryEscape(relTo), nil); err != nil {
			return err
		}
		st.moved(rel, relTo)
		return os.Rename(f, t)
	})
}

func (a *App) Delete(addr, token, project, path string) error {
	rel, f, err := item(addr, project, path)
	if err != nil {
		return err
	}
	if err := a.needCloud(addr); err != nil {
		return err
	}
	return a.state(addr, project, func(st *syncState) error {
		if _, err := call(addr, token, "DELETE", fileURL(project, rel), nil); err != nil {
			return err
		}
		st.moved(rel, "")
		return os.RemoveAll(f)
	})
}

type TrashItem struct {
	ID   string `json:"id"`
	Path string `json:"path"`
	Kind string `json:"kind"`
	At   int64  `json:"at"`
}

func (a *App) Trash(addr, token, project string) ([]TrashItem, error) {
	b, err := call(addr, token, "GET", "/api/projects/"+url.PathEscape(project)+"/trash", nil)
	if err != nil {
		return nil, err
	}
	var v []TrashItem
	err = json.Unmarshal(b, &v)
	return v, err
}

func (a *App) Restore(addr, token, project, id string) error {
	_, err := call(addr, token, "POST", "/api/projects/"+url.PathEscape(project)+"/restore?id="+url.QueryEscape(id), nil)
	return err
}

func (a *App) ImportFile(addr, token, project, name, b64 string) error {
	dir, err := projDir(addr, project)
	if err != nil {
		return err
	}
	name, err = cleanRel(name)
	if err != nil {
		return err
	}
	f, err := safe(dir, name)
	if err != nil {
		return err
	}
	data, err := base64.StdEncoding.DecodeString(b64)
	if err != nil {
		return err
	}
	return a.state(addr, project, func(st *syncState) error {
		ok, err := a.cloud(addr, token, "PUT", fileURL(project, name)+"&keep=1", data)
		if err != nil {
			return err
		}
		st.sent(name, data, ok)
		return write(f, data)
	})
}

var saveDialog, openDialog = runtime.SaveFileDialog, runtime.OpenFileDialog

var emit = runtime.EventsEmit

func (a *App) saveAs(project, ext string, make func() ([]byte, error)) (string, error) {
	dst, err := saveDialog(a.ctx, runtime.SaveDialogOptions{
		DefaultFilename: project + "." + ext,
		Filters:         []runtime.FileFilter{{DisplayName: strings.ToUpper(ext) + " (*." + ext + ")", Pattern: "*." + ext}},
	})
	if err != nil || dst == "" {
		return "", err
	}
	data, err := make()
	if err != nil {
		return "", err
	}
	return dst, os.WriteFile(dst, data, 0o644)
}

func (a *App) SaveZip(addr, token, project string) (string, error) {
	return a.saveAs(project, "zip", func() ([]byte, error) {
		tree, err := remoteTree(addr, token, project)
		if err != nil {
			return nil, err
		}
		files := []string{}
		for _, f := range tree {
			files = append(files, f.Path)
		}
		var buf bytes.Buffer
		err = zipFiles(&buf, files, func(f string) ([]byte, error) { return call(addr, token, "GET", fileURL(project, f), nil) })
		return buf.Bytes(), err
	})
}

func (a *App) PickZip() (string, error) {
	return openDialog(a.ctx, runtime.OpenDialogOptions{Filters: []runtime.FileFilter{{DisplayName: "ZIP (*.zip)", Pattern: "*.zip"}}})
}

func readZip(f *zip.File) ([]byte, error) {
	if f.UncompressedSize64 > 100<<20 {
		return nil, trErr("maior que 100 MB")
	}
	r, err := f.Open()
	if err != nil {
		return nil, err
	}
	defer r.Close()
	return io.ReadAll(r)
}

func zipEntries(files []*zip.File) (map[string]*zip.File, error) {
	out, seen, parents := map[string]*zip.File{}, map[string]bool{}, map[string]bool{}
	for _, f := range files {
		name := f.Name
		if !utf8.ValidString(name) {
			name, _ = charmap.CodePage850.NewDecoder().String(name)
		}
		name = strings.ReplaceAll(name, `\`, "/")
		if strings.HasPrefix(name, "__MACOSX/") || path.Base(name) == ".DS_Store" {
			continue
		}
		dir := strings.HasSuffix(name, "/")
		rel, err := cleanRel(strings.TrimSuffix(name, "/"))
		if err != nil {
			return nil, fmt.Errorf("%s: %w", name, err)
		}
		for p := path.Dir(rel); p != "."; p = path.Dir(p) {
			parents[p] = true
		}
		if dir {
			if out[rel] == nil {
				out[rel] = nil
			}
			continue
		}
		key := strings.ToLower(rel)
		if seen[key] {
			return nil, trErr("{0}: há dois arquivos com esse nome no ZIP", rel)
		}
		seen[key] = true
		if _, err := readZip(f); err != nil {
			return nil, trErr("não deu para ler {0}; o ZIP pode estar corrompido ou ter senha ({1})", rel, err)
		}
		out[rel] = f
	}
	for p := range parents {
		if f, ok := out[p]; ok && f == nil {
			delete(out, p)
		}
	}
	if len(out) == 0 {
		return nil, trErr("o ZIP está vazio")
	}
	for p := range out {
		root, _, _ := strings.Cut(p, "/")
		if out[root+"/main.tex"] == nil {
			break
		}
		inner := map[string]*zip.File{}
		for p, f := range out {
			if rest, ok := strings.CutPrefix(p, root+"/"); ok {
				inner[rest] = f
			}
		}
		if len(inner) == len(out) {
			return inner, nil
		}
		break
	}
	return out, nil
}

func (a *App) ImportZip(addr, token, name, file string) error {
	z, err := zip.OpenReader(file)
	if err != nil {
		return trErr("o arquivo não é um ZIP válido")
	}
	defer z.Close()
	entries, err := zipEntries(z.File)
	if err != nil {
		return err
	}
	if err := a.CreateProject(addr, token, name); err != nil {
		return err
	}
	_, err = call(addr, token, "DELETE", fileURL(name, "main.tex"), nil)
	for rel, f := range entries {
		if err != nil {
			break
		}
		if f == nil {
			_, err = call(addr, token, "POST", itemURL(name, "dir", rel), nil)
			continue
		}
		var data []byte
		if data, err = readZip(f); err == nil {
			_, err = call(addr, token, "PUT", fileURL(name, rel), data)
		}
	}
	if err != nil {
		return trErr("a importação parou no meio e “{0}” ficou incompleto no servidor; importe de novo com outro nome ({1})", name, err)
	}
	return nil
}

func (a *App) SavePdf(project, b64 string) (string, error) {
	return a.saveAs(project, "pdf", func() ([]byte, error) { return base64.StdEncoding.DecodeString(b64) })
}

var (
	tectonicOnce sync.Once
	tectonicPath string
	tectonicErr  error
)

func tectonic() (string, error) {
	tectonicOnce.Do(func() {
		base, err := os.UserCacheDir()
		if err != nil {
			tectonicErr = err
			return
		}
		tectonicPath = filepath.Join(base, "HomeTeX", "tectonic.exe")
		tectonicErr = extract(tectonicPath, tectonicExe)
		tools, _ := toolFiles.ReadDir("bin/tools")
		for _, f := range tools {
			if tectonicErr == nil {
				b, _ := toolFiles.ReadFile("bin/tools/" + f.Name())
				tectonicErr = extract(filepath.Join(base, "HomeTeX", "bin", f.Name()), b)
			}
		}
	})
	return tectonicPath, tectonicErr
}

func extract(dst string, data []byte) error {
	if st, err := os.Stat(dst); err == nil && st.Size() == int64(len(data)) {
		return nil
	}
	return write(dst, data)
}

func indexes(tools, base string) (changed bool, log string) {
	dir, name := filepath.Split(base)
	for _, x := range [][3]string{{".nlo", ".nls", "nomencl.ist"}, {".idx", ".ind", ""}, {".glo", ".gls", name + ".ist"}, {".acn", ".acr", name + ".ist"}} {
		in, err := os.ReadFile(base + x[0])
		if err != nil {
			continue
		}
		old, _ := os.ReadFile(base + x[1])
		if len(in) == 0 {
			_ = os.Remove(base + x[1])
		} else {
			args := []string{"-o", name + x[1], "-t", name + ".ilg"}
			if x[2] != "" {
				args = append(args, "-s", x[2])
			}
			c := exec.Command(filepath.Join(tools, "makeindex.exe"), append(args, name+x[0])...)
			c.Dir = dir
			c.Env = append(os.Environ(), "INDEXSTYLE=."+string(os.PathListSeparator)+tools)
			hide(c)
			if out, err := c.CombinedOutput(); err != nil {
				log += fmt.Sprintf("error: makeindex %s: %v\n%s\n", name+x[0], err, out)
			}
		}
		_ = os.Remove(base + x[0])
		now, _ := os.ReadFile(base + x[1])
		changed = changed || !bytes.Equal(old, now)
	}
	_ = os.Remove(base + ".ist")
	return
}

const (
	biberURL = "https://downloads.sourceforge.net/project/biblatex-biber/biblatex-biber/2.17/binaries/Windows/biber-MSWIN64.zip"
	biberSum = "c103bffc5ae0a7f513e7c26b6d394e9be6cf41952959c5d604ee2e6581b5dea2"
)

func installExe(url, sum, dst string, report func(done, total int64)) error {
	b, _, err := fetch(url, report)
	if err != nil {
		return err
	}
	if fmt.Sprintf("%x", sha256.Sum256(b)) != sum {
		return trErr("o arquivo baixado não confere com o original")
	}
	z, err := zip.NewReader(bytes.NewReader(b), int64(len(b)))
	if err != nil {
		return err
	}
	exe, err := fs.ReadFile(z, filepath.Base(dst))
	if err != nil {
		return err
	}
	if err := write(dst+".tmp", exe); err != nil {
		return err
	}
	return os.Rename(dst+".tmp", dst)
}

var docClass = regexp.MustCompile(`(?m)^[^%\n]*\\documentclass`)

func mainFile(dir, file string, tree []string) string {
	isDoc := func(f string) bool {
		b, err := os.ReadFile(filepath.Join(dir, filepath.FromSlash(f)))
		return err == nil && strings.HasSuffix(f, ".tex") && docClass.Match(b)
	}
	if isDoc(file) {
		return file
	}
	if !slices.Contains(tree, "main.tex") {
		tree = slices.SortedStableFunc(slices.Values(tree), func(a, b string) int { return strings.Count(a, "/") - strings.Count(b, "/") })
		if i := slices.IndexFunc(tree, isDoc); i >= 0 {
			return tree[i]
		}
	}
	return "main.tex"
}

func (a *App) Compile(addr, project, file string, chapter bool) (*CompileResult, error) {
	dir, err := projDir(addr, project)
	if err != nil {
		return nil, err
	}
	tree, err := a.LocalTree(addr, project)
	if err != nil {
		return nil, err
	}
	main := mainFile(dir, file, tree)
	if chapter {
		if res, err := a.compileChapter(addr, project, dir, main, file); res != nil || err != nil {
			return res, err
		}
	}
	return a.compileIn(dir, main)
}

func (a *App) compileIn(dir, main string, extra ...string) (*CompileResult, error) {
	exe, err := tectonic()
	if err != nil {
		return nil, err
	}
	pdfPath := filepath.Join(dir, strings.TrimSuffix(filepath.FromSlash(main), ".tex")+".pdf")
	syncPath := strings.TrimSuffix(pdfPath, ".pdf") + ".synctex.gz"
	tools := filepath.Join(filepath.Dir(exe), "bin")
	var count int64
	run := func() ([]byte, error) {
		_ = os.Remove(syncPath)
		_ = os.Remove(pdfPath)
		c := exec.Command(exe, append(append([]string{"-X", "compile", "--keep-logs", "--synctex", "-Z", "continue-on-errors"}, extra...), main)...)
		c.Dir = dir
		c.Env = append(os.Environ(), "PATH="+tools+string(os.PathListSeparator)+os.Getenv("PATH"))
		hide(c)
		log := &downloads{report: func(file string) {
			count++
			a.installing(file)(count, 0)
		}}
		c.Stdout, c.Stderr = log, log
		err := c.Run()
		return log.out.Bytes(), err
	}
	out, runErr := run()
	biber := filepath.Join(tools, "biber.exe")
	if _, err := os.Stat(biber); err != nil && runErr != nil && bytes.Contains(out, []byte("Running external tool biber")) {
		if err := installExe(biberURL, biberSum, biber, a.installing("biber")); err != nil {
			return nil, trErr("a bibliografia precisa do biber e não deu para instalá-lo: {0}", err)
		}
		out, runErr = run()
	}
	for i := 0; runErr == nil; i++ {
		changed, log := indexes(tools, strings.TrimSuffix(pdfPath, ".pdf"))
		if !changed || i == 2 {
			out = append(out, log...)
			break
		}
		out, runErr = run()
	}
	res := &CompileResult{Ok: runErr == nil, Log: string(out), Main: main}
	if pdf, err := os.ReadFile(pdfPath); err == nil {
		res.Pdf = base64.StdEncoding.EncodeToString(pdf)
		if b, err := os.ReadFile(syncPath); err == nil {
			res.Sync = base64.StdEncoding.EncodeToString(b)
		}
	}
	return res, nil
}
