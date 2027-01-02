// Qowdi in your terminal: chat, code, settings, and the way to install your own server.
package main

import (
	"bufio"
	"errors"
	"fmt"
	"os"
	"os/signal"
	"regexp"
	"slices"
	"strings"

	"golang.org/x/term"
)

const helpText = `Qowdi, your own AI on your own computer

  qowdi                      start here: code in a project folder, chat anywhere else
  qowdi "a question"         start with this message
  qowdi chat [question]      chat (--agent Robin for one of your agents)
  qowdi code [task]          the coding agent in this folder (--trust ask|edits|full)
                             --with claude|codex|opencode|openrouter|venice|local chooses who
  qowdi code --cloud [owner/repo] [task]
                             in a sandbox on your server, ends in a pull request (--base main)
  qowdi -c                   go on with the last conversation
  qowdi -r [id]              choose an earlier one
  qowdi -p "a question"      answer once and stop, for scripts

  qowdi settings [page]      models, mcp, skills, memory, github, devices, account, log,
                             agents, tasks, automations, projects, files, keys, usage
  qowdi sessions             every coding session, from any device
  qowdi remote [folder]      let your other devices code in this folder, without a chat here
  qowdi open [id]            start the app of a session and open it
  qowdi pr [id]              open or update the pull request of a session
  qowdi engine [server|openrouter|venice|claude|codex|opencode] [model]
                             who answers, here and in the app, and with which model
  qowdi login [address]      sign in to a server
  qowdi logout
  qowdi update               get the newest version
  qowdi acp                  use Qowdi as the agent in Zed, JetBrains and other editors

On the computer that runs your server:
  qowdi host                 install the server, or the newest version of it
  qowdi service install      start by itself when you log in
  qowdi doctor               what is installed and what is missing
  qowdi password             set a new password
  qowdi restore [day]        go back to a backup of a night, or see which there are
  qowdi host remove          take it away again, your data stays
  qowdi host add <name>      also answer to this name, such as a Tailscale name
  qowdi host preview <name>  show the apps you make at this name when you are away from home
  qowdi alias <email>        a second email for the same account`

var inTTY, outTTY = term.IsTerminal(int(os.Stdin.Fd())), term.IsTerminal(int(os.Stdout.Fd()))
var stdin = bufio.NewReader(os.Stdin)

func line(q string) (string, error) {
	fmt.Fprint(os.Stderr, q)
	s, err := stdin.ReadString('\n')
	if err != nil && s == "" {
		return "", errors.New("Stopped.")
	}
	return strings.TrimSpace(s), nil
}
func hidden(q string) (string, error) {
	if !inTTY {
		return line(q)
	}
	fd := int(os.Stdin.Fd())
	was, err := term.GetState(fd)
	if err != nil {
		return "", err
	}
	stop := make(chan os.Signal, 1)
	signal.Notify(stop, os.Interrupt)
	defer signal.Stop(stop)
	done := make(chan struct{})
	defer close(done)
	go func() {
		select {
		case <-stop:
			_ = term.Restore(fd, was)
			fmt.Fprintln(os.Stderr)
			os.Exit(130)
		case <-done:
		}
	}()
	fmt.Fprint(os.Stderr, q)
	b, err := term.ReadPassword(fd)
	fmt.Fprintln(os.Stderr)
	return string(b), err
}
func yesTo(s string) bool { return strings.HasPrefix(strings.ToLower(strings.TrimSpace(s)), "y") }

