package legacydata

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"
)

type stubStore struct {
	snap     Snapshot
	existing map[string]bool
	accounts map[string]int64
	ours     Counts
	readErr  error
	existErr error
	acctErr  error
	countErr error
	writeErr error
	wrote    Plan
	writeN   int
}

func (s *stubStore) ReadLegacy(context.Context) (Snapshot, error) {
	return s.snap, s.readErr
}
func (s *stubStore) ExistingSampleIDs(context.Context) (map[string]bool, error) {
	if s.existing == nil {
		return map[string]bool{}, s.existErr
	}
	return s.existing, s.existErr
}
func (s *stubStore) AccountsByEmail(context.Context) (map[string]int64, error) {
	if s.accounts == nil {
		return map[string]int64{}, s.acctErr
	}
	return s.accounts, s.acctErr
}
func (s *stubStore) CountOurs(context.Context) (Counts, error) {
	return s.ours, s.countErr
}
func (s *stubStore) Write(_ context.Context, plan Plan) error {
	s.writeN++
	s.wrote = plan
	return s.writeErr
}

func ts(s string) time.Time {
	t, err := time.Parse(time.RFC3339, s)
	if err != nil {
		panic(err)
	}
	return t
}

func ptr[T any](v T) *T { return &v }

func baseSample() LegacySample {
	return LegacySample{
		ID: 1, SampleID: "S-OK", Region: "Northern", Province: "Chiang Mai", District: "Mueang",
		VegetationVariety: "Rice", Status: "completed", ReceivedAt: ts("2024-01-02T03:04:05Z"),
		CreatedAt: ts("2024-01-02T03:04:05Z"), UpdatedAt: ts("2024-01-03T03:04:05Z"),
		FoodFeedType: ptr("food"), SubType: ptr("Rice"), Purpose: ptr("research"),
		SampleType: ptr("field"), ProcessingType: ptr("raw"), ScreeningResult: ptr("positive"),
		CollectedBy: ptr("Ann"), AdditionalInfo: ptr("note"),
	}
}

func TestDecideMovedStatus(t *testing.T) {
	t.Parallel()
	analyzing := []LegacyStep{
		{ID: 1, SampleDBID: 1, State: "registered"},
		{ID: 2, SampleDBID: 1, State: "preparing"},
		{ID: 3, SampleDBID: 1, State: "prepared"},
		{ID: 4, SampleDBID: 1, State: "analyzing"},
	}
	completed := []LegacyStep{{ID: 1, SampleDBID: 1, State: "completed"}}
	results := []LegacyResult{{SampleDBID: 1, Toxin: "AFB1", Unit: "ug_kg", Value: ptr("0")}}
	for _, tc := range []struct {
		old, noSteps, analyzing, completed, results string
	}{
		{"pending", "pending", "in_progress", "completed", "completed"},
		{"in_progress", "in_progress", "in_progress", "completed", "completed"},
		{"completed", "completed", "completed", "completed", "completed"},
		{"flagged", "flagged", "flagged", "flagged", "flagged"},
	} {
		src := baseSample()
		src.Status, src.ScreeningResult = tc.old, nil
		for _, input := range []struct {
			name    string
			steps   []LegacyStep
			results []LegacyResult
			want    string
		}{
			{"no_steps", nil, nil, tc.noSteps},
			{"analyzing", analyzing, nil, tc.analyzing},
			{"completed", completed, nil, tc.completed},
			{"results", nil, results, tc.results},
		} {
			t.Run(tc.old+"/"+input.name, func(t *testing.T) {
				plan := Decide(Snapshot{Samples: []LegacySample{src}, Steps: input.steps, Results: input.results}, nil, nil)
				if len(plan.Samples) != 1 || plan.Samples[0].Status != input.want {
					t.Fatalf("moved samples = %+v, want status %s", plan.Samples, input.want)
				}
				last := plan.Steps[len(plan.Steps)-1].State
				if tc.old != "flagged" && (last == "completed") != (input.want == "completed") {
					t.Fatalf("last step %s disagrees with status %s", last, input.want)
				}
			})
		}
	}
}

