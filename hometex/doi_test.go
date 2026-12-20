package main

import (
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestDoi(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/10.1002/(SICI)1<1::A>3;2-2":
			http.Redirect(w, r, "/ok", 302)
		case "/ok":
			if r.Header.Get("Accept") != "application/x-bibtex" {
				t.Error("perdeu o Accept no redirecionamento")
			}
			io.WriteString(w, " @article{a, title={x}}")
		case "/10.1000/html":
			io.WriteString(w, "<html>")
		case "/10.1000/outro":
			http.Redirect(w, r, "https://exemplo.invalid/", 302)
		case "/10.1000/erro":
			w.WriteHeader(500)
		default:
			w.WriteHeader(404)
		}
	}))
	defer srv.Close()
	defer func(old string) { doiURL = old }(doiURL)
	doiURL = srv.URL + "/"
	a := &App{}
	if b, err := a.DoiBib("10.1002/(SICI)1<1::A>3;2-2"); err != nil || b != " @article{a, title={x}}" {
		t.Fatal(b, err)
	}
	for _, d := range []string{"10.1000/html", "10.1000/outro", "10.1000/erro", "10.1000/nada", "abc", "../x", ""} {
		if b, err := a.DoiBib(d); err == nil {
			t.Error(d, b)
		}
	}
}
