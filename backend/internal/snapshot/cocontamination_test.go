package snapshot

import (
	"fmt"
	"math/rand/v2"
	"testing"

	"github.com/agriscan-pro/agriscan/backend/internal/dashboard"
)

func publishedToxins(codes ...string) []Toxin {
	out := make([]Toxin, len(codes))
	for i, c := range codes {
		out[i] = Toxin{ToxinCode: c, Label: c, TestedCount: 50, PositiveCount: ip(20), PositivePct: fp(40)}
	}
	return out
}

func TestPublishCoContaminationHiddenWhenTotalTooSmall(t *testing.T) {
	got := publishCoContamination(dashboard.CoContaminationSection{}, dashboard.KPIs{TotalSamples: 3}, nil)
	if mustJSON(t, got) != `{"summary":null,"toxins_per_sample":[],"intersections":[],"network":{"nodes":[],"links":[]}}` {
		t.Fatalf("got %s", mustJSON(t, got))
	}
}

func TestPublishCoContaminationFullDataset(t *testing.T) {
	in := dashboard.CoContaminationSection{
		Summary:         dashboard.CoContaminationSummary{AvgToxinsPerSample: 1.6, PctTwoPlus: 60, PctThreePlus: 20, MostCommonPair: "AFB1 + OTA"},
		ToxinsPerSample: map[string]int{"1": 8, "2": 8, "3": 4, "4+": 0},
		Intersections: []dashboard.ToxinIntersection{
			{Toxins: []string{"AFB1"}, SampleCount: 8, Pct: 40},
			{Toxins: []string{"AFB1", "OTA"}, SampleCount: 8, Pct: 40},
			{Toxins: []string{"AFB1", "DON", "OTA"}, SampleCount: 4, Pct: 20},
		},
		Network: dashboard.NetworkGraph{
			Nodes: []dashboard.NetworkNode{{ID: "AFB1", Label: "AFB1", Frequency: 20}, {ID: "OTA", Label: "OTA", Frequency: 12}, {ID: "DON", Label: "DON", Frequency: 4}},
			Links: []dashboard.NetworkLink{{Source: "AFB1", Target: "OTA", Value: 12}, {Source: "AFB1", Target: "DON", Value: 4}},
		},
	}
	kpis := dashboard.KPIs{TotalSamples: 40, PositiveSamples: 20, PositivePct: 50}
	toxins := publishedToxins("AFB1", "OTA", "DON")
	toxins[2].PositiveCount = nil
	got := publishCoContamination(in, kpis, toxins)

	// DON is not published with a count, so it has no node and no link; the 4-sample combination is hidden and the
	// 4 positive samples it leaves unlisted are < 5, so the smallest listed combination is hidden with it.
	if mustJSON(t, got.Network) != `{"nodes":[{"id":"AFB1","label":"AFB1","frequency":20},{"id":"OTA","label":"OTA","frequency":12}],"links":[{"source":"AFB1","target":"OTA","value":12}]}` {
		t.Fatalf("network = %s", mustJSON(t, got.Network))
	}
	if mustJSON(t, got.Intersections) != `[{"toxins":["AFB1"],"sample_count":8,"pct":40}]` {
		t.Fatalf("intersections = %s", mustJSON(t, got.Intersections))
	}
	if mustJSON(t, got.ToxinsPerSample) != `{"1":null,"2":8,"3":null,"4+":0}` {
		t.Fatalf("toxins_per_sample = %s", mustJSON(t, got.ToxinsPerSample))
	}
	if mustJSON(t, got.Summary) != `{"avg_toxins_per_sample":null,"pct_two_plus":null,"pct_three_plus":null,"most_common_pair":"AFB1 + OTA"}` {
		t.Fatalf("summary = %s", mustJSON(t, got.Summary))
	}
}