func TestDecideKeepsExactDecimalsAndRules(t *testing.T) {
	t.Parallel()
	ok := baseSample()
	ok.RecordedByID = ptr(int64(7))
	ok.UpdatedByID = ptr(int64(7))
	ok.CollectionDate = ptr(ts("2024-01-01T00:00:00Z"))

	thai := baseSample()
	thai.ID, thai.SampleID = 2, "S-TH"
	thai.Region, thai.Province = "", "เชียงใหม่"
	thai.SubType, thai.VegetationVariety = ptr(""), "Jasmine"
	thai.FoodFeedType = ptr("")
	thai.Purpose, thai.SampleType, thai.ProcessingType, thai.ScreeningResult = ptr(""), ptr(""), ptr(""), ptr("")
	thai.CollectionDate = nil
	thai.Status = "pending"
	thai.RecordedByID = ptr(int64(8))

	quoted := baseSample()
	quoted.ID, quoted.SampleID = 3, "S-Q"
	quoted.AdditionalInfo = ptr("say \"hi\"\nand a line")
	quoted.Status = "flagged"
	quoted.ScreeningResult = ptr("negative")

	testSkip := baseSample()
	testSkip.ID, testSkip.SampleID = 4, "test-skip"

	unknownProv := baseSample()
	unknownProv.ID, unknownProv.SampleID, unknownProv.Province = 5, "S-UNK", "Unknown"

	emptyProv := baseSample()
	emptyProv.ID, emptyProv.SampleID, emptyProv.Province = 6, "S-EMPTY", ""

	mismatch := baseSample()
	mismatch.ID, mismatch.SampleID, mismatch.Region = 7, "S-MIS", "Southern"

	noType := baseSample()
	noType.ID, noType.SampleID = 8, "S-NOTYPE"
	noType.SubType, noType.VegetationVariety = ptr(""), ""

	badChoice := baseSample()
	badChoice.ID, badChoice.SampleID, badChoice.FoodFeedType = 9, "S-BAD", ptr("snack")

	exists := baseSample()
	exists.ID, exists.SampleID = 10, "S-OLD"

	noSteps := baseSample()
	noSteps.ID, noSteps.SampleID, noSteps.Status = 11, "S-NOSTEP", "pending"
	noSteps.ScreeningResult = nil

	needDone := baseSample()
	needDone.ID, needDone.SampleID, needDone.Status = 12, "S-DONE", "completed"

	longInfo := baseSample()
	longInfo.ID, longInfo.SampleID = 13, "S-LONG"
	longInfo.AdditionalInfo = ptr(strings.Repeat("ก", 4097))

	unknownRegion := baseSample()
	unknownRegion.ID, unknownRegion.SampleID, unknownRegion.Region = 14, "S-REG", "Narnia"

	snap := Snapshot{
		Users:   []LegacyUser{{ID: 7, Email: "Owner@Lab.th"}, {ID: 8, Email: "gone@old.th"}},
		Samples: []LegacySample{ok, thai, quoted, testSkip, unknownProv, emptyProv, mismatch, noType, badChoice, exists, noSteps, needDone, longInfo, unknownRegion},
		Results: []LegacyResult{
			{ID: 1, SampleDBID: 1, Toxin: "AFB1", Unit: "ug_kg", Value: ptr("0.00001"), Timestamp: ts("2024-02-01T00:00:00Z")},
			{ID: 2, SampleDBID: 1, Toxin: "AFB2", Unit: "ng_g", Value: ptr("0"), Timestamp: ts("2024-02-01T00:00:00Z")},
			{ID: 3, SampleDBID: 1, Toxin: "DON", Unit: "ppb", Value: ptr("0"), BelowLOD: true, Timestamp: ts("2024-02-01T00:00:00Z")},
			{ID: 4, SampleDBID: 1, Toxin: "FB1", Unit: "ug_kg", BelowLOD: true, Timestamp: ts("2024-02-01T00:00:00Z")},
			{ID: 5, SampleDBID: 1, Toxin: "ZEA", Unit: "ug_kg", Value: ptr("0.1"), Notes: "keep", Timestamp: ts("2024-02-01T00:00:00Z")},
			{ID: 6, SampleDBID: 1, Toxin: "OTA", Unit: "ug_kg", Timestamp: ts("2024-02-01T00:00:00Z")},
			{ID: 7, SampleDBID: 1, Toxin: "T-2", Unit: "ug_kg", Value: ptr("-1"), Timestamp: ts("2024-02-01T00:00:00Z")},
			{ID: 8, SampleDBID: 1, Toxin: "AFG1", Unit: "ug_kg", Value: ptr("NaN"), Timestamp: ts("2024-02-01T00:00:00Z")},
			{ID: 9, SampleDBID: 1, Toxin: "AFG2", Unit: "ug_kg", Value: ptr("Infinity"), Timestamp: ts("2024-02-01T00:00:00Z")},
			{ID: 10, SampleDBID: 1, Toxin: "AFM1", Unit: "ug_kg", Value: ptr("2"), BelowLOD: true, Timestamp: ts("2024-02-01T00:00:00Z")},
			{ID: 11, SampleDBID: 1, Toxin: "NOPE", Unit: "ug_kg", Value: ptr("1"), Timestamp: ts("2024-02-01T00:00:00Z")},
			{ID: 12, SampleDBID: 1, Toxin: "UNKNOWN", Unit: "ug_kg", Value: ptr("3"), Timestamp: ts("2024-02-01T00:00:00Z")},
			{ID: 13, SampleDBID: 1, Toxin: "PAT", Unit: "stone", Value: ptr("1"), Timestamp: ts("2024-02-01T00:00:00Z")},
			{ID: 14, SampleDBID: 1, Toxin: "CIT", Unit: "ug_kg", Value: ptr("1"), Notes: strings.Repeat("n", 4097), Timestamp: ts("2024-02-01T00:00:00Z")},
			{ID: 15, SampleDBID: 2, Toxin: "AFB1", Unit: "ug_kg", Value: ptr("0.1"), Timestamp: ts("2024-02-01T00:00:00Z")},
			{ID: 16, SampleDBID: 12, Toxin: "AFB1", Unit: "ug_kg", Value: ptr("4"), Timestamp: ts("2024-02-01T00:00:00Z")},
		},
		Steps: []LegacyStep{
			{ID: 2, SampleDBID: 1, State: "analyzing", ConductedBy: "Ann", Timestamp: ts("2024-01-04T00:00:00Z"), TestID: ptr("T1"), Notes: ptr("step")},
			{ID: 1, SampleDBID: 1, State: "registered", ConductedBy: "System", Timestamp: ts("2024-01-02T03:04:05Z")},
			{ID: 3, SampleDBID: 12, State: "preparing", ConductedBy: "Ann", Timestamp: ts("2024-01-05T00:00:00Z")},
			{ID: 4, SampleDBID: 3, State: "recorded", ConductedBy: "Ann", Timestamp: ts("2024-01-06T00:00:00Z")},
		},
	}

	plan := Decide(snap, map[string]bool{"S-OLD": true}, map[string]int64{"owner@lab.th": 42})

	got := map[string]OutSample{}
	for _, s := range plan.Samples {
		got[s.SampleID] = s
	}
	if _, ok := got["S-OK"]; !ok {
		t.Fatalf("S-OK missing, samples=%v held=%v", keys(got), plan.HeldSamples)
	}
	s := got["S-OK"]
	if s.SubType != "Rice" || s.Province != "Chiang Mai" || s.Region != "Northern" || s.RecordedByID == nil || *s.RecordedByID != 42 {
		t.Fatalf("S-OK fields = %+v", s)
	}
	if s.CollectionDate == nil || s.ReceivedAt != ok.ReceivedAt || s.CreatedAt != ok.CreatedAt || s.UpdatedAt != ok.UpdatedAt {
		t.Fatalf("S-OK times = %+v", s)
	}
	th := got["S-TH"]
	if th.Province != "Chiang Mai" || th.Region != "Northern" || th.SubType != "Jasmine" || th.FoodFeedType != nil || th.CollectionDate != nil {
		t.Fatalf("S-TH = %+v", th)
	}
	if th.RecordedByID != nil {
		t.Fatalf("unmatched owner must stay empty, got %v", th.RecordedByID)
	}
	if got["S-Q"].AdditionalInfo == nil || *got["S-Q"].AdditionalInfo != "say \"hi\"\nand a line" {
		t.Fatalf("quoted text lost: %+v", got["S-Q"].AdditionalInfo)
	}
	if got["S-REG"].Region != "Northern" {
		t.Fatalf("unknown region must take the province region, got %q", got["S-REG"].Region)
	}
	for _, id := range []string{"test-skip", "S-UNK", "S-EMPTY", "S-MIS", "S-NOTYPE", "S-BAD", "S-OLD", "S-LONG"} {
		if _, ok := got[id]; ok {
			t.Errorf("%s must not be imported", id)
		}
	}
	if plan.SkippedTest != 1 || plan.SkippedExisting != 1 {
		t.Fatalf("skips test=%d existing=%d", plan.SkippedTest, plan.SkippedExisting)
	}

	byToxin := map[string]OutResult{}
	for _, r := range plan.Results {
		if r.SampleID == "S-OK" {
			byToxin[r.Toxin] = r
		}
	}
	if byToxin["AFB1"].Value != "0.00001" || byToxin["AFB1"].BelowLOD {
		t.Fatalf("0.00001 must stay exact text, got %+v", byToxin["AFB1"])
	}
	if byToxin["AFB2"].Value != "0" || byToxin["AFB2"].BelowLOD {
		t.Fatalf("plain 0 must stay 0 false, got %+v", byToxin["AFB2"])
	}
	if byToxin["DON"].Value != "0" || !byToxin["DON"].BelowLOD || byToxin["FB1"].Value != "0" || !byToxin["FB1"].BelowLOD {
		t.Fatalf("<LOD rows = DON %+v FB1 %+v", byToxin["DON"], byToxin["FB1"])
	}
	if byToxin["ZEA"].Value != "0.1" || byToxin["ZEA"].Unit != "ug_kg" || byToxin["ZEA"].UpdatedAt != ts("2024-02-01T00:00:00Z") {
		t.Fatalf("0.1 row = %+v", byToxin["ZEA"])
	}
	if _, ok := byToxin["OTA"]; ok {
		t.Fatal("NULL value without LOD must not create a result")
	}
	if _, ok := byToxin["UNKNOWN"]; !ok {
		t.Fatal("UNKNOWN is in the catalog and must be kept")
	}
	for _, code := range []string{"T-2", "AFG1", "AFG2", "AFM1", "NOPE", "PAT", "CIT"} {
		if _, ok := byToxin[code]; ok {
			t.Errorf("held result %s was kept", code)
		}
	}

	var okSteps []OutStep
	for _, st := range plan.Steps {
		if st.SampleID == "S-OK" {
			okSteps = append(okSteps, st)
		}
	}
	if len(okSteps) != 3 || okSteps[0].State != "registered" || okSteps[1].State != "analyzing" || okSteps[2].State != "completed" {
		t.Fatalf("S-OK steps = %+v", okSteps)
	}
	if okSteps[0].PerformedBy != "System" || okSteps[1].PerformedBy != "Ann" || okSteps[1].TestID != "T1" {
		t.Fatalf("performed_by mapping = %+v", okSteps)
	}
	if okSteps[2].Notes != movedNote {
		t.Fatalf("added completed step = %+v", okSteps[2])
	}

	var noStep []OutStep
	for _, st := range plan.Steps {
		if st.SampleID == "S-NOSTEP" {
			noStep = append(noStep, st)
		}
	}
	if len(noStep) != 1 || noStep[0].State != "registered" || noStep[0].Notes != movedNote || noStep[0].CreatedAt != noSteps.ReceivedAt {
		t.Fatalf("no-step sample = %+v", noStep)
	}

	if plan.Unmatched["gone@old.th"] != 1 {
		t.Fatalf("unmatched owners = %v", plan.Unmatched)
	}
	if len(plan.NoFoodFeed) == 0 {
		t.Fatal("samples without food or feed must be listed")
	}
}

