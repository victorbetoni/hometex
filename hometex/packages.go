package main

import (
	"archive/tar"
	"bufio"
	"bytes"
	"crypto/sha512"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/ulikunitz/xz"
)

const (
	tlnet    = "https://mirror.ctan.org/systems/texlive/tlnet"
	tlpdb    = "/tlpkg/texlive.tlpdb.xz"
	ctanList = "https://ctan.org/json/2.0/packages"
)

type Package struct {
	Name string `json:"name"`
	Desc string `json:"desc"`
	Main bool   `json:"main"`
	New  bool   `json:"new"`
}

type tlPackage struct {
	name, catalogue, sum string
	stys                 []string
}

func (a *App) installing(name string) func(done, total int64) {
	return func(done, total int64) { emit(a.ctx, "install", name, done, total) }
}

type meter struct {
	io.Reader
	done, total int64
	report      func(done, total int64)
}

func (m *meter) Read(p []byte) (int, error) {
	n, err := m.Reader.Read(p)
	before := m.done
	m.done += int64(n)
	if m.total > 0 && m.done*100/m.total != before*100/m.total {
		m.report(m.done, m.total)
	}
	return n, err
}

type downloads struct {
	out    bytes.Buffer
	seen   int
	report func(file string)
}

func (d *downloads) Write(p []byte) (int, error) {
	n, err := d.out.Write(p)
	for {
		line, _, ok := bytes.Cut(d.out.Bytes()[d.seen:], []byte("\n"))
		if !ok {
			return n, err
		}
		d.seen += len(line) + 1
		if f, ok := strings.CutPrefix(strings.TrimSpace(string(line)), "note: downloading "); ok {
			d.report(f)
		}
	}
}

func fetch(url string, report func(done, total int64)) ([]byte, string, error) {
	res, err := (&http.Client{Timeout: 15 * time.Minute}).Get(url)
	if err != nil {
		return nil, "", err
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return nil, "", errors.New(res.Status)
	}
	report(0, max(res.ContentLength, 1))
	b, err := io.ReadAll(&meter{Reader: io.LimitReader(res.Body, 100<<20), total: res.ContentLength, report: report})
	return b, res.Request.URL.String(), err
}

func (a *App) fetchWeekly(name, url string) ([]byte, error) {
	base, err := os.UserCacheDir()
	if err != nil {
		return nil, err
	}
	file := filepath.Join(base, "HomeTeX", name)
	st, err := os.Stat(file)
	if err == nil && time.Since(st.ModTime()) < 7*24*time.Hour {
		return os.ReadFile(file)
	}
	b, _, ferr := fetch(url, a.installing(tr("lista de pacotes")))
	if ferr == nil {
		return b, write(file, b)
	}
	if err == nil {
		return os.ReadFile(file)
	}
	return nil, trErr("não deu para baixar a lista de pacotes: {0}", ferr)
}

var styPath = regexp.MustCompile(`^ (?:RELOC|texmf-dist)/tex/(?:latex|generic|xelatex)/\S*?([^/\s]+)\.sty$`)

func parseTlpdb(compressed []byte) ([]tlPackage, error) {
	r, err := xz.NewReader(bytes.NewReader(compressed))
	if err != nil {
		return nil, err
	}
	out, p := []tlPackage{}, tlPackage{}
	sc := bufio.NewScanner(r)
	sc.Buffer(nil, 1<<20)
	for sc.Scan() {
		key, val, _ := strings.Cut(sc.Text(), " ")
		switch key {
		case "name":
			p = tlPackage{name: val, catalogue: val}
		case "catalogue":
			p.catalogue = val
		case "containerchecksum":
			p.sum = val
		case "":
			if m := styPath.FindStringSubmatch(sc.Text()); m != nil {
				p.stys = append(p.stys, m[1])
			} else if val == "" && len(p.stys) > 0 {
				out = append(out, p)
				p = tlPackage{}
			}
		}
	}
	if len(p.stys) > 0 {
		out = append(out, p)
	}
	return out, sc.Err()
}

func bundled() (map[string]bool, error) {
	exe, err := tectonic()
	if err != nil {
		return nil, err
	}
	run := func(args ...string) ([]byte, error) {
		c := exec.Command(exe, append([]string{"-X"}, args...)...)
		hide(c)
		return c.Output()
	}
	if _, err := run("bundle", "cat", "nomencl.ist"); err != nil {
		return nil, trErr("o compilador não conseguiu baixar a lista de arquivos dele")
	}
	dir, err := run("show", "user-cache-dir")
	if err != nil {
		return nil, err
	}
	index, _ := filepath.Glob(filepath.Join(strings.TrimSpace(string(dir)), "data", "*.index"))
	have := map[string]bool{}
	for _, f := range index {
		b, err := os.ReadFile(f)
		if err != nil {
			return nil, err
		}
		for _, l := range strings.Split(string(b), "\n") {
			if n, _, _ := strings.Cut(l, " "); strings.HasSuffix(n, ".sty") {
				have[strings.TrimSuffix(path.Base(n), ".sty")] = true
			}
		}
	}
	if len(have) == 0 {
		return nil, trErr("a lista de arquivos do compilador não foi encontrada")
	}
	return have, nil
}

