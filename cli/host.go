package main

// Your own server: put it on this computer, keep it new, and pass on what only the server itself can do.
import (
	"archive/tar"
	"compress/gzip"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"strings"
	"syscall"
	"time"

	tea "charm.land/bubbletea/v2"
)

const localURL = "http://localhost:4747"

// The server runs on a Node.js of its own, so nothing has to be installed first and nothing you have is changed.
const nodeVersion = "v26.15.1"

var nodeSums = map[string]string{
	"darwin-arm64": "61736b6519adcc3142aba5a7cffe0763cd750f96b58a27ea4c95f109d9fe6515",
	"darwin-amd64": "e03baed9ebdf74d98987bff133984d3546458ace517fe6669c6e995ff0c61a32",
	"linux-arm64":  "445cbe20f8dd106dabd470c81bcb0f7758684dac81dc2b68dffcb8af6de927b5",
	"linux-amd64":  "1866b4e5a0116e006cdffd40c32980429760613406df18fa5e8900efd0a662cd",
}

// What the server's own program does. Everything else talks to a server, here or anywhere.
var onServer = []string{"up", "setup", "doctor", "service", "password", "alias", "restore"}

func current() string { return filepath.Join(home(), "app", "current") }
func privateNode() string {
	return filepath.Join(home(), "tools", "node-"+nodeVersion, "bin", "node")
}

// theServer gives the command that starts the server's program on this computer.
func theServer() ([]string, error) {
	node := privateNode()
	if !exists(node) {
		node, _ = exec.LookPath("node")
	}
	for _, d := range []string{os.Getenv("QOWDI_APP"), current()} {
		if f := filepath.Join(d, "bin", "qowdi.js"); d != "" && node != "" && exists(f) {
			return []string{node, f}, nil
		}
	}
	if runtime.GOOS == "darwin" && os.Getenv("QOWDI_HOME") == "" { // started from its source
		h, _ := os.UserHomeDir()
		b, err := exec.Command("/usr/bin/plutil", "-extract", "ProgramArguments", "json", "-o", "-", filepath.Join(h, "Library", "LaunchAgents", "nl.emplex.qowdi.plist")).Output()
		var a []string
		if err == nil && json.Unmarshal(b, &a) == nil && len(a) > 1 && exists(a[0]) && exists(a[1]) {
			return a[:2], nil
		}
	}
	return nil, errors.New("The Qowdi server is not installed on this computer. Install it with: qowdi host")
}
func server(a []string) error {
	s, err := theServer()
	if err != nil {
		return err
	}
	c := exec.Command(s[0], append(s[1:], a...)...)
	c.Stdin, c.Stdout, c.Stderr = os.Stdin, os.Stdout, os.Stderr
	sig := make(chan os.Signal, 1)
	signal.Notify(sig, os.Interrupt, syscall.SIGTERM)
	defer signal.Stop(sig)
	if err := c.Start(); err != nil {
		return err
	}
	go func() {
		for s := range sig {
			if s != os.Interrupt { // ctrl+c reaches it by itself
				_ = c.Process.Signal(s)
			}
		}
	}()
	err = c.Wait()
	var x *exec.ExitError
	if errors.As(err, &x) {
		return quiet{err}
	}
	return err
}

type release struct {
	Version string `json:"version"`
	Files   map[string]struct {
		Sha256 string `json:"sha256"`
		Size   int64  `json:"size"`
	} `json:"files"`
}

func releases() string {
	if u := os.Getenv("QOWDI_RELEASES"); homeURL.MatchString(u) { // for tests on this computer
		return strings.TrimRight(u, "/")
	}
	return "https://qowdi.emplex.nl/releases"
}

var internet = &http.Client{Transport: &http.Transport{Proxy: http.ProxyFromEnvironment, DialContext: (&net.Dialer{Timeout: 15 * time.Second}).DialContext, TLSHandshakeTimeout: 15 * time.Second, ResponseHeaderTimeout: 30 * time.Second}}

func open(ctx context.Context, url string) (*http.Response, error) {
	r, err := http.NewRequestWithContext(ctx, "GET", url, nil)
	if err != nil {
		return nil, err
	}
	r.Header.Set("User-Agent", "qowdi")
	res, err := internet.Do(r)
	if err != nil {
		if ctx.Err() != nil {
			return nil, errors.New("Stopped.")
		}
		return nil, errors.New("The download could not start. Check your internet connection.")
	}
	if res.StatusCode != 200 {
		res.Body.Close()
		return nil, fmt.Errorf("The download answered with %d. Try again later.", res.StatusCode)
	}
	return res, nil
}
func latest(ctx context.Context) (*release, error) {
	res, err := open(ctx, releases()+"/release.json")
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	var r release
	if json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(&r) != nil || !regexp.MustCompile(`^\d+\.\d+\.\d+$`).MatchString(r.Version) {
		return nil, errors.New("The newest version could not be read. Try again later.")
	}
	return &r, nil
}