func TestPublishCoContaminationNeedsFivePositiveSamples(t *testing.T) {
	in := dashboard.CoContaminationSection{
		ToxinsPerSample: map[string]int{"1": 3, "2": 0, "3": 0, "4+": 0},
		Intersections:   []dashboard.ToxinIntersection{{Toxins: []string{"AFB1"}, SampleCount: 3, Pct: 100}},
	}
	got := publishCoContamination(in, dashboard.KPIs{TotalSamples: 40, PositiveSamples: 3, PositivePct: 7.5}, nil)
	if got.Summary != nil || len(got.Intersections) != 0 {
		t.Fatalf("3 positive samples must publish no summary or combination: %s", mustJSON(t, got))
	}
	if mustJSON(t, got.ToxinsPerSample) != `[]` {
		t.Fatalf("positive total is masked, so its bucket split must not be published: %s", mustJSON(t, got.ToxinsPerSample))
	}
}

func TestBuildSummaryRequiresVisiblePositiveTotal(t *testing.T) {
	rows := group("North", "A", "Corn", 6, 6)
	for i := range rows {
		rows[i].TestedToxins = []string{"AFB1", "OTA"}
		rows[i].PositiveToxins = rows[i].TestedToxins
	}
	negative := group("North", "A", "Corn", 1, 0)
	negative[0].TestedToxins = []string{"DON"}
	s := buildFrom(rows, group("North", "A", "Corn", 5, 5), negative)
	co := s.CoContamination
	if s.KPIs.PositiveSamples != nil || co.Summary != nil || len(co.Intersections) != 1 || len(co.Network.Links) != 1 {
		t.Fatalf("masked total must omit the summary and keep the published pair: %s", mustJSON(t, co))
	}
	if co.Intersections[0].SampleCount != 6 || co.Network.Links[0].Value != 6 || len(co.Network.Nodes) != 2 {
		t.Fatalf("expected the larger combination and its network: %s", mustJSON(t, co))
	}
	if got := buildFrom(group("North", "A", "Corn", 6, 0)).CoContamination.Summary; got != nil {
		t.Fatalf("zero positives must have no summary: %s", mustJSON(t, got))
	}
}

func TestBuildMaskedPositiveTotalRequiresFiveUnlistedSamples(t *testing.T) {
	rows := group("North", "A", "Corn", 5, 5)
	for i := range rows {
		rows[i].TestedToxins = []string{"AFB1", "OTA"}
		rows[i].PositiveToxins = rows[i].TestedToxins
	}
	for n := 1; n <= MinGroupSize; n++ {
		negative := group("North", "A", "Corn", n, 0)
		for i := range negative {
			negative[i].TestedToxins = []string{"DON"}
		}
		s := buildFrom(rows, negative)
		co := s.CoContamination
		if v := payloadViolation(s); v != "" {
			t.Fatalf("%d negatives: %s", n, v)
		}
		if len(co.Network.Nodes) != 2 || len(co.Network.Links) != 1 || co.Network.Links[0].Value != 5 {
			t.Fatalf("%d negatives: expected the published network: %s", n, mustJSON(t, co))
		}
		if n < MinGroupSize && (s.KPIs.PositiveSamples != nil || len(co.Intersections) != 0) {
			t.Fatalf("%d negatives: expected masked total and no combinations: %s", n, mustJSON(t, co))
		}
		if n == MinGroupSize && (s.KPIs.PositiveSamples == nil || len(co.Intersections) != 1 || co.Summary == nil) {
			t.Fatalf("expected visible total, combination and summary: %s", mustJSON(t, co))
		}
	}
}

func TestPublishBuckets(t *testing.T) {
	for _, tc := range []struct {
		name string
		in   map[string]int
		want string
	}{
		{"all visible", map[string]int{"1": 10, "2": 6, "3": 5, "4+": 0}, `{"1":10,"2":6,"3":5,"4+":0}`},
		{"two small buckets summing to five", map[string]int{"1": 10, "2": 3, "3": 2, "4+": 9}, `{"1":10,"2":null,"3":null,"4+":9}`},
		// Regression: hidden sum 2+1 = 3 would be recoverable from the public positive total (22 - 10 - 9).
		{"two small buckets with a small hidden sum", map[string]int{"1": 10, "2": 2, "3": 1, "4+": 9}, `{"1":10,"2":null,"3":null,"4+":null}`},
		{"lone small bucket hides the smallest other", map[string]int{"1": 10, "2": 2, "3": 7, "4+": 0}, `{"1":10,"2":null,"3":null,"4+":0}`},
		{"lone small bucket with nothing else to hide", map[string]int{"1": 3, "2": 0, "3": 0, "4+": 0}, `{"1":null,"2":0,"3":0,"4+":0}`},
		{"empty", nil, `{"1":0,"2":0,"3":0,"4+":0}`},
	} {
		if got := mustJSON(t, publishBuckets(tc.in)); got != tc.want {
			t.Errorf("%s: got %s, want %s", tc.name, got, tc.want)
		}
	}
}

