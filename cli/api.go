package main

// Talking to a Qowdi server: who you are, which certificate is trusted, and what happens there.
import (
	"bufio"
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"encoding/json"
	"encoding/pem"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

// J is an answer of the server.
type J map[string]any

func (j J) S(k string) string { s, _ := j[k].(string); return s }
func (j J) B(k string) bool   { b, _ := j[k].(bool); return b }
func (j J) N(k string) float64 {
	n, _ := j[k].(float64)
	return n
}
func (j J) O(k string) J { m, _ := j[k].(map[string]any); return m }
func (j J) L(k string) []J {
	return list(j[k])
}
func list(v any) []J {
	l, _ := v.([]any)
	out := make([]J, 0, len(l))
	for _, x := range l {
		if m, ok := x.(map[string]any); ok {
			out = append(out, m)
		}
	}
	return out
}

func home() string {
	if h := os.Getenv("QOWDI_HOME"); h != "" {
		a, _ := filepath.Abs(h)
		return a
	}
	h, _ := os.UserHomeDir()
	return filepath.Join(h, ".qowdi")
}
func hostname() string {
	if n := os.Getenv("QOWDI_NAME"); n != "" {
		return n
	}
	h, _ := os.Hostname()
	return h
}

type Client struct {
	URL   string `json:"url"`
	Token string `json:"token"`
	web   *http.Client
}

var errSignIn = errors.New("Sign in first: qowdi login")
var errNobody = errors.New("nobody answers")

func cliFile() string { return filepath.Join(home(), "cli.json") }
func pemFile() string { return filepath.Join(home(), "server.pem") }

func loadClient() *Client {
	c := &Client{}
	if b, err := os.ReadFile(cliFile()); err == nil {
		_ = json.Unmarshal(b, c)
	}
	return c
}
func (c *Client) save() error {
	b, _ := json.Marshal(map[string]string{"url": c.URL, "token": c.Token})
	return private(cliFile(), b)
}
func private(path string, b []byte) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return err
	}
	tmp := path + ".new"
	if err := os.WriteFile(tmp, b, 0o600); err != nil {
		return err
	}
	_ = os.Chmod(tmp, 0o600)
	return os.Rename(tmp, path)
}

func pinned() *x509.Certificate {
	b, err := os.ReadFile(pemFile())
	if err != nil {
		return nil
	}
	p, _ := pem.Decode(b)
	if p == nil {
		return nil
	}
	c, _ := x509.ParseCertificate(p.Bytes)
	return c
}

// Publicly valid, or exactly the certificate you said yes to.
func publicly(s tls.ConnectionState) error {
	more := x509.NewCertPool()
	for _, c := range s.PeerCertificates[1:] {
		more.AddCert(c)
	}
	_, err := s.PeerCertificates[0].Verify(x509.VerifyOptions{DNSName: s.ServerName, Intermediates: more})
	return err
}
func trust(host string) *tls.Config {
	return &tls.Config{InsecureSkipVerify: true, MinVersion: tls.VersionTLS12, VerifyConnection: func(s tls.ConnectionState) error {
		if s.ServerName == "" {
			s.ServerName = host
		}
		err := publicly(s)
		if err == nil {
			return nil
		}
		if p := pinned(); p != nil && p.Equal(s.PeerCertificates[0]) && time.Now().Before(p.NotAfter) {
			return nil
		}
		return err
	}}
}
func (c *Client) client() *http.Client {
	if c.web == nil {
		u, _ := url.Parse(c.URL)
		host := ""
		if u != nil {
			host = u.Hostname()
		}
		c.web = &http.Client{Transport: &http.Transport{Proxy: http.ProxyFromEnvironment, TLSClientConfig: trust(host), DialContext: (&net.Dialer{Timeout: 8 * time.Second}).DialContext, TLSHandshakeTimeout: 10 * time.Second, MaxIdleConnsPerHost: 6, IdleConnTimeout: 60 * time.Second}, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	}
	return c.web
}
func (c *Client) head(r *http.Request) {
	r.Header.Set("Authorization", "Bearer "+c.Token)
	r.Header.Set("X-Client", "terminal")
	r.Header.Set("X-Qowdi", "1")
	r.Header.Set("X-Device", url.PathEscape(hostname()))
	r.Header.Set("User-Agent", "Qowdi/"+version)
}
func (c *Client) raw(ctx context.Context, method, path string, body io.Reader, more map[string]string) (*http.Response, error) {
	r, err := http.NewRequestWithContext(ctx, method, c.URL+path, body)
	if err != nil {
		return nil, err
	}
	c.head(r)
	for k, v := range more {
		r.Header.Set(k, v)
	}
	res, err := c.client().Do(r)
	if err != nil {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		var bad *tls.CertificateVerificationError
		var unknown x509.UnknownAuthorityError
		if errors.As(err, &bad) || errors.As(err, &unknown) {
			return nil, fmt.Errorf("The certificate of %s is not the one you trusted. Sign in again with: qowdi login %s", c.URL, c.URL)
		}
		return nil, fmt.Errorf("No Qowdi answers at %s. Is it running there?%w", c.URL, quiet{errNobody})
	}
	return res, nil
}

// quiet carries a cause without showing it
type quiet struct{ error }

func (q quiet) Error() string { return "" }
func (q quiet) Unwrap() error { return q.error }

type apiError struct {
	status int
	text   string
}

func (e apiError) Error() string { return e.text }

func (c *Client) do(method, path string, body any) (any, error) {
	return c.doCtx(context.Background(), method, path, body)
}
func (c *Client) doCtx(ctx context.Context, method, path string, body any) (any, error) {
	var rd io.Reader
	more := map[string]string{}
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			return nil, err
		}
		rd = bytes.NewReader(b)
		more["Content-Type"] = "application/json"
	}
	res, err := c.raw(ctx, method, "/api/"+path, rd, more)
	if err != nil {
		return nil, err
	}
	return answer(res)
}
func answer(res *http.Response) (any, error) {
	defer res.Body.Close()
	b, err := io.ReadAll(res.Body)
	if err != nil {
		return nil, err
	}
	var v any
	_ = json.Unmarshal(b, &v)
	if res.StatusCode >= 300 {
		if res.StatusCode == 401 {
			return nil, errSignIn
		}
		if m, ok := v.(map[string]any); ok {
			if s, ok := m["error"].(string); ok && s != "" {
				return nil, apiError{res.StatusCode, s}
			}
		}
		return nil, apiError{res.StatusCode, fmt.Sprintf("The server answered with %d", res.StatusCode)}
	}
	return v, nil
}
func (c *Client) get(path string) (J, error) {
	v, err := c.do("GET", path, nil)
	m, _ := v.(map[string]any)
	return m, err
}
func (c *Client) all(path string) ([]J, error) { v, err := c.do("GET", path, nil); return list(v), err }
func (c *Client) post(path string, body any) (J, error) {
	if body == nil {
		body = J{}
	}
	v, err := c.do("POST", path, body)
	m, _ := v.(map[string]any)
	return m, err
}
func (c *Client) patch(path string, body any) (J, error) {
	v, err := c.do("PATCH", path, body)
	m, _ := v.(map[string]any)
	return m, err
}
func (c *Client) del(path string) error { _, err := c.do("DELETE", path, nil); return err }

