package samples

import (
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/agriscan-pro/agriscan/backend/internal/locations"
	"github.com/agriscan-pro/agriscan/backend/internal/platform"
)

// Enum catalogs and field limits shared by single-sample writes and file imports.
var (
	ValidFoodFeed   = []string{"food", "feed"}
	ValidPurpose    = []string{"research", "customer"}
	ValidSampleType = []string{"field", "market", "storage", "export"}
	ValidProcessing = []string{"raw", "dried", "milled", "processed", "fermented"}
	ValidScreening  = []string{"positive", "negative"}
)

// Limits of the text of a sample, in characters.
const (
	MaxSampleIDLen    = 64
	MaxLabelLen       = 100
	MaxCollectedByLen = 255
	MaxAdditionalLen  = 4096
)

const (
	dateLayout       = time.DateOnly
	reservedIDPrefix = "TEST-"
	fallbackIDPrefix = "SAM"
)

var (
	// ErrDuplicateSampleID indicates sample_id already exists (409 DUPLICATE_SAMPLE_ID).
	ErrDuplicateSampleID = errors.New("sample_id already exists")
	// ErrVersionRequired indicates a write without the updated_at the client read (400 VALIDATION_ERROR).
	ErrVersionRequired = errors.New("updated_at is required in the request body")
	// ErrVersionConflict indicates the sample changed since the client read it (409 VERSION_CONFLICT).
	ErrVersionConflict = errors.New("sample was modified since it was read")
)

// FieldIssue describes one invalid request field.
type FieldIssue struct {
	Field   string
	Code    string
	Message string
}

// InvalidError carries every semantic validation issue of a write request (422 SAMPLE_INVALID).
type InvalidError struct {
	Issues []FieldIssue
}

func (e *InvalidError) Error() string {
	parts := make([]string, len(e.Issues))
	for i, is := range e.Issues {
		parts[i] = is.Message
	}
	return strings.Join(parts, "; ")
}

// Field distinguishes an absent JSON member (Set=false) from null (Set=true, Value=nil).
type Field[T any] struct {
	Set   bool
	Value *T
}

// UnmarshalJSON records that the member was present and keeps null as a nil Value.
func (f *Field[T]) UnmarshalJSON(b []byte) error {
	f.Set = true
	if string(b) == "null" {
		f.Value = nil
		return nil
	}
	var v T
	if err := json.Unmarshal(b, &v); err != nil {
		return err
	}
	f.Value = &v
	return nil
}

// ToxinInput is a raw toxin cell: a JSON string or number kept as text so it never passes through float64.
type ToxinInput string

// UnmarshalJSON accepts null (blank), a string, or a number literal verbatim.
func (t *ToxinInput) UnmarshalJSON(b []byte) error {
	switch {
	case string(b) == "null":
		*t = ""
	case b[0] == '"':
		var s string
		if err := json.Unmarshal(b, &s); err != nil {
			return err
		}
		*t = ToxinInput(s)
	case b[0] == '-' || (b[0] >= '0' && b[0] <= '9'):
		*t = ToxinInput(b)
	default:
		return errors.New("toxin value must be a string or number")
	}
	return nil
}

// CreateRequest is the body of POST /api/v1/samples.
type CreateRequest struct {
	SampleID         string                `json:"sample_id"`
	FoodFeedType     *string               `json:"food_feed_type"`
	SubType          string                `json:"sub_type"`
	Region           string                `json:"region"`
	Province         string                `json:"province"`
	District         string                `json:"district"`
	CollectionDate   *string               `json:"collection_date"`
	Purpose          *string               `json:"purpose"`
	SampleType       *string               `json:"sample_type"`
	ProcessingType   *string               `json:"processing_type"`
	CollectedBy      *string               `json:"collected_by"`
	AdditionalInfo   *string               `json:"additional_info"`
	ScreeningResult  *string               `json:"screening_result"`
	MycotoxinResults map[string]ToxinInput `json:"mycotoxin_results"`
}

