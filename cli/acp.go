package main

// Qowdi inside other editors, over the Agent Client Protocol (https://agentclientprotocol.com), version 1.
// The editor starts this program and talks JSON over stdin and stdout, one message per line. Nothing else may be printed there.
import (
	"bufio"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"
	"unicode/utf16"
)

var kinds = map[string]string{"list_files": "search", "read_file": "read", "search_files": "search", "find_files": "search", "read_attachment": "read", "write_file": "edit", "edit_file": "edit", "run_command": "execute", "start_app": "execute", "stop_app": "execute", "app_log": "read", "check_app": "read", "web_search": "search", "web_read": "fetch", "browser_open": "fetch", "browser_read": "fetch", "use_skill": "read", "plan_steps": "think"}

type mode struct{ ID, Name, About string }

var modes = []mode{{"ask", "Ask", "Asks before it changes files or runs commands"}, {"edits", "Edit freely", "Changes files by itself, asks before commands"}, {"full", "Work freely", "Does not ask"}}

func kindOf(name string) string {
	if k := kinds[name]; k != "" {
		return k
	}
	return "other"
}
func progress(s string) string {
	switch s {
	case "running":
		return "in_progress"
	case "waiting":
		return "pending"
	case "done":
		return "completed"
	}
	return "failed"
}

type fault struct {
	code int
	text string
}

func (f fault) Error() string { return f.text }

const needsSignIn, invalid = -32000, -32602

var errACPSignIn = fault{needsSignIn, "Sign in first. Run in a terminal: qowdi login"}

type editor struct {
	out      sync.Mutex
	mu       sync.Mutex
	c        *Client
	count    int
	waiting  map[string]chan J
	sessions map[string]*acpSession
	greeted  bool
	heard    chan struct{} // closed when the first line to the server is open
}

func (e *editor) send(m J) {
	m["jsonrpc"] = "2.0"
	e.out.Lock()
	defer e.out.Unlock()
	w := json.NewEncoder(os.Stdout)
	w.SetEscapeHTML(false)
	_ = w.Encode(m)
}
func (e *editor) ask(method string, params J) J {
	e.mu.Lock()
	e.count++
	id := e.count
	ch := make(chan J, 1)
	e.waiting[key(id)] = ch
	e.mu.Unlock()
	e.send(J{"id": id, "method": method, "params": params})
	return <-ch
}
func (e *editor) client() *Client { e.mu.Lock(); defer e.mu.Unlock(); return e.c }

// Your chats, as they happen. One line for all sessions.
func (e *editor) listen() {
	e.mu.Lock()
	ready := e.heard
	if ready == nil {
		ready = make(chan struct{})
		e.heard = ready
		go e.follow(ready)
	}
	e.mu.Unlock()
	<-ready
}
func (e *editor) follow(ready chan struct{}) {
	var once sync.Once
	for {
		e.client().events(context.Background(), func(n int) {
			again := true
			once.Do(func() { again = false; close(ready) })
			if again {
				for _, s := range e.list() {
					s.catchUp()
				}
			}
		}, func(ev J) {
			if s := e.session(ev.S("threadId")); s != nil {
				s.hear(ev)
			}
		}, func(err error) { complain(err) })
		// Signed out. Somebody may sign in again meanwhile.
		time.Sleep(10 * time.Second)
	}
}
func complain(err error) {
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
	}
}
func (e *editor) session(id string) *acpSession {
	e.mu.Lock()
	defer e.mu.Unlock()
	return e.sessions[id]
}
func (e *editor) list() []*acpSession {
	e.mu.Lock()
	defer e.mu.Unlock()
	var out []*acpSession
	for _, s := range e.sessions {
		out = append(out, s)
	}
	return out
}

type acpTurn struct {
	id        float64
	cancelled bool
	done      chan error
	reason    string
}
type acpSession struct {
	e     *editor
	id    string
	cwd   string
	line  *Link
	mu    sync.Mutex
	title string
	said  map[string]string
	calls map[string]string
	ended map[float64]bool
	mine  map[float64]bool
	asked map[string]bool
	turn  *acpTurn
}

