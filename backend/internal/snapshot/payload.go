// Package snapshot builds and publishes the Public Snapshot v2 dashboard payload.
package snapshot

import (
	"encoding/json"
	"time"

	"github.com/agriscan-pro/agriscan/backend/internal/dashboard"
)

// SchemaVersion is the Public Snapshot contract version written to the manifest and payload.
const SchemaVersion = 2

// Payload is the immutable versions/<id>.json document read by the public dashboard.
type Payload struct {
	SchemaVersion int                `json:"schema_version"`
	SnapshotID    string             `json:"snapshot_id"`
	GeneratedAt   string             `json:"generated_at"`
	DataThrough   *time.Time         `json:"data_through"`
	ExpiresAt     string             `json:"expires_at"`
	Sections      dashboard.Sections `json:"sections"`
	Weather       json.RawMessage    `json:"weather"`
}

// Manifest is the small manifest.json pointer, written only after the version file exists.
type Manifest struct {
	SchemaVersion  int    `json:"schema_version"`
	SnapshotID     string `json:"snapshot_id"`
	GeneratedAt    string `json:"generated_at"`
	ExpiresAt      string `json:"expires_at"`
	SnapshotURL    string `json:"snapshot_url"`
	ChecksumSHA256 string `json:"checksum_sha256"`
}
