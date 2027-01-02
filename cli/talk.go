package main

// One conversation: with whom, in which folder, and how to start it
import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

type Talk struct {
	c      *Client
	kind   string // chat or code
	agent  J
	thread J // nothing until the first message
	link   *Link
	trust  string
	cloud  bool
	repo   string
	base   string
	with   string // who does the work, when it is not what Settings say
}

var origins = map[string]string{"terminal": "Terminal", "mac": "Mac app", "web": "Web", "iphone": "iPhone", "phone": "Phone", "api": "API"}

func where(t J) string {
	s := ""
	switch t.S("place") {
	case "device":
		s = t.S("device") + " · " + t.S("folder")
		if !t.B("online") {
			s += " · offline"
		}
	case "cloud":
		s = "Server · " + t.S("host") + " · New project"
		if t.S("repo") != "" {
			s = "Server · " + t.S("host") + " · " + t.S("repo") + " · " + t.S("branch")
		}
	default:
		s = t.S("host") + " · " + t.S("folder")
	}
	return s
}
func nameOf(t J, or string) string {
	if s := t.S("title"); s != "" {
		return s
	}
	return or
}
func tilde(p string) string {
	h, _ := os.UserHomeDir()
	if under(h, p) {
		return "~" + strings.TrimPrefix(p, h)
	}
	return p
}
func cwd() string { d, _ := os.Getwd(); return d }

// Is this a folder to code in, or just where the terminal happened to open?
func isProject() bool {
	d, err := projectFolder(cwd())
	if err != nil {
		return false
	}
	h, _ := os.UserHomeDir()
	for _, p := range []string{"Desktop", "Documents", "Downloads"} {
		if d == real(filepath.Join(h, p)) {
			return false
		}
	}
	return under(real(h), d) || strings.HasPrefix(d, "/Volumes/") || strings.HasPrefix(d, "/private/tmp/") || strings.HasPrefix(d, "/srv/") || strings.HasPrefix(d, "/opt/") || exists(filepath.Join(d, ".git"))
}
func exists(p string) bool { _, err := os.Stat(p); return err == nil }

func findAgent(me J, name string) (J, error) {
	if name == "" {
		return me.O("plain"), nil
	}
	var names []string
	for _, a := range me.L("agents") {
		if strings.EqualFold(a.S("name"), name) {
			return a, nil
		}
		names = append(names, a.S("name"))
	}
	if names == nil {
		return nil, errors.New("You have no agents yet.")
	}
	return nil, errors.New("No agent has that name. You have: " + strings.Join(names, ", "))
}
func agentOf(me J, id string) J {
	for _, a := range me.L("agents") {
		if a.S("id") == id {
			return a
		}
	}
	return me.O("plain")
}

// here opens the folder of this computer when the conversation needs it
func (t *Talk) here(state func(bool)) error {
	if t.kind != "code" || t.cloud {
		return nil
	}
	dir := cwd()
	if t.thread != nil {
		if !fromHere(t.thread) {
			return nil
		}
		dir = t.thread.S("cwd")
	}
	l, err := lend(t.c, dir, state)
	t.link = l
	if err == nil && t.thread != nil {
		t.thread, err = moved(t.c, t.thread)
	}
	return err
}

// fromHere says whether a session was made on this computer, also when the computer got a new id since, for example after a new installation
func fromHere(t J) bool {
	if t.S("place") != "device" {
		return false
	}
	name := hostname()
	if len(name) > 6 && strings.EqualFold(name[len(name)-6:], ".local") {
		name = name[:len(name)-6]
	}
	return t.S("deviceId") == deviceID() || !t.B("online") && t.S("device") == strings.ReplaceAll(name, "-", " ")
}

// moved tells the server the new id of this computer, once its folder is open
func moved(c *Client, t J) (J, error) {
	if t.S("deviceId") == deviceID() {
		return t, nil
	}
	return c.post("threads/"+t.S("id")+"/computer", J{"deviceId": deviceID()})
}
func (t *Talk) close() {
	if t != nil && t.link != nil {
		t.link.Close()
	}
}

// start makes the conversation on the server
func (t *Talk) start() (J, error) {
	b := J{"agentId": t.agent["id"], "kind": t.kind}
	if t.cloud {
		b["cloud"], b["repo"], b["base"] = true, t.repo, t.base
	} else if t.link != nil {
		b["deviceId"], b["cwd"], b["trust"] = t.link.id, t.link.folder, t.trust
	}
	if t.with != "" && t.kind == "code" {
		b["provider"] = t.with
	}
	return t.c.post("threads", b)
}
func (t *Talk) place() string {
	switch {
	case t.thread != nil && t.kind == "code":
		if t.link != nil {
			return tilde(t.link.folder)
		}
		return where(t.thread)
	case t.cloud && t.repo != "":
		return "Server · " + t.repo
	case t.cloud:
		return "Server · New project"
	case t.link != nil:
		return tilde(t.link.folder)
	}
	return ""
}
func (t *Talk) url() string {
	kind := "chat"
	if t.kind == "code" {
		kind = "code"
	}
	base := t.c.URL
	if d, err := t.c.get("devices"); err == nil {
		if l := d.L("links"); d.B("on") && len(l) > 0 {
			base = strings.TrimRight(l[0].S("url"), "/")
		}
		if h, _ := d["hosts"].([]any); len(h) > 0 {
			if s, ok := h[0].(string); ok {
				base = strings.TrimRight(s, "/")
			}
		}
	}
	return fmt.Sprintf("%s/%s/%s", base, kind, t.thread.S("id"))
}
func trustName(k string) string {
	switch k {
	case "edits":
		return "Edit freely"
	case "full":
		return "Full access"
	}
	return "Ask first"
}
