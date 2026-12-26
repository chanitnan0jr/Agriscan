package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/agriscan-pro/agriscan/backend/internal/samples"
	"github.com/agriscan-pro/agriscan/backend/internal/snapshot"
	"github.com/agriscan-pro/agriscan/backend/internal/testdb"
	"github.com/agriscan-pro/agriscan/backend/internal/weather"
)

type stubWeatherStore struct {
	filter samples.QueryFilter
	entry  *weather.CachedEntry
	err    error
}

func (s *stubWeatherStore) ResolveScopeStats(_ context.Context, f samples.QueryFilter) (string, *time.Time, error) {
	s.filter = f
	return "Bangkok", nil, s.err
}
func (s *stubWeatherStore) GetCache(context.Context, string) (*weather.CachedEntry, error) {
	return s.entry, nil
}
func (*stubWeatherStore) UpsertCache(context.Context, string, []byte, time.Time) error { return nil }

type failingWeatherClient struct{}

func (failingWeatherClient) FetchHourly(context.Context, float64, float64, string, string) (weather.HourlyParameters, error) {
	return weather.HourlyParameters{}, errors.New("nasa down")
}

func TestWeatherAdapter(t *testing.T) {
	store := &stubWeatherStore{}
	adapter := weatherAdapter{svc: weather.NewService(store, failingWeatherClient{}, weather.Config{})}
	raw, err := adapter.ProvinceWeather(t.Context(), "Chiang Mai", time.Date(2026, 3, 31, 0, 0, 0, 0, time.UTC))
	if err != nil {
		t.Fatal(err)
	}
	if string(raw) != `{"status":"unavailable","data":null}` {
		t.Fatalf("weather = %s", raw)
	}
	if got := store.filter; len(got.Province) != 1 || got.Province[0] != "Chiang Mai" || got.Scope.Scope != "lab_all_samples" ||
		got.To == nil || !got.To.Equal(time.Date(2026, 3, 31, 0, 0, 0, 0, time.UTC)) {
		t.Fatalf("weather filter = %+v", got)
	}

	// A cached payload takes the requested day as its window end.
	payload, _ := json.Marshal(weather.Data{})
	store.entry = &weather.CachedEntry{Payload: payload, ExpiresAt: time.Now().Add(time.Hour)}
	raw, err = adapter.ProvinceWeather(t.Context(), "Chiang Mai", time.Date(2026, 4, 30, 0, 0, 0, 0, time.UTC))
	if err != nil {
		t.Fatal(err)
	}
	var resp weather.Response
	if err := json.Unmarshal(raw, &resp); err != nil || resp.Data == nil || resp.Data.Window.End != "2026-04-30" {
		t.Fatalf("weather with cache = %s, %v", raw, err)
	}

	store.err = errors.New("db down")
	if _, err := adapter.ProvinceWeather(t.Context(), "Chiang Mai", time.Date(2026, 3, 31, 0, 0, 0, 0, time.UTC)); !errors.Is(err, store.err) {
		t.Fatalf("err = %v", err)
	}
}

