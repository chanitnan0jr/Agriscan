package snapshot

import (
	"bytes"
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

type failWriter struct{}

func (failWriter) Write([]byte) (int, error) { return 0, errors.New("pipe closed") }

func TestStreamPublisherWritesOnlyThePayload(t *testing.T) {
	var buf bytes.Buffer
	rel := Release{ID: "x", Payload: []byte(`{"a":1}`), Manifest: []byte(`{"m":1}`)}
	if err := NewStreamPublisher(&buf).Publish(t.Context(), rel); err != nil {
		t.Fatal(err)
	}
	if buf.String() != `{"a":1}` {
		t.Fatalf("stdout = %q, want only the payload bytes", buf.String())
	}
	if err := NewStreamPublisher(failWriter{}).Publish(t.Context(), rel); err == nil || !strings.Contains(err.Error(), "write payload: pipe closed") {
		t.Fatalf("err = %v", err)
	}
}

func TestDirPublisherWritesVersionThenManifest(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "out")
	rel := Release{ID: "abc", Payload: []byte("payload"), Manifest: []byte("manifest")}
	if err := NewDirPublisher(dir).Publish(t.Context(), rel); err != nil {
		t.Fatal(err)
	}
	version, _ := os.ReadFile(filepath.Join(dir, "versions", "abc.json"))
	manifest, _ := os.ReadFile(filepath.Join(dir, "manifest.json"))
	if string(version) != "payload" || string(manifest) != "manifest" {
		t.Fatalf("version %q manifest %q", version, manifest)
	}
}

func TestDirPublisherErrors(t *testing.T) {
	rel := Release{ID: "abc", Payload: []byte("p"), Manifest: []byte("m")}
	cancelled, cancel := context.WithCancel(t.Context())
	cancel()
	if err := NewDirPublisher(t.TempDir()).Publish(cancelled, rel); !errors.Is(err, context.Canceled) {
		t.Fatalf("err = %v, want context canceled", err)
	}

	file := filepath.Join(t.TempDir(), "file")
	_ = os.WriteFile(file, nil, 0o600)
	if err := NewDirPublisher(file).Publish(t.Context(), rel); err == nil || !strings.Contains(err.Error(), "create snapshot dir") {
		t.Fatalf("err = %v", err)
	}

	// A directory squatting on the version file name makes the first write fail; the manifest must not be written.
	dir := t.TempDir()
	_ = os.MkdirAll(filepath.Join(dir, "versions", "abc.json"), 0o750)
	if err := NewDirPublisher(dir).Publish(t.Context(), rel); err == nil || !strings.Contains(err.Error(), "write version file") {
		t.Fatalf("err = %v", err)
	}
	if _, err := os.Stat(filepath.Join(dir, "manifest.json")); !os.IsNotExist(err) {
		t.Fatalf("manifest written after failed version write: %v", err)
	}

	dir = t.TempDir()
	_ = os.MkdirAll(filepath.Join(dir, "manifest.json"), 0o750)
	if err := NewDirPublisher(dir).Publish(t.Context(), rel); err == nil || !strings.Contains(err.Error(), "write manifest") {
		t.Fatalf("err = %v", err)
	}
}