func (e *editor) open(t J, l *Link) *acpSession {
	s := &acpSession{e: e, id: t.S("id"), cwd: l.folder, line: l, title: t.S("title"), said: map[string]string{}, calls: map[string]string{}, ended: map[float64]bool{}, mine: map[float64]bool{}, asked: map[string]bool{}}
	e.mu.Lock()
	e.sessions[s.id] = s
	e.mu.Unlock()
	return s
}
func (s *acpSession) update(u J) {
	s.e.send(J{"method": "session/update", "params": J{"sessionId": s.id, "update": u}})
}
func (s *acpSession) path(p string) string {
	if filepath.IsAbs(p) {
		return p
	}
	return filepath.Join(s.cwd, p)
}
func text(t string) J { return J{"type": "text", "text": t} }
func (s *acpSession) chunk(kind, t string, id float64) {
	if t != "" {
		s.update(J{"sessionUpdate": kind, "content": text(t), "messageId": fmt.Sprintf("%.0f", id)})
	}
}
func (s *acpSession) diff(d J) J {
	var old any
	if b := d.S("before"); b != "" {
		old = b
	}
	return J{"type": "diff", "path": s.path(d.S("path")), "oldText": old, "newText": d.S("after")}
}
func (s *acpSession) shape(c J) J {
	a := c.O("args")
	out := J{"toolCallId": c.S("id"), "title": c.S("title"), "kind": kindOf(c.S("name")), "status": progress(c.S("status")), "rawInput": c["args"], "content": []J{}}
	if p := a.S("path"); p != "" {
		at := J{"path": s.path(p)}
		if n := a.N("from_line"); n > 0 {
			at["line"] = n
		}
		out["locations"] = []J{at}
	}
	if d := c.O("diff"); d != nil {
		out["content"] = []J{s.diff(d)}
	} else if r := c.S("result"); r != "" && c.S("status") != "running" && c.S("status") != "waiting" {
		out["content"] = []J{{"type": "content", "content": text(r)}}
	}
	return out
}

// Text comes in pieces. What a piece missed, such as during a lost connection, follows from the whole message.
func (s *acpSession) say(m, step float64, kind, piece string, whole *string) {
	k := fmt.Sprintf("%.0f %.0f %s", m, step, kind)
	had := s.said[k]
	more := piece
	if whole != nil {
		more = ""
		if strings.HasPrefix(*whole, had) {
			more = (*whole)[len(had):]
		}
	}
	if more == "" {
		return
	}
	s.said[k] = had + more
	if kind == "text" {
		s.chunk("agent_message_chunk", more, m)
	} else {
		s.chunk("agent_thought_chunk", more, m)
	}
}
func stamp(c J) string { return fmt.Sprintf("%s %s %t", c.S("status"), c.S("title"), c["diff"] != nil) }
func when(ms float64) string {
	return time.UnixMilli(int64(ms)).UTC().Format("2006-01-02T15:04:05.000Z")
}

