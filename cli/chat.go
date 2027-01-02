package main

// The chat in your terminal. What is finished scrolls up and stays yours to copy; only what still moves is drawn again.
import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"time"

	"charm.land/bubbles/v2/textarea"
	tea "charm.land/bubbletea/v2"
	"charm.land/lipgloss/v2"
)

type piece struct {
	raw string
	put int
}
type file struct{ id, name string }
type ui struct {
	c     *Client
	me    J
	talk  *Talk
	w, h  int
	tick  int
	input textarea.Model
	pages []*page
	first string
	open  *page

	out      []string
	printing bool
	last     string // what kind of thing was printed last

	gen       int // which conversation this is
	busy      bool
	since     time.Time
	said      map[string]*piece
	now       string // the piece being written
	thought   string
	shown     map[string]bool
	mine      map[string]int
	running   []J
	plan      []J
	queue     []string
	files     []file
	editing   float64
	asking    []J
	askAt     int
	decided   map[string]bool
	think     bool
	research  bool
	note      string
	noteUntil time.Time
	online    bool
	news      string
	full      string // the whole last result, for ctrl+o
	lastText  string

	menu    []choice
	menuAt  int
	menuOff bool
	paths   []string
	skills  []J
	past    []string
	pastAt  int
	kept    string
	escAt   time.Time
	quitAt  time.Time
	away    bool
	bye     string
	stop    context.CancelFunc
}
type choice struct{ insert, title, about string }

var prog *tea.Program

type tickMsg struct{}
type printedMsg struct{}
type eventMsg struct{ J }
type lineMsg struct {
	up  bool
	n   int
	err error
}
type linkMsg struct{ up bool }
type threadMsg struct {
	gen    int
	thread J
	text   string
	err    error
}
type sentMsg struct {
	gen  int
	m    J
	text string
	err  error
}
type syncMsg struct {
	gen int
	d   J
	err error
	all bool
}
type talkMsg struct {
	t    *Talk
	d    J
	err  error
	text string
}
type meMsg struct{ J }
type sayMsg struct {
	text string
	err  error
}
type pathsMsg []string
type skillsMsg []J
type newsMsg string
type fileMsg struct {
	f   file
	err error
}
type draftMsg string

func chat(c *Client, me J, t *Talk, first string, open *page) error {
	u := &ui{c: c, me: me, talk: t, w: 80, h: 24, first: first, open: open, online: true}
	u.reset()
	a := textarea.New()
	a.ShowLineNumbers = false
	a.CharLimit = 0
	a.DynamicHeight = true
	a.MinHeight = 1
	a.MaxHeight = 10
	a.SetPromptFunc(2, func(l textarea.PromptInfo) string {
		if l.LineNumber == 0 {
			return "› "
		}
		return "  "
	})
	a.SetVirtualCursor(false)
	bare(&a)
	a.Focus()
	u.input = a
	u.hint()
	if b, err := os.ReadFile(pastFile()); err == nil {
		_ = json.Unmarshal(b, &u.past)
	}
	u.pastAt = len(u.past)
	u.stop = func() {}
	prog = tea.NewProgram(u)
	_, err := prog.Run()
	u.stop()
	if u.talk.thread != nil && u.busy && u.talk.link != nil {
		_, _ = c.post("threads/"+u.talk.thread.S("id")+"/stop", nil)
	}
	u.talk.close()
	if u.bye != "" {
		fmt.Println(u.bye)
	}

	return err
}
func pastFile() string { return filepath.Join(home(), "cli-history.json") }
func (u *ui) reset() {
	u.gen++
	u.busy, u.now, u.thought, u.running, u.plan, u.queue, u.asking, u.editing = false, "", "", nil, nil, nil, nil, 0
	u.said, u.shown, u.mine, u.decided = map[string]*piece{}, map[string]bool{}, map[string]int{}, map[string]bool{}
}
func (u *ui) hint() {
	u.input.Placeholder = "Message Qowdi"
	if u.talk.agent.S("name") != "" && !u.talk.agent.B("plain") {
		u.input.Placeholder = "Message " + u.talk.agent.S("name")
	}
	if u.talk.kind == "code" {
		u.input.Placeholder = "What should we build or fix?"
	}
}
func (u *ui) toast(s string) { u.note, u.noteUntil = s, time.Now().Add(6*time.Second) }
func ticking() tea.Cmd {
	return tea.Tick(140*time.Millisecond, func(time.Time) tea.Msg { return tickMsg{} })
}

func (u *ui) Init() tea.Cmd {
	ctx, stop := context.WithCancel(context.Background())
	old := u.stop
	u.stop = func() { stop(); old() }
	go u.c.events(ctx, func(n int) { prog.Send(lineMsg{up: true, n: n}) }, func(e J) { prog.Send(eventMsg{e}) }, func(err error) { prog.Send(lineMsg{err: err}) })
	cmds := []tea.Cmd{ticking(), u.getPaths(), func() tea.Msg { l, _ := u.c.all("skills"); return skillsMsg(l) }, func() tea.Msg { return newsMsg(u.c.newer().text()) }}
	if u.talk.link != nil {
		u.talk.link.watch(func(up bool) { prog.Send(linkMsg{up}) })
	}
	return tea.Batch(cmds...)
}
func (u *ui) getPaths() tea.Cmd {
	t := u.talk
	if t.kind != "code" {
		return func() tea.Msg { return pathsMsg(nil) }
	}
	return func() tea.Msg {
		if t.link != nil {
			l, _ := walk(t.link.folder, ".", 2000)
			return pathsMsg(l)
		}
		if t.thread == nil {
			return pathsMsg(nil)
		}
		v, _ := t.c.do("GET", "code/"+t.thread.S("id")+"/files", nil)
		return pathsMsg(pathsIn(v))
	}
}
func pathsIn(v any) []string {
	var out []string
	switch x := v.(type) {
	case []any:
		for _, e := range x {
			if s, ok := e.(string); ok {
				out = append(out, s)
			} else if m, ok := e.(map[string]any); ok {
				out = append(out, J(m).S("path"))
			}
		}
	case map[string]any:
		if f, ok := x["files"]; ok {
			return pathsIn(f)
		}
	}
	return out
}

