package snapshot

import (
	"cmp"
	"slices"
	"strings"
	"time"

	"github.com/agriscan-pro/agriscan/backend/internal/dashboard"
)

// noneLabel is the internal dashboard's placeholder for "no dominant toxin/commodity".
const noneLabel = "None"

func (p Province) view() child     { return newChild(p.SampleCount, p.PositiveCount) }
func (r Region) view() child       { return newChild(r.SampleCount, r.PositiveCount) }
func (c Commodity) view() child    { return newChild(c.SampleCount, c.PositiveCount) }
func (i Intersection) view() child { return child{samples: i.SampleCount, positiveHidden: true} }

// view returns the cell as a partition member using its real positive count (the count itself is never published).
func (c Cell) view() child {
	if c.PositivePct == nil {
		return child{samples: c.SampleCount, positiveHidden: true}
	}
	return child{samples: c.SampleCount, positive: c.positive}
}

// Build applies Public Snapshot v2 suppression to the internal dashboard aggregates: groups below
// MinGroupSize are omitted, groups needed to stop back-calculation from totals are omitted with them,
// and any positive count or percentage that would expose a small group becomes null.
func Build(in dashboard.Sections) Sections {
	k := in.KPIs
	if k.TotalSamples < MinGroupSize {
		return emptySections()
	}
	positive, _ := positiveFields(k.TotalSamples, k.PositiveSamples, k.PositivePct)
	total := newChild(k.TotalSamples, positive)

	regions := publishRegions(in.Regional.Regions, total)
	commodities := publishCommodities(in.Commodities.Distribution, total)
	toxins := publishToxins(in.Toxins.Distribution)
	provinces := publishProvinces(in.Regional.Provinces, total, regions, commodities, toxins)
	cells := publishHeatmap(in.Heatmap.Cells, regions, commodities)

	return Sections{
		FilterOptions: FilterOptions{
			Commodities: sortedNames(commodities, func(c Commodity) string { return c.Commodity }),
			Regions:     sortedNames(regions, func(r Region) string { return r.Region }),
			Provinces:   sortedNames(provinces, func(p Province) string { return p.Province }),
			DateRange:   publishDateRange(in.FilterOptions.DateRange),
		},
		KPIs: publishKPIs(k, provinces, toxins),
		Regional: Regional{
			Provinces:       provinces,
			Regions:         regions,
			SuppressedCount: hiddenCount(len(in.Regional.Provinces) + len(in.Regional.Regions) - len(provinces) - len(regions)),
		},
		Commodities: Commodities{
			Distribution:    commodities,
			SuppressedCount: hiddenCount(len(in.Commodities.Distribution) - len(commodities)),
		},
		Toxins:          Toxins{Distribution: toxins},
		Heatmap:         heatmapOf(cells),
		CoContamination: publishCoContamination(in.CoContamination, k, toxins),
	}
}

// publishDateRange widens the collection_date span to whole months, so an exact date of a hidden group
// cannot be read from either end. It returns nil when the span is absent or malformed.
func publishDateRange(r *dashboard.DateRange) *DateRange {
	if r == nil {
		return nil
	}
	from, fromErr := time.Parse(time.DateOnly, r.From)
	to, toErr := time.Parse(time.DateOnly, r.To)
	if fromErr != nil || toErr != nil {
		return nil
	}
	return &DateRange{
		From: from.AddDate(0, 0, 1-from.Day()).Format(time.DateOnly),
		To:   to.AddDate(0, 1, -to.Day()).Format(time.DateOnly),
	}
}

func emptySections() Sections {
	return Sections{
		FilterOptions:   FilterOptions{Commodities: []string{}, Regions: []string{}, Provinces: []string{}},
		Regional:        Regional{Provinces: []Province{}, Regions: []Region{}},
		Commodities:     Commodities{Distribution: []Commodity{}},
		Toxins:          Toxins{Distribution: []Toxin{}},
		Heatmap:         Heatmap{Cells: []Cell{}, Regions: []string{}, Commodities: []string{}},
		CoContamination: publishCoContamination(dashboard.CoContaminationSection{}, dashboard.KPIs{}, nil),
	}
}

// hiddenCount reports how many groups were hidden. Exactly one hidden group is reported as null,
// because a total that discloses it would let a reader pin the hidden group down.
func hiddenCount(n int) *int {
	if n == 1 {
		return nil
	}
	return &n
}

func publishRegions(in []dashboard.RegionStat, total child) []Region {
	rows := make([]Region, 0, len(in))
	for _, r := range in {
		if r.SampleCount < MinGroupSize {
			continue
		}
		count, pct := positiveFields(r.SampleCount, r.PositiveCount, r.PositivePct)
		rows = append(rows, Region{Region: r.Region, SampleCount: r.SampleCount, PositiveCount: count, PositivePct: pct})
	}
	slices.SortStableFunc(rows, func(a, b Region) int {
		return cmp.Or(cmp.Compare(b.SampleCount, a.SampleCount), cmp.Compare(a.Region, b.Region))
	})
	return shrink(total, rows, always, Region.view)
}

func publishCommodities(in []dashboard.CommodityStat, total child) []Commodity {
	rows := make([]Commodity, 0, len(in))
	for _, c := range in {
		if c.SampleCount < MinGroupSize {
			continue
		}
		count, pct := positiveFields(c.SampleCount, c.PositiveCount, c.PositivePct)
		rows = append(rows, Commodity{Commodity: c.Commodity, SampleCount: c.SampleCount, PositiveCount: count, PositivePct: pct})
	}
	return shrink(total, rows, always, Commodity.view)
}