func login(address string) (*Client, error) {
	a, err := cleanURL(address)
	if err != nil {
		return nil, err
	}
	s, err := meet(a)
	if err != nil {
		return nil, err
	}
	if s != nil {
		first := "First time on this server. Its"
		if s.new {
			first = "This server has another certificate than before.\nThe new"
		}
		fmt.Fprintf(os.Stderr, "%s fingerprint is\n\n  %s\n\nCompare it with Qowdi, Settings, Devices, Certificate fingerprint.\n", first, s.print())
		y, err := line("Is it the same? [y]es, [n]o: ")
		if err != nil {
			return nil, err
		}
		if !yesTo(y) {
			return nil, errors.New("Not connected.")
		}
		if err := s.accept(); err != nil {
			return nil, err
		}
		if s, err := meet(a); err != nil || s != nil {
			return nil, errors.Join(errors.New("This server could not be trusted."), err)
		}
	}
	h, err := (&Client{URL: a}).get("hello")
	if err != nil {
		return nil, err
	}
	if !h.B("ready") {
		if homeURL.MatchString(a) {
			_ = browse(a)
		}
		return nil, fmt.Errorf("This Qowdi has no account yet. Open %s on that computer first.", a)
	}
	for tries := 0; ; tries++ {
		email, err := line("Email: ")
		if err != nil {
			return nil, err
		}
		pw, err := hidden("Password: ")
		if err != nil {
			return nil, err
		}
		c, err := signIn(a, email, pw)
		if err == nil {
			fmt.Fprintln(os.Stderr, "Signed in.")
			return c, nil
		}
		if !inTTY || tries == 2 {
			return nil, err
		}
		fmt.Fprintln(os.Stderr, err)
	}
}

// signed gives the server you use. The first time it helps you to one.
func signed() (*Client, J, error) {
	c := loadClient()
	if c.Token == "" {
		if !inTTY {
			return nil, nil, errSignIn
		}
		n, err := firstTime()
		if err != nil {
			return nil, nil, err
		}
		c = n
	}
	me, err := c.get("me")
	if errors.Is(err, errSignIn) && inTTY {
		fmt.Fprintln(os.Stderr, "You are signed out at "+c.URL+".")
		if c, err = login(c.URL); err == nil {
			me, err = c.get("me")
		}
	}
	return c, me, err
}

type options struct {
	words                            []string
	print, last, resume, cloud       bool
	think, yes, version, help        bool
	id, agent, trust, repo, base, on string
	with                             string
}

var repoName = regexp.MustCompile(`^[\w.-]+/[\w.-]+$`)
var idLike = regexp.MustCompile(`^[\w-]{4,}$`)

func parse(args []string) (options, error) {
	var o options
	next := func(i *int, name string) (string, error) {
		if *i+1 >= len(args) {
			return "", fmt.Errorf("%s needs something behind it.", name)
		}
		*i++
		return args[*i], nil
	}
	for i := 0; i < len(args); i++ {
		a := args[i]
		var err error
		if k, v, ok := strings.Cut(a, "="); ok && slices.Contains([]string{"--agent", "--trust", "--with", "--base", "--cloud", "--resume"}, k) {
			args = slices.Replace(slices.Clone(args), i, i+1, k, v)
			a = k
		}
		switch a {
		case "--":
			o.words = append(o.words, args[i+1:]...)
			return o, nil
		case "-p", "--print":
			o.print = true
		case "-c", "--continue":
			o.last = true
		case "-r", "--resume":
			o.resume = true
			if i+1 < len(args) && idLike.MatchString(args[i+1]) {
				i++
				o.id = args[i]
			}
		case "--cloud":
			o.cloud = true
			if i+1 < len(args) && repoName.MatchString(args[i+1]) {
				i++
				o.repo = args[i]
			}
		case "--think":
			o.think = true
		case "-y", "--yes":
			o.yes = true
		case "-v", "--version":
			o.version = true
		case "-h", "--help":
			o.help = true
		case "--agent":
			o.agent, err = next(&i, a)
		case "--with":
			if o.with, err = next(&i, a); err == nil {
				if o.with == "server" {
					o.with = "local"
				}
				if providerName(o.with) == "" {
					err = errors.New("Use --with claude, codex, opencode, openrouter, venice or local.")
				}
			}
		case "--base":
			o.base, err = next(&i, a)
		case "--trust":
			if o.trust, err = next(&i, a); err == nil && !slices.Contains([]string{"ask", "edits", "full"}, o.trust) {
				err = errors.New("Use --trust ask, --trust edits or --trust full.")
			}
		default:
			if strings.HasPrefix(a, "-") && len(a) > 1 {
				return o, fmt.Errorf("There is no option %s. See: qowdi help", a)
			}
			o.words = append(o.words, a)
		}
		if err != nil {
			return o, err
		}
	}
	return o, nil
}

