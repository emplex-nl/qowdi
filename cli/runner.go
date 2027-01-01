package main

// What an agent does in a project folder on this computer: look at files, change them, run commands and apps.
// The same work as server/runner.js. Change them together.
import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
	"unicode/utf8"

	"github.com/creack/pty"
)

var secretFile = regexp.MustCompile(`(?i)(^|[\\/])(\.env(\..+)?|.*\.pem|id_[a-z0-9]+|\.netrc|credentials(\.json)?|secrets?\.json)$`)
var gitPath = regexp.MustCompile(`(?i)(^|[\\/])\.git([\\/]|$)`)

func looksSecret(p string) bool {
	return secretFile.MatchString(p) && !strings.HasSuffix(p, ".example")
}
func under(base, p string) bool {
	return p == base || strings.HasPrefix(p, strings.TrimSuffix(base, "/")+"/")
}

// inside resolves a path in a root. Symlinks that lead outside, or nowhere yet, are refused.
func inside(root, path string) (string, error) {
	base, err := filepath.EvalSymlinks(root)
	if err != nil {
		return "", err
	}
	wanted := path
	if !filepath.IsAbs(path) {
		wanted = filepath.Join(base, path)
	}
	wanted = filepath.Clean(wanted)
	if !under(base, wanted) {
		return "", errors.New("That path is outside the project folder.")
	}
	probe, rest := wanted, ""
	for {
		r, err := filepath.EvalSymlinks(probe)
		if err == nil {
			r = filepath.Join(r, rest)
			if !under(base, r) {
				return "", errors.New("That path leads outside the project folder.")
			}
			return r, nil
		}
		if !errors.Is(err, fs.ErrNotExist) {
			return "", plainly(err)
		}
		if _, err := os.Lstat(probe); err == nil {
			return "", errors.New("That path is a link to something that does not exist.")
		}
		rest = filepath.Join(filepath.Base(probe), rest)
		probe = filepath.Dir(probe)
	}
}
func plainly(err error) error {
	if errors.Is(err, fs.ErrNotExist) || errors.Is(err, syscall.ENOTDIR) {
		return errors.New("There is no such file.")
	}
	return err
}
func rel(root, path string) string {
	r, err := filepath.Rel(real(root), path)
	if err != nil {
		return path
	}
	return r
}
func notSecret(p string) error {
	if looksSecret(p) {
		return errors.New("That file may hold secrets, so it is closed to agents.")
	}
	return nil
}
func editable(cwd, path string) (string, error) {
	p, err := inside(cwd, path)
	if err != nil {
		return "", err
	}
	r := rel(cwd, p)
	if gitPath.MatchString(r) {
		return "", errors.New("Files inside .git are closed to agents.")
	}
	return p, notSecret(r)
}
func readText(path string, limit int64) (string, error) {
	s, err := os.Stat(path)
	if err != nil {
		return "", plainly(err)
	}
	if !s.Mode().IsRegular() {
		return "", errors.New("That is not a file.")
	}
	if s.Size() > limit {
		return "", errors.New("That file is too large to read.")
	}
	b, err := os.ReadFile(path)
	if err != nil {
		return "", err
	}
	if bytes.IndexByte(b, 0) >= 0 {
		return "", errors.New("That is not a text file.")
	}
	return strings.ToValidUTF8(string(b), "�"), nil
}

var skip = map[string]bool{"node_modules": true, ".git": true, "dist": true, "build": true, ".next": true, "DerivedData": true, ".venv": true, "target": true, "__pycache__": true}

func walk(root, path string, limit int) ([]string, error) {
	out := []string{}
	top, err := inside(root, path)
	if err != nil {
		return nil, err
	}
	if s, err := os.Stat(top); err != nil {
		return nil, plainly(err)
	} else if !s.IsDir() {
		return nil, errors.New("That is not a folder.")
	}
	queue := []string{top}
	for len(queue) > 0 && len(out) < limit {
		d := queue[0]
		queue = queue[1:]
		l, err := os.ReadDir(d)
		if err != nil {
			if d == top {
				return nil, err
			}
			continue
		}
		sort.SliceStable(l, func(i, j int) bool { return strings.ToLower(l[i].Name()) < strings.ToLower(l[j].Name()) })
		for _, e := range l {
			if skip[e.Name()] || e.Type()&fs.ModeSymlink != 0 {
				continue
			}
			p := filepath.Join(d, e.Name())
			if e.IsDir() {
				queue = append(queue, p)
			} else if e.Type().IsRegular() && len(out) < limit {
				out = append(out, rel(root, p))
			}
		}
	}
	return out, nil
}

