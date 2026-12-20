package main

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

type fakeServer struct {
	files map[string]string
	down  bool
	puts  int
}

func (s *fakeServer) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if s.down {
		panic(http.ErrAbortHandler)
	}
	p, kind := r.URL.Query().Get("path"), r.URL.Path[strings.LastIndex(r.URL.Path, "/")+1:]
	switch {
	case kind == "tree":
		out := []entry{}
		for f := range s.files {
			out = append(out, entry{f})
		}
		json.NewEncoder(w).Encode(out)
	case kind == "dir":
		s.files[p+"/"] = ""
	case kind == "move":
		s.files[r.URL.Query().Get("to")] = s.files[p]
		delete(s.files, p)
	case r.Method == "GET":
		io.WriteString(w, s.files[p])
	case r.Method == "DELETE":
		delete(s.files, p)
	default:
		b, _ := io.ReadAll(r.Body)
		s.files[p] = string(b)
		if s.puts--; s.puts == 0 {
			s.down = true
		}
	}
}

func TestOffline(t *testing.T) {
	t.Setenv("AppData", t.TempDir())
	events := 0
	old := emit
	emit = func(context.Context, string, ...any) { events++ }
	defer func() { emit = old }()
	fake := &fakeServer{files: map[string]string{"main.tex": "m1", "cap/a.tex": "a1", "cap/": "", "b.tex": "b1", "c.tex": "c1", "fig.pdf": "p1"}}
	srv := httptest.NewServer(fake)
	defer srv.Close()
	a := &App{}
	open := func() *SyncResult {
		t.Helper()
		r, err := a.OpenProject(srv.URL, "t", "p")
		if err != nil {
			t.Fatal(err)
		}
		return r
	}
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	save := func(f, s string) { t.Helper(); must(a.Save(srv.URL, "t", "p", f, s)) }
	is := func(f, here, there string) {
		t.Helper()
		if s, _ := a.ReadFile(srv.URL, "p", f); s != here || fake.files[f] != there {
			t.Errorf("%s: aqui %q, servidor %q", f, s, fake.files[f])
		}
	}

	fake.down = true
	if _, err := a.OpenProject(srv.URL, "t", "p"); err == nil || a.isOffline(srv.URL) {
		t.Error("abriu sem nunca ter baixado")
	}
	fake.down = false
	open()
	save("main.tex", "m2")
	is("main.tex", "m2", "m2")

	fake.down = true
	save("main.tex", "m3")
	save("b.tex", "b-aqui")
	save("c.tex", "c-aqui")
	_, err := a.CreateFile(srv.URL, "t", "p", "novo/n.tex")
	must(err)
	must(a.CreateDir(srv.URL, "t", "p", "vazia"))
	must(a.ImportFile(srv.URL, "t", "p", "imagens/x.pdf", base64.StdEncoding.EncodeToString([]byte("pdf"))))
	if a.Move(srv.URL, "t", "p", "main.tex", "z.tex") == nil || a.Delete(srv.URL, "t", "p", "main.tex") == nil {
		t.Error("moveu ou excluiu sem conexão")
	}
	if events != 1 {
		t.Errorf("%d avisos de queda", events)
	}
	a = &App{}
	if ps, err := a.Projects(srv.URL, "t"); err != nil || !slices.Equal(ps, []string{"p"}) {
		t.Error(ps, err)
	}
	if ps := localProjects("https://outro"); len(ps) != 0 {
		t.Error("projeto de outro servidor:", ps)
	}
	if r := open(); !r.Offline || !slices.Contains(r.Files, "novo/n.tex") {
		t.Error(r)
	}
	is("main.tex", "m3", "m2")

	fake.files["b.tex"], fake.files["d.tex"] = "b-la", "d1"
	delete(fake.files, "c.tex")
	delete(fake.files, "cap/a.tex")
	delete(fake.files, "cap/")

	fake.down, fake.puts = false, 1
	first := open()
	fake.down, fake.puts = false, 0
	r := open()
	if !first.Offline || r.Offline || a.isOffline(srv.URL) {
		t.Error("estado da conexão", first, r)
	}
	copies := []string{}
	for f, s := range fake.files {
		if strings.Contains(f, "conflito") {
			copies = append(copies, f)
			is(f, "b-la", s)
		}
	}
	if len(copies) != 1 || !strings.HasPrefix(copies[0], "b.tex.conflito-") || !strings.HasSuffix(copies[0], ".txt") {
		t.Error("cópias", copies)
	}
	if n := len(first.Conflicts) + len(r.Conflicts); n != 1 {
		t.Error("avisos de conflito", first.Conflicts, r.Conflicts)
	}
	is("main.tex", "m3", "m3")
	is("b.tex", "b-aqui", "b-aqui")
	is("c.tex", "c-aqui", "c-aqui")
	is("d.tex", "d1", "d1")
	is("novo/n.tex", "", "")
	is("imagens/x.pdf", "pdf", "pdf")
	if _, ok := fake.files["vazia/"]; !ok {
		t.Error("pasta criada sem conexão não chegou ao servidor")
	}
	if slices.Contains(r.Files, "cap/a.tex") {
		t.Error("o que foi excluído no servidor continua aqui")
	}

	fake.files["main.tex"] = "m4"
	if r := open(); !slices.Equal(r.Changed, []string{"main.tex"}) || len(r.Conflicts) != 0 {
		t.Error(r)
	}
	is("main.tex", "m4", "m4")

	must(a.Move(srv.URL, "t", "p", "d.tex", "e.tex"))
	fake.down = true
	save("e.tex", "e2")
	fake.down = false
	open()
	is("e.tex", "e2", "e2")

	name, err := a.Fork(srv.URL, "t", "p", "main.tex")
	must(err)
	is(name, "m4", "m4")

	dir, _ := projDir(srv.URL, "p")
	must(os.Remove(syncFile(dir)))
	must(write(filepath.Join(dir, "e.tex"), []byte("perdido?")))
	open()
	is("e.tex", "e2", "e2")
	got, _ := filepath.Glob(filepath.Join(dir, "..", "..", "removidos", "*", "e.tex"))
	if len(got) != 1 {
		t.Error("a versão local sumiu", got)
	}
}

func TestSpell(t *testing.T) {
	a := &App{}
	langs, err := a.SpellLangs()
	if err != nil || len(langs) == 0 {
		t.Skip("Windows sem corretor: ", err)
	}
	if _, err := a.Spell("xx-XX", []string{"a"}); err == nil {
		t.Error("aceitou idioma que não existe")
	}
	if !slices.Contains(langs, "en-US") {
		t.Skip(langs)
	}
	bad, err := a.Spell("en-US", []string{"house", "houze", "the", "wrogn"})
	if err != nil || !slices.Equal(bad, []string{"houze", "wrogn"}) {
		t.Error(bad, err)
	}
	if s, err := a.Suggest("en-US", "houze"); err != nil || !slices.Contains(s, "house") {
		t.Error(s, err)
	}
}
