package main

// Everything that Settings has in the app, as pages in the terminal
import (
	"errors"
	"fmt"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"strings"
	"time"

	tea "charm.land/bubbletea/v2"
)

type slash struct {
	name, about string
	code        bool // only in a code session
}

var commands = []slash{
	{"help", "Keys and commands", false},
	{"new", "Start a new conversation", false},
	{"resume", "Go on with an earlier one", false},
	{"model", "Choose the models", false},
	{"trust", "What may happen without asking", true},
	{"think", "Think longer before answering", false},
	{"research", "Look things up thoroughly", false},
	{"agent", "Talk to one of your agents", false},
	{"agents", "Your agents and what they remember", false},
	{"rewind", "Change an earlier message", false},
	{"retry", "Answer the last message again", false},
	{"copy", "Copy the last answer", false},
	{"attach", "Add a file to your message", false},
	{"image", "Make a picture", false},
	{"search", "Find a conversation", false},
	{"rename", "Give this conversation a name", false},
	{"pin", "Keep this conversation on top", false},
	{"delete", "Delete this conversation", false},
	{"open", "Open this conversation in the browser", false},
	{"diff", "What changed in the project", true},
	{"app", "Start the app you are making", true},
	{"cloud", "Work in a sandbox on your server", true},
	{"pr", "Open a pull request", true},
	{"push", "Put the project on GitHub", true},
	{"settings", "All settings", false},
	{"mcp", "Connected servers", false},
	{"mailboxes", "Where your mail comes from", false},
	{"skills", "Skills you can call with $", false},
	{"memory", "What Qowdi remembers", false},
	{"github", "Your GitHub account", false},
	{"devices", "Phones and other computers", false},
	{"account", "Password and signed-in devices", false},
	{"log", "What the agents did", false},
	{"tasks", "Background work, plans and news", false},
	{"automations", "Coding tasks that start by themselves", false},
	{"projects", "Chats that share files", false},
	{"files", "Your files and pictures", false},
	{"keys", "API keys", false},
	{"usage", "Use of the API", false},
	{"update", "Get the newest version", false},
	{"login", "Sign in to another server", false},
	{"logout", "Sign out here", false},
	{"exit", "Close Qowdi", false},
}

func say(s string) (next, error) { return next{say: s}, nil }
func (u *ui) send2(method, path string, body any, done string) act {
	return func() (next, error) { _, err := u.c.do(method, path, body); return next{say: done}, err }
}
func browse(link string) error {
	l, err := url.Parse(link)
	if err != nil || l.Scheme != "https" && l.Scheme != "http" {
		return errors.New("That is not a web address.")
	}
	bin := "xdg-open"
	if runtime.GOOS == "darwin" {
		bin = "/usr/bin/open"
	}
	if exec.Command(bin, link).Run() != nil {
		return fmt.Errorf("Open this in your browser: %s", link)
	}
	return nil
}
func onOff(b bool) string {
	if b {
		return "On"
	}
	return "Off"
}

// page makes a page by its name, for /settings and for: qowdi settings mcp
func (u *ui) page(name string) *page {
	c := u.c
	switch name {
	case "", "settings":
		names := [][2]string{{"models", "Models"}, {"mcp", "MCP"}, {"mailboxes", "Mailboxes"}, {"skills", "Skills"}, {"memory", "Memory"}, {"github", "GitHub"}, {"devices", "Devices"}, {"account", "Account"}, {"log", "Log"}, {"agents", "Agents"}, {"tasks", "Tasks"}, {"automations", "Automations"}, {"projects", "Projects"}, {"files", "Files"}, {"keys", "API keys"}, {"usage", "API usage"}}
		var l []item
		for _, n := range names {
			l = append(l, item{title: n[1], do: func() (next, error) { return next{page: u.page(n[0])}, nil }})
		}
		return &page{title: "Settings", items: l}
	case "models", "model":
		return &page{title: "Models", load: u.models}
	case "mcp":
		return &page{title: "MCP", load: u.mcp}
	case "mailboxes":
		return &page{title: "Mailboxes", load: u.mailboxes}
	case "skills":
		return &page{title: "Skills", note: "Type $ in a chat to use a skill.", load: u.skillList}
	case "memory":
		return u.memories("Memory", u.me.O("plain").S("id"))
	case "github":
		return &page{title: "GitHub", load: u.github}
	case "devices":
		return &page{title: "Devices", load: u.devices}
	case "account":
		return &page{title: "Account", load: u.account}
	case "log":
		return &page{title: "Log", load: func() ([]item, string, error) {
			l, err := c.all("audit")
			var out []item
			for _, x := range l {
				k := "Change"
				if a := x.S("access"); a == "read" || a == "safe" {
					k = "Read"
				}
				out = append(out, item{title: oneLine(x.S("title")), about: x.S("agent") + " · " + k + " · " + ago(x.N("created")), value: result(x.S("status"))})
			}
			return out, empty(l, "Nothing happened yet."), err
		}}
	case "agents":
		return &page{title: "Agents", load: u.agents}
	case "tasks", "watching":
		return &page{title: "Tasks", load: u.watching}
	case "automations":
		return &page{title: "Automations", load: u.automations}
	case "projects":
		return &page{title: "Projects", load: u.projects}
	case "files":
		return &page{title: "Files", load: u.fileList}
	case "keys":
		return &page{title: "API keys", note: "For your own programs. The address is " + c.URL + "/v1", load: u.keys}
	case "usage":
		return &page{title: "API usage", load: u.usage}
	}
	return nil
}
func empty(l []J, s string) string {
	if len(l) > 0 {
		return ""
	}
	return s
}
func result(s string) string {
	if r := map[string]string{"done": "Done", "failed": "Failed", "declined": "Declined", "waiting": "Waiting for you", "running": "Running", "stopped": "Stopped", "queued": "Waits its turn", "working": "Working", "teammate": "Waits for a teammate", "blocked": "Blocked", "refused": "Turned down", "handed": "Handed over"}[s]; r != "" {
		return r
	}
	return s
}

// Models
var jobs = [][2]string{{"chat", "Chat"}, {"image", "Images"}, {"speech", "Voice"}, {"transcribe", "Dictation"}, {"embedding", "File search"}}

func (u *ui) status2() (J, error) { me, err := u.c.get("me"); return me.O("status"), err }

// A service on the internet that runs models: its name, what says there is a key, and where to make one
type cloud struct{ id, name, has, url string }

var clouds = []cloud{{"openrouter", "OpenRouter", "hasKey", "https://openrouter.ai/settings/keys"}, {"venice", "Venice", "hasVenice", "https://venice.ai/settings/api"}}

