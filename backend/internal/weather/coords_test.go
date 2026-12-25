package weather

import (
	"errors"
	"math"
	"testing"
	"time"
)

func TestLookupProvince(t *testing.T) {
	t.Parallel()

	if !isValidDayStamp("20260309") || isValidDayStamp("2026030") {
		t.Fatal("isValidDayStamp 8-char boundary failed")
	}

	for _, tc := range []struct {
		raw       string
		wantLabel string
		wantOK    bool
	}{
		{"Chiang Mai", "Chiang Mai", true},
		{"  chiang   mai , Chiang Rai ", "Chiang Mai", true},
		{"Chon Buri", "Chonburi", true},
		{"Phra Nakhon Si Ayutthaya", "Ayutthaya", true},
		{"Bangkok", "Bangkok", true},
		{"กรุงเทพมหานคร", "Bangkok", true},
		{"จังหวัดเชียงราย, Chiang Mai", "Chiang Rai", true},
		{"", "Thailand centroid", false},
		{"Unknown Province 99", "Thailand centroid", false},
	} {
		loc, ok := LookupProvince(tc.raw)
		if ok != tc.wantOK || loc.Label != tc.wantLabel {
			t.Errorf("LookupProvince(%q) = (%+v, %v), want label=%q ok=%v", tc.raw, loc, ok, tc.wantLabel, tc.wantOK)
		}
	}
	if loc, _ := LookupProvince("Chiang Mai"); loc.Latitude != 18.7883 || loc.Longitude != 98.9853 {
		t.Fatalf("Chiang Mai coordinates = %+v", loc)
	}
}

func TestResolveWindowAndCacheKey(t *testing.T) {
	t.Parallel()

	now := time.Date(2026, 3, 20, 15, 30, 0, 0, time.UTC)
	maxDate := time.Date(2026, 3, 10, 0, 0, 0, 0, time.UTC)

	// 1. Default window with nil to & nil maxDate uses now and clamps 30 days (end - 29 days).
	start, end, capped := ResolveWindow(nil, nil, nil, now, 0)
	if capped {
		t.Fatal("default window must not be capped")
	}
	if start.Format(time.DateOnly) != "2026-02-19" || end.Format(time.DateOnly) != "2026-03-20" {
		t.Fatalf("default window = %s..%s, want 2026-02-19..2026-03-20", start.Format(time.DateOnly), end.Format(time.DateOnly))
	}

	// 2. Window with maxCollectionDate and older from date clamps start to end - 29 days.
	tooEarly := time.Date(2025, 1, 1, 0, 0, 0, 0, time.UTC)
	start, end, capped = ResolveWindow(&tooEarly, nil, &maxDate, now, 30)
	if !capped {
		t.Fatal("from earlier than max window must report capped")
	}
	if start.Format(time.DateOnly) != "2026-02-09" || end.Format(time.DateOnly) != "2026-03-10" {
		t.Fatalf("clamped window = %s..%s, want 2026-02-09..2026-03-10", start.Format(time.DateOnly), end.Format(time.DateOnly))
	}

	// 3. Explicit from and to within 30 days are preserved; start after end clamps to end.
	from := time.Date(2026, 3, 5, 0, 0, 0, 0, time.UTC)
	to := time.Date(2026, 3, 8, 0, 0, 0, 0, time.UTC)
	start, end, capped = ResolveWindow(&from, &to, &maxDate, now, 30)
	if capped {
		t.Fatal("explicit in-range window must not be capped")
	}
	exact := time.Date(2026, 2, 9, 0, 0, 0, 0, time.UTC)
	if _, _, capped = ResolveWindow(&exact, nil, &maxDate, now, 30); capped {
		t.Fatal("from exactly at the window boundary must not be capped")
	}
	if start.Format(time.DateOnly) != "2026-03-05" || end.Format(time.DateOnly) != "2026-03-08" {
		t.Fatalf("explicit window = %s..%s, want 2026-03-05..2026-03-08", start.Format(time.DateOnly), end.Format(time.DateOnly))
	}

	afterEnd := time.Date(2026, 3, 12, 0, 0, 0, 0, time.UTC)
	start, end, _ = ResolveWindow(&afterEnd, &to, nil, now, 30)
	if !start.Equal(end) {
		t.Fatalf("start > end should clamp start=%s to end=%s", start, end)
	}

	k1 := CacheKey(DefaultLocation, start, end)
	k2 := CacheKey(DefaultLocation, start, end)
	if len(k1) != 64 || k1 != k2 {
		t.Fatalf("unexpected CacheKey=%q", k1)
	}
}

