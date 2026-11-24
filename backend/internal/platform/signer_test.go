package platform_test

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"strings"
	"testing"

	"github.com/agriscan-pro/agriscan/backend/internal/platform"
)

func TestHMACSigner(t *testing.T) {
	t.Parallel()

	for _, badSecret := range []string{"", strings.Repeat("a", 31), strings.Repeat(" ", 32)} {
		if _, err := platform.NewHMACSigner(badSecret); err == nil {
			t.Fatalf("expected error for invalid secret %q", badSecret)
		}
	}

	const secret = "0123456789abcdef0123456789abcdef"
	signer, err := platform.NewHMACSigner("  " + secret + "  ")
	if err != nil {
		t.Fatalf("NewHMACSigner: %v", err)
	}
	otherSigner, err := platform.NewHMACSigner(strings.Repeat("x", 32))
	if err != nil {
		t.Fatalf("NewHMACSigner other: %v", err)
	}

	type sampleClaims struct {
		UID int64  `json:"uid"`
		Mod string `json:"mod"`
	}
	tok := signer.Sign(sampleClaims{UID: 42, Mod: "create"})
	var got sampleClaims
	if err := signer.Verify(tok, &got); err != nil || got.UID != 42 || got.Mod != "create" {
		t.Fatalf("Verify valid token failed: got=%+v err=%v", got, err)
	}

	signRaw := func(enc string) string {
		h := hmac.New(sha256.New, []byte(secret))
		_, _ = h.Write([]byte(enc))
		return enc + "." + base64.RawURLEncoding.EncodeToString(h.Sum(nil))
	}

	tampered := tok[:len(tok)-1] + "A"
	if tok[len(tok)-1] == 'A' {
		tampered = tok[:len(tok)-1] + "B"
	}

	for _, tc := range []struct {
		name string
		raw  string
	}{
		{"no dot", "malformed"},
		{"empty payload", ".sigonly"},
		{"empty sig", "payloadonly."},
		{"bad sig b64", "payload.***badb64***"},
		{"tampered sig", tampered},
		{"wrong secret", otherSigner.Sign(sampleClaims{UID: 1})},
		{"bad payload b64", signRaw("***badb64***")},
		{"bad json", signRaw(base64.RawURLEncoding.EncodeToString([]byte("{not-json")))},
	} {
		var dst sampleClaims
		if err := signer.Verify(tc.raw, &dst); !errors.Is(err, platform.ErrInvalidSignature) {
			t.Errorf("%s: expected ErrInvalidSignature, got %v", tc.name, err)
		}
	}
}