func (u *ui) keyForm(c cloud, use bool) act {
	return ask(&form{title: c.name + " key", note: "Make one at " + c.url, yes: "Save", fields: []field{{label: "Key", secret: true}}, send: func(v []string) (next, error) {
		b := J{c.id + "Key": v[0]}
		if _, err := u.c.patch("settings", b); err != nil {
			return next{}, err
		}
		if use {
			if _, err := u.c.patch("settings", J{"engine": c.id}); err != nil {
				return next{}, err
			}
		}
		return say("Saved")
	}})
}
func (u *ui) models() ([]item, string, error) {
	s, err := u.status2()
	if err != nil {
		return nil, "", err
	}
	local := s.S("engine") == "local"
	who := s.S("partner")
	own := who == ""
	m := s.O("models")
	about := "On your server, private and free"
	if m.O("local").O("chat") == nil {
		about = "No model installed. Run qowdi setup first."
	}
	on := s.S("engine")
	run := func(c cloud) act {
		if !s.B(c.has) {
			return u.keyForm(c, true)
		}
		return u.send2("PATCH", "settings", J{"engine": c.id, "partner": ""}, "Models run on "+c.name)
	}
	out := []item{{title: "Run models on", head: true},
		{title: "Local models", about: about, value: tick(own && local), do: u.send2("PATCH", "settings", J{"engine": "local", "partner": ""}, "Models run on your server")},
		{title: "OpenRouter", about: "Larger models, paid per use. Messages leave your server.", value: tick(own && on == "openrouter"), do: run(clouds[0])},
		{title: "Venice", about: "Private and open models, paid per use. Messages leave your server.", value: tick(own && on == "venice"), do: run(clouds[1])}}
	home := map[string]bool{}
	for _, p := range s.L("partners") {
		home[p.S("kind")] = home[p.S("kind")] || p.S("on") == ""
	}
	found := false
	for _, p := range s.L("partners") {
		k, name, at := p.S("kind"), partnerName[p.S("kind")], "on the server"
		if on := p.S("on"); on != "" {
			if home[k] && p.S("name") == s.S("host") {
				continue
			}
			k, name, at = k+"@"+on, name+" on "+p.S("name"), "there"
		}
		found = found || k == who
		out = append(out, item{title: name, about: "Your own account, signed in " + at, value: tick(who == k), do: u.send2("PATCH", "settings", J{"partner": k}, name+" answers your chats and new code sessions")})
	}
	if !own && !found {
		out = append(out, item{title: modelLine(s), about: "Not available now", value: tick(true)})
	}
	if !own {
		k, _, _ := strings.Cut(who, "@")
		out = append(out, item{title: partnerName[k], head: true})
		m, err := u.c.get("partner/models")
		if err != nil {
			return append(out, item{title: err.Error()}), "", nil
		}
		for _, x := range [][4]string{{"Model", "model", "models", "partnerModel"}, {"Thinking", "effort", "efforts", "partnerEffort"}} {
			if all := m.L(x[2]); len(all) > 0 {
				v := ""
				for _, o := range all {
					if o.S("id") == m.S(x[1]) {
						v = o.S("name")
					}
				}
				out = append(out, item{title: x[0], value: v, do: func() (next, error) { return next{page: u.choose(x[0], x[3], m.S(x[1]), all)}, nil }})
			}
		}
		base := "the models on your server"
		if !local {
			base = providerName(on)
		}
		return out, "Agents, calls and automations use " + base + ".", nil
	}
	if local {
		out = append(out, item{title: "On the server", head: true})
		for _, j := range jobs {
			x := m.O("local").O(j[0])
			v := "Not installed"
			if s.O("state").O("ready").B(j[0]) {
				v = "Ready"
			} else if x != nil {
				v = "Sleeping"
			}
			out = append(out, item{title: j[1], about: x.S("name"), value: v})
		}
		low := "Leaves memory after 5 minutes without use"
		if s.B("shrinks") {
			low = "About a third of the memory at half the speed or less. Leaves after 5 minutes."
		}
		out = append(out, item{title: "Memory", head: true})
		for _, m := range [][3]string{{"full", "Always ready", "Full speed. The model stays in memory."}, {"balanced", "Balanced", "Full speed. Leaves memory after 10 minutes without use."}, {"low", "Low", low}} {
			out = append(out, item{title: m[1], about: m[2], value: tick(s.S("memory") == m[0]), do: u.send2("PATCH", "settings", J{"memory": m[0]}, "Saved")})
		}
		out = append(out, item{title: "Free up now", about: "The model loads again with your next message", do: u.send2("POST", "memory/free", J{}, "Memory is free")})
		return out, fmt.Sprintf("%.0f GB memory · %.0f GB storage free", s.N("memoryGB"), s.N("freeGB")), nil
	}
	c := clouds[0]
	if on == clouds[1].id {
		c = clouds[1]
	}
	out = append(out, item{title: c.name, head: true})
	for _, j := range jobs[:4] {
		out = append(out, item{title: j[1], value: m.O(c.id).S(j[0]), do: func() (next, error) { return next{page: u.pick(c, j[0], j[1])}, nil }})
	}
	v := "None"
	if s.B(c.has) {
		v = "Saved"
	}
	k := item{title: c.name + " key", value: v, do: u.keyForm(c, false)}
	if s.B(c.has) {
		k.more = []key2{{"backspace", "remove", sure("Remove the "+c.name+" key?", "Qowdi switches back to the models on your server.", "Remove", func() (next, error) {
			if _, err := u.c.patch("settings", J{"engine": "local"}); err != nil {
				return next{}, err
			}
			_, err := u.c.patch("settings", J{c.id + "Key": ""})
			return next{say: "Removed"}, err
		})}}
	}
	return append(out, k), "", nil
}

// choose is a short list with a tick at what is chosen now
func (u *ui) choose(title, field, now string, all []J) *page {
	return &page{title: title, load: func() ([]item, string, error) {
		var out []item
		for _, x := range all {
			out = append(out, item{title: x.S("name"), about: x.S("about"), value: tick(x.S("id") == now), do: func() (next, error) {
				_, err := u.c.patch("settings", J{field: x.S("id")})
				return next{back: 1}, err
			}})
		}
		return out, "", nil
	}}
}
func tick(b bool) string {
	if b {
		return "✓"
	}
	return ""
}
func (u *ui) pick(c cloud, job, name string) *page {
	return &page{title: name, note: "Type to search.", load: func() ([]item, string, error) {
		l, err := u.c.all(c.id + "/models?kind=" + job)
		var out []item
		for _, x := range l {
			b := J{job: x.S("id")}
			if v, _ := x["voices"].([]any); job == "speech" && len(v) > 0 {
				b["voice"] = v[0]
			}
			price := ""
			if x.N("input")+x.N("output") > 0 {
				price = fmt.Sprintf("$%.2f in, $%.2f out per million", x.N("input"), x.N("output"))
			}
			out = append(out, item{title: x.S("name"), about: x.S("id"), value: price, do: func() (next, error) {
				_, err := u.c.patch("settings", J{c.id: b})
				return next{back: 1}, err
			}})
		}
		return out, "", err
	}}
}