func TestAggregateDailyPoints(t *testing.T) {
	t.Parallel()

	// Empty or malformed timestamps return ErrEmptyPayload.
	if _, err := AggregateDailyPoints(DefaultLocation, HourlyParameters{
		T2M: map[string]float64{"short": 25.0, "2026010X01": 25.0},
	}); !errors.Is(err, ErrEmptyPayload) {
		t.Fatalf("expected ErrEmptyPayload, got %v", err)
	}

	raw := HourlyParameters{
		T2M: map[string]float64{
			"2026030201": 30.15,
			"2026030202": 31.25,
			"2026030101": 28.00,
			"2026030102": -999,
			"2026030103": math.NaN(),
		},
		RH2M: map[string]float64{
			"2026030101": 70.0,
			"2026030201": 80.0,
		},
		PRECTOTCORR: map[string]float64{
			"2026030101": 0.5,
			"2026030201": -999,
		},
		TS: map[string]float64{
			"2026030101": -999,
			"2026030201": 29.4,
		},
	}

	loc, _ := LookupProvince("Chiang Mai")
	data, err := AggregateDailyPoints(loc, raw)
	if err != nil {
		t.Fatalf("AggregateDailyPoints: %v", err)
	}
	if data.Location.Label != "Chiang Mai" || len(data.Points) != 2 {
		t.Fatalf("unexpected data=%+v", data)
	}

	p0 := data.Points[0]
	if p0.Date != "2026-03-01" || p0.TemperatureC == nil || *p0.TemperatureC != 28.0 ||
		p0.RelativeHumidityPct == nil || *p0.RelativeHumidityPct != 70.0 ||
		p0.PrecipitationMMHour == nil || *p0.PrecipitationMMHour != 0.5 ||
		p0.SoilTemperatureC != nil {
		t.Fatalf("point[0] = %+v", p0)
	}

	p1 := data.Points[1]
	if p1.Date != "2026-03-02" || p1.TemperatureC == nil || *p1.TemperatureC != 30.7 ||
		p1.PrecipitationMMHour != nil || p1.SoilTemperatureC == nil || *p1.SoilTemperatureC != 29.4 {
		t.Fatalf("point[1] = %+v", p1)
	}

	if data.Summary.TemperatureC == nil || *data.Summary.TemperatureC != 29.35 ||
		data.Summary.RelativeHumidityPct == nil || *data.Summary.RelativeHumidityPct != 75.0 ||
		data.Summary.PrecipitationMMHour == nil || *data.Summary.PrecipitationMMHour != 0.5 ||
		data.Summary.PrecipitationTotalMM != 12.0 ||
		data.Summary.SoilTemperatureC == nil || *data.Summary.SoilTemperatureC != 29.4 {
		t.Fatalf("unexpected summary=%+v", data.Summary)
	}
}

// The default window ends on the Thai day, which turns over at 17:00 UTC.
func TestResolveWindow_EndsOnTheThaiDay(t *testing.T) {
	t.Parallel()
	bangkok := time.FixedZone("test", 7*60*60)
	for _, tc := range []struct {
		hour, minute int
		day          int
		want         string
	}{
		{23, 59, 19, "2026-03-19"},
		{0, 0, 20, "2026-03-20"},
		{6, 59, 20, "2026-03-20"},
	} {
		now := time.Date(2026, 3, tc.day, tc.hour, tc.minute, 0, 0, bangkok).UTC()
		start, end, capped := ResolveWindow(nil, nil, nil, now, 30)
		if got := end.Format(time.DateOnly); got != tc.want || capped || end.Location() != time.UTC ||
			!end.Equal(end.Truncate(24*time.Hour)) || !start.Equal(end.AddDate(0, 0, -29)) {
			t.Errorf("%02d:%02d in Bangkok on day %d: window %s..%s capped=%v, want end %s", tc.hour, tc.minute, tc.day, start, end, capped, tc.want)
		}
	}
}
