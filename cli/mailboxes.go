package main

import (
	"encoding/json"
	"slices"
	"strings"
)

// The ways to add a mailbox, in the order the app shows them
var providers = [][3]string{{"gmail", "Gmail", "https://myaccount.google.com/apppasswords"}, {"icloud", "iCloud", "https://account.apple.com/account/manage"}, {"zoho", "Zoho", "https://accounts.zoho.com/home#security/app_password"}, {"fastmail", "Fastmail", "https://app.fastmail.com/settings/security"}, {"yahoo", "Yahoo", "https://login.yahoo.com/account/security"}, {"other", "Another provider", ""}}

func filled(l ...string) string {
	return strings.Join(slices.DeleteFunc(l, func(s string) bool { return s == "" }), " · ")
}
func jump(p func() *page) act { return func() (next, error) { return next{page: p()}, nil } }

func (u *ui) mailboxes() ([]item, string, error) {
	l, err := u.c.all("mailboxes")
	var out []item
	for _, b := range l {
		id := b.S("id")
		var who []string
		for _, a := range b.L("agents") {
			who = append(who, a.S("agent"))
		}
		about := b.S("problem")
		if about == "" {
			about = filled(b.S("address"), strings.Join(who, ", "))
			if h := b.O("here"); h != nil && !h.B("ready") {
				about = filled(about, "Records to set")
			} else if h != nil && h.N("proven") == 0 {
				about = filled(about, "Waiting for the first mail")
			}
		}
		out = append(out, item{title: b.S("name"), about: about, value: onOff(b.B("enabled")), do: jump(func() *page {
			return &page{title: b.S("name"), load: func() ([]item, string, error) { return u.mailbox(id) }}
		})})
	}
	out = append(out, item{head: true, title: "Add a mailbox"})
	for _, p := range providers {
		out = append(out, item{title: p[1], do: ask(u.mailAccount(p[0], p[1], p[2], nil))})
	}
	return append(out, item{title: "Your own domain", about: "Every agent its own address", do: jump(func() *page {
		return &page{title: "Your own domain", load: func() ([]item, string, error) {
			return []item{{title: "On this server", about: "Qowdi receives and sends by itself", do: ask(u.ownDomain())}, {title: "Through Cloudflare", about: "For a domain that is on Cloudflare", do: ask(u.domain(nil))}}, "", nil
		}}
	})}, item{title: "MCP server", about: "Also for Outlook and Microsoft 365", do: jump(func() *page {
		return &page{title: "Mail from an MCP server", load: func() ([]item, string, error) {
			l, err := u.c.all("connectors")
			var out []item
			for _, x := range l {
				out = append(out, item{title: x.S("name"), do: jump(func() *page { return u.fromMcp(x.S("id"), x.S("name"), nil) })})
			}
			return out, empty(l, "Connect one under MCP first."), err
		}}
	})}), "", err
}

