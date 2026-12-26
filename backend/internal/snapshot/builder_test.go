package snapshot

import (
	"encoding/json"
	"math/rand/v2"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/agriscan-pro/agriscan/backend/internal/dashboard"
	"github.com/agriscan-pro/agriscan/backend/internal/platform"
)

// group returns total sample rows of one region/province/commodity, the first positive of them AFB1-positive.
func group(region, province, subType string, total, positive int) []dashboard.SampleRow {
	rows := make([]dashboard.SampleRow, total)
	for i := range rows {
		rows[i] = dashboard.SampleRow{Region: region, Province: province, SubType: subType, CollectionDate: "2026-03-10", TestedToxins: []string{"AFB1"}}
		if i < positive {
			rows[i].PositiveToxins = []string{"AFB1"}
		}
	}
	return rows
}

func buildFrom(rows ...[]dashboard.SampleRow) Sections {
	var all []dashboard.SampleRow
	for _, r := range rows {
		all = append(all, r...)
	}
	return Build(dashboard.BuildSections(all, dashboard.FilterOptions{
		Commodities: []string{"Corn", "Rice"}, Regions: []string{"Central"}, Provinces: []string{"Bangkok"},
		DateRange: &dashboard.DateRange{From: "2026-01-01", To: "2026-03-10"},
	}))
}

func mustJSON(t *testing.T, v any) string {
	t.Helper()
	b, err := json.Marshal(v)
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	return string(b)
}

func TestBuildFourSamplesPublishesNothing(t *testing.T) {
	got := mustJSON(t, buildFrom(group("Central", "Bangkok", "Rice", 4, 2)))
	// doc/APIContract/README.md#public-privacy: four samples in one province.
	want := `{"filter_options":{"commodities":[],"regions":[],"provinces":[],"date_range":null},"kpis":null,` +
		`"regional":{"provinces":[],"regions":[],"suppressed_count":null},"commodities":{"distribution":[],"suppressed_count":null},` +
		`"toxins":{"distribution":[]},"heatmap":{"cells":[],"regions":[],"commodities":[]},` +
		`"co_contamination":{"summary":null,"toxins_per_sample":[],"intersections":[],"network":{"nodes":[],"links":[]}}}`
	if got != want {
		t.Fatalf("sections differ\n got: %s\nwant: %s", got, want)
	}
	for _, leak := range []string{"Bangkok", "Central", "Rice", "2026"} {
		if strings.Contains(got, leak) {
			t.Errorf("snapshot leaks %q", leak)
		}
	}
}

func TestBuildExactlyFiveSamplesIsPublishable(t *testing.T) {
	s := buildFrom(group("Central", "Bangkok", "Rice", 5, 0))
	if s.KPIs == nil || s.KPIs.TotalSamples != 5 || derefOrNil(s.KPIs.PositiveSamples) != 0 || derefOrNil(s.KPIs.PositivePct) != 0.0 {
		t.Fatalf("kpis = %s", mustJSON(t, s.KPIs))
	}
	if s.KPIs.ProvincesCovered != 1 || s.KPIs.ActiveToxinsDetected != 0 {
		t.Fatalf("kpis coverage = %s", mustJSON(t, s.KPIs))
	}
	if len(s.Regional.Provinces) != 1 || s.Regional.Provinces[0].Province != "Bangkok" || *s.Regional.Provinces[0].PositiveCount != 0 {
		t.Fatalf("provinces = %s", mustJSON(t, s.Regional.Provinces))
	}
	if got := mustJSON(t, s.FilterOptions); got != `{"commodities":["Rice"],"regions":["Central"],"provinces":["Bangkok"],"date_range":{"from":"2026-01-01","to":"2026-03-31"}}` {
		t.Fatalf("filter options = %s", got)
	}
	if len(s.Heatmap.Cells) != 1 || s.Heatmap.Cells[0].SampleCount != 5 || *s.Heatmap.Cells[0].PositivePct != 0 {
		t.Fatalf("heatmap = %s", mustJSON(t, s.Heatmap))
	}
	if *s.Regional.SuppressedCount != 0 || *s.Commodities.SuppressedCount != 0 {
		t.Fatalf("suppressed = %v %v", *s.Regional.SuppressedCount, *s.Commodities.SuppressedCount)
	}
}