func TestBucketsAccessors(t *testing.T) {
	b := Buckets{One: ip(1), Two: ip(2), Three: ip(3), FourPlus: ip(4)}
	for class, want := range map[int]int{1: 1, 2: 2, 3: 3, 4: 4} {
		if got := b.at(class); got == nil || *got != want {
			t.Errorf("at(%d) = %v", class, derefOrNil(got))
		}
	}
	if !b.complete() || (Buckets{}).complete() || (Buckets{One: ip(1), Two: ip(2), Three: ip(3)}).complete() {
		t.Error("complete() wrong")
	}
	if (Buckets{}).at(2) != nil {
		t.Error("masked bucket must be nil")
	}
	if got := (Intersection{Toxins: []string{"a"}}).sizeClass() + (Intersection{Toxins: []string{"a", "b", "c", "d", "e"}}).sizeClass(); got != 5 {
		t.Errorf("sizeClass sum = %d", got)
	}
}

func TestPublishSummaryNeedsEveryBucket(t *testing.T) {
	in := dashboard.CoContaminationSection{
		Summary:         dashboard.CoContaminationSummary{AvgToxinsPerSample: 1.17, PctTwoPlus: 16.7, PctThreePlus: 0},
		ToxinsPerSample: map[string]int{"1": 15, "2": 3, "3": 0, "4+": 0},
	}
	kpis := dashboard.KPIs{TotalSamples: 40, PositiveSamples: 18}
	links := []Link{{Source: "A", Target: "B", Value: 9}}
	// Regression: avg*P (21 hits) and the difference of the two shares both solve for the hidden 3-sample bucket.
	got := publishSummary(in, kpis, links, false)
	if mustJSON(t, got) != `{"avg_toxins_per_sample":null,"pct_two_plus":null,"pct_three_plus":null,"most_common_pair":"A + B"}` {
		t.Fatalf("summary with hidden bucket = %s", mustJSON(t, got))
	}
	// With every bucket visible the shares are checked against the positive samples (18), not the total (40):
	// 16.7% of 18 is 3 samples, so it stays hidden even though 16.7% of 40 would look large enough.
	got = publishSummary(in, kpis, nil, true)
	if mustJSON(t, got) != `{"avg_toxins_per_sample":1.17,"pct_two_plus":null,"pct_three_plus":0,"most_common_pair":null}` {
		t.Fatalf("summary = %s", mustJSON(t, got))
	}
}

func TestPublishIntersectionsPerSizeRemainder(t *testing.T) {
	k := dashboard.KPIs{TotalSamples: 60, PositiveSamples: 40, PositivePct: 66.7}
	in := []dashboard.ToxinIntersection{
		{Toxins: []string{"A"}, SampleCount: 20, Pct: 50},
		{Toxins: []string{"A", "B"}, SampleCount: 9, Pct: 22.5},
		{Toxins: []string{"A", "C"}, SampleCount: 6, Pct: 15},
	}
	// Bucket "2" holds 13 samples. The two listed pairs (9 + 6) exceed it, and hiding only the 6 would leave
	// 13 - 9 = 4 unlisted samples in that bucket, so both pairs are hidden.
	buckets := Buckets{One: ip(25), Two: ip(13), Three: ip(2), FourPlus: ip(0)}
	got := publishIntersections(in, k, buckets, true, nil)
	if mustJSON(t, got) != `[{"toxins":["A"],"sample_count":20,"pct":50}]` {
		t.Fatalf("size-2 combinations leave a small unlisted remainder in bucket 2: %s", mustJSON(t, got))
	}
	// Masked buckets impose no per-size check; without a visible positive total no percentage is published.
	got = publishIntersections(in[:2], k, Buckets{}, false, nil)
	if mustJSON(t, got) != `[{"toxins":["A"],"sample_count":20,"pct":null},{"toxins":["A","B"],"sample_count":9,"pct":null}]` {
		t.Fatalf("got %s", mustJSON(t, got))
	}
}