// PatchRequest is the body of PATCH /api/v1/samples/{sample_id}.
type PatchRequest struct {
	UpdatedAt        time.Time             `json:"updated_at"`
	FoodFeedType     Field[string]         `json:"food_feed_type"`
	SubType          Field[string]         `json:"sub_type"`
	Region           Field[string]         `json:"region"`
	Province         Field[string]         `json:"province"`
	District         Field[string]         `json:"district"`
	CollectionDate   Field[string]         `json:"collection_date"`
	Purpose          Field[string]         `json:"purpose"`
	SampleType       Field[string]         `json:"sample_type"`
	ProcessingType   Field[string]         `json:"processing_type"`
	CollectedBy      Field[string]         `json:"collected_by"`
	AdditionalInfo   Field[string]         `json:"additional_info"`
	ScreeningResult  Field[string]         `json:"screening_result"`
	Flagged          *bool                 `json:"flagged"`
	MycotoxinResults map[string]ToxinInput `json:"mycotoxin_results"`
	// RemoveMycotoxinResults names stored results to delete: a null or blank value above means "<LOD", not "no result".
	RemoveMycotoxinResults []string `json:"remove_mycotoxin_results"`
}

// DeleteSamplesRequest is the body of POST /api/v1/sample-deletions.
type DeleteSamplesRequest struct {
	SampleIDs []string `json:"sample_ids"`
}

// SampleFields is the normalized, persisted metadata of one sample.
type SampleFields struct {
	FoodFeedType    *string
	SubType         string
	Region          string
	Province        string
	District        string
	CollectionDate  *time.Time
	Purpose         *string
	SampleType      *string
	ProcessingType  *string
	ScreeningResult *string
	CollectedBy     *string
	AdditionalInfo  *string
	Status          string
}

// ToxinResultInput is one validated exact-decimal toxin write.
type ToxinResultInput struct {
	Code       string
	Value      string
	IsBelowLOD bool
}

// CreateInput is a validated create command; an empty SampleID asks the store to allocate one under IDPrefix.
type CreateInput struct {
	SampleID string
	IDPrefix string
	Fields   SampleFields
	Results  []ToxinResultInput
}

// SamplePatch is a validated partial update.
type SamplePatch struct {
	ExpectedUpdatedAt time.Time
	FoodFeedType      Field[string]
	SubType           Field[string]
	Region            Field[string]
	Province          Field[string]
	District          Field[string]
	CollectionDate    Field[time.Time]
	Purpose           Field[string]
	SampleType        Field[string]
	ProcessingType    Field[string]
	CollectedBy       Field[string]
	AdditionalInfo    Field[string]
	ScreeningResult   Field[string]
	Flagged           *bool
	Results           []ToxinResultInput
	Removed           []string // toxin codes whose stored result is deleted
}

// DeriveStatus marks a sample completed once it has a screening result or toxin results; flagged is sticky.
func DeriveStatus(current string, hasOutcome bool) string {
	if current == statusFlagged {
		return statusFlagged
	}
	if hasOutcome {
		return statusCompleted
	}
	return current
}

// Apply merges the patch into cur; absent fields stay, null clears nullable fields.
// latestState is the sample's latest process state, which flagged:false restores the status from.
func (p SamplePatch) Apply(cur SampleFields, latestState string) SampleFields {
	next := cur
	applyOpt(&next.FoodFeedType, p.FoodFeedType)
	applyReq(&next.SubType, p.SubType)
	applyReq(&next.Region, p.Region)
	applyReq(&next.Province, p.Province)
	applyReq(&next.District, p.District)
	applyOpt(&next.CollectionDate, p.CollectionDate)
	applyOpt(&next.Purpose, p.Purpose)
	applyOpt(&next.SampleType, p.SampleType)
	applyOpt(&next.ProcessingType, p.ProcessingType)
	applyOpt(&next.CollectedBy, p.CollectedBy)
	applyOpt(&next.AdditionalInfo, p.AdditionalInfo)
	applyOpt(&next.ScreeningResult, p.ScreeningResult)
	next.Status = DeriveStatus(p.flagStatus(cur.Status, latestState), p.hasOutcome())
	return next
}