// One line on the screen that fills up and then stays with a check mark
type step struct {
	name string
	at   time.Time
}

func begun(name string) *step {
	s := &step{name: name}
	s.to(0, 0)
	return s
}
func (s *step) to(have, all int64) {
	if !outTTY || time.Since(s.at) < 80*time.Millisecond {
		return
	}
	s.at = time.Now()
	n := ""
	if all > 0 {
		k := int(have * 24 / all)
		n = "  " + strings.Repeat("━", k) + dim.Render(strings.Repeat("━", 24-k)) + fmt.Sprintf(" %3d%%", have*100/all)
	}
	show("\r\x1b[K  %s %s%s", face(int(s.at.UnixMilli()/140)), s.name, n)
}
func (s *step) done(err error) error {
	if outTTY {
		fmt.Print("\r\x1b[K")
	}
	if err == nil {
		show("  %s %s\n", green.Render("✓"), s.name)
	} else {
		show("  %s %s\n", red.Render("✗"), s.name)
	}
	return err
}

// fetch saves a file and only keeps it when it is exactly the expected one.
func fetch(ctx context.Context, url, to, sum string, s *step) error {
	res, err := open(ctx, url)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	f, err := os.OpenFile(to, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o600)
	if err != nil {
		return err
	}
	have, buf := int64(0), make([]byte, 256<<10)
	for {
		n, e := res.Body.Read(buf)
		if n > 0 {
			if _, err := f.Write(buf[:n]); err != nil {
				f.Close()
				return err
			}
			have += int64(n)
			s.to(have, res.ContentLength)
		}
		if e == io.EOF {
			break
		}
		if e != nil {
			f.Close()
			if ctx.Err() != nil {
				return errors.New("Stopped.")
			}
			return errors.New("The download was cut off. Run this again.")
		}
	}
	if err := f.Close(); err != nil {
		return err
	}
	if fingerprint(to) != sum {
		_ = os.Remove(to)
		return errors.New("The download is not the expected file, so it was not used. Try again.")
	}
	return nil
}

// unpack leaves out the outer folder, and never writes outside of `to`.
func unpack(file, to string, want func(string) bool) error {
	f, err := os.Open(file)
	if err != nil {
		return err
	}
	defer f.Close()
	z, err := gzip.NewReader(f)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(to, 0o700); err != nil {
		return err
	}
	root, err := os.OpenRoot(to) // the system itself refuses every way out of this folder
	if err != nil {
		return err
	}
	defer root.Close()
	for t := tar.NewReader(z); ; {
		h, err := t.Next()
		if err == io.EOF {
			return nil
		}
		if err != nil {
			return err
		}
		_, name, _ := strings.Cut(strings.TrimPrefix(h.Name, "./"), "/")
		name = strings.TrimRight(name, "/")
		if name == "" || want != nil && !want(name) {
			continue
		}
		if !filepath.IsLocal(name) {
			return errors.New("The download holds a file that does not belong there.")
		}
		if d := filepath.Dir(name); d != "." {
			if err := root.MkdirAll(d, 0o755); err != nil {
				return err
			}
		}
		switch h.Typeflag {
		case tar.TypeDir:
			err = root.MkdirAll(name, 0o755)
		case tar.TypeReg:
			var o *os.File
			if o, err = root.OpenFile(name, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o644|os.FileMode(h.Mode&0o111)); err == nil {
				_, err = io.Copy(o, t)
				err = errors.Join(err, o.Close())
			}
		case tar.TypeSymlink:
			if filepath.IsAbs(h.Linkname) || !filepath.IsLocal(filepath.Join(filepath.Dir(name), h.Linkname)) {
				return errors.New("The download holds a link that does not belong there.")
			}
			err = root.Symlink(h.Linkname, name)
		}
		if err != nil {
			return err
		}
	}
}