// put adds something finished to what scrolls up
func (u *ui) put(kind, s string) {
	if s == "" {
		return
	}
	if !(kind == "tool" && u.last == "tool") {
		s = "\n" + s
	}
	u.last = kind
	u.out = append(u.out, s)
}
func (u *ui) flush() tea.Cmd {
	if u.printing || len(u.out) == 0 {
		return nil
	}
	s := strings.Join(u.out, "\n")
	u.out = nil
	u.printing = true
	return tea.Sequence(tea.Println(s), func() tea.Msg { return printedMsg{} })
}

func (u *ui) hello() {
	t := u.talk
	who := bold.Render("Qowdi")
	if !t.agent.B("plain") {
		who = bold.Render(t.agent.S("name"))
		if r := t.agent.S("role"); r != "" {
			who += dim.Render("  " + r)
		}
	}
	l := []string{who, dim.Render(fit(u.model(), u.w-14))}
	if p := t.place(); p != "" {
		l = append(l, dim.Render(fit(p, u.w-14)))
	} else {
		l = append(l, dim.Render(strings.TrimPrefix(strings.TrimPrefix(u.c.URL, "https://"), "http://")))
	}
	u.put("hello", welcome(l...))
}
func (u *ui) model() string {
	s := u.me.O("status")
	if u.talk != nil && !u.talk.agent.B("plain") {
		s = J{"engine": s["engine"], "models": s["models"]}
	}
	// A code session keeps who it began with
	if t := u.talk; t != nil && t.kind == "code" {
		k := t.with
		if t.thread != nil {
			k = t.thread.S("provider")
		}
		if usual, _, _ := strings.Cut(s.S("partner"), "@"); partnerName[k] != "" && k != usual {
			return partnerName[k]
		} else if partnerName[k] == "" && k != "" {
			s = J{"engine": k, "models": s["models"]}
		}
	}
	return modelLine(s)
}

// modelLine says who answers, as chosen in Settings
func modelLine(s J) string {
	if k, _, _ := strings.Cut(s.S("partner"), "@"); partnerName[k] != "" {
		l := partnerName[k]
		if m := s.S("partnerModel"); m != "" && m != "default" {
			l += " · " + m
		}
		if on := s.S("partnerOn"); on != "" {
			l += " · On " + on
		}
		return l
	}
	if s.S("engine") == "openrouter" {
		return s.O("models").O("openrouter").S("chat") + " · OpenRouter"
	}
	if s.S("engine") == "venice" {
		return s.O("models").O("venice").S("chat") + " · Venice"
	}
	n := s.O("models").O("local").O("chat").S("name")
	if n == "" {
		return "No model installed"
	}
	return n + " · On server"
}