// What you read here is no news in the app any more.
func (c *Client) seen(id string) { _, _ = c.post("threads/"+id+"/seen", nil) }
func (c *Client) upload(name string, b []byte) (J, error) {
	res, err := c.raw(context.Background(), "POST", "/api/files", bytes.NewReader(b), map[string]string{"X-Name": url.PathEscape(name), "Content-Type": "application/octet-stream"})
	if err != nil {
		return nil, err
	}
	v, err := answer(res)
	m, _ := v.(map[string]any)
	return m, err
}
func (c *Client) download(path, to string) error {
	res, err := c.raw(context.Background(), "GET", "/api/"+path, nil, nil)
	if err != nil {
		return err
	}
	if res.StatusCode >= 300 {
		_, err := answer(res)
		return err
	}
	defer res.Body.Close()
	f, err := os.OpenFile(to, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o644)
	if err != nil {
		return err
	}
	if _, err = io.Copy(f, res.Body); err != nil {
		f.Close()
		os.Remove(to)
		return err
	}
	return f.Close()
}

// Everything that happens on your account, as it happens. It keeps trying until the context ends.
// up is called after every connection; n is 0 the first time.
func (c *Client) events(ctx context.Context, up func(n int), hear func(J), down func(error)) {
	for n := 0; ctx.Err() == nil; n++ {
		err := c.listen(ctx, func() { up(n) }, hear)
		if ctx.Err() != nil {
			return
		}
		if down != nil {
			down(err)
		}
		if errors.Is(err, errSignIn) {
			return
		}
		select {
		case <-ctx.Done():
		case <-time.After(min(10*time.Second, time.Duration(n+1)*time.Second)):
		}
	}
}
func (c *Client) listen(ctx context.Context, up func(), hear func(J)) error {
	ctx, stop := context.WithCancel(ctx)
	defer stop()
	res, err := c.raw(ctx, "GET", "/api/events", nil, nil)
	if err != nil {
		return err
	}
	if res.StatusCode != 200 {
		_, err := answer(res)
		if err == nil {
			err = errNobody
		}
		return err
	}
	defer res.Body.Close()
	// The server says something every 20 seconds. Silence means the line is dead, for example after sleep.
	dead := time.AfterFunc(60*time.Second, stop)
	defer dead.Stop()
	up()
	r := bufio.NewReaderSize(res.Body, 1<<16)
	for {
		l, err := r.ReadBytes('\n')
		if err != nil {
			return err
		}
		dead.Reset(60 * time.Second)
		if d, ok := bytes.CutPrefix(l, []byte("data: ")); ok {
			var m map[string]any
			if json.Unmarshal(d, &m) == nil {
				hear(m)
			}
		}
	}
}

var homeURL = regexp.MustCompile(`^http://(localhost|127\.0\.0\.1)(:|$)`)

