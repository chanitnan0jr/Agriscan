package snapshot

import (
	"encoding/json"
	"testing"

	"github.com/agriscan-pro/agriscan/backend/internal/dashboard"
)

func TestPayloadAndManifestJSONShape(t *testing.T) {
	payload := Payload{SchemaVersion: 2, SnapshotID: "id", GeneratedAt: "g", ExpiresAt: "e", Sections: dashboard.BuildSections(nil, dashboard.FilterOptions{})}
	var decoded map[string]json.RawMessage
	if err := json.Unmarshal([]byte(mustJSON(t, payload)), &decoded); err != nil {
		t.Fatal(err)
	}
	for _, key := range []string{"schema_version", "snapshot_id", "generated_at", "data_through", "expires_at", "sections", "weather"} {
		if _, ok := decoded[key]; !ok {
			t.Errorf("payload missing %q", key)
		}
	}
	if len(decoded) != 7 || string(decoded["data_through"]) != "null" || string(decoded["weather"]) != "null" {
		t.Errorf("payload keys = %d, data_through %s, weather %s", len(decoded), decoded["data_through"], decoded["weather"])
	}
	if got := mustJSON(t, Manifest{SchemaVersion: 2, SnapshotID: "i", GeneratedAt: "g", ExpiresAt: "e", SnapshotURL: "/v2/versions/i.json", ChecksumSHA256: "c"}); got !=
		`{"schema_version":2,"snapshot_id":"i","generated_at":"g","expires_at":"e","snapshot_url":"/v2/versions/i.json","checksum_sha256":"c"}` {
		t.Errorf("manifest = %s", got)
	}
}

func mustJSON(t *testing.T, v any) string {
	t.Helper()
	b, err := json.Marshal(v)
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	return string(b)
}
