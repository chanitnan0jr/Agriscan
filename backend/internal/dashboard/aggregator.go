// Package dashboard implements internal dashboard analytics and aggregation.
package dashboard

import (
	"cmp"
	"maps"
	"math"
	"slices"
	"strings"

	"github.com/agriscan-pro/agriscan/backend/internal/samples"
)

const (
	// SchemaVersion is the contract schema version for dashboard payloads.
	SchemaVersion = 2

	maxIntersections = 15
	noneLabel        = "None"
)

// SampleRow holds the sample metadata and distinct tested/positive toxin codes. Rows share equal lists of codes: read them only.
type SampleRow struct {
	Region         string
	Province       string
	SubType        string
	CollectionDate string
	TestedToxins   []string
	PositiveToxins []string
}

// Response is the top-level JSON payload returned by GET /api/v1/dashboard.
type Response struct {
	SchemaVersion int      `json:"schema_version"`
	DataScope     string   `json:"data_scope"`
	Sections      Sections `json:"sections"`
}

// Sections contains all 7 analytical blocks for the internal dashboard.
type Sections struct {
	FilterOptions   FilterOptions          `json:"filter_options"`
	KPIs            KPIs                   `json:"kpis"`
	Regional        RegionalSection        `json:"regional"`
	Commodities     CommoditiesSection     `json:"commodities"`
	Toxins          ToxinsSection          `json:"toxins"`
	Heatmap         HeatmapSection         `json:"heatmap"`
	CoContamination CoContaminationSection `json:"co_contamination"`
}

// DateRange represents the inclusive [from, to] collection_date span (YYYY-MM-DD).
type DateRange struct {
	From string `json:"from"`
	To   string `json:"to"`
}

// FilterOptions lists available filter dropdown values and collection date bounds.
type FilterOptions struct {
	Commodities []string   `json:"commodities"`
	Regions     []string   `json:"regions"`
	Provinces   []string   `json:"provinces"`
	DateRange   *DateRange `json:"date_range"`
}

// KPIs holds the headline contamination metrics for the active dataset.
type KPIs struct {
	TotalSamples         int     `json:"total_samples"`
	PositiveSamples      int     `json:"positive_samples"`
	PositivePct          float64 `json:"positive_pct"`
	ProvincesCovered     int     `json:"provinces_covered"`
	ActiveToxinsDetected int     `json:"active_toxins_detected"`
}

// ProvinceStat summarizes contamination metrics for a single province.
type ProvinceStat struct {
	Province          string  `json:"province"`
	Region            string  `json:"region"`
	SampleCount       int     `json:"sample_count"`
	PositiveCount     int     `json:"positive_count"`
	PositivePct       float64 `json:"positive_pct"`
	DominantToxin     string  `json:"dominant_toxin"`
	DominantCommodity string  `json:"dominant_commodity"`
}

// RegionStat summarizes contamination metrics for a geographic region.
type RegionStat struct {
	Region        string  `json:"region"`
	SampleCount   int     `json:"sample_count"`
	PositiveCount int     `json:"positive_count"`
	PositivePct   float64 `json:"positive_pct"`
}

// RegionalSection groups province-level and region-level breakdowns.
type RegionalSection struct {
	Provinces       []ProvinceStat `json:"provinces"`
	Regions         []RegionStat   `json:"regions"`
	SuppressedCount int            `json:"suppressed_count"`
}

// CommodityStat summarizes contamination metrics for a single sub_type commodity.
type CommodityStat struct {
	Commodity     string  `json:"commodity"`
	SampleCount   int     `json:"sample_count"`
	PositiveCount int     `json:"positive_count"`
	PositivePct   float64 `json:"positive_pct"`
}

// CommoditiesSection holds the commodity contamination breakdown.
type CommoditiesSection struct {
	Distribution    []CommodityStat `json:"distribution"`
	SuppressedCount int             `json:"suppressed_count"`
}

// ToxinStat summarizes test and detection counts for a single mycotoxin code.
type ToxinStat struct {
	ToxinCode     string  `json:"toxin_code"`
	Label         string  `json:"label"`
	TestedCount   int     `json:"tested_count"`
	PositiveCount int     `json:"positive_count"`
	PositivePct   float64 `json:"positive_pct"`
}

