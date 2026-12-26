package snapshot

import (
	"math"
	"slices"

	"github.com/agriscan-pro/agriscan/backend/internal/dashboard"
)

// at returns the bucket for toxin-count class 1..4 (4 means "4 or more"), or nil when it is masked.
func (b Buckets) at(class int) *int {
	switch class {
	case 1:
		return b.One
	case 2:
		return b.Two
	case 3:
		return b.Three
	default:
		return b.FourPlus
	}
}

// complete reports whether every bucket is published.
func (b Buckets) complete() bool {
	return b.One != nil && b.Two != nil && b.Three != nil && b.FourPlus != nil
}

// sizeClass maps a combination to its bucket class.
func (i Intersection) sizeClass() int { return min(len(i.Toxins), 4) }

// publishCoContamination suppresses the multi-toxin statistics. Every published count is at least
// MinGroupSize, every percentage and complement is checked against the positive samples it is a share of,
// and the toxin axes come only from toxin rows the file already publishes.
func publishCoContamination(in dashboard.CoContaminationSection, k dashboard.KPIs, toxins []Toxin) CoContamination {
	out := CoContamination{
		ToxinsPerSample: []string{},
		Intersections:   []Intersection{},
		Network:         Network{Nodes: []Node{}, Links: []Link{}},
	}
	if k.TotalSamples < MinGroupSize {
		return out
	}
	positiveVisible, _ := positiveFields(k.TotalSamples, k.PositiveSamples, k.PositivePct)
	var buckets Buckets
	if positiveVisible != nil {
		buckets = publishBuckets(in.ToxinsPerSample)
		out.ToxinsPerSample = buckets
	}
	if k.PositiveSamples >= MinGroupSize {
		out.Intersections = publishIntersections(in.Intersections, k, buckets, positiveVisible != nil, toxins)
	}
	out.Network.Nodes = publishNodes(in.Network.Nodes, toxins, out.Intersections)
	out.Network.Links = publishLinks(in.Network.Links, out.Network.Nodes, out.Intersections)
	if positiveVisible != nil && k.PositiveSamples >= MinGroupSize {
		out.Summary = publishSummary(in, k, out.Network.Links, buckets.complete())
	}
	return out
}

// listed sums the published intersections that contain every one of toxins.
func listed(intersections []Intersection, toxins ...string) int {
	var n int
	for _, i := range intersections {
		if !slices.ContainsFunc(toxins, func(t string) bool { return !slices.Contains(i.Toxins, t) }) {
			n += i.SampleCount
		}
	}
	return n
}

// publishNodes keeps toxins that are published with a visible positive count of at least MinGroupSize
// and whose samples outside the published intersections are none or at least MinGroupSize.
func publishNodes(in []dashboard.NetworkNode, toxins []Toxin, intersections []Intersection) []Node {
	visible := make(map[string]struct{}, len(toxins))
	for _, t := range toxins {
		if t.PositiveCount != nil {
			visible[t.ToxinCode] = struct{}{}
		}
	}
	nodes := make([]Node, 0, len(in))
	for _, n := range in {
		if _, ok := visible[n.ID]; ok && n.Frequency >= MinGroupSize && !smallCount(n.Frequency-listed(intersections, n.ID)) {
			nodes = append(nodes, Node{ID: n.ID, Label: n.Label, Frequency: n.Frequency})
		}
	}
	return nodes
}

// publishLinks keeps edges of at least MinGroupSize between published nodes, provided neither
// endpoint keeps a small "only this toxin" remainder and the samples holding both toxins outside the
// published intersections are none or at least MinGroupSize.
func publishLinks(in []dashboard.NetworkLink, nodes []Node, intersections []Intersection) []Link {
	frequency := make(map[string]int, len(nodes))
	for _, n := range nodes {
		frequency[n.ID] = n.Frequency
	}
	links := make([]Link, 0, len(in))
	for _, l := range in {
		source, sourceOK := frequency[l.Source]
		target, targetOK := frequency[l.Target]
		if !sourceOK || !targetOK || l.Value < MinGroupSize || smallCount(source-l.Value) || smallCount(target-l.Value) ||
			smallCount(l.Value-listed(intersections, l.Source, l.Target)) {
			continue
		}
		links = append(links, Link{Source: l.Source, Target: l.Target, Value: l.Value})
	}
	return links
}

