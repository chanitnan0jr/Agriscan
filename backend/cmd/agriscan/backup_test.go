package main

import (
	"bytes"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestBackupFromEnvDisabledWithoutPath(t *testing.T) {
	t.Setenv("BACKUP_REQUEST_FILE", "  ")
	req, stop, err := backupFromEnv(slog.Default())
	if err != nil || req != nil {
		t.Fatalf("req=%v err=%v, want nil requester", req, err)
	}
	stop()
}

func TestBackupFromEnvWritesMarkerOnShutdownFlush(t *testing.T) {
	path := filepath.Join(t.TempDir(), "request")
	t.Setenv("BACKUP_REQUEST_FILE", path)
	t.Setenv("BACKUP_DEBOUNCE", "1h")
	t.Setenv("BACKUP_MAX_WAIT", "2h")
	req, stop, err := backupFromEnv(slog.Default())
	if err != nil || req == nil {
		t.Fatalf("req=%v err=%v", req, err)
	}
	req.Request()
	if _, err := os.Stat(path); err == nil {
		t.Fatal("marker written before the debounce elapsed")
	}
	stop()
	if _, err := os.Stat(path); err != nil {
		t.Fatalf("shutdown did not flush the pending request: %v", err)
	}
}

func TestBackupFromEnvLogsMarkerFailure(t *testing.T) {
	t.Setenv("BACKUP_REQUEST_FILE", filepath.Join(t.TempDir(), "missing", "request"))
	var buf bytes.Buffer
	req, stop, err := backupFromEnv(slog.New(slog.NewTextHandler(&buf, nil)))
	if err != nil {
		t.Fatal(err)
	}
	req.Request()
	stop()
	if !strings.Contains(buf.String(), "backup request failed") {
		t.Fatalf("log = %q", buf.String())
	}
}

func TestBackupFromEnvRejectsBadDurations(t *testing.T) {
	t.Setenv("BACKUP_REQUEST_FILE", filepath.Join(t.TempDir(), "request"))
	for _, name := range []string{"BACKUP_DEBOUNCE", "BACKUP_MAX_WAIT"} {
		for _, bad := range []string{"soon", "0", "-5m"} {
			t.Setenv(name, bad)
			if _, _, err := backupFromEnv(slog.Default()); err == nil || !strings.Contains(err.Error(), "invalid "+name) {
				t.Fatalf("%s=%q err=%v", name, bad, err)
			}
		}
		t.Setenv(name, "")
	}
}

func TestResolveDuration(t *testing.T) {
	if d, err := resolveDuration("X", " "); d != 0 || err != nil {
		t.Fatalf("blank = %v, %v", d, err)
	}
	if d, err := resolveDuration("X", "90s"); d != 90*time.Second || err != nil {
		t.Fatalf("90s = %v, %v", d, err)
	}
}
