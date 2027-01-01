package main

// From what the model writes to what a terminal shows
import (
	"fmt"
	"regexp"
	"strings"
	"time"

	"charm.land/glamour/v2"
	"charm.land/glamour/v2/ansi"
	"charm.land/lipgloss/v2"
	xansi "github.com/charmbracelet/x/ansi"
)

// Control characters could hide part of a question on the screen.
var hiding = regexp.MustCompile(`[\x00-\x08\x0b-\x1f\x7f-\x{9f}\x{202a}-\x{202e}\x{2066}-\x{2069}]`)

func seen(s string) string {
	return hiding.ReplaceAllString(strings.ReplaceAll(strings.ReplaceAll(s, "\r\n", "\n"), "\t", "    "), "�")
}
func wrap(s string, w int) string { return xansi.Wrap(s, max(10, w), " -/") }
func fit(s string, w int) string  { return xansi.Truncate(s, max(1, w), "…") }
func pad(s string, w int) string {
	return s + strings.Repeat(" ", max(0, w-lipgloss.Width(s)))
}
func indent(s, first, rest string) string {
	l := strings.Split(s, "\n")
	for i := range l {
		if i == 0 {
			l[i] = first + l[i]
		} else {
			l[i] = rest + l[i]
		}
	}
	return strings.Join(l, "\n")
}
func oneLine(s string) string { return strings.TrimSpace(spaces.ReplaceAllString(seen(s), " ")) }

func p[T any](v T) *T { return &v }

func markdownStyle() ansi.StyleConfig {
	b := ansi.StylePrimitive{Bold: p(true)}
	faint := ansi.StylePrimitive{Faint: p(true)}
	h := func(prefix string) ansi.StyleBlock {
		return ansi.StyleBlock{StylePrimitive: ansi.StylePrimitive{Bold: p(true), Prefix: prefix}}
	}
	ink := func(c string) ansi.StylePrimitive { return ansi.StylePrimitive{Color: p(c)} }
	return ansi.StyleConfig{
		Document:       ansi.StyleBlock{Margin: p(uint(2))},
		BlockQuote:     ansi.StyleBlock{StylePrimitive: faint, Indent: p(uint(1)), IndentToken: p("│ ")},
		List:           ansi.StyleList{LevelIndent: 2},
		Heading:        ansi.StyleBlock{StylePrimitive: b},
		H1:             ansi.StyleBlock{StylePrimitive: ansi.StylePrimitive{Bold: p(true), Underline: p(true)}},
		H2:             h(""),
		H3:             h(""),
		H4:             h(""),
		H5:             h(""),
		H6:             h(""),
		Strikethrough:  ansi.StylePrimitive{CrossedOut: p(true)},
		Emph:           ansi.StylePrimitive{Italic: p(true)},
		Strong:         b,
		HorizontalRule: ansi.StylePrimitive{Faint: p(true), Format: "\n────────\n"},
		Item:           ansi.StylePrimitive{BlockPrefix: "• "},
		Enumeration:    ansi.StylePrimitive{BlockPrefix: ". "},
		Task:           ansi.StyleTask{Ticked: "☑ ", Unticked: "☐ "},
		Link:           ansi.StylePrimitive{Underline: p(true), Faint: p(true)},
		LinkText:       ansi.StylePrimitive{Bold: p(true)},
		Image:          ansi.StylePrimitive{Underline: p(true)},
		ImageText:      ansi.StylePrimitive{Format: "{{.text}}"},
		Code:           ansi.StyleBlock{StylePrimitive: ansi.StylePrimitive{Color: p("6")}},
		CodeBlock: ansi.StyleCodeBlock{StyleBlock: ansi.StyleBlock{Margin: p(uint(2))}, Chroma: &ansi.Chroma{
			Comment: ink("#808080"), CommentPreproc: ink("#808080"), Keyword: ink("#800080"), KeywordReserved: ink("#800080"), KeywordNamespace: ink("#800080"), KeywordType: ink("#008080"),
			NameFunction: ink("#000080"), NameTag: ink("#800080"), NameAttribute: ink("#008080"), NameBuiltin: ink("#008080"), LiteralNumber: ink("#008080"), LiteralString: ink("#008000"), LiteralStringEscape: ink("#808000"),
			GenericDeleted: ink("#800000"), GenericInserted: ink("#008000"), GenericStrong: b,
		}},
		Table: ansi.StyleTable{CenterSeparator: p("┼"), ColumnSeparator: p("│"), RowSeparator: p("─")},
	}
}

var renderers = map[int]*glamour.TermRenderer{}

func markdown(s string, w int) string {
	w = min(max(20, w-2), 110)
	r := renderers[w]
	if r == nil {
		var err error
		if r, err = glamour.NewTermRenderer(glamour.WithStyles(markdownStyle()), glamour.WithWordWrap(w), glamour.WithChromaFormatter("terminal16")); err != nil {
			return s
		}
		renderers[w] = r
	}
	out, err := r.Render(seen(s))
	if err != nil {
		return s
	}
	l := strings.Split(strings.Trim(out, "\n"), "\n")
	for i := range l {
		l[i] = strings.TrimRight(l[i], " ")
	}
	return strings.Trim(strings.Join(l, "\n"), "\n")
}

var listMark = regexp.MustCompile(`^\s*([-*+]|\d+[.)])\s`)