// Sends what was filled in and leaves out what was not
func (u *ui) keepBox(b J, x J, back int) (next, error) {
	var err error
	if x != nil {
		_, err = u.c.patch("mailboxes/"+x.S("id"), b)
	} else {
		_, err = u.c.post("mailboxes", b)
	}
	return next{say: "Saved", back: back}, err
}
func had(x J, hint string) string {
	if x != nil {
		return "Leave empty to keep the one you have"
	}
	return hint
}
func (u *ui) mailAccount(kind, name, at string, x J) *form {
	note := ""
	if at != "" && x == nil {
		note = "Your normal password does not work here. Make an app password at " + at
	}
	keys := []string{"address", "password", "sender", "name"}
	f := []field{{label: "Email address", value: x.S("address")}, {label: "Password", secret: true, opt: x != nil, hint: had(x, "")}, {label: "Sender name", value: x.S("sender"), opt: true, hint: "What others see"}, {label: "Name", value: x.S("name"), opt: true}}
	if kind == "other" {
		host := func(k string) string {
			if l, ok := x[k].([]any); ok && len(l) > 0 {
				s, _ := l[0].(string)
				return s
			}
			return ""
		}
		keys = append(keys, "imapHost", "smtpHost", "user")
		f = append(f, field{label: "Incoming server", value: host("imap"), hint: "imap.example.com"}, field{label: "Outgoing server", value: host("smtp"), opt: true, hint: "smtp.example.com"}, field{label: "User name", value: x.S("user"), opt: true, hint: "Only when it is not the email address"})
	}
	return &form{title: name, note: note, yes: "Save", fields: f, send: func(v []string) (next, error) {
		b := J{"kind": "imap", "provider": kind}
		for i, k := range keys {
			if v[i] != "" || (x != nil && k != "password") {
				b[k] = v[i]
			}
		}
		return u.keepBox(b, x, 0)
	}}
}
func (u *ui) domain(x J) *form {
	return &form{title: "Your own domain", note: "The domain has to be on Cloudflare. To let agents send, add a mail server for it in the app.", yes: "Save", fields: []field{{label: "Domain", value: x.S("address"), hint: "example.com"}, {label: "Name", value: x.S("name"), opt: true}}, send: func(v []string) (next, error) {
		return u.keepBox(J{"kind": "domain", "domain": v[0], "name": v[1]}, x, 0)
	}}
}
func (u *ui) fromMcp(server, name string, x J) *page {
	return &page{title: name, note: "Which tool lists new mail?", load: func() ([]item, string, error) {
		d, err := u.c.get("connectors/" + server + "/mail")
		if err != nil {
			return nil, "", err
		}
		var out []item
		for _, t := range d.L("tools") {
			args, _ := json.Marshal(t["args"])
			if x != nil && t.S("name") == x.S("tool") {
				args, _ = json.Marshal(x["args"])
			}
			row := item{title: t.S("name"), about: oneLine(t.S("about")), do: ask(&form{title: t.S("name"), yes: "Save", fields: []field{{label: "Input for the tool", value: string(args), hint: "JSON"}, {label: "Name", value: x.S("name"), opt: true, hint: name}}, send: func(v []string) (next, error) {
				return u.keepBox(J{"kind": "mcp", "connector": server, "tool": t.S("name"), "args": v[0], "name": v[1]}, x, 2)
			}})}
			if t.S("name") == d.S("tool") {
				row.value = "Most likely"
				out = append([]item{row}, out...)
			} else {
				out = append(out, row)
			}
		}
		return out, "", nil
	}}
}
func (u *ui) mailbox(id string) ([]item, string, error) {
	b, err := u.c.get("mailboxes/" + id)
	if err != nil {
		return nil, "", err
	}
	on := b.B("enabled")
	out := []item{{title: "On", on: &on, do: u.send2("PATCH", "mailboxes/"+id, J{"enabled": !on}, "")}}
	gone := "Your agents can no longer use it. Nothing changes in the mailbox itself."
	switch b.S("kind") {
	case "imap":
		name := b.S("provider")
		for _, p := range providers {
			if p[0] == name {
				name = p[1]
			}
		}
		out = append(out, item{title: "Account", value: b.S("address"), do: ask(u.mailAccount(b.S("provider"), name, "", b))})
	case "domain":
		gone = "The mail your agents got on this domain is deleted too. You cannot undo this."
		if b.O("here") != nil {
			out = append(out, item{title: "Records", do: jump(func() *page { return u.records(b) })}, item{title: "Domain", value: b.S("address"), do: ask(u.ownMail(nil, b))})
			break
		}
		out = append(out, item{title: "Domain", value: b.S("address"), do: ask(u.domain(b))}, item{title: "Cloudflare steps", do: jump(func() *page {
			if b.S("worker") == "" {
				return &page{title: "Cloudflare steps", note: "Mail for a domain can only come in when this server has an address on the internet. Set that up first."}
			}
			return &page{title: "Cloudflare steps", note: "1. Open Workers at dash.cloudflare.com, create one, and put this in it:\n\n" + b.S("worker") + "\n2. Open your domain and switch on Email Routing.\n3. Under Routing rules, let the catch-all address send to that Worker."}
		})})
	case "mcp":
		out = append(out, item{title: "Tool", value: b.S("tool"), do: jump(func() *page { return u.fromMcp(b.S("connector"), b.S("name"), b) })})
	}
	if on && b.S("kind") != "domain" {
		out = append(out, item{title: "Check now", do: u.send2("POST", "mailboxes/"+id+"/check", nil, "Checking")})
	}
	return append(out, item{title: "Delete", do: sure("Delete “"+b.S("name")+"”?", gone, "Delete", func() (next, error) { return next{back: 1}, u.c.del("mailboxes/" + id) })}), filled(b.S("problem")), nil
}

