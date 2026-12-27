package auth

import (
	"context"
	"errors"
	"log/slog"
	"regexp"
	"slices"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/agriscan-pro/agriscan/backend/internal/platform"
	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
)

const testSite = "https://agriscan.example.test"

type sentMail struct{ to, subject, body string }

type stubMailer struct {
	sent []sentMail
	err  error
	hold chan struct{} // when set, Send waits for it to close or for ctx to end
}

func (m *stubMailer) Send(ctx context.Context, to, subject, body string) error {
	if m.hold != nil {
		select {
		case <-m.hold:
		case <-ctx.Done():
			return ctx.Err()
		}
	}
	m.sent = append(m.sent, sentMail{to, subject, body})
	return m.err
}

// token returns the token of the only link in the newest email.
func (m *stubMailer) token(t *testing.T) string {
	t.Helper()
	if len(m.sent) == 0 {
		t.Fatal("no email was sent")
	}
	links := regexp.MustCompile(regexp.QuoteMeta(testSite)+`/reset-password#token=([A-Z2-7]{26})\n`).FindAllStringSubmatch(m.sent[len(m.sent)-1].body, -1)
	if len(links) != 2 || links[0][1] != links[1][1] {
		t.Fatalf("links = %q, want the same one in both languages", links)
	}
	return links[0][1]
}

// resetService has one account, Somchai, and sends through mailer.
func resetService(t *testing.T, mailer Mailer) (*Service, *memStore) {
	t.Helper()
	signer, err := platform.NewHMACSigner("test-jwt-secret-at-least-32-chars!!")
	if err != nil {
		t.Fatalf("NewHMACSigner: %v", err)
	}
	store := newMemStore(User{ID: 7, Email: "somchai@lab.test", Name: "Somchai", Role: rbac.RoleResearcher, TokenVersion: 1, IsActive: true})
	return NewService(store, NewTokenManager(signer), nil, Config{Mailer: mailer, SiteURL: testSite}), store
}

// runQueue handles everything that is waiting, then stops the worker.
func runQueue(t *testing.T, svc *Service) {
	t.Helper()
	ctx, cancel := context.WithCancel(t.Context())
	done := make(chan struct{})
	go func() {
		defer close(done)
		svc.RunPasswordResets(ctx)
	}()
	synctest.Wait()
	cancel()
	<-done
}

func TestRequestPasswordResetSendsALink(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		mailer := &stubMailer{}
		svc, store := resetService(t, mailer)
		if err := svc.RequestPasswordReset(t.Context(), " Somchai@LAB.test "); err != nil {
			t.Fatalf("request: %v", err)
		}
		if len(store.resetsIn) != 0 {
			t.Fatal("the account was looked up before the answer")
		}
		runQueue(t, svc)

		token, now := mailer.token(t), time.Now()
		mail := mailer.sent[0]
		if len(mailer.sent) != 1 || mail.to != "somchai@lab.test" || mail.subject != resetSubject ||
			!strings.Contains(mail.body, "ภายใน 30 นาที") || !strings.Contains(mail.body, "within 30 minutes") {
			t.Fatalf("mail = %+v", mailer.sent)
		}
		in := store.resetsIn[0]
		if in.Email != "Somchai@LAB.test" || string(in.TokenHash) != string(resetTokenHash(token)) || strings.Contains(string(in.TokenHash), token) ||
			!in.ExpiresAt.Equal(now.Add(30*time.Minute)) || !in.NotSentFrom.Equal(now.Add(-2*time.Minute)) {
			t.Fatalf("stored = %+v at %v", in, now)
		}
	})
}

func TestRequestPasswordResetRefusals(t *testing.T) {
	t.Parallel()
	off, _ := resetService(t, nil)
	if off.PasswordResetEnabled() || !errors.Is(off.RequestPasswordReset(t.Context(), "somchai@lab.test"), ErrResetUnavailable) {
		t.Fatal("a server without a mailer took a request")
	}

	full, _ := resetService(t, &stubMailer{})
	for i := range resetQueueSize {
		if err := full.RequestPasswordReset(t.Context(), "somchai@lab.test"); err != nil {
			t.Fatalf("request %d: %v", i, err)
		}
	}
	if err := full.RequestPasswordReset(t.Context(), "somchai@lab.test"); !errors.Is(err, ErrResetUnavailable) {
		t.Fatalf("request beyond the queue = %v", err)
	}
}

