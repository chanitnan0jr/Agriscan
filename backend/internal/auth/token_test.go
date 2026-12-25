package auth

import (
	"errors"
	"testing"
	"time"

	"github.com/agriscan-pro/agriscan/backend/internal/platform"
)

func TestTokenManagerAndRedirectSanitizer(t *testing.T) {
	t.Parallel()

	const secret = "0123456789abcdef0123456789abcdef"
	rawSigner, err := platform.NewHMACSigner(secret)
	if err != nil {
		t.Fatalf("NewHMACSigner 32-char: %v", err)
	}
	tm := NewTokenManager(rawSigner)

	now := time.Date(2026, 11, 22, 12, 0, 0, 0, time.UTC)
	u := User{ID: 7, TokenVersion: 3}

	accTok := tm.issueUserToken(u, 11, claimKindAccess, defaultAccessTTL, now)
	if accessTTLSeconds != 900 || accTok == "" {
		t.Fatalf("issueUserToken access: tok=%q accessTTLSeconds=%d", accTok, accessTTLSeconds)
	}
	accClaims, err := tm.parse(accTok, claimKindAccess, now.Add(15*time.Minute-time.Second))
	if err != nil || accClaims.UserID != 7 || accClaims.TokenVersion != 3 || accClaims.SessionID != 11 || accClaims.TokenType != claimKindAccess {
		t.Fatalf("parse access: %+v err=%v", accClaims, err)
	}
	if _, err := tm.parse(accTok, claimKindAccess, now.Add(15*time.Minute)); !errors.Is(err, ErrInvalidToken) {
		t.Fatalf("expected ErrInvalidToken at exact 15m expiry, got %v", err)
	}

	refTok := tm.issueUserToken(u, 11, claimKindRefresh, defaultRefreshTTL, now)
	refClaims, err := tm.parse(refTok, claimKindRefresh, now.Add(7*24*time.Hour-time.Second))
	if err != nil || refClaims.UserID != 7 || refClaims.TokenVersion != 3 || refClaims.SessionID != 11 || refClaims.TokenType != claimKindRefresh {
		t.Fatalf("parse refresh before 7d expiry: %+v err=%v", refClaims, err)
	}
	if _, err := tm.parse(refTok, claimKindRefresh, now.Add(7*24*time.Hour)); !errors.Is(err, ErrInvalidToken) {
		t.Fatalf("expected ErrInvalidToken at exact 7d expiry, got %v", err)
	}

	for _, bad := range []struct {
		name string
		raw  string
		kind string
	}{
		{"refresh used as access", refTok, claimKindAccess},
		{"access used as refresh", accTok, claimKindRefresh},
		{"oauth used as access", tm.issueOAuthState("s", "/samples", now), claimKindAccess},
		{"tampered sig", accTok + "tampered", claimKindAccess},
		{"uid=0 claim", rawSigner.Sign(Claims{UserID: 0, SessionID: 1, TokenVersion: 1, TokenType: claimKindAccess, ExpiresAt: now.Add(time.Minute).Unix()}), claimKindAccess},
		{"tv=0 claim", rawSigner.Sign(Claims{UserID: 7, SessionID: 1, TokenVersion: 0, TokenType: claimKindAccess, ExpiresAt: now.Add(time.Minute).Unix()}), claimKindAccess},
		{"no session claim", rawSigner.Sign(Claims{UserID: 7, TokenVersion: 1, TokenType: claimKindAccess, ExpiresAt: now.Add(time.Minute).Unix()}), claimKindAccess},
	} {
		if _, parseErr := tm.parse(bad.raw, bad.kind, now); !errors.Is(parseErr, ErrInvalidToken) {
			t.Errorf("%s: expected ErrInvalidToken, got %v", bad.name, parseErr)
		}
	}

	// OAuth state tokens: external URL sanitized, valid within 10m, rejected at 10m and wrong purpose.
	stateTok := tm.issueOAuthState("csrf-123", "https://evil.example/phish", now)
	gotState, err := tm.parse(stateTok, claimKindOAuthState, now.Add(10*time.Minute-time.Second))
	if err != nil || gotState.State != "csrf-123" || gotState.RedirectTo != "/dashboard" {
		t.Fatalf("parse oauth_state: claims=%+v err=%v", gotState, err)
	}
	for _, badOAuth := range []struct {
		raw string
		at  time.Time
	}{
		{stateTok, now.Add(10 * time.Minute)},
		{accTok, now},
		{"bad.token", now},
	} {
		if _, err := tm.parse(badOAuth.raw, claimKindOAuthState, badOAuth.at); !errors.Is(err, ErrInvalidToken) {
			t.Errorf("parse(%q, oauth_state) expected ErrInvalidToken, got %v", badOAuth.raw, err)
		}
	}

	for _, r := range []struct {
		in   string
		want string
	}{
		{"", "/dashboard"},
		{"   ", "/dashboard"},
		{"https://evil.example/phish", "/dashboard"},
		{"//evil.example/phish", "/dashboard"},
		{`/\evil.example`, "/dashboard"},
		{`/a\b`, "/dashboard"},
		{"/a\r\nb", "/dashboard"},
		{"/\t/evil.com", "/dashboard"},
		{"/%zz", "/dashboard"},
		{"  /samples  ", "/samples"},
		{"/dashboard?region=Central", "/dashboard?region=Central"},
	} {
		if got := SanitizeRedirectTo(r.in); got != r.want {
			t.Fatalf("SanitizeRedirectTo(%q) = %q, want %q", r.in, got, r.want)
		}
	}
}
