// Package legacydata moves samples, results and process steps from a copy of the old Django database.
package legacydata

import (
	"cmp"
	"context"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/agriscan-pro/agriscan/backend/internal/locations"
	"github.com/agriscan-pro/agriscan/backend/internal/samples"
)

const movedNote = "Added while the data was moved"

var (
	// In order of precedence. A flag takes priority over every process step.
	validStatus = []string{"pending", "in_progress", "completed", "flagged"}
	validUnit   = []string{"ug_kg", "ng_g", "ppb"}
)

// Store reads the old database and the destination, and writes a decided plan.
type Store interface {
	ReadLegacy(ctx context.Context) (Snapshot, error)
	ExistingSampleIDs(ctx context.Context) (map[string]bool, error)
	AccountsByEmail(ctx context.Context) (map[string]int64, error)
	CountOurs(ctx context.Context) (Counts, error)
	Write(ctx context.Context, plan Plan) error
}

// Service decides what to move and, on a write run, stores it.
type Service struct {
	store Store
}

// NewService returns a Service that uses store.
func NewService(store Store) *Service {
	return &Service{store: store}
}

// Snapshot is one consistent read of the old tables. Password is never loaded.
type Snapshot struct {
	Users   []LegacyUser
	Samples []LegacySample
	Results []LegacyResult
	Steps   []LegacyStep
}

// LegacyUser is an old account identified only by id and email.
type LegacyUser struct {
	ID    int64
	Email string
}

// LegacySample is one row of samples_sample.
type LegacySample struct {
	ID                int64
	SampleID          string
	Region            string
	Province          string
	District          string
	VegetationVariety string
	CollectionDate    *time.Time
	Status            string
	Purpose           *string
	SampleType        *string
	ProcessingType    *string
	CollectedBy       *string
	AdditionalInfo    *string
	CreatedAt         time.Time
	UpdatedAt         time.Time
	UpdatedByID       *int64
	FoodFeedType      *string
	SubType           *string
	ReceivedAt        time.Time
	RecordedByID      *int64
	ScreeningResult   *string
}

// LegacyResult is one row of samples_mycotoxinresult. Value is the plain decimal from
// value::text::numeric::text, or nil when SQL NULL.
type LegacyResult struct {
	ID         int64
	SampleDBID int64
	Toxin      string
	Unit       string
	Value      *string
	Notes      string
	BelowLOD   bool
	Timestamp  time.Time
}

// LegacyStep is one row of samples_processlog.
type LegacyStep struct {
	ID          int64
	SampleDBID  int64
	Timestamp   time.Time
	State       string
	TestID      *string
	Notes       *string
	ConductedBy string
}

// Counts are the four figures the report places side by side.
type Counts struct {
	Samples int
	Results int
	Steps   int
	Found   int
}

// Plan is the decided move: rows to write and everything a person must look at.
type Plan struct {
	Samples         []OutSample
	Results         []OutResult
	Steps           []OutStep
	Legacy          Counts
	Moved           Counts
	NotMoved        Counts
	SkippedTest     int
	SkippedExisting int
	ExistingIDs     []string
	HeldSamples     []HeldSample
	HeldResults     []HeldResult
	AddedSteps      int
	statusChanges   map[statusChange]int
	NoRecorder      int
	Unmatched       map[string]int
	NoFoodFeed      []string
}

type statusChange struct {
	from, to string
}

// OutSample is one destination samples row.
type OutSample struct {
	SampleID        string
	FoodFeedType    *string
	SubType         string
	Region          string
	Province        string
	District        string
	CollectionDate  *time.Time
	Purpose         *string
	SampleType      *string
	ProcessingType  *string
	Status          string
	ScreeningResult *string
	CollectedBy     *string
	AdditionalInfo  *string
	RecordedByID    *int64
	UpdatedByID     *int64
	ReceivedAt      time.Time
	CreatedAt       time.Time
	UpdatedAt       time.Time
}

