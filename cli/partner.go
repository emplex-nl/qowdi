package main

import (
	_ "embed"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"time"
)

// Claude Code, Codex and OpenCode on this computer, with the sign-in they already have here. Which program runs is fixed in this file; a server only picks one of them.
//
//go:embed partner.sh
var partnerScript string

func partnerPath() string {
	h, _ := os.UserHomeDir()
	return strings.Join([]string{filepath.Join(h, ".local/bin"), filepath.Join(h, ".claude/local"), filepath.Join(h, ".opencode/bin"), os.Getenv("PATH"), "/usr/bin", "/bin", "/opt/homebrew/bin", "/usr/local/bin"}, ":")
}

var partnerName = map[string]string{"claude": "Claude", "codex": "Codex", "opencode": "OpenCode"}

func partners() []string {
	out := []string{}
	for _, k := range []string{"claude", "codex", "opencode"} {
		found := os.Getenv("QOWDI_PARTNER") != ""
		for _, d := range filepath.SplitList(partnerPath()) {
			if s, err := os.Stat(filepath.Join(d, k)); err == nil && !s.IsDir() && s.Mode()&0o111 != 0 {
				found = true
			}
		}
		if found {
			out = append(out, k)
		}
	}
	return out
}

func partner(cwd, kind string, log func(string), exit func(int)) (*running, error) {
	if partnerName[kind] == "" {
		return nil, errors.New("Update Qowdi on this computer first.")
	}
	c := exec.Command("/bin/sh", "-c", partnerScript, "partner", kind)
	c.Dir = cwd
	c.SysProcAttr = &syscall.SysProcAttr{Setsid: true}
	c.Env = []string{"PATH=" + partnerPath()}
	for _, k := range []string{"HOME", "USER", "LOGNAME", "SHELL", "LANG", "LC_ALL", "TMPDIR", "QOWDI_HOME", "QOWDI_PARTNER"} {
		if v := os.Getenv(k); v != "" {
			c.Env = append(c.Env, k+"="+v)
		}
	}
	in, err := c.StdinPipe()
	if err != nil {
		return nil, err
	}
	r, w, err := os.Pipe()
	if err != nil {
		return nil, err
	}
	c.Stdout = w
	err = c.Start()
	w.Close()
	if err != nil {
		r.Close()
		return nil, err
	}
	pid := c.Process.Pid
	kill := func(s syscall.Signal) { _ = syscall.Kill(-pid, s) }
	var once sync.Once
	a := &running{ports: func() []port { return []port{} }, size: func(int, int) {}}
	a.halt = func() {
		once.Do(func() { kill(syscall.SIGTERM); time.AfterFunc(1500*time.Millisecond, func() { kill(syscall.SIGKILL) }) })
	}
	a.now = func() { once.Do(func() {}); kill(syscall.SIGKILL) }
	// Questions go in one after the other, without holding up the line to the server.
	queue := make(chan string, 256)
	done := make(chan struct{})
	a.feed = func(s string) {
		select {
		case queue <- s:
		case <-done:
		}
	}
	go func() {
		for {
			select {
			case s := <-queue:
				_, _ = in.Write([]byte(s))
			case <-done:
				return
			}
		}
	}()
	go stream(r, log)
	go func() {
		_ = c.Wait()
		close(done)
		code := c.ProcessState.ExitCode()
		if code < 0 {
			code = 1
		}
		once.Do(func() {
			kill(syscall.SIGTERM)
			exit(code)
		})
	}()
	return a, nil
}

// providerName says who does the work in a code session
func providerName(k string) string {
	switch k {
	case "local":
		return "Local models"
	case "openrouter":
		return "OpenRouter"
	case "venice":
		return "Venice"
	}
	return partnerName[k]
}