// finished gives the length of what will not change any more: whole blocks, never half a list or half a piece of code.
func finished(s string) int {
	at, fence, start := 0, "", 0
	lines := strings.SplitAfter(s, "\n")
	pos, blank := 0, false
	inList := false
	for i, l := range lines {
		t := strings.TrimSpace(l)
		if fence == "" && blank && t != "" && !strings.HasPrefix(l, " ") && !strings.HasPrefix(l, "\t") && !(inList && listMark.MatchString(l)) && (i < len(lines)-1 || len(t) > 3) {
			at, start = pos, pos
		}
		if pos == start {
			inList = listMark.MatchString(l)
		}
		if fence == "" {
			if strings.HasPrefix(t, "```") || strings.HasPrefix(t, "~~~") {
				fence = t[:3]
			}
		} else if strings.HasPrefix(t, fence) && strings.Trim(t, fence[:1]) == "" {
			fence = ""
		}
		blank = t == ""
		pos += len(l)
	}
	return at
}

// What changed between two texts, with a little of what is around it
func changes(before, after string, w, most int) (string, int, int) {
	a, b := lines(before), lines(after)
	pre := 0
	for pre < len(a) && pre < len(b) && a[pre] == b[pre] {
		pre++
	}
	post := 0
	for post < len(a)-pre && post < len(b)-pre && a[len(a)-1-post] == b[len(b)-1-post] {
		post++
	}
	ma, mb := a[pre:len(a)-post], b[pre:len(b)-post]
	type row struct {
		sign byte
		text string
	}
	var rows []row
	for _, l := range a[max(0, pre-2):pre] {
		rows = append(rows, row{' ', l})
	}
	add, gone := 0, 0
	if len(ma)*len(mb) > 1_000_000 {
		for _, l := range ma {
			rows = append(rows, row{'-', l})
		}
		for _, l := range mb {
			rows = append(rows, row{'+', l})
		}
		add, gone = len(mb), len(ma)
	} else {
		n, m := len(ma), len(mb)
		t := make([][]int32, n+1)
		for i := range t {
			t[i] = make([]int32, m+1)
		}
		for i := n - 1; i >= 0; i-- {
			for j := m - 1; j >= 0; j-- {
				if ma[i] == mb[j] {
					t[i][j] = t[i+1][j+1] + 1
				} else {
					t[i][j] = max(t[i+1][j], t[i][j+1])
				}
			}
		}
		for i, j := 0, 0; i < n || j < m; {
			switch {
			case i < n && j < m && ma[i] == mb[j]:
				rows = append(rows, row{' ', ma[i]})
				i++
				j++
			case i < n && (j == m || t[i+1][j] >= t[i][j+1]):
				rows = append(rows, row{'-', ma[i]})
				gone++
				i++
			default:
				rows = append(rows, row{'+', mb[j]})
				add++
				j++
			}
		}
	}
	for _, l := range a[len(a)-post : len(a)-post+min(2, post)] {
		rows = append(rows, row{' ', l})
	}
	// Long stretches without a change are left out.
	near := make([]bool, len(rows))
	for i, r := range rows {
		if r.sign != ' ' {
			for k := max(0, i-2); k <= min(len(rows)-1, i+2); k++ {
				near[k] = true
			}
		}
	}
	var out []string
	skipped := false
	for i, r := range rows {
		if !near[i] {
			if !skipped {
				out = append(out, dim.Render("  …"))
			}
			skipped = true
			continue
		}
		skipped = false
		l := fit(string(r.sign)+" "+seen(r.text), w)
		switch r.sign {
		case '+':
			l = green.Render(l)
		case '-':
			l = red.Render(l)
		default:
			l = dim.Render(l)
		}
		out = append(out, l)
	}
	if most > 0 && len(out) > most {
		left := len(out) - most
		out = append(out[:most], dim.Render(fmt.Sprintf("… %d more lines", left)))
	}
	return strings.Join(out, "\n"), add, gone
}
func lines(s string) []string {
	if s == "" {
		return nil
	}
	return strings.Split(strings.TrimSuffix(s, "\n"), "\n")
}
func colourDiff(s string, w int) string {
	l := strings.Split(seen(s), "\n")
	for i, x := range l {
		x = fit(x, w)
		switch {
		case strings.HasPrefix(x, "+++"), strings.HasPrefix(x, "---"), strings.HasPrefix(x, "diff "):
			x = bold.Render(x)
		case strings.HasPrefix(x, "+"):
			x = green.Render(x)
		case strings.HasPrefix(x, "-"):
			x = red.Render(x)
		case strings.HasPrefix(x, "@@"), strings.HasPrefix(x, "index "):
			x = dim.Render(x)
		}
		l[i] = x
	}
	return strings.Join(l, "\n")
}

func ago(ms float64) string {
	if ms == 0 {
		return "never"
	}
	d := time.Since(time.UnixMilli(int64(ms)))
	switch {
	case d < time.Minute:
		return "just now"
	case d < time.Hour:
		return fmt.Sprintf("%d min ago", int(d.Minutes()))
	case d < 24*time.Hour:
		return fmt.Sprintf("%d h ago", int(d.Hours()))
	case d < 7*24*time.Hour:
		return fmt.Sprintf("%d d ago", int(d.Hours()/24))
	}
	return time.UnixMilli(int64(ms)).Format("2 Jan 2006")
}
func moment(ms float64) string {
	t := time.UnixMilli(int64(ms))
	now := time.Now()
	if t.YearDay() == now.YearDay() && t.Year() == now.Year() {
		return "today " + t.Format("15:04")
	}
	if n := now.AddDate(0, 0, 1); t.YearDay() == n.YearDay() && t.Year() == n.Year() {
		return "tomorrow " + t.Format("15:04")
	}
	return t.Format("Mon 2 Jan 15:04")
}
func count(n int, one, more string) string {
	if n == 1 {
		return "1 " + one
	}
	return fmt.Sprintf("%d %s", n, more)
}

func xansiStrip(s string) string { return xansi.Strip(s) }
