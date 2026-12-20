package main

import (
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"unsafe"

	"golang.org/x/sys/windows"
)

var zoteroAPI = "https://api.zotero.org"

type zoteroAccount struct {
	Key  string `json:"key"`
	User int64  `json:"user"`
	Name string `json:"name"`
}

type ZoteroRef struct {
	Key   string `json:"key"`
	Title string `json:"title"`
	Who   string `json:"who"`
	Year  string `json:"year"`
	Bib   string `json:"bib"`
}

func protect(data []byte, crypt func(in, out *windows.DataBlob) error) ([]byte, error) {
	if len(data) == 0 {
		return nil, errors.New("vazio")
	}
	in, out := windows.DataBlob{Size: uint32(len(data)), Data: &data[0]}, windows.DataBlob{}
	if err := crypt(&in, &out); err != nil {
		return nil, err
	}
	defer windows.LocalFree(windows.Handle(unsafe.Pointer(out.Data)))
	return append([]byte{}, unsafe.Slice(out.Data, out.Size)...), nil
}

func zoteroFile() (string, error) {
	base, err := os.UserConfigDir()
	return filepath.Join(base, "HomeTeX", "zotero.key"), err
}

func readZotero() (z zoteroAccount) {
	f, err := zoteroFile()
	if err != nil {
		return
	}
	b, _ := os.ReadFile(f)
	b, err = protect(b, func(in, out *windows.DataBlob) error {
		return windows.CryptUnprotectData(in, nil, nil, 0, nil, windows.CRYPTPROTECT_UI_FORBIDDEN, out)
	})
	if err == nil {
		_ = json.Unmarshal(b, &z)
	}
	return
}

func zoteroGet(key, path string) ([]byte, error) {
	req, err := http.NewRequest("GET", zoteroAPI+path, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Zotero-API-Version", "3")
	req.Header.Set("Zotero-API-Key", key)
	res, err := cli.Do(req)
	if err != nil {
		return nil, trErr("sem conexão com o Zotero: {0}", err)
	}
	defer res.Body.Close()
	switch res.StatusCode {
	case 200:
		b, err := io.ReadAll(res.Body)
		if err != nil {
			return nil, trErr("sem conexão com o Zotero: {0}", err)
		}
		return b, nil
	case 401, 403, 404:
		return nil, trErr("o Zotero recusou a chave; confira se ela existe e permite ler a biblioteca")
	case 429, 503:
		return nil, trErr("o Zotero pediu para esperar; tente de novo em instantes")
	}
	return nil, trErr("o Zotero respondeu com erro: {0}", res.Status)
}

func (a *App) ZoteroUser() string { return readZotero().Name }

func (a *App) ZoteroForget() error {
	f, err := zoteroFile()
	if err != nil {
		return err
	}
	if err := os.Remove(f); !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	return nil
}

func (a *App) ZoteroConnect(key string) (string, error) {
	key = strings.TrimSpace(key)
	b, err := zoteroGet(key, "/keys/current")
	if err != nil {
		return "", err
	}
	var j struct {
		UserID   int64
		Username string
		Access   struct{ User struct{ Library bool } }
	}
	if json.Unmarshal(b, &j) != nil || j.UserID == 0 || !j.Access.User.Library {
		return "", trErr("o Zotero recusou a chave; confira se ela existe e permite ler a biblioteca")
	}
	z := zoteroAccount{key, j.UserID, j.Username}
	if z.Name == "" {
		z.Name = strconv.FormatInt(z.User, 10)
	}
	b, _ = json.Marshal(z)
	b, err = protect(b, func(in, out *windows.DataBlob) error {
		return windows.CryptProtectData(in, nil, nil, 0, nil, windows.CRYPTPROTECT_UI_FORBIDDEN, out)
	})
	if err != nil {
		return "", err
	}
	f, err := zoteroFile()
	if err != nil {
		return "", err
	}
	return z.Name, write(f, b)
}

func (a *App) ZoteroSearch(query, format string) ([]ZoteroRef, error) {
	if format != "biblatex" {
		format = "bibtex"
	}
	z := readZotero()
	q := url.Values{"itemType": {"-attachment || note"}, "include": {"data," + format}, "limit": {"25"}, "sort": {"dateModified"}}
	if query = strings.TrimSpace(query); query != "" {
		q.Set("q", query)
		q.Set("qmode", "titleCreatorYear")
	}
	b, err := zoteroGet(z.Key, "/users/"+strconv.FormatInt(z.User, 10)+"/items/top?"+q.Encode())
	if err != nil {
		return nil, err
	}
	var items []struct {
		Key  string
		Meta struct{ CreatorSummary, ParsedDate string }
		Data struct{ Title, CaseName, NameOfAct, Subject string }

		Bibtex, Biblatex string
	}
	if err := json.Unmarshal(b, &items); err != nil {
		return nil, err
	}
	out := []ZoteroRef{}
	for _, it := range items {
		year, _, _ := strings.Cut(it.Meta.ParsedDate, "-")
		out = append(out, ZoteroRef{it.Key, it.Data.Title + it.Data.CaseName + it.Data.NameOfAct + it.Data.Subject, it.Meta.CreatorSummary, year, it.Bibtex + it.Biblatex})
	}
	return out, nil
}