// begin makes the conversation that the command asks for
func begin(c *Client, me J, kind string, o options) (*Talk, error) {
	if o.last || o.id != "" {
		k := "all"
		if kind == "code" {
			k = "code"
		}
		id, err := findThread(c, o.id, k)
		if err != nil {
			return nil, err
		}
		t, _, err := openTalk(c, me, id)
		return t, err
	}
	a, err := findAgent(me, o.agent)
	if err != nil {
		return nil, err
	}
	if o.cloud || o.with != "" {
		kind = "code"
	}
	if kind == "" {
		kind = "chat"
		if o.agent == "" && isProject() {
			kind = "code"
		}
	}
	t := &Talk{c: c, kind: kind, agent: a, trust: o.trust, cloud: o.cloud, repo: o.repo, base: o.base, with: o.with}
	if t.trust == "" {
		t.trust = "ask"
	}
	return t, t.here(nil)
}
func findThread(c *Client, id, kind string) (string, error) {
	l, err := c.all("threads?kind=" + kind)
	if err != nil {
		return "", err
	}
	for _, t := range l {
		if id == "" || strings.HasPrefix(t.S("id"), id) {
			return t.S("id"), nil
		}
	}
	if id == "" {
		return "", errors.New("There is nothing to go on with yet.")
	}
	return "", errors.New("There is no conversation with that id. See: qowdi sessions")
}
func converse(kind string, o options) error {
	c, me, err := signed()
	if err != nil {
		return err
	}
	first := strings.Join(o.words, " ")
	t, err := begin(c, me, kind, o)
	if err != nil {
		return err
	}
	if o.print || !inTTY || !outTTY {
		return once(t, first, o.think)
	}
	var open *page
	if o.resume && o.id == "" {
		k := "all"
		if kind == "code" {
			k = "code"
		}
		open = (&ui{c: c, me: me, talk: t, w: 80, h: 24}).threads(k)
	}
	return chat(c, me, t, first, open)
}
func settings(name string) error {
	c, me, err := signed()
	if err != nil {
		return err
	}
	if !inTTY || !outTTY {
		return errors.New("Settings need a terminal window.")
	}
	t := &Talk{c: c, kind: "chat", agent: me.O("plain"), trust: "ask"}
	p := (&ui{c: c, me: me, talk: t, w: 80, h: 24}).page(name)
	if p == nil {
		return fmt.Errorf("There is no page %q. See: qowdi settings", name)
	}
	return chat(c, me, t, "", p)
}
func sessions() error {
	c, _, err := signed()
	if err != nil {
		return err
	}
	l, err := c.all("threads?kind=code")
	if err != nil {
		return err
	}
	if len(l) == 0 {
		fmt.Println("No sessions yet. Start one with: qowdi code")
	}
	for _, t := range l[:min(30, len(l))] {
		busy := ""
		if t.B("busy") {
			busy = "  (working)"
		}
		app := origins[t.S("origin")]
		if app == "" {
			app = "Web"
		}
		if t.S("device") != "" && t.S("place") != "device" {
			app += " on " + t.S("device")
		}
		pr := ""
		if t.S("pr") != "" {
			pr = " · " + t.S("pr")
		}
		show("%s  %s%s\n%s%s\n", dim.Render(t.S("id")), bold.Render(nameOf(t, "New session")), busy, strings.Repeat(" ", len(t.S("id"))+2), dim.Render(where(t)+" · started in "+app+pr))
	}
	return nil
}
func engine(args []string) error {
	c, me, err := signed()
	if err != nil {
		return err
	}
	if len(args) == 0 {
		fmt.Println(modelLine(me.O("status")))
		return nil
	}
	k := args[0]
	b := map[string]J{"server": {"engine": "local", "partner": ""}, "openrouter": {"engine": "openrouter", "partner": ""}, "venice": {"engine": "venice", "partner": ""}, "claude": {"partner": "claude"}, "codex": {"partner": "codex"}, "opencode": {"partner": "opencode"}}[strings.Replace(k, "local", "server", 1)]
	if b == nil || len(args) > 2 {
		return errors.New("Use: qowdi engine server, openrouter, venice, claude, codex or opencode")
	}
	if len(args) == 2 {
		switch b.S("engine") {
		case "local":
			return errors.New("The models on your server are installed with: qowdi setup")
		case "openrouter":
			b["openrouter"] = J{"chat": args[1]}
		case "venice":
			b["venice"] = J{"chat": args[1]}
		default:
			b["partnerModel"] = args[1]
		}
	}
	s, err := c.patch("settings", b)
	if err == nil {
		fmt.Println(modelLine(s))
	}
	return err
}

