package mail

import (
	"bufio"
	"context"
	"crypto/tls"
	"encoding/base64"
	"io"
	"mime"
	"net"
	"net/http"
	"net/http/httptest"
	netmail "net/mail"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"
)

const thaiBody = "ตั้งรหัสผ่านใหม่:\nhttps://agriscan.example.test/reset-password#token=ABCDEFGHIJKLMNOPQRSTUVWXYZ\n"

// server is an SMTP server for one connection; it answers refuse[command] in place of its normal reply.
type server struct {
	greeting string
	offers   []string // extensions named in the answer to EHLO
	refuse   map[string]string
	tls      *tls.Config
	implicit bool

	commands []string // every line the client sent, marked when it came over TLS
	message  string
	done     chan struct{}
}

func (s *server) start(t *testing.T) (port int) {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen: %v", err)
	}
	s.done = make(chan struct{})
	go func() {
		defer close(s.done)
		defer func() { _ = ln.Close() }()
		conn, err := ln.Accept()
		if err != nil {
			return
		}
		defer func() { _ = conn.Close() }()
		_ = conn.SetDeadline(time.Now().Add(5 * time.Second))
		s.talk(conn)
	}()
	t.Cleanup(func() { _ = ln.Close(); <-s.done })
	return ln.Addr().(*net.TCPAddr).Port
}

func (s *server) talk(conn net.Conn) {
	encrypted := s.implicit
	if encrypted {
		conn = tls.Server(conn, s.tls)
	}
	in := bufio.NewReader(conn)
	say := func(line string) { _, _ = io.WriteString(conn, line+"\r\n") }
	say(s.greeting)
	for {
		line, err := in.ReadString('\n')
		if err != nil {
			return
		}
		line = strings.TrimSpace(line)
		if encrypted {
			s.commands = append(s.commands, "tls "+line)
		} else {
			s.commands = append(s.commands, line)
		}
		verb, _, _ := strings.Cut(line, " ")
		if reply, ok := s.refuse[verb]; ok {
			say(reply)
			continue
		}
		switch verb {
		case "EHLO":
			say("250-mail.lab.test")
			for _, extension := range s.offers {
				say("250-" + extension)
			}
			say("250 OK")
		case "STARTTLS":
			say("220 go ahead")
			conn, encrypted = tls.Server(conn, s.tls), true
			in = bufio.NewReader(conn)
		case "AUTH":
			say("235 welcome")
		case "DATA":
			say("354 send it")
			s.message = readMessage(in)
			if reply, ok := s.refuse["."]; ok {
				say(reply)
				continue
			}
			say("250 queued")
		case "QUIT":
			say("221 bye")
			return
		default:
			say("250 OK")
		}
	}
}

func readMessage(in *bufio.Reader) string {
	var b strings.Builder
	for {
		line, err := in.ReadString('\n')
		if err != nil || line == ".\r\n" {
			return b.String()
		}
		b.WriteString(line)
	}
}

// certificate returns the two ends of a TLS connection to 127.0.0.1.
func certificate(t *testing.T) (serverSide, clientSide *tls.Config) {
	t.Helper()
	srv := httptest.NewTLSServer(nil)
	defer srv.Close()
	client := srv.Client().Transport.(*http.Transport).TLSClientConfig.Clone()
	client.ServerName = "127.0.0.1"
	return &tls.Config{Certificates: srv.TLS.Certificates, MinVersion: tls.VersionTLS12}, client
}

func sender(port int, username string) *SMTP {
	return NewSMTP(Config{Host: "127.0.0.1", Port: port, Username: username, Password: "secret", From: netmail.Address{Name: "AgriScan Pro", Address: "no-reply@lab.test"}})
}

