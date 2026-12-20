package backup

import (
	"fmt"
	"os"
	"time"
)

// MarkerTrigger returns a Trigger that writes a request marker file for the host to pick up.
// The host only tests for the file's existence and deletes it; the content is informational.
func MarkerTrigger(path string, now func() time.Time) Trigger {
	return func() error {
		if err := os.WriteFile(path, []byte(now().UTC().Format(time.RFC3339)+"\n"), 0o600); err != nil {
			return fmt.Errorf("write backup request marker: %w", err)
		}
		return nil
	}
}
