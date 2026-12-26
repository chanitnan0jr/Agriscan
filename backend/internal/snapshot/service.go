package snapshot

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"log/slog"
	"time"

	"github.com/agriscan-pro/agriscan/backend/internal/dashboard"
	"github.com/agriscan-pro/agriscan/backend/internal/platform"
	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
	"github.com/agriscan-pro/agriscan/backend/internal/samples"
)

// DefaultTTL is how long a published snapshot is considered fresh when Config.TTL is zero.
const DefaultTTL = 2 * time.Hour

// DefaultPrefix is the CloudFront path prefix of the v2 files (see Infrastructure.md snapshot-cutover).
const DefaultPrefix = "v2"

// unavailableWeather is published when the weather source fails; the public dashboard renders it as "unavailable".
var unavailableWeather = json.RawMessage(`{"status":"unavailable","data":null}`)

// Source is the read side of the snapshot: lab-wide sample rows and filter options (implemented by dashboard.PGStore).
type Source interface {
	LoadFilterOptions(ctx context.Context, scope rbac.ScopeFilter) (dashboard.FilterOptions, error)
	LoadSamples(ctx context.Context, f samples.QueryFilter) ([]dashboard.SampleRow, error)
}

// WeatherSource returns the public weather JSON ({"status","data"}) for a published province, ending on through.
type WeatherSource interface {
	ProvinceWeather(ctx context.Context, province string, through time.Time) (json.RawMessage, error)
}

// Config holds the tunables of a Service; zero values select the defaults.
type Config struct {
	// TTL is the lifetime written to expires_at.
	TTL time.Duration
	// Prefix is the path prefix (without slashes) the manifest's snapshot_url is rooted at.
	Prefix string
	// Now supplies the clock.
	Now func() time.Time
}

// Service builds a lab-wide dashboard snapshot from PostgreSQL and hands it to a Publisher.
type Service struct {
	source    Source
	weather   WeatherSource
	publisher Publisher
	ttl       time.Duration
	prefix    string
	now       func() time.Time
}

// NewService wires a Service. weather may be nil, which publishes "weather": null.
func NewService(source Source, weather WeatherSource, publisher Publisher, cfg Config) *Service {
	s := &Service{source: source, weather: weather, publisher: publisher, ttl: DefaultTTL, prefix: DefaultPrefix, now: time.Now}
	if cfg.TTL > 0 {
		s.ttl = cfg.TTL
	}
	if cfg.Prefix != "" {
		s.prefix = cfg.Prefix
	}
	if cfg.Now != nil {
		s.now = cfg.Now
	}
	return s
}

// Publish generates the snapshot and publishes it, returning the release that was handed to the Publisher.
func (s *Service) Publish(ctx context.Context) (Release, error) {
	generated := s.now().UTC().Truncate(time.Second)
	sections, err := s.sections(ctx)
	if err != nil {
		return Release{}, err
	}
	sectionsJSON, _ := json.Marshal(sections)
	digest := sha256.Sum256(sectionsJSON)
	id := generated.Format("2006-01-02T15-04-05Z") + "-" + hex.EncodeToString(digest[:6])

	through := dataThrough(sections.FilterOptions.DateRange, generated)
	payload := Payload{
		SchemaVersion: SchemaVersion,
		SnapshotID:    id,
		GeneratedAt:   generated.Format(time.RFC3339),
		DataThrough:   through,
		ExpiresAt:     generated.Add(s.ttl).Format(time.RFC3339),
		Sections:      sections,
		Weather:       s.publicWeather(ctx, sections.Regional.Provinces, through),
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return Release{}, fmt.Errorf("encode snapshot: %w", err)
	}
	checksum := sha256.Sum256(body)
	manifest, _ := json.Marshal(Manifest{
		SchemaVersion:  SchemaVersion,
		SnapshotID:     id,
		GeneratedAt:    payload.GeneratedAt,
		ExpiresAt:      payload.ExpiresAt,
		SnapshotURL:    "/" + s.prefix + "/versions/" + id + ".json",
		ChecksumSHA256: hex.EncodeToString(checksum[:]),
	})
	rel := Release{ID: id, Payload: body, Manifest: manifest}
	if err := s.publisher.Publish(ctx, rel); err != nil {
		return Release{}, fmt.Errorf("publish snapshot: %w", err)
	}
	return rel, nil
}

func (s *Service) sections(ctx context.Context) (dashboard.Sections, error) {
	scope := rbac.ScopeFilter{Scope: rbac.ScopeLabAllSamples}
	rows, err := s.source.LoadSamples(ctx, samples.QueryFilter{Scope: scope})
	if err != nil {
		return dashboard.Sections{}, fmt.Errorf("load samples: %w", err)
	}
	options, err := s.source.LoadFilterOptions(ctx, scope)
	if err != nil {
		return dashboard.Sections{}, fmt.Errorf("load filter options: %w", err)
	}
	return dashboard.BuildSections(rows, options), nil
}

// dataThrough is the UTC midnight at the end of the latest collection month, capped at today.
func dataThrough(r *dashboard.DateRange, now time.Time) *time.Time {
	if r == nil {
		return nil
	}
	end, err := time.Parse(time.DateOnly, r.To)
	if err != nil {
		return nil
	}
	end = end.AddDate(0, 1, -end.Day())
	if today := platform.Today(now); end.After(today) {
		end = today
	}
	return &end
}

// publicWeather resolves weather for the published province with the most samples. A weather failure
// never blocks publishing; it degrades to the "unavailable" envelope.
func (s *Service) publicWeather(ctx context.Context, provinces []dashboard.ProvinceStat, through *time.Time) json.RawMessage {
	if s.weather == nil || len(provinces) == 0 {
		return nil
	}
	if through == nil {
		return unavailableWeather
	}
	raw, err := s.weather.ProvinceWeather(ctx, provinces[0].Province, *through)
	if err != nil {
		slog.WarnContext(ctx, "snapshot weather unavailable", "error", err)
		return unavailableWeather
	}
	return raw
}
