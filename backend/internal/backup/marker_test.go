package backup

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestMarkerTriggerWritesTimestamp(t *testing.T) {
	path := filepath.Join(t.TempDir(), "request")
	now := func() time.Time { return time.Date(2026, 1, 2, 3, 4, 5, 0, time.FixedZone("x", 7*3600)) }
	if err := MarkerTrigger(path, now)(); err != nil {
		t.Fatal(err)
	}
	got, err := os.ReadFile(path)
	if err != nil || string(got) != "2026-01-01T20:04:05Z\n" {
		t.Fatalf("content = %q err = %v", got, err)
	}
	info, _ := os.Stat(path)
	if info.Mode().Perm() != 0o600 {
		t.Fatalf("mode = %v", info.Mode().Perm())
	}
}

func TestMarkerTriggerOverwritesExistingMarker(t *testing.T) {
	path := filepath.Join(t.TempDir(), "request")
	if err := os.WriteFile(path, []byte("old content that is longer than the new one"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := MarkerTrigger(path, time.Now)(); err != nil {
		t.Fatal(err)
	}
	got, _ := os.ReadFile(path)
	if strings.Contains(string(got), "old") {
		t.Fatalf("stale content: %q", got)
	}
}

func TestMarkerTriggerReportsWriteFailure(t *testing.T) {
	path := filepath.Join(t.TempDir(), "missing-dir", "request")
	err := MarkerTrigger(path, time.Now)()
	if err == nil || !errors.Is(err, os.ErrNotExist) || !strings.Contains(err.Error(), "backup request marker") {
		t.Fatalf("err = %v", err)
	}
}
