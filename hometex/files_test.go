package main

import (
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"
)

func TestOnlyChapter(t *testing.T) {
	have := map[string]string{
		"main.tex":     "\\documentclass{report}\n%\\input{cap/um}\n\\begin{document}\n\\input{capa}\n\\input{cap/um}\n\\include{cap/dois}\n\\end{document}\n",
		"capa.tex":     "Capa",
		"cap/um.tex":   "% nota\n\\chapter{Um}\n\\input{cap/sub}",
		"cap/sub.tex":  "texto",
		"cap/dois.tex": "\\chapter{Dois}",
	}
	text, chapter, parts := onlyChapter("main.tex", "cap/sub.tex", have)
	want := "\\documentclass{report}\n%\\input{cap/um}\n\\includeonly{cap/um}\\begin{document}\n\\input{capa}\n\\include{cap/um}\n\\include{cap/dois}\n\\end{document}\n"
	if text != want || chapter != "cap/um.tex" || !reflect.DeepEqual(parts["cap/um"], []string{"cap/sub.tex", "cap/um.tex"}) {
		t.Fatalf("%q %s %v", text, chapter, parts)
	}
	for _, f := range []string{"main.tex", "capa.tex", "solto.tex"} {
		if _, c, _ := onlyChapter("main.tex", f, have); c != "" {
			t.Fatalf("%s não é capítulo: %s", f, c)
		}
	}
	if got := noComments(`50\% a % b` + "\n" + `\\% c`); strings.TrimRight(got, " ") != `50\% a    `+"\n"+`\\` && !strings.HasPrefix(got, `50\% a  `) {
		t.Fatalf("%q", got)
	}
}

func TestMirror(t *testing.T) {
	src, dst := t.TempDir(), t.TempDir()
	for f, d := range map[string]string{"main.tex": src, "velho.tex": dst, "main.aux": dst, "main.lof": dst} {
		if err := os.WriteFile(filepath.Join(d, f), nil, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	if err := mirror(src, dst, []string{"main.tex"}); err != nil {
		t.Fatal(err)
	}
	if got, _ := walkFiles(dst); !reflect.DeepEqual(got, []string{"main.aux", "main.lof", "main.tex"}) {
		t.Fatalf("%v", got)
	}
	from, to := filepath.Join(src, "main.tex"), filepath.Join(dst, "main.tex")
	st, _ := os.Stat(from)
	for i, want := range []string{"cópia", "novo!!"} {
		if err := os.WriteFile(from, []byte("novo!!"), 0o644); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(to, []byte("cópia"), 0o644); err != nil {
			t.Fatal(err)
		}
		_ = os.Chtimes(from, st.ModTime(), st.ModTime().Add(time.Duration(i)*time.Second))
		_ = os.Chtimes(to, st.ModTime(), st.ModTime())
		if err := mirror(src, dst, []string{"main.tex"}); err != nil {
			t.Fatal(err)
		}
		if b, _ := os.ReadFile(to); string(b) != want {
			t.Fatalf("%d: %s", i, b)
		}
	}
}

func TestAdopt(t *testing.T) {
	base := t.TempDir()
	t.Setenv("APPDATA", base)
	base = filepath.Join(base, "HomeTeX")
	for f, s := range map[string]string{
		"projects/tese/cap/a.tex": "não enviado", "sync/tese.json": `{"addr":"https://Latex.x.dev","full":true,"base":{"cap/a.tex":"1"}}`,
		"projects/nota/main.tex": "b", "sync/nota.json": `{"addr":"http://localhost:8080","full":true,"base":{}}`,
		"projects/solto/main.tex": "c",
	} {
		if err := write(filepath.Join(base, filepath.FromSlash(f)), []byte(s)); err != nil {
			t.Fatal(err)
		}
	}
	a := &App{}
	if s, err := a.ReadFile("http://latex.x.dev", "tese", "cap/a.tex"); s != "não enviado" {
		t.Fatal(s, err)
	}
	if s, err := a.ReadFile("http://localhost:8080", "nota", "main.tex"); s != "b" {
		t.Fatal(s, err)
	}
	if _, err := a.ReadFile("http://localhost:8080", "tese", "cap/a.tex"); err == nil {
		t.Fatal("servidores misturados")
	}
	if ps := localProjects("https://latex.x.dev"); !reflect.DeepEqual(ps, []string{"tese"}) {
		t.Fatal(ps)
	}
	if _, err := os.Stat(filepath.Join(base, "projects", "solto", "main.tex")); err != nil {
		t.Fatal(err)
	}
	if got, _ := filepath.Glob(filepath.Join(base, "sync", "*")); len(got) != 0 {
		t.Fatal(got)
	}
}
