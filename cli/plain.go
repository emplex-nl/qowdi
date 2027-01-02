package main

// A conversation without the full screen: for scripts, pipes and -p. The answer goes to the output, the rest to the side.
import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"os/signal"
	"strings"
	"sync"

	"charm.land/lipgloss/v2"
)

// show prints with colour only where a person looks at it
func show(f string, a ...any)  { _, _ = lipgloss.Fprintf(os.Stdout, f, a...) }
func aside(f string, a ...any) { _, _ = lipgloss.Fprintf(os.Stderr, f, a...) }

type plainTalk struct {
	t       *Talk
	mu      sync.Mutex
	mid     bool
	said    map[string]int // what of every step was printed already, in letters
	shown   map[string]bool
	decided map[string]bool
	over    chan error
	last    float64
}

func once(t *Talk, first string, think bool) error {
	defer t.close()
	piped := ""
	if !inTTY && first != "" {
		// Something like: git diff | qowdi -p "what changed?"
		if s, err := os.Stdin.Stat(); err == nil && (s.Mode()&os.ModeNamedPipe != 0 || s.Mode().IsRegular()) && s.Size() >= 0 {
			b, _ := io.ReadAll(io.LimitReader(stdin, 200_000))
			piped = strings.TrimSpace(string(b))
		}
	}
	if piped != "" {
		first += "\n\n" + piped
	}
	if first == "" && inTTY {
		return errors.New(`Write your question behind it: qowdi -p "a question"`)
	}
	if t.thread == nil {
		x, err := t.start()
		if err != nil {
			return err
		}
		t.thread = x
	}
	p := &plainTalk{t: t, said: map[string]int{}, shown: map[string]bool{}, decided: map[string]bool{}, over: make(chan error, 1)}
	ctx, stop := context.WithCancel(context.Background())
	defer stop()
	ready := make(chan struct{})
	var opened sync.Once
	go t.c.events(ctx, func(n int) {
		opened.Do(func() { close(ready) })
		if n > 0 {
			p.catchUp()
		}
	}, p.hear, func(err error) {
		if errors.Is(err, errSignIn) {
			p.end(err)
			opened.Do(func() { close(ready) })
		}
	})
	<-ready
	halt := make(chan os.Signal, 1)
	signal.Notify(halt, os.Interrupt)
	defer signal.Stop(halt)
	say := func(s string) error {
		m, err := t.c.post("threads/"+t.thread.S("id")+"/messages", J{"content": s, "think": think})
		if err != nil {
			return err
		}
		p.mu.Lock()
		p.last = m.N("id")
		p.mu.Unlock()
		p.catchUp() // it may have answered already
		select {
		case err = <-p.over:
			t.c.seen(t.thread.S("id"))
			return err
		case <-halt:
			_, _ = t.c.post("threads/"+t.thread.S("id")+"/stop", nil)
			return errors.New("Stopped.")
		}
	}
	if first != "" {
		return say(first)
	}
	for {
		s, err := stdin.ReadString('\n')
		if s = strings.TrimSpace(s); s != "" {
			if err := say(s); err != nil {
				return err
			}
		}
		if err != nil {
			return nil
		}
	}
}
func (p *plainTalk) end(err error) {
	select {
	case p.over <- err:
	default:
	}
}
func (p *plainTalk) hear(e J) {
	if e.S("threadId") != p.t.thread.S("id") {
		return
	}
	switch e.S("type") {
	case "delta":
		if e.S("kind") == "text" {
			p.mu.Lock()
			p.print(fmt.Sprintf("%.0f/%.0f", e.N("messageId"), e.N("step")), e.S("text"))
			p.mu.Unlock()
		}
	case "approval":
		go p.ask()
	case "message":
		p.show(e.O("message"))
	}
}
func (p *plainTalk) print(k, s string) {
	p.said[k] += len(s)
	s = seen(s)
	if s != "" {
		fmt.Print(s)
		p.mid = !strings.HasSuffix(s, "\n")
	}
}
func (p *plainTalk) newline() {
	if p.mid {
		fmt.Println()
		p.mid = false
	}
}
func (p *plainTalk) show(m J) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if m.S("role") != "assistant" || p.last == 0 || m.N("id") <= p.last {
		return
	}
	for i, s := range m.L("steps") {
		k := fmt.Sprintf("%.0f/%d", m.N("id"), i)
		if t := s.S("text"); len(t) > p.said[k] && (len(s.L("calls")) > 0 || !m.B("running")) {
			p.print(k, t[p.said[k]:])
		}
		for _, c := range s.L("calls") {
			if st := c.S("status"); st != "running" && st != "waiting" && !p.shown[c.S("id")] {
				p.shown[c.S("id")] = true
				p.newline()
				if st == "done" {
					st = ""
				} else {
					st = " (" + st + ")"
				}
				aside("%s\n", dim.Render("  "+oneLine(c.S("title"))+st))
			}
		}
	}
	id := fmt.Sprintf("a%.0f", m.N("id"))
	if m.B("running") || p.shown[id] {
		return
	}
	p.shown[id] = true
	p.newline()
	if e := m.S("error"); e != "" {
		p.end(errors.New(e))
		return
	}
	p.end(nil)
}
func (p *plainTalk) catchUp() {
	d, err := p.t.c.get("threads/" + p.t.thread.S("id"))
	if err != nil {
		return
	}
	for _, m := range d.L("messages") {
		p.show(m)
	}
	if len(d.L("approvals")) > 0 {
		go p.ask()
	}
}

var asking sync.Mutex

func (p *plainTalk) ask() {
	asking.Lock()
	defer asking.Unlock()
	d, err := p.t.c.get("threads/" + p.t.thread.S("id"))
	if err != nil {
		return
	}
	for _, a := range d.L("approvals") {
		if p.decided[a.S("id")] {
			continue
		}
		p.decided[a.S("id")] = true
		x := a.O("detail")
		p.mu.Lock()
		p.newline()
		p.mu.Unlock()
		aside("\n%s\n", bold.Render(oneLine(a.S("title"))))
		for _, s := range []string{x.S("note"), x.S("code")} {
			if s != "" {
				aside("%s\n", seen(s))
			}
		}
		if f := x.O("diff"); f != nil {
			s, _, _ := changes(f.S("before"), f.S("after"), 100, 60)
			aside("%s\n", s)
		}
		q := "Allow? [y]es"
		if a.B("repeatable") {
			q += ", [a]lways in this chat"
		}
		answer := "no"
		s, err := line(q + ", [n]o: ")
		switch {
		case err != nil:
			aside("\nNobody can answer here, so this was not allowed. Use --trust edits or --trust full.\n")
		case yesTo(s):
			answer = "once"
		case a.B("repeatable") && strings.HasPrefix(strings.ToLower(s), "a"):
			answer = "chat"
		}
		if _, err := p.t.c.post("approvals/"+a.S("id"), J{"answer": answer}); err != nil {
			aside("%s\n", err.Error())
		}
	}
}
