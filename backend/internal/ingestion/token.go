package ingestion

import (
	"cmp"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"slices"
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

func issuePreviewToken(signer *platform.HMACSigner, ttl time.Duration, userID int64, mode Mode, file importFile, dupIDs []string, rows int, now time.Time) string {
	return signer.Sign(previewClaims{
		UID:  userID,
		Mod:  mode,
		FSHA: hex.EncodeToString(file.sha256[:]),
		Ext:  file.ext,
		Rows: rows,
		DSHA: hashIDSet(dupIDs),
		Exp:  now.Add(cmp.Or(max(0, ttl), defaultPreviewTTL)).Unix(),
	})
}

// verifyPreviewToken returns the number of rows the preview counted in file.
func verifyPreviewToken(signer *platform.HMACSigner, token string, userID int64, mode Mode, file importFile, confirmedIDs []string, now time.Time) (int, error) {
	var claims previewClaims
	if err := signer.Verify(token, &claims); err != nil {
		return 0, ErrPreviewInvalid
	}
	if now.Unix() >= claims.Exp ||
		claims.UID != userID ||
		claims.Mod != mode ||
		claims.FSHA != hex.EncodeToString(file.sha256[:]) ||
		claims.Ext != file.ext || // also refuses a token of an older version, which holds neither this nor the rows
		claims.DSHA != hashIDSet(confirmedIDs) {
		return 0, ErrPreviewInvalid
	}
	return claims.Rows, nil
}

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

func hashIDSet(ids []string) string {
	h := sha256.New()
	for _, id := range normalizeIDSet(ids) {
		h.Write([]byte(id))
		h.Write([]byte{0})
	}
	return hex.EncodeToString(h.Sum(nil))
}