func (u *ui) Update(msg tea.Msg) (tea.Model, tea.Cmd) {
	c := u.update(msg)
	return u, tea.Batch(c, u.flush())
}
func (u *ui) update(msg tea.Msg) tea.Cmd {
	switch m := msg.(type) {
	case tea.WindowSizeMsg:
		was := u.w
		u.w, u.h = max(24, m.Width), max(8, m.Height)
		u.input.SetWidth(u.w)
		if u.last == "" {
			u.hello()
			var c tea.Cmd
			if u.talk.thread != nil {
				c = u.sync(true)
			}
			if u.open != nil {
				c = tea.Batch(c, u.push(u.open))
			}
			if u.first != "" {
				f := u.first
				u.first = ""
				c = tea.Batch(c, u.send(f))
			}
			return c
		}
		if was > u.w {
			return nil
		}
	case tea.FocusMsg:
		u.away = false
	case tea.BlurMsg:
		u.away = true
	case tickMsg:
		u.tick++
		return ticking()
	case printedMsg:
		u.printing = false
	case lineMsg:
		if m.err != nil {
			if errors.Is(m.err, errSignIn) {
				u.bye = "You are signed out. Sign in again with: qowdi login"
				return tea.Quit
			}
			u.online = false
			return nil
		}
		u.online = true
		if m.n > 0 && u.talk.thread != nil {
			return u.sync(false)
		}
	case linkMsg:
		if m.up {
			u.put("note", "  "+dim.Render("Connected again."))
		} else {
			u.put("note", "  "+dim.Render("The connection to Qowdi dropped. Trying again."))
		}
	case eventMsg:
		return u.event(m.J)
	case threadMsg:
		if m.gen != u.gen {
			return nil
		}
		if m.err != nil {
			u.failed(m.text, m.err)
			return nil
		}
		u.talk.thread = m.thread
		return u.post(m.text)
	case sentMsg:
		if m.gen != u.gen {
			return nil
		}
		if m.err != nil {
			u.mine[m.text]--
			u.failed(m.text, m.err)
			return nil
		}
		u.shown[fmt.Sprintf("u%.0f", m.m.N("id"))] = true
		// The answer may have been finished before the server said that it got the question.
		gen := u.gen
		return tea.Tick(2*time.Second, func(time.Time) tea.Msg {
			if gen != u.gen {
				return nil
			}
			return u.sync(false)()
		})
	case syncMsg:
		return u.synced(m)
	case talkMsg:
		if m.err != nil {
			u.put("error", "  "+red.Render(seen(m.err.Error())))
			return nil
		}
		old := u.talk
		if old != m.t && old.link != nil && old.link != m.t.link {
			if old.thread != nil && u.busy {
				id := old.thread.S("id")
				go func() { _, _ = u.c.post("threads/"+id+"/stop", nil) }()
			}
			go old.close()
		}
		u.talk = m.t
		if m.t.link != nil {
			m.t.link.watch(func(up bool) { prog.Send(linkMsg{up}) })
		}
		u.reset()
		u.pages = nil
		u.hint()
		u.hello()
		c := u.getPaths()
		if m.d != nil {
			c = tea.Batch(c, u.synced(syncMsg{gen: u.gen, d: m.d, all: true}))
		}
		if m.text != "" {
			c = tea.Batch(c, u.send(m.text))
		}
		return c
	case meMsg:
		if m.J != nil {
			u.me = m.J
			if u.talk.agent != nil {
				u.talk.agent = agentOf(u.me, u.talk.agent.S("id"))
				u.hint()
			}
		}
	case sayMsg:
		if m.err != nil {
			u.put("error", indent(red.Render(wrap(seen(m.err.Error()), u.w-4)), "  ", "  "))
		} else {
			u.put("note", indent(m.text, "  ", "  "))
		}
	case pathsMsg:
		u.paths = m
		u.complete()
	case skillsMsg:
		u.skills = m
	case newsMsg:
		u.news = string(m)
	case fileMsg:
		if m.err != nil {
			u.toast(m.err.Error())
		} else {
			u.files = append(u.files, m.f)
		}
	case draftMsg:
		u.input.SetValue(string(m))
		u.input.MoveToEnd()
	case editMsg:
		u.editing = float64(m)
	case trustMsg:
		return u.setTrust(string(m))
	case loadedMsg:
		m.p.busy, m.p.loaded = false, true
		if m.err != nil {
			m.p.err = m.err.Error()
		} else {
			m.p.items, m.p.err = m.items, ""
			if m.note != "" {
				m.p.note = m.note
			}
		}
		m.p.settle()
	case doneMsg:
		return tea.Batch(u.after(m), u.getMe())
	case tea.PasteMsg:
		return u.paste(m)
	case tea.KeyPressMsg:
		return u.key(m)
	default:
		if len(u.pages) > 0 {
			if f := u.pages[len(u.pages)-1].form; f != nil {
				return f.type_(msg)
			}
			return nil
		}
		var c tea.Cmd
		u.input, c = u.input.Update(msg)
		return c
	}
	return nil
}
func (u *ui) getMe() tea.Cmd { return func() tea.Msg { me, _ := u.c.get("me"); return meMsg{me} } }
func (u *ui) failed(text string, err error) {
	u.put("error", indent(red.Render(wrap(seen(err.Error()), u.w-4)), "  ", "  "))
	u.busy = false
	if text != "" && u.input.Value() == "" {
		u.input.SetValue(text)
		u.input.MoveToEnd()
	}
}

// Sending
func (u *ui) send(text string) tea.Cmd {
	if u.busy {
		u.queue = append(u.queue, text)
		return nil
	}
	shown := text
	for _, f := range u.files {
		shown += "\n[" + f.name + "]"
	}
	u.put("you", u.yours(strings.TrimSpace(shown)))
	u.busy, u.since, u.plan, u.thought = true, time.Now(), nil, ""
	if u.talk.thread == nil {
		t, gen := u.talk, u.gen
		return func() tea.Msg { d, err := t.start(); return threadMsg{gen, d, text, err} }
	}
	return u.post(text)
}
func (u *ui) yours(s string) string {
	return indent(wrap(seen(s), u.w-4), bold.Render("› "), "  ")
}
func (u *ui) post(text string) tea.Cmd {
	u.mine[text]++
	b := J{"content": text, "think": u.think, "research": u.research}
	if u.files != nil {
		ids := []string{}
		for _, f := range u.files {
			ids = append(ids, f.id)
		}
		b["files"] = ids
	}
	u.files = nil
	path := "threads/" + u.talk.thread.S("id") + "/messages"
	if u.editing != 0 {
		path = "threads/" + u.talk.thread.S("id") + "/edit"
		b["messageId"] = u.editing
		u.editing = 0
	}
	gen := u.gen
	return func() tea.Msg { m, err := u.c.post(path, b); return sentMsg{gen, m, text, err} }
}
func (u *ui) sync(all bool) tea.Cmd {
	id, gen := u.talk.thread.S("id"), u.gen
	return func() tea.Msg { d, err := u.c.get("threads/" + id); return syncMsg{gen, d, err, all} }
}
func (u *ui) synced(m syncMsg) tea.Cmd {
	if m.gen != u.gen || m.err != nil {
		return nil
	}
	u.talk.thread = m.d.O("thread")
	l := m.d.L("messages")
	from := max(0, len(l)-2)
	if m.all {
		from = max(0, len(l)-24)
		if from > 0 {
			u.put("note", "  "+dim.Render(count(from, "earlier message", "earlier messages")))
		}
	}
	var c tea.Cmd
	for _, x := range l[from:] {
		c = tea.Batch(c, u.show(x, true))
	}
	return tea.Batch(c, u.approvals(m.d.L("approvals")))
}

