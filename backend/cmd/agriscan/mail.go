package main

import (
	"errors"
	"fmt"
	"net"
	netmail "net/mail"
	"net/url"
	"os"
	"strings"

	"github.com/agriscan-pro/agriscan/backend/internal/auth"
	"github.com/agriscan-pro/agriscan/backend/internal/mail"
)

// passwordResetFromEnv wires password reset by email. SMTP_HOST unset turns it off; set, the rest has to be complete,
// so that a half-made setting stops the start and not the first person who forgot a password.
func passwordResetFromEnv() (auth.Config, error) {
	host := strings.TrimSpace(os.Getenv("SMTP_HOST"))
	if host == "" {
		return auth.Config{}, nil
	}
	port, err := resolveBoundedInt("SMTP_PORT", os.Getenv("SMTP_PORT"), mail.DefaultPort, 1, 65535)
	if err != nil {
		return auth.Config{}, err
	}
	username, password := strings.TrimSpace(os.Getenv("SMTP_USERNAME")), os.Getenv("SMTP_PASSWORD")
	if (username == "") != (password == "") {
		return auth.Config{}, errors.New("SMTP_USERNAME and SMTP_PASSWORD must be set together")
	}
	from, err := netmail.ParseAddress(os.Getenv("MAIL_FROM"))
	if err != nil {
		return auth.Config{}, fmt.Errorf("invalid MAIL_FROM: %w", err)
	}
	if from.Name == "" {
		from.Name = "AgriScan Pro"
	}
	site, err := resolveSiteURL(os.Getenv("SITE_URL"))
	if err != nil {
		return auth.Config{}, err
	}
	sender := mail.NewSMTP(mail.Config{Host: host, Port: port, Username: username, Password: password, From: *from})
	return auth.Config{Mailer: sender, SiteURL: site}, nil
}

// resolveSiteURL wants the address people open: https, or http on this computer, with nothing after the host.
func resolveSiteURL(raw string) (string, error) {
	trimmed := strings.TrimSuffix(strings.TrimSpace(raw), "/")
	u, err := url.Parse(trimmed)
	if err != nil || u.Host == "" || u.Scheme+"://"+u.Host != trimmed || !safeScheme(u) {
		return "", fmt.Errorf("invalid SITE_URL %q: must look like https://agriscan.example.org", trimmed)
	}
	return trimmed, nil
}

func safeScheme(u *url.URL) bool {
	local := u.Hostname() == "localhost" || net.ParseIP(u.Hostname()).IsLoopback()
	return u.Scheme == "https" || (u.Scheme == "http" && local)
}