func keys(m map[string]OutSample) []string {
	out := make([]string, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	return out
}

func TestDecideHoldReasonsAndTextLimits(t *testing.T) {
	t.Parallel()
	s := baseSample()
	s.Status = "archived"
	plan := Decide(Snapshot{Samples: []LegacySample{s}}, nil, nil)
	if len(plan.Samples) != 0 || len(plan.HeldSamples) != 1 || !strings.Contains(plan.HeldSamples[0].Reason, "status") {
		t.Fatalf("bad status: %+v", plan)
	}

	s = baseSample()
	s.District = strings.Repeat("d", 101)
	plan = Decide(Snapshot{Samples: []LegacySample{s}}, nil, nil)
	if len(plan.HeldSamples) != 1 || !strings.Contains(plan.HeldSamples[0].Reason, "district") {
		t.Fatalf("long district: %+v", plan.HeldSamples)
	}

	s = baseSample()
	plan = Decide(Snapshot{
		Samples: []LegacySample{s},
		Steps:   []LegacyStep{{ID: 1, SampleDBID: 1, State: "queued", ConductedBy: "Ann", Timestamp: s.ReceivedAt}},
	}, nil, nil)
	if len(plan.HeldSamples) != 1 || !strings.Contains(plan.HeldSamples[0].Reason, "state") {
		t.Fatalf("unknown state: %+v", plan.HeldSamples)
	}

	s = baseSample()
	plan = Decide(Snapshot{
		Samples: []LegacySample{s},
		Steps:   []LegacyStep{{ID: 1, SampleDBID: 1, State: "registered", ConductedBy: strings.Repeat("p", 256), Timestamp: s.ReceivedAt}},
	}, nil, nil)
	if len(plan.HeldSamples) != 1 || !strings.Contains(plan.HeldSamples[0].Reason, "performed_by") {
		t.Fatalf("long performer: %+v", plan.HeldSamples)
	}

	s = baseSample()
	plan = Decide(Snapshot{
		Samples: []LegacySample{s},
		Steps:   []LegacyStep{{ID: 1, SampleDBID: 1, State: "registered", ConductedBy: "Ann", Notes: ptr(strings.Repeat("n", 4097)), Timestamp: s.ReceivedAt}},
	}, nil, nil)
	if len(plan.HeldSamples) != 1 || !strings.Contains(plan.HeldSamples[0].Reason, "notes") {
		t.Fatalf("long step notes: %+v", plan.HeldSamples)
	}

	s = baseSample()
	s.CollectedBy = ptr(strings.Repeat("c", 256))
	plan = Decide(Snapshot{Samples: []LegacySample{s}}, nil, nil)
	if len(plan.HeldSamples) != 1 {
		t.Fatalf("long collected_by: %+v", plan)
	}

	s = baseSample()
	s.SampleID = ""
	plan = Decide(Snapshot{Samples: []LegacySample{s}}, nil, nil)
	if len(plan.HeldSamples) != 1 {
		t.Fatalf("empty id: %+v", plan)
	}

	s = baseSample()
	s.Purpose = ptr("sale")
	plan = Decide(Snapshot{Samples: []LegacySample{s}}, nil, nil)
	if len(plan.HeldSamples) != 1 || !strings.Contains(plan.HeldSamples[0].Reason, "purpose") {
		t.Fatalf("bad purpose: %+v", plan.HeldSamples)
	}

	if classifyDecimal("0.00001") != decimalPositive || classifyDecimal("0") != decimalZero || classifyDecimal("-2") != decimalNegative {
		t.Fatal("decimal classes")
	}
	if classifyDecimal("NaN") != decimalInvalid || classifyDecimal("-Infinity") != decimalInvalid || classifyDecimal("Infinity") != decimalInvalid {
		t.Fatal("non-finite decimals")
	}
	if classifyDecimal("") != decimalInvalid {
		t.Fatal("empty decimal")
	}

	s = baseSample()
	s.SampleID = strings.Repeat("S", 65)
	if plan := Decide(Snapshot{Samples: []LegacySample{s}}, nil, nil); len(plan.HeldSamples) != 1 {
		t.Fatalf("long sample_id: %+v", plan.HeldSamples)
	}
	s = baseSample()
	s.SubType = ptr(strings.Repeat("t", 101))
	if plan := Decide(Snapshot{Samples: []LegacySample{s}}, nil, nil); len(plan.HeldSamples) != 1 {
		t.Fatalf("long sub_type: %+v", plan.HeldSamples)
	}
	s = baseSample()
	s.SubType = ptr(" Rice")
	if plan := Decide(Snapshot{Samples: []LegacySample{s}}, nil, nil); len(plan.HeldSamples) != 1 || !strings.Contains(plan.HeldSamples[0].Reason, "sub_type") {
		t.Fatalf("untrimmed sub_type: %+v", plan.HeldSamples)
	}
	s = baseSample()
	s.SampleType = ptr("lab")
	if plan := Decide(Snapshot{Samples: []LegacySample{s}}, nil, nil); !strings.Contains(plan.HeldSamples[0].Reason, "sample_type") {
		t.Fatalf("bad sample_type: %+v", plan.HeldSamples)
	}
	s = baseSample()
	s.ProcessingType = ptr("fried")
	if plan := Decide(Snapshot{Samples: []LegacySample{s}}, nil, nil); !strings.Contains(plan.HeldSamples[0].Reason, "processing_type") {
		t.Fatalf("bad processing_type: %+v", plan.HeldSamples)
	}
	s = baseSample()
	s.ScreeningResult = ptr("maybe")
	if plan := Decide(Snapshot{Samples: []LegacySample{s}}, nil, nil); !strings.Contains(plan.HeldSamples[0].Reason, "screening_result") {
		t.Fatalf("bad screening: %+v", plan.HeldSamples)
	}
	s = baseSample()
	s.Region = "North"
	plan = Decide(Snapshot{Samples: []LegacySample{s}}, nil, nil)
	if len(plan.Samples) != 1 || plan.Samples[0].Region != "Northern" {
		t.Fatalf("alias region: %+v", plan.Samples)
	}

	s = baseSample()
	s.RecordedByID = ptr(int64(99))
	plan = Decide(Snapshot{Samples: []LegacySample{s}, Users: []LegacyUser{{ID: 7, Email: "a@b.th"}}}, nil, nil)
	if plan.Samples[0].RecordedByID != nil || plan.NoRecorder != 1 {
		t.Fatalf("missing old user: %+v", plan)
	}

	s = baseSample()
	s.Status = "pending"
	s.ScreeningResult = ptr("positive")
	s.ReceivedAt = ts("2024-01-05T00:00:00Z")
	s.UpdatedAt = ts("2024-01-03T00:00:00Z")
	plan = Decide(Snapshot{
		Samples: []LegacySample{s},
		Results: []LegacyResult{
			{ID: 1, SampleDBID: 1, Toxin: "AFB1", Unit: "ug_kg", Value: ptr("-1"), BelowLOD: true, Timestamp: s.ReceivedAt},
			{ID: 2, SampleDBID: 1, Toxin: "AFB2", Unit: "ug_kg", Value: ptr("NaN"), BelowLOD: true, Timestamp: s.ReceivedAt},
		},
		Steps: []LegacyStep{
			{ID: 2, SampleDBID: 1, State: "preparing", ConductedBy: "Ann", Timestamp: s.UpdatedAt},
			{ID: 1, SampleDBID: 1, State: "registered", ConductedBy: "Ann", Timestamp: s.UpdatedAt},
		},
	}, nil, nil)
	if len(plan.HeldResults) != 2 {
		t.Fatalf("LOD invalid values: %+v", plan.HeldResults)
	}
	if len(plan.Steps) < 2 || plan.Steps[0].State != "registered" || plan.Steps[1].State != "preparing" {
		t.Fatalf("same-timestamp step order: %+v", plan.Steps)
	}

	s = baseSample()
	plan = Decide(Snapshot{
		Samples: []LegacySample{s},
		Steps:   []LegacyStep{{ID: 1, SampleDBID: 1, State: "registered", ConductedBy: "Ann", TestID: ptr(strings.Repeat("t", 101)), Timestamp: s.ReceivedAt}},
	}, nil, nil)
	if len(plan.HeldSamples) != 1 || !strings.Contains(plan.HeldSamples[0].Reason, "test_id") {
		t.Fatalf("long test_id: %+v", plan.HeldSamples)
	}
}

func TestTextOfExactlyTheLimitMoves(t *testing.T) {
	t.Parallel()
	for name, tc := range map[string]struct {
		limit int
		set   func(*Snapshot, string)
	}{
		"sample_id":       {64, func(s *Snapshot, v string) { s.Samples[0].SampleID = v }},
		"sub_type":        {100, func(s *Snapshot, v string) { s.Samples[0].SubType = &v }},
		"district":        {100, func(s *Snapshot, v string) { s.Samples[0].District = v }},
		"collected_by":    {255, func(s *Snapshot, v string) { s.Samples[0].CollectedBy = &v }},
		"additional_info": {4096, func(s *Snapshot, v string) { s.Samples[0].AdditionalInfo = &v }},
		"result notes":    {4096, func(s *Snapshot, v string) { s.Results[0].Notes = v }},
		"step notes":      {4096, func(s *Snapshot, v string) { s.Steps[0].Notes = &v }},
		"performed_by":    {255, func(s *Snapshot, v string) { s.Steps[0].ConductedBy = v }},
		"test_id":         {100, func(s *Snapshot, v string) { s.Steps[0].TestID = &v }},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			held := func(length int) int {
				src := baseSample()
				snap := Snapshot{
					Samples: []LegacySample{src},
					Results: []LegacyResult{{ID: 1, SampleDBID: src.ID, Toxin: "AFB1", Unit: "ug_kg", Value: ptr("1"), Timestamp: src.UpdatedAt}},
					Steps:   []LegacyStep{{ID: 1, SampleDBID: src.ID, State: "completed", ConductedBy: "Ann", Timestamp: src.ReceivedAt}},
				}
				tc.set(&snap, strings.Repeat("ก", length))
				plan := Decide(snap, nil, nil)
				return len(plan.HeldSamples) + len(plan.HeldResults)
			}
			if held(tc.limit) != 0 || held(tc.limit+1) != 1 {
				t.Fatalf("held back at %d characters: %d, at one more: %d", tc.limit, held(tc.limit), held(tc.limit+1))
			}
		})
	}
}