// OutResult is one destination mycotoxin_results row. Value is decimal text, never a float64.
type OutResult struct {
	SampleID  string
	Toxin     string
	Value     string
	BelowLOD  bool
	Unit      string
	Notes     string
	UpdatedAt time.Time
}

// OutStep is one destination sample_process_logs row.
type OutStep struct {
	SampleID    string
	State       string
	TestID      string
	Notes       string
	PerformedBy string
	CreatedAt   time.Time
}

// HeldSample is a sample that was not imported.
type HeldSample struct {
	SampleID string
	Reason   string
}

// HeldResult is a result that was not imported. The sample itself may still move.
type HeldResult struct {
	SampleID string
	Toxin    string
	Reason   string
}

type decimalClass int

const (
	decimalInvalid decimalClass = iota
	decimalZero
	decimalPositive
	decimalNegative
	decimalNull
)

type indexed struct {
	emails      map[int64]string
	resultsBy   map[int64][]LegacyResult
	stepsBy     map[int64][]LegacyStep
	legacyFound map[int64]bool
}

// Run reads both databases, decides once, and writes only when write is true.
func (s *Service) Run(ctx context.Context, write bool) (string, error) {
	snap, err := s.store.ReadLegacy(ctx)
	if err != nil {
		return "", err
	}
	existing, err := s.store.ExistingSampleIDs(ctx)
	if err != nil {
		return "", err
	}
	accounts, err := s.store.AccountsByEmail(ctx)
	if err != nil {
		return "", err
	}
	before, err := s.store.CountOurs(ctx)
	if err != nil {
		return "", err
	}
	plan := Decide(snap, existing, accounts)
	if write {
		if err := s.store.Write(ctx, plan); err != nil {
			return "", err
		}
	}
	after := before
	after.Samples += plan.Moved.Samples
	after.Results += plan.Moved.Results
	after.Steps += plan.Moved.Steps + plan.AddedSteps
	after.Found += plan.Moved.Found
	return Format(plan, before, after, write), nil
}

// Decide applies every move rule and returns the rows a write would store.
func Decide(snap Snapshot, existing map[string]bool, accounts map[string]int64) Plan {
	idx := indexSnapshot(snap)
	plan := Plan{Unmatched: map[string]int{}, Legacy: Counts{
		Samples: len(snap.Samples), Results: len(snap.Results), Steps: len(snap.Steps), Found: len(idx.legacyFound),
	}}
	plan.statusChanges = make(map[statusChange]int)
	for _, src := range snap.Samples {
		decideSample(&plan, src, idx, existing, accounts)
	}
	return plan
}

func indexSnapshot(snap Snapshot) indexed {
	idx := indexed{
		emails:      make(map[int64]string, len(snap.Users)),
		resultsBy:   map[int64][]LegacyResult{},
		stepsBy:     map[int64][]LegacyStep{},
		legacyFound: map[int64]bool{},
	}
	for _, u := range snap.Users {
		idx.emails[u.ID] = u.Email
	}
	for _, r := range snap.Results {
		idx.resultsBy[r.SampleDBID] = append(idx.resultsBy[r.SampleDBID], r)
		if resultFound(r) {
			idx.legacyFound[r.SampleDBID] = true
		}
	}
	for _, st := range snap.Steps {
		idx.stepsBy[st.SampleDBID] = append(idx.stepsBy[st.SampleDBID], st)
	}
	for id, steps := range idx.stepsBy {
		sortSteps(steps)
		idx.stepsBy[id] = steps
	}
	return idx
}