// The mailboxes of one agent
func (u *ui) mailOf(name, id string) *page {
	fill := func(x, box J) *form {
		domain := box.S("kind") == "domain"
		f := []field{{label: "What to do with new mail", multi: true, opt: true, value: x.S("prompt"), hint: "Empty: tell me what matters and leave the rest"}, {label: "Start when mail comes in", value: "yes", choices: [][2]string{{"yes", "Yes"}, {"no", "No, only when I ask"}}}}
		if x != nil && !x.B("watch") {
			f[1].value = "no"
		}
		replies, where := -1, -1
		if box.S("kind") != "mcp" && box.B("sends") {
			replies, f = len(f), append(f, field{label: "Answer without asking", hint: "Only to the person who wrote, when it is certain who that is", value: map[bool]string{true: "yes", false: "no"}[x.B("reply")], choices: [][2]string{{"no", "No"}, {"yes", "Yes"}}})
		}
		if domain {
			hint := strings.ToLower(name) + "@" + box.S("address")
			if h := box.O("here"); h.B("forward") {
				hint += " or @" + h.S("main")
			}
			where, f = len(f), append(f, field{label: "Address", value: x.S("own"), hint: hint})
		} else if box.S("kind") == "imap" {
			where, f = len(f), append(f, field{label: "Only mail to", value: x.S("own"), opt: true, hint: "For when one mailbox has more than one address"})
		}
		return &form{title: box.S("name"), yes: "Save", fields: f, send: func(v []string) (next, error) {
			b := J{"prompt": v[0], "watch": v[1] == "yes"}
			if replies >= 0 {
				b["reply"] = v[replies] == "yes"
			}
			if where >= 0 {
				b["address"] = v[where]
			}
			if x != nil {
				_, err := u.c.patch("mail/"+x.S("id"), b)
				return next{say: "Saved"}, err
			}
			b["mailboxId"] = box.S("id")
			_, err := u.c.post("agents/"+id+"/mail", b)
			return next{say: "Added", back: 1}, err
		}}
	}
	return &page{title: "Mail of " + name, note: "Sending asks you first.", load: func() ([]item, string, error) {
		l, err := u.c.all("agents/" + id + "/mail")
		if err != nil {
			return nil, "", err
		}
		boxes, err := u.c.all("mailboxes")
		var out []item
		taken := map[string]bool{}
		for _, x := range l {
			taken[x.S("mailboxId")] = true
			at := x.S("address")
			if at == "" {
				at = x.S("mailbox")
			}
			box := J{"kind": x.S("kind"), "name": at, "sends": x.B("sends"), "address": x.S("mailbox")}
			out = append(out, item{title: at, about: oneLine(x.S("prompt")), value: map[bool]string{true: "Starts on new mail", false: "When you ask"}[x.B("watch")], do: ask(fill(x, box)), more: []key2{{"backspace", "take away", sure("Take "+at+" away?", name+" no longer sees this mail. The mailbox stays in your settings.", "Take away", u.send2("DELETE", "mail/"+x.S("id"), nil, "Done"))}}})
		}
		return append(out, item{head: true}, item{title: "Add", do: jump(func() *page {
			return &page{title: "Which mailbox?", load: func() ([]item, string, error) {
				var out []item
				for _, b := range boxes {
					if !taken[b.S("id")] {
						out = append(out, item{title: b.S("name"), about: b.S("address"), do: ask(fill(nil, b))})
					}
				}
				return out, "", nil
			}}
		})}), "", err
	}}
}
