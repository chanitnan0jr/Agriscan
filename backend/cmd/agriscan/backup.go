package main

import (
	"fmt"
	"log/slog"
	"os"
	"strings"
	"time"

	"github.com/agriscan-pro/agriscan/backend/internal/backup"
	"github.com/agriscan-pro/agriscan/backend/internal/ingestion"
)

// backupFromEnv wires the on-demand backup request. BACKUP_REQUEST_FILE unset disables it (local
// development) and returns a nil requester. The returned stop flushes a pending request on shutdown.
func backupFromEnv(logger *slog.Logger) (ingestion.BackupRequester, func(), error) {
	path := strings.TrimSpace(os.Getenv("BACKUP_REQUEST_FILE"))
	if path == "" {
		return nil, func() {}, nil
	}
	delay, err := resolveDuration("BACKUP_DEBOUNCE", os.Getenv("BACKUP_DEBOUNCE"))
	if err != nil {
		return nil, nil, err
	}
	maxWait, err := resolveDuration("BACKUP_MAX_WAIT", os.Getenv("BACKUP_MAX_WAIT"))
	if err != nil {
		return nil, nil, err
	}
	d := backup.NewDebouncer(backup.Config{Delay: delay, MaxWait: maxWait}, backup.MarkerTrigger(path, time.Now), func(err error) {
		logger.Error("backup request failed", "error", err)
	})
	return d, d.Close, nil
}

// resolveDuration parses an optional positive Go duration; blank means the package default (zero).
func resolveDuration(name, raw string) (time.Duration, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return 0, nil
	}
	d, err := time.ParseDuration(trimmed)
	if err != nil || d <= 0 {
		return 0, fmt.Errorf("invalid %s %q: must be a positive duration such as 5m", name, trimmed)
	}
	return d, nil
}
