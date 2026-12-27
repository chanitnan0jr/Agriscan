package main

import (
	"strings"
	"testing"
)

func TestPasswordResetFromEnv(t *testing.T) {
	good := map[string]string{
		"SMTP_HOST": " smtp.example.test ", "SMTP_PORT": "", "SMTP_USERNAME": "mailer", "SMTP_PASSWORD": "p ss",
		"MAIL_FROM": "no-reply@example.test", "SITE_URL": " https://agriscan.example.test/ ",
	}
	for _, tc := range []struct {
		name string
		set  map[string]string
		want string // part of the error, "" for success
		site string
	}{
		{"complete", nil, "", "https://agriscan.example.test"},
		{"no sign-in and a named sender", map[string]string{"SMTP_USERNAME": "", "SMTP_PASSWORD": "", "MAIL_FROM": "Lab <lab@example.test>"}, "", "https://agriscan.example.test"},
		{"this computer", map[string]string{"SITE_URL": "http://localhost:5173"}, "", "http://localhost:5173"},
		{"this computer by number", map[string]string{"SITE_URL": "http://127.0.0.1:5173"}, "", "http://127.0.0.1:5173"},
		{"port", map[string]string{"SMTP_PORT": "70000"}, "invalid SMTP_PORT", ""},
		{"username alone", map[string]string{"SMTP_PASSWORD": ""}, "must be set together", ""},
		{"password alone", map[string]string{"SMTP_USERNAME": " "}, "must be set together", ""},
		{"no sender", map[string]string{"MAIL_FROM": ""}, "invalid MAIL_FROM", ""},
		{"no site", map[string]string{"SITE_URL": ""}, "invalid SITE_URL", ""},
		{"not an address", map[string]string{"SITE_URL": "https://bad host"}, "invalid SITE_URL", ""},
		{"no encryption", map[string]string{"SITE_URL": "http://agriscan.example.test"}, "invalid SITE_URL", ""},
		{"another scheme", map[string]string{"SITE_URL": "ftp://localhost"}, "invalid SITE_URL", ""},
		{"a page of it", map[string]string{"SITE_URL": "https://agriscan.example.test/app"}, "invalid SITE_URL", ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			for name, value := range good {
				t.Setenv(name, value)
			}
			for name, value := range tc.set {
				t.Setenv(name, value)
			}
			cfg, err := passwordResetFromEnv()
			if tc.want != "" {
				if err == nil || !strings.Contains(err.Error(), tc.want) || cfg.Mailer != nil {
					t.Fatalf("cfg = %+v err = %v, want %q", cfg, err, tc.want)
				}
				return
			}
			if err != nil || cfg.Mailer == nil || cfg.SiteURL != tc.site {
				t.Fatalf("cfg = %+v err = %v, want site %q", cfg, err, tc.site)
			}
		})
	}

	t.Setenv("SMTP_HOST", " ")
	t.Setenv("SITE_URL", "not read while the feature is off")
	if cfg, err := passwordResetFromEnv(); err != nil || cfg.Mailer != nil {
		t.Fatalf("off: cfg = %+v err = %v", cfg, err)
	}
}
