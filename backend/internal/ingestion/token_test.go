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
	dups := []ExistingSample{
		{SampleID: "LAB-2026-002", ID: 22},
		{SampleID: "LAB-2026-001", ID: 11},
		{SampleID: "LAB-2026-001", ID: 11},
	}
	existing := map[string]ExistingSample{
		"LAB-2026-001": {ID: 11, SampleID: "LAB-2026-001"},
		"LAB-2026-002": {ID: 22, SampleID: "LAB-2026-002"},
	}
	tok := issuePreviewToken(signer, 0, 10, ModeCreate, file, dups, 2, now)
	verifyErr := func(s *platform.HMACSigner, token string, uid int64, mode Mode, file importFile, ids []string, rows map[string]ExistingSample, at time.Time) error {
		claims, err := verifyPreviewToken(s, token, uid, mode, file, at)
		if err != nil {
			return err
		}
		if !claims.matchesDuplicates(normalizeIDSet(ids), rows) {
			return ErrPreviewInvalid
		}
		return nil
	}

	// Order-independent, whitespace-trimmed & 15m-1s expiration boundary verification succeeds with its row count.
	claims, err := verifyPreviewToken(signer, tok, 10, ModeCreate, file, now.Add(15*time.Minute-time.Second))
	if err != nil || claims.Rows != 2 || !claims.matchesDuplicates(normalizeIDSet([]string{" LAB-2026-001 ", "LAB-2026-002"}), existing) {
		t.Fatalf("expected valid just-before-expiry verify with 2 rows, got %+v, %v", claims, err)
	}

	// A heading-only preview legitimately carries zero rows and is still valid.
	zeroTok := issuePreviewToken(signer, 0, 10, ModeCreate, file, nil, 0, now)
	if rows, err := verifyPreviewToken(signer, zeroTok, 10, ModeCreate, file, now); err != nil || rows.Rows != 0 || !rows.matchesDuplicates(nil, nil) {
		t.Fatalf("expected zero-row token valid, got %+v, %v", rows, err)
	}

	// A token from before deployment has no row count and must be refused like an expired one.
	legacy := legacyPreviewToken(signer, 10, ModeCreate, file, nil, now)
	if _, err := verifyPreviewToken(signer, legacy, 10, ModeCreate, file, now); !errors.Is(err, ErrPreviewInvalid) {
		t.Fatalf("expected legacy token without row count rejected, got %v", err)
	}

	// Custom 1-minute TTL enforces validity at ttl-1s and rejection at exact ttl.
	tok1m := issuePreviewToken(otherSigner, time.Minute, 10, ModeUpdate, file, nil, 0, now)
	if err := verifyErr(otherSigner, tok1m, 10, ModeUpdate, file, []string{"  "}, nil, now.Add(time.Minute-time.Second)); err != nil {
		t.Fatalf("expected custom 1m token valid at 59s: %v", err)
	}
	if err := verifyErr(otherSigner, tok1m, 10, ModeUpdate, file, nil, nil, now.Add(time.Minute)); !errors.Is(err, ErrPreviewInvalid) {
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
	replaced := map[string]ExistingSample{
		"LAB-2026-001": {ID: 99, SampleID: "LAB-2026-001"},
		"LAB-2026-002": {ID: 22, SampleID: "LAB-2026-002"},
	}
	for _, tc := range []struct {
		name string
		err  error
	}{
		{"wrong user", verifyErr(signer, tok, 99, ModeCreate, file, []string{"LAB-2026-001", "LAB-2026-002"}, existing, now)},
		{"wrong mode", verifyErr(signer, tok, 10, ModeUpdate, file, []string{"LAB-2026-001", "LAB-2026-002"}, existing, now)},
		{"wrong file hash", verifyErr(signer, tok, 10, ModeCreate, otherFile, []string{"LAB-2026-001", "LAB-2026-002"}, existing, now)},
		{"same bytes as another kind of file", verifyErr(signer, tok, 10, ModeCreate, importFile{ext: ".xlsx", sha256: file.sha256}, []string{"LAB-2026-001", "LAB-2026-002"}, existing, now)},
		{"wrong duplicate set", verifyErr(signer, tok, 10, ModeCreate, file, []string{"LAB-2026-001"}, existing, now)},
		{"an ID that names no sample", verifyErr(signer, tok, 10, ModeCreate, file, []string{"LAB-2026-001", "LAB-2026-002", "MISSING"}, existing, now)},
		{"same ID on another sample row", verifyErr(signer, tok, 10, ModeCreate, file, []string{"LAB-2026-001", "LAB-2026-002"}, replaced, now)},
		{"at exact 15m expiry", verifyErr(signer, tok, 10, ModeCreate, file, []string{"LAB-2026-001", "LAB-2026-002"}, existing, now.Add(15*time.Minute))},
		{"wrong secret", verifyErr(otherSigner, tok, 10, ModeCreate, file, []string{"LAB-2026-001", "LAB-2026-002"}, existing, now)},
		{"no dot", verifyErr(signer, "notoken", 10, ModeCreate, file, nil, nil, now)},
		{"bad sig", verifyErr(signer, "abc.!!!", 10, ModeCreate, file, nil, nil, now)},
		{"tampered sig", verifyErr(signer, tamperedSig, 10, ModeCreate, file, []string{"LAB-2026-001", "LAB-2026-002"}, existing, now)},
		{"tampered payload", verifyErr(signer, tamperedPayload, 10, ModeCreate, file, []string{"LAB-2026-001", "LAB-2026-002"}, existing, now)},
	} {
		if !errors.Is(tc.err, ErrPreviewInvalid) {
			t.Errorf("%s: expected ErrPreviewInvalid, got %v", tc.name, tc.err)
		}
	}
}

func TestHashSamplesKeepsTheEndOfEachField(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		name string
		a, b []ExistingSample
	}{
		{"sample_id and id", []ExistingSample{{SampleID: "A1", ID: 2}}, []ExistingSample{{SampleID: "A", ID: 12}}},
		{"id and the next sample_id", []ExistingSample{{SampleID: "0", ID: 11}, {SampleID: "B", ID: 2}}, []ExistingSample{{SampleID: "0", ID: 1}, {SampleID: "1B", ID: 2}}},
	} {
		if hashSamples(tc.a) == hashSamples(tc.b) {
			t.Errorf("%s: %+v and %+v have the same hash", tc.name, tc.a, tc.b)
		}
	}
}

// legacyPreviewToken is what a deployment before the row count signed.
func legacyPreviewToken(signer *platform.HMACSigner, userID int64, mode Mode, file importFile, dups []ExistingSample, now time.Time) string {
	return signer.Sign(struct {
		UID  int64  `json:"uid"`
		Mod  Mode   `json:"mod"`
		FSHA string `json:"fsha"`
		DSHA string `json:"dsha"`
		Exp  int64  `json:"exp"`
	}{UID: userID, Mod: mode, FSHA: hex.EncodeToString(file.sha256[:]), DSHA: hashSamples(dups), Exp: now.Add(15 * time.Minute).Unix()})
}