func TestOwnerWithoutAnAddressIsCountedButNotListed(t *testing.T) {
	t.Parallel()
	src := baseSample()
	src.RecordedByID = ptr(int64(7))
	plan := Decide(Snapshot{Samples: []LegacySample{src}, Users: []LegacyUser{{ID: 7}}}, nil, nil)
	if plan.NoRecorder != 1 || len(plan.Unmatched) != 0 {
		t.Fatalf("no recorder %d, unmatched %v", plan.NoRecorder, plan.Unmatched)
	}
}

func TestOnlySamplesWithoutFoodOrFeedAreListed(t *testing.T) {
	t.Parallel()
	with, without := baseSample(), baseSample()
	without.ID, without.SampleID, without.FoodFeedType = 2, "S-NONE", ptr("")
	plan := Decide(Snapshot{Samples: []LegacySample{with, without}}, nil, nil)
	if len(plan.Samples) != 2 || len(plan.NoFoodFeed) != 1 || plan.NoFoodFeed[0] != "S-NONE" {
		t.Fatalf("without food or feed: %v of %d", plan.NoFoodFeed, len(plan.Samples))
	}
}

func TestRunTrialAndWriteShareThePlan(t *testing.T) {
	t.Parallel()
	src := baseSample()
	st := &stubStore{ours: Counts{Samples: 2, Results: 20, Steps: 200, Found: 1}, snap: Snapshot{
		Samples: []LegacySample{src},
		Results: []LegacyResult{{ID: 1, SampleDBID: src.ID, Toxin: "AFB1", Unit: "ug_kg", Value: ptr("1"), Timestamp: src.UpdatedAt}},
		Steps:   []LegacyStep{{ID: 1, SampleDBID: src.ID, State: "registered", ConductedBy: "Ann", Timestamp: src.ReceivedAt}},
	}}
	svc := NewService(st)

	trial, err := svc.Run(t.Context(), false)
	if err != nil {
		t.Fatal(err)
	}
	for _, line := range []string{
		"Samples: legacy 1, moved 1, not moved 0, destination before 2, after 3\n",
		"Results: legacy 1, moved 1, not moved with sample 0, held back alone 0, destination before 20, after 21\n",
		"Steps: legacy 1, moved 1, not moved with sample 0, added 1, destination before 200, after 202\n",
		"Samples with a found toxin: legacy 1, moved 1, not moved 0, destination before 1, after 2\n",
	} {
		if !strings.Contains(trial, line) {
			t.Errorf("missing %q in\n%s", line, trial)
		}
	}
	if st.writeN != 0 {
		t.Fatal("trial must not write")
	}
	if !strings.HasPrefix(trial, "Trial run:") {
		t.Fatalf("trial header: %q", trial)
	}
	if !strings.Contains(trial, "nothing was written") || !strings.Contains(trial, "-write") || !strings.Contains(trial, "backup") {
		t.Fatalf("trial must say nothing was written and to run again with -write after a backup: %q", trial)
	}

	written, err := svc.Run(t.Context(), true)
	if err != nil {
		t.Fatal(err)
	}
	if st.writeN != 1 || len(st.wrote.Samples) != 1 {
		t.Fatalf("write path: n=%d plan=%+v", st.writeN, st.wrote)
	}
	if !strings.HasPrefix(written, "Write run:") {
		t.Fatalf("write header: %q", written)
	}
	if trimHeader(trial) != trimHeader(written) {
		t.Fatalf("reports differ beyond the first lines:\ntrial:\n%s\nwrite:\n%s", trial, written)
	}

	st.readErr = errors.New("legacy down")
	if _, err := svc.Run(t.Context(), false); err == nil || !strings.Contains(err.Error(), "legacy down") {
		t.Fatalf("read error: %v", err)
	}
	st.readErr = nil
	st.existErr = errors.New("ids")
	if _, err := svc.Run(t.Context(), false); !errors.Is(err, st.existErr) {
		t.Fatalf("existing-id error: %v", err)
	}
	st.existErr = nil
	st.acctErr = errors.New("accounts")
	if _, err := svc.Run(t.Context(), false); !errors.Is(err, st.acctErr) {
		t.Fatalf("accounts error: %v", err)
	}
	st.acctErr = nil
	st.countErr = errors.New("count")
	if _, err := svc.Run(t.Context(), false); !errors.Is(err, st.countErr) {
		t.Fatalf("count error: %v", err)
	}
	st.countErr = nil
	st.writeErr = errors.New("write")
	if _, err := svc.Run(t.Context(), true); !errors.Is(err, st.writeErr) {
		t.Fatalf("write error: %v", err)
	}
}