func TestBuildHidesSmallGroupsWithComplementarySuppression(t *testing.T) {
	// North 20 (10 positive), East 6 (none positive), South 4 (none positive): South is below 5, and hiding it alone
	// would let total (30) - North (20) - East (6) reveal 4 samples, so East is hidden with it.
	s := buildFrom(
		group("North", "Chiang Mai", "Corn", 20, 10),
		group("East", "Rayong", "Rice", 6, 0),
		group("South", "Phuket", "Rice", 4, 0),
	)
	if len(s.Regional.Regions) != 1 || s.Regional.Regions[0].Region != "North" {
		t.Fatalf("regions = %s", mustJSON(t, s.Regional.Regions))
	}
	if len(s.Regional.Provinces) != 1 || s.Regional.Provinces[0].Province != "Chiang Mai" {
		t.Fatalf("provinces = %s", mustJSON(t, s.Regional.Provinces))
	}
	// Rice (10) is the sum of the two hidden groups and is itself publishable, but its cell axes must not name them.
	if len(s.Commodities.Distribution) != 2 {
		t.Fatalf("commodities = %s", mustJSON(t, s.Commodities.Distribution))
	}
	got := mustJSON(t, s)
	for _, leak := range []string{"East", "South", "Rayong", "Phuket"} {
		if strings.Contains(got, leak) {
			t.Errorf("snapshot leaks hidden group %q", leak)
		}
	}
	// regions: East and South hidden; provinces: Rayong and Phuket hidden.
	if *s.Regional.SuppressedCount != 4 {
		t.Fatalf("regional suppressed_count = %d, want 4", *s.Regional.SuppressedCount)
	}
	if s.KPIs.ProvincesCovered != 1 {
		t.Fatalf("provinces_covered = %d, want only the published province", s.KPIs.ProvincesCovered)
	}
	if got := mustJSON(t, s.FilterOptions.Regions) + mustJSON(t, s.FilterOptions.Provinces); got != `["North"]["Chiang Mai"]` {
		t.Fatalf("filter options = %s", got)
	}
}

func TestBuildAllGroupsHidden(t *testing.T) {
	s := buildFrom(
		group("North", "Chiang Mai", "Corn", 4, 1),
		group("East", "Rayong", "Rice", 4, 1),
		group("South", "Phuket", "Rice", 4, 1),
	)
	if s.KPIs == nil || s.KPIs.TotalSamples != 12 || s.KPIs.PositiveSamples != nil || s.KPIs.PositivePct != nil {
		t.Fatalf("kpis = %s (3 of 12 positive is a small group and must be null)", mustJSON(t, s.KPIs))
	}
	if len(s.Regional.Provinces)+len(s.Regional.Regions)+len(s.Commodities.Distribution)+len(s.Heatmap.Cells) != 0 {
		t.Fatalf("expected no groups, got %s", mustJSON(t, s))
	}
	if *s.Regional.SuppressedCount != 6 || *s.Commodities.SuppressedCount != 2 {
		t.Fatalf("suppressed = %d %d", *s.Regional.SuppressedCount, *s.Commodities.SuppressedCount)
	}
	if s.FilterOptions.DateRange == nil {
		t.Fatalf("12 samples may publish their collection date range")
	}
}

func TestBuildMasksPositiveCountsThatExposeSmallGroups(t *testing.T) {
	// Chiang Mai has 3 positives of 8 (a small group) and must show only its sample count; Lampang has a safe 7/12 split.
	// The 10 samples without a province keep the hidden positives (3 + 5) and negatives (5 + 5) large enough to pool.
	s := buildFrom(group("North", "Chiang Mai", "Corn", 8, 3), group("North", "Lampang", "Rice", 12, 7), group("North", "", "Beans", 10, 5))
	if s.KPIs.PositiveSamples == nil || *s.KPIs.PositiveSamples != 15 {
		t.Fatalf("kpis = %s", mustJSON(t, s.KPIs))
	}
	byName := map[string]Province{}
	for _, p := range s.Regional.Provinces {
		byName[p.Province] = p
	}
	cm := byName["Chiang Mai"]
	if cm.PositiveCount != nil || cm.PositivePct != nil || cm.DominantToxin != nil || cm.DominantCommodity != nil {
		t.Fatalf("Chiang Mai must keep only its sample count, got %s", mustJSON(t, cm))
	}
	if lp := byName["Lampang"]; lp.PositiveCount == nil || *lp.PositiveCount != 7 || *lp.DominantToxin != "AFB1" || *lp.DominantCommodity != "Rice" {
		t.Fatalf("Lampang = %s", mustJSON(t, lp))
	}
}