func TestParseSnapshotOptions(t *testing.T) {
	t.Setenv("SNAPSHOT_TTL", "")
	t.Setenv("SNAPSHOT_PREFIX", "")
	got, err := parseSnapshotOptions([]string{"--stdout"})
	if err != nil || got != (snapshotOptions{stdout: true, prefix: "v2", weather: true}) {
		t.Fatalf("defaults = %+v, %v", got, err)
	}

	t.Setenv("SNAPSHOT_TTL", "90m")
	t.Setenv("SNAPSHOT_PREFIX", "/public/v2/")
	got, err = parseSnapshotOptions([]string{"--out-dir", "/tmp/x", "--weather=false"})
	if err != nil || got != (snapshotOptions{outDir: "/tmp/x", prefix: "public/v2", ttl: 90 * time.Minute}) {
		t.Fatalf("env = %+v, %v", got, err)
	}
	got, _ = parseSnapshotOptions([]string{"--stdout", "--ttl", "5m", "--prefix", "p"})
	if got.ttl != 5*time.Minute || got.prefix != "p" {
		t.Fatalf("flags override env: %+v", got)
	}

	for _, tc := range []struct {
		name, ttlEnv string
		args         []string
		want         string
	}{
		{"neither target", "", nil, "exactly one of"},
		{"both targets", "", []string{"--stdout", "--out-dir", "x"}, "exactly one of"},
		{"stray argument", "", []string{"--stdout", "extra"}, "exactly one of"},
		{"unknown flag", "", []string{"--nope"}, "flag provided but not defined"},
		{"negative ttl", "", []string{"--stdout", "--ttl=-1s"}, "--ttl must not be negative"},
		{"bad ttl env", "soon", []string{"--stdout"}, "invalid SNAPSHOT_TTL"},
		{"zero ttl env", "0s", []string{"--stdout"}, "invalid SNAPSHOT_TTL"},
	} {
		t.Setenv("SNAPSHOT_TTL", tc.ttlEnv)
		if _, err := parseSnapshotOptions(tc.args); err == nil || !strings.Contains(err.Error(), tc.want) {
			t.Errorf("%s: err = %v, want %q", tc.name, err, tc.want)
		}
	}
}

func TestRunSnapshotValidation(t *testing.T) {
	t.Setenv("WEATHER_MAX_WINDOW_DAYS", "")
	var out bytes.Buffer
	for _, args := range [][]string{nil, {"verify"}} {
		if err := runSnapshot(t.Context(), args, &out); err == nil || !strings.Contains(err.Error(), "usage: agriscan snapshot publish") {
			t.Fatalf("args %v: err = %v", args, err)
		}
	}
	if err := run(t.Context(), []string{"snapshot"}); err == nil || !strings.Contains(err.Error(), "usage: agriscan snapshot publish") {
		t.Fatalf("run snapshot: %v", err)
	}
	if err := runSnapshot(t.Context(), []string{"publish"}, &out); err == nil || !strings.Contains(err.Error(), "exactly one of") {
		t.Fatalf("err = %v", err)
	}
	t.Setenv("DATABASE_URL", "")
	if err := runSnapshot(t.Context(), []string{"publish", "--stdout"}, &out); err == nil || !strings.Contains(err.Error(), "DATABASE_URL is required") {
		t.Fatalf("err = %v", err)
	}
	t.Setenv("DATABASE_URL", "://invalid-dsn")
	if err := runSnapshot(t.Context(), []string{"publish", "--stdout"}, &out); err == nil || !strings.Contains(err.Error(), "connect db") {
		t.Fatalf("err = %v", err)
	}
	for _, raw := range []string{"abc", "0", "367"} {
		t.Run(raw, func(t *testing.T) {
			t.Setenv("WEATHER_MAX_WINDOW_DAYS", raw)
			for _, weatherFlag := range []string{"--weather=true", "--weather=false"} {
				want := `invalid WEATHER_MAX_WINDOW_DAYS "` + raw + `": must be an integer between 1 and 366`
				if err := runSnapshot(t.Context(), []string{"publish", "--stdout", weatherFlag}, &out); err == nil || err.Error() != want {
					t.Errorf("%s: got %v, want %q before DB setup", weatherFlag, err, want)
				}
			}
		})
	}
	if out.Len() != 0 {
		t.Fatalf("stdout must stay empty on failure, got %q", out.String())
	}
}

func requireSnapshotDB(t *testing.T) {
	t.Helper()
	_, dsn := testdb.New(t)
	t.Setenv("DATABASE_URL", dsn)
}