// ToxinsSection holds the per-mycotoxin detection distribution.
type ToxinsSection struct {
	Distribution []ToxinStat `json:"distribution"`
}

// HeatmapCell represents a single (region, commodity) contamination cell.
type HeatmapCell struct {
	Region      string `json:"region"`
	Commodity   string `json:"commodity"`
	SampleCount int    `json:"sample_count"`
	// PositiveCount is the exact number of samples in the cell with at least one positive toxin.
	PositiveCount int     `json:"positive_count"`
	PositivePct   float64 `json:"positive_pct"`
}

// HeatmapSection holds the region × commodity contamination matrix.
type HeatmapSection struct {
	Cells       []HeatmapCell `json:"cells"`
	Regions     []string      `json:"regions"`
	Commodities []string      `json:"commodities"`
}

// CoContaminationSummary holds headline multi-toxin co-occurrence statistics.
type CoContaminationSummary struct {
	AvgToxinsPerSample float64 `json:"avg_toxins_per_sample"`
	PctTwoPlus         float64 `json:"pct_two_plus"`
	PctThreePlus       float64 `json:"pct_three_plus"`
	MostCommonPair     string  `json:"most_common_pair"`
}

// ToxinIntersection represents an exact co-occurring combination of positive mycotoxins (UpSet plot).
type ToxinIntersection struct {
	Toxins      []string `json:"toxins"`
	SampleCount int      `json:"sample_count"`
	Pct         float64  `json:"pct"`
}

// NetworkNode represents a mycotoxin vertex in the co-occurrence network graph.
type NetworkNode struct {
	ID        string `json:"id"`
	Label     string `json:"label"`
	Frequency int    `json:"frequency"`
}

// NetworkLink represents a pairwise co-occurrence edge between two mycotoxins.
type NetworkLink struct {
	Source string `json:"source"`
	Target string `json:"target"`
	Value  int    `json:"value"`
}

// NetworkGraph holds the nodes and links for the co-contamination network visualization.
type NetworkGraph struct {
	Nodes []NetworkNode `json:"nodes"`
	Links []NetworkLink `json:"links"`
}

// CoContaminationSection holds multi-mycotoxin distribution, UpSet intersections, and network graph.
type CoContaminationSection struct {
	Summary         CoContaminationSummary `json:"summary"`
	ToxinsPerSample map[string]int         `json:"toxins_per_sample"`
	Intersections   []ToxinIntersection    `json:"intersections"`
	Network         NetworkGraph           `json:"network"`
}

// BuildSections normalizes rows once and computes all 7 internal dashboard analytical sections.
func BuildSections(rows []SampleRow, filterOpts FilterOptions) Sections {
	norm := make([]SampleRow, len(rows))
	for i, r := range rows {
		norm[i] = SampleRow{
			Region:         strings.TrimSpace(r.Region),
			Province:       strings.TrimSpace(r.Province),
			SubType:        strings.TrimSpace(r.SubType),
			CollectionDate: strings.TrimSpace(r.CollectionDate),
			TestedToxins:   uniqueSorted(r.TestedToxins),
			PositiveToxins: uniqueSorted(r.PositiveToxins),
		}
	}

	return Sections{
		FilterOptions:   normalizeFilterOptions(filterOpts),
		KPIs:            buildKPIs(norm),
		Regional:        buildRegional(norm),
		Commodities:     buildCommodities(norm),
		Toxins:          buildToxins(norm),
		Heatmap:         buildHeatmap(norm),
		CoContamination: buildCoContamination(norm),
	}
}

func normalizeFilterOptions(fo FilterOptions) FilterOptions {
	if fo.Commodities == nil {
		fo.Commodities = []string{}
	}
	if fo.Regions == nil {
		fo.Regions = []string{}
	}
	if fo.Provinces == nil {
		fo.Provinces = []string{}
	}
	return fo
}