const slice = 1_000_000

var starts = []string{"package.json", "pnpm-lock.yaml", "yarn.lock", "bun.lock", "bun.lockb", "index.html"}
var spaces = regexp.MustCompile(`\s+`)

func cut(s string, n int) string {
	if utf8.RuneCountInString(s) <= n {
		return s
	}
	return string([]rune(s)[:n])
}
func number(a J, k string, or float64) float64 {
	if n := a.N(k); n != 0 {
		return n
	}
	return or
}

// errOld is for work this program does not know yet
var errOld = errors.New("This computer has an older Qowdi. Download the app again.")

func op(ctx context.Context, name, cwd string, a J) (any, error) {
	path := a.S("path")
	switch name {
	case "list":
		if path == "" {
			path = "."
		}
		return walk(cwd, path, int(min(2000, number(a, "limit", 400))))
	case "read":
		p, err := inside(cwd, path)
		if err != nil {
			return nil, err
		}
		if err := notSecret(rel(cwd, p)); err != nil {
			return nil, err
		}
		t, err := readText(p, int64(min(1_000_000, number(a, "max", 1_000_000))))
		return J{"path": rel(cwd, p), "text": t}, err
	case "check":
		p, err := editable(cwd, path)
		if err != nil {
			return nil, err
		}
		_, e := os.Stat(p)
		return J{"path": rel(cwd, p), "exists": e == nil}, nil
	case "write":
		p, err := editable(cwd, path)
		if err != nil {
			return nil, err
		}
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			return nil, err
		}
		// Never writes through a link, not even one that appeared after the check.
		f, err := os.OpenFile(p, os.O_WRONLY|os.O_CREATE|os.O_TRUNC|syscall.O_NOFOLLOW, 0o644)
		if err != nil {
			return nil, err
		}
		if _, err = f.WriteString(a.S("text")); err != nil {
			f.Close()
			return nil, err
		}
		return J{"ok": true}, f.Close()
	case "search":
		hits := []string{}
		q := a.S("text")
		if q == "" {
			return hits, nil
		}
		if path == "" {
			path = "."
		}
		l, err := walk(cwd, path, 2000)
		if err != nil {
			return nil, err
		}
		for _, p := range l {
			if looksSecret(p) || ctx.Err() != nil {
				continue
			}
			at, err := inside(cwd, p)
			if err != nil {
				continue
			}
			t, err := readText(at, 1_000_000)
			if err != nil {
				continue
			}
			for i, line := range strings.Split(t, "\n") {
				if strings.Contains(line, q) {
					hits = append(hits, fmt.Sprintf("%s:%d: %s", p, i+1, cut(strings.TrimSpace(spaces.ReplaceAllString(line, " ")), 200)))
					if len(hits) >= 80 {
						return hits, nil
					}
				}
			}
		}
		return hits, nil
	case "run":
		code, out := command(ctx, cwd, a.S("command"), time.Duration(min(600_000, number(a, "timeout", 120_000)))*time.Millisecond)
		return J{"code": code, "out": out}, nil
	case "peek":
		return peek(cwd), nil
	case "bytes":
		return pageFile(cwd, a), nil
	}
	return nil, errOld
}

// What could be started here: the files that say so, here and one folder down
func peek(cwd string) []J {
	out := []J{}
	dirs := []string{"."}
	l, err := os.ReadDir(cwd)
	if err != nil {
		return out
	}
	for _, e := range l {
		if e.IsDir() && !strings.HasPrefix(e.Name(), ".") && e.Name() != "node_modules" && len(dirs) < 41 {
			dirs = append(dirs, e.Name())
		}
	}
	for _, d := range dirs {
		has, scripts := []string{}, []string{}
		for _, f := range starts {
			p, err := inside(cwd, filepath.Join(d, f))
			if err != nil {
				continue
			}
			if s, err := os.Stat(p); err == nil && s.Mode().IsRegular() {
				has = append(has, f)
			}
		}
		if slices.Contains(has, "package.json") {
			if p, err := inside(cwd, filepath.Join(d, "package.json")); err == nil {
				if t, err := readText(p, 1_000_000); err == nil {
					scripts = inOrder(t)
				}
			}
		}
		if len(has) > 0 {
			out = append(out, J{"dir": d, "has": has, "scripts": scripts})
		}
	}
	return out
}