func decideSample(plan *Plan, src LegacySample, idx indexed, existing map[string]bool, accounts map[string]int64) {
	if strings.HasPrefix(strings.ToUpper(src.SampleID), "TEST-") {
		plan.SkippedTest++
		markNotMoved(plan, src.ID, idx)
		return
	}
	if existing[src.SampleID] {
		plan.SkippedExisting++
		plan.ExistingIDs = append(plan.ExistingIDs, src.SampleID)
		markNotMoved(plan, src.ID, idx)
		return
	}
	out, reason := convertSample(src, idx.emails, accounts)
	if reason != "" {
		plan.HeldSamples = append(plan.HeldSamples, HeldSample{SampleID: src.SampleID, Reason: reason})
		markNotMoved(plan, src.ID, idx)
		return
	}
	if reason := holdSteps(idx.stepsBy[src.ID]); reason != "" {
		plan.HeldSamples = append(plan.HeldSamples, HeldSample{SampleID: src.SampleID, Reason: reason})
		markNotMoved(plan, src.ID, idx)
		return
	}
	kept, found := takeResults(plan, src, idx.resultsBy[src.ID])
	steps, added := convertSteps(src, idx.stepsBy[src.ID], out.ScreeningResult != nil || kept > 0)
	out.Status = movedStatus(src.Status, steps[len(steps)-1].State)
	if out.Status != src.Status {
		plan.statusChanges[statusChange{from: src.Status, to: out.Status}]++
	}
	plan.Steps = append(plan.Steps, steps...)
	plan.AddedSteps += added
	plan.Samples = append(plan.Samples, out)
	plan.Moved.Samples++
	plan.Moved.Results += kept
	plan.Moved.Steps += len(idx.stepsBy[src.ID])
	if found {
		plan.Moved.Found++
	} else if idx.legacyFound[src.ID] {
		plan.NotMoved.Found++
	}
	noteOwner(plan, src, out, idx.emails)
}

func markNotMoved(plan *Plan, sampleDBID int64, idx indexed) {
	plan.NotMoved.Samples++
	plan.NotMoved.Results += len(idx.resultsBy[sampleDBID])
	plan.NotMoved.Steps += len(idx.stepsBy[sampleDBID])
	if idx.legacyFound[sampleDBID] {
		plan.NotMoved.Found++
	}
}

func takeResults(plan *Plan, src LegacySample, rows []LegacyResult) (int, bool) {
	kept := 0
	found := false
	for _, r := range rows {
		row, hold := convertResult(src.SampleID, r)
		if hold != "" {
			plan.HeldResults = append(plan.HeldResults, HeldResult{SampleID: src.SampleID, Toxin: r.Toxin, Reason: hold})
			continue
		}
		plan.Results = append(plan.Results, row)
		kept++
		if !row.BelowLOD && classifyDecimal(row.Value) == decimalPositive {
			found = true
		}
	}
	return kept, found
}

func noteOwner(plan *Plan, src LegacySample, out OutSample, emails map[int64]string) {
	if out.RecordedByID == nil {
		plan.NoRecorder++
		if src.RecordedByID != nil {
			if email := emails[*src.RecordedByID]; email != "" {
				plan.Unmatched[email]++
			}
		}
	}
	if out.FoodFeedType == nil {
		plan.NoFoodFeed = append(plan.NoFoodFeed, src.SampleID)
	}
}