// hasOutcome reports whether the patch records a screening or toxin result.
func (p SamplePatch) hasOutcome() bool {
	return len(p.Results) > 0 || (p.ScreeningResult.Set && p.ScreeningResult.Value != nil)
}

// flagStatus applies the flagged toggle: true flags, false restores the status of the latest process step.
func (p SamplePatch) flagStatus(current, latestState string) string {
	switch {
	case p.Flagged == nil:
		return current
	case *p.Flagged:
		return statusFlagged
	case current == statusFlagged:
		return StatusForState(latestState)
	}
	return current
}

// Empty reports whether the patch changes nothing.
func (p SamplePatch) Empty() bool {
	return len(p.Results) == 0 && len(p.Removed) == 0 && !p.FoodFeedType.Set && !p.SubType.Set && !p.Region.Set && !p.Province.Set &&
		!p.District.Set && !p.CollectionDate.Set && !p.Purpose.Set && !p.SampleType.Set && !p.ProcessingType.Set &&
		!p.CollectedBy.Set && !p.AdditionalInfo.Set && !p.ScreeningResult.Set && p.Flagged == nil
}

func applyReq(dst *string, f Field[string]) {
	if f.Set {
		*dst = *f.Value
	}
}

func applyOpt[T any](dst **T, f Field[T]) {
	if f.Set {
		*dst = f.Value
	}
}

// ---------------------------------------------------------------------------
// Validation (collects every issue instead of stopping at the first)
// ---------------------------------------------------------------------------

type validator struct {
	issues []FieldIssue
}

func (v *validator) add(field, code, format string, args ...any) {
	v.issues = append(v.issues, FieldIssue{Field: field, Code: code, Message: fmt.Sprintf(format, args...)})
}

func (v *validator) err() error {
	if len(v.issues) == 0 {
		return nil
	}
	return &InvalidError{Issues: v.issues}
}

// text trims raw and rejects invalid UTF-8, NUL bytes, and overlong values.
func (v *validator) text(field, raw string, maxLen int) string {
	s := strings.TrimSpace(raw)
	switch {
	case !utf8.ValidString(s) || strings.ContainsRune(s, 0):
		v.add(field, "INVALID_TEXT", "%s contains invalid characters", field)
	case utf8.RuneCountInString(s) > maxLen:
		v.add(field, "VALIDATION_ERROR", "%s exceeds %d characters", field, maxLen)
	}
	return s
}

func (v *validator) required(field, raw string, maxLen int) string {
	s := v.text(field, raw, maxLen)
	if s == "" {
		v.add(field, "MISSING_REQUIRED_FIELD", "%s is required", field)
	}
	return s
}

// location validates the required region/province pair and returns the canonical region and province.
func (v *validator) location(region, province string) (string, string) {
	before := len(v.issues)
	r := v.required("region", region, MaxLabelLen)
	p := v.required("province", province, MaxLabelLen)
	if len(v.issues) > before {
		return r, p
	}
	prov, issue := locations.Validate(r, p)
	if issue != nil {
		v.add(issue.Field, issue.Code, "%s", issue.Message)
		return r, p
	}
	return prov.Region, prov.Name
}

func (v *validator) optText(field string, raw *string, maxLen int) *string {
	if raw == nil {
		return nil
	}
	s := v.text(field, *raw, maxLen)
	if s == "" {
		return nil
	}
	return &s
}

func (v *validator) optEnum(field string, raw *string, allowed []string) *string {
	if raw == nil {
		return nil
	}
	s := strings.ToLower(v.text(field, *raw, MaxLabelLen))
	if s == "" {
		return nil
	}
	if !slices.Contains(allowed, s) {
		v.add(field, "INVALID_ENUM", "invalid %s %q", field, s)
		return nil
	}
	return &s
}