// Hearing
func (u *ui) event(e J) tea.Cmd {
	switch e.S("type") {
	case "changed":
		switch e.S("what") {
		case "status", "agents":
			return u.getMe()
		}
		return nil
	}
	if u.talk.thread == nil || e.S("threadId") != u.talk.thread.S("id") {
		return nil
	}
	switch e.S("type") {
	case "delta":
		u.begin()
		if e.S("kind") != "text" {
			u.thought += e.S("text")
			if len(u.thought) > 4000 {
				u.thought = strings.ToValidUTF8(u.thought[len(u.thought)-2000:], "")
			}
			return nil
		}
		k := fmt.Sprintf("%.0f/%.0f", e.N("messageId"), e.N("step"))
		p := u.piece(k)
		p.raw += e.S("text")
		if u.now != k {
			u.settle(u.now)
			u.now = k
		}
		if n := finished(p.raw[p.put:]); n > 0 {
			u.commit(p, p.put+n)
		}
	case "message":
		if m := e.O("message"); m.S("role") == "assistant" && !m.B("running") {
			go u.talk.c.seen(u.talk.thread.S("id"))
		}
		return u.show(e.O("message"), false)
	case "approval":
		return u.sync(false)
	case "rewound":
		u.said, u.now = map[string]*piece{}, ""
	}
	return nil
}
func (u *ui) piece(k string) *piece {
	p := u.said[k]
	if p == nil {
		p = &piece{}
		u.said[k] = p
	}
	return p
}
func (u *ui) commit(p *piece, to int) {
	s := strings.Trim(p.raw[p.put:to], "\n")
	p.put = to
	if strings.TrimSpace(s) != "" {
		u.put("text", markdown(s, u.w))
	}
}
func (u *ui) settle(k string) {
	if p := u.said[k]; p != nil && p.put < len(p.raw) {
		u.commit(p, len(p.raw))
	}
	if u.now == k {
		u.now = ""
	}
}
func (u *ui) begin() {
	if !u.busy {
		u.busy, u.since = true, time.Now()
	}
}
func (u *ui) show(m J, whole bool) tea.Cmd {
	id := m.N("id")
	if m.S("role") == "user" {
		k := fmt.Sprintf("u%.0f", id)
		if u.shown[k] || m.B("hidden") {
			return nil
		}
		u.shown[k] = true
		if u.mine[m.S("content")] > 0 {
			u.mine[m.S("content")]--
			return nil
		}
		s := m.S("content")
		for _, f := range m.L("files") {
			s += "\n[" + f.S("name") + "]"
		}
		u.put("you", u.yours(s))
		return nil
	}
	if u.shown[fmt.Sprintf("a%.0f", id)] {
		return nil
	}
	steps := m.L("steps")
	u.running = nil
	for i, s := range steps {
		k := fmt.Sprintf("%.0f/%d", id, i)
		p := u.piece(k)
		done := !m.B("running") || i < len(steps)-1 || len(s.L("calls")) > 0
		if t := s.S("text"); (whole || done) && strings.HasPrefix(t, p.raw) {
			p.raw = t
		}
		if done {
			u.settle(k)
		} else if p.raw != "" {
			u.now = k
		}
		for _, c := range s.L("calls") {
			if c.S("name") == "plan_steps" {
				if l := c.O("args").L("steps"); l != nil {
					u.plan = l
				}
				continue
			}
			st := c.S("status")
			if st == "running" || st == "waiting" {
				if m.B("running") {
					u.running = append(u.running, c)
				}
				continue
			}
			if !u.shown[c.S("id")] {
				u.shown[c.S("id")] = true
				u.thought = ""
				u.did(c)
			}
		}
	}
	if m.B("running") {
		u.begin()
		return nil
	}
	u.shown[fmt.Sprintf("a%.0f", id)] = true
	if steps == nil && m.S("content") != "" {
		u.put("text", markdown(m.S("content"), u.w))
	}
	u.lastText = m.S("content")
	for _, f := range m.L("files") {
		u.put("note", "  "+f.S("name")+dim.Render("  /files to save it"))
	}
	if e := m.S("error"); e != "" {
		u.put("error", indent(red.Render(wrap(seen(e), u.w-4)), "  ", "  "))
	} else if m.B("stopped") {
		u.put("note", "  "+dim.Render("Stopped."))
	}
	return u.end()
}