func TestSendMessage(t *testing.T) {
	t.Parallel()
	srv := &server{greeting: "220 ready"}
	s := sender(srv.start(t), "")
	s.now = func() time.Time { return time.Date(2026, 12, 28, 9, 30, 0, 0, time.UTC) }
	if err := s.Send(t.Context(), "somchai@lab.test", "ตั้งรหัสผ่านใหม่", thaiBody); err != nil {
		t.Fatalf("Send: %v", err)
	}
	<-srv.done
	want := []string{"EHLO lab.test", "MAIL FROM:<no-reply@lab.test>", "RCPT TO:<somchai@lab.test>", "DATA", "QUIT"}
	if !slices.Equal(srv.commands, want) {
		t.Fatalf("commands = %q, want %q", srv.commands, want)
	}

	msg, err := netmail.ReadMessage(strings.NewReader(srv.message))
	if err != nil {
		t.Fatalf("parse message: %v", err)
	}
	for name, want := range map[string]string{
		"From": `"AgriScan Pro" <no-reply@lab.test>`, "To": "<somchai@lab.test>", "Date": "Mon, 28 Dec 2026 09:30:00 +0000",
		"Auto-Submitted": "auto-generated", "Mime-Version": "1.0", "Content-Type": "text/plain; charset=utf-8", "Content-Transfer-Encoding": "base64",
	} {
		if got := msg.Header.Get(name); got != want {
			t.Errorf("%s = %q, want %q", name, got, want)
		}
	}
	if id := msg.Header.Get("Message-Id"); !regexp.MustCompile(`^<[A-Z2-7]{26}@lab\.test>$`).MatchString(id) {
		t.Errorf("Message-ID = %q", id)
	}
	if subject, err := new(mime.WordDecoder).DecodeHeader(msg.Header.Get("Subject")); err != nil || subject != "ตั้งรหัสผ่านใหม่" {
		t.Errorf("Subject = %q err=%v", subject, err)
	}
	raw, _ := io.ReadAll(msg.Body)
	lines := strings.Split(strings.TrimSuffix(string(raw), "\r\n"), "\r\n")
	for i, line := range lines {
		if len(line) > 76 || (i < len(lines)-1 && len(line) != 76) || line == "" {
			t.Errorf("line %d has %d characters", i, len(line))
		}
	}
	body, err := base64.StdEncoding.DecodeString(strings.Join(lines, ""))
	if err != nil || string(body) != strings.ReplaceAll(thaiBody, "\n", "\r\n") {
		t.Errorf("body = %q err=%v", body, err)
	}
}

func TestSendEncryptsAndSignsIn(t *testing.T) {
	t.Parallel()
	serverTLS, clientTLS := certificate(t)
	signIn := "tls AUTH PLAIN " + base64.StdEncoding.EncodeToString([]byte("\x00mailer\x00secret"))
	rest := []string{"tls EHLO lab.test", signIn, "tls MAIL FROM:<no-reply@lab.test>", "tls RCPT TO:<a@lab.test>", "tls DATA", "tls QUIT"}
	for name, tc := range map[string]struct {
		implicit bool
		offers   []string
		want     []string
	}{
		"STARTTLS":     {offers: []string{"STARTTLS", "AUTH PLAIN"}, want: append([]string{"EHLO lab.test", "STARTTLS"}, rest...)},
		"implicit TLS": {implicit: true, offers: []string{"AUTH PLAIN"}, want: rest},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			srv := &server{greeting: "220 ready", tls: serverTLS, implicit: tc.implicit, offers: tc.offers}
			s := sender(srv.start(t), "mailer")
			s.tls, s.implicitTLS, s.local = clientTLS, tc.implicit, false
			if err := s.Send(t.Context(), "a@lab.test", "Hi", "Hello"); err != nil {
				t.Fatalf("Send: %v", err)
			}
			<-srv.done
			if !slices.Equal(srv.commands, tc.want) || srv.message == "" {
				t.Fatalf("commands = %q, want %q", srv.commands, tc.want)
			}
		})
	}
}