func buildKPIs(rows []SampleRow) KPIs {
	total := len(rows)
	var positive int
	provinces := make(map[string]struct{})
	activeToxins := make(map[string]struct{})

	for _, r := range rows {
		if r.Province != "" {
			provinces[r.Province] = struct{}{}
		}
		if len(r.PositiveToxins) > 0 {
			positive++
			for _, t := range r.PositiveToxins {
				activeToxins[t] = struct{}{}
			}
		}
	}

	return KPIs{
		TotalSamples:         total,
		PositiveSamples:      positive,
		PositivePct:          pct1(positive, total),
		ProvincesCovered:     len(provinces),
		ActiveToxinsDetected: len(activeToxins),
	}
}

type countPair struct {
	samples  int
	positive int
}

func (c *countPair) add(isPositive bool) {
	c.samples++
	if isPositive {
		c.positive++
	}
}

type provinceAccumulator struct {
	region        string
	counts        countPair
	toxinCounts   map[string]int
	subTypeCounts map[string]int
}

func (p *provinceAccumulator) record(r SampleRow) {
	isPos := len(r.PositiveToxins) > 0
	p.counts.add(isPos)
	if r.SubType != "" {
		p.subTypeCounts[r.SubType]++
	}
	for _, t := range r.PositiveToxins {
		p.toxinCounts[t]++
	}
}

func buildRegional(rows []SampleRow) RegionalSection {
	provMap := make(map[string]*provinceAccumulator)
	regMap := make(map[string]countPair)

	for _, r := range rows {
		isPos := len(r.PositiveToxins) > 0
		if r.Province != "" {
			acc := provMap[r.Province]
			if acc == nil {
				acc = &provinceAccumulator{
					region:        r.Region,
					toxinCounts:   make(map[string]int),
					subTypeCounts: make(map[string]int),
				}
				provMap[r.Province] = acc
			}
			acc.record(r)
		}
		if r.Region != "" {
			rc := regMap[r.Region]
			rc.add(isPos)
			regMap[r.Region] = rc
		}
	}

	provinces := make([]ProvinceStat, 0, len(provMap))
	for k, acc := range provMap {
		provinces = append(provinces, ProvinceStat{
			Province:          k,
			Region:            acc.region,
			SampleCount:       acc.counts.samples,
			PositiveCount:     acc.counts.positive,
			PositivePct:       pct1(acc.counts.positive, acc.counts.samples),
			DominantToxin:     topKey(acc.toxinCounts, noneLabel),
			DominantCommodity: topKey(acc.subTypeCounts, noneLabel),
		})
	}
	slices.SortFunc(provinces, func(a, b ProvinceStat) int {
		return cmp.Or(cmp.Compare(b.SampleCount, a.SampleCount), cmp.Compare(a.Province, b.Province))
	})

	regions := make([]RegionStat, 0, len(regMap))
	for k, rc := range regMap {
		regions = append(regions, RegionStat{
			Region:        k,
			SampleCount:   rc.samples,
			PositiveCount: rc.positive,
			PositivePct:   pct1(rc.positive, rc.samples),
		})
	}
	slices.SortFunc(regions, func(a, b RegionStat) int {
		return cmp.Or(
			cmp.Compare(b.PositivePct, a.PositivePct),
			cmp.Compare(b.SampleCount, a.SampleCount),
			cmp.Compare(a.Region, b.Region),
		)
	})

	return RegionalSection{
		Provinces: provinces,
		Regions:   regions,
	}
}

func buildCommodities(rows []SampleRow) CommoditiesSection {
	commMap := make(map[string]countPair)
	for _, r := range rows {
		if r.SubType == "" {
			continue
		}
		cc := commMap[r.SubType]
		cc.add(len(r.PositiveToxins) > 0)
		commMap[r.SubType] = cc
	}

	dist := make([]CommodityStat, 0, len(commMap))
	for k, cc := range commMap {
		dist = append(dist, CommodityStat{
			Commodity:     k,
			SampleCount:   cc.samples,
			PositiveCount: cc.positive,
			PositivePct:   pct1(cc.positive, cc.samples),
		})
	}
	slices.SortFunc(dist, func(a, b CommodityStat) int {
		return cmp.Or(cmp.Compare(b.SampleCount, a.SampleCount), cmp.Compare(a.Commodity, b.Commodity))
	})

	return CommoditiesSection{Distribution: dist}
}