func convertSample(src LegacySample, emails map[int64]string, accounts map[string]int64) (OutSample, string) {
	if !samples.AcceptableSampleID(src.SampleID) {
		return OutSample{}, "sample_id is empty or has spaces at its ends, so the program could never open it"
	}
	sub, reason := resolveSubType(src)
	if reason != "" {
		return OutSample{}, reason
	}
	prov, ok := locations.Lookup(src.Province)
	if strings.TrimSpace(src.Province) == "" || !ok {
		return OutSample{}, "unknown province " + strconv.Quote(src.Province)
	}
	region, reason := resolveRegion(src.Region, prov)
	if reason != "" {
		return OutSample{}, reason
	}
	if utf8.RuneCountInString(src.District) > samples.MaxLabelLen {
		return OutSample{}, "district is longer than 100 characters"
	}
	if !slices.Contains(validStatus, src.Status) {
		return OutSample{}, "status " + strconv.Quote(src.Status) + " is not allowed"
	}
	collected, reason := blankText(src.CollectedBy, samples.MaxCollectedByLen, "collected_by")
	if reason != "" {
		return OutSample{}, reason
	}
	info, reason := blankText(src.AdditionalInfo, samples.MaxAdditionalLen, "additional_info")
	if reason != "" {
		return OutSample{}, reason
	}
	out := OutSample{
		SampleID: src.SampleID, SubType: sub, Region: region, Province: prov.Name, District: src.District,
		CollectionDate: src.CollectionDate, CollectedBy: collected, AdditionalInfo: info,
		RecordedByID: matchAccount(src.RecordedByID, emails, accounts), UpdatedByID: matchAccount(src.UpdatedByID, emails, accounts),
		ReceivedAt: src.ReceivedAt, CreatedAt: src.CreatedAt, UpdatedAt: src.UpdatedAt,
	}
	return out, takeChoices(src, &out)
}

// takeChoices copies the values of the fixed lists: an empty one becomes NULL, an unknown one holds the sample back.
func takeChoices(src LegacySample, out *OutSample) string {
	for _, c := range []struct {
		field   string
		raw     *string
		allowed []string
		dst     **string
	}{
		{"food_feed_type", src.FoodFeedType, samples.ValidFoodFeed, &out.FoodFeedType},
		{"purpose", src.Purpose, samples.ValidPurpose, &out.Purpose},
		{"sample_type", src.SampleType, samples.ValidSampleType, &out.SampleType},
		{"processing_type", src.ProcessingType, samples.ValidProcessing, &out.ProcessingType},
		{"screening_result", src.ScreeningResult, samples.ValidScreening, &out.ScreeningResult},
	} {
		if c.raw == nil || *c.raw == "" {
			continue
		}
		if !slices.Contains(c.allowed, *c.raw) {
			return c.field + " " + strconv.Quote(*c.raw) + " is not allowed"
		}
		*c.dst = c.raw
	}
	return ""
}

func resolveSubType(src LegacySample) (string, string) {
	sub := src.VegetationVariety
	if src.SubType != nil && *src.SubType != "" {
		sub = *src.SubType
	}
	if sub == "" {
		return "", "sub_type and vegetation_variety are both empty"
	}
	if !samples.AcceptableText(sub, samples.MaxLabelLen) {
		return "", "sub_type has spaces at its ends or is longer than 100 characters"
	}
	return sub, ""
}

func resolveRegion(raw string, prov locations.Province) (string, string) {
	if strings.TrimSpace(raw) == "" {
		return prov.Region, ""
	}
	canon, known := locations.LookupRegion(raw)
	if !known {
		return prov.Region, ""
	}
	if canon != prov.Region {
		return "", "region " + strconv.Quote(raw) + " does not match province " + prov.Name
	}
	return canon, ""
}

func blankText(raw *string, maxLen int, field string) (*string, string) {
	if raw == nil || *raw == "" {
		return nil, ""
	}
	if utf8.RuneCountInString(*raw) > maxLen {
		return nil, field + " is longer than " + strconv.Itoa(maxLen) + " characters"
	}
	return raw, ""
}

func convertResult(sampleID string, r LegacyResult) (OutResult, string) {
	if !samples.CatalogToxin(r.Toxin) {
		return OutResult{}, "toxin is not written as the catalog stores it"
	}
	if !slices.Contains(validUnit, r.Unit) {
		return OutResult{}, "unit " + strconv.Quote(r.Unit) + " is not allowed"
	}
	if utf8.RuneCountInString(r.Notes) > samples.MaxNotesLen {
		return OutResult{}, "notes are longer than 4096 characters"
	}
	class := decimalNull
	if r.Value != nil {
		class = classifyDecimal(*r.Value)
	}
	switch {
	case class == decimalInvalid:
		return OutResult{}, "value is not a finite number"
	case class == decimalNegative:
		return OutResult{}, "value is negative"
	case class == decimalPositive && r.BelowLOD:
		return OutResult{}, "is_below_lod is set and the value is above 0"
	case class == decimalNull && !r.BelowLOD:
		return OutResult{}, "value is NULL"
	}
	value := "0"
	if class == decimalPositive {
		value = *r.Value
	}
	return OutResult{SampleID: sampleID, Toxin: r.Toxin, Value: value, BelowLOD: r.BelowLOD, Unit: r.Unit, Notes: r.Notes, UpdatedAt: r.Timestamp}, ""
}

