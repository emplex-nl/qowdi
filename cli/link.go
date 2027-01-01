package main

// This computer lends its project folder to Qowdi while the program is open.
// It calls the server, never the other way around, and it does nothing outside the folders that were opened here.
import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"

	"github.com/coder/websocket"
)

const tooLarge = 16_000_000

// A project folder, never your whole home folder or the whole disk
func projectFolder(path string) (string, error) {
	p, err := filepath.Abs(path)
	if err == nil {
		p, err = filepath.EvalSymlinks(p)
	}
	if err != nil {
		return "", errors.New("That folder does not exist.")
	}
	if s, err := os.Stat(p); err != nil || !s.IsDir() {
		return "", errors.New("That is not a folder.")
	}
	h, _ := os.UserHomeDir()
	if under(p, real(h)) {
		return "", errors.New("Open the folder of a project, not your whole home folder.")
	}
	return p, nil
}

type Link struct {
	c       *Client
	id      string
	folder  string
	state   func(bool)
	tell    func(bool)
	ctx     context.Context
	stop    context.CancelFunc
	mu      sync.Mutex
	ws      *websocket.Conn
	apps    map[string]*running
	busy    map[string]context.CancelFunc
	tunnels map[io.Closer]bool
	heard   atomic.Int64
}

// lend opens one folder for the server and waits until the server knows it.
func lend(c *Client, folder string, state func(bool)) (*Link, error) {
	p, err := projectFolder(folder)
	if err != nil {
		return nil, err
	}
	l := &Link{c: c, tell: state, id: deviceID(), folder: p, apps: map[string]*running{}, busy: map[string]context.CancelFunc{}, tunnels: map[io.Closer]bool{}}
	l.ctx, l.stop = context.WithCancel(context.Background())
	first := make(chan struct{})
	var once sync.Once
	l.state = func(up bool) {
		known := true
		if up {
			once.Do(func() { known = false; close(first) })
		}
		l.mu.Lock()
		f := l.tell
		l.mu.Unlock()
		if known && f != nil {
			f(up)
		}
	}
	go l.dial()
	select {
	case <-first:
		return l, nil
	case <-time.After(15 * time.Second):
		l.Close()
		return nil, errors.New("The server does not accept this computer. Sign in again with: qowdi login")
	}
}
func (l *Link) Close() {
	l.stop()
	l.quiet(true)
	l.mu.Lock()
	ws := l.ws
	l.mu.Unlock()
	if ws != nil {
		_ = ws.Close(websocket.StatusNormalClosure, "")
	}
}
func (l *Link) wait(n int) bool {
	select {
	case <-l.ctx.Done():
		return false
	case <-time.After(min(15*time.Second, 500*time.Millisecond<<min(n, 10))):
		return true
	}
}
func (l *Link) socket(path string) (*websocket.Conn, error) {
	h := http.Header{}
	h.Set("Authorization", "Bearer "+l.c.Token)
	h.Set("X-Qowdi", "1")
	ctx, stop := context.WithTimeout(l.ctx, 15*time.Second)
	defer stop()
	ws, _, err := websocket.Dial(ctx, "ws"+strings.TrimPrefix(l.c.URL, "http")+path, &websocket.DialOptions{HTTPClient: l.c.client(), HTTPHeader: h})
	return ws, err
}
func (l *Link) dial() {
	for n := 0; l.ctx.Err() == nil; n++ {
		ws, err := l.socket("/api/device/link")
		if err != nil {
			if !l.wait(n) {
				return
			}
			continue
		}
		ws.SetReadLimit(32 << 20)
		l.mu.Lock()
		l.ws = ws
		l.mu.Unlock()
		l.heard.Store(time.Now().UnixNano())
		l.send(J{"hello": J{"id": l.id, "name": hostname(), "kind": "terminal", "folders": []string{l.folder}, "partners": partners()}})
		// The server says something every 25 seconds. Silence means the line is dead, for example after sleep.
		on, off := context.WithCancel(l.ctx)
		go func() {
			t := time.NewTicker(10 * time.Second)
			defer t.Stop()
			for {
				select {
				case <-on.Done():
					return
				case <-t.C:
					if time.Since(time.Unix(0, l.heard.Load())) > time.Minute {
						_ = ws.CloseNow()
						return
					}
				}
			}
		}()
		ready := false
		for {
			_, b, err := ws.Read(l.ctx)
			if err != nil {
				break
			}
			l.heard.Store(time.Now().UnixNano())
			var m map[string]any
			if json.Unmarshal(b, &m) != nil {
				continue
			}
			if J(m).B("ready") {
				n, ready = 0, true
				l.state(true)
				continue
			}
			l.hear(ws, m)
		}
		off()
		_ = ws.CloseNow()
		l.mu.Lock()
		l.ws = nil
		l.mu.Unlock()
		l.quiet(false)
		if l.ctx.Err() != nil {
			return
		}
		if ready {
			l.state(false)
		}
		if !l.wait(n) {
			return
		}
	}
}