func (v *validator) optDate(field string, raw *string) *time.Time {
	if raw == nil || strings.TrimSpace(*raw) == "" {
		return nil
	}
	d, err := platform.ParseCalendarDate(dateLayout, strings.TrimSpace(*raw), time.UTC)
	if err != nil {
		v.add(field, "INVALID_DATE", "%s must match YYYY-MM-DD", field)
		return nil
	}
	return &d
}

func (v *validator) sampleID(raw string) string {
	id := v.text("sample_id", raw, MaxSampleIDLen)
	if strings.HasPrefix(strings.ToUpper(id), reservedIDPrefix) {
		v.add("sample_id", "RESERVED_SAMPLE_ID", "%s prefix is reserved for test samples", reservedIDPrefix)
	}
	return id
}

// AcceptableText reports whether raw is already the text a sample write would keep.
func AcceptableText(raw string, maxLen int) bool {
	if raw != strings.TrimSpace(raw) || !utf8.ValidString(raw) || strings.ContainsRune(raw, 0) {
		return false
	}
	return utf8.RuneCountInString(raw) <= maxLen
}

// AcceptableSampleID reports whether id can be stored and opened again as it stands.
func AcceptableSampleID(id string) bool {
	return id != "" && AcceptableText(id, MaxSampleIDLen) && !strings.HasPrefix(strings.ToUpper(id), reservedIDPrefix)
}

// results validates toxin cells with the import rules and returns them in catalog order.
func (v *validator) results(in map[string]ToxinInput) []ToxinResultInput {
	seen := make(map[string]struct{}, len(in))
	var out []ToxinResultInput
	for _, key := range slices.Sorted(maps.Keys(in)) {
		field := "mycotoxin_results." + key
		code, ok := ResolveToxinCode(key)
		if !ok || code == "UNKNOWN" {
			v.add(field, "INVALID_TOXIN_CODE", "unknown toxin %q", key)
			continue
		}
		if _, dup := seen[code]; dup {
			v.add(field, "DUPLICATE_TOXIN", "toxin %s appears more than once", code)
			continue
		}
		seen[code] = struct{}{}
		cell, err := ParseToxinCell(string(in[key]))
		if err != nil {
			v.add(field, "INVALID_TOXIN_VALUE", "invalid %s concentration %q", code, string(in[key]))
			continue
		}
		out = append(out, ToxinResultInput{Code: code, Value: cell.Value, IsBelowLOD: cell.IsBelowLOD})
	}
	order := OrderToxinCodes(codesOf(out))
	slices.SortFunc(out, func(a, b ToxinResultInput) int { return slices.Index(order, a.Code) - slices.Index(order, b.Code) })
	return out
}

// removals resolves the toxins to delete. UNKNOWN is allowed, unlike in results: an import can store it and only this removes it.
func (v *validator) removals(in []string, results []ToxinResultInput) []string {
	taken := codesOf(results)
	var out []string
	for _, name := range in {
		field := "remove_mycotoxin_results." + name
		code, ok := ResolveToxinCode(name)
		if !ok {
			v.add(field, "INVALID_TOXIN_CODE", "unknown toxin %q", name)
			continue
		}
		if slices.Contains(taken, code) {
			v.add(field, "DUPLICATE_TOXIN", "toxin %s appears more than once", code)
			continue
		}
		taken = append(taken, code)
		out = append(out, code)
	}
	return out
}

func codesOf(rs []ToxinResultInput) []string {
	codes := make([]string, len(rs))
	for i, r := range rs {
		codes[i] = r.Code
	}
	return codes
}

