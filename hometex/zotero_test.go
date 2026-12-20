package main

import (
	"bytes"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
)

func TestZotero(t *testing.T) {
	t.Setenv("APPDATA", t.TempDir())
	loadLang()
	status, access := 200, "true"
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if status == 302 {
			http.Redirect(w, r, "https://exemplo.invalid/", 302)
			return
		}
		if r.Header.Get("Zotero-API-Key") != "segredo123" {
			http.Error(w, "Invalid key", 403)
			return
		}
		if status != 200 {
			w.WriteHeader(status)
			return
		}
		if r.URL.Path == "/keys/current" {
			io.WriteString(w, `{"key":"segredo123","userID":42,"username":"ana","access":{"user":{"library":`+access+`}}}`)
			return
		}
		q := r.URL.Query()
		if r.URL.Path != "/users/42/items/top" || q.Get("q") != "redes & grafos" || q.Get("include") != "data,bibtex" {
			t.Errorf("pedido errado: %s", r.URL)
		}
		io.WriteString(w, `[{"key":"AB12","meta":{"creatorSummary":"Souza","parsedDate":"2020-05"},"data":{"title":"Redes"},"bibtex":"@book{souza,\n}"},{"key":"CD34","meta":{"numChildren":0},"data":{"caseName":"A v. B"},"bibtex":""}]`)
	}))
	defer srv.Close()
	defer func(old string) { zoteroAPI = old }(zoteroAPI)
	zoteroAPI = srv.URL
	a := &App{}

	if _, err := a.ZoteroConnect("errada"); err == nil || a.ZoteroUser() != "" {
		t.Fatal("aceitou chave errada")
	}
	access = "false"
	if _, err := a.ZoteroConnect("segredo123"); err == nil {
		t.Fatal("aceitou chave sem leitura")
	}
	access = "true"
	if n, err := a.ZoteroConnect(" segredo123\n"); err != nil || n != "ana" || a.ZoteroUser() != "ana" {
		t.Fatal(n, err)
	}
	f, _ := zoteroFile()
	if b, err := os.ReadFile(f); err != nil || bytes.Contains(b, []byte("segredo")) {
		t.Fatal("chave legível no disco", err)
	}
	r, err := a.ZoteroSearch(" redes & grafos ", "x")
	if err != nil || len(r) != 2 || r[0] != (ZoteroRef{"AB12", "Redes", "Souza", "2020", "@book{souza,\n}"}) || r[1].Title != "A v. B" {
		t.Fatal(r, err)
	}
	for _, status = range []int{302, 429, 500} {
		if _, err := a.ZoteroSearch("redes & grafos", ""); err == nil || strings.Contains(err.Error(), "segredo") {
			t.Fatal(status, err)
		}
	}
	if a.ZoteroForget() != nil || a.ZoteroForget() != nil || a.ZoteroUser() != "" {
		t.Fatal("não esqueceu a chave")
	}
}
