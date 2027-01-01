package main

// What is newer, and getting it
import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"time"
)

var version = "dev"

type news struct {
	restart bool
	binary  string // the fingerprint of the newer terminal app
}

func platform() string { return runtime.GOOS + "-" + runtime.GOARCH }
func self() string {
	p, err := os.Executable()
	if err != nil {
		return ""
	}
	return real(p)
}
func fingerprint(path string) string {
	f, err := os.Open(path)
	if err != nil {
		return ""
	}
	defer f.Close()
	h := sha256.New()
	if _, err := io.Copy(h, f); err != nil {
		return ""
	}
	return hex.EncodeToString(h.Sum(nil))
}

// A program you built yourself is yours: only what came from a release or a server is replaced.
func (c *Client) newer() news {
	d, err := c.get("updates?platform=" + platform())
	if err != nil {
		return news{}
	}
	n := news{restart: d.B("restart")}
	if h := d.S("terminal"); h != "" && version != "dev" && h != fingerprint(self()) {
		n.binary = h
	}
	return n
}
func (n news) text() string {
	if n.restart || n.binary != "" {
		return "Update ready: /update"
	}
	return ""
}
func (c *Client) update(yes bool) error {
	n := c.newer()
	if n.restart {
		w, _ := c.get("restart")
		if k := int(w.N("working")); k > 0 && !yes {
			a, err := line(fmt.Sprintf("Qowdi is working on %s. Restart anyway? [y/N] ", count(k, "answer", "answers")))
			if err != nil || !yesTo(a) {
				return errors.New("Nothing was changed.")
			}
		}
		d, err := c.get("updates")
		if err != nil {
			return err
		}
		was := d.S("running")
		if _, err := c.post("restart", nil); err != nil {
			return err
		}
		fmt.Println("Restarting Qowdi…")
		back := false
		for range 90 {
			time.Sleep(time.Second)
			if d, err := c.get("updates"); err == nil && d.S("running") != was {
				back = true
				break
			}
		}
		if !back {
			return errors.New("Qowdi did not come back yet. Look at the computer it runs on.")
		}
		n = c.newer()
	}
	if n.binary != "" {
		if err := c.replace(n.binary); err != nil {
			return err
		}
	}
	fmt.Println("You have the newest version.")
	return nil
}
func (c *Client) replace(want string) error {
	me := self()
	tmp := filepath.Join(filepath.Dir(me), fmt.Sprintf(".qowdi-%d", os.Getpid()))
	defer os.Remove(tmp)
	if err := c.download("downloads/terminal?platform="+platform(), tmp); err != nil {
		if os.IsPermission(err) {
			return fmt.Errorf("You may not change %s.", tilde(me))
		}
		return err
	}
	if fingerprint(tmp) != want {
		return errors.New("The download is not complete. Try again.")
	}
	if err := os.Chmod(tmp, 0o755); err != nil {
		return err
	}
	return os.Rename(tmp, me)
}