// When the connection is gone nobody is watching any more, so nothing keeps running.
func (l *Link) quiet(now bool) {
	l.mu.Lock()
	apps, busy, tunnels := l.apps, l.busy, l.tunnels
	l.apps, l.busy, l.tunnels = map[string]*running{}, map[string]context.CancelFunc{}, map[io.Closer]bool{}
	l.mu.Unlock()
	for _, c := range busy {
		c()
	}
	for _, a := range apps {
		if now {
			a.now()
		} else {
			a.halt()
		}
	}
	for t := range tunnels {
		t.Close()
	}
}
func (l *Link) send(m any) {
	l.mu.Lock()
	ws := l.ws
	l.mu.Unlock()
	if ws != nil {
		b, _ := json.Marshal(m)
		_ = ws.Write(l.ctx, websocket.MessageText, b)
	}
}
func (l *Link) app(key string) *running { l.mu.Lock(); defer l.mu.Unlock(); return l.apps[key] }
func (l *Link) hear(ws *websocket.Conn, m J) {
	switch {
	case m.S("feed") != "":
		a := l.app(m.S("feed"))
		if a == nil || a.feed == nil {
			return
		}
		if s, ok := m["text"].(string); ok {
			a.feed(s)
		} else {
			a.size(int(m.N("cols")), int(m.N("rows")))
		}
	case m["cancel"] != nil:
		l.mu.Lock()
		c := l.busy[key(m["cancel"])]
		l.mu.Unlock()
		if c != nil {
			c()
		}
	case m.S("tunnel") != "":
		go l.tunnel(m)
	case m["id"] != nil:
		id := key(m["id"])
		ctx, stop := context.WithCancel(l.ctx)
		l.mu.Lock()
		l.busy[id] = stop
		l.mu.Unlock()
		go func() {
			defer stop()
			v, err := l.work(ctx, m)
			back := J{"id": m["id"], "ok": v}
			if err != nil {
				back = J{"id": m["id"], "err": cut(err.Error(), 600)}
			}
			l.mu.Lock()
			delete(l.busy, id)
			l.mu.Unlock()
			b, _ := json.Marshal(back)
			if len(b) >= tooLarge {
				b, _ = json.Marshal(J{"id": m["id"], "err": "That is too large to send."})
			}
			_ = ws.Write(l.ctx, websocket.MessageText, b)
		}()
	}
}
func key(v any) string { b, _ := json.Marshal(v); return string(b) }
func (l *Link) work(ctx context.Context, m J) (any, error) {
	a := m.O("args")
	app := a.S("app")
	if n, ok := a["app"].(float64); ok {
		app = strconv.Itoa(int(n))
	}
	switch m.S("op") {
	case "ports":
		r := l.app(app)
		if r == nil {
			return []port{}, nil
		}
		p := r.ports()
		r.mu.Lock()
		r.seen = p
		r.mu.Unlock()
		return p, nil
	case "halt":
		if r := l.app(app); r != nil {
			r.halt()
		}
		l.mu.Lock()
		delete(l.apps, app)
		l.mu.Unlock()
		return true, nil
	}
	at, err := filepath.EvalSymlinks(m.S("cwd"))
	if err != nil || !under(l.folder, at) {
		return nil, errors.New("That folder is not open on this computer.")
	}
	gone := func(code int) {
		l.mu.Lock()
		delete(l.apps, app)
		l.mu.Unlock()
		l.send(J{"app": app, "exit": code})
	}
	keep := func(r *running) error {
		l.mu.Lock()
		defer l.mu.Unlock()
		if ctx.Err() != nil {
			r.halt()
			return errors.New("Stopped.")
		}
		l.apps[app] = r
		return nil
	}
	switch m.S("op") {
	case "where":
		return at, nil
	case "terminal":
		// What is printed waits until the terminal is known here, so nothing arrives out of turn.
		r, err := terminal(at, a, func(s string) { l.send(J{"app": app, "log": s}) }, gone)
		if err != nil {
			return nil, err
		}
		return true, keep(r)
	case "partner":
		r, err := partner(at, a.S("kind"), func(s string) { l.send(J{"app": app, "log": s}) }, gone)
		if err != nil {
			return nil, err
		}
		return true, keep(r)
	case "start":
		r, err := launch(at, a.S("command"), func(s string) {
			if len(s) > 50_000 {
				s = strings.ToValidUTF8(s[len(s)-50_000:], "")
			}
			l.send(J{"app": app, "log": s})
		}, gone)
		if err != nil {
			return nil, err
		}
		return J{"want": r.want}, keep(r)
	}
	return op(ctx, m.S("op"), at, a)
}