func trimHeader(report string) string {
	_, rest, _ := strings.Cut(report, "\n")
	return rest
}

func TestFoundCountUsesDashboardRule(t *testing.T) {
	t.Parallel()
	s := baseSample()
	s.ScreeningResult = nil
	s.Status = "pending"
	plan := Decide(Snapshot{
		Samples: []LegacySample{s},
		Results: []LegacyResult{
			{ID: 1, SampleDBID: 1, Toxin: "AFB1", Unit: "ug_kg", Value: ptr("0.1"), Timestamp: s.ReceivedAt},
			{ID: 2, SampleDBID: 1, Toxin: "AFB2", Unit: "ug_kg", Value: ptr("0"), BelowLOD: true, Timestamp: s.ReceivedAt},
		},
		Steps: []LegacyStep{{ID: 1, SampleDBID: 1, State: "completed", ConductedBy: "Ann", Timestamp: s.ReceivedAt}},
	}, nil, nil)
	if plan.Moved.Found != 1 || plan.Legacy.Found != 1 {
		t.Fatalf("found = plan %d legacy %d", plan.Moved.Found, plan.Legacy.Found)
	}
}

func TestDecideHoldsUnopenableIDsSpellingsAndEmptyText(t *testing.T) {
	t.Parallel()
	spaced := baseSample()
	spaced.SampleID = " S-OK"
	plan := Decide(Snapshot{Samples: []LegacySample{spaced}}, nil, nil)
	if len(plan.Samples) != 0 || len(plan.HeldSamples) != 1 || !strings.Contains(plan.HeldSamples[0].Reason, "sample_id") {
		t.Fatalf("spaced sample_id must be held back: %+v", plan.HeldSamples)
	}

	blankType := baseSample()
	blankType.SubType, blankType.VegetationVariety = ptr("   "), ""
	plan = Decide(Snapshot{Samples: []LegacySample{blankType}}, nil, nil)
	if len(plan.Samples) != 0 || len(plan.HeldSamples) != 1 || !strings.Contains(plan.HeldSamples[0].Reason, "sub_type") {
		t.Fatalf("spaces-only sub_type must be held back: %+v", plan.HeldSamples)
	}

	emptyText := baseSample()
	emptyText.CollectedBy, emptyText.AdditionalInfo = ptr(""), ptr("")
	plan = Decide(Snapshot{Samples: []LegacySample{emptyText}}, nil, nil)
	if len(plan.Samples) != 1 || plan.Samples[0].CollectedBy != nil || plan.Samples[0].AdditionalInfo != nil {
		t.Fatalf("empty collected_by and additional_info must become NULL: %+v", plan.Samples)
	}

	s := baseSample()
	plan = Decide(Snapshot{
		Samples: []LegacySample{s},
		Results: []LegacyResult{
			{ID: 1, SampleDBID: 1, Toxin: "afb1", Unit: "ug_kg", Value: ptr("0.1"), Timestamp: s.ReceivedAt},
			{ID: 2, SampleDBID: 1, Toxin: "AFB1", Unit: "ug_kg", Value: ptr("0.2"), Timestamp: s.ReceivedAt},
		},
	}, nil, nil)
	if len(plan.Results) != 1 || plan.Results[0].Toxin != "AFB1" || plan.Results[0].Value != "0.2" {
		t.Fatalf("only the catalog spelling may be stored: %+v", plan.Results)
	}
	if len(plan.HeldResults) != 1 || plan.HeldResults[0].Toxin != "afb1" {
		t.Fatalf("afb1 must be held back: %+v", plan.HeldResults)
	}
}

