package main

// A page takes the place of the message box: a list you pick from, or a few fields to fill in.
import (
	"fmt"
	"strings"

	"charm.land/bubbles/v2/textarea"
	"charm.land/bubbles/v2/textinput"
	tea "charm.land/bubbletea/v2"
	"charm.land/lipgloss/v2"
)

// next says what happens after something was done
type next struct {
	page   *page
	form   *form
	say    string
	back   int  // pages to close
	close  bool // close all pages
	cmd    tea.Cmd
	reload bool
}
type act func() (next, error)
type item struct {
	title, about, value string
	head                bool // a heading between items
	on                  *bool
	do                  act
	more                []key2
}
type key2 struct {
	key, label string
	do         act
}
type page struct {
	title  string
	note   string
	load   func() ([]item, string, error)
	items  []item
	at     int
	find   string
	busy   bool
	loaded bool
	err    string
	form   *form
	onAt   func(item)
}
type field struct {
	label, value, hint string
	secret, multi, opt bool
	choices            [][2]string // value, label
}
type form struct {
	title, note, yes string
	fields           []field
	send             func(v []string) (next, error)
	at               int
	line             []textinput.Model
	area             []textarea.Model
	pick             []int
	busy             bool
	err              string
}

func (f *form) open() {
	f.line = make([]textinput.Model, len(f.fields))
	f.area = make([]textarea.Model, len(f.fields))
	f.pick = make([]int, len(f.fields))
	for i, x := range f.fields {
		t := textinput.New()
		t.Prompt = ""
		t.Placeholder = x.hint
		t.SetValue(x.value)
		if x.secret {
			t.EchoMode = textinput.EchoPassword
		}
		t.SetVirtualCursor(true)
		f.line[i] = t
		if x.multi {
			a := textarea.New()
			a.Prompt = ""
			a.ShowLineNumbers = false
			a.CharLimit = 0
			a.Placeholder = x.hint
			a.SetHeight(8)
			a.SetValue(x.value)
			bare(&a)
			f.area[i] = a
		}
		for k, c := range x.choices {
			if c[0] == x.value {
				f.pick[i] = k
			}
		}
	}
	f.focus(0)
}
func bare(a *textarea.Model) {
	s := a.Styles()
	for _, st := range []*textarea.StyleState{&s.Focused, &s.Blurred} {
		*st = textarea.StyleState{Base: plain, Text: plain, CursorLine: plain, Placeholder: dim, Prompt: plain, EndOfBuffer: plain, LineNumber: dim, CursorLineNumber: dim}
	}
	a.SetStyles(s)
}
func (f *form) focus(i int) {
	f.at = i
	for k := range f.fields {
		f.line[k].Blur()
		if f.fields[k].multi {
			f.area[k].Blur()
		}
	}
	if f.fields[i].multi {
		f.area[i].Focus()
	} else {
		f.line[i].Focus()
	}
}
func (f *form) values() []string {
	out := make([]string, len(f.fields))
	for i, x := range f.fields {
		switch {
		case x.multi:
			out[i] = strings.TrimSpace(f.area[i].Value())
		case x.choices != nil:
			out[i] = x.choices[f.pick[i]][0]
		case x.secret:
			out[i] = f.line[i].Value()
		default:
			out[i] = strings.TrimSpace(f.line[i].Value())
		}
	}
	return out
}

func (p *page) shown() []item {
	if p.find == "" {
		return p.items
	}
	var out []item
	var head *item
	for _, x := range p.items {
		if x.head {
			head = &x
			continue
		}
		if strings.Contains(strings.ToLower(x.title+" "+x.about+" "+x.value), strings.ToLower(p.find)) {
			if head != nil {
				out = append(out, *head)
				head = nil
			}
			out = append(out, x)
		}
	}
	return out
}
func (p *page) move(by int) {
	l := p.shown()
	for i := p.at + by; i >= 0 && i < len(l); i += by {
		if !l[i].head {
			p.at = i
			return
		}
	}
}
func (p *page) settle() {
	l := p.shown()
	p.at = min(max(0, p.at), max(0, len(l)-1))
	if len(l) > 0 && l[p.at].head {
		p.move(1)
	}
	if len(l) > 0 && l[p.at].head {
		p.move(-1)
	}
}

