package main

// One idea: the round face of Qowdi looks at what it is doing. Everything else is your terminal's own ink,
// so it is right in every colour scheme. Green and red only mean added and removed, yellow only means "your turn".
import (
	"strings"

	"charm.land/lipgloss/v2"
)

var (
	plain  = lipgloss.NewStyle()
	dim    = lipgloss.NewStyle().Faint(true)
	bold   = lipgloss.NewStyle().Bold(true)
	green  = lipgloss.NewStyle().Foreground(lipgloss.Color("2"))
	red    = lipgloss.NewStyle().Foreground(lipgloss.Color("1"))
	yellow = lipgloss.NewStyle().Foreground(lipgloss.Color("3"))
)

var faces = []string{"(• •)", "(• •)", "(• •)", "( ••)", "( ••)", "( ••)", "(• •)", "(• •)", "(- -)", "(• •)", "(•• )", "(•• )", "(•• )", "(• •)", "(• •)", "(- -)"}

func face(n int) string { return faces[n%len(faces)] }

func welcome(lines ...string) string {
	art := []string{"╭─────╮", "│ ● ● │", "╰────╲╯"}
	for len(lines) < 3 {
		lines = append(lines, "")
	}
	var b strings.Builder
	for i, a := range art {
		b.WriteString(" " + a + "   " + lines[i] + "\n")
	}
	for _, l := range lines[3:] {
		b.WriteString("           " + l + "\n")
	}
	return strings.TrimRight(b.String(), "\n")
}