func TestDecideCompletedStepIsNotOlderThanTheLastStep(t *testing.T) {
	t.Parallel()
	s := baseSample()
	s.Status = "completed"
	s.ReceivedAt = ts("2024-01-02T00:00:00Z")
	s.UpdatedAt = ts("2024-01-03T00:00:00Z")
	last := ts("2024-01-10T00:00:00Z")
	plan := Decide(Snapshot{
		Samples: []LegacySample{s},
		Steps:   []LegacyStep{{ID: 1, SampleDBID: 1, State: "analyzing", ConductedBy: "Ann", Timestamp: last}},
	}, nil, nil)
	if len(plan.Steps) != 2 || plan.Steps[1].State != "completed" || !plan.Steps[1].CreatedAt.Equal(last) {
		t.Fatalf("added completed step must use the last step time, got %+v", plan.Steps)
	}
}

func TestDecideReportCountsAddUp(t *testing.T) {
	t.Parallel()
	moved := baseSample()
	moved.ID, moved.SampleID = 1, "S-MOVE"
	moved.ScreeningResult = nil
	moved.Status = "pending"

	lostFound := baseSample()
	lostFound.ID, lostFound.SampleID = 2, "S-LOST"
	lostFound.ScreeningResult = nil
	lostFound.Status = "pending"

	held := baseSample()
	held.ID, held.SampleID, held.Province = 3, "S-HOLD", "Unknown"

	skip := baseSample()
	skip.ID, skip.SampleID = 4, "TEST-skip"

	exists := baseSample()
	exists.ID, exists.SampleID = 5, "S-OLD"
	held.Status, skip.Status, exists.Status = "pending", "pending", "pending"

	when := ts("2024-02-01T00:00:00Z")
	snap := Snapshot{
		Samples: []LegacySample{moved, lostFound, held, skip, exists},
		Results: []LegacyResult{
			{ID: 1, SampleDBID: 1, Toxin: "AFB1", Unit: "ug_kg", Value: ptr("0.1"), Timestamp: when},
			{ID: 2, SampleDBID: 1, Toxin: "OTA", Unit: "ug_kg", Timestamp: when},
			{ID: 3, SampleDBID: 2, Toxin: "AFB1", Unit: "ug_kg", Value: ptr("0.4"), Notes: strings.Repeat("n", 4097), Timestamp: when},
			{ID: 4, SampleDBID: 3, Toxin: "AFB1", Unit: "ug_kg", Value: ptr("1"), Timestamp: when},
			{ID: 5, SampleDBID: 4, Toxin: "AFB1", Unit: "ug_kg", Value: ptr("1"), Timestamp: when},
			{ID: 6, SampleDBID: 5, Toxin: "AFB1", Unit: "ug_kg", Value: ptr("1"), Timestamp: when},
			{ID: 7, SampleDBID: 5, Toxin: "AFB2", Unit: "ug_kg", Value: ptr("0"), Timestamp: when},
		},
		Steps: []LegacyStep{
			{ID: 1, SampleDBID: 1, State: "registered", ConductedBy: "Ann", Timestamp: when},
			{ID: 2, SampleDBID: 3, State: "registered", ConductedBy: "Ann", Timestamp: when},
			{ID: 3, SampleDBID: 4, State: "registered", ConductedBy: "Ann", Timestamp: when},
			{ID: 4, SampleDBID: 5, State: "registered", ConductedBy: "Ann", Timestamp: when},
			{ID: 5, SampleDBID: 5, State: "completed", ConductedBy: "Ann", Timestamp: when},
		},
	}
	plan := Decide(snap, map[string]bool{"S-OLD": true}, nil)

	report := Format(plan, Counts{}, Counts{}, false)
	if !strings.Contains(report, "Changed sample statuses: 1\n") || !strings.Contains(report, "Status change pending -> completed: 1\n") {
		t.Fatalf("only S-MOVE should change status:\n%s", report)
	}
	movedSteps := 0
	for _, st := range plan.Steps {
		if st.Notes != movedNote {
			movedSteps++
		}
	}
	if plan.Legacy.Samples != len(plan.Samples)+plan.NotMoved.Samples {
		t.Fatalf("samples: legacy %d moved %d not moved %d", plan.Legacy.Samples, len(plan.Samples), plan.NotMoved.Samples)
	}
	if plan.Legacy.Results != len(plan.Results)+plan.NotMoved.Results+len(plan.HeldResults) {
		t.Fatalf("results: legacy %d moved %d not moved %d held alone %d", plan.Legacy.Results, len(plan.Results), plan.NotMoved.Results, len(plan.HeldResults))
	}
	if plan.Legacy.Steps != movedSteps+plan.NotMoved.Steps {
		t.Fatalf("steps: legacy %d moved %d not moved %d", plan.Legacy.Steps, movedSteps, plan.NotMoved.Steps)
	}
	if plan.Legacy.Found != plan.Moved.Found+plan.NotMoved.Found {
		t.Fatalf("found: legacy %d moved %d not moved %d", plan.Legacy.Found, plan.Moved.Found, plan.NotMoved.Found)
	}
	if plan.Moved.Found != 1 || plan.NotMoved.Found != 4 {
		t.Fatalf("S-LOST moved without its found result must count as not moved: found=%d not=%d", plan.Moved.Found, plan.NotMoved.Found)
	}
	if len(plan.HeldResults) != 2 {
		t.Fatalf("held alone results = %d", len(plan.HeldResults))
	}
}