// A line from a preview to an app that runs here. Only ports of that app, never anything else on this computer.
func (l *Link) tunnel(m J) {
	id := m.S("tunnel")
	var at *port
	if r := l.app(m.S("app")); r != nil {
		r.mu.Lock()
		for _, p := range r.seen {
			if p.Port == int(m.N("port")) {
				at = &p
			}
		}
		r.mu.Unlock()
	}
	if at == nil {
		l.send(J{"refused": id})
		return
	}
	s, err := net.DialTimeout("tcp", net.JoinHostPort(at.Host, strconv.Itoa(at.Port)), 5*time.Second)
	if err != nil {
		l.send(J{"refused": id})
		return
	}
	defer s.Close()
	ws, err := l.socket("/api/device/tunnel/" + id)
	if err != nil {
		return
	}
	ws.SetReadLimit(32 << 20)
	t := websocket.NetConn(l.ctx, ws, websocket.MessageBinary)
	defer t.Close()
	l.mu.Lock()
	l.tunnels[t] = true
	l.mu.Unlock()
	defer func() { l.mu.Lock(); delete(l.tunnels, t); l.mu.Unlock() }()
	go func() { _, _ = io.Copy(s, t); s.Close() }()
	_, _ = io.Copy(t, s)
}

// watch changes who hears that the line dropped or came back
func (l *Link) watch(f func(bool)) { l.mu.Lock(); l.tell = f; l.mu.Unlock() }

// remote keeps this folder within reach of your other devices, without a conversation here.
func remote(folder string) error {
	if folder == "" {
		folder = "."
	}
	c, _, err := signed()
	if err != nil {
		return err
	}
	l, err := lend(c, folder, func(up bool) {
		if up {
			fmt.Println("Connected again.")
		} else {
			fmt.Println("The server is away. Trying again…")
		}
	})
	if err != nil {
		return err
	}
	defer l.Close()
	show("%s is open to your other devices. Start there with Code, %s.\n%s\n", bold.Render(tilde(l.folder)), strings.TrimSuffix(hostname(), ".local"), dim.Render("ctrl+c stops"))
	sig := make(chan os.Signal, 1)
	signal.Notify(sig, os.Interrupt, syscall.SIGTERM)
	<-sig
	return nil
}
