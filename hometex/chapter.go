package main

import (
	"encoding/json"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
)

var (
	comment    = regexp.MustCompile(`(^|[^\\])((?:\\\\)*)%[^\n]*`)
	inputCmd   = regexp.MustCompile(`\\(input|include|subfile)\s*\{([^{}\n]+)\}`)
	startsPart = regexp.MustCompile(`^\s*(?:\\(?:label|setcounter|addtocounter|pagenumbering|pagestyle|clearpage|cleardoublepage)\b(?:\{[^{}]*\})*\s*)*\\(?:part|chapter|section)\b`)
)

func noComments(t string) string {
	return comment.ReplaceAllStringFunc(t, func(s string) string {
		keep := comment.FindStringSubmatch(s)
		n := len(keep[1]) + len(keep[2])
		return s[:n] + strings.Repeat(" ", len(s)-n)
	})
}

func inputPath(dir, name string, have map[string]string) string {
	f := path.Clean(path.Join(dir, strings.TrimSpace(name)))
	for _, x := range []string{f, f + ".tex"} {
		if _, ok := have[x]; ok {
			return x
		}
	}
	return ""
}

func closure(file, dir string, have map[string]string, seen map[string]bool) {
	if seen[file] {
		return
	}
	seen[file] = true
	for _, m := range inputCmd.FindAllStringSubmatch(noComments(have[file]), -1) {
		if f := inputPath(dir, m[2], have); f != "" {
			closure(f, dir, have, seen)
		}
	}
}

func onlyChapter(main, file string, have map[string]string) (text, chapter string, parts map[string][]string) {
	src := have[main]
	clean := noComments(src)
	begin := strings.Index(clean, `\begin{document}`)
	if begin < 0 || file == main {
		return
	}
	dir, parts := path.Dir(main), map[string][]string{}
	var out strings.Builder
	at, name := 0, ""
	for _, m := range inputCmd.FindAllStringSubmatchIndex(clean, -1) {
		if m[0] < begin {
			continue
		}
		cmd, arg := clean[m[2]:m[3]], strings.TrimSpace(clean[m[4]:m[5]])
		f := inputPath(dir, arg, have)
		if f == "" || cmd == "subfile" || cmd == "input" && !startsPart.MatchString(noComments(have[f])) {
			continue
		}
		arg = strings.TrimSuffix(arg, ".tex")
		seen := map[string]bool{}
		closure(f, dir, have, seen)
		for x := range seen {
			parts[arg] = append(parts[arg], x)
		}
		slices.Sort(parts[arg])
		if seen[file] && name == "" {
			name, chapter = arg, f
		}
		out.WriteString(src[at:m[0]] + `\include{` + arg + `}`)
		at = m[1]
	}
	if name == "" {
		return "", "", nil
	}
	out.WriteString(src[at:])
	return strings.Replace(out.String(), src[begin:begin+len(`\begin{document}`)], `\includeonly{`+name+`}\begin{document}`, 1), chapter, parts
}

func (a *App) compileChapter(addr, project, dir, main, file string) (*CompileResult, error) {
	files, err := projectFiles(dir)
	if err != nil {
		return nil, err
	}
	have, err := texts(dir, files)
	if err != nil {
		return nil, err
	}
	text, chapter, parts := onlyChapter(main, file, have)
	if chapter == "" {
		return nil, nil
	}
	work, err := cacheDir("capitulo", serverKey(addr), project)
	if err != nil {
		return nil, err
	}
	stamp := work + ".json"
	fresh := map[string]string{}
	if b, err := os.ReadFile(stamp); err == nil {
		_ = json.Unmarshal(b, &fresh)
	}
	_ = os.Remove(stamp)
	if err := mirror(dir, work, files); err != nil {
		return nil, err
	}
	dst, err := safe(work, main)
	if err != nil {
		return nil, err
	}
	now, mine := map[string]string{"": hash([]byte(have[main]))}, ""
	ready := fresh[""] == now[""]
	for arg, list := range parts {
		all := ""
		for _, f := range list {
			all += have[f] + "\x00"
		}
		now[arg] = hash([]byte(all))
		if slices.Contains(list, file) && inputPath(path.Dir(main), arg, have) == chapter {
			mine = arg
			continue
		}
		_, err := os.Stat(filepath.Join(filepath.Dir(dst), filepath.FromSlash(arg)+".aux"))
		ready = ready && fresh[arg] == now[arg] && err == nil
	}
	if !ready {
		full := strings.Replace(text, `\includeonly{`+mine+`}`, "", 1)
		if err := write(dst, []byte(full)); err != nil {
			return nil, err
		}
		if res, err := a.compileIn(work, main, "--keep-intermediates"); err != nil || res.Pdf == "" {
			return res, err
		}
	}
	if err := write(dst, []byte(text)); err != nil {
		return nil, err
	}
	res, err := a.compileIn(work, main, "--keep-intermediates")
	if err != nil {
		return nil, err
	}
	if res.Pdf != "" {
		res.Chapter = chapter
		b, _ := json.Marshal(now)
		_ = write(stamp, b)
	}
	return res, nil
}

func mirror(src, dst string, files []string) error {
	old, _ := walkFiles(dst)
	for _, f := range old {
		if !isBuild(f) && !slices.Contains(files, f) && !strings.HasSuffix(f, "/") && !keptBuild(f) {
			_ = os.Remove(filepath.Join(dst, filepath.FromSlash(f)))
		}
	}
	changed := []string{}
	for _, f := range files {
		a, err := os.Stat(filepath.Join(src, filepath.FromSlash(f)))
		if err != nil {
			return err
		}
		b, err := os.Stat(filepath.Join(dst, filepath.FromSlash(f)))
		if err != nil || !a.IsDir() && (a.Size() != b.Size() || !a.ModTime().Equal(b.ModTime())) {
			changed = append(changed, f)
		}
	}
	if err := copyFiles(src, dst, changed); err != nil {
		return err
	}
	for _, f := range changed {
		a, err := os.Stat(filepath.Join(src, filepath.FromSlash(f)))
		if err != nil {
			return err
		}
		if err := os.Chtimes(filepath.Join(dst, filepath.FromSlash(f)), a.ModTime(), a.ModTime()); err != nil {
			return err
		}
	}
	return nil
}

func keptBuild(f string) bool {
	return slices.Contains([]string{".lof", ".lot", ".loa", ".lol", ".bcf", ".xml", ".nlo", ".idx", ".glo", ".acn", ".ist", ".nav", ".snm", ".brf"}, path.Ext(f))
}