func buildToxins(rows []SampleRow) ToxinsSection {
	tested := make(map[string]int)
	positive := make(map[string]int)

	for _, r := range rows {
		for _, t := range r.TestedToxins {
			tested[t]++
		}
		for _, t := range r.PositiveToxins {
			positive[t]++
		}
	}

	dist := make([]ToxinStat, 0, len(tested))
	for code, testCnt := range tested {
		posCnt := positive[code]
		dist = append(dist, ToxinStat{
			ToxinCode:     code,
			Label:         samples.ToxinLabel(code),
			TestedCount:   testCnt,
			PositiveCount: posCnt,
			PositivePct:   pct1(posCnt, testCnt),
		})
	}
	slices.SortFunc(dist, func(a, b ToxinStat) int {
		return cmp.Or(
			cmp.Compare(b.PositiveCount, a.PositiveCount),
			cmp.Compare(b.TestedCount, a.TestedCount),
			cmp.Compare(a.ToxinCode, b.ToxinCode),
		)
	})

	return ToxinsSection{Distribution: dist}
}

type heatmapKey struct {
	region    string
	commodity string
}

func buildHeatmap(rows []SampleRow) HeatmapSection {
	cellMap := make(map[heatmapKey]countPair)
	for _, r := range rows {
		if r.Region == "" || r.SubType == "" {
			continue
		}
		k := heatmapKey{region: r.Region, commodity: r.SubType}
		cc := cellMap[k]
		cc.add(len(r.PositiveToxins) > 0)
		cellMap[k] = cc
	}

	cells := make([]HeatmapCell, 0, len(cellMap))
	regSet := make(map[string]struct{})
	commSet := make(map[string]struct{})

	for k, cc := range cellMap {
		cells = append(cells, HeatmapCell{
			Region:        k.region,
			Commodity:     k.commodity,
			SampleCount:   cc.samples,
			PositiveCount: cc.positive,
			PositivePct:   pct1(cc.positive, cc.samples),
		})
		regSet[k.region] = struct{}{}
		commSet[k.commodity] = struct{}{}
	}
	slices.SortFunc(cells, func(a, b HeatmapCell) int {
		return cmp.Or(cmp.Compare(a.Region, b.Region), cmp.Compare(a.Commodity, b.Commodity))
	})

	return HeatmapSection{
		Cells:       cells,
		Regions:     sortedKeys(regSet),
		Commodities: sortedKeys(commSet),
	}
}

var coContamBucketKeys = [...]string{"", "1", "2", "3", "4+"}

type toxinPair struct {
	source string
	target string
}

func buildCoContamination(rows []SampleRow) CoContaminationSection {
	buckets := map[string]int{"1": 0, "2": 0, "3": 0, "4+": 0}
	comboCounts := make(map[string]int)
	nodeFreq := make(map[string]int)
	pairCounts := make(map[toxinPair]int)

	var (
		positiveSamples int
		totalHits       int
		twoPlus         int
		threePlus       int
	)

	for _, r := range rows {
		toxins := r.PositiveToxins
		k := len(toxins)
		if k == 0 {
			continue
		}
		positiveSamples++
		totalHits += k
		buckets[coContamBucketKeys[min(k, 4)]]++
		if k >= 2 {
			twoPlus++
		}
		if k >= 3 {
			threePlus++
		}

		comboCounts[strings.Join(toxins, "|")]++
		for i, t1 := range toxins {
			nodeFreq[t1]++
			for _, t2 := range toxins[i+1:] {
				pairCounts[toxinPair{source: t1, target: t2}]++
			}
		}
	}

	intersections := buildIntersections(comboCounts, positiveSamples)
	network := buildCoOccurrenceNetwork(nodeFreq, pairCounts)

	mostCommonPair := noneLabel
	if len(network.Links) > 0 {
		mostCommonPair = network.Links[0].Source + " + " + network.Links[0].Target
	}

	var avgToxins float64
	if positiveSamples > 0 {
		avgToxins = math.Round((float64(totalHits)/float64(positiveSamples))*100) / 100
	}

	return CoContaminationSection{
		Summary: CoContaminationSummary{
			AvgToxinsPerSample: avgToxins,
			PctTwoPlus:         pct1(twoPlus, positiveSamples),
			PctThreePlus:       pct1(threePlus, positiveSamples),
			MostCommonPair:     mostCommonPair,
		},
		ToxinsPerSample: buckets,
		Intersections:   intersections,
		Network:         network,
	}
}