func TestSendFailures(t *testing.T) {
	t.Parallel()
	serverTLS, _ := certificate(t)
	for name, tc := range map[string]struct {
		srv  server
		away bool // the server is not on this computer
		want string
	}{
		"greeting":              {srv: server{greeting: "554 go away"}, want: "smtp greeting"},
		"hello":                 {srv: server{greeting: "220 ready", refuse: map[string]string{"EHLO": "550 no", "HELO": "550 no"}}, want: "smtp hello"},
		"no TLS":                {srv: server{greeting: "220 ready"}, away: true, want: ErrNoTLS.Error()},
		"untrusted certificate": {srv: server{greeting: "220 ready", offers: []string{"STARTTLS"}, tls: serverTLS}, want: "smtp starttls"},
		"sign-in":               {srv: server{greeting: "220 ready", offers: []string{"AUTH PLAIN"}, refuse: map[string]string{"AUTH": "535 wrong"}}, want: "smtp sign-in"},
		"sender":                {srv: server{greeting: "220 ready", offers: []string{"AUTH PLAIN"}, refuse: map[string]string{"MAIL": "550 no"}}, want: "smtp sender"},
		"recipient":             {srv: server{greeting: "220 ready", offers: []string{"AUTH PLAIN"}, refuse: map[string]string{"RCPT": "550 no"}}, want: "smtp recipient"},
		"data":                  {srv: server{greeting: "220 ready", offers: []string{"AUTH PLAIN"}, refuse: map[string]string{"DATA": "550 no"}}, want: "smtp data"},
		"message":               {srv: server{greeting: "220 ready", offers: []string{"AUTH PLAIN"}, refuse: map[string]string{".": "554 spam"}}, want: "smtp message"},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			s := sender(tc.srv.start(t), "mailer")
			s.local = !tc.away
			err := s.Send(t.Context(), "a@lab.test", "Hi", "Hello")
			if err == nil || !strings.Contains(err.Error(), tc.want) {
				t.Fatalf("err = %v, want %q", err, tc.want)
			}
			<-tc.srv.done
			for _, line := range tc.srv.commands {
				if tc.away && line != "EHLO lab.test" {
					t.Errorf("sent %q without TLS", line)
				}
			}
		})
	}
}

func TestSendEndsWithItsContext(t *testing.T) {
	t.Parallel()
	ln, err := net.Listen("tcp", "127.0.0.1:0") // takes the connection and never says a word
	if err != nil {
		t.Fatalf("listen: %v", err)
	}
	s := sender(ln.Addr().(*net.TCPAddr).Port, "")
	ctx, cancel := context.WithTimeout(t.Context(), 50*time.Millisecond)
	defer cancel()
	started := time.Now()
	if err := s.Send(ctx, "a@lab.test", "Hi", "Hello"); err == nil || time.Since(started) > 5*time.Second {
		t.Fatalf("silent server: err = %v after %v", err, time.Since(started))
	}
	_ = ln.Close()
	if err := s.Send(t.Context(), "a@lab.test", "Hi", "Hello"); err == nil || !strings.Contains(err.Error(), "connect to smtp server") {
		t.Fatalf("closed port: err = %v", err)
	}
}

func TestNewSMTP(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		host            string
		port            int
		implicit, local bool
	}{
		{"smtp.example.test", 465, true, false},
		{"smtp.example.test", 587, false, false},
		{"localhost", 1025, false, true},
		{"127.0.0.1", 1025, false, true},
		{"::1", 1025, false, true},
		{"10.0.0.1", 1025, false, false},
	} {
		s := NewSMTP(Config{Host: tc.host, Port: tc.port})
		if s.implicitTLS != tc.implicit || s.local != tc.local || s.tls.ServerName != tc.host || s.tls.MinVersion != tls.VersionTLS12 {
			t.Errorf("NewSMTP(%s:%d) = implicit %t local %t server %q", tc.host, tc.port, s.implicitTLS, s.local, s.tls.ServerName)
		}
	}
}