type loadedMsg struct {
	p     *page
	items []item
	note  string
	err   error
}
type doneMsg struct {
	n    next
	err  error
	page *page
	form *form
}

func (u *ui) reload(p *page) tea.Cmd {
	if p.load == nil {
		p.loaded = true
		p.settle()
		return nil
	}
	p.busy = true
	return func() tea.Msg { l, n, err := p.load(); return loadedMsg{p, l, n, err} }
}
func (u *ui) push(p *page) tea.Cmd {
	u.pages = append(u.pages, p)
	return u.reload(p)
}
func (u *ui) pop(n int) tea.Cmd {
	u.pages = u.pages[:max(0, len(u.pages)-n)]
	if len(u.pages) > 0 {
		return u.reload(u.pages[len(u.pages)-1])
	}
	return nil
}
func (u *ui) run(p *page, f *form, do func() (next, error)) tea.Cmd {
	if f != nil {
		f.busy, f.err = true, ""
	} else {
		p.busy, p.err = true, ""
	}
	return func() tea.Msg { n, err := do(); return doneMsg{n, err, p, f} }
}
func (u *ui) after(d doneMsg) tea.Cmd {
	d.page.busy = false
	if d.form != nil {
		d.form.busy = false
	}
	if d.err != nil {
		if d.form != nil {
			d.form.err = d.err.Error()
		} else {
			d.page.err = d.err.Error()
		}
		return nil
	}
	var cmds []tea.Cmd
	n := d.n
	if d.form != nil && n.form == nil {
		d.page.form = nil
	}
	if n.say != "" {
		u.toast(n.say)
	}
	switch {
	case n.close:
		u.pages = nil
	case n.back > 0:
		cmds = append(cmds, u.pop(n.back))
	case n.page == nil && n.form == nil:
		cmds = append(cmds, u.reload(d.page))
	}
	if n.page != nil {
		cmds = append(cmds, u.push(n.page))
	}
	if n.form != nil && len(u.pages) > 0 {
		n.form.open()
		u.pages[len(u.pages)-1].form = n.form
	}
	return tea.Batch(append(cmds, n.cmd)...)
}