// MCP
func (u *ui) mcp() ([]item, string, error) {
	l, err := u.c.all("connectors")
	var out []item
	for _, x := range l {
		id := x.S("id")
		out = append(out, item{title: x.S("name"), about: count(len(x.L("tools")), "tool", "tools"), value: onOff(x.B("enabled")), do: func() (next, error) {
			return next{page: &page{title: x.S("name"), note: x.S("url"), load: func() ([]item, string, error) { return u.server(id) }}}, nil
		}})
	}
	return append(out, item{head: true}, item{title: "Add a server", do: func() (next, error) { return next{page: &page{title: "Add a server", load: u.addServer}}, nil }}), "", err
}
func (u *ui) server(id string) ([]item, string, error) {
	l, err := u.c.all("connectors")
	for _, x := range l {
		if x.S("id") != id {
			continue
		}
		on, free := x.B("enabled"), x.B("free")
		out := []item{{title: "Connected", on: &on, do: u.send2("PATCH", "connectors/"+id, J{"enabled": !on}, "")}}
		reads := false
		var tools []item
		for _, t := range x.L("tools") {
			v := "Change"
			if t.B("read") {
				v, reads = "Read", true
			}
			tools = append(tools, item{title: t.S("name"), value: v})
		}
		if reads {
			out = append(out, item{title: "Read without asking", on: &free, do: u.send2("PATCH", "connectors/"+id, J{"free": !free}, "")})
		}
		out = append(out, item{title: "Disconnect", do: sure("Disconnect "+x.S("name")+"?", "Your agents can no longer use it.", "Disconnect", func() (next, error) { return next{back: 2}, u.c.del("connectors/" + id) })}, item{title: "Tools", head: true})
		return append(out, tools...), x.S("url"), nil
	}
	return nil, "Not connected any more.", err
}
func (u *ui) connect(name, link, token string) (next, error) {
	r, err := u.c.post("connectors", J{"name": name, "url": link, "token": token})
	if err != nil {
		return next{}, err
	}
	if s := r.S("signIn"); s != "" {
		return next{back: 1, say: "Sign in to " + name + " in your browser."}, browse(s)
	}
	return next{back: 1, say: name + " is connected"}, nil
}
func (u *ui) addServer() ([]item, string, error) {
	k, err := u.c.get("catalog")
	have := map[string]bool{}
	l, _ := u.c.all("connectors")
	for _, x := range l {
		have[x.S("url")] = true
	}
	var out []item
	for _, x := range k.L("connectors") {
		if have[x.S("url")] {
			continue
		}
		name, link := x.S("name"), x.S("url")
		i := item{title: name, about: x.S("about"), value: map[string]string{"open": "No account needed", "login": "Sign in", "token": "Token"}[x.S("access")], do: func() (next, error) { return u.connect(name, link, "") }}
		if x.S("access") == "token" {
			i.do = ask(&form{title: name, yes: "Connect", fields: []field{{label: "Token", secret: true}}, send: func(v []string) (next, error) { return u.connect(name, link, v[0]) }})
		}
		out = append(out, i)
	}
	return append(out, item{head: true}, item{title: "Another server", do: ask(&form{title: "Another server", yes: "Connect", fields: []field{{label: "Name"}, {label: "Address", hint: "https://"}, {label: "Token", secret: true, opt: true}}, send: func(v []string) (next, error) { return u.connect(v[0], v[1], v[2]) }})}), "", err
}

// Skills and memory
func (u *ui) skillForm(x J) act {
	title := "New skill"
	if x != nil {
		title = x.S("name")
	}
	return ask(&form{title: title, yes: "Save", fields: []field{{label: "Name", value: x.S("name")}, {label: "When to use it", value: x.S("description")}, {label: "Steps", value: x.S("instructions"), multi: true}}, send: func(v []string) (next, error) {
		_, err := u.c.post("skills", J{"name": v[0], "description": v[1], "instructions": v[2]})
		if err == nil && x != nil && x.S("id") != "" && v[0] != x.S("name") {
			err = u.c.del("skills/" + x.S("id"))
		}
		return next{say: "Saved", cmd: u.getSkills()}, err
	}})
}
func (u *ui) getSkills() tea.Cmd {
	return func() tea.Msg { l, _ := u.c.all("skills"); return skillsMsg(l) }
}
func (u *ui) skillList() ([]item, string, error) {
	l, err := u.c.all("skills")
	have := map[string]bool{}
	out := []item{}
	if len(l) > 0 {
		out = append(out, item{title: "Yours", head: true})
	}
	for _, x := range l {
		have[x.S("name")] = true
		out = append(out, item{title: x.S("name"), about: x.S("description"), do: u.skillForm(x), more: []key2{{"backspace", "delete", sure("Delete "+x.S("name")+"?", "", "Delete", func() (next, error) {
			return next{cmd: u.getSkills()}, u.c.del("skills/" + x.S("id"))
		})}}})
	}
	out = append(out, item{title: "New skill", do: u.skillForm(nil)})
	k, _ := u.c.get("catalog")
	out = append(out, item{title: "Library", head: true})
	for _, x := range k.L("skills") {
		if !have[x.S("name")] {
			out = append(out, item{title: x.S("name"), about: x.S("description"), value: "Add", do: func() (next, error) {
				_, err := u.c.post("skills", J{"name": x["name"], "description": x["description"], "instructions": x["instructions"]})
				return next{say: "Added", cmd: u.getSkills()}, err
			}})
		}
	}
	return out, "", err
}
func (u *ui) memories(title, id string) *page {
	return &page{title: title, load: func() ([]item, string, error) {
		l, err := u.c.all("agents/" + id + "/memories")
		var out []item
		for _, x := range l {
			out = append(out, item{title: oneLine(x.S("text")), value: ago(x.N("created")), more: []key2{{"backspace", "forget", u.send2("DELETE", "memories/"+x.S("id"), nil, "Forgotten")}}})
		}
		out = append(out, item{title: "Add something", do: ask(&form{title: "Something to remember", yes: "Add", fields: []field{{label: "Text"}}, send: func(v []string) (next, error) {
			_, err := u.c.post("agents/"+id+"/memories", J{"text": v[0]})
			return next{}, err
		}})})
		return out, "", err
	}}
}

// The vault of an agent
func (u *ui) vault(name, id string) *page {
	keep := func(x J, hint string) string {
		if x == nil {
			return hint
		}
		return "Leave empty to keep the one you have"
	}
	fill := func(kind string, x J) *form {
		site := field{label: "Site", value: x.S("site"), hint: name + " can use this only there"}
		called := field{label: "Name", value: x.S("name"), opt: true}
		keys, f := []string{"site", "username", "password", "otp", "name"}, []field{site, {label: "Username or email", value: x.S("hint"), opt: true}, {label: "Password", secret: true, opt: x != nil, hint: keep(x, "")}, {label: "Setup key for codes", secret: true, opt: true, hint: "The long key a site shows when you turn on an authenticator app"}, called}
		switch kind {
		case "card":
			keys, f = []string{"number", "expiry", "cvc", "holder", "name"}, []field{{label: "Card number", secret: true, opt: x != nil, hint: keep(x, "")}, {label: "Expiry date", opt: x != nil, hint: keep(x, "MM/YY")}, {label: "Security code", secret: true, opt: true, hint: keep(x, "")}, {label: "Name on the card", opt: true, hint: keep(x, "")}, called}
		case "secret":
			keys, f = []string{"site", "value", "name"}, []field{site, {label: "Secret", secret: true, opt: x != nil, hint: keep(x, "")}, called}
		}
		title := "Add to the vault"
		if x != nil {
			title = x.S("name")
		}
		return &form{title: title, yes: "Save", fields: f, send: func(v []string) (next, error) {
			b := J{"kind": kind}
			for i, k := range keys {
				if v[i] != "" || k == "username" {
					b[k] = v[i]
				}
			}
			var err error
			if x != nil {
				_, err = u.c.patch("vault/"+x.S("id"), b)
			} else {
				_, err = u.c.post("agents/"+id+"/vault", b)
			}
			return next{say: "Saved"}, err
		}}
	}
	return &page{title: "Vault of " + name, note: "Paying always asks you first.", load: func() ([]item, string, error) {
		l, err := u.c.all("agents/" + id + "/vault")
		var out []item
		for _, x := range l {
			out = append(out, item{title: x.S("name"), value: strings.Join(slices.DeleteFunc([]string{x.S("hint"), x.S("site")}, func(s string) bool { return s == "" }), " · "), do: ask(fill(x.S("kind"), x)), more: []key2{{"backspace", "delete", sure("Delete “"+x.S("name")+"”?", name+" can no longer use it. You cannot undo this.", "Delete", u.send2("DELETE", "vault/"+x.S("id"), nil, "Deleted"))}}})
		}
		return append(out, item{title: "Add a login", do: ask(fill("login", nil))}, item{title: "Add a payment card", do: ask(fill("card", nil))}, item{title: "Add a key or other secret", do: ask(fill("secret", nil))}), "", err
	}}
}