func TestPublishIntersectionsPerToxinRemainder(t *testing.T) {
	in := []dashboard.ToxinIntersection{
		{Toxins: []string{"A"}, SampleCount: 6},
		{Toxins: []string{"B"}, SampleCount: 5},
		{Toxins: []string{"C"}, SampleCount: 5},
	}
	toxins := []Toxin{
		{ToxinCode: "A", TestedCount: 21, PositiveCount: ip(7)},
		{ToxinCode: "B", TestedCount: 21, PositiveCount: ip(10)},
		{ToxinCode: "C", TestedCount: 21, PositiveCount: ip(5)},
	}
	got := publishIntersections(in, dashboard.KPIs{TotalSamples: 22, PositiveSamples: 21}, Buckets{}, false, toxins)
	if mustJSON(t, got) != `[{"toxins":["B"],"sample_count":5,"pct":null},{"toxins":["C"],"sample_count":5,"pct":null}]` {
		t.Fatalf("remainders of five and zero must be kept: %s", mustJSON(t, got))
	}
}

func TestPublishIntersectionsHideSmallComplementForHiddenToxinCount(t *testing.T) {
	in := dashboard.CoContaminationSection{
		ToxinsPerSample: map[string]int{"1": 10, "2": 10, "3": 0, "4+": 0},
		Intersections:   []dashboard.ToxinIntersection{{Toxins: []string{"A"}, SampleCount: 5, Pct: 25}},
	}
	k := dashboard.KPIs{TotalSamples: 30, PositiveSamples: 20, PositivePct: 66.7}
	toxins := []Toxin{{ToxinCode: "A", TestedCount: 8, PositiveCount: nil}}
	got := publishCoContamination(in, k, toxins)
	if len(got.Intersections) != 0 {
		t.Fatalf("intersection exposes the hidden 5-of-8 toxin count: %s", mustJSON(t, got.Intersections))
	}
}

func TestPublishLinksHideSmallOnlyThisToxinRemainder(t *testing.T) {
	nodes := []Node{{ID: "A", Frequency: 20}, {ID: "B", Frequency: 12}, {ID: "C", Frequency: 6}}
	links := publishLinks([]dashboard.NetworkLink{
		{Source: "A", Target: "B", Value: 12}, // B-only = 0, A-only = 8: published
		{Source: "A", Target: "C", Value: 5},  // C-only = 1: hidden
		{Source: "B", Target: "C", Value: 3},  // below threshold
		{Source: "A", Target: "Z", Value: 9},  // unpublished endpoint
		{Source: "Z", Target: "A", Value: 9},  // unpublished endpoint
		{Source: "A", Target: "B", Value: 17}, // A-only = 3: hidden
	}, nodes, nil)
	if mustJSON(t, links) != `[{"source":"A","target":"B","value":12}]` {
		t.Fatalf("links = %s", mustJSON(t, links))
	}
}

func TestPublishNodesNeedVisiblePositiveCountOfFive(t *testing.T) {
	toxins := publishedToxins("A", "B")
	toxins[1].PositiveCount = nil
	nodes := publishNodes([]dashboard.NetworkNode{
		{ID: "A", Label: "A", Frequency: 20}, {ID: "B", Label: "B", Frequency: 20}, {ID: "C", Label: "C", Frequency: 20},
	}, toxins, nil)
	if mustJSON(t, nodes) != `[{"id":"A","label":"A","frequency":20}]` {
		t.Fatalf("nodes = %s", mustJSON(t, nodes))
	}
	if got := publishNodes([]dashboard.NetworkNode{{ID: "A", Label: "A", Frequency: 4}}, publishedToxins("A"), nil); len(got) != 0 {
		t.Fatalf("frequency 4 published: %+v", got)
	}
}

