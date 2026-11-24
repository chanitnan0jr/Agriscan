package platform

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"strings"
)

// ErrInvalidSignature indicates a malformed or unauthenticated HMAC token.
var ErrInvalidSignature = errors.New("invalid token signature")

// HMACSigner signs and verifies compact base64url(JSON).base64url(HMAC-SHA256) tokens.
type HMACSigner struct {
	secret []byte
}

// NewHMACSigner constructs an HMACSigner requiring at least 32 non-whitespace characters.
func NewHMACSigner(secret string) (*HMACSigner, error) {
	trimmed := strings.TrimSpace(secret)
	if len(trimmed) < 32 {
		return nil, errors.New("token secret must be at least 32 characters")
	}
	return &HMACSigner{secret: []byte(trimmed)}, nil
}

// Sign encodes payload as JSON and appends its HMAC-SHA256 signature.
func (s *HMACSigner) Sign(payload any) string {
	raw, _ := json.Marshal(payload)
	enc := base64.RawURLEncoding.EncodeToString(raw)
	return enc + "." + s.mac(enc)
}

// Verify checks raw's HMAC-SHA256 signature and decodes the JSON payload into dst.
func (s *HMACSigner) Verify(raw string, dst any) error {
	enc, sig, ok := strings.Cut(strings.TrimSpace(raw), ".")
	if !ok || enc == "" || !hmac.Equal([]byte(sig), []byte(s.mac(enc))) {
		return ErrInvalidSignature
	}
	payload, err := base64.RawURLEncoding.DecodeString(enc)
	if err != nil || json.Unmarshal(payload, dst) != nil {
		return ErrInvalidSignature
	}
	return nil
}

func (s *HMACSigner) mac(enc string) string {
	h := hmac.New(sha256.New, s.secret)
	_, _ = h.Write([]byte(enc))
	return base64.RawURLEncoding.EncodeToString(h.Sum(nil))
}