// GitHub, devices, account
func (u *ui) github() ([]item, string, error) {
	g, err := u.c.get("github")
	if err != nil || g.S("login") == "" {
		if s, e := u.status2(); e != nil || s.B("github") {
			return nil, "", err
		}
		return []item{{title: "Connect GitHub", do: ask(&form{title: "Connect GitHub", note: "Make a token at https://github.com/settings/personal-access-tokens/new with read and write access to Contents, Pull requests and Administration.", yes: "Connect", fields: []field{{label: "Token", secret: true}}, send: func(v []string) (next, error) {
			_, err := u.c.patch("settings", J{"githubToken": v[0]})
			return next{say: "Connected"}, err
		}})}}, "Sessions on the server work on your repositories, open pull requests and push new projects.", nil
	}
	return []item{{title: g.S("login"), value: count(len(g.L("repos")), "repository", "repositories")},
		{title: "Disconnect", do: sure("Disconnect GitHub?", "Sessions on the server can no longer open pull requests.", "Disconnect", u.send2("PATCH", "settings", J{"githubToken": ""}, "Disconnected"))}}, "", nil
}
func (u *ui) devices() ([]item, string, error) {
	d, err := u.c.get("devices")
	if err != nil {
		return nil, "", err
	}
	on := d.B("on")
	out := []item{{title: "Allow other devices", about: "On your Wi-Fi, after signing in", on: &on, do: u.send2("PATCH", "settings", J{"lan": !on}, "")}}
	if on {
		for _, l := range d.L("links") {
			out = append(out, item{title: "On your Wi-Fi", value: l.S("url"), do: copyIt(l.S("url"))})
		}
		out = append(out, item{title: "Certificate fingerprint", about: wrap(d.S("fingerprint"), u.w-8)})
	}
	if h, _ := d["hosts"].([]any); len(h) > 0 {
		for _, x := range h {
			out = append(out, item{title: "From anywhere", value: fmt.Sprint(x), do: copyIt(fmt.Sprint(x))})
		}
	}
	return out, "", nil
}
func copyIt(s string) act {
	return func() (next, error) { return next{say: "Copied", cmd: tea.SetClipboard(s)}, nil }
}

var browserName = regexp.MustCompile(`(Edg|OPR|Firefox|Chrome|Safari)`)

func device(label string) string {
	if !strings.HasPrefix(label, "Mozilla/") {
		return label
	}
	name, on := "Browser", "computer"
	if m := browserName.FindString(label); m != "" {
		name = map[string]string{"Edg": "Edge", "OPR": "Opera"}[m]
		if name == "" {
			name = m
		}
	}
	if strings.Contains(label, "Edg") {
		name = "Edge"
	}
	for _, x := range [][2]string{{"iPhone", "iPhone"}, {"iPad", "iPad"}, {"Android", "Android"}, {"Mac", "Mac"}, {"Windows", "Windows"}, {"Linux", "Linux"}} {
		if strings.Contains(label, x[0]) {
			on = x[1]
			break
		}
	}
	return name + " on " + on
}
func (u *ui) account() ([]item, string, error) {
	l, err := u.c.all("sessions")
	who := u.me.O("user")
	out := []item{{title: "Name", value: who.S("name"), do: ask(&form{title: "Your name", yes: "Save", fields: []field{{label: "Name", value: who.S("name")}}, send: func(v []string) (next, error) {
		_, err := u.c.patch("me", J{"name": v[0]})
		return next{}, err
	}})}, {title: "Email", value: who.S("email")},
		{title: "Change password", do: ask(&form{title: "Change password", yes: "Change", fields: []field{{label: "Current password", secret: true}, {label: "New password", secret: true, hint: "At least 8 characters"}}, send: func(v []string) (next, error) {
			_, err := u.c.post("password", J{"current": v[0], "next": v[1]})
			return next{say: "Password changed"}, err
		}})}, {title: "Signed-in devices", head: true}}
	for _, x := range l {
		i := item{title: device(x.S("label")), value: "Active " + ago(x.N("seen"))}
		if x.B("current") {
			i.value = "This device"
		} else {
			i.more = []key2{{"backspace", "sign out", u.send2("DELETE", "sessions/"+x.S("id"), nil, "Signed out")}}
		}
		out = append(out, i)
	}
	return append(out, item{head: true}, item{title: "Sign out here", do: u.signOut}), "", err
}
func (u *ui) signOut() (next, error) {
	_, _ = u.c.post("sign-out", nil)
	u.c.Token = ""
	u.bye = "Signed out."
	return next{close: true, cmd: tea.Quit}, u.c.save()
}

// Agents
func (u *ui) agentForm(x J) *form {
	title, yes := "New agent", "Create"
	if x != nil {
		title, yes = x.S("name"), "Save"
	}
	about := ""
	if x != nil {
		about = x.S("instructions")
	}
	return &form{title: title, yes: yes, fields: []field{{label: "Name", value: x.S("name")}, {label: "What it does", value: x.S("role"), opt: true}, {label: "Instructions", value: about, multi: true, opt: true}}, send: func(v []string) (next, error) {
		b := J{"name": v[0], "role": v[1], "instructions": v[2]}
		if x == nil {
			a, err := u.c.post("agents", b)
			if err != nil {
				return next{}, err
			}
			return next{close: true, cmd: u.with(a, "chat")}, nil
		}
		_, err := u.c.patch("agents/"+x.S("id"), b)
		return next{say: "Saved"}, err
	}}
}
func (u *ui) agents() ([]item, string, error) {
	me, err := u.c.get("me")
	var out []item
	for _, a := range me.L("agents") {
		out = append(out, item{title: a.S("name"), about: a.S("role"), do: func() (next, error) { return next{page: u.agent(a.S("id"))}, nil }})
	}
	return append(out, item{title: "New agent", do: ask(u.agentForm(nil))}), "", err
}
func (u *ui) agent(id string) *page {
	return &page{title: "Agent", load: func() ([]item, string, error) {
		me, err := u.c.get("me")
		if err != nil {
			return nil, "", err
		}
		a := agentOf(me, id)
		if a.B("plain") {
			return nil, "This agent does not exist any more.", nil
		}
		pro := a.B("proactive")
		voices := [][2]string{}
		vs, _ := me.O("status")["voices"].([]any)
		for _, v := range vs {
			if m, ok := v.(map[string]any); ok {
				voices = append(voices, [2]string{J(m).S("id"), J(m).S("name")})
			} else {
				voices = append(voices, [2]string{fmt.Sprint(v), fmt.Sprint(v)})
			}
		}
		out := []item{{title: "Talk to " + a.S("name"), do: func() (next, error) { return next{close: true, cmd: u.with(a, "chat")}, nil }},
			{title: "Name and instructions", about: oneLine(a.S("instructions")), do: ask(u.agentForm(a))},
			{title: "What it may do", value: trustName(a.S("trust")), do: ask(&form{title: "What it may do", yes: "Save", fields: []field{{label: "Trust", value: a.S("trust"), choices: trusts()}}, send: func(v []string) (next, error) {
				_, err := u.c.patch("agents/"+id, J{"trust": v[0]})
				return next{}, err
			}})},
			{title: "Comes to you with news", on: &pro, do: u.send2("PATCH", "agents/"+id, J{"proactive": !pro}, "")}}
		if len(voices) > 0 {
			out = append(out, item{title: "Voice", value: a.S("voice"), do: ask(&form{title: "Voice", yes: "Save", fields: []field{{label: "Voice", value: a.S("voice"), choices: voices}}, send: func(v []string) (next, error) {
				_, err := u.c.patch("agents/"+id, J{"voice": v[0]})
				return next{}, err
			}})})
		}
		return append(out, item{title: "Memory", do: func() (next, error) { return next{page: u.memories("What "+a.S("name")+" remembers", id)}, nil }},
			item{title: "Mail", about: "Mailboxes it can use, and what it does with new mail", do: func() (next, error) { return next{page: u.mailOf(a.S("name"), id)}, nil }},
			item{title: "Vault", about: "Logins, cards and keys it can use without seeing them", do: func() (next, error) { return next{page: u.vault(a.S("name"), id)}, nil }},
			item{title: "Delete", do: sure("Delete "+a.S("name")+"?", "Chats, memory, the vault, its mail, everything it watches and browser sign-ins are deleted too. You cannot undo this.", "Delete", func() (next, error) { return next{back: 2}, u.c.del("agents/" + id) })}), a.S("name") + " · " + a.S("role"), nil
	}}
}
func trusts() [][2]string {
	var l [][2]string
	for _, k := range []string{"ask", "edits", "full"} {
		l = append(l, [2]string{k, trustName(k)})
	}
	return l
}