// into puts a downloaded archive in its final place in one move, so a stopped install never leaves half a program.
func into(ctx context.Context, url, sum, place string, s *step, want func(string) bool) error {
	if err := os.MkdirAll(filepath.Dir(place), 0o700); err != nil {
		return err
	}
	file, tmp := place+".download", place+".new"
	defer os.Remove(file)
	defer os.RemoveAll(tmp)
	_ = os.RemoveAll(tmp)
	if err := fetch(ctx, url, file, sum, s); err != nil {
		return err
	}
	if err := unpack(file, tmp, want); err != nil {
		return err
	}
	_ = os.RemoveAll(place)
	return os.Rename(tmp, place)
}
func installNode(ctx context.Context) error {
	if exists(privateNode()) {
		return nil
	}
	arch := strings.Replace(platform(), "amd64", "x64", 1)
	s := begun("Node.js")
	return s.done(into(ctx, "https://nodejs.org/dist/"+nodeVersion+"/node-"+nodeVersion+"-"+arch+".tar.gz", nodeSums[platform()], filepath.Dir(filepath.Dir(privateNode())), s,
		func(n string) bool {
			return n == "LICENSE" || strings.HasPrefix(n, "bin") || strings.HasPrefix(n, "lib")
		}))
}

func hello(address string, wait time.Duration) J {
	c := &Client{URL: address}
	for end := time.Now().Add(wait); ; time.Sleep(400 * time.Millisecond) {
		ctx, stop := context.WithTimeout(context.Background(), 2*time.Second)
		v, err := c.doCtx(ctx, "GET", "hello", nil)
		stop()
		if m, _ := v.(map[string]any); err == nil && J(m).S("name") == "qowdi" {
			return J(m)
		}
		if time.Now().After(end) {
			return nil
		}
	}
}

// Where the server on this computer answers. Its port can be changed in config.json.
func here() string {
	var d struct{ Port int }
	if b, err := os.ReadFile(filepath.Join(home(), "config.json")); err == nil && json.Unmarshal(b, &d) == nil && d.Port > 0 {
		return fmt.Sprintf("http://localhost:%d", d.Port)
	}
	return localURL
}

// What is installed now, such as 0.1.0
func installed() string {
	b, err := os.ReadFile(filepath.Join(current(), "package.json"))
	if err != nil {
		return ""
	}
	var d struct{ Version string }
	_ = json.Unmarshal(b, &d)
	return d.Version
}