// The names under "scripts", in the order of the file
func inOrder(text string) []string {
	out := []string{}
	var p struct{ Scripts json.RawMessage }
	if json.Unmarshal([]byte(text), &p) != nil || len(p.Scripts) == 0 {
		return out
	}
	d := json.NewDecoder(bytes.NewReader(p.Scripts))
	if t, err := d.Token(); err != nil || t != json.Delim('{') {
		return out
	}
	for d.More() {
		k, err := d.Token()
		if err != nil {
			break
		}
		var v any
		if d.Decode(&v) != nil {
			break
		}
		if _, ok := v.(string); ok {
			out = append(out, fmt.Sprint(k))
		}
	}
	return out
}

// A piece of a file for the preview of a plain page. Nothing when it is not there or not for showing.
func pageFile(cwd string, a J) any {
	top, err := inside(cwd, a.S("root"))
	if err != nil {
		return nil
	}
	p, err := inside(top, "."+a.S("path"))
	if err != nil || looksSecret(p) || gitPath.MatchString(rel(cwd, p)) {
		return nil
	}
	f, err := os.OpenFile(p, os.O_RDONLY|syscall.O_NOFOLLOW, 0)
	if err != nil {
		return nil
	}
	defer f.Close()
	s, err := f.Stat()
	if err != nil || !s.Mode().IsRegular() {
		return nil
	}
	from := int64(a.N("from"))
	to := int64(number(a, "to", slice))
	b := make([]byte, max(0, min(slice, to-from, s.Size()-from)))
	n, err := f.ReadAt(b, from)
	if err != nil && !errors.Is(err, io.EOF) {
		return nil
	}
	return J{"size": s.Size(), "data": base64.StdEncoding.EncodeToString(b[:n])}
}

type port struct {
	Host string `json:"host"`
	Port int    `json:"port"`
}

// running is a program or a terminal that keeps going
type running struct {
	want  int
	ports func() []port
	halt  func()
	now   func()
	feed  func(string)
	size  func(cols, rows int)
	mu    sync.Mutex
	seen  []port
}

func freePort() (int, error) {
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return 0, err
	}
	defer l.Close()
	return l.Addr().(*net.TCPAddr).Port, nil
}

var listening = regexp.MustCompile(`(?m)^n(.+):(\d+)$`)

// launch starts a program that keeps running. It tells what it prints and when it ends.
func launch(cwd, line string, log func(string), exit func(int)) (*running, error) {
	want, err := freePort()
	if err != nil {
		return nil, err
	}
	c := shell(real(cwd), line)
	c.Env = append(c.Env, "PORT="+strconv.Itoa(want), "HOST=127.0.0.1", "BROWSER=none")
	r, w, err := os.Pipe()
	if err != nil {
		return nil, err
	}
	c.Stdout, c.Stderr = w, w
	err = c.Start()
	w.Close()
	if err != nil {
		r.Close()
		return nil, err
	}
	pid := c.Process.Pid
	var once sync.Once
	kill := func(s syscall.Signal) { _ = syscall.Kill(-pid, s) }
	a := &running{want: want}
	a.halt = func() {
		once.Do(func() { kill(syscall.SIGTERM); time.AfterFunc(1500*time.Millisecond, func() { kill(syscall.SIGKILL) }) })
	}
	a.now = func() { once.Do(func() {}); kill(syscall.SIGKILL) }
	a.ports = func() []port {
		if !mac {
			c, err := net.DialTimeout("tcp", "127.0.0.1:"+strconv.Itoa(want), time.Second)
			if err != nil {
				return []port{}
			}
			c.Close()
			return []port{{"127.0.0.1", want}}
		}
		ctx, stop := context.WithTimeout(context.Background(), 5*time.Second)
		defer stop()
		out, _ := exec.CommandContext(ctx, "/usr/sbin/lsof", "-nP", "-a", "-g", strconv.Itoa(pid), "-iTCP", "-sTCP:LISTEN", "-Fn").Output()
		found := []port{}
		for _, m := range listening.FindAllStringSubmatch(string(out), -1) {
			n, _ := strconv.Atoi(m[2])
			h := "127.0.0.1"
			if m[1] == "[::1]" {
				h = "::1"
			}
			i := slices.IndexFunc(found, func(p port) bool { return p.Port == n })
			if i < 0 {
				found = append(found, port{h, n})
			} else if h != "::1" {
				found[i].Host = h
			}
		}
		return found
	}
	go stream(r, log)
	go func() {
		_ = c.Wait()
		code := c.ProcessState.ExitCode()
		if code < 0 {
			code = 1
		}
		once.Do(func() {
			kill(syscall.SIGTERM)
			time.AfterFunc(1500*time.Millisecond, func() { kill(syscall.SIGKILL) })
			exit(code)
		})
	}()
	return a, nil
}

