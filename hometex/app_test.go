package main

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/ulikunitz/xz"
	"golang.org/x/sys/windows/registry"
)

func TestCleanRel(t *testing.T) {
	for in, want := range map[string]string{
		"a.tex": "a.tex", "/blabla/bla/arquivo.txt": "blabla/bla/arquivo.txt", `\img\a b.png `: "img/a b.png", ".latexmkrc": ".latexmkrc",
		"": "", "/": "", "../x": "", "a/../x": "", "a//b": "", "a/": "", "C:/x": "", "x.": "", "a /b": "",
	} {
		got, err := cleanRel(in)
		if got != want || (err == nil) != (want != "") {
			t.Errorf("cleanRel(%q) = %q, %v", in, got, err)
		}
	}
}

func TestZipEntries(t *testing.T) {
	for _, c := range []struct{ in, want string }{
		{"main.tex cap/ cap/a.tex vazia/ vazia/x/ __MACOSX/._a img/.DS_Store", "cap/a.tex main.tex vazia/x/"},
		{"proj/ proj/main.tex proj/cap/a.tex proj/vazia/", "cap/a.tex main.tex vazia/"},
		{"proj/main.tex leia.md", "leia.md proj/main.tex"},
		{"cap/a.tex cap/b.tex", "cap/a.tex cap/b.tex"},
		{"cap\\a.tex se\x87\xc6o.tex", "cap/a.tex seção.tex"},
		{"ok.tex ../fora.tex", "!fora.tex"}, {"a/../../x", "!inválido"}, {"C:/x", "!inválido"},
		{"a.tex A.tex", "!dois arquivos"}, {"__MACOSX/x", "!vazio"}, {"", "!vazio"},
	} {
		var buf bytes.Buffer
		w := zip.NewWriter(&buf)
		for _, n := range strings.Fields(c.in) {
			w.Create(n)
		}
		w.Close()
		r, _ := zip.NewReader(bytes.NewReader(buf.Bytes()), int64(buf.Len()))
		m, err := zipEntries(r.File)
		if e, ok := strings.CutPrefix(c.want, "!"); ok {
			if err == nil || !strings.Contains(err.Error(), e) {
				t.Errorf("%q: erro %v, esperava %q", c.in, err, e)
			}
			continue
		}
		got := []string{}
		for p, f := range m {
			if f == nil {
				p += "/"
			}
			got = append(got, p)
		}
		slices.Sort(got)
		if s := strings.Join(got, " "); err != nil || s != c.want {
			t.Errorf("%q: %q, %v; esperava %q", c.in, s, err, c.want)
		}
	}
}

func TestInstallExe(t *testing.T) {
	var buf bytes.Buffer
	z := zip.NewWriter(&buf)
	f, _ := z.Create("x.exe")
	f.Write([]byte("oi"))
	z.Close()
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.Write(buf.Bytes()) }))
	defer s.Close()
	dst, last := filepath.Join(t.TempDir(), "bin", "x.exe"), int64(0)
	if err := installExe(s.URL, "outra soma", dst, func(_, _ int64) {}); err == nil {
		t.Error("aceitou arquivo adulterado")
	}
	if _, err := os.Stat(dst); err == nil {
		t.Error("instalou arquivo adulterado")
	}
	if err := installExe(s.URL, fmt.Sprintf("%x", sha256.Sum256(buf.Bytes())), dst, func(d, n int64) { last = d * 100 / n }); err != nil {
		t.Error(err)
	}
	if last != 100 {
		t.Errorf("progresso parou em %d%%", last)
	}
	if b, _ := os.ReadFile(dst); string(b) != "oi" {
		t.Errorf("conteúdo %q", b)
	}
}

func TestIndexes(t *testing.T) {
	t.Setenv("LocalAppData", t.TempDir())
	exe, err := tectonic()
	if err != nil {
		t.Fatal(err)
	}
	tools, dir := filepath.Join(filepath.Dir(exe), "bin"), filepath.Join(t.TempDir(), "com espaço")
	base := filepath.Join(dir, "tese")
	idx := func(s string) (bool, string) {
		write(base+".nlo", []byte(s))
		changed, log := indexes(tools, base)
		if log != "" {
			t.Error(log)
		}
		b, _ := os.ReadFile(base + ".nls")
		return changed, string(b)
	}
	entry := "\\nomenclatureentry{aDNA@[{DNA}]\\begingroup Ácido|nompageref}{16}\n"
	if changed, out := idx(entry); !changed || !strings.Contains(out, "[{DNA}]\\begingroup Ácido") {
		t.Errorf("lista não gerada: %v %q", changed, out)
	}
	if changed, _ := idx(entry); changed {
		t.Error("recompilaria sem necessidade")
	}
	if changed, out := idx(""); !changed || out != "" {
		t.Errorf("lista antiga ficou: %q", out)
	}
}

