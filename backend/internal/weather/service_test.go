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
	resp, err = svc.GetWeather(t.Context(), samples.QueryFilter{Province: []string{"Ayutthaya"}})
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

func TestServiceWindowAndMultiProvince(t *testing.T) {
	t.Parallel()

	fixedNow := time.Date(2026, 3, 20, 12, 0, 0, 0, time.UTC)
	raw := HourlyParameters{
		T2M:         map[string]float64{"2026032001": 29.0},
		RH2M:        map[string]float64{"2026032001": 72.0},
		PRECTOTCORR: map[string]float64{"2026032001": 0.25},
		TS:          map[string]float64{"2026032001": 30.0},
	}
	svcWith := func(store *stubWeatherStore, maxWindow int) *Service {
		return NewService(store, stubWeatherClient{raw: raw}, Config{MaxWindow: maxWindow, Now: func() time.Time { return fixedNow }})
	}

	// Default window: derived from latest collection_date, 30 days, not capped.
	maxDate := time.Date(2026, 3, 10, 0, 0, 0, 0, time.UTC)
	resp, err := svcWith(&stubWeatherStore{topProvince: "Chiang Mai", maxDate: &maxDate}, 0).GetWeather(t.Context(), samples.QueryFilter{})
	want := Window{Start: "2026-02-09", End: "2026-03-10", MaxDays: 30, Capped: false}
	if err != nil || resp.Data == nil || resp.Data.Window != want {
		t.Fatalf("default window = %+v err=%v, want %+v", resp.Data, err, want)
	}

	// Requested range longer than the injected max is cut and flagged capped.
	longFrom := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	longTo := time.Date(2026, 3, 10, 0, 0, 0, 0, time.UTC)
	resp, err = svcWith(&stubWeatherStore{topProvince: "Chiang Mai"}, 7).GetWeather(t.Context(), samples.QueryFilter{From: &longFrom, To: &longTo})
	want = Window{Start: "2026-03-04", End: "2026-03-10", MaxDays: 7, Capped: true}
	if err != nil || resp.Data == nil || resp.Data.Window != want {
		t.Fatalf("capped window = %+v err=%v, want %+v", resp.Data, err, want)
	}

	// Range exactly max_days long is not capped.
	exactFrom := time.Date(2026, 3, 4, 0, 0, 0, 0, time.UTC)
	resp, err = svcWith(&stubWeatherStore{topProvince: "Chiang Mai"}, 7).GetWeather(t.Context(), samples.QueryFilter{From: &exactFrom, To: &longTo})
	if err != nil || resp.Data == nil || resp.Data.Window.Capped || resp.Data.Window.Start != "2026-03-04" {
		t.Fatalf("exact window = %+v err=%v", resp.Data, err)
	}

	// Cached payloads (fresh and stale) carry the window of the current request, not the one cached.
	locCM, _ := LookupProvince("Chiang Mai")
	cachedData, _ := AggregateDailyPoints(locCM, raw)
	cachedData.Window = Window{Start: "1999-01-01", End: "1999-01-02", MaxDays: 1, Capped: true}
	payload, _ := json.Marshal(cachedData)
	for _, expires := range []time.Time{fixedNow.Add(time.Hour), fixedNow.Add(-time.Hour)} {
		store := &stubWeatherStore{topProvince: "Chiang Mai", maxDate: &maxDate, cached: &CachedEntry{Payload: payload, ExpiresAt: expires}}
		svc := NewService(store, stubWeatherClient{err: errors.New("down")}, Config{Now: func() time.Time { return fixedNow }})
		resp, err = svc.GetWeather(t.Context(), samples.QueryFilter{})
		if err != nil || resp.Data == nil || resp.Data.Window != (Window{Start: "2026-02-09", End: "2026-03-10", MaxDays: 30}) {
			t.Fatalf("cached window (expires %v) = %+v err=%v", expires, resp.Data, err)
		}
	}

	// Several provinces select the most frequent one resolved by the store; a single known province wins over it.
	store := &stubWeatherStore{topProvince: "Khon Kaen"}
	resp, err = svcWith(store, 0).GetWeather(t.Context(), samples.QueryFilter{Province: []string{"Bangkok", "Khon Kaen"}})
	if err != nil || resp.Data == nil || resp.Data.Location.Label != "Khon Kaen" {
		t.Fatalf("multi-province location = %+v err=%v", resp.Data, err)
	}
	resp, err = svcWith(store, 0).GetWeather(t.Context(), samples.QueryFilter{Province: []string{" Bangkok "}})
	if err != nil || resp.Data == nil || resp.Data.Location.Label != "Bangkok" {
		t.Fatalf("single-province location = %+v err=%v", resp.Data, err)
	}
}

func TestServiceRejectsTooManyFilterValues(t *testing.T) {
	t.Parallel()
	f := samples.QueryFilter{SubType: []string{"A", "B", "C"}}
	svc := NewService(&stubWeatherStore{}, stubWeatherClient{}, Config{MaxFilterValues: 2})
	_, err := svc.GetWeather(t.Context(), f)
	if !errors.Is(err, samples.ErrValidation) || err.Error() != "invalid query parameter: sub_type accepts at most 2 values" {
		t.Fatalf("over limit: %v", err)
	}
	svc = NewService(&stubWeatherStore{}, stubWeatherClient{}, Config{MaxFilterValues: 3})
	if _, err := svc.GetWeather(t.Context(), f); err != nil {
		t.Fatalf("at limit: %v", err)
	}
}