func (u *ui) pageKey(k tea.KeyPressMsg) tea.Cmd {
	p := u.pages[len(u.pages)-1]
	if p.form != nil {
		return u.formKey(p, p.form, k)
	}
	s := k.String()
	l := p.shown()
	switch s {
	case "esc", "left":
		if s == "left" && p.find != "" {
			return nil
		}
		if p.find != "" {
			p.find = ""
			p.settle()
			return nil
		}
		return u.pop(1)
	case "ctrl+c":
		u.pages = nil
		return nil
	case "up", "ctrl+p":
		p.move(-1)
		return nil
	case "down", "ctrl+n", "tab":
		p.move(1)
		return nil
	case "pgdown":
		for range 8 {
			p.move(1)
		}
		return nil
	case "pgup":
		for range 8 {
			p.move(-1)
		}
		return nil
	case "backspace":
		if r := []rune(p.find); len(r) > 0 {
			p.find = string(r[:len(r)-1])
			p.settle()
		}
		return nil
	}
	if p.busy && p.loaded == false || len(l) == 0 {
		if k.Text != "" {
			p.find += k.Text
		}
		return nil
	}
	x := l[min(p.at, len(l)-1)]
	switch {
	case p.busy:
		return nil
	case (s == "enter" || s == "right" || s == "space" && p.find == "") && x.do != nil:
		return u.run(p, nil, x.do)
	case s == "enter" || s == "right":
		return nil
	}
	for _, m := range x.more {
		if m.key == s {
			return u.run(p, nil, m.do)
		}
	}
	if k.Text != "" {
		p.find += k.Text
		p.at = 0
		p.settle()
	}
	return nil
}
func (u *ui) formKey(p *page, f *form, k tea.KeyPressMsg) tea.Cmd {
	s := k.String()
	x := f.fields[f.at]
	if s == "esc" || s == "ctrl+c" {
		p.form = nil
		if p.items == nil && p.load == nil {
			return u.pop(1)
		}
		return nil
	}
	if f.busy {
		return nil
	}
	if x.choices != nil {
		switch s {
		case "left", "up":
			f.pick[f.at] = (f.pick[f.at] + len(x.choices) - 1) % len(x.choices)
			return nil
		case "right", "down", "space":
			f.pick[f.at] = (f.pick[f.at] + 1) % len(x.choices)
			return nil
		}
	}
	switch s {
	case "tab":
		f.focus((f.at + 1) % len(f.fields))
		return nil
	case "shift+tab":
		f.focus((f.at + len(f.fields) - 1) % len(f.fields))
		return nil
	case "down":
		if !x.multi {
			f.focus(min(len(f.fields)-1, f.at+1))
			return nil
		}
	case "up":
		if !x.multi {
			f.focus(max(0, f.at-1))
			return nil
		}
	case "enter":
		if f.at < len(f.fields)-1 {
			f.focus(f.at + 1)
			return nil
		}
		v := f.values()
		for i, x := range f.fields {
			if v[i] == "" && !x.opt {
				f.focus(i)
				f.err = x.label + " is empty."
				return nil
			}
		}
		return u.run(p, f, func() (next, error) { return f.send(v) })
	case "shift+enter", "alt+enter", "ctrl+j":
		if x.multi {
			f.area[f.at].InsertString("\n")
		}
		return nil
	}
	return f.type_(k)
}
func (f *form) type_(m tea.Msg) tea.Cmd {
	var c tea.Cmd
	if f.fields[f.at].multi {
		f.area[f.at], c = f.area[f.at].Update(m)
	} else if f.fields[f.at].choices == nil {
		f.line[f.at], c = f.line[f.at].Update(m)
	}
	return c
}