func host(a []string) error {
	if len(a) > 0 && (a[0] == "add" || a[0] == "preview") {
		return server(append([]string{"host"}, a...))
	}
	if len(a) > 0 && a[0] == "remove" {
		return unhost()
	}
	if len(a) > 0 {
		return errors.New("Use: qowdi host, qowdi host add <name>, qowdi host preview <name>, or: qowdi host remove")
	}
	if nodeSums[platform()] == "" {
		return errors.New("The Qowdi server runs on a Mac or on Linux.")
	}
	if os.Geteuid() == 0 {
		return errors.New("Install Qowdi as yourself, not as root. It lives in your own home folder.")
	}
	was, at := installed(), here()
	running := hello(at, 0)
	if was == "" && running != nil {
		show("Qowdi already runs on this computer.\n\n  %s\n", at)
		return nil
	}
	if was == "" {
		if l, err := net.Listen("tcp", strings.TrimPrefix(strings.Replace(at, "localhost", "127.0.0.1", 1), "http://")); err != nil {
			return fmt.Errorf("Another program already uses %s. Stop it first, or choose another port in %s.", at, tilde(filepath.Join(home(), "config.json")))
		} else {
			l.Close()
		}
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()
	r, err := latest(ctx)
	if err != nil {
		return err
	}
	if r.Version == was && running != nil {
		show("Qowdi %s is the newest version, and it is running.\n\n  %s\n", was, at)
		return nil
	}
	f, ok := r.Files["qowdi-server.tar.gz"]
	if !ok {
		return errors.New("The newest version has no server to download. Try again later.")
	}
	fmt.Println()
	if err := installNode(ctx); err != nil {
		return err
	}
	s, place := begun("Qowdi "+r.Version), filepath.Join(home(), "app", r.Version)
	if r.Version != was || !exists(filepath.Join(place, "bin", "qowdi.js")) {
		err = into(ctx, releases()+"/qowdi-server.tar.gz", f.Sha256, place, s, nil)
	}
	if s.done(err) != nil {
		return err
	}
	tmp := current() + ".new"
	_ = os.Remove(tmp)
	if err := os.Symlink(r.Version, tmp); err != nil {
		return err
	}
	if err := os.Rename(tmp, current()); err != nil {
		return err
	}
	s = begun("Starts by itself when you log in")
	cmd, err := theServer()
	if err != nil {
		return s.done(err)
	}
	if out, err := exec.CommandContext(ctx, cmd[0], cmd[1], "service", "install").CombinedOutput(); err != nil {
		return errors.Join(s.done(errors.New("The server is installed, but it could not be started by itself. Start it with: qowdi up")), errors.New(strings.TrimSpace(string(out))))
	}
	_ = s.done(nil)
	s = begun("Running")
	running = hello(at, 45*time.Second)
	if running == nil {
		return s.done(fmt.Errorf("The server does not answer yet. Look in %s", tilde(filepath.Join(home(), "logs", "server.log"))))
	}
	_ = s.done(nil)
	if running.B("ready") {
		show("\nReady. %s\n", at)
		return nil
	}
	if os.Getenv("SSH_CONNECTION") != "" { // the browser is on another computer than the server
		port := at[strings.LastIndex(at, ":")+1:]
		show("\nFinish in the browser of the computer you are on now. Run this there first:\n\n  ssh -L %s:localhost:%s %s@%s\n\nThen open %s\n", port, port, os.Getenv("USER"), hostname(), bold.Render(at))
		return nil
	}
	show("\nFinish in your browser.\n\n  %s\n", at)
	_ = browse(at)
	return nil
}

// unhost takes the program away and leaves everything you made.
func unhost() error {
	if installed() == "" {
		return errors.New("The server was not installed with: qowdi host")
	}
	a, err := line("Remove the server from this computer? Your chats, files and models stay. [y/N] ")
	if err != nil || !yesTo(a) {
		return errors.New("Nothing was changed.")
	}
	if err := server([]string{"service", "remove"}); err != nil {
		return err
	}
	if err := errors.Join(os.RemoveAll(filepath.Join(home(), "app")), os.RemoveAll(filepath.Dir(filepath.Dir(privateNode())))); err != nil {
		return err
	}
	show("Removed. What you made is still in %s\n", tilde(home()))
	return nil
}

// A short question with a few answers, moved through with the arrows
type picker struct {
	title string
	items [][2]string
	at    int
	done  bool
	left  bool
}

func (c *picker) Init() tea.Cmd { return nil }
func (c *picker) Update(m tea.Msg) (tea.Model, tea.Cmd) {
	k, ok := m.(tea.KeyPressMsg)
	if !ok {
		return c, nil
	}
	switch s := k.String(); s {
	case "up", "k", "shift+tab":
		c.at = (c.at + len(c.items) - 1) % len(c.items)
	case "down", "j", "tab":
		c.at = (c.at + 1) % len(c.items)
	case "enter":
		c.done = true
		return c, tea.Quit
	case "esc", "ctrl+c", "q":
		c.left = true
		return c, tea.Quit
	default:
		if i := slices.Index([]string{"1", "2", "3"}, s); i >= 0 && i < len(c.items) {
			c.at, c.done = i, true
			return c, tea.Quit
		}
	}
	return c, nil
}
func (c *picker) View() tea.View {
	if c.done || c.left {
		return tea.NewView("")
	}
	var b strings.Builder
	b.WriteString(welcome(bold.Render("Welcome to Qowdi"), dim.Render("Your own AI, on your own computer")) + "\n\n " + c.title + "\n\n")
	for i, x := range c.items {
		mark, name := "  ", x[0]
		if i == c.at {
			mark, name = "❯ ", bold.Render(x[0])
		}
		fmt.Fprintf(&b, " %s%d. %s\n      %s\n", mark, i+1, name, dim.Render(x[1]))
	}
	b.WriteString("\n" + dim.Render(" ↑↓ choose   enter go on   esc stop") + "\n")
	return tea.NewView(b.String())
}

// firstTime finds the server on this computer, or asks where yours is.
func firstTime() (*Client, error) {
	at := here()
	h := hello(at, 0)
	if h == nil {
		c := &picker{title: "Where does your server run?", items: [][2]string{{"Host", "Install the server on this computer"}, {"Connect", "Sign in to a server you already have"}}}
		if nodeSums[platform()] != "" {
			if _, err := tea.NewProgram(c).Run(); err != nil {
				return nil, err
			}
			if c.left {
				return nil, quiet{errSignIn}
			}
		} else {
			c.at = 1
		}
		if c.at == 1 {
			a, err := line("Address of your server: ")
			if err != nil {
				return nil, err
			}
			if a == "" {
				return nil, errors.New("Your server shows its address in Settings, Devices.")
			}
			return login(a)
		}
		if err := host(nil); err != nil {
			return nil, err
		}
		if h = hello(at, 0); h == nil || os.Getenv("SSH_CONNECTION") != "" && !h.B("ready") {
			return nil, quiet{errSignIn}
		}
	}
	if !h.B("ready") {
		_ = browse(at)
		aside("\nMake your account in the browser, at %s. This goes on by itself.\n", at)
		for !h.B("ready") {
			time.Sleep(time.Second)
			if n := hello(at, 0); n != nil {
				h = n
			}
		}
	}
	aside("Sign in to %s\n", at)
	return login(at)
}