// show is called with the lock held
func (s *acpSession) show(m J, whole bool) {
	id := m.N("id")
	if m.S("role") == "user" {
		if s.mine[id] {
			delete(s.mine, id)
		} else if !s.ended[id] && !m.B("hidden") {
			if s.turn != nil && s.turn.id == 0 {
				return
			}
			s.ended[id] = true
			s.chunk("user_message_chunk", m.S("content"), id)
		}
		return
	}
	for i, st := range m.L("steps") {
		if whole || !m.B("running") {
			th, tx := st.S("thought"), st.S("text")
			s.say(id, float64(i), "thinking", "", &th)
			s.say(id, float64(i), "text", "", &tx)
		}
		for _, c := range st.L("calls") {
			was, now := s.calls[c.S("id")], stamp(c)
			if was == now {
				continue
			}
			s.calls[c.S("id")] = now
			if c.S("name") == "plan_steps" {
				if steps := c.O("args").L("steps"); c.S("status") == "done" && steps != nil {
					entries := []J{}
					for _, p := range steps {
						st := map[string]string{"doing": "in_progress", "done": "completed"}[p.S("state")]
						if st == "" {
							st = "pending"
						}
						entries = append(entries, J{"content": p.S("text"), "priority": "medium", "status": st})
					}
					s.update(J{"sessionUpdate": "plan", "entries": entries})
				}
				continue
			}
			u := s.shape(c)
			u["sessionUpdate"] = "tool_call"
			if was != "" {
				u["sessionUpdate"] = "tool_call_update"
			}
			s.update(u)
		}
	}
	if !m.B("running") && !s.ended[id] {
		s.ended[id] = true
		if t := s.turn; t != nil && t.id != 0 && id > t.id {
			s.turn = nil
			go s.e.client().seen(s.id)
			if e := m.S("error"); e != "" {
				t.done <- fault{-32603, e}
			} else {
				t.reason = "end_turn"
				if m.B("stopped") || t.cancelled {
					t.reason = "cancelled"
				}
				t.done <- nil
			}
		}
		time.AfterFunc(1500*time.Millisecond, s.name)
	}
}
func (s *acpSession) name() {
	d, err := s.e.client().get("threads/" + s.id)
	if err != nil {
		return
	}
	t := d.O("thread")
	s.mu.Lock()
	defer s.mu.Unlock()
	if t.S("title") != s.title {
		s.title = t.S("title")
		s.update(J{"sessionUpdate": "session_info_update", "title": s.title, "updatedAt": when(t.N("updated"))})
	}
}
func (s *acpSession) questions() {
	c := s.e.client()
	now, err := c.get("threads/" + s.id)
	if err != nil {
		complain(err)
		return
	}
	for _, a := range now.L("approvals") {
		s.mu.Lock()
		known := s.asked[a.S("id")]
		s.asked[a.S("id")] = true
		s.mu.Unlock()
		if known {
			continue
		}
		call := J{}
		for _, m := range now.L("messages") {
			for _, st := range m.L("steps") {
				for _, x := range st.L("calls") {
					if x.S("approval") == a.S("id") {
						call = x
					}
				}
			}
		}
		d := a.O("detail")
		content := []J{}
		if d.O("diff") != nil {
			content = append(content, s.diff(d.O("diff")))
		} else {
			if n := d.S("note"); n != "" {
				content = append(content, J{"type": "content", "content": text(n)})
			}
			if n := d.S("code"); n != "" {
				content = append(content, J{"type": "content", "content": text("```\n" + n + "\n```")})
			}
		}
		id := call.S("id")
		if id == "" {
			id = a.S("id")
		}
		options := []J{{"optionId": "once", "name": "Allow", "kind": "allow_once"}}
		if a.B("repeatable") {
			options = append(options, J{"optionId": "chat", "name": "Always allow in this chat", "kind": "allow_always"})
		}
		options = append(options, J{"optionId": "no", "name": "Do not allow", "kind": "reject_once"})
		go func() {
			r := s.e.ask("session/request_permission", J{"sessionId": s.id, "toolCall": J{"toolCallId": id, "title": a.S("title"), "kind": kindOf(call.S("name")), "status": "pending", "content": content}, "options": options})
			answer := "no"
			if o := r.O("outcome"); o.S("outcome") == "selected" {
				switch v := o.S("optionId"); v {
				case "once", "chat":
					answer = v
				}
			}
			_, err := c.post("approvals/"+a.S("id"), J{"answer": answer}) // may be answered on another device meanwhile
			complain(err)
		}()
	}
}
func (s *acpSession) hear(e J) {
	s.mu.Lock()
	defer s.mu.Unlock()
	switch e.S("type") {
	case "delta":
		kind := "thinking"
		if e.S("kind") == "text" {
			kind = "text"
		}
		s.say(e.N("messageId"), e.N("step"), kind, e.S("text"), nil)
	case "message":
		s.show(e.O("message"), false)
	case "approval":
		go s.questions()
	}
}
func (s *acpSession) messages() []J {
	d, err := s.e.client().get("threads/" + s.id)
	complain(err)
	return d.L("messages")
}
func (s *acpSession) catchUp() {
	l := s.messages()
	s.mu.Lock()
	for _, m := range l[max(0, len(l)-2):] {
		s.show(m, true)
	}
	s.mu.Unlock()
	s.questions()
}
func (s *acpSession) replay() {
	l := s.messages()
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, m := range l {
		s.show(m, true)
	}
}

