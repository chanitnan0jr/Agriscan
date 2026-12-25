package weather

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"maps"
	"math"
	"slices"
	"strings"
	"time"

	"github.com/agriscan-pro/agriscan/backend/internal/locations"
	"github.com/agriscan-pro/agriscan/backend/internal/platform"
)

// Weather response status values per API Contract.
const (
	StatusFresh       = "fresh"
	StatusStale       = "stale"
	StatusUnavailable = "unavailable"

	missingValue = -999.0
)

// ErrEmptyPayload indicates NASA POWER returned no usable hourly data points.
var ErrEmptyPayload = errors.New("nasa power response contained no hourly data")

// Location describes the resolved geographic point used for NASA POWER queries.
type Location struct {
	Label     string  `json:"label"`
	Latitude  float64 `json:"latitude"`
	Longitude float64 `json:"longitude"`
}

// Summary holds aggregated environmental metrics across the resolved date window.
type Summary struct {
	TemperatureC         *float64 `json:"temperature_c"`
	RelativeHumidityPct  *float64 `json:"relative_humidity_pct"`
	PrecipitationMMHour  *float64 `json:"precipitation_mm_hour"`
	PrecipitationTotalMM float64  `json:"precipitation_total_mm"`
	SoilTemperatureC     *float64 `json:"soil_temperature_c"`
}

// DailyPoint holds daily mean environmental measurements for a single YYYY-MM-DD date.
type DailyPoint struct {
	Date                string   `json:"date"`
	TemperatureC        *float64 `json:"temperature_c"`
	RelativeHumidityPct *float64 `json:"relative_humidity_pct"`
	PrecipitationMMHour *float64 `json:"precipitation_mm_hour"`
	SoilTemperatureC    *float64 `json:"soil_temperature_c"`
}

// Data holds the resolved location, summary metrics, and daily time-series points.
type Data struct {
	Location Location     `json:"location"`
	Summary  Summary      `json:"summary"`
	Points   []DailyPoint `json:"points"`
	Window   Window       `json:"window"`
}

// Window describes the date range actually used for the weather query.
// Capped is true when the requested start was earlier than MaxDays before End and was cut.
type Window struct {
	Start   string `json:"start"`
	End     string `json:"end"`
	MaxDays int    `json:"max_days"`
	Capped  bool   `json:"capped"`
}

// Response is the envelope returned by GET /api/v1/dashboard/weather.
type Response struct {
	Status string `json:"status"`
	Data   *Data  `json:"data"`
}

// HourlyParameters maps NASA POWER hourly timestamps (YYYYMMDDHH) to values per parameter.
type HourlyParameters struct {
	T2M         map[string]float64 `json:"T2M"`
	RH2M        map[string]float64 `json:"RH2M"`
	PRECTOTCORR map[string]float64 `json:"PRECTOTCORR"`
	TS          map[string]float64 `json:"TS"`
}

// DefaultLocation is the Thailand geographic centroid fallback when no province matches.
var DefaultLocation = Location{
	Label:     "Thailand centroid",
	Latitude:  15.8700,
	Longitude: 100.9925,
}

// LookupProvince resolves a Thai province name (or comma-separated list of provinces)
// to its canonical Location, falling back to DefaultLocation with ok=false when unknown.
func LookupProvince(raw string) (Location, bool) {
	first, _, _ := strings.Cut(raw, ",")
	p, ok := locations.Lookup(first)
	if !ok {
		return DefaultLocation, false
	}
	return Location{Label: p.Name, Latitude: p.Latitude, Longitude: p.Longitude}, true
}

func truncateDay(t time.Time) time.Time {
	return t.UTC().Truncate(24 * time.Hour)
}

// ResolveWindow computes the [start, end] dates, as UTC midnights, clamped to at most maxDays. Without
// an end date or a collection date, the window ends on today's date in Thailand.
func ResolveWindow(from, to, maxCollectionDate *time.Time, now time.Time, maxDays int) (start, end time.Time, capped bool) {
	if maxDays <= 0 {
		maxDays = 30
	}
	switch {
	case to != nil:
		end = truncateDay(*to)
	case maxCollectionDate != nil:
		end = truncateDay(*maxCollectionDate)
	default:
		end = platform.Today(now)
	}

	minStart := end.AddDate(0, 0, -(maxDays - 1))
	start = minStart
	if from != nil {
		start = truncateDay(*from)
	}
	if start.Before(minStart) {
		start, capped = minStart, true
	}
	if start.After(end) {
		start = end
	}
	return start, end, capped
}