// did shows one finished piece of work
func (u *ui) did(c J) {
	mark := "•"
	tail := ""
	switch c.S("status") {
	case "done":
	case "declined", "refused":
		mark, tail = red.Render("•"), dim.Render("  declined")
	case "stopped":
		mark, tail = dim.Render("•"), dim.Render("  stopped")
	default:
		mark, tail = red.Render("•"), red.Render("  did not work")
	}
	s := mark + " " + fit(oneLine(c.S("title")), u.w-18) + tail
	if d := c.O("diff"); d != nil && c.S("status") == "done" {
		all, add, gone := changes(d.S("before"), d.S("after"), u.w-8, 0)
		u.full = all
		few, _, _ := changes(d.S("before"), d.S("after"), u.w-8, 14)
		s += dim.Render("  ") + green.Render(fmt.Sprintf("+%d", add)) + " " + red.Render(fmt.Sprintf("-%d", gone))
		if few != "" {
			s += "\n" + indent(few, "    ", "    ")
		}
	} else if r := strings.TrimSpace(seen(c.S("result"))); r != "" && (kindOf(c.S("name")) == "execute" || c.S("status") == "failed") {
		u.full = r
		l := strings.Split(r, "\n")
		few := l[:min(len(l), 4)]
		for i := range few {
			few[i] = fit(few[i], u.w-6)
		}
		t := strings.Join(few, "\n")
		if len(l) > 4 {
			t += fmt.Sprintf("\n… %d more lines (ctrl+o)", len(l)-4)
		}
		s += "\n" + dim.Render(indent(t, "  └ ", "    "))
	}
	u.put("tool", s)
}
func (u *ui) end() tea.Cmd {
	took := time.Since(u.since)
	was := u.busy
	u.busy, u.running, u.now, u.thought = false, nil, "", ""
	if u.plan != nil {
		u.put("plan", u.planView())
		u.plan = nil
	}
	var cmds []tea.Cmd
	if was && took > 20*time.Second && u.away {
		title := "Qowdi is done"
		if u.talk.thread != nil {
			title = nameOf(u.talk.thread, title)
		}
		cmds = append(cmds, tea.Raw("\a"), tea.Notify(title, "Your answer is ready"))
	}
	if len(u.queue) > 0 {
		q := u.queue[0]
		u.queue = u.queue[1:]
		return tea.Batch(append(cmds, u.send(q))...)
	}
	if was {
		gen := u.gen
		cmds = append(cmds, tea.Tick(1500*time.Millisecond, func(time.Time) tea.Msg {
			if gen != u.gen || u.talk.thread == nil {
				return nil
			}
			return u.sync(false)()
		}), u.getPaths())
	}
	return tea.Batch(cmds...)
}
func (u *ui) approvals(l []J) tea.Cmd {
	var left []J
	for _, a := range l {
		if !u.decided[a.S("id")] {
			left = append(left, a)
		}
	}
	if len(u.asking) > 0 && (len(left) == 0 || left[0].S("id") != u.asking[0].S("id")) && !u.decided[u.asking[0].S("id")] {
		u.toast("Answered on another device.")
		u.askAt = 0
	}
	fresh := len(left) > 0 && len(u.asking) == 0
	u.asking = left
	if fresh {
		u.askAt = 0
		if u.away {
			return tea.Batch(tea.Raw("\a"), tea.Notify("Qowdi needs your okay", oneLine(left[0].S("title"))))
		}
	}
	return nil
}
func (u *ui) decide(answer string) tea.Cmd {
	a := u.asking[0]
	u.decided[a.S("id")] = true
	u.asking = u.asking[1:]
	u.askAt = 0
	return func() tea.Msg {
		if _, err := u.c.post("approvals/"+a.S("id"), J{"answer": answer}); err != nil {
			return sayMsg{err: err}
		}
		return nil
	}
}

