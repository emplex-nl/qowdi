package main

import "fmt"

// Coding tasks that start by themselves, on the server
var triggers = [][2]string{{"push", "A push"}, {"pull", "A new pull request"}, {"issue", "A new issue"}, {"checks", "Failed checks"}, {"release", "A new release"}, {"time", "At set times"}}
var yesNo = [][2]string{{"yes", "Yes"}, {"no", "No"}}

func (u *ui) automations() ([]item, string, error) {
	l, err := u.c.all("automations")
	if err != nil {
		return nil, "", err
	}
	var out []item
	for _, a := range l {
		v := a.S("when")
		if !a.B("enabled") {
			v = "Paused"
		}
		if a.B("busy") {
			v = "Running"
		}
		out = append(out, item{title: oneLine(a.S("title")), about: a.S("repo"), value: v, do: func() (next, error) { return next{page: u.automation(a.S("id"))}, nil }})
	}
	return append(out, item{title: "New", do: func() (next, error) {
		f, err := u.automationForm(nil)
		if err != nil {
			return next{}, err
		}
		return ask(f)()
	}}), empty(l, "A coding task that starts by itself, such as a review of every pull request."), nil
}

func (u *ui) automationForm(a J) (*form, error) {
	hub, err := u.c.get("github")
	if err != nil {
		return nil, err
	}
	repo, had := a.S("repo"), false
	var repos [][2]string
	for _, r := range hub.L("repos") {
		repos = append(repos, [2]string{r.S("name"), r.S("name")})
		had = had || r.S("name") == repo
	}
	if repo != "" && !had {
		repos = append([][2]string{{repo, repo}}, repos...)
	}
	if len(repos) == 0 {
		return nil, fmt.Errorf("Connect GitHub first, with /github.")
	}
	if repo == "" {
		repo = repos[0][0]
	}
	t, kind, label, often2, at := a.O("trigger"), "push", "", "daily", "08:00"
	if a != nil {
		kind, label = t.S("kind"), t.S("label")
	}
	list := often
	if r := t.O("rule"); r != nil {
		if r.S("time") != "" {
			at = r.S("time")
		}
		// What these fields cannot show stays as it is, unless another time is picked.
		often2 = "keep"
		list = append([][2]string{{"keep", a.S("when")}}, often...)
	}
	word := func(b bool) string {
		if b {
			return "yes"
		}
		return "no"
	}
	title, yes := "New automation", "Save"
	if a != nil {
		title = a.S("title")
	}
	return &form{title: title, yes: yes, fields: []field{{label: "Name", value: a.S("title")}, {label: "What to do", value: a.S("prompt"), multi: true}, {label: "Repository", value: repo, choices: repos}, {label: "Starts with", value: kind, choices: triggers},
		{label: "Label", value: label, opt: true, hint: "Only for issues. Empty means every issue"}, {label: "How often", value: often2, choices: list, hint: "Only for set times"}, {label: "Time", value: at, hint: "For every day and every weekday"},
		{label: "Open a pull request", value: word(a == nil || a.B("pr")), choices: yesNo}, {label: "Answer on GitHub", value: word(a.B("reply")), choices: yesNo, hint: "For pull requests and issues"}}, send: func(v []string) (next, error) {
		b := J{"title": v[0], "prompt": v[1], "repo": v[2], "pr": v[7] == "yes", "reply": v[8] == "yes"}
		if v[2] != a.S("repo") {
			b["base"] = ""
		}
		x := J{"kind": v[3]}
		switch v[3] {
		case "issue":
			x["label"] = v[4]
		case "time":
			if v[5] == "keep" {
				x["rule"] = t["rule"]
				if r := t.O("rule"); r.S("kind") == "daily" {
					r["time"] = v[6]
				}
			} else {
				r, err := cleanRule(v[5], v[6])
				if err != nil {
					return next{}, err
				}
				x["rule"] = r
			}
		}
		b["trigger"] = x
		var err error
		if a == nil {
			_, err = u.c.post("automations", b)
		} else {
			_, err = u.c.patch("automations/"+a.S("id"), b)
		}
		return next{say: "Saved"}, err
	}}, nil
}

func (u *ui) automation(id string) *page {
	at := "automations/" + id
	return &page{title: "Automation", load: func() ([]item, string, error) {
		a, err := u.c.get(at)
		if err != nil {
			return nil, "", err
		}
		on := a.B("enabled")
		out := []item{{title: "On", on: &on, do: u.send2("PATCH", at, J{"enabled": !on}, "")},
			{title: "Run now", do: u.send2("POST", at+"/run", nil, "Started")},
			{title: "Change", about: oneLine(a.S("prompt")), do: func() (next, error) {
				f, err := u.automationForm(a)
				if err != nil {
					return next{}, err
				}
				return ask(f)()
			}},
			{title: "Delete", do: sure("Delete "+a.S("title")+"?", "Its runs go too. Pull requests on GitHub stay.", "Delete", func() (next, error) { return next{back: 2}, u.c.del(at) })}}
		if l := a.L("runs"); len(l) > 0 {
			out = append(out, item{title: "Runs", head: true})
			for _, r := range l {
				v := ago(r.N("created"))
				if r.B("busy") {
					v = "Running"
				} else if r.S("pr") != "" {
					v = "Pull request · " + v
				} else if r.S("outcome") == "failed" {
					v = "Failed · " + v
				}
				out = append(out, item{title: oneLine(r.S("title")), about: oneLine(r.S("text")), value: v, do: func() (next, error) { return next{close: true, cmd: u.resume(r.S("id"))}, nil }})
			}
		}
		note := a.S("title") + "\n" + a.S("when") + " · " + a.S("repo")
		if on && a.N("next") > 0 {
			note += " · next " + moment(a.N("next"))
		}
		if s := a.S("problem"); s != "" {
			note += "\n\n" + s
		}
		return out, note, nil
	}}
}
