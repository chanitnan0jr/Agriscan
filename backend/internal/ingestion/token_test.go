package ingestion

import (
	"encoding/base64"
	"encoding/hex"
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
	file := csvFile("sample_id,sub_type,region,province\nLAB-2026-001,Rice,Central,Bangkok\n")
	tok := issuePreviewToken(signer, 0, 10, ModeCreate, file, []string{"LAB-2026-002", "LAB-2026-001", "LAB-2026-001"}, 2, now)
	verifyErr := func(s *platform.HMACSigner, token string, uid int64, mode Mode, file importFile, ids []string, at time.Time) error {
		_, err := verifyPreviewToken(s, token, uid, mode, file, ids, at)
		return err
	}

	// Order-independent, whitespace-trimmed & 15m-1s expiration boundary verification succeeds with its row count.
	if rows, err := verifyPreviewToken(signer, tok, 10, ModeCreate, file, []string{" LAB-2026-001 ", "LAB-2026-002"}, now.Add(15*time.Minute-time.Second)); err != nil || rows != 2 {
		t.Fatalf("expected valid just-before-expiry verify with 2 rows, got %d, %v", rows, err)
	}

	// A heading-only preview legitimately carries zero rows and is still valid.
	zeroTok := issuePreviewToken(signer, 0, 10, ModeCreate, file, nil, 0, now)
	if rows, err := verifyPreviewToken(signer, zeroTok, 10, ModeCreate, file, nil, now); err != nil || rows != 0 {
		t.Fatalf("expected zero-row token valid, got %d, %v", rows, err)
	}

	// A token from before deployment has no row count and must be refused like an expired one.
	legacy := legacyPreviewToken(signer, 10, ModeCreate, file, nil, now)
	if _, err := verifyPreviewToken(signer, legacy, 10, ModeCreate, file, nil, now); !errors.Is(err, ErrPreviewInvalid) {
		t.Fatalf("expected legacy token without row count rejected, got %v", err)
	}

	// Custom 1-minute TTL enforces validity at ttl-1s and rejection at exact ttl.
	tok1m := issuePreviewToken(otherSigner, time.Minute, 10, ModeUpdate, file, nil, 0, now)
	if err := verifyErr(otherSigner, tok1m, 10, ModeUpdate, file, []string{"  "}, now.Add(time.Minute-time.Second)); err != nil {
		t.Fatalf("expected custom 1m token valid at 59s: %v", err)
	}
	if err := verifyErr(otherSigner, tok1m, 10, ModeUpdate, file, nil, now.Add(time.Minute)); !errors.Is(err, ErrPreviewInvalid) {
		t.Fatalf("expected custom 1m token expired at exact 1m, got %v", err)
	}

	// Deterministic last-char flip guarantees mutation.
	tamperedSig := tok[:len(tok)-1] + "A"
	if tok[len(tok)-1] == 'A' {
		tamperedSig = tok[:len(tok)-1] + "B"
	}
	parts := strings.SplitN(tok, ".", 2)
	tamperedPayload := base64.RawURLEncoding.EncodeToString([]byte(`{"uid":10,"mod":"create","fsha":"00","dsha":"00","exp":9999999999}`)) + "." + parts[1]

	otherFile := csvFile("different-bytes")
	for _, tc := range []struct {
		name string
		err  error
	}{
		{"wrong user", verifyErr(signer, tok, 99, ModeCreate, file, []string{"LAB-2026-001", "LAB-2026-002"}, now)},
		{"wrong mode", verifyErr(signer, tok, 10, ModeUpdate, file, []string{"LAB-2026-001", "LAB-2026-002"}, now)},
		{"wrong file hash", verifyErr(signer, tok, 10, ModeCreate, otherFile, []string{"LAB-2026-001", "LAB-2026-002"}, now)},
		{"same bytes as another kind of file", verifyErr(signer, tok, 10, ModeCreate, importFile{ext: ".xlsx", sha256: file.sha256}, []string{"LAB-2026-001", "LAB-2026-002"}, now)},
		{"wrong duplicate set", verifyErr(signer, tok, 10, ModeCreate, file, []string{"LAB-2026-001"}, now)},
		{"at exact 15m expiry", verifyErr(signer, tok, 10, ModeCreate, file, []string{"LAB-2026-001", "LAB-2026-002"}, now.Add(15*time.Minute))},
		{"wrong secret", verifyErr(otherSigner, tok, 10, ModeCreate, file, []string{"LAB-2026-001", "LAB-2026-002"}, now)},
		{"no dot", verifyErr(signer, "notoken", 10, ModeCreate, file, nil, now)},
		{"bad sig", verifyErr(signer, "abc.!!!", 10, ModeCreate, file, nil, now)},
		{"tampered sig", verifyErr(signer, tamperedSig, 10, ModeCreate, file, []string{"LAB-2026-001", "LAB-2026-002"}, now)},
		{"tampered payload", verifyErr(signer, tamperedPayload, 10, ModeCreate, file, []string{"LAB-2026-001", "LAB-2026-002"}, now)},
	} {
		if !errors.Is(tc.err, ErrPreviewInvalid) {
			t.Errorf("%s: expected ErrPreviewInvalid, got %v", tc.name, tc.err)
		}
	}
}

// legacyPreviewToken is what a deployment before the row count signed.
func legacyPreviewToken(signer *platform.HMACSigner, userID int64, mode Mode, file importFile, dupIDs []string, now time.Time) string {
	return signer.Sign(struct {
		UID  int64  `json:"uid"`
		Mod  Mode   `json:"mod"`
		FSHA string `json:"fsha"`
		DSHA string `json:"dsha"`
		Exp  int64  `json:"exp"`
	}{UID: userID, Mod: mode, FSHA: hex.EncodeToString(file.sha256[:]), DSHA: hashIDSet(dupIDs), Exp: now.Add(15 * time.Minute).Unix()})
}