// Keys
func (u *ui) key(k tea.KeyPressMsg) tea.Cmd {
	s := k.String()
	if s != "ctrl+c" {
		u.quitAt = time.Time{}
	}
	if len(u.pages) > 0 {
		return u.pageKey(k)
	}
	if len(u.asking) > 0 {
		return u.askKey(s)
	}
	if u.menu != nil {
		switch s {
		case "up", "ctrl+p":
			u.menuAt = (u.menuAt + len(u.menu) - 1) % len(u.menu)
			return nil
		case "down", "ctrl+n":
			u.menuAt = (u.menuAt + 1) % len(u.menu)
			return nil
		case "esc":
			u.menu, u.menuOff = nil, true
			return nil
		case "tab", "enter":
			c := u.menu[u.menuAt]
			whole := strings.HasPrefix(c.insert, "/")
			if whole && s == "enter" {
				u.input.Reset()
				u.menu = nil
				return u.command(c.insert)
			}
			v := u.input.Value()
			w := lastWord(v)
			u.input.SetValue(v[:len(v)-len(w)] + c.insert + " ")
			u.input.MoveToEnd()
			u.menu = nil
			return nil
		}
	}
	v := u.input.Value()
	switch s {
	case "enter":
		if strings.HasSuffix(v, "\\") {
			u.input.SetValue(strings.TrimSuffix(v, "\\") + "\n")
			u.input.MoveToEnd()
			return nil
		}
		t := strings.TrimSpace(v)
		if t == "" && u.files == nil {
			return nil
		}
		u.input.Reset()
		u.remember(t)
		if t == "exit" || t == "quit" {
			return tea.Quit
		}
		if strings.HasPrefix(t, "!") && len(t) > 1 {
			return u.local(strings.TrimSpace(t[1:]))
		}
		if strings.HasPrefix(t, "/") && !strings.Contains(strings.SplitN(t, " ", 2)[0][1:], "/") {
			return u.command(t)
		}
		return u.send(t)
	case "shift+enter", "alt+enter", "ctrl+j":
		u.input.InsertString("\n")
		return nil
	case "shift+tab":
		return u.nextTrust()
	case "esc":
		if u.busy {
			return u.halt()
		}
		if v == "" && time.Since(u.escAt) < 700*time.Millisecond && u.talk.thread != nil {
			return u.command("/rewind")
		}
		u.escAt = time.Now()
		return nil
	case "ctrl+c":
		if v != "" || u.files != nil || u.editing != 0 {
			u.editing = 0
			u.input.Reset()
			u.files = nil
			u.menu = nil
			return nil
		}
		if u.busy {
			return u.halt()
		}
		if time.Since(u.quitAt) < 2*time.Second {
			return tea.Quit
		}
		u.quitAt = time.Now()
		return nil
	case "ctrl+d":
		if v == "" {
			return tea.Quit
		}
	case "ctrl+l":
		return tea.ClearScreen
	case "ctrl+z":
		return tea.Suspend
	case "ctrl+o":
		if u.full != "" {
			u.put("note", indent(u.full, "    ", "    "))
			u.full = ""
		}
		return nil
	case "ctrl+v":
		return clipPicture(u.c)
	case "ctrl+g":
		return u.editor(v)
	case "up":
		if u.input.Line() == 0 && u.pastAt > 0 && (v == "" || u.pastAt < len(u.past)) {
			if u.pastAt == len(u.past) {
				u.kept = v
			}
			u.pastAt--
			u.input.SetValue(u.past[u.pastAt])
			u.input.MoveToEnd()
			return nil
		}
	case "down":
		if u.input.Line() == u.input.LineCount()-1 && u.pastAt < len(u.past) {
			u.pastAt++
			t := u.kept
			if u.pastAt < len(u.past) {
				t = u.past[u.pastAt]
			}
			u.input.SetValue(t)
			u.input.MoveToEnd()
			return nil
		}
	case "?":
		if v == "" {
			return u.command("/help")
		}
	}
	var c tea.Cmd
	u.input, c = u.input.Update(k)
	if u.input.Value() != v {
		u.menuOff = false
		if u.input.Value() == "" {
			u.pastAt = len(u.past)
		}
	}
	u.complete()
	return c
}
func (u *ui) askKey(s string) tea.Cmd {
	o := u.options()
	switch s {
	case "up", "shift+tab", "left":
		u.askAt = (u.askAt + len(o) - 1) % len(o)
	case "down", "tab", "right":
		u.askAt = (u.askAt + 1) % len(o)
	case "enter":
		return u.decide(o[u.askAt].insert)
	case "y":
		return u.decide("once")
	case "a":
		if len(o) == 3 {
			return u.decide("chat")
		}
	case "n", "esc":
		return u.decide("no")
	case "1", "2", "3":
		if i := int(s[0] - '1'); i < len(o) {
			return u.decide(o[i].insert)
		}
	case "ctrl+c":
		return tea.Batch(u.decide("no"), u.halt())
	}
	return nil
}
func (u *ui) options() []choice {
	o := []choice{{insert: "once", title: "Yes"}}
	if u.asking[0].B("repeatable") {
		o = append(o, choice{insert: "chat", title: "Yes, and do not ask again for this in this chat"})
	}
	return append(o, choice{insert: "no", title: "No"})
}
func (u *ui) halt() tea.Cmd {
	u.queue = nil
	if u.talk.thread == nil {
		return nil
	}
	id := u.talk.thread.S("id")
	return func() tea.Msg {
		if _, err := u.c.post("threads/"+id+"/stop", nil); err != nil {
			return sayMsg{err: err}
		}
		return nil
	}
}
func (u *ui) remember(t string) {
	if t != "" && (len(u.past) == 0 || u.past[len(u.past)-1] != t) {
		u.past = append(u.past, t)
		u.past = u.past[max(0, len(u.past)-200):]
		b, _ := json.Marshal(u.past)
		_ = private(pastFile(), b)
	}
	u.pastAt, u.kept = len(u.past), ""
}
func (u *ui) nextTrust() tea.Cmd {
	if u.talk.kind != "code" || u.talk.cloud || u.talk.thread.S("place") == "cloud" {
		return nil
	}
	now := map[string]string{"ask": "edits", "edits": "full", "full": "ask", "": "edits"}[u.trust()]
	return u.setTrust(now)
}
func (u *ui) trust() string {
	if t := u.talk.thread.S("trust"); t != "" {
		return t
	}
	return u.talk.trust
}
func (u *ui) setTrust(k string) tea.Cmd {
	u.talk.trust = k
	if u.talk.thread == nil {
		return nil
	}
	u.talk.thread["trust"] = k
	id := u.talk.thread.S("id")
	return func() tea.Msg {
		if _, err := u.c.patch("threads/"+id, J{"trust": k}); err != nil {
			return sayMsg{err: err}
		}
		return nil
	}
}

// Your own shell: you typed it yourself.
func (u *ui) local(line string) tea.Cmd {
	sh := os.Getenv("SHELL")
	if sh == "" {
		sh = "/bin/sh"
	}
	c := exec.Command(sh, "-c", line)
	if u.talk.link != nil {
		c.Dir = u.talk.link.folder
	}
	out := &capped{}
	c.Stdout, c.Stderr = out, out
	u.put("you", bold.Render("! ")+fit(seen(line), u.w-4))
	w := u.w
	return func() tea.Msg {
		t := time.AfterFunc(2*time.Minute, func() {
			if c.Process != nil {
				_ = c.Process.Kill()
			}
		})
		err := c.Run()
		t.Stop()
		s := strings.TrimRight(seen(xansiStrip(out.String())), "\n ")
		if err != nil {
			s = strings.TrimSpace(s + "\n" + err.Error())
		}
		if s == "" {
			s = "Done"
		}
		return sayMsg{text: dim.Render(wrap(s, w-4))}
	}
}
func (u *ui) editor(v string) tea.Cmd {
	e := os.Getenv("VISUAL")
	if e == "" {
		e = os.Getenv("EDITOR")
	}
	if e == "" {
		e = "vi"
	}
	f, err := os.CreateTemp("", "qowdi-*.md")
	if err != nil {
		return nil
	}
	_, _ = f.WriteString(v)
	f.Close()
	return tea.ExecProcess(exec.Command("/bin/sh", "-c", e+` "$1"`, "sh", f.Name()), func(err error) tea.Msg {
		defer os.Remove(f.Name())
		b, _ := os.ReadFile(f.Name())
		return draftMsg(strings.TrimRight(string(b), "\n"))
	})
}

