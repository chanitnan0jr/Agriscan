package snapshot

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/agriscan-pro/agriscan/backend/internal/dashboard"
	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
	"github.com/agriscan-pro/agriscan/backend/internal/samples"
	"github.com/agriscan-pro/agriscan/backend/internal/testdb"
)

type fakeSource struct {
	rows       []dashboard.SampleRow
	options    dashboard.FilterOptions
	rowsErr    error
	optionsErr error
	scopes     []rbac.DataScope
}

func (f *fakeSource) LoadFilterOptions(_ context.Context, scope rbac.ScopeFilter) (dashboard.FilterOptions, error) {
	f.scopes = append(f.scopes, scope.Scope)
	return f.options, f.optionsErr
}

func (f *fakeSource) LoadSamples(_ context.Context, q samples.QueryFilter) ([]dashboard.SampleRow, error) {
	f.scopes = append(f.scopes, q.Scope.Scope)
	return f.rows, f.rowsErr
}

type fakePublisher struct {
	got Release
	err error
}

func (f *fakePublisher) Publish(_ context.Context, rel Release) error {
	f.got = rel
	return f.err
}

type fakeWeather struct {
	raw       json.RawMessage
	through   time.Time
	err       error
	provinces []string
}

func (f *fakeWeather) ProvinceWeather(_ context.Context, province string, through time.Time) (json.RawMessage, error) {
	f.provinces = append(f.provinces, province)
	f.through = through
	return f.raw, f.err
}

var fixedNow = time.Date(2026, 5, 4, 3, 2, 1, 987, time.FixedZone("ICT", 7*3600))

func richSource() *fakeSource {
	return &fakeSource{
		rows: append(group("North", "Chiang Mai", "Corn", 20, 10), group("East", "Rayong", "Rice", 10, 0)...),
		options: dashboard.FilterOptions{
			Commodities: []string{"Corn", "Rice"},
			DateRange:   &dashboard.DateRange{From: "2026-01-02", To: "2026-03-10"},
		},
	}
}

