package legacydata

import (
	"strconv"
	"strings"
	"testing"
)

func TestFormatReportIsStableAndQuoted(t *testing.T) {
	t.Parallel()
	plan := Plan{
		Legacy:          Counts{Samples: 4, Results: 3, Steps: 2, Found: 1},
		SkippedTest:     1,
		SkippedExisting: 1,
		ExistingIDs:     []string{"S-OLD"},
		HeldSamples:     []HeldSample{{SampleID: "S-UNK", Reason: "unknown province \"Unknown\""}},
		HeldResults:     []HeldResult{{SampleID: "S-OK", Toxin: "OTA", Reason: "value is NULL"}},
		AddedSteps:      2,
		NoRecorder:      1,
		Unmatched:       map[string]int{"gone@old.th": 2, "a@old.th": 1},
		NoFoodFeed:      []string{"S-TH"},
	}
	before := Counts{}
	after := Counts{Samples: 9, Results: 8, Steps: 7, Found: 2}
	trial := Format(plan, before, after, false)
	write := Format(plan, before, after, true)
	if !strings.HasPrefix(trial, "Trial run: nothing was written. Run again with -write after a backup.\n") {
		t.Fatalf("trial = %q", trial)
	}
	if !strings.HasPrefix(write, "Write run: data was written.\n") {
		t.Fatalf("write = %q", write)
	}
	if trimHeader(trial) != trimHeader(write) {
		t.Fatalf("bodies differ:\n%s\n%s", trial, write)
	}
	for _, want := range []string{
		"Samples: legacy 4, moved 0, not moved 0, destination before 0, after 9",
		"Results: legacy 3, moved 0, not moved with sample 0, held back alone 1, destination before 0, after 8",
		"Steps: legacy 2, moved 0, not moved with sample 0, added 2, destination before 0, after 7",
		"Samples with a found toxin: legacy 1, moved 0, not moved 0, destination before 0, after 2",
		"Skipped TEST- samples: 1",
		"Skipped samples already in the destination: 1",
		"Held back samples: 1",
		"Held back results: 1",
		"Added process steps: 2",
		"Samples without a recorder: 1",
		"Samples without food or feed: 1",
		`Already present: "S-OLD"`,
		`Held back sample "S-UNK": unknown province "Unknown"`,
		`Held back result "S-OK" "OTA": value is NULL`,
		`No account for "a@old.th": 1 samples`,
		`No account for "gone@old.th": 2 samples`,
		`No food or feed: "S-TH"`,
	} {
		if !strings.Contains(trial, want) {
			t.Errorf("missing %q in\n%s", want, trial)
		}
	}
	a := strings.Index(trial, `No account for "a@old.th"`)
	b := strings.Index(trial, `No account for "gone@old.th"`)
	if a < 0 || b < 0 || a > b {
		t.Fatalf("unmatched emails must be sorted:\n%s", trial)
	}
}

func TestFormatGroupsStatusChanges(t *testing.T) {
	t.Parallel()
	var snap Snapshot
	for i, status := range []string{"pending", "in_progress", "pending", "pending", "flagged", "completed"} {
		src := baseSample()
		src.ID, src.SampleID, src.Status = int64(i+1), "S-"+strconv.Itoa(i+1), status
		if i == 3 {
			src.ScreeningResult = nil
			snap.Steps = []LegacyStep{{SampleDBID: src.ID, State: "analyzing"}}
		}
		snap.Samples = append(snap.Samples, src)
	}
	plan := Decide(snap, nil, nil)
	trial := Format(plan, Counts{}, plan.Moved, false)
	if !strings.Contains(trial, "Added process steps: 10\nChanged sample statuses: 4\n") {
		t.Fatalf("status change total missing:\n%s", trial)
	}
	want := "Status change in_progress -> completed: 1\n" +
		"Status change pending -> completed: 2\n" +
		"Status change pending -> in_progress: 1\n"
	if !strings.HasSuffix(trial, want) || strings.Count(trial, "Status change ") != 3 {
		t.Fatalf("expected sorted status changes:\n%s", trial)
	}
	if trial != Format(Decide(snap, nil, nil), Counts{}, plan.Moved, false) ||
		trimHeader(trial) != trimHeader(Format(plan, Counts{}, plan.Moved, true)) {
		t.Fatal("status changes differ between runs")
	}
}

func TestFormatQuotesControlCharacters(t *testing.T) {
	t.Parallel()
	plan := Plan{
		HeldSamples: []HeldSample{{SampleID: "S\nQ", Reason: "bad"}, {SampleID: "A", Reason: "first"}},
		HeldResults: []HeldResult{{SampleID: "S2", Toxin: "ZEA", Reason: "z"}, {SampleID: "S1", Toxin: "DON", Reason: "d"}, {SampleID: "S1", Toxin: "AFB1", Reason: "a"}},
	}
	got := Format(plan, Counts{}, Counts{}, false)
	if !strings.Contains(got, `Held back sample "S\nQ": bad`) {
		t.Fatalf("quoted id missing:\n%s", got)
	}
	if strings.Index(got, `Held back sample "A"`) > strings.Index(got, `Held back sample "S\nQ"`) {
		t.Fatalf("held samples must sort:\n%s", got)
	}
	if strings.Index(got, `Held back result "S1" "AFB1"`) > strings.Index(got, `Held back result "S1" "DON"`) {
		t.Fatalf("held results must sort by toxin:\n%s", got)
	}
}