var picture = regexp.MustCompile(`(?i)\.(png|jpe?g|gif|webp|heic|pdf|docx?|xlsx?|csv)$`)

func (u *ui) paste(m tea.PasteMsg) tea.Cmd {
	if len(u.pages) > 0 {
		if f := u.pages[len(u.pages)-1].form; f != nil {
			return f.type_(m)
		}
		return nil
	}
	// A file dragged into the window arrives as its path.
	p := strings.Trim(strings.TrimSpace(m.Content), `'"`)
	p = strings.ReplaceAll(p, `\ `, " ")
	if filepath.IsAbs(p) && picture.MatchString(p) && exists(p) {
		return attach(u.c, p)
	}
	var c tea.Cmd
	u.input, c = u.input.Update(m)
	u.complete()
	return c
}
func attach(c *Client, p string) tea.Cmd {
	return func() tea.Msg {
		if strings.HasPrefix(p, "~/") {
			h, _ := os.UserHomeDir()
			p = filepath.Join(h, p[2:])
		}
		b, err := os.ReadFile(p)
		if err != nil {
			return fileMsg{err: errors.New("That file could not be read.")}
		}
		f, err := c.upload(filepath.Base(p), b)
		return fileMsg{file{f.S("id"), filepath.Base(p)}, err}
	}
}
func clipPicture(c *Client) tea.Cmd {
	if runtime.GOOS != "darwin" {
		return nil
	}
	return func() tea.Msg {
		d, err := os.MkdirTemp("", "qowdi")
		if err != nil {
			return nil
		}
		defer os.RemoveAll(d)
		p := filepath.Join(d, "picture.png")
		if err := exec.Command("/usr/bin/osascript", "-e", `on run a`, "-e", `set f to open for access POSIX file (item 1 of a) with write permission`, "-e", `write (the clipboard as «class PNGf») to f`, "-e", `close access f`, "-e", `end run`, p).Run(); err != nil {
			return fileMsg{err: errors.New("There is no picture on the clipboard.")}
		}
		return attach(c, p)()
	}
}

// Completion
func lastWord(s string) string {
	return s[strings.LastIndexAny(s, " \n")+1:]
}
func (u *ui) complete() {
	u.menu = nil
	if u.menuOff || len(u.pages) > 0 {
		return
	}
	v := u.input.Value()
	w := lastWord(v)
	switch {
	case strings.HasPrefix(v, "/") && !strings.ContainsAny(v, " \n"):
		for _, c := range commands {
			if strings.HasPrefix(c.name, strings.ToLower(v[1:])) && (c.code == false || u.talk.kind == "code") {
				u.menu = append(u.menu, choice{"/" + c.name, "/" + c.name, c.about})
			}
		}
	case strings.HasPrefix(w, "@"):
		q := strings.ToLower(w[1:])
		var later []choice
		for _, p := range u.paths {
			l := strings.ToLower(p)
			if strings.HasPrefix(l, q) || strings.HasPrefix(filepath.Base(l), q) {
				u.menu = append(u.menu, choice{"`" + p + "`", p, ""})
			} else if strings.Contains(l, q) {
				later = append(later, choice{"`" + p + "`", p, ""})
			}
			if len(u.menu) > 50 {
				break
			}
		}
		u.menu = append(u.menu, later[:min(len(later), 50)]...)
	case strings.HasPrefix(w, "$"):
		for _, s := range u.skills {
			if strings.HasPrefix(strings.ToLower(s.S("name")), strings.ToLower(w[1:])) {
				u.menu = append(u.menu, choice{"$" + s.S("name"), "$" + s.S("name"), s.S("description")})
			}
		}
	}
	if len(u.menu) == 0 {
		u.menu = nil
	}
	u.menuAt = min(u.menuAt, max(0, len(u.menu)-1))
	if len(w) <= 1 {
		u.menuAt = 0
	}
}

