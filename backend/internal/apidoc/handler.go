// Package apidoc serves the hand-written OpenAPI description of this API to signed-in users.
package apidoc

import (
	"bytes"
	"crypto/sha256"
	_ "embed" // openapi.json
	"encoding/hex"
	"net/http"
	"time"

	"github.com/agriscan-pro/agriscan/backend/internal/platform"
	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
)

//go:embed openapi.json
var spec []byte

// etag changes exactly when the document does, so a browser asks again only to hear "304".
var etag = func() string {
	sum := sha256.Sum256(spec)
	return `"` + hex.EncodeToString(sum[:16]) + `"`
}()

// Spec returns a copy of the document.
func Spec() []byte {
	return bytes.Clone(spec)
}

// Register mounts GET /api/v1/openapi.json. Any signed-in user may read it, so it needs no RBAC action.
func Register(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/v1/openapi.json", serve)
}

func serve(w http.ResponseWriter, r *http.Request) {
	if _, ok := rbac.IdentityFromContext(r.Context()); !ok {
		platform.WriteProblem(w, r, http.StatusUnauthorized, "MISSING_TOKEN", "authentication is required")
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "private, no-cache")
	w.Header().Set("ETag", etag)
	http.ServeContent(w, r, "", time.Time{}, bytes.NewReader(spec)) // answers If-None-Match and HEAD
}
