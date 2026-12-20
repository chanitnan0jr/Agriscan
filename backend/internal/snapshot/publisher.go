package snapshot

import (
	"context"
	"fmt"
	"io"
	"os"
	"path/filepath"
)

// Release is one snapshot ready to publish: the immutable version file and the manifest that points at it.
type Release struct {
	ID       string
	Payload  []byte
	Manifest []byte
}

// Publisher delivers a Release. Implementations must make the version file durable before the manifest.
type Publisher interface {
	Publish(ctx context.Context, rel Release) error
}

// StreamPublisher writes only the version payload to w. The release host uploads it and writes the
// manifest after verifying it (infra/aws/publish-snapshot).
type StreamPublisher struct{ w io.Writer }

// NewStreamPublisher returns a StreamPublisher writing to w.
func NewStreamPublisher(w io.Writer) *StreamPublisher { return &StreamPublisher{w: w} }

// Publish writes the payload bytes unchanged.
func (p *StreamPublisher) Publish(_ context.Context, rel Release) error {
	if _, err := p.w.Write(rel.Payload); err != nil {
		return fmt.Errorf("write payload: %w", err)
	}
	return nil
}

// DirPublisher writes versions/<id>.json and then manifest.json under dir, for local dry runs.
type DirPublisher struct{ dir string }

// NewDirPublisher returns a DirPublisher rooted at dir.
func NewDirPublisher(dir string) *DirPublisher { return &DirPublisher{dir: dir} }

// Publish writes the version file first and the manifest last.
func (p *DirPublisher) Publish(ctx context.Context, rel Release) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	versions := filepath.Join(p.dir, "versions")
	if err := os.MkdirAll(versions, 0o750); err != nil {
		return fmt.Errorf("create snapshot dir: %w", err)
	}
	if err := os.WriteFile(filepath.Join(versions, rel.ID+".json"), rel.Payload, 0o600); err != nil {
		return fmt.Errorf("write version file: %w", err)
	}
	if err := os.WriteFile(filepath.Join(p.dir, "manifest.json"), rel.Manifest, 0o600); err != nil {
		return fmt.Errorf("write manifest: %w", err)
	}
	return nil
}
