package ingestion

import (
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/agriscan-pro/agriscan/backend/internal/platform"
)

func TestPreviewTokenFunctions(t *testing.T) {
	t.Parallel()

	signer, err := platform.NewHMACSigner(strings.Repeat("s", 32))
	if err != nil {
		t.Fatalf("NewHMACSigner 32-char boundary: %v", err)
	}
	otherSigner, err := platform.NewHMACSigner("custom-ttl-secret-for-preview-32ch")
	if err != nil {
		t.Fatalf("NewHMACSigner custom ttl: %v", err)
	}

	now := time.Unix(1700000000, 0)
	fileSum := sha256.Sum256([]byte("sample_id,sub_type,region,province\nLAB-2026-001,Rice,Central,Bangkok\n"))
	tok := issuePreviewToken(signer, 0, 10, ModeCreate, fileSum, []string{"LAB-2026-002", "LAB-2026-001", "LAB-2026-001"}, now)

	// Order-independent, whitespace-trimmed & 15m-1s expiration boundary verification succeeds.
	if err := verifyPreviewToken(signer, tok, 10, ModeCreate, fileSum, []string{" LAB-2026-001 ", "LAB-2026-002"}, now.Add(15*time.Minute-time.Second)); err != nil {
		t.Fatalf("expected valid just-before-expiry verify, got %v", err)
	}

	// Custom 1-minute TTL enforces validity at ttl-1s and rejection at exact ttl.
	tok1m := issuePreviewToken(otherSigner, time.Minute, 10, ModeUpdate, fileSum, nil, now)
	if err := verifyPreviewToken(otherSigner, tok1m, 10, ModeUpdate, fileSum, []string{"  "}, now.Add(time.Minute-time.Second)); err != nil {
		t.Fatalf("expected custom 1m token valid at 59s: %v", err)
	}
	if err := verifyPreviewToken(otherSigner, tok1m, 10, ModeUpdate, fileSum, nil, now.Add(time.Minute)); !errors.Is(err, ErrPreviewInvalid) {
		t.Fatalf("expected custom 1m token expired at exact 1m, got %v", err)
	}

	// Deterministic last-char flip guarantees mutation.
	tamperedSig := tok[:len(tok)-1] + "A"
	if tok[len(tok)-1] == 'A' {
		tamperedSig = tok[:len(tok)-1] + "B"
	}
	parts := strings.SplitN(tok, ".", 2)
	tamperedPayload := base64.RawURLEncoding.EncodeToString([]byte(`{"uid":10,"mod":"create","fsha":"00","dsha":"00","exp":9999999999}`)) + "." + parts[1]

	otherSum := sha256.Sum256([]byte("different-bytes"))
	for _, tc := range []struct {
		name string
		err  error
	}{
		{"wrong user", verifyPreviewToken(signer, tok, 99, ModeCreate, fileSum, []string{"LAB-2026-001", "LAB-2026-002"}, now)},
		{"wrong mode", verifyPreviewToken(signer, tok, 10, ModeUpdate, fileSum, []string{"LAB-2026-001", "LAB-2026-002"}, now)},
		{"wrong file hash", verifyPreviewToken(signer, tok, 10, ModeCreate, otherSum, []string{"LAB-2026-001", "LAB-2026-002"}, now)},
		{"wrong duplicate set", verifyPreviewToken(signer, tok, 10, ModeCreate, fileSum, []string{"LAB-2026-001"}, now)},
		{"at exact 15m expiry", verifyPreviewToken(signer, tok, 10, ModeCreate, fileSum, []string{"LAB-2026-001", "LAB-2026-002"}, now.Add(15*time.Minute))},
		{"wrong secret", verifyPreviewToken(otherSigner, tok, 10, ModeCreate, fileSum, []string{"LAB-2026-001", "LAB-2026-002"}, now)},
		{"no dot", verifyPreviewToken(signer, "notoken", 10, ModeCreate, fileSum, nil, now)},
		{"bad sig", verifyPreviewToken(signer, "abc.!!!", 10, ModeCreate, fileSum, nil, now)},
		{"tampered sig", verifyPreviewToken(signer, tamperedSig, 10, ModeCreate, fileSum, []string{"LAB-2026-001", "LAB-2026-002"}, now)},
		{"tampered payload", verifyPreviewToken(signer, tamperedPayload, 10, ModeCreate, fileSum, []string{"LAB-2026-001", "LAB-2026-002"}, now)},
	} {
		if !errors.Is(tc.err, ErrPreviewInvalid) {
			t.Errorf("%s: expected ErrPreviewInvalid, got %v", tc.name, tc.err)
		}
	}
}