// stream passes on what is printed, never half a letter
func stream(r io.Reader, log func(string)) {
	buf := make([]byte, 32<<10)
	var left []byte
	for {
		n, err := r.Read(buf)
		b := append(left, buf[:n]...)
		keep := 0
		if err == nil {
			for i := 1; i <= min(3, len(b)); i++ {
				if c := b[len(b)-i]; utf8.RuneStart(c) {
					if !utf8.FullRune(b[len(b)-i:]) {
						keep = i
					}
					break
				}
			}
		}
		if s := b[:len(b)-keep]; len(s) > 0 {
			log(strings.ToValidUTF8(string(s), "�"))
		}
		left = append([]byte{}, b[len(b)-keep:]...)
		if err != nil {
			return
		}
	}
}
func wide(n float64, or int) uint16 {
	if n < 1 {
		return uint16(or)
	}
	return uint16(min(500, max(2, int(n+.5))))
}

// terminal is your own shell, with your own settings
func terminal(cwd string, a J, log func(string), exit func(int)) (*running, error) {
	cwd = real(cwd)
	c := exec.Command(yourShell(), "-l", "-i")
	c.Dir = cwd
	for _, e := range environment() {
		if !strings.HasPrefix(e, "TERM=") {
			c.Env = append(c.Env, e)
		}
	}
	c.Env = append(c.Env, "TERM=xterm-256color", "COLORTERM=truecolor", "CLICOLOR=1")
	master, tty, err := pty.Open()
	if err != nil {
		return nil, err
	}
	name := tty.Name()
	_ = pty.Setsize(master, &pty.Winsize{Cols: wide(a.N("cols"), 80), Rows: wide(a.N("rows"), 24)})
	c.Stdin, c.Stdout, c.Stderr = tty, tty, tty
	c.SysProcAttr = &syscall.SysProcAttr{Setsid: true, Setctty: true}
	err = c.Start()
	tty.Close()
	if err != nil {
		master.Close()
		return nil, err
	}
	var once sync.Once
	// Everything on that screen stops, also what was sent to the background.
	clear := func() {
		out, _ := exec.Command("ps", "-t", strings.TrimPrefix(name, "/dev/"), "-o", "pid=").Output()
		for _, f := range strings.Fields(string(out)) {
			if pid, err := strconv.Atoi(f); err == nil && pid > 1 {
				_ = syscall.Kill(pid, syscall.SIGKILL)
			}
		}
		_ = syscall.Kill(-c.Process.Pid, syscall.SIGKILL)
		master.Close()
	}
	done := make(chan struct{})
	go func() { stream(master, log); close(done) }()
	go func() {
		_ = c.Wait()
		select {
		case <-done:
		case <-time.After(300 * time.Millisecond):
		}
		once.Do(func() { clear(); exit(max(0, c.ProcessState.ExitCode())) })
	}()
	halt := func() { once.Do(clear) }
	return &running{halt: halt, now: halt, ports: func() []port { return []port{} },
		feed: func(s string) { _, _ = master.WriteString(s) },
		size: func(cols, rows int) {
			_ = pty.Setsize(master, &pty.Winsize{Cols: wide(float64(cols), 80), Rows: wide(float64(rows), 24)})
		}}, nil
}