// Tasks
func rule(r J) string {
	switch r.S("kind") {
	case "once":
		return "Once"
	case "every":
		m := int(r.N("minutes"))
		if m%1440 == 0 {
			return "Every " + count(m/1440, "day", "days")
		}
		if m%60 == 0 {
			return "Every " + count(m/60, "hour", "hours")
		}
		return "Every " + count(m, "minute", "minutes")
	}
	d, _ := r["days"].([]any)
	s := "Every day"
	if len(d) > 0 && len(d) < 7 {
		var n []string
		for _, x := range d {
			f, _ := x.(float64)
			n = append(n, time.Weekday(int(f)).String()[:3])
		}
		s = strings.Join(n, ", ")
	}
	return s + " at " + r.S("time")
}

var often = [][2]string{{"daily", "Every day"}, {"week", "Every weekday"}, {"60", "Every hour"}, {"240", "Every 4 hours"}, {"30", "Every 30 minutes"}}
var hour = regexp.MustCompile(`^([01]?\d|2[0-3]):[0-5]\d$`)

func cleanRule(k, at string) (J, error) {
	if k == "daily" || k == "week" {
		if !hour.MatchString(at) {
			return nil, errors.New("Write the time like 08:30.")
		}
		if len(at) == 4 {
			at = "0" + at
		}
		days := []int{0, 1, 2, 3, 4, 5, 6}
		if k == "week" {
			days = []int{1, 2, 3, 4, 5}
		}
		return J{"kind": "daily", "time": at, "days": days}, nil
	}
	n := 0
	_, _ = fmt.Sscan(k, &n)
	return J{"kind": "every", "minutes": n}, nil
}
func (u *ui) watching() ([]item, string, error) {
	d, err := u.c.get("activity")
	if err != nil {
		return nil, "", err
	}
	var out []item
	if l := d.L("approvals"); len(l) > 0 {
		out = append(out, item{title: "Needs your okay", head: true})
		for _, a := range l {
			out = append(out, item{title: oneLine(a.S("title")), do: func() (next, error) { return next{page: u.okay(a)}, nil }})
		}
	}
	if l := d.L("feed"); len(l) > 0 {
		out = append(out, item{title: "News", head: true})
		for _, f := range l {
			i := item{title: oneLine(f.S("title")), about: oneLine(f.S("body")), value: ago(f.N("created")), more: []key2{{"backspace", "remove", u.send2("DELETE", "feed/"+f.S("id"), nil, "")}}}
			if f.S("threadId") != "" {
				i.do = func() (next, error) { return next{close: true, cmd: u.resume(f.S("threadId"))}, nil }
			}
			if f.B("need") {
				i.more = append(i.more, key2{"ctrl+d", "done", u.send2("POST", "feed/"+f.S("id")+"/done", nil, "Done")})
			}
			out = append(out, i)
		}
		go func() { _, _ = u.c.post("feed/seen", nil) }()
	}
	out = append(out, item{title: "Planned and watching", head: true})
	for _, s := range d.L("schedules") {
		v := rule(s.O("rule"))
		if !s.B("enabled") {
			v = "Paused"
		}
		out = append(out, item{title: oneLine(s.S("title")), about: oneLine(s.S("note")), value: v, do: func() (next, error) { return next{page: u.schedule(s.S("id"))}, nil }})
	}
	who := [][2]string{}
	for _, a := range u.me.L("agents") {
		who = append(who, [2]string{a.S("id"), a.S("name")})
	}
	if len(who) > 0 {
		out = append(out, item{title: "New", do: ask(&form{title: "New", yes: "Save", fields: []field{{label: "Kind", choices: [][2]string{{"do", "Do something"}, {"watch", "Watch something"}}}, {label: "Who", choices: who}, {label: "What", multi: true}, {label: "How often", choices: often}, {label: "Time", value: "08:00", hint: "For every day and every weekday"}}, send: func(v []string) (next, error) {
			r, err := cleanRule(v[3], v[4])
			if err != nil {
				return next{}, err
			}
			_, err = u.c.post("schedules", J{"agentId": v[1], "prompt": v[2], "rule": r, "kind": v[0]})
			return next{say: "Saved"}, err
		}})})
	}
	if l := d.L("goals"); len(l) > 0 {
		out = append(out, item{title: "Working on", head: true})
		for _, g := range l {
			out = append(out, item{title: oneLine(g.S("title")), about: oneLine(g.S("note")), value: result(g.S("status")), do: func() (next, error) { return next{close: true, cmd: u.resume(g.S("threadId"))}, nil }, more: []key2{{"ctrl+r", "continue", u.send2("POST", "goals/"+g.S("id")+"/again", nil, "Going on")}}})
		}
	}
	return out, "", nil
}
func (u *ui) okay(a J) *page {
	d := a.O("detail")
	note := d.S("note")
	if s := d.S("code"); s != "" {
		note = strings.TrimSpace(note + "\n\n" + s)
	}
	if x := d.O("diff"); x != nil {
		s, _, _ := changes(x.S("before"), x.S("after"), u.w-6, 20)
		note = strings.TrimSpace(note + "\n\n" + s)
	}
	yes := func(k string) act {
		return func() (next, error) {
			_, err := u.c.post("approvals/"+a.S("id"), J{"answer": k})
			return next{back: 1}, err
		}
	}
	return &page{title: oneLine(a.S("title")), note: note, items: []item{{title: "Yes", do: yes("once")}, {title: "No", do: yes("no")}}}
}
func (u *ui) schedule(id string) *page {
	return &page{title: "Tasks", load: func() ([]item, string, error) {
		d, err := u.c.get("activity")
		for _, s := range d.L("schedules") {
			if s.S("id") != id {
				continue
			}
			on := s.B("enabled")
			r := s.O("rule")
			k, at := "daily", r.S("time")
			if r.S("kind") == "every" {
				k = fmt.Sprintf("%.0f", r.N("minutes"))
			} else if d, _ := r["days"].([]any); len(d) == 5 {
				k = "week"
			}
			if at == "" {
				at = "08:00"
			}
			list := often
			if r.S("kind") == "every" && k != "60" && k != "240" && k != "30" {
				list = append([][2]string{{k, rule(r)}}, often...)
			}
			out := []item{{title: "On", on: &on, do: u.send2("PATCH", "schedules/"+id, J{"enabled": !on}, "")},
				{title: "Run now", do: u.send2("POST", "schedules/"+id+"/run", nil, "Started")},
				{title: "Change", about: oneLine(s.S("prompt")), do: ask(&form{title: s.S("title"), yes: "Save", fields: []field{{label: "Title", value: s.S("title")}, {label: "What", value: s.S("prompt"), multi: true}, {label: "How often", value: k, choices: list}, {label: "Time", value: at}}, send: func(v []string) (next, error) {
					b := J{"title": v[0], "prompt": v[1]}
					if r.S("kind") != "once" || v[2] != "daily" || v[3] != at {
						if v[2] != k || v[3] != at {
							r, err := cleanRule(v[2], v[3])
							if err != nil {
								return next{}, err
							}
							b["rule"] = r
						}
					}
					_, err := u.c.patch("schedules/"+id, b)
					return next{say: "Saved"}, err
				}})},
				{title: "Delete", do: sure("Delete "+s.S("title")+"?", "", "Delete", func() (next, error) { return next{back: 2}, u.c.del("schedules/" + id) })}}
			note := s.S("title") + "\n" + rule(r)
			if on && s.N("next") > 0 {
				note += " · next " + moment(s.N("next"))
			}
			if s.S("outcome") != "" {
				note += "\n\n" + s.S("outcome")
			}
			return out, note, nil
		}
		return nil, "This does not exist any more.", err
	}}
}