// Going on without showing the past: note what is there, say nothing.
func (s *acpSession) skip() {
	l := s.messages()
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, m := range l {
		if m.S("role") == "user" {
			s.ended[m.N("id")] = true
		} else if !m.B("running") {
			s.ended[m.N("id")] = true
			for i, x := range m.L("steps") {
				s.said[fmt.Sprintf("%.0f %d text", m.N("id"), i)] = x.S("text")
				s.said[fmt.Sprintf("%.0f %d thinking", m.N("id"), i)] = x.S("thought")
				for _, c := range x.L("calls") {
					s.calls[c.S("id")] = stamp(c)
				}
			}
		}
	}
}
func (s *acpSession) near(uri string) string {
	u, err := url.Parse(uri)
	if err != nil || u.Scheme != "file" {
		return uri
	}
	r, err := filepath.Rel(s.cwd, u.Path)
	if err != nil || strings.HasPrefix(r, "..") {
		return u.Path
	}
	return r
}

var notWord = regexp.MustCompile(`\W.*`)

func (s *acpSession) prompt(blocks []J) (string, error) {
	c := s.e.client()
	s.mu.Lock()
	if s.turn != nil {
		s.mu.Unlock()
		return "", fault{invalid, "The last answer is not finished yet."}
	}
	t := &acpTurn{done: make(chan error, 1)}
	s.turn = t
	s.mu.Unlock()
	err := func() error {
		var b strings.Builder
		var files []any
		for _, x := range blocks {
			r := x.O("resource")
			switch x.S("type") {
			case "text":
				b.WriteString(x.S("text"))
			case "resource_link":
				b.WriteString(" `" + s.near(x.S("uri")) + "` ")
			case "resource":
				if txt, ok := r["text"].(string); ok {
					b.WriteString("\n\n" + s.near(r.S("uri")) + ":\n```\n" + txt + "\n```\n")
				} else {
					b.WriteString(" `" + s.near(r.S("uri")) + "` ")
				}
			case "image":
				kind := "png"
				if _, k, ok := strings.Cut(x.S("mimeType"), "/"); ok {
					kind = notWord.ReplaceAllString(k, "")
				}
				data, err := base64.StdEncoding.DecodeString(x.S("data"))
				if err != nil {
					return fault{invalid, "That picture could not be read."}
				}
				f, err := c.upload("picture."+kind, data)
				if err != nil {
					return err
				}
				files = append(files, f["id"])
			default:
				return fault{invalid, "Qowdi does not read " + x.S("type") + " here."}
			}
		}
		content := strings.TrimSpace(b.String())
		if len(utf16.Encode([]rune(content))) > 40_000 {
			return fault{invalid, "That is too long for one message. Point to the files instead."}
		}
		body := J{"content": content}
		if files != nil {
			body["files"] = files
		}
		m, err := c.post("threads/"+s.id+"/messages", body)
		if err != nil {
			return err
		}
		s.mu.Lock()
		s.mine[m.N("id")] = true
		t.id = m.N("id")
		stop := t.cancelled
		s.mu.Unlock()
		if stop {
			s.stop()
		}
		// The answer may have been finished before the server said that it got the question.
		if l := s.messages(); len(l) > 0 {
			if x := l[len(l)-1]; x.N("id") > m.N("id") && !x.B("running") {
				s.mu.Lock()
				if s.turn == t {
					delete(s.ended, x.N("id"))
					s.show(x, true)
				}
				s.mu.Unlock()
			}
		}
		return nil
	}()
	if err == nil {
		err = <-t.done
	}
	if err != nil {
		s.mu.Lock()
		if s.turn == t {
			s.turn = nil
		}
		s.mu.Unlock()
	}
	return t.reason, err
}
func (s *acpSession) stop() {
	s.mu.Lock()
	t := s.turn
	if t != nil {
		t.cancelled = true
	}
	s.mu.Unlock()
	if t != nil && t.id != 0 {
		_, err := s.e.client().post("threads/"+s.id+"/stop", nil)
		complain(err)
	}
}