// Drawing
func (u *ui) planView() string {
	var l []string
	for _, p := range u.plan {
		t := fit(oneLine(p.S("text")), u.w-8)
		switch p.S("state") {
		case "done":
			l = append(l, dim.Render("  ☑ "+t))
		case "doing":
			l = append(l, "  "+bold.Render("▣ "+t))
		default:
			l = append(l, "  ☐ "+t)
		}
	}
	return strings.Join(l, "\n")
}
func (u *ui) View() tea.View {
	var b strings.Builder
	above := 0
	add := func(s string) { b.WriteString(s + "\n"); above += lipgloss.Height(s) }
	if u.now != "" && len(u.asking) == 0 {
		if p := u.said[u.now]; p != nil {
			if t := strings.TrimSpace(p.raw[p.put:]); t != "" {
				l := strings.Split(markdown(t, u.w), "\n")
				l = l[max(0, len(l)-max(3, u.h-12)):]
				add("\n" + strings.Join(l, "\n"))
			}
		}
	}
	if u.busy && len(u.asking) == 0 {
		if len(u.pages) == 0 {
			if u.plan != nil {
				add("\n" + u.planView())
			}
			if len(u.running) > 1 {
				add("")
				for _, c := range u.running {
					add("  " + dim.Render("· "+fit(oneLine(c.S("title")), u.w-6)))
				}
			}
		}
		what := "Thinking"
		if u.now != "" {
			what = "Writing"
		}
		if len(u.running) == 1 {
			what = oneLine(u.running[0].S("title"))
		} else if len(u.running) > 1 {
			what = count(len(u.running), "thing", "things") + " at once"
		}
		tail := fmt.Sprintf("  %s · esc to stop", clock(time.Since(u.since)))
		add("\n" + face(u.tick) + " " + fit(what, u.w-lipgloss.Width(tail)-7) + dim.Render(tail))
		if t := oneLine(u.thought); t != "" && u.now == "" && len(u.running) == 0 {
			r := []rune(t)
			add("      " + dim.Render(fit(string(r[max(0, len(r)-(u.w-10)):]), u.w-8)))
		}
	}
	for _, q := range u.queue {
		add(dim.Render("  next: " + fit(oneLine(q), u.w-10)))
	}
	add("")
	v := tea.NewView("")
	v.ReportFocus = true
	v.WindowTitle = "Qowdi"
	if u.talk.thread != nil {
		v.WindowTitle = nameOf(u.talk.thread, "Qowdi")
	}
	if u.busy {
		v.WindowTitle = "• " + v.WindowTitle
	}
	switch {
	case len(u.pages) > 0:
		v.SetContent(b.String() + u.pageView())
		return v
	case len(u.asking) > 0:
		v.SetContent(b.String() + u.askView())
		return v
	}
	line := dim.Render(strings.Repeat("─", u.w))
	if u.files != nil {
		var n []string
		for _, f := range u.files {
			n = append(n, "["+f.name+"]")
		}
		add("  " + fit(strings.Join(n, " "), u.w-4))
	}
	add(line)
	if c := u.input.Cursor(); c != nil {
		c.Position.Y += above
		v.Cursor = c
	}
	b.WriteString(u.input.View() + "\n" + line + "\n")
	if u.menu != nil {
		b.WriteString(u.menuView())
	} else {
		b.WriteString(u.status())
	}
	v.SetContent(b.String())
	return v
}
func (u *ui) menuView() string {
	n := min(8, max(3, u.h/3))
	from := min(max(0, u.menuAt-n/2), max(0, len(u.menu)-n))
	col := 0
	for _, c := range u.menu {
		if c.about != "" {
			col = max(col, lipgloss.Width(c.title))
		}
	}
	var l []string
	for i := from; i < min(len(u.menu), from+n); i++ {
		c := u.menu[i]
		t := pad(fit(c.title, u.w-4), col)
		if c.about != "" {
			t += "  " + fit(oneLine(c.about), u.w-col-6)
		}
		if i == u.menuAt {
			l = append(l, "› "+bold.Render(t))
		} else {
			l = append(l, "  "+dim.Render(t))
		}
	}
	return strings.Join(l, "\n")
}
func (u *ui) status() string {
	var l []string
	switch {
	case !u.quitAt.IsZero() && time.Since(u.quitAt) < 2*time.Second:
		return dim.Render("  ctrl+c again to close")
	case time.Now().Before(u.noteUntil):
		return "  " + fit(oneLine(u.note), u.w-4)
	case !u.online:
		return yellow.Render("  No connection. Trying again.")
	}
	t := u.talk
	if t.kind == "code" && !t.cloud && t.thread.S("place") != "cloud" {
		l = append(l, trustName(u.trust())+" (shift+tab)")
	}
	if u.editing != 0 {
		l = append(l, "changing an earlier message")
	}
	if u.think {
		l = append(l, "think")
	}
	if u.research {
		l = append(l, "research")
	}
	if t.thread != nil && t.kind == "code" && t.link == nil {
		l = append(l, where(t.thread))
	}
	if len(l) == 0 {
		l = append(l, u.model())
	}
	l = append(l, "? for help")
	s := dim.Render(fit("  "+strings.Join(l, " · "), u.w))
	if u.news != "" {
		if room := u.w - lipgloss.Width(s) - lipgloss.Width(u.news) - 2; room > 0 {
			s += strings.Repeat(" ", room) + yellow.Render(u.news)
		}
	}
	return s
}
func (u *ui) askView() string {
	a := u.asking[0]
	d := a.O("detail")
	w := u.w - 4
	var b strings.Builder
	b.WriteString(yellow.Render(strings.Repeat("─", u.w)) + "\n  " + bold.Render(fit(oneLine(a.S("title")), w)) + "\n")
	room := max(4, u.h-14)
	part := func(s string) {
		l := strings.Split(s, "\n")
		if len(l) > room {
			l = append(l[:room], dim.Render(fmt.Sprintf("… %d more lines", len(l)-room)))
		}
		b.WriteString("\n" + indent(strings.Join(l, "\n"), "  ", "  ") + "\n")
	}
	if s := d.S("note"); s != "" {
		part(wrap(seen(s), w))
	}
	if s := d.S("code"); s != "" {
		part(wrap(seen(s), w))
	}
	if x := d.O("diff"); x != nil {
		s, _, _ := changes(x.S("before"), x.S("after"), w, 0)
		part(s)
	}
	b.WriteString("\n")
	for i, o := range u.options() {
		s := fmt.Sprintf("%d. %s", i+1, o.title)
		if i == u.askAt {
			b.WriteString("  › " + bold.Render(fit(s, w-2)) + "\n")
		} else {
			b.WriteString("    " + fit(s, w-2) + "\n")
		}
	}
	more := ""
	if n := len(u.asking) - 1; n > 0 {
		more = fmt.Sprintf(" · %d more after this", n)
	}
	b.WriteString("\n" + dim.Render("  enter to choose · esc for no"+more))
	return b.String()
}
func clock(d time.Duration) string {
	if d < time.Minute {
		return fmt.Sprintf("%ds", int(d.Seconds()))
	}
	return fmt.Sprintf("%dm %02ds", int(d.Minutes()), int(d.Seconds())%60)
}