// Projects and files
func (u *ui) projects() ([]item, string, error) {
	l, err := u.c.all("projects")
	var out []item
	for _, x := range l {
		id := x.S("id")
		out = append(out, item{title: x.S("name"), value: count(int(x.N("chats")), "chat", "chats"), do: func() (next, error) {
			return next{page: &page{title: x.S("name"), load: func() ([]item, string, error) { return u.project(id) }}}, nil
		}})
	}
	return append(out, item{title: "New project", do: ask(&form{title: "New project", yes: "Create", fields: []field{{label: "Name"}}, send: func(v []string) (next, error) {
		_, err := u.c.post("projects", J{"name": v[0]})
		return next{}, err
	}})}), "", err
}
func (u *ui) project(id string) ([]item, string, error) {
	x, err := u.c.get("projects/" + id)
	if err != nil {
		return nil, "", err
	}
	out := []item{{title: "New chat here", do: func() (next, error) {
		t, err := u.c.post("threads", J{"agentId": u.me.O("plain")["id"], "kind": "chat", "project": id})
		if err != nil {
			return next{}, err
		}
		return next{close: true, cmd: u.resume(t.S("id"))}, nil
	}}, {title: "Name and instructions", about: oneLine(x.S("instructions")), do: ask(&form{title: x.S("name"), yes: "Save", fields: []field{{label: "Name", value: x.S("name")}, {label: "Instructions", value: x.S("instructions"), multi: true, opt: true}}, send: func(v []string) (next, error) {
		_, err := u.c.patch("projects/"+id, J{"name": v[0], "instructions": v[1]})
		return next{say: "Saved"}, err
	}})}, {title: "Chats", head: true}}
	for _, t := range x.L("threads") {
		out = append(out, u.threadItem(t))
	}
	out = append(out, item{title: "Files", head: true})
	for _, f := range x.L("files") {
		out = append(out, u.fileItem(f))
	}
	return append(out, item{head: true}, item{title: "Delete project", do: sure("Delete "+x.S("name")+"?", "The chats stay.", "Delete", func() (next, error) { return next{back: 2}, u.c.del("projects/" + id) })}), "", nil
}
func (u *ui) fileItem(f J) item {
	return item{title: f.S("name"), about: size(f.N("size")), value: ago(f.N("created")), do: func() (next, error) {
		to := free(filepath.Join(cwd(), filepath.Base(f.S("name"))))
		return next{say: "Saved as " + tilde(to)}, u.c.download("files/"+f.S("id"), to)
	}, more: []key2{{"backspace", "delete", sure("Delete "+f.S("name")+"?", "", "Delete", u.send2("DELETE", "files/"+f.S("id"), nil, "Deleted"))}}}
}
func free(p string) string {
	e := filepath.Ext(p)
	for i := 2; exists(p); i++ {
		b := strings.TrimSuffix(p, e)
		if i > 2 {
			b = strings.TrimSuffix(b, fmt.Sprintf("-%d", i-1))
		}
		p = fmt.Sprintf("%s-%d%s", b, i, e)
	}
	return p
}
func size(n float64) string {
	for _, s := range []string{"B", "KB", "MB"} {
		if n < 1000 {
			return fmt.Sprintf("%.0f %s", n, s)
		}
		n /= 1000
	}
	return fmt.Sprintf("%.1f GB", n)
}
func (u *ui) fileList() ([]item, string, error) {
	l, err := u.c.all("files")
	var out []item
	for _, f := range l {
		out = append(out, u.fileItem(f))
	}
	return out, empty(l, "No files yet."), err
}

// API
func (u *ui) keys() ([]item, string, error) {
	l, err := u.c.all("keys")
	var out []item
	for _, k := range l {
		v := "Never used"
		if k.N("used") > 0 {
			v = "Used " + ago(k.N("used"))
		}
		out = append(out, item{title: k.S("name"), about: k.S("prefix") + "…", value: v, more: []key2{{"backspace", "delete", sure("Delete "+k.S("name")+"?", "Programs that use this key stop working.", "Delete", u.send2("DELETE", "keys/"+k.S("id"), nil, "Deleted"))}}})
	}
	return append(out, item{title: "New key", do: ask(&form{title: "New key", yes: "Create", fields: []field{{label: "Name"}}, send: func(v []string) (next, error) {
		k, err := u.c.post("keys", J{"name": v[0]})
		if err != nil {
			return next{}, err
		}
		return next{page: &page{title: v[0], note: "Copy it now. You see this key only once.\n\n" + k.S("key"), items: []item{{title: "Copy", do: copyIt(k.S("key"))}, {title: "Done", do: func() (next, error) { return next{back: 1}, nil }}}}}, nil
	}})}), "", err
}
func (u *ui) usage() ([]item, string, error) {
	d, err := u.c.get("usage?days=30")
	if err != nil {
		return nil, "", err
	}
	var out []item
	for _, m := range d.L("models") {
		v := fmt.Sprintf("%.0f in, %.0f out", m.N("input"), m.N("output"))
		if m.N("cost") > 0 {
			v += fmt.Sprintf(" · $%.2f", m.N("cost"))
		}
		out = append(out, item{title: m.S("model"), about: count(int(m.N("requests")), "request", "requests"), value: v})
	}
	n := 0.0
	for _, x := range d.L("days") {
		n += x.N("requests")
	}
	return out, count(int(n), "request", "requests") + " in 30 days", nil
}