func holdSteps(steps []LegacyStep) string {
	for _, st := range steps {
		if !samples.KnownProcessState(st.State) {
			return "state " + strconv.Quote(st.State) + " is not allowed"
		}
		if utf8.RuneCountInString(st.ConductedBy) > samples.MaxPerformedByLen {
			return "performed_by is longer than 255 characters"
		}
		if st.TestID != nil && utf8.RuneCountInString(*st.TestID) > samples.MaxTestIDLen {
			return "test_id is longer than 100 characters"
		}
		if st.Notes != nil && utf8.RuneCountInString(*st.Notes) > samples.MaxNotesLen {
			return "notes are longer than 4096 characters"
		}
	}
	return ""
}

func convertSteps(src LegacySample, steps []LegacyStep, hasOutcome bool) ([]OutStep, int) {
	out := make([]OutStep, 0, len(steps)+2)
	for _, st := range steps {
		row := OutStep{SampleID: src.SampleID, State: st.State, PerformedBy: st.ConductedBy, CreatedAt: st.Timestamp}
		if st.TestID != nil {
			row.TestID = *st.TestID
		}
		if st.Notes != nil {
			row.Notes = *st.Notes
		}
		out = append(out, row)
	}
	if len(out) == 0 {
		out = append(out, OutStep{SampleID: src.SampleID, State: "registered", Notes: movedNote, CreatedAt: src.ReceivedAt})
	}
	last := out[len(out)-1]
	if last.State != "completed" && (src.Status == "completed" || hasOutcome) {
		out = append(out, OutStep{SampleID: src.SampleID, State: "completed", Notes: movedNote, CreatedAt: latestTime(src.UpdatedAt, src.ReceivedAt, last.CreatedAt)})
	}
	return out, len(out) - len(steps)
}

func movedStatus(old, lastState string) string {
	next := samples.StatusForState(lastState)
	if slices.Index(validStatus, next) > slices.Index(validStatus, old) {
		return next
	}
	return old
}

func latestTime(a, b, c time.Time) time.Time {
	when := a
	if b.After(when) {
		when = b
	}
	if c.After(when) {
		when = c
	}
	return when
}

func matchAccount(id *int64, emails map[int64]string, accounts map[string]int64) *int64 {
	if id == nil {
		return nil
	}
	email, ok := emails[*id]
	if !ok {
		return nil
	}
	got, ok := accounts[strings.ToLower(email)]
	if !ok {
		return nil
	}
	return &got
}

func sortSteps(steps []LegacyStep) {
	slices.SortFunc(steps, func(a, b LegacyStep) int {
		return cmp.Or(a.Timestamp.Compare(b.Timestamp), cmp.Compare(a.ID, b.ID))
	})
}

func resultFound(r LegacyResult) bool {
	return !r.BelowLOD && r.Value != nil && classifyDecimal(*r.Value) == decimalPositive
}

// classifyDecimal reads the plain text PostgreSQL wrote for a result value.
func classifyDecimal(text string) decimalClass {
	switch text {
	case "0":
		return decimalZero
	case "", "NaN", "Infinity", "-Infinity":
		return decimalInvalid
	}
	if strings.HasPrefix(text, "-") {
		return decimalNegative
	}
	return decimalPositive
}