func (e *editor) account() (J, error) {
	c := loadClient()
	if c.Token == "" {
		return nil, errACPSignIn
	}
	e.mu.Lock()
	if e.c == nil || e.c.Token != c.Token || e.c.URL != c.URL {
		e.c = c
	}
	e.mu.Unlock()
	me, err := e.client().get("me")
	if errors.Is(err, errSignIn) {
		return nil, errACPSignIn
	}
	return me, err
}
func modeState(t J) J {
	now := t.S("trust")
	if now == "" {
		now = "ask"
	}
	all := []J{}
	for _, m := range modes {
		all = append(all, J{"id": m.ID, "name": m.Name, "description": m.About})
	}
	return J{"currentModeId": now, "availableModes": all}
}
func otherServers(p J) {
	var names []string
	for _, m := range p.L("mcpServers") {
		names = append(names, m.S("name"))
	}
	if names != nil {
		fmt.Fprintln(os.Stderr, "Qowdi uses the MCP servers from its own settings. Not used: "+strings.Join(names, ", "))
	}
}
func (e *editor) back(p J) (*acpSession, J, error) {
	if _, err := e.account(); err != nil {
		return nil, nil, err
	}
	otherServers(p)
	d, err := e.client().get("threads/" + url.PathEscape(p.S("sessionId")))
	if err != nil {
		return nil, nil, err
	}
	t := d.O("thread")
	if t.S("kind") != "code" || !fromHere(t) {
		return nil, nil, fault{invalid, "That session belongs to another computer."}
	}
	if s := e.session(t.S("id")); s != nil {
		s.line.Close()
	}
	l, err := lend(e.client(), t.S("cwd"), nil)
	if err != nil {
		return nil, nil, err
	}
	if t, err = moved(e.client(), t); err != nil {
		l.Close()
		return nil, nil, err
	}
	e.listen()
	return e.open(t, l), t, nil
}
func (e *editor) method(name string, p J) (any, error) {
	at := func() (*acpSession, error) {
		if s := e.session(p.S("sessionId")); s != nil {
			return s, nil
		}
		return nil, fault{invalid, "There is no such session."}
	}
	switch name {
	case "initialize":
		e.mu.Lock()
		e.greeted = true
		e.mu.Unlock()
		login := J{"id": "login", "name": "Sign in to Qowdi", "description": "Run in a terminal: qowdi login"}
		if p.O("clientCapabilities").O("auth").B("terminal") {
			login = J{"id": "login", "type": "terminal", "name": "Sign in to Qowdi", "args": []string{"login"}}
		}
		return J{"protocolVersion": 1, "agentInfo": J{"name": "qowdi", "title": "Qowdi", "version": version}, "agentCapabilities": J{"loadSession": true, "promptCapabilities": J{"image": true, "embeddedContext": true}, "sessionCapabilities": J{"list": J{}, "resume": J{}, "close": J{}}}, "authMethods": []J{login}}, nil
	case "authenticate":
		_, err := e.account()
		return J{}, err
	case "session/new":
		if !filepath.IsAbs(p.S("cwd")) {
			return nil, fault{invalid, "The folder needs a full path."}
		}
		me, err := e.account()
		if err != nil {
			return nil, err
		}
		otherServers(p)
		l, err := lend(e.client(), p.S("cwd"), nil)
		if err != nil {
			return nil, err
		}
		e.listen()
		t, err := e.client().post("threads", J{"agentId": me.O("plain")["id"], "kind": "code", "deviceId": l.id, "cwd": l.folder, "trust": "ask"})
		if err != nil {
			l.Close()
			return nil, err
		}
		e.open(t, l)
		return J{"sessionId": t.S("id"), "modes": modeState(t)}, nil
	case "session/load", "session/resume":
		s, t, err := e.back(p)
		if err != nil {
			return nil, err
		}
		if name == "session/load" {
			s.replay()
		} else {
			s.skip()
		}
		return J{"modes": modeState(t)}, nil
	case "session/list":
		if _, err := e.account(); err != nil {
			return nil, err
		}
		l, err := e.client().all("threads?kind=code")
		out := []J{}
		for _, t := range l {
			if fromHere(t) && (p.S("cwd") == "" || t.S("cwd") == p.S("cwd")) {
				title := t.S("title")
				if title == "" {
					title = "New session"
				}
				out = append(out, J{"sessionId": t.S("id"), "cwd": t.S("cwd"), "title": title, "updatedAt": when(t.N("updated"))})
			}
		}
		return J{"sessions": out}, err
	case "session/set_mode":
		s, err := at()
		if err != nil {
			return nil, err
		}
		for _, m := range modes {
			if m.ID == p.S("modeId") {
				_, err := e.client().patch("threads/"+s.id, J{"trust": m.ID})
				return J{}, err
			}
		}
		return nil, fault{invalid, "There is no such mode."}
	case "session/prompt":
		s, err := at()
		if err != nil {
			return nil, err
		}
		why, err := s.prompt(p.L("prompt"))
		return J{"stopReason": why}, err
	case "session/cancel":
		s, err := at()
		if err == nil {
			s.stop()
		}
		return nil, err
	case "session/close":
		s, err := at()
		if err != nil {
			return nil, err
		}
		s.stop()
		s.line.Close()
		e.mu.Lock()
		delete(e.sessions, s.id)
		e.mu.Unlock()
		return J{}, nil
	}
	return nil, fault{-32601, "Qowdi does not know " + name + "."}
}
func (e *editor) take(m J) {
	if m.S("method") == "" {
		e.mu.Lock()
		w := e.waiting[key(m["id"])]
		delete(e.waiting, key(m["id"]))
		e.mu.Unlock()
		if w != nil {
			w <- m.O("result")
		}
		return
	}
	e.mu.Lock()
	greeted := e.greeted
	e.mu.Unlock()
	var r any
	var err error
	if !greeted && m.S("method") != "initialize" {
		err = fault{-32600, "Start with initialize."}
	} else {
		r, err = e.method(m.S("method"), m.O("params"))
	}
	id, wants := m["id"]
	if !wants {
		complain(err)
		return
	}
	if err != nil {
		code := -32603
		var f fault
		if errors.As(err, &f) {
			code = f.code
		}
		e.send(J{"id": id, "error": J{"code": code, "message": err.Error()}})
		return
	}
	e.send(J{"id": id, "result": r})
}
func acp() error {
	e := &editor{waiting: map[string]chan J{}, sessions: map[string]*acpSession{}}
	in := bufio.NewReaderSize(os.Stdin, 1<<20)
	for {
		l, err := in.ReadBytes('\n')
		if strings.TrimSpace(string(l)) != "" {
			var m map[string]any
			if json.Unmarshal(l, &m) != nil {
				e.send(J{"id": nil, "error": J{"code": -32700, "message": "That is not JSON."}})
			} else if J(m).S("method") == "initialize" {
				e.take(m) // what follows may count on it
			} else {
				go e.take(m)
			}
		}
		if err != nil {
			break
		}
	}
	// The editor is gone: nobody can answer any more, so stop what is running.
	var wg sync.WaitGroup
	for _, s := range e.list() {
		wg.Go(func() { s.stop(); s.line.Close() })
	}
	wg.Wait()
	return nil
}