// payloadViolation returns a description of the first release rule that s breaks, or "" when it is safe.
func payloadViolation(s Sections) string {
	k := s.KPIs
	if k == nil {
		if s.CoContamination.Summary != nil {
			return "summary published without totals"
		}
		return ""
	}
	published := map[string]bool{}
	var activeToxins int
	for _, tx := range s.Toxins.Distribution {
		published[tx.ToxinCode] = tx.PositiveCount != nil
		if tx.PositiveCount != nil && *tx.PositiveCount > 0 {
			activeToxins++
		}
	}
	if activeToxins != k.ActiveToxinsDetected {
		return "active toxin KPI includes hidden positive counts"
	}
	commodities := map[string]bool{}
	for _, c := range s.Commodities.Distribution {
		commodities[c.Commodity] = true
	}
	for _, p := range s.Regional.Provinces {
		if p.DominantToxin != nil && *p.DominantToxin != "None" && !published[*p.DominantToxin] {
			return "province names unpublished toxin " + *p.DominantToxin
		}
		if p.DominantCommodity != nil && *p.DominantCommodity != "None" && !commodities[*p.DominantCommodity] {
			return "province names unpublished commodity " + *p.DominantCommodity
		}
	}
	co := s.CoContamination
	if k.PositiveSamples == nil && co.Summary != nil {
		return "summary published while the positive total is masked"
	}
	if k.PositiveSamples == nil && len(co.Intersections) > 0 && k.TotalSamples-listed(co.Intersections) < MinGroupSize {
		return "masked positive total requires at least five unlisted samples"
	}
	for _, tx := range s.Toxins.Distribution {
		n := listed(co.Intersections, tx.ToxinCode)
		if tx.PositiveCount == nil {
			if rest := tx.TestedCount - n; smallCount(rest) {
				return fmt.Sprintf("toxin %s leaves %d unlisted tested samples", tx.ToxinCode, rest)
			}
			continue
		}
		if rest := *tx.PositiveCount - n; rest != 0 && rest < MinGroupSize {
			return fmt.Sprintf("toxin %s leaves %d unlisted positive samples", tx.ToxinCode, rest)
		}
	}
	if v := networkViolation(co); v != "" {
		return v
	}
	b, bucketsPublished := co.ToxinsPerSample.(Buckets)
	if !bucketsPublished {
		if co.Summary != nil && (co.Summary.AvgToxinsPerSample != nil || co.Summary.PctTwoPlus != nil || co.Summary.PctThreePlus != nil) {
			return "summary figures published without buckets"
		}
		for _, i := range co.Intersections {
			if i.Pct != nil {
				return "intersection pct published without a positive total"
			}
		}
		return ""
	}
	if k.PositiveSamples == nil {
		return "buckets published while the positive total is masked"
	}
	var hiddenCount, visibleSum int
	for class := 1; class <= 4; class++ {
		if v := b.at(class); v == nil {
			hiddenCount++
		} else {
			visibleSum += *v
		}
	}
	if hidden := *k.PositiveSamples - visibleSum; hiddenCount > 0 && (hiddenCount < 2 || hidden < MinGroupSize) {
		return fmt.Sprintf("hidden buckets recoverable: %d buckets, hidden sum %d", hiddenCount, hidden)
	}
	if co.Summary != nil && !b.complete() && (co.Summary.AvgToxinsPerSample != nil || co.Summary.PctTwoPlus != nil || co.Summary.PctThreePlus != nil) {
		return "avg or shares published with a hidden bucket"
	}
	for class := 1; class <= 4; class++ {
		v := b.at(class)
		if v == nil {
			continue
		}
		sum := 0
		for _, i := range co.Intersections {
			if i.sizeClass() == class {
				sum += i.SampleCount
			}
		}
		if rest := *v - sum; rest != 0 && rest < MinGroupSize {
			return fmt.Sprintf("size class %d leaves %d unlisted samples", class, rest)
		}
	}
	if rest := *k.PositiveSamples - sumSamples(co.Intersections, func(i Intersection) int { return i.SampleCount }); rest != 0 && rest < MinGroupSize {
		return fmt.Sprintf("intersections leave %d unlisted positive samples", rest)
	}
	return ""
}