func TestRunSnapshotPublishesToDirectoryAndStdout(t *testing.T) {
	requireSnapshotDB(t)
	t.Setenv("WEATHER_MAX_WINDOW_DAYS", "")
	t.Setenv("SNAPSHOT_TTL", "")
	t.Setenv("SNAPSHOT_PREFIX", "")
	// An unreachable weather endpoint must degrade, never fail the publish.
	t.Setenv("NASA_POWER_BASE_URL", "http://127.0.0.1:1/unreachable")

	dir := t.TempDir()
	var out bytes.Buffer
	if err := runSnapshot(t.Context(), []string{"publish", "--out-dir", dir, "--weather=false"}, &out); err != nil {
		t.Fatal(err)
	}
	var manifest snapshot.Manifest
	raw, err := os.ReadFile(filepath.Join(dir, "manifest.json"))
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(raw, &manifest); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(dir, "versions", manifest.SnapshotID+".json")); err != nil {
		t.Fatalf("version file missing: %v", err)
	}
	if manifest.SchemaVersion != 2 || !strings.Contains(out.String(), "published "+manifest.SnapshotID) {
		t.Fatalf("manifest %+v, stdout %q", manifest, out.String())
	}

	out.Reset()
	if err := runSnapshot(t.Context(), []string{"publish", "--stdout"}, &out); err != nil {
		t.Fatal(err)
	}
	var payload map[string]json.RawMessage
	if err := json.Unmarshal(out.Bytes(), &payload); err != nil {
		t.Fatalf("stdout is not a single JSON document: %v", err)
	}
	if string(payload["schema_version"]) != "2" || len(payload) != 7 {
		t.Fatalf("payload keys = %d, schema_version %s", len(payload), payload["schema_version"])
	}

	// A directory that cannot be created surfaces the publisher error and writes nothing to stdout.
	blocker := filepath.Join(t.TempDir(), "file")
	_ = os.WriteFile(blocker, nil, 0o600)
	out.Reset()
	if err := runSnapshot(t.Context(), []string{"publish", "--out-dir", blocker, "--weather=false"}, &out); err == nil || !strings.Contains(err.Error(), "publish snapshot") {
		t.Fatalf("err = %v", err)
	}
}

func TestRunSnapshotPublishesWeatherWindow(t *testing.T) {
	pool, dsn := testdb.New(t)
	t.Setenv("DATABASE_URL", dsn)
	t.Setenv("SNAPSHOT_TTL", "")
	t.Setenv("SNAPSHOT_PREFIX", "")
	t.Setenv("WEATHER_MAX_WINDOW_DAYS", "")
	if err := os.Unsetenv("WEATHER_MAX_WINDOW_DAYS"); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(t.Context(), `INSERT INTO samples (sample_id, sub_type, region, province, collection_date)
		SELECT 'LAB-' || n, 'Rice', 'Central', 'Bangkok', DATE '2020-03-10' FROM generate_series(1, 5) n`); err != nil {
		t.Fatal(err)
	}
	nasa := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = io.WriteString(w, `{"properties":{"parameter":{"T2M":{"2020033100":25}}}}`)
	}))
	t.Cleanup(nasa.Close)
	t.Setenv("NASA_POWER_BASE_URL", nasa.URL)

	for _, tc := range []struct {
		name, setting, start string
		maxDays              int
	}{
		{"unset", "", "2020-03-02", 30},
		{"configured", "14", "2020-03-18", 14},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if tc.setting != "" {
				t.Setenv("WEATHER_MAX_WINDOW_DAYS", tc.setting)
			}
			assertPublishedWeatherWindow(t, weather.Window{Start: tc.start, End: "2020-03-31", MaxDays: tc.maxDays})
		})
	}
}

func assertPublishedWeatherWindow(t *testing.T, want weather.Window) {
	t.Helper()
	dir := t.TempDir()
	if err := runSnapshot(t.Context(), []string{"publish", "--out-dir", dir}, io.Discard); err != nil {
		t.Fatal(err)
	}
	files, err := filepath.Glob(filepath.Join(dir, "versions", "*.json"))
	if err != nil || len(files) != 1 {
		t.Fatalf("published files = %v, %v", files, err)
	}
	raw, err := os.ReadFile(files[0])
	if err != nil {
		t.Fatal(err)
	}
	var payload struct {
		Weather weather.Response `json:"weather"`
	}
	if err := json.Unmarshal(raw, &payload); err != nil || payload.Weather.Status != weather.StatusFresh ||
		payload.Weather.Data == nil || payload.Weather.Data.Window != want {
		t.Fatalf("published weather = %+v (data %+v), %v; want fresh window %+v", payload.Weather, payload.Weather.Data, err, want)
	}
}
