package main

import (
	"bytes"
	"encoding/json"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

type Version struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	At   int64  `json:"at"`
}

type VersionTexts struct {
	Main  string            `json:"main"`
	Texts map[string]string `json:"texts"`
}

var versionID = regexp.MustCompile(`^\d+-[0-9a-f]{8}$`)

func versionsURL(project string) string {
	return "/api/projects/" + url.PathEscape(project) + "/versions"
}

func oldServer(err error) error {
	if err != nil && strings.HasPrefix(err.Error(), "404: not found") {
		return trErr("o servidor precisa ser atualizado para guardar versões")
	}
	return err
}

func (a *App) Versions(addr, token, project string) ([]Version, error) {
	b, err := call(addr, token, "GET", versionsURL(project), nil)
	if err != nil {
		return nil, oldServer(err)
	}
	var v []Version
	err = json.Unmarshal(b, &v)
	return v, err
}

func (a *App) MarkVersion(addr, token, project, name string) error {
	if err := a.needCloud(addr); err != nil {
		return err
	}
	body, _ := json.Marshal(map[string]string{"name": name})
	_, err := call(addr, token, "POST", versionsURL(project), body)
	return oldServer(err)
}

func (a *App) versionDir(addr, token, project, id string) (string, []string, error) {
	if id == "" {
		dir, err := projDir(addr, project)
		if err != nil {
			return "", nil, err
		}
		files, err := projectFiles(dir)
		return dir, files, err
	}
	if !versionID.MatchString(id) {
		return "", nil, trErr("caminho inválido")
	}
	if _, err := projDir(addr, project); err != nil {
		return "", nil, err
	}
	dir, err := cacheDir("versoes", serverKey(addr), project, id)
	if err != nil {
		return "", nil, err
	}
	if _, err := os.Stat(dir); err == nil {
		files, err := walkFiles(dir)
		return dir, files, err
	}
	b, err := call(addr, token, "GET", versionsURL(project)+"/"+id+"/tree", nil)
	if err != nil {
		return "", nil, oldServer(err)
	}
	var tree []entry
	if err := json.Unmarshal(b, &tree); err != nil {
		return "", nil, err
	}
	tmp := dir + ".tmp"
	if err := os.RemoveAll(tmp); err != nil {
		return "", nil, err
	}
	defer os.RemoveAll(tmp)
	if err := os.MkdirAll(tmp, 0o755); err != nil {
		return "", nil, err
	}
	for _, f := range tree {
		dst, err := safe(tmp, f.Path)
		if err != nil {
			return "", nil, err
		}
		if strings.HasSuffix(f.Path, "/") {
			if err := os.MkdirAll(dst, 0o755); err != nil {
				return "", nil, err
			}
			continue
		}
		data, err := call(addr, token, "GET", versionsURL(project)+"/"+id+"/file?path="+url.QueryEscape(f.Path), nil)
		if err != nil {
			return "", nil, err
		}
		if err := write(dst, data); err != nil {
			return "", nil, err
		}
	}
	if err := os.Rename(tmp, dir); err != nil {
		return "", nil, err
	}
	files, err := walkFiles(dir)
	return dir, files, err
}

func (a *App) VersionTexts(addr, token, project, id, file string) (*VersionTexts, error) {
	dir, files, err := a.versionDir(addr, token, project, id)
	if err != nil {
		return nil, err
	}
	t, err := texts(dir, files)
	return &VersionTexts{mainFile(dir, file, files), t}, err
}

func (a *App) VersionZip(addr, token, project, id, name string) (string, error) {
	return a.saveAs(project+" - "+strings.Trim(regexp.MustCompile(`[<>:"/\\|?*\x00-\x1f]+`).ReplaceAllString(name, " "), ". "), "zip", func() ([]byte, error) {
		dir, files, err := a.versionDir(addr, token, project, id)
		if err != nil {
			return nil, err
		}
		var buf bytes.Buffer
		err = zipFiles(&buf, files, func(f string) ([]byte, error) { return os.ReadFile(filepath.Join(dir, filepath.FromSlash(f))) })
		return buf.Bytes(), err
	})
}

func (a *App) CompileDiff(addr, token, project, from, to, main, text string) (*CompileResult, error) {
	old, oldFiles, err := a.versionDir(addr, token, project, from)
	if err != nil {
		return nil, err
	}
	now, files, err := a.versionDir(addr, token, project, to)
	if err != nil {
		return nil, err
	}
	base, err := cacheDir("comparar")
	if err != nil {
		return nil, err
	}
	if err := os.MkdirAll(base, 0o755); err != nil {
		return nil, err
	}
	work, err := os.MkdirTemp(base, "")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(work)
	if err := copyFiles(old, work, oldFiles); err != nil {
		return nil, err
	}
	if err := copyFiles(now, work, files); err != nil {
		return nil, err
	}
	dst, err := safe(work, main)
	if err != nil {
		return nil, err
	}
	if err := write(dst, []byte(text)); err != nil {
		return nil, err
	}
	return a.compileIn(work, main)
}
