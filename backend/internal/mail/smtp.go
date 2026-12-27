// Package mail sends plain-text email through an SMTP server.
package mail

import (
	"context"
	"crypto/rand"
	"crypto/tls"
	"encoding/base64"
	"errors"
	"fmt"
	"mime"
	"net"
	netmail "net/mail"
	"net/smtp"
	"strconv"
	"strings"
	"time"
)

const (
	// DefaultPort is the submission port, where the connection turns to TLS after the greeting.
	DefaultPort = 587
	// implicitTLSPort speaks TLS from the first byte.
	implicitTLSPort = 465

	// base64Line is the longest base64 line that RFC 2045 allows.
	base64Line = 76
)

// ErrNoTLS indicates a server that offers no encryption. Mail to it is refused unless it runs on this computer.
var ErrNoTLS = errors.New("the SMTP server offers no TLS")

// Config names the server and the sender.
type Config struct {
	Host string
	Port int
	// Username is empty for a server that asks for no sign-in.
	Username, Password string
	From               netmail.Address
}

// SMTP sends each message over a connection of its own.
type SMTP struct {
	cfg         Config
	tls         *tls.Config
	implicitTLS bool
	// local servers may take mail without TLS: nothing leaves this computer.
	local bool
	now   func() time.Time
}

// NewSMTP constructs an SMTP sender.
func NewSMTP(cfg Config) *SMTP {
	return &SMTP{
		cfg:         cfg,
		tls:         &tls.Config{ServerName: cfg.Host, MinVersion: tls.VersionTLS12},
		implicitTLS: cfg.Port == implicitTLSPort,
		local:       cfg.Host == "localhost" || net.ParseIP(cfg.Host).IsLoopback(),
		now:         time.Now,
	}
}

// Send delivers one message, and gives up when ctx ends.
func (s *SMTP) Send(ctx context.Context, to, subject, body string) error {
	conn, err := (&net.Dialer{}).DialContext(ctx, "tcp", net.JoinHostPort(s.cfg.Host, strconv.Itoa(s.cfg.Port)))
	if err != nil {
		return fmt.Errorf("connect to smtp server: %w", err)
	}
	// Closing the connection ends whatever the exchange below is waiting for.
	stop := context.AfterFunc(ctx, func() { _ = conn.Close() })
	defer stop()
	defer func() { _ = conn.Close() }()

	c, err := s.open(conn)
	if err != nil {
		return err
	}
	return s.deliver(c, to, s.message(to, subject, body))
}

// open greets the server, turns to TLS and signs in.
func (s *SMTP) open(conn net.Conn) (*smtp.Client, error) {
	if s.implicitTLS {
		conn = tls.Client(conn, s.tls)
	}
	c, err := smtp.NewClient(conn, s.cfg.Host)
	if err != nil {
		return nil, fmt.Errorf("smtp greeting: %w", err)
	}
	if err := c.Hello(domainOf(s.cfg.From.Address)); err != nil {
		return nil, fmt.Errorf("smtp hello: %w", err)
	}
	if !s.implicitTLS {
		if err := s.startTLS(c); err != nil {
			return nil, err
		}
	}
	if s.cfg.Username == "" {
		return c, nil
	}
	if err := c.Auth(smtp.PlainAuth("", s.cfg.Username, s.cfg.Password, s.cfg.Host)); err != nil {
		return nil, fmt.Errorf("smtp sign-in: %w", err)
	}
	return c, nil
}

func (s *SMTP) startTLS(c *smtp.Client) error {
	if offered, _ := c.Extension("STARTTLS"); !offered {
		if s.local {
			return nil
		}
		return ErrNoTLS
	}
	if err := c.StartTLS(s.tls); err != nil {
		return fmt.Errorf("smtp starttls: %w", err)
	}
	return nil
}

func (s *SMTP) deliver(c *smtp.Client, to string, message []byte) error {
	if err := c.Mail(s.cfg.From.Address); err != nil {
		return fmt.Errorf("smtp sender: %w", err)
	}
	if err := c.Rcpt(to); err != nil {
		return fmt.Errorf("smtp recipient: %w", err)
	}
	w, err := c.Data()
	if err != nil {
		return fmt.Errorf("smtp data: %w", err)
	}
	_, _ = w.Write(message) // a write that failed also fails the Close below
	if err := w.Close(); err != nil {
		return fmt.Errorf("smtp message: %w", err)
	}
	_ = c.Quit() // the server has the message already
	return nil
}

// message builds the headers and a base64 body, which keeps Thai text and long links whole on every server.
func (s *SMTP) message(to, subject, body string) []byte {
	var b strings.Builder
	for _, h := range [...][2]string{
		{"From", s.cfg.From.String()},
		{"To", (&netmail.Address{Address: to}).String()},
		{"Subject", mime.BEncoding.Encode("utf-8", subject)},
		{"Date", s.now().Format(time.RFC1123Z)},
		{"Message-ID", "<" + rand.Text() + "@" + domainOf(s.cfg.From.Address) + ">"},
		{"Auto-Submitted", "auto-generated"},
		{"MIME-Version", "1.0"},
		{"Content-Type", "text/plain; charset=utf-8"},
		{"Content-Transfer-Encoding", "base64"},
	} {
		b.WriteString(h[0] + ": " + h[1] + "\r\n")
	}
	b.WriteString("\r\n")
	encoded := base64.StdEncoding.EncodeToString([]byte(strings.ReplaceAll(body, "\n", "\r\n")))
	for len(encoded) > base64Line {
		b.WriteString(encoded[:base64Line] + "\r\n")
		encoded = encoded[base64Line:]
	}
	b.WriteString(encoded + "\r\n")
	return []byte(b.String())
}

func domainOf(address string) string {
	return address[strings.LastIndexByte(address, '@')+1:]
}
