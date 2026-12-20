package main

import (
	"encoding/json"
	"net/url"
	"strings"
	"time"
)

type Backup struct {
	ID   string `json:"id"`
	At   int64  `json:"at"`
	Size int64  `json:"size"`
}

type BackupList struct {
	S3    bool     `json:"s3"`
	Error string   `json:"error"`
	Items []Backup `json:"items"`
}

func backupsURL(project string) string {
	return "/api/projects/" + url.PathEscape(project) + "/backups"
}

func (a *App) Backups(addr, token, project string) (*BackupList, error) {
	b, err := call(addr, token, "GET", backupsURL(project), nil)
	if err != nil {
		if strings.HasPrefix(err.Error(), "404: not found") {
			return nil, trErr("o servidor precisa ser atualizado para fazer backups")
		}
		return nil, err
	}
	v := &BackupList{}
	return v, json.Unmarshal(b, v)
}

func (a *App) BackupZip(addr, token, project, id string, at int64) (string, error) {
	return a.saveAs(project+" - "+time.UnixMilli(at).Format("2006-01-02 15h04"), "zip", func() ([]byte, error) {
		return call(addr, token, "GET", backupsURL(project)+"/"+url.PathEscape(id), nil)
	})
}
