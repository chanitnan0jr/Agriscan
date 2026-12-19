package dashboard

import (
	"fmt"
	"testing"
)

func TestBuildSectionsInternalAndEmpty(t *testing.T) {
	t.Parallel()

	// 1. Empty rows with nil filter slices -> initializes empty slices and 0 KPIs.
	emptySec := BuildSections(nil, FilterOptions{})
	if emptySec.KPIs.TotalSamples != 0 || emptySec.KPIs.PositivePct != 0 ||
		emptySec.FilterOptions.Commodities == nil || emptySec.FilterOptions.Regions == nil || emptySec.FilterOptions.Provinces == nil ||
		emptySec.CoContamination.Summary.MostCommonPair != "None" ||
		len(emptySec.Regional.Provinces) != 0 || len(emptySec.Commodities.Distribution) != 0 ||
		len(emptySec.Heatmap.Regions) != 0 || len(emptySec.Heatmap.Commodities) != 0 {
		t.Fatalf("unexpected empty sections: %+v", emptySec)
	}

	// 2. Populated internal dashboard dataset (1..4+ toxins, ties, blank fields, whitespace-only toxin, >15 combinations).
	rows := []SampleRow{
		{
			Region:         "North",
			Province:       "Chiang Mai",
			SubType:        "Corn",
			CollectionDate: "2026-03-01",
			TestedToxins:   []string{"AFB1", "OTA", "DON"},
			PositiveToxins: []string{"afb1", "AFB1"}, // duplicate & lowercase normalized to 1 hit
		},
		{
			Region:         "North",
			Province:       "Chiang Mai",
			SubType:        "Corn",
			CollectionDate: "2026-03-05",
			TestedToxins:   []string{"AFB1", "FUMB1"},
			PositiveToxins: []string{"AFB1", "FUMB1"}, // 2 toxins
		},
		{
			Region:         "North",
			Province:       "Chiang Mai",
			SubType:        "Rice",
			CollectionDate: "2026-03-10",
			TestedToxins:   []string{"AFB1", "FUMB1", "ZEA"},
			PositiveToxins: []string{"AFB1", "FUMB1", "ZEA"}, // 3 toxins
		},
		{
			Region:         "Central",
			Province:       "Bangkok",
			SubType:        "Rice",
			CollectionDate: "",
			TestedToxins:   []string{"AFB1", "AFB2", "AFG1", "AFG2"},
			PositiveToxins: []string{"AFB1", "AFB2", "AFG1", "AFG2"}, // 4+ toxins
		},
		{
			Region:         "Central",
			Province:       "Bangkok",
			SubType:        "Rice",
			CollectionDate: "2026-02-15",
			TestedToxins:   []string{"OTA"},
			PositiveToxins: []string{"   "}, // whitespace-only -> normalized to 0 positive toxins across all sections
		},
		{
			Region:   "",
			Province: "",
			SubType:  "",
		},
	}

	fo := FilterOptions{
		Commodities: []string{"Corn", "Rice", "Sorghum"},
		Regions:     []string{"Central", "North"},
		Provinces:   []string{"Bangkok", "Chiang Mai"},
		DateRange:   &DateRange{From: "2026-02-15", To: "2026-03-10"},
	}

	sec := BuildSections(rows, fo)

	if sec.KPIs.TotalSamples != 6 || sec.KPIs.PositiveSamples != 4 || sec.KPIs.PositivePct != 66.7 ||
		sec.KPIs.ProvincesCovered != 2 || sec.KPIs.ActiveToxinsDetected != 6 {
		t.Fatalf("unexpected KPIs: %+v", sec.KPIs)
	}
	if len(sec.FilterOptions.Commodities) != 3 {
		t.Fatalf("internal filter_options should preserve scoped options, got %+v", sec.FilterOptions)
	}
	if len(sec.Regional.Provinces) != 2 || sec.Regional.Provinces[0].Province != "Chiang Mai" ||
		sec.Regional.Provinces[0].PositiveCount != 3 || sec.Regional.Provinces[0].PositivePct != 100.0 ||
		sec.Regional.Provinces[0].DominantToxin != "AFB1" || sec.Regional.Provinces[0].DominantCommodity != "Corn" ||
		sec.Regional.Provinces[1].Province != "Bangkok" || sec.Regional.Provinces[1].PositiveCount != 1 ||
		sec.Regional.Provinces[1].PositivePct != 50.0 || sec.Regional.Provinces[1].DominantToxin != "AFB1" ||
		len(sec.Regional.Regions) != 2 || sec.Regional.Regions[0].Region != "North" ||
		sec.Regional.Regions[0].SampleCount != 3 || sec.Regional.Regions[0].PositiveCount != 3 || sec.Regional.Regions[0].PositivePct != 100.0 ||
		sec.Regional.Regions[1].Region != "Central" || sec.Regional.Regions[1].PositiveCount != 1 || sec.Regional.Regions[1].PositivePct != 50.0 ||
		sec.Regional.SuppressedCount != 0 {
		t.Fatalf("unexpected regional: %+v", sec.Regional)
	}
	if len(sec.Commodities.Distribution) != 2 || sec.Commodities.Distribution[0].Commodity != "Rice" ||
		sec.Commodities.Distribution[0].SampleCount != 3 || sec.Commodities.Distribution[0].PositiveCount != 2 ||
		sec.Commodities.Distribution[0].PositivePct != 66.7 ||
		sec.Commodities.Distribution[1].Commodity != "Corn" || sec.Commodities.Distribution[1].PositiveCount != 2 ||
		sec.Commodities.Distribution[1].PositivePct != 100.0 {
		t.Fatalf("unexpected commodities: %+v", sec.Commodities)
	}
	if len(sec.Toxins.Distribution) != 8 || sec.Toxins.Distribution[0].ToxinCode != "AFB1" ||
		sec.Toxins.Distribution[0].TestedCount != 4 || sec.Toxins.Distribution[0].PositiveCount != 4 ||
		sec.Toxins.Distribution[0].PositivePct != 100.0 ||
		sec.Toxins.Distribution[1].ToxinCode != "FUMB1" || sec.Toxins.Distribution[1].PositiveCount != 2 {
		t.Fatalf("unexpected toxins: %+v", sec.Toxins)
	}
	if len(sec.Heatmap.Cells) != 3 || len(sec.Heatmap.Regions) != 2 || len(sec.Heatmap.Commodities) != 2 ||
		sec.Heatmap.Cells[0].Region != "Central" || sec.Heatmap.Cells[0].SampleCount != 2 || sec.Heatmap.Cells[0].PositiveCount != 1 || sec.Heatmap.Cells[0].PositivePct != 50.0 ||
		sec.Heatmap.Cells[1].Region != "North" || sec.Heatmap.Cells[1].Commodity != "Corn" || sec.Heatmap.Cells[1].PositiveCount != 2 || sec.Heatmap.Cells[1].PositivePct != 100.0 {
		t.Fatalf("unexpected heatmap: %+v", sec.Heatmap)
	}
	if sec.CoContamination.ToxinsPerSample["1"] != 1 ||
		sec.CoContamination.ToxinsPerSample["2"] != 1 ||
		sec.CoContamination.ToxinsPerSample["3"] != 1 ||
		sec.CoContamination.ToxinsPerSample["4+"] != 1 ||
		sec.CoContamination.Summary.AvgToxinsPerSample != 2.5 ||
		sec.CoContamination.Summary.PctTwoPlus != 75.0 ||
		sec.CoContamination.Summary.PctThreePlus != 50.0 ||
		sec.CoContamination.Summary.MostCommonPair != "AFB1 + FUMB1" ||
		len(sec.CoContamination.Network.Nodes) != 6 || sec.CoContamination.Network.Nodes[0].ID != "AFB1" ||
		sec.CoContamination.Network.Nodes[0].Frequency != 4 ||
		len(sec.CoContamination.Network.Links) == 0 || sec.CoContamination.Network.Links[0].Value != 2 {
		t.Fatalf("unexpected co_contamination: %+v", sec.CoContamination)
	}

	// Verify topKey alphabetical tie-breaking when counts are equal.
	if got := topKey(map[string]int{"ZEA": 2, "AFB1": 2, "DON": 1}, "None"); got != "AFB1" {
		t.Fatalf("topKey tie-break = %q, want AFB1", got)
	}

	// 3. Verify maxIntersections cap (15) when >15 distinct positive combinations exist.
	manyCombos := make([]SampleRow, 0, 18)
	for i := range 18 {
		manyCombos = append(manyCombos, SampleRow{
			Region:         "North",
			Province:       "Chiang Mai",
			SubType:        "Corn",
			PositiveToxins: []string{fmt.Sprintf("T%02d", i)},
		})
	}
	capped := BuildSections(manyCombos, FilterOptions{})
	if len(capped.CoContamination.Intersections) != maxIntersections {
		t.Fatalf("intersections len = %d, want %d", len(capped.CoContamination.Intersections), maxIntersections)
	}
}