// Normalize validates a create request into a CreateInput; now supplies the year for generated IDs.
func (r CreateRequest) Normalize(now time.Time) (CreateInput, error) {
	v := &validator{}
	in := CreateInput{}
	if strings.TrimSpace(r.SampleID) != "" {
		in.SampleID = v.sampleID(r.SampleID)
	}
	f := SampleFields{Status: statusPending}
	f.FoodFeedType = v.optEnum("food_feed_type", r.FoodFeedType, ValidFoodFeed)
	f.SubType = v.required("sub_type", r.SubType, MaxLabelLen)
	f.Region, f.Province = v.location(r.Region, r.Province)
	f.District = v.text("district", r.District, MaxLabelLen)
	f.CollectionDate = v.optDate("collection_date", r.CollectionDate)
	f.Purpose = v.optEnum("purpose", r.Purpose, ValidPurpose)
	f.SampleType = v.optEnum("sample_type", r.SampleType, ValidSampleType)
	f.ProcessingType = v.optEnum("processing_type", r.ProcessingType, ValidProcessing)
	f.CollectedBy = v.optText("collected_by", r.CollectedBy, MaxCollectedByLen)
	f.AdditionalInfo = v.optText("additional_info", r.AdditionalInfo, MaxAdditionalLen)
	f.ScreeningResult = v.optEnum("screening_result", r.ScreeningResult, ValidScreening)
	in.Results = v.results(r.MycotoxinResults)
	f.Status = DeriveStatus(f.Status, len(in.Results) > 0 || f.ScreeningResult != nil)
	in.Fields = f
	if err := v.err(); err != nil {
		return CreateInput{}, err
	}
	in.IDPrefix = idPrefix(f.SubType, f.CollectionDate, now)
	return in, nil
}

// Normalize validates a patch request into a SamplePatch.
func (r PatchRequest) Normalize() (SamplePatch, error) {
	v := &validator{}
	p := SamplePatch{ExpectedUpdatedAt: r.UpdatedAt}
	p.FoodFeedType = optEnumField(v, "food_feed_type", r.FoodFeedType, ValidFoodFeed)
	p.SubType = requiredField(v, "sub_type", r.SubType, MaxLabelLen)
	p.Region, p.Province = locationFields(v, r.Region, r.Province)
	p.District = districtField(v, r.District)
	p.CollectionDate = dateField(v, "collection_date", r.CollectionDate)
	p.Purpose = optEnumField(v, "purpose", r.Purpose, ValidPurpose)
	p.SampleType = optEnumField(v, "sample_type", r.SampleType, ValidSampleType)
	p.ProcessingType = optEnumField(v, "processing_type", r.ProcessingType, ValidProcessing)
	p.CollectedBy = optTextField(v, "collected_by", r.CollectedBy, MaxCollectedByLen)
	p.AdditionalInfo = optTextField(v, "additional_info", r.AdditionalInfo, MaxAdditionalLen)
	p.ScreeningResult = optEnumField(v, "screening_result", r.ScreeningResult, ValidScreening)
	p.Flagged = r.Flagged
	p.Results = v.results(r.MycotoxinResults)
	p.Removed = v.removals(r.RemoveMycotoxinResults, p.Results)
	if err := v.err(); err != nil {
		return SamplePatch{}, err
	}
	if p.Empty() {
		return SamplePatch{}, &InvalidError{Issues: []FieldIssue{{Field: "body", Code: "NO_UPDATABLE_FIELDS", Message: "send at least one field or mycotoxin result to update"}}}
	}
	return p, nil
}

func optEnumField(v *validator, field string, f Field[string], allowed []string) Field[string] {
	return Field[string]{Set: f.Set, Value: v.optEnum(field, f.Value, allowed)}
}

func optTextField(v *validator, field string, f Field[string], maxLen int) Field[string] {
	return Field[string]{Set: f.Set, Value: v.optText(field, f.Value, maxLen)}
}

func requiredField(v *validator, field string, f Field[string], maxLen int) Field[string] {
	if !f.Set {
		return f
	}
	if f.Value == nil {
		v.add(field, "MISSING_REQUIRED_FIELD", "%s cannot be null", field)
		return f
	}
	s := v.required(field, *f.Value, maxLen)
	return Field[string]{Set: true, Value: &s}
}