// publishProvinces publishes provinces of published regions only, because a province of a hidden region helps to
// work that region out. It keeps them consistent with both the grand total and their region, repeating until
// hiding a province for one parent does not unbalance the other.
func publishProvinces(in []dashboard.ProvinceStat, total child, regions []Region, commodities []Commodity, toxins []Toxin) []Province {
	commodityNames := make(map[string]struct{}, len(commodities))
	for _, c := range commodities {
		commodityNames[c.Commodity] = struct{}{}
	}
	toxinCodes := make(map[string]struct{}, len(toxins))
	for _, t := range toxins {
		if t.PositiveCount != nil {
			toxinCodes[t.ToxinCode] = struct{}{}
		}
	}
	regionNames := make(map[string]struct{}, len(regions))
	for _, r := range regions {
		regionNames[r.Region] = struct{}{}
	}
	rows := make([]Province, 0, len(in))
	for _, p := range in {
		if _, shown := regionNames[p.Region]; !shown || p.SampleCount < MinGroupSize || p.Region == "" {
			continue
		}
		count, pct := positiveFields(p.SampleCount, p.PositiveCount, p.PositivePct)
		row := Province{Province: p.Province, Region: p.Region, SampleCount: p.SampleCount, PositiveCount: count, PositivePct: pct}
		if count != nil {
			row.DominantToxin = publishedName(p.DominantToxin, toxinCodes)
			row.DominantCommodity = publishedName(p.DominantCommodity, commodityNames)
		}
		rows = append(rows, row)
	}
	for {
		before := len(rows)
		rows = shrink(total, rows, always, Province.view)
		for _, r := range regions {
			rows = shrink(r.view(), rows, func(p Province) bool { return p.Region == r.Region }, Province.view)
		}
		if len(rows) == before {
			return rows
		}
	}
}

// publishedName returns name only when it is the "None" placeholder or a name the file already publishes.
func publishedName(name string, published map[string]struct{}) *string {
	if _, ok := published[name]; !ok && name != noneLabel {
		return nil
	}
	return &name
}

func publishToxins(in []dashboard.ToxinStat) []Toxin {
	rows := make([]Toxin, 0, len(in))
	for _, t := range in {
		if t.TestedCount < MinGroupSize {
			continue
		}
		count, pct := positiveFields(t.TestedCount, t.PositiveCount, t.PositivePct)
		rows = append(rows, Toxin{ToxinCode: t.ToxinCode, Label: t.Label, TestedCount: t.TestedCount, PositiveCount: count, PositivePct: pct})
	}
	slices.SortStableFunc(rows, func(a, b Toxin) int {
		return cmp.Or(cmp.Compare(b.TestedCount, a.TestedCount), cmp.Compare(a.ToxinCode, b.ToxinCode))
	})
	return rows
}

// publishHeatmap keeps cells whose region and commodity are published, then hides further cells until
// the cells of every region and of every commodity leave a safe remainder.
func publishHeatmap(in []dashboard.HeatmapCell, regions []Region, commodities []Commodity) []Cell {
	regionSet := make(map[string]struct{}, len(regions))
	for _, r := range regions {
		regionSet[r.Region] = struct{}{}
	}
	commoditySet := make(map[string]struct{}, len(commodities))
	for _, c := range commodities {
		commoditySet[c.Commodity] = struct{}{}
	}
	cells := make([]Cell, 0, len(in))
	for _, c := range in {
		_, regionOK := regionSet[c.Region]
		_, commodityOK := commoditySet[c.Commodity]
		if c.SampleCount < MinGroupSize || !regionOK || !commodityOK {
			continue
		}
		_, pct := positiveFields(c.SampleCount, c.PositiveCount, c.PositivePct)
		cells = append(cells, Cell{Region: c.Region, Commodity: c.Commodity, SampleCount: c.SampleCount, PositivePct: pct, positive: c.PositiveCount})
	}
	for {
		before := len(cells)
		for _, r := range regions {
			cells = shrink(r.view(), cells, func(c Cell) bool { return c.Region == r.Region }, Cell.view)
		}
		for _, c := range commodities {
			cells = shrink(c.view(), cells, func(x Cell) bool { return x.Commodity == c.Commodity }, Cell.view)
		}
		if len(cells) == before {
			return cells
		}
	}
}

func heatmapOf(cells []Cell) Heatmap {
	regions := sortedNames(cells, func(c Cell) string { return c.Region })
	commodities := sortedNames(cells, func(c Cell) string { return c.Commodity })
	return Heatmap{Cells: cells, Regions: regions, Commodities: commodities}
}

// publishKPIs counts only what the file publishes, so a hidden province or toxin cannot be inferred from a total.
func publishKPIs(k dashboard.KPIs, provinces []Province, toxins []Toxin) *KPIs {
	count, pct := positiveFields(k.TotalSamples, k.PositiveSamples, k.PositivePct)
	names := make(map[string]struct{}, len(provinces))
	for _, p := range provinces {
		names[p.Province] = struct{}{}
	}
	var active int
	for _, t := range toxins {
		if t.PositiveCount != nil && *t.PositiveCount > 0 {
			active++
		}
	}
	return &KPIs{
		TotalSamples:         k.TotalSamples,
		PositiveSamples:      count,
		PositivePct:          pct,
		ProvincesCovered:     len(names),
		ActiveToxinsDetected: active,
	}
}

// sortedNames returns the distinct, sorted, non-blank names of items (never nil).
func sortedNames[T any](items []T, name func(T) string) []string {
	out := make([]string, 0, len(items))
	for _, item := range items {
		if n := strings.TrimSpace(name(item)); n != "" {
			out = append(out, n)
		}
	}
	slices.Sort(out)
	return slices.Compact(out)
}