func TestTlpdb(t *testing.T) {
	var buf bytes.Buffer
	w, _ := xz.NewWriter(&buf)
	w.Write([]byte("name sem\ncontainerchecksum 0\nrunfiles size=1\n RELOC/tex/lualatex/sem/sem.sty\n\n" +
		"name pgf\ncatalogue PGF\ncontainerchecksum ab\ndocfiles size=1\n RELOC/doc/latex/pgf/x.sty\nrunfiles size=2\n RELOC/tex/latex/pgf/frontendlayer/tikz.sty\n texmf-dist/tex/generic/pgf.sty\n\nname z\ncontainerchecksum cd\n RELOC/tex/latex/z.sty\n"))
	w.Close()
	got, err := parseTlpdb(buf.Bytes())
	if s := fmt.Sprint(got, err); s != "[{pgf PGF ab [tikz pgf]} {z z cd [z]}] <nil>" {
		t.Error(s)
	}
}

func TestMainFile(t *testing.T) {
	dir := t.TempDir()
	write(filepath.Join(dir, "cap.tex"), []byte("% \\documentclass{x}\noi"))
	write(filepath.Join(dir, "tese.tex"), []byte("% modelo\n\\documentclass{x}"))
	write(filepath.Join(dir, "main.tex"), []byte("\\input{tese}"))
	write(filepath.Join(dir, "a", "fig.tex"), []byte("\\documentclass{x}"))
	for _, c := range []struct{ file, tree, want string }{
		{"cap.tex", "cap.tex tese.tex", "tese.tex"},
		{"cap.tex", "cap.tex main.tex tese.tex", "main.tex"},
		{"tese.tex", "cap.tex main.tex tese.tex", "tese.tex"},
		{"cap.tex", "a/fig.tex cap.tex tese.tex", "tese.tex"},
		{"", "a/fig.tex cap.tex", "a/fig.tex"},
		{"cap.tex", "cap.tex", "main.tex"},
	} {
		if got := mainFile(dir, c.file, strings.Fields(c.tree)); got != c.want {
			t.Errorf("%v: %s", c, got)
		}
	}
}

func TestDownloads(t *testing.T) {
	got := []string{}
	d := &downloads{report: func(f string) { got = append(got, f) }}
	for _, p := range []string{"note: Running\nnote: down", "loading a.sty\r\nnote: downloading b.sty\n", "note: downloading sem fim"} {
		io.Copy(d, io.MultiReader(strings.NewReader(p)))
	}
	if s := strings.Join(got, "|"); s != "a.sty|b.sty" || !strings.HasSuffix(d.out.String(), "sem fim") {
		t.Error(s)
	}
}

func TestLang(t *testing.T) {
	langKey = `Software\HomeTeX-teste`
	defer func() {
		registry.DeleteKey(registry.CURRENT_USER, langKey)
		langKey = `Software\HomeTeX`
		langIndex.Store(0)
	}()
	a := &App{}
	if loadLang(); a.Lang() != "pt" {
		t.Error("padrão:", a.Lang())
	}
	if a.SetLang("xx") == nil {
		t.Error("aceitou idioma desconhecido")
	}
	for l, want := range map[string]string{"pt": "já existe: a.tex", "en": "already exists: a.tex", "es": "ya existe: a.tex", "ru": "уже существует: a.tex", "zh": "已存在：a.tex"} {
		if err := a.SetLang(l); err != nil {
			t.Fatal(err)
		}
		langIndex.Store(0)
		loadLang()
		if got := trErr("já existe: {0}", "a.tex").Error(); got != want || a.Lang() != l {
			t.Errorf("%s: %q", l, got)
		}
	}
}

func TestHTTPS(t *testing.T) {
	hits := 0
	h := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { hits++; w.Write([]byte(`{"token":"t"}`)) })
	tls, plain := httptest.NewTLSServer(h), httptest.NewServer(h)
	defer tls.Close()
	defer plain.Close()
	to := httptest.NewServer(http.RedirectHandler(tls.URL+"/api/login", http.StatusPermanentRedirect))
	defer to.Close()
	a := &App{}
	if _, err := a.Login(tls.URL, "x"); err == nil || hits != 0 {
		t.Error("aceitou certificado desconhecido")
	}
	old := cli.Transport
	cli.Transport = tls.Client().Transport
	defer func() { cli.Transport = old }()
	for _, addr := range []string{tls.URL, plain.URL, strings.TrimPrefix(plain.URL, "http://")} {
		if tok, err := a.Login(addr, "x"); tok != "t" {
			t.Error(addr, err)
		}
	}
	if _, err := a.Login(to.URL, "x"); err == nil || !strings.Contains(err.Error(), "conecte em "+tls.URL) || hits != 3 {
		t.Error("seguiu o redirecionamento:", err, hits)
	}
}