func TestSendResetLinkFailures(t *testing.T) {
	broken := errors.New("simulated failure")
	for name, tc := range map[string]struct {
		email    string
		storeErr error
		mailErr  error
		freeErr  error
		want     []string // parts of the one log line, none for no line
	}{
		"unknown email":    {email: "nobody@lab.test"},
		"store":            {email: "somchai@lab.test", storeErr: broken, want: []string{`"user_id":0`, "simulated failure"}},
		"mail":             {email: "somchai@lab.test", mailErr: broken, want: []string{`"user_id":7`, "simulated failure"}},
		"mail, then store": {email: "somchai@lab.test", mailErr: broken, freeErr: errors.New("no release"), want: []string{"simulated failure", "no release"}},
	} {
		t.Run(name, func(t *testing.T) {
			var logs strings.Builder
			old := slog.Default()
			slog.SetDefault(slog.New(slog.NewJSONHandler(&logs, nil)))
			t.Cleanup(func() { slog.SetDefault(old) })
			mailer := &stubMailer{err: tc.mailErr}
			svc, store := resetService(t, mailer)
			store.resetErr, store.releaseErr = tc.storeErr, tc.freeErr

			svc.sendResetLink(t.Context(), resetRequest{email: tc.email, requestID: "req-1"})
			if (tc.mailErr != nil) != (len(mailer.sent) == 1) {
				t.Errorf("sent = %+v", mailer.sent)
			}
			var released []string // only a link whose email failed ends the pause
			if tc.mailErr != nil {
				released = []string{string(store.resetsIn[0].TokenHash)}
			}
			if !slices.Equal(store.released, released) {
				t.Errorf("released = %q, want %q", store.released, released)
			}
			if len(tc.want) == 0 {
				if logs.Len() != 0 {
					t.Errorf("logs = %s", logs.String())
				}
				return
			}
			for _, part := range append(tc.want, `"request_id":"req-1"`, "reset link was not sent") {
				if !strings.Contains(logs.String(), part) {
					t.Errorf("log %s misses %s", logs.String(), part)
				}
			}
			if strings.Contains(logs.String(), "@") || strings.Contains(logs.String(), "token=") {
				t.Errorf("log holds an address or a link: %s", logs.String())
			}
		})
	}
}

// The link that is being sent when the server stops still goes out, but a silent mail server cannot hold the stop up.
func TestRunPasswordResetsStops(t *testing.T) {
	t.Parallel()
	for name, answers := range map[string]bool{"mail server answers": true, "mail server is silent": false} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			synctest.Test(t, func(t *testing.T) {
				mailer := &stubMailer{hold: make(chan struct{})}
				svc, store := resetService(t, mailer)
				if err := svc.RequestPasswordReset(t.Context(), "somchai@lab.test"); err != nil {
					t.Fatalf("request: %v", err)
				}
				ctx, cancel := context.WithCancel(t.Context())
				started, done := time.Now(), make(chan struct{})
				go func() {
					defer close(done)
					svc.RunPasswordResets(ctx)
				}()
				synctest.Wait()
				cancel()
				synctest.Wait()
				if answers {
					close(mailer.hold)
				}
				<-done
				wantSent, wantWait := 1, time.Duration(0)
				if !answers {
					wantSent, wantWait = 0, resetTimeout
				}
				if len(mailer.sent) != wantSent || time.Since(started) != wantWait {
					t.Fatalf("sent %d after %v, want %d after %v", len(mailer.sent), time.Since(started), wantSent, wantWait)
				}
				if len(store.released) != 1-wantSent {
					t.Fatalf("released %d links after %d emails", len(store.released), wantSent)
				}
			})
		})
	}
}

func TestResetPassword(t *testing.T) {
	t.Parallel()
	mailer := &stubMailer{}
	svc, store := resetService(t, mailer)
	svc.sendResetLink(t.Context(), resetRequest{email: "somchai@lab.test"})
	token := mailer.token(t)

	if err := svc.ResetPassword(t.Context(), "WRONG", "a good long password"); !errors.Is(err, ErrResetLinkInvalid) {
		t.Fatalf("wrong token = %v", err)
	}
	for password, want := range map[string]string{
		"": CodeMissingRequired, "eleven char": CodePasswordTooShort, "hello-SOMCHAI-2026": CodePasswordSimilar,
	} {
		err := svc.ResetPassword(t.Context(), token, password)
		invalid, ok := errors.AsType[*InvalidError](err)
		if !ok || invalid.Code != "PASSWORD_INVALID" || len(invalid.Issues) != 1 || invalid.Issues[0].Code != want || invalid.Issues[0].Field != "new_password" {
			t.Errorf("password %q = %v, want %s", password, err, want)
		}
	}
	if store.users[7].PasswordHash != nil {
		t.Fatal("a refused password was stored")
	}

	if err := svc.ResetPassword(t.Context(), " "+token+"\n", "a good long password"); err != nil {
		t.Fatalf("reset: %v", err)
	}
	if hash := store.users[7].PasswordHash; hash == nil || !VerifyPassword("a good long password", *hash) {
		t.Fatal("the new password does not verify")
	}
	if err := svc.ResetPassword(t.Context(), token, "another long password"); !errors.Is(err, ErrResetLinkInvalid) {
		t.Fatalf("second use = %v", err)
	}
}