// Conversations
func (u *ui) threadItem(t J) item {
	about := ""
	if t.S("kind") == "code" {
		about = where(t)
	} else if a := agentOf(u.me, t.S("agentId")); !a.B("plain") {
		about = a.S("name")
	}
	if t.B("busy") {
		about = strings.TrimPrefix(about+" · working", " · ")
	}
	id := t.S("id")
	return item{title: nameOf(t, "New "+map[bool]string{true: "session", false: "chat"}[t.S("kind") == "code"]), about: about, value: ago(t.N("updated")), do: func() (next, error) { return next{close: true, cmd: u.resume(id)}, nil },
		more: []key2{{"backspace", "delete", sure("Delete this conversation?", oneLine(t.S("title")), "Delete", func() (next, error) { return next{}, u.c.del("threads/" + id) })}}}
}
func (u *ui) threads(kind string) *page {
	title := "Conversations"
	if kind == "code" {
		title = "Sessions"
	}
	return &page{title: title, note: "Type to search.", load: func() ([]item, string, error) {
		l, err := u.c.all("threads?kind=" + kind)
		var out []item
		for _, t := range l {
			out = append(out, u.threadItem(t))
		}
		return out, empty(l, "Nothing here yet."), err
	}}
}
func openTalk(c *Client, me J, id string) (*Talk, J, error) {
	d, err := c.get("threads/" + url.PathEscape(id))
	if err != nil {
		return nil, nil, err
	}
	t := &Talk{c: c, kind: d.O("thread").S("kind"), thread: d.O("thread"), trust: d.O("thread").S("trust")}
	t.agent = agentOf(me, t.thread.S("agentId"))
	t.cloud, t.repo = t.thread.S("place") == "cloud", t.thread.S("repo")
	return t, d, t.here(nil)
}
func (u *ui) resume(id string) tea.Cmd {
	return func() tea.Msg { t, d, err := openTalk(u.c, u.me, id); return talkMsg{t: t, d: d, err: err} }
}
func (u *ui) with(a J, kind string) tea.Cmd {
	t := &Talk{c: u.c, kind: kind, agent: a, trust: "ask"}
	return func() tea.Msg { err := t.here(nil); return talkMsg{t: t, err: err} }
}

// What you type behind a /
func (u *ui) command(s string) tea.Cmd {
	name, rest, _ := strings.Cut(strings.TrimPrefix(s, "/"), " ")
	rest = strings.TrimSpace(rest)
	t := u.talk
	id := t.thread.S("id")
	open := func(p *page) tea.Cmd { return u.push(p) }
	needs := func() bool {
		if t.thread == nil {
			u.toast("Send a message first.")
		}
		return t.thread == nil
	}
	switch name {
	case "help", "?":
		u.put("note", u.help())
	case "new", "clear":
		n := *t
		n.thread = nil
		if t.thread != nil && t.kind == "code" && t.link == nil && !t.cloud {
			return u.with(t.agent, t.kind)
		}
		return func() tea.Msg { return talkMsg{t: &n} }
	case "resume", "sessions":
		if rest != "" {
			return u.resume(rest)
		}
		k := "all"
		if t.kind == "code" {
			k = "code"
		}
		return open(u.threads(k))
	case "trust", "permissions":
		if t.kind != "code" || t.cloud {
			u.toast("In the sandbox everything is allowed.")
			return nil
		}
		return open(&page{title: "What may happen without asking", items: func() []item {
			var l []item
			for _, m := range modes {
				l = append(l, item{title: m.Name, about: m.About, value: tick(m.ID == u.trust()), do: func() (next, error) { return next{close: true, cmd: u.setTrustLater(m.ID)}, nil }})
			}
			return l
		}()})
	case "think":
		u.think = !u.think
		u.toast("Thinking longer: " + strings.ToLower(onOff(u.think)))
	case "research":
		u.research = !u.research
		u.toast("Research: " + strings.ToLower(onOff(u.research)))
	case "agent":
		if rest != "" {
			a, err := findAgent(u.me, rest)
			if err != nil {
				return func() tea.Msg { return sayMsg{err: err} }
			}
			return u.with(a, "chat")
		}
		return open(u.page("agents"))
	case "rewind":
		if needs() {
			return nil
		}
		if u.busy {
			u.toast("Wait until the answer is there, or press esc to stop it.")
			return nil
		}
		return open(&page{title: "Change an earlier message", note: "What came after it goes away. Files stay as they are.", load: func() ([]item, string, error) {
			d, err := u.c.get("threads/" + id)
			var out []item
			for _, m := range d.L("messages") {
				if m.S("role") == "user" && !m.B("hidden") {
					out = append([]item{{title: oneLine(m.S("content")), value: ago(m.N("created")), do: func() (next, error) {
						return next{close: true, cmd: tea.Batch(func() tea.Msg { return editMsg(m.N("id")) }, func() tea.Msg { return draftMsg(m.S("content")) })}, nil
					}}}, out...)
				}
			}
			return out, "", err
		}})
	case "retry":
		if needs() || u.busy {
			return nil
		}
		gen := u.gen
		u.busy, u.since = true, time.Now()
		return func() tea.Msg {
			if _, err := u.c.post("threads/"+id+"/retry", nil); err != nil {
				return threadMsg{gen: gen, err: err}
			}
			return nil
		}
	case "copy":
		if u.lastText == "" {
			u.toast("There is no answer yet.")
			return nil
		}
		u.toast("Copied")
		return tea.SetClipboard(u.lastText)
	case "attach":
		if rest == "" {
			u.toast("Type the file behind it: /attach photo.jpg")
			return nil
		}
		return attach(u.c, strings.Trim(rest, `'"`))
	case "image":
		if rest == "" {
			u.toast("Type what you want to see: /image a lighthouse at dusk")
			return nil
		}
		u.toast("Drawing. This can take a minute.")
		return func() tea.Msg {
			r, err := u.c.post("images", J{"prompt": rest})
			if err != nil {
				return sayMsg{err: err}
			}
			f := r
			if x := r.O("file"); x != nil {
				f = x
			}
			to := free(filepath.Join(cwd(), strings.TrimSpace(filepath.Base(f.S("name")))))
			if f.S("id") == "" {
				return sayMsg{err: errors.New("There is no picture.")}
			}
			if err := u.c.download("files/"+f.S("id"), to); err != nil {
				return sayMsg{err: err}
			}
			if runtime.GOOS == "darwin" && os.Getenv("SSH_CONNECTION") == "" {
				_ = exec.Command("/usr/bin/open", to).Run()
			}
			return sayMsg{text: "Saved as " + tilde(to)}
		}
	case "search":
		if len([]rune(rest)) < 2 {
			return open(u.threads("all"))
		}
		return open(&page{title: "Found", load: func() ([]item, string, error) {
			l, err := u.c.all("search?q=" + url.QueryEscape(rest))
			var out []item
			for _, x := range l {
				out = append(out, item{title: nameOf(x, "New chat"), about: oneLine(x.S("text")), value: ago(x.N("created")), do: func() (next, error) { return next{close: true, cmd: u.resume(x.S("id"))}, nil }})
			}
			return out, empty(l, "Nothing found."), err
		}})
	case "rename":
		if needs() {
			return nil
		}
		f := &form{title: "Rename", yes: "Save", fields: []field{{label: "Name", value: t.thread.S("title")}}, send: func(v []string) (next, error) {
			x, err := u.c.patch("threads/"+id, J{"title": v[0]})
			if err == nil {
				t.thread["title"] = x["title"]
			}
			return next{close: true}, err
		}}
		f.open()
		return open(&page{title: "Rename", form: f})
	case "pin":
		if needs() {
			return nil
		}
		on := t.thread.N("pinned") == 0 && !t.thread.B("pinned")
		return func() tea.Msg {
			x, err := u.c.patch("threads/"+id, J{"pinned": on})
			if err != nil {
				return sayMsg{err: err}
			}
			t.thread["pinned"] = x["pinned"]
			return sayMsg{text: map[bool]string{true: "Pinned.", false: "Not pinned any more."}[on]}
		}
	case "delete":
		if needs() {
			return nil
		}
		n, _ := sure("Delete this conversation?", oneLine(t.thread.S("title")), "Delete", func() (next, error) {
			x := *t
			x.thread = nil
			return next{close: true, cmd: func() tea.Msg { return talkMsg{t: &x} }}, u.c.del("threads/" + id)
		})()
		return open(n.page)
	case "open":
		if needs() {
			return nil
		}
		return func() tea.Msg {
			l := t.url()
			if err := browse(l); err != nil {
				return sayMsg{err: err}
			}
			return sayMsg{text: dim.Render(l)}
		}
	case "diff":
		if needs() {
			return nil
		}
		return func() tea.Msg {
			d, err := u.c.get("code/" + id + "/diff")
			if err != nil {
				return sayMsg{err: err}
			}
			if strings.TrimSpace(d.S("text")) == "" {
				return sayMsg{text: "Nothing changed."}
			}
			return sayMsg{text: colourDiff(d.S("text"), u.w-4)}
		}
	case "app":
		if needs() {
			return nil
		}
		u.toast("Starting your app…")
		return func() tea.Msg {
			l, err := startApp(u.c, id)
			if err != nil {
				return sayMsg{err: err}
			}
			return sayMsg{text: "Your app: " + l}
		}
	case "cloud":
		if t.kind != "code" {
			return nil
		}
		return open(&page{title: "Work in a sandbox", note: "On the computer that runs Qowdi. Your own folder stays as it is.", load: u.cloudPlaces})
	case "pr":
		if needs() {
			return nil
		}
		u.toast("Opening the pull request…")
		return func() tea.Msg {
			r, err := u.c.post("code/"+id+"/pr", J{})
			if err != nil {
				return sayMsg{err: err}
			}
			return sayMsg{text: "Pull request: " + r.S("pr")}
		}
	case "push":
		if needs() {
			return nil
		}
		f := &form{title: "Put it on GitHub", yes: "Push", fields: []field{{label: "Name"}, {label: "Who can see it", value: "no", choices: [][2]string{{"no", "Only you"}, {"yes", "Everyone"}}}}, send: func(v []string) (next, error) {
			r, err := u.c.post("code/"+id+"/push", J{"name": v[0], "open": v[1] == "yes"})
			return next{close: true, say: "On GitHub: " + r.S("repo")}, err
		}}
		f.open()
		return open(&page{title: "Put it on GitHub", form: f})
	case "update", "login":
		me, arg := self(), []string{name}
		if rest != "" {
			arg = append(arg, rest)
		}
		u.bye = ""
		return tea.ExecProcess(exec.Command(me, arg...), func(err error) tea.Msg {
			if err != nil {
				return nil
			}
			if name == "login" {
				return sayMsg{text: "Close Qowdi and start it again to use the other server."}
			}
			return newsMsg("")
		})
	case "logout":
		n, _ := sure("Sign out on this computer?", "", "Sign out", u.signOut)()
		return open(n.page)
	case "exit", "quit":
		return tea.Quit
	default:
		if p := u.page(name); p != nil && name != "" {
			return open(p)
		}
		u.toast("There is no /" + name + ". Type / to see them all.")
	}
	return nil
}