func TestDecideCountsAddUpForEveryKindOfRow(t *testing.T) {
	t.Parallel()
	moved := baseSample()
	moved.ID, moved.SampleID = 1, "S-MOVE"
	moved.ScreeningResult = nil
	moved.Status = "pending"

	lostFound := baseSample()
	lostFound.ID, lostFound.SampleID = 2, "S-LOST"
	lostFound.ScreeningResult = nil
	lostFound.Status = "pending"

	testSkip := baseSample()
	testSkip.ID, testSkip.SampleID = 3, "TEST-row"

	held := baseSample()
	held.ID, held.SampleID, held.Province = 4, "S-HOLD", "Unknown"

	exists := baseSample()
	exists.ID, exists.SampleID = 5, "S-OLD"

	snap := Snapshot{
		Samples: []LegacySample{moved, lostFound, testSkip, held, exists},
		Results: []LegacyResult{
			{ID: 1, SampleDBID: 1, Toxin: "AFB1", Unit: "ug_kg", Value: ptr("0.1"), Timestamp: moved.ReceivedAt},
			{ID: 2, SampleDBID: 1, Toxin: "AFB2", Unit: "ug_kg", Value: ptr("0"), Timestamp: moved.ReceivedAt},
			{ID: 3, SampleDBID: 1, Toxin: "OTA", Unit: "ug_kg", Timestamp: moved.ReceivedAt},
			{ID: 4, SampleDBID: 2, Toxin: "AFB1", Unit: "ug_kg", Value: ptr("0.4"), Notes: strings.Repeat("n", 4097), Timestamp: lostFound.ReceivedAt},
			{ID: 5, SampleDBID: 2, Toxin: "AFB2", Unit: "ug_kg", Value: ptr("0"), Timestamp: lostFound.ReceivedAt},
			{ID: 6, SampleDBID: 3, Toxin: "AFB1", Unit: "ug_kg", Value: ptr("2"), Timestamp: testSkip.ReceivedAt},
			{ID: 7, SampleDBID: 4, Toxin: "AFB1", Unit: "ug_kg", Value: ptr("3"), Timestamp: held.ReceivedAt},
			{ID: 8, SampleDBID: 4, Toxin: "DON", Unit: "ug_kg", Value: ptr("0"), Timestamp: held.ReceivedAt},
			{ID: 9, SampleDBID: 5, Toxin: "ZEA", Unit: "ug_kg", Value: ptr("4"), Timestamp: exists.ReceivedAt},
		},
		Steps: []LegacyStep{
			{ID: 1, SampleDBID: 1, State: "registered", ConductedBy: "Ann", Timestamp: moved.ReceivedAt},
			{ID: 2, SampleDBID: 2, State: "registered", ConductedBy: "Ann", Timestamp: lostFound.ReceivedAt},
			{ID: 3, SampleDBID: 3, State: "registered", ConductedBy: "Ann", Timestamp: testSkip.ReceivedAt},
			{ID: 4, SampleDBID: 4, State: "registered", ConductedBy: "Ann", Timestamp: held.ReceivedAt},
			{ID: 5, SampleDBID: 4, State: "preparing", ConductedBy: "Ann", Timestamp: held.UpdatedAt},
			{ID: 6, SampleDBID: 5, State: "completed", ConductedBy: "Ann", Timestamp: exists.ReceivedAt},
		},
	}
	plan := Decide(snap, map[string]bool{"S-OLD": true}, nil)

	if plan.Legacy.Samples != plan.Moved.Samples+plan.NotMoved.Samples {
		t.Fatalf("samples: legacy %d != moved %d + not moved %d", plan.Legacy.Samples, plan.Moved.Samples, plan.NotMoved.Samples)
	}
	if plan.Legacy.Results != plan.Moved.Results+plan.NotMoved.Results+len(plan.HeldResults) {
		t.Fatalf("results: legacy %d != moved %d + not moved %d + held alone %d",
			plan.Legacy.Results, plan.Moved.Results, plan.NotMoved.Results, len(plan.HeldResults))
	}
	if plan.Legacy.Steps != plan.Moved.Steps+plan.NotMoved.Steps {
		t.Fatalf("steps: legacy %d != moved %d + not moved %d", plan.Legacy.Steps, plan.Moved.Steps, plan.NotMoved.Steps)
	}
	if plan.Legacy.Found != plan.Moved.Found+plan.NotMoved.Found {
		t.Fatalf("found: legacy %d != moved %d + not moved %d", plan.Legacy.Found, plan.Moved.Found, plan.NotMoved.Found)
	}
	if plan.Moved.Samples != 2 || plan.NotMoved.Samples != 3 {
		t.Fatalf("sample buckets moved=%d notMoved=%d", plan.Moved.Samples, plan.NotMoved.Samples)
	}
	if plan.Moved.Results != 3 || plan.NotMoved.Results != 4 || len(plan.HeldResults) != 2 {
		t.Fatalf("result buckets moved=%d notMoved=%d heldAlone=%d", plan.Moved.Results, plan.NotMoved.Results, len(plan.HeldResults))
	}
	if plan.Moved.Steps != 2 || plan.NotMoved.Steps != 4 {
		t.Fatalf("step buckets moved=%d notMoved=%d added=%d", plan.Moved.Steps, plan.NotMoved.Steps, plan.AddedSteps)
	}
	if plan.Moved.Found != 1 || plan.NotMoved.Found != 4 {
		t.Fatalf("found buckets moved=%d notMoved=%d (lost found must count as not moved)", plan.Moved.Found, plan.NotMoved.Found)
	}
}