var tag = regexp.MustCompile(`<[^>]*>`)

func (a *App) Packages() ([]Package, error) {
	have, err := bundled()
	if err != nil {
		return nil, err
	}
	db, err := a.fetchWeekly("texlive.tlpdb.xz", tlnet+tlpdb)
	if err != nil {
		return nil, err
	}
	pkgs, err := parseTlpdb(db)
	if err != nil {
		return nil, err
	}
	desc := map[string]string{}
	if b, err := a.fetchWeekly("ctan.json", ctanList); err == nil {
		var list []struct{ Key, Caption string }
		_ = json.Unmarshal(b, &list)
		for _, p := range list {
			desc[p.Key] = html.UnescapeString(tag.ReplaceAllString(p.Caption, ""))
		}
	}
	out, seen := []Package{}, map[string]bool{}
	for _, p := range pkgs {
		hasMain := slices.Contains(p.stys, p.name)
		for _, s := range p.stys {
			if !seen[s] {
				seen[s] = true
				out = append(out, Package{s, desc[p.catalogue], s == p.name || !hasMain, !have[s]})
			}
		}
	}
	return out, nil
}

var requires = regexp.MustCompile(`(?m)^[^%\n]*?\\(?:RequirePackage|usepackage)(?:WithOptions)?\s*(?:\[[^\]]*\])?\s*\{([^}#\\]+)\}`)

func texFiles(archive []byte) (map[string][]byte, error) {
	x, err := xz.NewReader(bytes.NewReader(archive))
	if err != nil {
		return nil, err
	}
	out, t := map[string][]byte{}, tar.NewReader(x)
	for {
		h, err := t.Next()
		if err == io.EOF {
			return out, nil
		}
		if err != nil {
			return nil, err
		}
		if h.Typeflag == tar.TypeReg && strings.HasPrefix(strings.TrimPrefix(h.Name, "texmf-dist/"), "tex/") {
			if out[path.Base(h.Name)], err = io.ReadAll(t); err != nil {
				return nil, err
			}
		}
	}
}

func (a *App) InstallPackage(addr, token, project, dir, name string) error {
	root, err := projDir(addr, project)
	if err != nil {
		return err
	}
	if err := a.needCloud(addr); err != nil {
		return err
	}
	have, err := bundled()
	if err != nil {
		return err
	}
	db, from, err := fetch(tlnet+tlpdb, a.installing(tr("lista de pacotes")))
	if err != nil {
		return trErr("sem acesso ao repositório de pacotes: {0}", err)
	}
	mirror := strings.TrimSuffix(from, tlpdb)
	pkgs, err := parseTlpdb(db)
	if err != nil {
		return err
	}
	owner := map[string]tlPackage{}
	for _, p := range pkgs {
		for _, s := range p.stys {
			if _, ok := owner[s]; !ok {
				owner[s] = p
			}
		}
	}
	if _, ok := owner[name]; !ok {
		return trErr("o pacote {0} não existe mais no repositório", name)
	}
	files := map[string][]byte{}
	for todo := []string{name}; len(todo) > 0; todo = todo[1:] {
		p, ok := owner[todo[0]]
		if !ok || have[todo[0]] {
			continue
		}
		b, _, err := fetch(mirror+"/archive/"+p.name+".tar.xz", a.installing(p.name))
		if err != nil {
			return fmt.Errorf("%s: %w", p.name, err)
		}
		if fmt.Sprintf("%x", sha512.Sum512(b)) != p.sum {
			return fmt.Errorf("%s: %w", p.name, trErr("o arquivo baixado não confere com o original"))
		}
		got, err := texFiles(b)
		if err != nil {
			return err
		}
		for _, s := range p.stys {
			have[s] = true
		}
		for f, data := range got {
			files[f] = data
			if strings.HasSuffix(f, ".sty") {
				for _, m := range requires.FindAllStringSubmatch(string(data), -1) {
					for _, r := range strings.Split(m[1], ",") {
						todo = append(todo, strings.TrimSpace(r))
					}
				}
			}
		}
	}
	for f, data := range files {
		rel := path.Join(dir, f)
		dst, err := safe(root, rel)
		if err != nil {
			return err
		}
		if _, err := os.Stat(dst); err == nil {
			continue
		}
		if err := a.state(addr, project, func(st *syncState) error {
			if _, err := call(addr, token, "PUT", fileURL(project, rel), data); err != nil {
				return err
			}
			st.sent(rel, data, true)
			return write(dst, data)
		}); err != nil {
			return err
		}
	}
	return nil
}