func run(args []string) error {
	o, err := parse(args)
	if len(args) > 0 && slices.Contains(onServer, args[0]) {
		return server(args)
	}
	if err != nil {
		return err
	}
	if o.version {
		fmt.Println("qowdi " + version)
		return nil
	}
	if o.help {
		fmt.Println(helpText)
		return nil
	}
	if len(o.words) == 0 {
		return converse("", o)
	}
	cmd, arg := o.words[0], ""
	if len(o.words) > 1 {
		arg = o.words[1]
	}
	rest := o
	rest.words = o.words[1:]
	switch cmd {
	case "help":
		fmt.Println(helpText)
		return nil
	case "version":
		fmt.Println("qowdi " + version)
		return nil
	case "chat", "code":
		return converse(cmd, rest)
	case "continue":
		rest.last = true
		return converse("", rest)
	case "resume":
		rest.resume, rest.id, rest.words = true, arg, nil
		return converse("", rest)
	case "sessions":
		return sessions()
	case "settings":
		return settings(arg)
	case "mcp", "skills", "memory", "github", "devices", "account", "log", "agents", "tasks", "watching", "automations", "projects", "files", "keys", "usage", "models":
		if len(o.words) == 1 {
			return settings(cmd)
		}
	case "login":
		_, err := login(arg)
		return err
	case "logout":
		c := loadClient()
		if c.Token != "" {
			_, _ = c.post("sign-out", nil)
			c.Token = ""
			if err := c.save(); err != nil {
				return err
			}
		}
		fmt.Println("Signed out.")
		return nil
	case "engine":
		return engine(o.words[1:])
	case "update":
		c, _, err := signed()
		if err != nil {
			return err
		}
		return c.update(o.yes)
	case "acp":
		return acp()
	case "host":
		return host(rest.words)
	case "remote":
		return remote(arg)
	case "open", "pr":
		c, _, err := signed()
		if err != nil {
			return err
		}
		id, err := findThread(c, arg, "code")
		if err != nil {
			return err
		}
		if cmd == "open" {
			l, err := startApp(c, id)
			if err == nil {
				fmt.Println(l)
			}
			return err
		}
		if arg == "" {
			l, _ := c.all("threads?kind=code")
			id = ""
			for _, t := range l {
				if t.S("place") == "cloud" && t.S("repo") != "" {
					id = t.S("id")
					break
				}
			}
			if id == "" {
				return errors.New("There is no session on the server with a repository yet.")
			}
		}
		r, err := c.post("code/"+id+"/pr", nil)
		if err == nil {
			fmt.Println(r.S("pr"))
		}
		return err
	}
	// One unknown word is more likely a typing mistake than a question.
	if len(o.words) == 1 && !strings.ContainsAny(cmd, " \n?") && !o.print {
		return fmt.Errorf("There is no %q. See: qowdi help", cmd)
	}
	return converse("", o)
}
func main() {
	if err := run(os.Args[1:]); err != nil {
		if s := err.Error(); s != "" {
			fmt.Fprintln(os.Stderr, s)
		}
		os.Exit(1)
	}
}