// publishBuckets masks buckets of 1..MinGroupSize-1 samples, then masks the smallest remaining buckets
// until the masked buckets are at least two and sum to at least MinGroupSize. The published positive
// total is public, so any smaller hidden sum could be recovered by subtraction.
func publishBuckets(in map[string]int) Buckets {
	values := [4]int{in["1"], in["2"], in["3"], in["4+"]}
	var hidden [4]bool
	var hiddenCount, hiddenSum int
	for i, v := range values {
		if smallCount(v) {
			hidden[i] = true
			hiddenCount++
			hiddenSum += v
		}
	}
	for hiddenCount > 0 && (hiddenCount < 2 || hiddenSum < MinGroupSize) {
		smallest, smallestValue := 0, math.MaxInt
		for i, v := range values {
			if !hidden[i] && v > 0 && v < smallestValue {
				smallest, smallestValue = i, v
			}
		}
		if smallestValue == math.MaxInt {
			break
		}
		hidden[smallest] = true
		hiddenCount++
		hiddenSum += smallestValue
	}
	pick := func(i int) *int {
		if hidden[i] {
			return nil
		}
		return &values[i]
	}
	return Buckets{One: pick(0), Two: pick(1), Three: pick(2), FourPlus: pick(3)}
}

// publishSummary publishes the average and the two-plus/three-plus shares only when every bucket is
// published: otherwise avg*P or the difference of the two shares would solve for a hidden bucket.
func publishSummary(in dashboard.CoContaminationSection, k dashboard.KPIs, links []Link, bucketsComplete bool) *Summary {
	summary := &Summary{}
	if bucketsComplete {
		twoPlus := in.ToxinsPerSample["2"] + in.ToxinsPerSample["3"] + in.ToxinsPerSample["4+"]
		threePlus := in.ToxinsPerSample["3"] + in.ToxinsPerSample["4+"]
		avg := in.Summary.AvgToxinsPerSample
		summary.AvgToxinsPerSample = &avg
		summary.PctTwoPlus = safePct(k.PositiveSamples, twoPlus, in.Summary.PctTwoPlus)
		summary.PctThreePlus = safePct(k.PositiveSamples, threePlus, in.Summary.PctThreePlus)
	}
	if len(links) > 0 {
		pair := links[0].Source + " + " + links[0].Target
		summary.MostCommonPair = &pair
	}
	return summary
}

// publishIntersections lists combinations of at least MinGroupSize samples, then hides more of them
// until the unlisted samples, the unlisted positive samples, the unlisted samples of every published
// toxin-count bucket and those of every toxin are none or at least MinGroupSize. A toxin is measured by
// its positive count, or by its tested count when that is hidden. Percentages need a published positive total.
func publishIntersections(in []dashboard.ToxinIntersection, k dashboard.KPIs, buckets Buckets, positiveVisible bool, toxins []Toxin) []Intersection {
	rows := make([]Intersection, 0, len(in))
	for _, i := range in {
		if i.SampleCount < MinGroupSize {
			continue
		}
		row := Intersection{Toxins: i.Toxins, SampleCount: i.SampleCount}
		if positiveVisible {
			row.Pct = safePct(k.PositiveSamples, i.SampleCount, i.Pct)
		}
		rows = append(rows, row)
	}
	total := newChild(k.PositiveSamples, nil)
	for {
		before := len(rows)
		rows = shrink(total, rows, always, Intersection.view)
		rows = shrink(newChild(k.TotalSamples, nil), rows, always, Intersection.view)
		for class := 1; class <= 4; class++ {
			bucket := buckets.at(class)
			if bucket == nil {
				continue
			}
			rows = shrink(newChild(*bucket, nil), rows, func(i Intersection) bool { return i.sizeClass() == class }, Intersection.view)
		}
		for _, toxin := range toxins {
			count := toxin.TestedCount
			if toxin.PositiveCount != nil {
				count = *toxin.PositiveCount
			}
			rows = shrink(newChild(count, nil), rows, func(i Intersection) bool {
				return slices.Contains(i.Toxins, toxin.ToxinCode)
			}, Intersection.view)
		}
		if len(rows) == before {
			return rows
		}
	}
}