func TestBuildRandomCoContaminationKeepsWholePayloadSafe(t *testing.T) {
	rng := rand.New(rand.NewPCG(21, 34))
	codes := []string{"AFB1", "OTA", "DON", "ZEN"}
	published, masked := 0, 0
	for n := range 400 {
		rows := make([]dashboard.SampleRow, 0, 120)
		for i := range 8 + rng.IntN(100) {
			row := dashboard.SampleRow{Region: "North", Province: "A", SubType: "Corn", CollectionDate: "2026-02-03", TestedToxins: codes}
			if n%4 == 0 { // one to four samples without a toxin, not tested for the first two: only the positive total is masked
				if i > n/4%4 {
					row.PositiveToxins = codes[:1+rng.IntN(2)]
				} else {
					row.TestedToxins = codes[2:]
				}
			} else if rng.IntN(3) > 0 {
				for _, c := range codes {
					if rng.IntN(1+rng.IntN(3)) == 0 {
						row.PositiveToxins = append(row.PositiveToxins, c)
					}
				}
			}
			rows = append(rows, row)
		}
		s := buildFrom(rows)
		if v := payloadViolation(s); v != "" {
			t.Fatal(v)
		}
		if _, ok := s.CoContamination.ToxinsPerSample.(Buckets); ok {
			published++
		}
		if s.KPIs.PositiveSamples == nil && len(s.CoContamination.Intersections) > 0 {
			masked++
		}
	}
	if published < 50 || masked < 50 {
		t.Fatalf("generator exercised the bucket rules %d times and a masked total with combinations %d times", published, masked)
	}
}

func TestCheckPayloadInvariantsRejectsKnownLeaks(t *testing.T) {
	// The attacks reported against the first version, expressed as payloads the checker must refuse.
	leaky := []Sections{
		{KPIs: &KPIs{TotalSamples: 12, PositiveSamples: ip(12), ActiveToxinsDetected: 1},
			Toxins:          Toxins{Distribution: []Toxin{{ToxinCode: "AFB1", TestedCount: 12, PositiveCount: ip(7)}}},
			CoContamination: CoContamination{Intersections: []Intersection{{Toxins: []string{"AFB1"}, SampleCount: 6}}}},
		{CoContamination: CoContamination{Summary: &Summary{}}},
		{KPIs: &KPIs{TotalSamples: 6}, CoContamination: CoContamination{Summary: &Summary{}}},
		{KPIs: &KPIs{TotalSamples: 6}, CoContamination: CoContamination{
			Intersections: []Intersection{{Toxins: []string{"AFB1", "OTA"}, SampleCount: 5}}}},
		{KPIs: &KPIs{TotalSamples: 40, PositiveSamples: ip(22)}, CoContamination: CoContamination{ToxinsPerSample: Buckets{One: ip(10), FourPlus: ip(9)}}},
		{KPIs: &KPIs{TotalSamples: 40, PositiveSamples: ip(18)}, CoContamination: CoContamination{
			ToxinsPerSample: Buckets{Three: ip(0), FourPlus: ip(0)}, Summary: &Summary{AvgToxinsPerSample: fp(1.17)}}},
		{KPIs: &KPIs{TotalSamples: 40, PositiveSamples: ip(18)}, CoContamination: CoContamination{
			ToxinsPerSample: []string{}, Summary: &Summary{PctTwoPlus: fp(16.7)}}},
		{KPIs: &KPIs{TotalSamples: 40, PositiveSamples: ip(25)}, CoContamination: CoContamination{
			ToxinsPerSample: Buckets{One: ip(5), Two: ip(13), Three: ip(7), FourPlus: ip(0)},
			Intersections:   []Intersection{{Toxins: []string{"A", "B"}, SampleCount: 9}}}},
		{KPIs: &KPIs{TotalSamples: 40, PositiveSamples: ip(25)}, CoContamination: CoContamination{ToxinsPerSample: Buckets{One: ip(25), Two: ip(0), Three: ip(0), FourPlus: ip(0)},
			Network: Network{Links: []Link{{Source: "A", Target: "B", Value: 12}}}, Intersections: []Intersection{{Toxins: []string{"A", "B"}, SampleCount: 8}}}},
		{KPIs: &KPIs{TotalSamples: 40, PositiveSamples: ip(25)}, CoContamination: CoContamination{ToxinsPerSample: Buckets{One: ip(25), Two: ip(0), Three: ip(0), FourPlus: ip(0)},
			Network: Network{Nodes: []Node{{ID: "A", Frequency: 20}}}, Intersections: []Intersection{{Toxins: []string{"A", "B"}, SampleCount: 16}}}},
		{KPIs: &KPIs{TotalSamples: 40}, Regional: Regional{Provinces: []Province{{Province: "P", DominantCommodity: sp("Hidden")}}}},
		{KPIs: &KPIs{TotalSamples: 40}, Regional: Regional{Provinces: []Province{{Province: "P", DominantToxin: sp("X")}}}},
	}
	for i, s := range leaky {
		if payloadViolation(s) == "" {
			t.Errorf("leak %d was not detected", i)
		}
	}
}