func TestDecideHoldsIDsToxinsAndBlankTextOurProgramWouldReject(t *testing.T) {
	t.Parallel()
	spaced := baseSample()
	spaced.SampleID = " S-OK"

	spacesOnly := baseSample()
	spacesOnly.ID, spacesOnly.SampleID = 2, "S-SPACE"
	spacesOnly.SubType, spacesOnly.VegetationVariety = ptr("   "), "   "

	blank := baseSample()
	blank.ID, blank.SampleID = 3, "S-BLANK"
	blank.CollectedBy, blank.AdditionalInfo = ptr(""), ptr("")
	blank.Status = "pending"
	blank.ScreeningResult = nil

	plan := Decide(Snapshot{
		Samples: []LegacySample{spaced, spacesOnly, blank},
		Results: []LegacyResult{
			{ID: 1, SampleDBID: 3, Toxin: "afb1", Unit: "ug_kg", Value: ptr("1"), Timestamp: blank.ReceivedAt},
			{ID: 2, SampleDBID: 3, Toxin: "AFB1", Unit: "ug_kg", Value: ptr("0.1"), Timestamp: blank.ReceivedAt},
		},
	}, nil, nil)

	held := map[string]string{}
	for _, h := range plan.HeldSamples {
		held[h.SampleID] = h.Reason
	}
	if held[" S-OK"] == "" || !strings.Contains(held[" S-OK"], "sample_id") {
		t.Fatalf("spaced sample_id must be held back: %+v", plan.HeldSamples)
	}
	if held["S-SPACE"] == "" || !strings.Contains(held["S-SPACE"], "sub_type") {
		t.Fatalf("spaces-only sub_type must be held back: %+v", plan.HeldSamples)
	}
	if len(plan.Samples) != 1 || plan.Samples[0].SampleID != "S-BLANK" {
		t.Fatalf("blank text sample: %+v", plan.Samples)
	}
	if plan.Samples[0].CollectedBy != nil || plan.Samples[0].AdditionalInfo != nil {
		t.Fatalf("empty collected_by and additional_info must be NULL: %+v", plan.Samples[0])
	}
	if len(plan.Results) != 1 || plan.Results[0].Toxin != "AFB1" {
		t.Fatalf("only the catalog spelling may be stored: %+v", plan.Results)
	}
	if len(plan.HeldResults) != 1 || plan.HeldResults[0].Toxin != "afb1" {
		t.Fatalf("afb1 must be held back: %+v", plan.HeldResults)
	}
}

func TestAddedCompletedStepIsNotOlderThanTheLastStep(t *testing.T) {
	t.Parallel()
	s := baseSample()
	s.Status = "completed"
	s.ReceivedAt = ts("2024-01-02T00:00:00Z")
	s.UpdatedAt = ts("2024-01-03T00:00:00Z")
	last := ts("2024-01-10T00:00:00Z")
	plan := Decide(Snapshot{
		Samples: []LegacySample{s},
		Steps: []LegacyStep{
			{ID: 1, SampleDBID: 1, State: "registered", ConductedBy: "Ann", Timestamp: s.ReceivedAt},
			{ID: 2, SampleDBID: 1, State: "analyzing", ConductedBy: "Ann", Timestamp: last},
		},
	}, nil, nil)
	if len(plan.Steps) != 3 || plan.Steps[2].State != "completed" || plan.Steps[2].Notes != movedNote {
		t.Fatalf("added step: %+v", plan.Steps)
	}
	if !plan.Steps[2].CreatedAt.Equal(last) {
		t.Fatalf("added completed step time = %s, want last step %s", plan.Steps[2].CreatedAt, last)
	}
}