func TestBuildHeatmapRemainderSuppression(t *testing.T) {
	// Region North has 17 samples: Corn 8, Rice 9. KPI 17, so a published remainder of nothing is fine.
	s := buildFrom(group("North", "Chiang Mai", "Corn", 8, 0), group("North", "Chiang Mai", "Rice", 9, 0))
	if len(s.Heatmap.Cells) != 2 {
		t.Fatalf("cells = %s", mustJSON(t, s.Heatmap))
	}
	// A cell below the threshold is omitted and drags the smallest remaining cell with it when its remainder would be < 5.
	s = buildFrom(group("North", "Chiang Mai", "Corn", 8, 0), group("North", "Chiang Mai", "Rice", 9, 0), group("North", "Chiang Mai", "Beans", 3, 0))
	if got := mustJSON(t, s.Heatmap); strings.Contains(got, "Beans") || strings.Contains(got, "Corn") {
		t.Fatalf("heatmap leaks small remainder: %s", got)
	}
	// Only Rice survives: Beans (3) is hidden, and hiding it alone would leave a remainder of 3 inside North.
	if got := mustJSON(t, s.Heatmap); got != `{"cells":[{"region":"North","commodity":"Rice","sample_count":9,"positive_pct":0}],"regions":["North"],"commodities":["Rice"]}` {
		t.Fatalf("heatmap = %s", got)
	}
}

func TestBuildProvinceRemainderInsideRegion(t *testing.T) {
	// North has 20 samples; provinces of 14 and 4 plus 2 with a blank province. The 4-sample province is hidden, which would let
	// 20-14 = 6 stand, but the 2 blank-province samples are also part of the remainder: 6 is safe. Add a province of 5 -> remainder 1.
	rows := group("North", "A", "Corn", 14, 0)
	rows = append(rows, group("North", "B", "Corn", 5, 0)...)
	rows = append(rows, group("North", "", "Corn", 1, 0)...)
	s := buildFrom(rows, group("South", "C", "Corn", 10, 0))
	for _, p := range s.Regional.Provinces {
		if p.Region == "North" && p.Province == "B" {
			t.Fatalf("province B must be hidden so North's remainder is not 1: %s", mustJSON(t, s.Regional.Provinces))
		}
	}
	if len(s.Regional.Provinces) == 0 {
		t.Fatalf("provinces unexpectedly all hidden: %s", mustJSON(t, s))
	}
}

func TestBuildDropsProvincesWithoutRegion(t *testing.T) {
	s := buildFrom(group("", "Nowhere", "Corn", 10, 0), group("North", "A", "Corn", 10, 0))
	if got := mustJSON(t, s.Regional.Provinces); strings.Contains(got, "Nowhere") {
		t.Fatalf("province without a region published: %s", got)
	}
}

func TestBuildToxinsAndKPIs(t *testing.T) {
	rows := group("North", "A", "Corn", 30, 12)
	for i := range 12 {
		rows[i].PositiveToxins = []string{"AFB1", "OTA"}
		rows[i].TestedToxins = []string{"AFB1", "OTA"}
	}
	// A toxin tested on only 3 samples is hidden.
	for i := range 3 {
		rows[i].TestedToxins = append(rows[i].TestedToxins, "DON")
	}
	s := buildFrom(rows)
	codes := []string{}
	for _, tx := range s.Toxins.Distribution {
		codes = append(codes, tx.ToxinCode)
	}
	if strings.Join(codes, ",") != "AFB1,OTA" {
		t.Fatalf("toxin codes = %v", codes)
	}
	if s.KPIs.ActiveToxinsDetected != 2 {
		t.Fatalf("active toxins = %d", s.KPIs.ActiveToxinsDetected)
	}
}

func TestBuildActiveToxinKPIExcludesHiddenPositiveCounts(t *testing.T) {
	s := buildFrom(group("North", "A", "Corn", 10, 1))
	if len(s.Toxins.Distribution) != 1 || s.Toxins.Distribution[0].PositiveCount != nil {
		t.Fatalf("toxin positive count must be hidden: %s", mustJSON(t, s.Toxins.Distribution))
	}
	if s.KPIs.ActiveToxinsDetected != 0 {
		t.Fatalf("active toxins = %d, want only safely visible positive counts", s.KPIs.ActiveToxinsDetected)
	}
}

