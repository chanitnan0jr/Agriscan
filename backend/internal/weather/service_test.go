package weather

import (
	"context"
	"encoding/json"
	"errors"
	"testing"
	"time"

	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
	"github.com/agriscan-pro/agriscan/backend/internal/samples"
)

type stubWeatherStore struct {
	topProvince string
	maxDate     *time.Time
	statsErr    error
	cached      *CachedEntry
	getCacheErr error
	upserted    []byte
}

func (s *stubWeatherStore) ResolveScopeStats(context.Context, samples.QueryFilter) (string, *time.Time, error) {
	return s.topProvince, s.maxDate, s.statsErr
}

func (s *stubWeatherStore) GetCache(context.Context, string) (*CachedEntry, error) {
	return s.cached, s.getCacheErr
}

func (s *stubWeatherStore) UpsertCache(_ context.Context, _ string, payload []byte, _ time.Time) error {
	s.upserted = payload
	return nil
}

type stubWeatherClient struct {
	raw HourlyParameters
	err error
}

func (c stubWeatherClient) FetchHourly(context.Context, float64, float64, string, string) (HourlyParameters, error) {
	return c.raw, c.err
}

func TestServiceGetWeatherAndCachedOnly(t *testing.T) {
	t.Parallel()

	fixedNow := time.Date(2026, 3, 20, 12, 0, 0, 0, time.UTC)
	validRaw := HourlyParameters{
		T2M:         map[string]float64{"2026032001": 29.0},
		RH2M:        map[string]float64{"2026032001": 72.0},
		PRECTOTCORR: map[string]float64{"2026032001": 0.25},
		TS:          map[string]float64{"2026032001": 30.0},
	}

	// Default Now function branch.
	defSvc := NewService(&stubWeatherStore{}, stubWeatherClient{}, Config{})
	if defSvc.now().IsZero() {
		t.Fatal("expected non-zero default now()")
	}

	// 1. Validation error (invalid sort or from > to).
	svc := NewService(&stubWeatherStore{}, stubWeatherClient{}, Config{Now: func() time.Time { return fixedNow }})
	if _, err := svc.GetWeather(t.Context(), samples.QueryFilter{FoodFeedType: "invalid"}); !errors.Is(err, samples.ErrValidation) {
		t.Fatalf("expected ErrValidation, got %v", err)
	}

	// 2. Store ResolveScopeStats error propagation.
	svc = NewService(&stubWeatherStore{statsErr: samples.ErrScopeForbidden}, stubWeatherClient{}, Config{Now: func() time.Time { return fixedNow }})
	if _, err := svc.GetWeather(t.Context(), samples.QueryFilter{Scope: rbac.ScopeFilter{ActorID: 1, Scope: rbac.ScopeOwnSamples}}); !errors.Is(err, samples.ErrScopeForbidden) {
		t.Fatalf("expected ErrScopeForbidden, got %v", err)
	}

	// 3. Store GetCache error propagation.
	dbErr := errors.New("db down")
	svc = NewService(&stubWeatherStore{getCacheErr: dbErr}, stubWeatherClient{}, Config{Now: func() time.Time { return fixedNow }})
	if _, err := svc.GetWeather(t.Context(), samples.QueryFilter{}); !errors.Is(err, dbErr) {
		t.Fatalf("expected dbErr, got %v", err)
	}

	// 4. Fresh cache hit returns immediately without calling client.
	locCM, _ := LookupProvince("Chiang Mai")
	cachedData, _ := AggregateDailyPoints(locCM, validRaw)
	cachedBytes, _ := json.Marshal(cachedData)
	store := &stubWeatherStore{
		topProvince: "Chiang Mai",
		cached:      &CachedEntry{Payload: cachedBytes, ExpiresAt: fixedNow.Add(time.Hour)},
	}
	svc = NewService(store, stubWeatherClient{err: errors.New("should not be called")}, Config{Now: func() time.Time { return fixedNow }})
	resp, err := svc.GetWeather(t.Context(), samples.QueryFilter{})
	if err != nil || resp.Status != StatusFresh || resp.Data == nil || resp.Data.Location.Label != "Chiang Mai" {
		t.Fatalf("fresh cache hit = (%+v, %v)", resp, err)
	}

	// 5. Cache miss + successful upstream fetch -> upserts cache and returns fresh.
	store = &stubWeatherStore{topProvince: "Khon Kaen"}
	svc = NewService(store, stubWeatherClient{raw: validRaw}, Config{Now: func() time.Time { return fixedNow }})
	resp, err = svc.GetWeather(t.Context(), samples.QueryFilter{Province: "Ayutthaya"})
	if err != nil || resp.Status != StatusFresh || resp.Data == nil || resp.Data.Location.Label != "Ayutthaya" || len(store.upserted) == 0 {
		t.Fatalf("live fetch = (%+v, %v), upserted=%d", resp, err, len(store.upserted))
	}

	// 6. Expired cache + upstream failure -> returns stale data.
	store = &stubWeatherStore{
		topProvince: "Chiang Mai",
		cached:      &CachedEntry{Payload: cachedBytes, ExpiresAt: fixedNow.Add(-time.Minute)},
	}
	svc = NewService(store, stubWeatherClient{err: errors.New("nasa timeout")}, Config{Now: func() time.Time { return fixedNow }})
	resp, err = svc.GetWeather(t.Context(), samples.QueryFilter{})
	if err != nil || resp.Status != StatusStale || resp.Data == nil || resp.Data.Location.Label != "Chiang Mai" {
		t.Fatalf("stale fallback = (%+v, %v)", resp, err)
	}

	// 7. Corrupt cache payload + upstream empty payload / failure -> returns unavailable with nil Data.
	store = &stubWeatherStore{
		cached: &CachedEntry{Payload: []byte(`{bad`), ExpiresAt: fixedNow.Add(time.Hour)},
	}
	svc = NewService(store, stubWeatherClient{raw: HourlyParameters{}}, Config{Now: func() time.Time { return fixedNow }})
	resp, err = svc.GetWeather(t.Context(), samples.QueryFilter{})
	if err != nil || resp.Status != StatusUnavailable || resp.Data != nil {
		t.Fatalf("unavailable fallback = (%+v, %v)", resp, err)
	}
}