func TestServicePublishBuildsReleaseThatMatchesTheContract(t *testing.T) {
	src, pub := richSource(), &fakePublisher{}
	weather := &fakeWeather{raw: json.RawMessage(`{"status":"fresh","data":{"location":{"label":"Chiang Mai"}}}`)}
	svc := NewService(src, weather, pub, Config{TTL: 90 * time.Minute, Prefix: "public/v2", Now: func() time.Time { return fixedNow }})

	rel, err := svc.Publish(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	if pub.got.ID != rel.ID || string(pub.got.Payload) != string(rel.Payload) {
		t.Fatalf("publisher received a different release: %+v", pub.got)
	}
	if !regexp.MustCompile(`^2026-05-03T20-02-01Z-[0-9a-f]{12}$`).MatchString(rel.ID) {
		t.Fatalf("snapshot id = %q", rel.ID)
	}

	var payload map[string]any
	if err := json.Unmarshal(rel.Payload, &payload); err != nil {
		t.Fatal(err)
	}
	if payload["schema_version"] != float64(2) || payload["snapshot_id"] != rel.ID ||
		payload["generated_at"] != "2026-05-03T20:02:01Z" || payload["expires_at"] != "2026-05-03T21:32:01Z" ||
		payload["data_through"] != "2026-03-31T00:00:00Z" {
		t.Fatalf("payload header = %v", payload)
	}
	if w, _ := payload["weather"].(map[string]any); w["status"] != "fresh" {
		t.Fatalf("weather = %v", payload["weather"])
	}
	wantThrough := time.Date(2026, 3, 31, 0, 0, 0, 0, time.UTC)
	if len(weather.provinces) != 1 || weather.provinces[0] != "Chiang Mai" || !weather.through.Equal(wantThrough) || weather.through.Location() != time.UTC {
		t.Fatalf("weather requested for %v on %v, want the largest published province on data_through %v", weather.provinces, weather.through, wantThrough)
	}

	var manifest Manifest
	if err := json.Unmarshal(rel.Manifest, &manifest); err != nil {
		t.Fatal(err)
	}
	sum := sha256.Sum256(rel.Payload)
	if manifest.ChecksumSHA256 != hex.EncodeToString(sum[:]) || manifest.SnapshotID != rel.ID ||
		manifest.SnapshotURL != "/public/v2/versions/"+rel.ID+".json" || manifest.SchemaVersion != 2 ||
		manifest.GeneratedAt != "2026-05-03T20:02:01Z" || manifest.ExpiresAt != "2026-05-03T21:32:01Z" {
		t.Fatalf("manifest = %+v", manifest)
	}
	for _, scope := range src.scopes {
		if scope != rbac.ScopeLabAllSamples {
			t.Fatalf("snapshot read with scope %q", scope)
		}
	}
}

func TestServicePublishIDDependsOnContent(t *testing.T) {
	cfg := Config{Now: func() time.Time { return fixedNow }}
	a, _ := NewService(richSource(), nil, &fakePublisher{}, cfg).Publish(t.Context())
	again, _ := NewService(richSource(), nil, &fakePublisher{}, cfg).Publish(t.Context())
	other := richSource()
	other.rows = append(other.rows, group("North", "Chiang Mai", "Corn", 1, 0)...)
	b, _ := NewService(other, nil, &fakePublisher{}, cfg).Publish(t.Context())
	if a.ID != again.ID || a.ID == b.ID {
		t.Fatalf("ids: %s %s %s", a.ID, again.ID, b.ID)
	}
}

func TestServiceDefaults(t *testing.T) {
	svc := NewService(richSource(), nil, &fakePublisher{}, Config{})
	if svc.ttl != DefaultTTL || svc.prefix != DefaultPrefix || svc.now == nil {
		t.Fatalf("defaults = %v %q", svc.ttl, svc.prefix)
	}
	before := time.Now().Add(-2 * time.Second)
	rel, err := svc.Publish(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	var m Manifest
	_ = json.Unmarshal(rel.Manifest, &m)
	generated, _ := time.Parse(time.RFC3339, m.GeneratedAt)
	expires, _ := time.Parse(time.RFC3339, m.ExpiresAt)
	if generated.Before(before) || expires.Sub(generated) != DefaultTTL || !strings.HasPrefix(m.SnapshotURL, "/v2/versions/") {
		t.Fatalf("manifest = %+v", m)
	}
}

func TestServiceWeatherDegradesWithoutBlockingPublish(t *testing.T) {
	pub := &fakePublisher{}
	rel, err := NewService(richSource(), &fakeWeather{err: errors.New("nasa down")}, pub, Config{}).Publish(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(rel.Payload), `"weather":{"status":"unavailable","data":null}`) {
		t.Fatalf("payload = %s", rel.Payload)
	}

	// No published province: no weather request and "weather": null.
	weather := &fakeWeather{raw: json.RawMessage(`{}`)}
	empty := &fakeSource{rows: group("North", "A", "Corn", 3, 0)}
	rel, err = NewService(empty, weather, pub, Config{}).Publish(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	var payload Payload
	_ = json.Unmarshal(rel.Payload, &payload)
	if len(weather.provinces) != 0 || string(payload.Weather) != "null" || payload.DataThrough != nil {
		t.Fatalf("weather %v %s data_through %v", weather.provinces, payload.Weather, payload.DataThrough)
	}

	// Nil weather source.
	rel, _ = NewService(richSource(), nil, pub, Config{}).Publish(t.Context())
	if !strings.Contains(string(rel.Payload), `"weather":null`) {
		t.Fatalf("payload = %s", rel.Payload)
	}
}

func TestServiceWeatherEndsOnDataThroughAndWithoutItIsUnavailable(t *testing.T) {
	t.Parallel()
	// The month end is capped at today and passed to the weather lookup.
	cappedNow := time.Date(2026, 3, 15, 12, 0, 0, 0, time.UTC)
	weather := &fakeWeather{raw: json.RawMessage(`{"status":"fresh","data":{"window":{"end":"ignored"}}}`)}
	src := richSource()
	src.options.DateRange = &dashboard.DateRange{From: "2026-01-02", To: "2026-03-10"}
	rel, err := NewService(src, weather, &fakePublisher{}, Config{Now: func() time.Time { return cappedNow }}).Publish(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	var payload Payload
	if err := json.Unmarshal(rel.Payload, &payload); err != nil {
		t.Fatal(err)
	}
	if payload.DataThrough == nil || payload.DataThrough.Format(time.RFC3339) != "2026-03-15T00:00:00Z" ||
		!weather.through.Equal(time.Date(2026, 3, 15, 0, 0, 0, 0, time.UTC)) || weather.through.Location() != time.UTC {
		t.Fatalf("data_through=%v weather day=%v, want the capped day", payload.DataThrough, weather.through)
	}

	// No published date range means no weather day: it is unavailable rather than a day of its own.
	weather = &fakeWeather{raw: json.RawMessage(`{"status":"fresh","data":{}}`)}
	src = richSource()
	src.options.DateRange = nil
	rel, err = NewService(src, weather, &fakePublisher{}, Config{Now: func() time.Time { return fixedNow }}).Publish(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(rel.Payload, &payload); err != nil {
		t.Fatal(err)
	}
	if payload.DataThrough != nil || len(weather.provinces) != 0 || string(payload.Weather) != string(unavailableWeather) {
		t.Fatalf("data_through=%v weather provinces=%v body=%s, want unavailable without a lookup", payload.DataThrough, weather.provinces, payload.Weather)
	}
}

func TestServicePublishErrors(t *testing.T) {
	boom := errors.New("boom")
	src := richSource()
	src.rowsErr = boom
	if _, err := NewService(src, nil, &fakePublisher{}, Config{}).Publish(t.Context()); !errors.Is(err, boom) || !strings.Contains(err.Error(), "load samples") {
		t.Fatalf("err = %v", err)
	}
	src = richSource()
	src.optionsErr = boom
	if _, err := NewService(src, nil, &fakePublisher{}, Config{}).Publish(t.Context()); !errors.Is(err, boom) || !strings.Contains(err.Error(), "load filter options") {
		t.Fatalf("err = %v", err)
	}
	if _, err := NewService(richSource(), nil, &fakePublisher{err: boom}, Config{}).Publish(t.Context()); !errors.Is(err, boom) || !strings.Contains(err.Error(), "publish snapshot") {
		t.Fatalf("err = %v", err)
	}
	// A weather source returning invalid JSON cannot be encoded into the payload.
	bad := &fakeWeather{raw: json.RawMessage(`{`)}
	if _, err := NewService(richSource(), bad, &fakePublisher{}, Config{}).Publish(t.Context()); err == nil || !strings.Contains(err.Error(), "encode snapshot") {
		t.Fatalf("err = %v", err)
	}
}

// TestServicePublishAgainstPostgres runs the real dashboard.PGStore queries over an isolated schema
// and checks the published payload.
func TestServicePublishAgainstPostgres(t *testing.T) {
	pool, _ := testdb.New(t)
	ctx, cancel := context.WithTimeout(t.Context(), 30*time.Second)
	defer cancel()
	ns := fmt.Sprintf("snap_it_%d", time.Now().UnixNano())

	seed := func(region, province, subType string, total, positive int) {
		for i := range total {
			var id int64
			err := pool.QueryRow(ctx, `INSERT INTO samples (sample_id, sub_type, region, province, collection_date)
				VALUES ($1, $2, $3, $4, '2026-03-10') RETURNING id`, fmt.Sprintf("%s-%s-%d", ns, province, i), subType, region, province).Scan(&id)
			if err != nil {
				t.Fatal(err)
			}
			if region != "North" {
				continue
			}
			value, below := 0.0, true
			if i < positive {
				value, below = 1.5, false
			}
			if _, err := pool.Exec(ctx, `INSERT INTO mycotoxin_results (sample_id, toxin_code, value, is_below_lod) VALUES ($1, 'AFB1', $2, $3)`, id, value, below); err != nil {
				t.Fatal(err)
			}
		}
	}
	// North 12 (6 positive), East 3 and South 6: East is below 5 and hiding it alone would leave a remainder of 3,
	// so South is hidden with it. Rice (3 + 6 = 9) is a publishable commodity of its own. Only North has toxin results.
	seed("North", "Chiang Mai", "Corn", 12, 6)
	seed("East", "Rayong", "Rice", 3, 0)
	seed("South", "Phuket", "Rice", 6, 0)

	pub := &fakePublisher{}
	rel, err := NewService(dashboard.NewPGStore(pool), nil, pub, Config{Now: func() time.Time { return fixedNow }}).Publish(ctx)
	if err != nil {
		t.Fatal(err)
	}
	var payload Payload
	if err := json.Unmarshal(rel.Payload, &payload); err != nil {
		t.Fatal(err)
	}
	sec := payload.Sections
	if sec.KPIs == nil || sec.KPIs.TotalSamples != 21 || *sec.KPIs.PositiveSamples != 6 || sec.KPIs.ProvincesCovered != 1 || sec.KPIs.ActiveToxinsDetected != 1 {
		t.Fatalf("kpis = %s", mustJSON(t, sec.KPIs))
	}
	if got := mustJSON(t, sec.FilterOptions); got != `{"commodities":["Corn","Rice"],"regions":["North"],"provinces":["Chiang Mai"],"date_range":{"from":"2026-03-01","to":"2026-03-31"}}` {
		t.Fatalf("filter options = %s", got)
	}
	if *sec.Regional.SuppressedCount != 4 || len(sec.Regional.Regions) != 1 || sec.Regional.Regions[0].SampleCount != 12 {
		t.Fatalf("regional = %s", mustJSON(t, sec.Regional))
	}
	if len(sec.Toxins.Distribution) != 1 || sec.Toxins.Distribution[0].TestedCount != 12 || *sec.Toxins.Distribution[0].PositiveCount != 6 {
		t.Fatalf("toxins = %s", mustJSON(t, sec.Toxins))
	}
	// Decoding turns the Buckets-or-[] field into a map; restore the typed value for the invariant check.
	var buckets Buckets
	if raw, _ := json.Marshal(sec.CoContamination.ToxinsPerSample); json.Unmarshal(raw, &buckets) != nil {
		t.Fatalf("toxins_per_sample = %s", raw)
	}
	sec.CoContamination.ToxinsPerSample = buckets
	if v := payloadViolation(sec); v != "" {
		t.Fatal(v)
	}
	for _, leak := range []string{"East", "South", "Rayong", "Phuket"} {
		if strings.Contains(string(rel.Payload), leak) {
			t.Errorf("payload leaks %q", leak)
		}
	}
	if payload.DataThrough.Format(time.RFC3339) != "2026-03-31T00:00:00Z" {
		t.Fatalf("data_through = %s", *payload.DataThrough)
	}
}
