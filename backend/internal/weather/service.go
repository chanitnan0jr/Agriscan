package weather

import (
	"cmp"
	"context"
	"encoding/json"
	"time"

	"github.com/agriscan-pro/agriscan/backend/internal/samples"
)

const (
	defaultCacheTTL  = 6 * time.Hour
	defaultMaxWindow = 30
)

// Config holds tunable parameters for weather Service orchestration.
type Config struct {
	CacheTTL  time.Duration
	MaxWindow int
	// MaxFilterValues caps repeated region/province/sub_type values per field (default samples.DefaultMaxFilterValues).
	MaxFilterValues int
	Now             func() time.Time
}

// Service orchestrates scoped location/date resolution, DB cache lookup, and NASA POWER fallback.
type Service struct {
	store           Store
	client          Client
	cacheTTL        time.Duration
	maxWindow       int
	maxFilterValues int
	now             func() time.Time
}

// NewService constructs a weather Service with defaults for CacheTTL (6h) and MaxWindow (30 days).
func NewService(store Store, client Client, cfg Config) *Service {
	nowFn := cfg.Now
	if nowFn == nil {
		nowFn = time.Now
	}
	return &Service{
		store:           store,
		client:          client,
		cacheTTL:        cmp.Or(cfg.CacheTTL, defaultCacheTTL),
		maxWindow:       cmp.Or(cfg.MaxWindow, defaultMaxWindow),
		maxFilterValues: cfg.MaxFilterValues,
		now:             nowFn,
	}
}

// GetWeather resolves the environmental correlation payload for the actor's scoped filter,
// returning status="fresh", "stale" (on upstream failure with expired cache), or "unavailable".
func (s *Service) GetWeather(ctx context.Context, f samples.QueryFilter) (Response, error) {
	if err := f.NormalizeAndValidate(); err != nil {
		return Response{}, err
	}
	if err := samples.ValidateFilterLimits(f, s.maxFilterValues); err != nil {
		return Response{}, err
	}

	topProvince, maxDate, err := s.store.ResolveScopeStats(ctx, f)
	if err != nil {
		return Response{}, err
	}

	loc, ok := Location{}, false
	if len(f.Province) == 1 {
		loc, ok = LookupProvince(f.Province[0])
	}
	if !ok {
		loc, _ = LookupProvince(topProvince)
	}

	now := s.now().UTC()
	start, end, capped := ResolveWindow(f.From, f.To, maxDate, now, s.maxWindow)
	cacheKey := CacheKey(loc, start, end)
	window := Window{Start: start.Format(time.DateOnly), End: end.Format(time.DateOnly), MaxDays: s.maxWindow, Capped: capped}

	cached, err := s.store.GetCache(ctx, cacheKey)
	if err != nil {
		return Response{}, err
	}

	freshData, staleData := decodeCachedWeather(cached, loc, window, now)
	if freshData != nil {
		return Response{Status: StatusFresh, Data: freshData}, nil
	}

	if data, ok := s.fetchAndCache(ctx, loc, window, start, end, cacheKey, now); ok {
		return Response{Status: StatusFresh, Data: data}, nil
	}
	if staleData != nil {
		return Response{Status: StatusStale, Data: staleData}, nil
	}
	return Response{Status: StatusUnavailable, Data: nil}, nil
}

func decodeCachedWeather(cached *CachedEntry, loc Location, window Window, now time.Time) (fresh, stale *Data) {
	if cached == nil {
		return nil, nil
	}
	var data Data
	if json.Unmarshal(cached.Payload, &data) != nil {
		return nil, nil
	}
	data.Location = loc
	data.Window = window
	if cached.ExpiresAt.After(now) {
		return &data, nil
	}
	return nil, &data
}

func (s *Service) fetchAndCache(ctx context.Context, loc Location, window Window, start, end time.Time, cacheKey string, now time.Time) (*Data, bool) {
	raw, err := s.client.FetchHourly(ctx, loc.Latitude, loc.Longitude, start.Format("20060102"), end.Format("20060102"))
	if err != nil {
		return nil, false
	}
	data, err := AggregateDailyPoints(loc, raw)
	if err != nil {
		return nil, false
	}
	payload, _ := json.Marshal(data)
	_ = s.store.UpsertCache(ctx, cacheKey, payload, now.Add(s.cacheTTL))
	data.Window = window
	return data, true
}