// locationFields validates the optional region/province pair of a patch. Province alone also sets the
// region; region alone is rejected because it could silently contradict the stored province.
func locationFields(v *validator, region, province Field[string]) (Field[string], Field[string]) {
	before := len(v.issues)
	region = requiredField(v, "region", region, MaxLabelLen)
	province = requiredField(v, "province", province, MaxLabelLen)
	if len(v.issues) > before {
		return region, province
	}
	if !province.Set {
		if region.Set {
			v.add("region", locations.CodeRegionMismatch, "region cannot change alone: send province with region")
		}
		return region, province
	}
	given := ""
	if region.Set {
		given = *region.Value
	}
	p, issue := locations.Validate(given, *province.Value)
	if issue != nil {
		v.add(issue.Field, issue.Code, "%s", issue.Message)
		return region, province
	}
	return Field[string]{Set: true, Value: &p.Region}, Field[string]{Set: true, Value: &p.Name}
}

func districtField(v *validator, f Field[string]) Field[string] {
	if !f.Set {
		return f
	}
	s := ""
	if f.Value != nil {
		s = v.text("district", *f.Value, MaxLabelLen)
	}
	return Field[string]{Set: true, Value: &s}
}

func dateField(v *validator, field string, f Field[string]) Field[time.Time] {
	return Field[time.Time]{Set: f.Set, Value: v.optDate(field, f.Value)}
}

// idPrefix builds the generated-ID namespace "<SUB>-<YEAR>-" from the sub_type letters and the collection (or current) year.
func idPrefix(subType string, collected *time.Time, now time.Time) string {
	letters := make([]byte, 0, 3)
	for i := 0; i < len(subType) && len(letters) < 3; i++ {
		c := subType[i]
		if c >= 'a' && c <= 'z' {
			c -= 'a' - 'A'
		}
		if c >= 'A' && c <= 'Z' {
			letters = append(letters, c)
		}
	}
	pfx := fallbackIDPrefix
	if len(letters) >= 2 {
		pfx = string(letters)
	}
	year := platform.Today(now).Year()
	if collected != nil {
		year = collected.Year()
	}
	return fmt.Sprintf("%s-%d-", pfx, year)
}

// ---------------------------------------------------------------------------
// Audit diff
// ---------------------------------------------------------------------------

const maxAuditValueRunes = 200

// fieldMap flattens fields into comparable audit values (nil for unset).
func fieldMap(f SampleFields) map[string]any {
	str := func(p *string) any {
		if p == nil {
			return nil
		}
		return *p
	}
	var date any
	if f.CollectionDate != nil {
		date = f.CollectionDate.Format(dateLayout)
	}
	return map[string]any{
		"food_feed_type": str(f.FoodFeedType), "sub_type": f.SubType, "region": f.Region, "province": f.Province,
		"district": f.District, "collection_date": date, "purpose": str(f.Purpose), "sample_type": str(f.SampleType),
		"processing_type": str(f.ProcessingType), "screening_result": str(f.ScreeningResult),
		"collected_by": str(f.CollectedBy), "additional_info": str(f.AdditionalInfo), "status": f.Status,
	}
}

func truncateAudit(s string) string {
	if utf8.RuneCountInString(s) <= maxAuditValueRunes {
		return s
	}
	return string([]rune(s)[:maxAuditValueRunes]) + "…"
}

// diffMaps returns {key: {from, to}} for every key whose value differs; a nil map means "absent".
// The old value is the last copy, so it stays whole; the new one is stored in the sample, so long text is shortened.
func diffMaps(before, after map[string]any) map[string]map[string]any {
	out := map[string]map[string]any{}
	for k, to := range after {
		from := before[k]
		if from == to {
			continue
		}
		if text, ok := to.(string); ok {
			to = truncateAudit(text)
		}
		out[k] = map[string]any{"from": from, "to": to}
	}
	for k, from := range before {
		if _, ok := after[k]; !ok && from != nil {
			out[k] = map[string]any{"from": from, "to": nil}
		}
	}
	return out
}
