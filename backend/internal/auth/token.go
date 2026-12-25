package auth

import (
	"errors"
	"net/url"
	"strings"
	"time"

	"github.com/agriscan-pro/agriscan/backend/internal/platform"
)

const (
	// RefreshCookieName is the httpOnly cookie carrying the signed refresh token.
	RefreshCookieName = "ag_refresh"
	// OAuthStateCookieName is the short-lived cookie storing the signed OIDC state and redirect target.
	OAuthStateCookieName = "ag_oauth_state"

	defaultAccessTTL     = 15 * time.Minute
	accessTTLSeconds     = int(defaultAccessTTL / time.Second)
	defaultRefreshTTL    = 7 * 24 * time.Hour
	defaultOAuthStateTTL = 10 * time.Minute

	claimKindAccess     = "access"
	claimKindRefresh    = "refresh"
	claimKindOAuthState = "oauth_state"
)

// ErrInvalidToken indicates an expired, malformed, or wrong-purpose token.
var ErrInvalidToken = errors.New("invalid or expired token")

// Claims represents validated AgriScan token claims.
type Claims struct {
	UserID       int64  `json:"uid,omitempty"`
	SessionID    int64  `json:"sid,omitempty"`
	TokenVersion int    `json:"tv,omitempty"`
	TokenType    string `json:"typ"`
	State        string `json:"st,omitempty"`
	RedirectTo   string `json:"rto,omitempty"`
	ExpiresAt    int64  `json:"exp"`
}

// TokenManager signs and verifies HMAC-SHA256 access, refresh, and OAuth state tokens.
type TokenManager struct {
	signer *platform.HMACSigner
}

// NewTokenManager constructs a TokenManager backed by signer.
func NewTokenManager(signer *platform.HMACSigner) *TokenManager {
	return &TokenManager{signer: signer}
}

func (tm *TokenManager) issueUserToken(u User, sessionID int64, kind string, ttl time.Duration, now time.Time) string {
	return tm.signer.Sign(Claims{
		UserID:       u.ID,
		SessionID:    sessionID,
		TokenVersion: u.TokenVersion,
		TokenType:    kind,
		ExpiresAt:    now.Add(ttl).Unix(),
	})
}

func (tm *TokenManager) issueOAuthState(state, redirectTo string, now time.Time) string {
	return tm.signer.Sign(Claims{
		TokenType:  claimKindOAuthState,
		State:      state,
		RedirectTo: SanitizeRedirectTo(redirectTo),
		ExpiresAt:  now.Add(defaultOAuthStateTTL).Unix(),
	})
}

func (tm *TokenManager) parse(raw, wantType string, now time.Time) (Claims, error) {
	var c Claims
	if err := tm.signer.Verify(raw, &c); err != nil {
		return Claims{}, ErrInvalidToken
	}
	if c.TokenType != wantType || now.Unix() >= c.ExpiresAt {
		return Claims{}, ErrInvalidToken
	}
	if wantType != claimKindOAuthState && (c.UserID <= 0 || c.SessionID <= 0 || c.TokenVersion <= 0) {
		return Claims{}, ErrInvalidToken
	}
	return c, nil
}

// SanitizeRedirectTo prevents open redirects by allowing only local relative paths.
func SanitizeRedirectTo(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if _, err := url.Parse(trimmed); err != nil || !strings.HasPrefix(trimmed, "/") || strings.HasPrefix(trimmed, "//") || strings.ContainsAny(trimmed, "\\\r\n\t") {
		return "/dashboard"
	}
	return trimmed
}