func (u *ui) pageView() string {
	p := u.pages[len(u.pages)-1]
	w := u.w - 4
	var b strings.Builder
	trail := p.title
	if n := len(u.pages); n > 1 {
		trail = dim.Render(u.pages[n-2].title+" › ") + bold.Render(p.title)
	} else {
		trail = bold.Render(p.title)
	}
	b.WriteString(dim.Render(strings.Repeat("─", u.w)) + "\n  " + fit(trail, w) + "\n")
	if f := p.form; f != nil {
		b.WriteString(f.view(w, u.tick))
		return b.String()
	}
	if p.note != "" {
		b.WriteString(indent(dim.Render(wrap(p.note, w)), "  ", "  ") + "\n")
	}
	b.WriteString("\n")
	l := p.shown()
	if p.find != "" {
		b.WriteString("  / " + p.find + "\n\n")
	}
	room := max(4, u.h-lipgloss.Height(b.String())-7)
	if !p.loaded && p.busy {
		b.WriteString("  " + dim.Render(face(u.tick)) + "\n")
	} else if len(l) == 0 {
		t := "Nothing yet"
		if p.find != "" {
			t = "Nothing found"
		}
		b.WriteString("  " + dim.Render(t) + "\n")
	}
	col := 0
	for _, x := range l {
		if !x.head && (x.value != "" || x.about != "") {
			col = max(col, lipgloss.Width(x.title))
		}
	}
	col = min(col, w*2/5)
	from := 0
	if len(l) > room {
		from = min(max(0, p.at-room/2), len(l)-room)
	}
	for i := from; i < min(len(l), from+room); i++ {
		x := l[i]
		if x.head {
			if i > from {
				b.WriteString("\n")
				room--
			}
			b.WriteString("  " + dim.Render(fit(x.title, w)) + "\n")
			continue
		}
		mark := "  "
		title := fit(oneLine(x.title), max(col, 12))
		if x.value == "" && x.about == "" {
			title = fit(oneLine(x.title), w-4)
		}
		title = pad(title, col)
		if i == p.at {
			mark = "› "
			title = bold.Render(title)
		}
		tick := ""
		if x.on != nil {
			tick = "☐ "
			if *x.on {
				tick = "☑ "
			}
		}
		rest := x.value
		if x.about != "" {
			if rest != "" {
				rest += "  "
			}
			rest += x.about
		}
		b.WriteString("  " + mark + tick + title)
		if rest != "" {
			b.WriteString("  " + dim.Render(fit(oneLine(rest), w-col-6-len(tick)/2)))
		}
		b.WriteString("\n")
	}
	if len(l) > room {
		b.WriteString(dim.Render(fmt.Sprintf("    %d of %d", p.at+1, len(l))) + "\n")
	}
	if p.err != "" {
		b.WriteString("\n" + indent(red.Render(wrap(seen(p.err), w)), "  ", "  ") + "\n")
	}
	hint := []string{}
	if p.at < len(l) {
		if l[p.at].on != nil {
			hint = append(hint, "enter to switch")
		} else if l[p.at].do != nil {
			hint = append(hint, "enter to choose")
		}
		for _, m := range l[p.at].more {
			hint = append(hint, m.key+" to "+m.label)
		}
	}
	back := "esc to go back"
	if len(u.pages) == 1 {
		back = "esc to close"
	}
	if p.busy && p.loaded {
		hint = append([]string{face(u.tick)}, hint...)
	}
	b.WriteString("\n" + dim.Render(fit("  "+strings.Join(append(hint, "type to search", back), " · "), u.w)))
	return b.String()
}
func (f *form) view(w, tick int) string {
	var b strings.Builder
	if f.title != "" {
		b.WriteString("  " + fit(f.title, w) + "\n")
	}
	if f.note != "" {
		b.WriteString(indent(dim.Render(wrap(f.note, w)), "  ", "  ") + "\n")
	}
	for i, x := range f.fields {
		label := x.label
		if x.opt {
			label += " (optional)"
		}
		if i == f.at {
			label = bold.Render(label)
		} else {
			label = dim.Render(label)
		}
		b.WriteString("\n  " + label + "\n")
		switch {
		case x.choices != nil:
			var all []string
			for k, c := range x.choices {
				if k == f.pick[i] {
					all = append(all, "● "+c[1])
				} else {
					all = append(all, dim.Render("○ "+c[1]))
				}
			}
			b.WriteString(indent(wrap(strings.Join(all, "   "), w), "  ", "  ") + "\n")
		case x.multi:
			f.area[i].SetWidth(w)
			b.WriteString(indent(f.area[i].View(), "  ", "  ") + "\n")
		default:
			f.line[i].SetWidth(w - 2)
			b.WriteString("  " + f.line[i].View() + "\n")
		}
	}
	if f.err != "" {
		b.WriteString("\n" + indent(red.Render(wrap(seen(f.err), w)), "  ", "  ") + "\n")
	}
	yes := f.yes
	if yes == "" {
		yes = "save"
	}
	hint := "tab for the next field · enter to " + yes + " · esc to cancel"
	if len(f.fields) == 1 {
		hint = "enter to " + yes + " · esc to cancel"
	}
	if f.fields[f.at].multi {
		hint = "shift+enter for a new line · " + hint
	}
	if f.busy {
		hint = face(tick) + " " + hint
	}
	b.WriteString("\n" + dim.Render(fit("  "+hint, w)))
	return b.String()
}

// sure asks once more before something is gone
func sure(title, about, yes string, do act) act {
	return func() (next, error) {
		return next{page: &page{title: title, note: about, items: []item{
			{title: yes, do: func() (next, error) {
				n, err := do()
				if n.back == 0 && !n.close && n.page == nil {
					n.back = 1
				}
				return n, err
			}},
			{title: "Cancel", do: func() (next, error) { return next{back: 1}, nil }},
		}, at: 1}}, nil
	}
}
func ask(f *form) act { return func() (next, error) { return next{form: f}, nil } }
