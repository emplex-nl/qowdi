package main

// Commands run in your project folder like you typed them: your shell, your tools, your settings.
// The same way as server/shell.js. Change them together. Only the cloud has a sandbox, and that is on the server.
import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"syscall"
	"time"
)

var mac = runtime.GOOS == "darwin"

func real(p string) string {
	if r, err := filepath.EvalSymlinks(p); err == nil {
		return r
	}
	return p
}

// yourShell is the shell you use yourself
func yourShell() string {
	if s := os.Getenv("SHELL"); s != "" {
		return s
	}
	if mac {
		return "/bin/zsh"
	}
	return "/bin/sh"
}

// environment is what you have yourself, without the settings of Qowdi and of what started it
func environment() []string {
	env := []string{}
next:
	for _, e := range os.Environ() {
		for _, p := range []string{"QOWDI_", "NODE_", "npm_", "XPC_", "CI=", "NO_COLOR="} {
			if strings.HasPrefix(e, p) {
				continue next
			}
		}
		env = append(env, e)
	}
	return env
}
func shell(cwd, line string) *exec.Cmd {
	sh := yourShell()
	// Agents write for these two. With another one, commands go to the system's.
	if b := filepath.Base(sh); b != "zsh" && b != "bash" {
		sh = "/bin/sh"
		if mac {
			sh = "/bin/zsh"
		}
	}
	c := exec.Command(sh, "-c", line)
	c.Dir = cwd
	c.Env = append(environment(), "CI=1", "NO_COLOR=1")
	c.SysProcAttr = &syscall.SysProcAttr{Setsid: true}
	return c
}

// capped keeps the start and the end of what a command prints
type capped struct {
	sync.Mutex
	b []byte
}

func (c *capped) Write(p []byte) (int, error) {
	c.Lock()
	defer c.Unlock()
	c.b = append(c.b, p...)
	if len(c.b) > 40_000 {
		n := append([]byte{}, c.b[:8000]...)
		n = append(n, "\n[…]\n"...)
		c.b = append(n, c.b[len(c.b)-24_000:]...)
	}
	return len(p), nil
}
func (c *capped) String() string {
	c.Lock()
	defer c.Unlock()
	return strings.ToValidUTF8(string(c.b), "�")
}

func command(ctx context.Context, cwd, line string, timeout time.Duration) (int, string) {
	c := shell(real(cwd), line)
	out := &capped{}
	r, w, err := os.Pipe()
	if err != nil {
		return 1, err.Error()
	}
	c.Stdout, c.Stderr = w, w
	if err := c.Start(); err != nil {
		r.Close()
		w.Close()
		return 1, err.Error()
	}
	w.Close()
	closed := make(chan struct{})
	go func() { buf := make([]byte, 32<<10); copyAll(out, r, buf); close(closed) }()
	timer := time.NewTimer(timeout)
	defer timer.Stop()
	note := ""
	kill := func(why string) {
		note = why
		_ = syscall.Kill(-c.Process.Pid, syscall.SIGKILL)
		select {
		case <-closed:
		case <-time.After(2 * time.Second): // something left the group and still holds the line
		}
	}
	select {
	case <-closed:
	case <-timer.C:
		kill(fmt.Sprintf("Stopped after %g seconds.", timeout.Seconds()))
	case <-ctx.Done():
		kill("Stopped by the user.")
	}
	r.Close()
	_ = c.Wait()
	code := c.ProcessState.ExitCode()
	if code < 0 {
		code = 1
	}
	s := strings.TrimSpace(out.String())
	if note != "" {
		s += "\n" + note
	}
	return code, s
}
func copyAll(w interface{ Write([]byte) (int, error) }, r *os.File, buf []byte) {
	for {
		n, err := r.Read(buf)
		if n > 0 {
			_, _ = w.Write(buf[:n])
		}
		if err != nil {
			return
		}
	}
}