func TestNetworkIsCheckedAgainstPublishedIntersections(t *testing.T) {
	nodes := []Node{{ID: "A", Frequency: 20}, {ID: "B", Frequency: 20}, {ID: "C", Frequency: 20}}
	link := dashboard.NetworkLink{Source: "A", Target: "B", Value: 12}
	pair := func(n int, toxins ...string) Intersection { return Intersection{Toxins: toxins, SampleCount: n} }
	// Link leak: 12 samples hold A and B, 8 of them in the published {A,B}; the other 4 sit in hidden combinations.
	if got := publishLinks([]dashboard.NetworkLink{link}, nodes, []Intersection{pair(8, "A", "B")}); len(got) != 0 {
		t.Fatalf("link with 4 samples in hidden combinations published: %s", mustJSON(t, got))
	}
	// A superset combination also covers the pair; 12 - (7 + 5) = 0 is fine, and an unrelated combination does not count.
	covered := []Intersection{pair(7, "A", "B"), pair(5, "A", "B", "C"), pair(9, "A", "C")}
	if got := publishLinks([]dashboard.NetworkLink{link}, nodes, covered); len(got) != 1 {
		t.Fatalf("fully covered link dropped: %s", mustJSON(t, got))
	}
	// Node leak: A has 20 samples, 16 in published combinations, so 4 are in hidden ones.
	in := []dashboard.NetworkNode{{ID: "A", Label: "A", Frequency: 20}, {ID: "B", Label: "B", Frequency: 20}}
	got := publishNodes(in, publishedToxins("A", "B"), []Intersection{pair(16, "A", "B")})
	if len(got) != 0 {
		t.Fatalf("node with 4 samples in hidden combinations published: %s", mustJSON(t, got))
	}
	if got := publishNodes(in, publishedToxins("A", "B"), []Intersection{pair(10, "A"), pair(5, "B")}); len(got) != 2 {
		t.Fatalf("nodes with a safe remainder dropped: %s", mustJSON(t, got))
	}
}

// networkViolation checks every published node and link against the published intersections.
func networkViolation(co CoContamination) string {
	freq := map[string]int{}
	for _, n := range co.Network.Nodes {
		freq[n.ID] = n.Frequency
		if rest := n.Frequency - listed(co.Intersections, n.ID); smallCount(rest) {
			return fmt.Sprintf("node %s leaves %d samples in hidden combinations", n.ID, rest)
		}
	}
	for _, l := range co.Network.Links {
		if rest := l.Value - listed(co.Intersections, l.Source, l.Target); smallCount(rest) {
			return fmt.Sprintf("link %s-%s leaves %d samples in hidden combinations", l.Source, l.Target, rest)
		}
	}
	return ""
}