// CacheKey builds a deterministic SHA-256 hex digest for NASA POWER hourly request parameters.
func CacheKey(loc Location, start, end time.Time) string {
	canonical := fmt.Sprintf(
		"community=AG|lat=%.4f|lon=%.4f|params=T2M,RH2M,PRECTOTCORR,TS|start=%s|end=%s",
		loc.Latitude,
		loc.Longitude,
		start.Format("20060102"),
		end.Format("20060102"),
	)
	sum := sha256.Sum256([]byte(canonical))
	return hex.EncodeToString(sum[:])
}

type runningMean struct {
	sum   float64
	count int
}

func (m *runningMean) add(v *float64) {
	if v == nil {
		return
	}
	m.sum += *v
	m.count++
}

func (m runningMean) meanRounded2() *float64 {
	if m.count == 0 {
		return nil
	}
	avg := round2(m.sum / float64(m.count))
	return &avg
}

// AggregateDailyPoints converts NASA POWER hourly parameter maps into sorted daily points and summary metrics.
func AggregateDailyPoints(loc Location, raw HourlyParameters) (*Data, error) {
	t2mByDay := accumulateDaily(raw.T2M)
	rh2mByDay := accumulateDaily(raw.RH2M)
	precByDay := accumulateDaily(raw.PRECTOTCORR)
	tsByDay := accumulateDaily(raw.TS)

	daySet := collectDays(t2mByDay, rh2mByDay, precByDay, tsByDay)
	if len(daySet) == 0 {
		return nil, ErrEmptyPayload
	}

	days := slices.Sorted(maps.Keys(daySet))
	points := make([]DailyPoint, 0, len(days))
	var (
		t2mMean    runningMean
		rh2mMean   runningMean
		precMean   runningMean
		tsMean     runningMean
		precipSumH float64
	)

	for _, day := range days {
		pt := DailyPoint{
			Date:                day[:4] + "-" + day[4:6] + "-" + day[6:8],
			TemperatureC:        t2mByDay[day],
			RelativeHumidityPct: rh2mByDay[day],
			PrecipitationMMHour: precByDay[day],
			SoilTemperatureC:    tsByDay[day],
		}
		t2mMean.add(pt.TemperatureC)
		rh2mMean.add(pt.RelativeHumidityPct)
		precMean.add(pt.PrecipitationMMHour)
		tsMean.add(pt.SoilTemperatureC)
		if pt.PrecipitationMMHour != nil {
			precipSumH += *pt.PrecipitationMMHour * 24.0
		}
		points = append(points, pt)
	}

	return &Data{
		Location: loc,
		Summary: Summary{
			TemperatureC:         t2mMean.meanRounded2(),
			RelativeHumidityPct:  rh2mMean.meanRounded2(),
			PrecipitationMMHour:  precMean.meanRounded2(),
			PrecipitationTotalMM: round2(precipSumH),
			SoilTemperatureC:     tsMean.meanRounded2(),
		},
		Points: points,
	}, nil
}

func collectDays(series ...map[string]*float64) map[string]struct{} {
	daySet := make(map[string]struct{})
	for _, m := range series {
		for d := range m {
			daySet[d] = struct{}{}
		}
	}
	return daySet
}

func isValidDayStamp(day string) bool {
	_, err := time.Parse("20060102", day)
	return err == nil
}

func accumulateDaily(series map[string]float64) map[string]*float64 {
	acc := make(map[string]runningMean)
	for ts, v := range series {
		if len(ts) < 8 {
			continue
		}
		day := ts[:8]
		sc, seen := acc[day]
		if !seen && !isValidDayStamp(day) {
			continue
		}
		if v != missingValue && !math.IsNaN(v) && !math.IsInf(v, 0) {
			sc.sum += v
			sc.count++
		}
		acc[day] = sc
	}
	out := make(map[string]*float64, len(acc))
	for day, sc := range acc {
		out[day] = sc.meanRounded2()
	}
	return out
}

func round2(v float64) float64 {
	return math.Round(v*100) / 100
}