func cleanURL(s string) (string, error) {
	s = strings.TrimRight(strings.TrimSpace(s), "/")
	if s == "" {
		s = "http://localhost:4747"
	}
	if !regexp.MustCompile(`^https?://`).MatchString(s) {
		if regexp.MustCompile(`^(localhost|127\.0\.0\.1)(:|$)`).MatchString(s) {
			s = "http://" + s
		} else {
			s = "https://" + s
		}
	}
	u, err := url.Parse(s)
	if err != nil || u.Host == "" {
		return "", errors.New("That is not an address.")
	}
	if u.Scheme == "http" && !homeURL.MatchString(s) {
		return "", errors.New("Use https for another computer, so your password is not readable on the network.")
	}
	return u.Scheme + "://" + u.Host, nil
}

// A certificate you have not said yes to yet
type stranger struct {
	cert *x509.Certificate
	new  bool // another one than before
}

func (s *stranger) print() string {
	sum := sha256.Sum256(s.cert.Raw)
	out := make([]string, len(sum))
	for i, b := range sum {
		out[i] = fmt.Sprintf("%02X", b)
	}
	return strings.Join(out, ":")
}
func (s *stranger) accept() error {
	return private(pemFile(), pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: s.cert.Raw}))
}

// meet looks at who answers there. It gives back a certificate when a person has to compare it first.
func meet(address string) (*stranger, error) {
	u, err := url.Parse(address)
	if err != nil {
		return nil, err
	}
	nobody := fmt.Errorf("Nothing answers at %s.", address)
	if u.Scheme == "https" {
		port := u.Port()
		if port == "" {
			port = "443"
		}
		var leaf *x509.Certificate
		cfg := &tls.Config{InsecureSkipVerify: true}
		cfg.VerifyConnection = func(s tls.ConnectionState) error {
			if s.ServerName == "" {
				s.ServerName = u.Hostname()
			}
			if publicly(s) != nil {
				leaf = s.PeerCertificates[0]
			}
			return nil
		}
		if net.ParseIP(u.Hostname()) == nil {
			cfg.ServerName = u.Hostname()
		}
		c, err := tls.DialWithDialer(&net.Dialer{Timeout: 8 * time.Second}, "tcp", net.JoinHostPort(u.Hostname(), port), cfg)
		if err != nil {
			return nil, nobody
		}
		c.Close()
		if leaf != nil {
			if leaf.VerifyHostname(u.Hostname()) != nil {
				hint := ""
				if len(leaf.IPAddresses) > 0 {
					hint = fmt.Sprintf(", such as https://%s:%s", leaf.IPAddresses[0], port)
				} else if len(leaf.DNSNames) > 0 {
					hint = fmt.Sprintf(", such as https://%s:%s", leaf.DNSNames[0], port)
				}
				return nil, fmt.Errorf("Your server does not go by the name %s. Use the address shown in Qowdi, Settings, Devices%s.", u.Hostname(), hint)
			}
			if time.Now().After(leaf.NotAfter) {
				return nil, errors.New("The certificate of this server is not valid any more.")
			}
			old := pinned()
			if old == nil || !old.Equal(leaf) {
				return &stranger{leaf, old != nil}, nil
			}
		}
	}
	c := &Client{URL: address}
	ctx, stop := context.WithTimeout(context.Background(), 8*time.Second)
	defer stop()
	v, err := c.doCtx(ctx, "GET", "hello", nil)
	if err != nil {
		return nil, nobody
	}
	if m, _ := v.(map[string]any); J(m).S("name") != "qowdi" {
		return nil, fmt.Errorf("There is something else at %s, not Qowdi.", address)
	}
	return nil, nil
}
func signIn(address, email, password string) (*Client, error) {
	c := &Client{URL: address}
	b, _ := json.Marshal(J{"email": email, "password": password, "app": true, "label": "Terminal on " + hostname()})
	res, err := c.raw(context.Background(), "POST", "/api/sign-in", bytes.NewReader(b), map[string]string{"Content-Type": "application/json", "Authorization": ""})
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	var d map[string]any
	_ = json.NewDecoder(res.Body).Decode(&d)
	if t := J(d).S("token"); res.StatusCode == 200 && t != "" {
		c.Token = t
		return c, c.save()
	}
	if s := J(d).S("error"); s != "" {
		return nil, errors.New(s)
	}
	return nil, fmt.Errorf("The server answered with %d", res.StatusCode)
}

// One name for this computer, shared by the terminal and the Mac app
func deviceID() string {
	f := filepath.Join(home(), "device")
	if b, err := os.ReadFile(f); err == nil && len(bytes.TrimSpace(b)) > 0 {
		return string(bytes.TrimSpace(b))
	}
	var b [16]byte
	_, _ = rand.Read(b[:])
	b[6] = b[6]&0x0f | 0x40
	b[8] = b[8]&0x3f | 0x80
	id := fmt.Sprintf("%x-%x-%x-%x-%x", b[:4], b[4:6], b[6:8], b[8:10], b[10:])
	_ = private(f, []byte(id))
	return id
}