type editMsg float64

func (u *ui) setTrustLater(k string) tea.Cmd { return func() tea.Msg { return trustMsg(k) } }

type trustMsg string

func (u *ui) cloudPlaces() ([]item, string, error) {
	go2 := func(repo string) act {
		return func() (next, error) {
			t := &Talk{c: u.c, kind: "code", agent: u.me.O("plain"), cloud: true, repo: repo}
			return next{close: true, cmd: func() tea.Msg { return talkMsg{t: t} }}, nil
		}
	}
	out := []item{{title: "New project", do: go2("")}}
	g, err := u.c.get("github")
	if err != nil || g.S("login") == "" {
		return append(out, item{title: "Connect GitHub", about: "To work on your repositories", do: func() (next, error) { return next{page: u.page("github")}, nil }}), "", nil
	}
	repos, _ := g["repos"].([]any)
	for _, r := range repos {
		n, ok := r.(string)
		if m, is := r.(map[string]any); is {
			n, ok = J(m).S("name"), true
			if f := J(m).S("full"); f != "" {
				n = f
			}
		}
		if ok && n != "" {
			out = append(out, item{title: n, do: go2(n)})
		}
	}
	return out, "", nil
}
func startApp(c *Client, id string) (string, error) {
	path := "code/" + id + "/app"
	a, err := c.get(path)
	if err != nil {
		return "", err
	}
	if s := a.S("state"); s != "running" && s != "starting" {
		if a.S("command") == "" && a.S("page") == "" {
			return "", errors.New("There is no app to start yet. Ask your agent to make one.")
		}
		if a, err = c.post(path, J{}); err != nil {
			return "", err
		}
	}
	for range 120 {
		switch a.S("state") {
		case "running":
			_ = browse(a.S("url"))
			return a.S("url"), nil
		case "failed", "stopped":
			return "", errors.New(strings.TrimSpace("Your app did not start. " + a.S("why")))
		}
		time.Sleep(time.Second)
		if a, err = c.get(path); err != nil {
			return "", err
		}
	}
	return "", errors.New("Your app is taking too long to start.")
}
func (u *ui) help() string {
	keys := [][2]string{{"enter", "send"}, {"shift+enter", "new line (or \\ and enter)"}, {"esc", "stop"}, {"esc esc", "change an earlier message"}, {"up, down", "earlier messages"}, {"shift+tab", "what may happen without asking"}, {"ctrl+v", "add the picture you copied"}, {"ctrl+o", "the whole last result"}, {"ctrl+g", "write in your own editor"}, {"ctrl+c twice", "close"}, {"", ""}, {"/", "commands"}, {"@", "a file"}, {"$", "a skill"}, {"!", "run a command yourself"}}
	var b strings.Builder
	for _, k := range keys {
		b.WriteString("  " + bold.Render(pad(k[0], 14)) + dim.Render(k[1]) + "\n")
	}
	b.WriteString("\n")
	for _, c := range commands {
		if !c.code || u.talk.kind == "code" {
			b.WriteString("  " + bold.Render(pad("/"+c.name, 14)) + dim.Render(fit(c.about, u.w-18)) + "\n")
		}
	}
	return strings.TrimRight(b.String(), "\n")
}
