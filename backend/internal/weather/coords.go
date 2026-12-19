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

var provinceCatalog = []Location{
	{Label: "Amnat Charoen", Latitude: 15.8657, Longitude: 104.6258},
	{Label: "Ang Thong", Latitude: 14.5896, Longitude: 100.4551},
	{Label: "Ayutthaya", Latitude: 14.3532, Longitude: 100.5689},
	{Label: "Bangkok", Latitude: 13.7563, Longitude: 100.5018},
	{Label: "Bueng Kan", Latitude: 18.3609, Longitude: 103.6464},
	{Label: "Buriram", Latitude: 14.9951, Longitude: 103.1116},
	{Label: "Chachoengsao", Latitude: 13.6904, Longitude: 101.0779},
	{Label: "Chai Nat", Latitude: 15.1852, Longitude: 100.1251},
	{Label: "Chaiyaphum", Latitude: 15.8068, Longitude: 102.0315},
	{Label: "Chanthaburi", Latitude: 12.6113, Longitude: 102.1038},
	{Label: "Chiang Mai", Latitude: 18.7883, Longitude: 98.9853},
	{Label: "Chiang Rai", Latitude: 19.9105, Longitude: 99.8406},
	{Label: "Chonburi", Latitude: 13.3611, Longitude: 100.9847},
	{Label: "Chumphon", Latitude: 10.4930, Longitude: 99.1800},
	{Label: "Kalasin", Latitude: 16.4314, Longitude: 103.5059},
	{Label: "Kamphaeng Phet", Latitude: 16.4828, Longitude: 99.5220},
	{Label: "Kanchanaburi", Latitude: 14.0228, Longitude: 99.5328},
	{Label: "Khon Kaen", Latitude: 16.4419, Longitude: 102.8350},
	{Label: "Krabi", Latitude: 8.0863, Longitude: 98.9063},
	{Label: "Lampang", Latitude: 18.2888, Longitude: 99.4909},
	{Label: "Lamphun", Latitude: 18.5745, Longitude: 99.0087},
	{Label: "Loei", Latitude: 17.4860, Longitude: 101.7223},
	{Label: "Lopburi", Latitude: 14.7995, Longitude: 100.6534},
	{Label: "Mae Hong Son", Latitude: 19.3020, Longitude: 97.9654},
	{Label: "Maha Sarakham", Latitude: 16.0132, Longitude: 103.1615},
	{Label: "Mukdahan", Latitude: 16.5453, Longitude: 104.7235},
	{Label: "Nakhon Nayok", Latitude: 14.2069, Longitude: 101.2131},
	{Label: "Nakhon Pathom", Latitude: 13.8199, Longitude: 100.0622},
	{Label: "Nakhon Phanom", Latitude: 17.3920, Longitude: 104.7696},
	{Label: "Nakhon Ratchasima", Latitude: 14.9799, Longitude: 102.0977},
	{Label: "Nakhon Sawan", Latitude: 15.7047, Longitude: 100.1372},
	{Label: "Nakhon Si Thammarat", Latitude: 8.4304, Longitude: 99.9631},
	{Label: "Nan", Latitude: 18.7756, Longitude: 100.7730},
	{Label: "Narathiwat", Latitude: 6.4254, Longitude: 101.8253},
	{Label: "Nong Bua Lam Phu", Latitude: 17.2218, Longitude: 102.4260},
	{Label: "Nong Khai", Latitude: 17.8783, Longitude: 102.7413},
	{Label: "Nonthaburi", Latitude: 13.8621, Longitude: 100.5144},
	{Label: "Pattani", Latitude: 6.8695, Longitude: 101.2505},
	{Label: "Pathum Thani", Latitude: 14.0208, Longitude: 100.5250},
	{Label: "Phayao", Latitude: 19.1665, Longitude: 99.9019},
	{Label: "Phang Nga", Latitude: 8.4501, Longitude: 98.5255},
	{Label: "Phatthalung", Latitude: 7.6167, Longitude: 100.0740},
	{Label: "Phichit", Latitude: 16.4418, Longitude: 100.3488},
	{Label: "Phitsanulok", Latitude: 16.8211, Longitude: 100.2659},
	{Label: "Phetchaburi", Latitude: 13.1112, Longitude: 99.9398},
	{Label: "Phetchabun", Latitude: 16.4190, Longitude: 101.1606},
	{Label: "Phrae", Latitude: 18.1446, Longitude: 100.1403},
	{Label: "Phuket", Latitude: 7.8804, Longitude: 98.3923},
	{Label: "Prachinburi", Latitude: 14.0509, Longitude: 101.3727},
	{Label: "Prachuap Khiri Khan", Latitude: 11.8124, Longitude: 99.7973},
	{Label: "Ratchaburi", Latitude: 13.5283, Longitude: 99.8134},
	{Label: "Rayong", Latitude: 12.6814, Longitude: 101.2816},
	{Label: "Roi Et", Latitude: 16.0538, Longitude: 103.6520},
	{Label: "Ranong", Latitude: 9.9529, Longitude: 98.6085},
	{Label: "Sa Kaeo", Latitude: 13.8240, Longitude: 102.0646},
	{Label: "Sakon Nakhon", Latitude: 17.1546, Longitude: 104.1348},
	{Label: "Samut Sakhon", Latitude: 13.5475, Longitude: 100.2744},
	{Label: "Samut Songkhram", Latitude: 13.4098, Longitude: 100.0023},
	{Label: "Samut Prakan", Latitude: 13.5991, Longitude: 100.5998},
	{Label: "Saraburi", Latitude: 14.5289, Longitude: 100.9101},
	{Label: "Satun", Latitude: 6.6238, Longitude: 100.0674},
	{Label: "Sing Buri", Latitude: 14.8936, Longitude: 100.3967},
	{Label: "Sisaket", Latitude: 15.1186, Longitude: 104.3220},
	{Label: "Songkhla", Latitude: 7.1898, Longitude: 100.5951},
	{Label: "Sukhothai", Latitude: 17.0056, Longitude: 99.8264},
	{Label: "Suphan Buri", Latitude: 14.4745, Longitude: 100.1177},
	{Label: "Surat Thani", Latitude: 9.1382, Longitude: 99.3215},
	{Label: "Surin", Latitude: 14.8829, Longitude: 103.4937},
	{Label: "Tak", Latitude: 16.8838, Longitude: 99.1258},
	{Label: "Trang", Latitude: 7.5594, Longitude: 99.6114},
	{Label: "Trat", Latitude: 12.2428, Longitude: 102.5175},
	{Label: "Ubon Ratchathani", Latitude: 15.2448, Longitude: 104.8473},
	{Label: "Udon Thani", Latitude: 17.4138, Longitude: 102.7872},
	{Label: "Uthai Thani", Latitude: 15.3835, Longitude: 100.0246},
	{Label: "Uttaradit", Latitude: 17.6201, Longitude: 100.0993},
	{Label: "Yala", Latitude: 6.5411, Longitude: 101.2804},
	{Label: "Yasothon", Latitude: 15.7926, Longitude: 104.1453},
}

var provinceByKey = func() map[string]Location {
	m := make(map[string]Location)
	for _, loc := range provinceCatalog {
		m[normalizeProvinceKey(loc.Label)] = loc
	}
	m["phranakhonsiayutthaya"] = m["ayutthaya"]
	return m
}()

func normalizeProvinceKey(raw string) string {
	return strings.Map(func(r rune) rune {
		if r >= 'A' && r <= 'Z' {
			return r + ('a' - 'A')
		}
		if r >= 'a' && r <= 'z' {
			return r
		}
		return -1
	}, raw)
}

// LookupProvince resolves a Thai province name (or comma-separated list of provinces)
// to its canonical Location, falling back to DefaultLocation with ok=false when unknown.
func LookupProvince(raw string) (Location, bool) {
	first, _, _ := strings.Cut(raw, ",")
	key := normalizeProvinceKey(first)
	if loc, ok := provinceByKey[key]; ok {
		return loc, true
	}
	return DefaultLocation, false
}

func truncateDay(t time.Time) time.Time {
	return t.UTC().Truncate(24 * time.Hour)
}

// ResolveWindow computes the [start, end] UTC dates clamped to at most maxDays.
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
		end = truncateDay(now)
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
