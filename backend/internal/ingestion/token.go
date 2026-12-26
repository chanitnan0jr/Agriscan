package ingestion

import (
	"cmp"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/agriscan-pro/agriscan/backend/internal/platform"
)

const defaultPreviewTTL = 15 * time.Minute

// ErrPreviewInvalid indicates an expired, tampered, or mismatched preview confirmation token.
var ErrPreviewInvalid = errors.New("preview token is invalid or expired")

type previewClaims struct {
	UID  int64  `json:"uid"`
	Mod  Mode   `json:"mod"`
	FSHA string `json:"fsha"`
	Ext  string `json:"ext"`
	Rows int    `json:"rows"`
	DSHA string `json:"dsha"`
	Exp  int64  `json:"exp"`
}

func issuePreviewToken(signer *platform.HMACSigner, ttl time.Duration, userID int64, mode Mode, file importFile, duplicates []ExistingSample, rows int, now time.Time) string {
	return signer.Sign(previewClaims{
		UID:  userID,
		Mod:  mode,
		FSHA: hex.EncodeToString(file.sha256[:]),
		Ext:  file.ext,
		Rows: rows,
		DSHA: hashSamples(duplicates),
		Exp:  now.Add(cmp.Or(max(0, ttl), defaultPreviewTTL)).Unix(),
	})
}

// verifyPreviewToken checks the signature, user, mode, file and expiry, and returns the signed claims.
func verifyPreviewToken(signer *platform.HMACSigner, token string, userID int64, mode Mode, file importFile, now time.Time) (previewClaims, error) {
	var claims previewClaims
	if err := signer.Verify(token, &claims); err != nil {
		return previewClaims{}, ErrPreviewInvalid
	}
	if now.Unix() >= claims.Exp ||
		claims.UID != userID ||
		claims.Mod != mode ||
		claims.FSHA != hex.EncodeToString(file.sha256[:]) ||
		claims.Ext != file.ext { // also refuses a token of an older version, which holds neither this nor the rows
		return previewClaims{}, ErrPreviewInvalid
	}
	return claims, nil
}

// matchesDuplicates reports whether the confirmed IDs, as normalizeIDSet returns them, still name the samples the
// preview found. existing holds the samples found now; one that is gone counts as id 0, which no sample has.
func (c previewClaims) matchesDuplicates(confirmedIDs []string, existing map[string]ExistingSample) bool {
	var rows []ExistingSample
	for _, id := range confirmedIDs {
		rows = append(rows, ExistingSample{ID: existing[id].ID, SampleID: id})
	}
	return c.DSHA == hashSamples(rows)
}

// normalizeIDSet trims blanks, drops empty IDs, and sorts and removes doubles.
func normalizeIDSet(ids []string) []string {
	norm := make([]string, 0, len(ids))
	for _, id := range ids {
		if t := strings.TrimSpace(id); t != "" {
			norm = append(norm, t)
		}
	}
	slices.Sort(norm)
	return slices.Compact(norm)
}

// hashSamples hashes each distinct sample row as sample_id, NUL, samples.id, NUL in sorted order.
func hashSamples(rows []ExistingSample) string {
	sorted := slices.SortedFunc(slices.Values(rows), func(a, b ExistingSample) int {
		return cmp.Or(strings.Compare(a.SampleID, b.SampleID), cmp.Compare(a.ID, b.ID))
	})
	h := sha256.New()
	for _, row := range slices.Compact(sorted) {
		h.Write([]byte(row.SampleID))
		h.Write([]byte{0})
		h.Write([]byte(strconv.FormatInt(row.ID, 10)))
		h.Write([]byte{0})
	}
	return hex.EncodeToString(h.Sum(nil))
}