func buildIntersections(comboCounts map[string]int, positiveSamples int) []ToxinIntersection {
	type entry struct {
		key  string
		item ToxinIntersection
	}
	entries := make([]entry, 0, len(comboCounts))
	for key, cnt := range comboCounts {
		entries = append(entries, entry{
			key: key,
			item: ToxinIntersection{
				Toxins:      strings.Split(key, "|"),
				SampleCount: cnt,
				Pct:         pct1(cnt, positiveSamples),
			},
		})
	}
	slices.SortFunc(entries, func(a, b entry) int {
		return cmp.Or(cmp.Compare(b.item.SampleCount, a.item.SampleCount), cmp.Compare(a.key, b.key))
	})
	limit := min(len(entries), maxIntersections)
	out := make([]ToxinIntersection, limit)
	for i := range limit {
		out[i] = entries[i].item
	}
	return out
}

func buildCoOccurrenceNetwork(nodeFreq map[string]int, pairCounts map[toxinPair]int) NetworkGraph {
	links := make([]NetworkLink, 0, len(pairCounts))
	for pair, cnt := range pairCounts {
		links = append(links, NetworkLink{
			Source: pair.source,
			Target: pair.target,
			Value:  cnt,
		})
	}
	slices.SortFunc(links, func(a, b NetworkLink) int {
		return cmp.Or(
			cmp.Compare(b.Value, a.Value),
			cmp.Compare(a.Source, b.Source),
			cmp.Compare(a.Target, b.Target),
		)
	})

	nodes := make([]NetworkNode, 0, len(nodeFreq))
	for code, freq := range nodeFreq {
		nodes = append(nodes, NetworkNode{
			ID:        code,
			Label:     samples.ToxinLabel(code),
			Frequency: freq,
		})
	}
	slices.SortFunc(nodes, func(a, b NetworkNode) int {
		return cmp.Or(cmp.Compare(b.Frequency, a.Frequency), cmp.Compare(a.ID, b.ID))
	})

	return NetworkGraph{Nodes: nodes, Links: links}
}

func sortedKeys(set map[string]struct{}) []string {
	if len(set) == 0 {
		return []string{}
	}
	return slices.Sorted(maps.Keys(set))
}

// uniqueSorted returns items itself when there is nothing to change, so callers must only read the result.
func uniqueSorted(items []string) []string {
	if len(items) > 0 && isUniqueSorted(items) {
		return items
	}
	out := make([]string, 0, len(items))
	for _, raw := range items {
		if v := strings.ToUpper(strings.TrimSpace(raw)); v != "" {
			out = append(out, v)
		}
	}
	slices.Sort(out)
	return slices.Compact(out)
}

// isUniqueSorted checks the order because the database sorts by its own collation, not by Go's.
func isUniqueSorted(items []string) bool {
	previous := ""
	for _, item := range items {
		if item <= previous || item != strings.ToUpper(strings.TrimSpace(item)) {
			return false
		}
		previous = item
	}
	return true
}

func topKey(counts map[string]int, fallback string) string {
	bestKey := fallback
	bestCount := 0
	for k, cnt := range counts {
		if cnt > bestCount || (cnt == bestCount && k < bestKey) {
			bestKey = k
			bestCount = cnt
		}
	}
	return bestKey
}

func pct1(num, den int) float64 {
	if den <= 0 {
		return 0
	}
	return math.Round((float64(num)*100.0/float64(den))*10) / 10
}
