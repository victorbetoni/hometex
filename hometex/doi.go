package main

import (
	"errors"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"
)

var doiURL = "https://doi.org/"

var isDoi = regexp.MustCompile(`^10\.\d{4,9}/\S+$`)

var doiClient = &http.Client{Timeout: 30 * time.Second, Transport: quick,
	CheckRedirect: func(req *http.Request, via []*http.Request) error {
		if len(via) >= 10 || req.URL.Scheme != via[0].URL.Scheme {
			return errors.New(req.URL.Host)
		}
		return nil
	}}

func (a *App) DoiBib(doi string) (string, error) {
	if !isDoi.MatchString(doi) {
		return "", trErr("DOI não encontrado: {0}", doi)
	}
	req, err := http.NewRequest("GET", doiURL+strings.ReplaceAll(url.PathEscape(doi), "%2F", "/"), nil)
	if err != nil {
		return "", err
	}
	req.Header.Set("Accept", "application/x-bibtex")
	res, err := doiClient.Do(req)
	if err != nil {
		return "", trErr("sem conexão com o serviço de DOI: {0}", err)
	}
	defer res.Body.Close()
	if res.StatusCode == 404 {
		return "", trErr("DOI não encontrado: {0}", doi)
	}
	if res.StatusCode != 200 {
		return "", trErr("o serviço de DOI respondeu com erro: {0}", res.Status)
	}
	b, err := io.ReadAll(io.LimitReader(res.Body, 1<<20))
	if err != nil {
		return "", trErr("sem conexão com o serviço de DOI: {0}", err)
	}
	if !strings.HasPrefix(strings.TrimSpace(string(b)), "@") {
		return "", trErr("este DOI não oferece a referência pronta: {0}", doi)
	}
	return string(b), nil
}