func TestPublishDateRangeIsCoarsenedToWholeMonths(t *testing.T) {
	for _, tc := range []struct{ from, to, wantFrom, wantTo string }{
		{"2026-01-17", "2026-02-01", "2026-01-01", "2026-02-28"},
		{"2026-03-31", "2026-03-31", "2026-03-01", "2026-03-31"},
		{"2026-01-02", "2026-01-31", "2026-01-01", "2026-01-31"},
		{"2024-02-10", "2024-02-10", "2024-02-01", "2024-02-29"},
	} {
		got := publishDateRange(&dashboard.DateRange{From: tc.from, To: tc.to})
		if got == nil || got.From != tc.wantFrom || got.To != tc.wantTo {
			t.Errorf("%s..%s -> %+v, want %s..%s", tc.from, tc.to, got, tc.wantFrom, tc.wantTo)
		}
	}
	if publishDateRange(nil) != nil || publishDateRange(&dashboard.DateRange{From: "x", To: "2026-01-01"}) != nil || publishDateRange(&dashboard.DateRange{From: "2026-01-01", To: "y"}) != nil {
		t.Fatal("absent or malformed range must publish nothing")
	}
}

func TestHiddenCount(t *testing.T) {
	if got := hiddenCount(1); got != nil {
		t.Fatalf("one hidden group must be null, got %d", *got)
	}
	for _, n := range []int{0, 2, 7} {
		if got := hiddenCount(n); got == nil || *got != n {
			t.Fatalf("hiddenCount(%d) = %v", n, derefOrNil(got))
		}
	}
}

func TestCellViewUsesRealPositiveCount(t *testing.T) {
	if got := (Cell{SampleCount: 20, PositivePct: fp(33.3), positive: 6}).view(); got != (child{samples: 20, positive: 6}) {
		t.Fatalf("view = %+v", got)
	}
	if got := (Cell{SampleCount: 20, positive: 6}).view(); got != (child{samples: 20, positiveHidden: true}) {
		t.Fatalf("hidden view = %+v", got)
	}
}

// TestBuildRandomDatasetsKeepEveryPublishedGroupSafe checks the release invariants on many generated datasets:
// published groups have at least MinGroupSize samples, no remainder against a parent is 1..4, and hidden names never appear.
func TestBuildRandomDatasetsKeepEveryPublishedGroupSafe(t *testing.T) {
	rng := rand.New(rand.NewPCG(7, 11))
	regions := []string{"North", "East", "South", "Central"}
	provinces := map[string][]string{"North": {"A", "B"}, "East": {"C", "D"}, "South": {"E"}, "Central": {"F", "G"}}
	commodities := []string{"Corn", "Rice", "Beans"}
	for range 300 {
		var rows []dashboard.SampleRow
		for _, r := range regions {
			for _, p := range provinces[r] {
				for _, c := range commodities {
					n := rng.IntN(14)
					rows = append(rows, group(r, p, c, n, rng.IntN(n+1))...)
				}
			}
		}
		s := buildFrom(rows)
		if s.KPIs == nil {
			continue
		}
		checkRemainder(t, "regions", s.KPIs.TotalSamples, sumSamples(s.Regional.Regions, func(r Region) int { return r.SampleCount }))
		checkRemainder(t, "provinces", s.KPIs.TotalSamples, sumSamples(s.Regional.Provinces, func(p Province) int { return p.SampleCount }))
		checkRemainder(t, "commodities", s.KPIs.TotalSamples, sumSamples(s.Commodities.Distribution, func(c Commodity) int { return c.SampleCount }))
		for _, p := range s.Regional.Provinces {
			if !slices.ContainsFunc(s.Regional.Regions, func(r Region) bool { return r.Region == p.Region }) {
				t.Fatalf("province of a hidden region: %+v", p)
			}
		}
		for _, r := range s.Regional.Regions {
			sum := 0
			for _, p := range s.Regional.Provinces {
				if p.Region == r.Region {
					sum += p.SampleCount
				}
			}
			checkRemainder(t, "provinces of "+r.Region, r.SampleCount, sum)
		}
		for _, c := range s.Heatmap.Cells {
			if c.SampleCount < MinGroupSize {
				t.Fatalf("cell below threshold: %+v", c)
			}
		}
	}
}

