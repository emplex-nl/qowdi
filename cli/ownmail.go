package main

import "fmt"

// A domain whose mail the server itself receives and sends
var sendings = [][2]string{{"direct", "Straight from the server"}, {"relay", "Through another mail server"}, {"none", "Only receive"}}

func (u *ui) ownDomain() *form {
	return &form{title: "A domain on this server", note: "Qowdi receives and sends by itself. Your router has to let mail through.", yes: "Next", fields: []field{{label: "Domain", hint: "example.com"}}, send: func(v []string) (next, error) {
		d, err := u.c.post("mail/domain", J{"domain": v[0]})
		if err != nil {
			return next{}, err
		}
		return next{form: u.ownMail(d, nil)}, nil
	}}
}

// The second step for a new one (d is what was found), or changing the one that is there (x)
func (u *ui) ownMail(d, x J) *form {
	h := x.O("here")
	domain, sub := d.S("domain"), d.S("suggestion")
	if x != nil {
		domain, sub = h.S("main"), x.S("address")
	} else if sub == "" {
		sub = "agents." + domain
	}
	note := "There is no mail on " + domain + " yet."
	where := [][2]string{{"main", "On " + domain}, {"sub", "On a name of their own"}}
	if d.B("mail") {
		note = "Mail on " + domain + " goes to " + d.S("by") + " now. That stays, and so do the addresses you have."
		where = [][2]string{{"sub", "On a name of their own"}, {"both", "Also on " + domain + ", forwarded by " + d.S("by")}}
	}
	if x != nil {
		note = ""
		where = [][2]string{{"no", "Only on " + sub}, {"both", "Also on " + domain + ", forwarded to here"}}
		if sub == domain {
			where = where[:1]
		}
	}
	pick := where[0][0]
	if h.B("forward") {
		pick = "both"
	}
	send := h.S("send")
	if send == "" {
		send = "direct"
	}
	host := ""
	if l, ok := x["smtp"].([]any); ok && len(l) > 0 {
		host, _ = l[0].(string)
	}
	f := []field{{label: "Addresses of your agents", value: pick, choices: where}, {label: "Sending", value: send, choices: sendings}, {label: "Mail server for sending", value: host, opt: true, hint: "Only for “Through another mail server”"}, {label: "User name", value: x.S("smtpUser"), opt: true}, {label: "Password", secret: true, opt: true, hint: had(x, "")}, {label: "Name", value: x.S("name"), opt: true}}
	if x == nil {
		f = append(f, field{label: "Name for your agents", value: sub, hint: "Not used when they get the whole domain"})
	}
	return &form{title: domain, note: note, yes: "Save", fields: f, send: func(v []string) (next, error) {
		b := J{"kind": "domain", "via": "here", "domain": domain, "forward": v[0] == "both", "send": v[1], "name": v[5]}
		if v[1] == "relay" {
			b["smtpHost"], b["smtpUser"], b["smtpPassword"] = v[2], v[3], v[4]
			if l, ok := x["smtp"].([]any); ok && len(l) > 1 && v[2] == host {
				b["smtpPort"] = l[1]
			}
		}
		if x != nil {
			return u.keepBox(b, x, 0)
		}
		b["address"] = v[6]
		if v[0] == "main" {
			b["address"] = domain
		}
		r, err := u.c.post("mailboxes", b)
		if err != nil {
			return next{}, err
		}
		return next{say: "Saved", page: u.records(r)}, nil
	}}
}

// What to set at the DNS of the domain, with what is found there now. Enter copies a value.
func (u *ui) records(x J) *page {
	id := x.S("id")
	words := map[string]string{"ok": "Right", "missing": "Not there yet", "wrong": "Not right", "unknown": "Could not look"}
	return &page{title: "Records for " + x.S("address"), load: func() ([]item, string, error) {
		s, err := u.c.post("mailboxes/"+id+"/check", nil)
		if err != nil {
			return nil, "", err
		}
		var out []item
		for _, r := range s.L("rows") {
			kind, value := r.S("type"), r.S("value")
			if r["priority"] != nil {
				kind += fmt.Sprintf(" %.0f", r.N("priority"))
			}
			about := oneLine(value)
			if r.S("state") != "ok" && r.S("note") != "" {
				about = oneLine(r.S("note")) + " " + about
			}
			out = append(out, item{title: kind + "  " + r.S("name"), about: about, value: words[r.S("state")], do: jump(func() *page {
				return &page{title: r.S("type") + " record", note: value, load: func() ([]item, string, error) {
					return []item{{title: "Copy the value", do: copyIt(value)}, {title: "Copy the name", value: r.S("name"), do: copyIt(r.S("name"))}}, r.S("note"), nil
				}}
			})})
		}
		in := s.O("incoming")
		out = append(out, item{head: true, title: "Incoming"})
		switch in.S("state") {
		case "ok":
			out = append(out, item{title: "Mail comes in", value: "Right"})
		case "wrong":
			out = append(out, item{title: "Mail cannot come in", about: in.S("note")})
			if c := in.S("command"); c != "" {
				out = append(out, item{title: "Copy the command", about: c, do: copyIt(c)})
			}
		default:
			out = append(out, item{title: "Send one mail to " + in.S("address"), about: "Forward port 25 in your router to this computer first", value: "Waiting", do: copyIt(in.S("address"))})
		}
		if s.O("outgoing").S("state") == "wrong" {
			out = append(out, item{title: "Your connection does not let mail out", about: "Choose another mail server for sending"})
		}
		if l := s.L("forwards"); len(l) > 0 {
			out = append(out, item{head: true, title: "Forward at your mail server"})
			for _, f := range l {
				out = append(out, item{title: f.S("from"), about: "to " + f.S("to"), value: f.S("agent"), do: copyIt(f.S("to"))})
			}
		}
		if l := s.L("queue"); len(l) > 0 {
			out = append(out, item{head: true, title: "Not delivered yet"})
			for _, q := range l {
				out = append(out, item{title: q.S("rcpt"), about: oneLine(q.S("error")), value: map[bool]string{true: "Failed", false: "Tries again"}[q.S("status") == "failed"]})
			}
		}
		return out, "The name of your mail server must be “DNS only”: a tunnel and the orange cloud do not carry mail.", nil
	}}
}
