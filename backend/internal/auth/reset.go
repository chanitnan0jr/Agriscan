package auth

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/agriscan-pro/agriscan/backend/internal/platform"
)

const (
	resetLinkTTL = 30 * time.Minute
	// resetCooldown is how long after a link the next request for the same account sends nothing.
	resetCooldown = 2 * time.Minute
	// resetQueueSize bounds the requests that wait for the worker; one beyond it is refused.
	resetQueueSize = 64
	// resetTimeout bounds the work for one request, sending the email included.
	resetTimeout = 15 * time.Second
	// releaseTimeout bounds the one write after an email that could not be sent, which may have used up resetTimeout.
	releaseTimeout = 2 * time.Second
	// resetPath is the page of the site that takes the token, after "#" so that no server ever sees it in an address.
	resetPath = "/reset-password#token="

	resetSubject = "AgriScan Pro: ตั้งรหัสผ่านใหม่ / Set a new password"
)

var (
	// ErrResetUnavailable indicates that password reset by email is off, or that too many requests are waiting.
	ErrResetUnavailable = errors.New("password reset by email is unavailable")
	// ErrResetLinkInvalid indicates a link that is unknown, used, replaced by a newer one, or past its time.
	ErrResetLinkInvalid = errors.New("reset link is invalid or expired")
)

// Mailer sends one plain-text email.
type Mailer interface {
	Send(ctx context.Context, to, subject, body string) error
}

// Config holds the optional parts of the Service.
type Config struct {
	// Mailer is nil when password reset by email is off.
	Mailer Mailer
	// SiteURL is the public address of the site, without a slash at the end. Links are built from it and never from
	// the request, whose Host header the sender chooses.
	SiteURL string
}

type resetRequest struct {
	email, requestID string
}

// PasswordResetEnabled reports whether this server can send reset links.
func (s *Service) PasswordResetEnabled() bool {
	return s.cfg.Mailer != nil
}

// RequestPasswordReset queues a link for the account of email. Nothing is looked up before the answer, so neither the
// answer nor its timing says whether the account exists.
func (s *Service) RequestPasswordReset(ctx context.Context, email string) error {
	if !s.PasswordResetEnabled() {
		return ErrResetUnavailable
	}
	select {
	case s.resets <- resetRequest{email: strings.TrimSpace(email), requestID: platform.RequestIDFromContext(ctx)}:
		return nil
	default:
		return ErrResetUnavailable
	}
}

// RunPasswordResets sends the queued links, one at a time, until ctx ends. A link being sent then is still finished.
func (s *Service) RunPasswordResets(ctx context.Context) {
	for {
		select {
		case <-ctx.Done():
			return
		case req := <-s.resets:
			s.sendResetLink(ctx, req)
		}
	}
}

// sendResetLink only logs a failure: the person who asked has had the answer already.
func (s *Service) sendResetLink(ctx context.Context, req resetRequest) {
	whole := context.WithoutCancel(ctx)
	ctx, cancel := context.WithTimeout(whole, resetTimeout)
	defer cancel()

	token, now := rand.Text(), s.now()
	hash := resetTokenHash(token)
	u, err := s.store.CreatePasswordReset(ctx, PasswordReset{
		Email:       req.email,
		TokenHash:   hash,
		ExpiresAt:   now.Add(resetLinkTTL),
		NotSentFrom: now.Add(-resetCooldown),
	})
	if errors.Is(err, ErrUserNotFound) {
		return
	}
	if err == nil {
		err = s.cfg.Mailer.Send(ctx, u.Email, resetSubject, resetBody(s.cfg.SiteURL+resetPath+token))
		if err != nil {
			release, done := context.WithTimeout(whole, releaseTimeout)
			defer done()
			err = errors.Join(err, s.store.ReleasePasswordReset(release, hash))
		}
	}
	if err != nil {
		slog.ErrorContext(ctx, "reset link was not sent", "request_id", req.requestID, "user_id", u.ID, "error", err)
	}
}

// ResetPassword sets the password of the account that the link was sent to and ends all its sessions. A password that
// breaks the policy leaves the link usable.
func (s *Service) ResetPassword(ctx context.Context, token, newPassword string) error {
	hash := resetTokenHash(strings.TrimSpace(token))
	u, err := s.store.GetPasswordResetUser(ctx, hash)
	if err != nil {
		return err
	}
	if issue := CheckPassword(newPassword, "", u.Email, u.Name); issue != nil {
		return &InvalidError{Code: codePasswordInvalid, Issues: []FieldIssue{*issue}}
	}
	return s.store.ResetPassword(ctx, hash, HashPassword(newPassword))
}

// resetTokenHash needs no salt or slow hash: the token is 130 random bits, not something a person chose.
func resetTokenHash(token string) []byte {
	sum := sha256.Sum256([]byte(token))
	return sum[:]
}

// resetBody is in both languages: the server does not know which one the person reads.
func resetBody(link string) string {
	minutes := int(resetLinkTTL / time.Minute)
	return fmt.Sprintf(`มีผู้ขอตั้งรหัสผ่านใหม่ให้บัญชี AgriScan Pro ของอีเมลนี้ เปิดลิงก์นี้ภายใน %d นาทีเพื่อตั้งรหัสผ่านใหม่:

%s

ลิงก์ใช้ได้ครั้งเดียว ถ้าขอใหม่ ลิงก์นี้จะใช้ไม่ได้
ถ้าคุณไม่ได้ขอ ไม่ต้องทำอะไร รหัสผ่านเดิมยังใช้ได้ และอย่าส่งลิงก์นี้ให้ใคร


Someone asked for a new password for the AgriScan Pro account of this email address. Open this link within %d minutes to set one:

%s

The link works once. If you ask for another, this one stops working.
If you did not ask, there is nothing to do and your password stays the same. Do not give the link to anyone.
`, minutes, link, minutes, link)
}