func checkRemainder(t *testing.T, name string, total, published int) {
	t.Helper()
	if rest := total - published; rest != 0 && rest < MinGroupSize {
		t.Fatalf("%s leave a remainder of %d (total %d, published %d)", name, rest, total, published)
	}
}

func sumSamples[T any](in []T, samples func(T) int) (n int) {
	for _, r := range in {
		n += samples(r)
	}
	return n
}

func TestBuildDominantNamesMustBePublished(t *testing.T) {
	// Eight samples over four commodities of two samples each: the dominant commodity is a hidden group.
	rows := append(group("North", "A", "Beans", 2, 0), group("North", "A", "Corn", 2, 0)...)
	rows = append(rows, group("North", "A", "Peanut", 2, 0)...)
	rows = append(rows, group("North", "A", "Rice", 2, 0)...)
	s := buildFrom(rows)
	if len(s.Regional.Provinces) != 1 || s.Regional.Provinces[0].PositiveCount == nil {
		t.Fatalf("setup: provinces = %s", mustJSON(t, s.Regional.Provinces))
	}
	if p := s.Regional.Provinces[0]; p.DominantCommodity != nil || *p.DominantToxin != "None" {
		t.Fatalf("dominant commodity must be null, toxin the None placeholder: %s", mustJSON(t, p))
	}

	// Toxin X is tested on 12 samples and positive in 10 (2 negatives: masked), while the province itself
	// has a safe 10 positive / 10 negative split, so the province must not name X as its dominant toxin.
	rows = group("North", "A", "Corn", 20, 10)
	for i := range rows {
		rows[i].TestedToxins = nil
		rows[i].PositiveToxins = nil
		if i < 12 {
			rows[i].TestedToxins = []string{"X"}
		}
		if i < 10 {
			rows[i].PositiveToxins = []string{"X"}
		}
	}
	s = buildFrom(rows)
	if p := s.Regional.Provinces[0]; p.PositiveCount == nil || p.DominantToxin != nil || *p.DominantCommodity != "Corn" {
		t.Fatalf("dominant toxin must be null when the toxin's positive count is masked: %s", mustJSON(t, p))
	}
}

func TestDataThroughCapsAtToday(t *testing.T) {
	r := &DateRange{From: "2026-03-01", To: "2026-03-31"}
	if got := dataThrough(r, time.Date(2026, 3, 15, 9, 0, 0, 0, time.UTC)); got.Format(time.RFC3339) != "2026-03-15T00:00:00Z" {
		t.Fatalf("mid-month = %s", *got)
	}
	if got := dataThrough(r, time.Date(2026, 6, 15, 9, 0, 0, 0, time.UTC)); got.Format(time.RFC3339) != "2026-03-31T00:00:00Z" {
		t.Fatalf("past month = %s", *got)
	}
	if got := dataThrough(r, time.Date(2026, 3, 31, 0, 30, 0, 0, platform.Bangkok)); got.Format(time.RFC3339) != "2026-03-31T00:00:00Z" {
		t.Fatalf("early Bangkok morning = %s", *got)
	}
	if dataThrough(nil, time.Now()) != nil {
		t.Fatal("no range means no data_through")
	}
}

// A province of a hidden region gives the region away: total - published regions - that province pins down the rest.
func TestBuildPublishesNoProvinceOfAHiddenRegion(t *testing.T) {
	s := buildFrom(
		group("Central", "Bangkok", "Corn", 1, 0),
		group("Northern", "Chiang Mai", "Corn", 12, 0),
		group("Eastern", "Chon Buri", "Corn", 15, 10),
		group("Eastern", "Rayong", "Corn", 2, 0),
		group("Eastern", "Trat", "Corn", 2, 0),
	)
	published := map[string]bool{}
	for _, r := range s.Regional.Regions {
		published[r.Region] = true
	}
	for _, p := range s.Regional.Provinces {
		if !published[p.Region] {
			t.Fatalf("province of a hidden region published: %s", mustJSON(t, s.Regional))
		}
	}
	if len(published) == 0 {
		t.Fatalf("expected a published region: %s", mustJSON(t, s.Regional))
	}
}
