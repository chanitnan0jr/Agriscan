package samples

import (
	"cmp"
	"fmt"
	"net/url"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/agriscan-pro/agriscan/backend/internal/platform"
	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
)

var (
	sortClauses = map[string]string{
		"":                     "s.received_at DESC, s.id DESC",
		"received_at_desc":     "s.received_at DESC, s.id DESC",
		"received_at_asc":      "s.received_at ASC, s.id ASC",
		"collection_date_desc": "s.collection_date DESC NULLS LAST, s.id DESC",
		"collection_date_asc":  "s.collection_date ASC NULLS LAST, s.id ASC",
		"sample_id_asc":        "s.sample_id ASC",
		"sample_id_desc":       "s.sample_id DESC",
		"region_asc":           "s.region ASC, s.id ASC",
		"region_desc":          "s.region DESC, s.id DESC",
		"province_asc":         "s.province ASC, s.id ASC",
		"province_desc":        "s.province DESC, s.id DESC",
		"district_asc":         "s.district ASC, s.id ASC",
		"district_desc":        "s.district DESC, s.id DESC",
		"food_feed_type_asc":   "s.food_feed_type ASC NULLS LAST, s.id ASC",
		"food_feed_type_desc":  "s.food_feed_type DESC NULLS LAST, s.id DESC",
		"status_asc":           "s.status ASC, s.id ASC",
		"status_desc":          "s.status DESC, s.id DESC",
	}

	multiValueKeys = [...]string{"region", "province", "sub_type", "sample_type"}
)

// DefaultMaxFilterValues is the per-field cap on repeated region/province/sub_type values
// applied when the injected limit is not positive.
const DefaultMaxFilterValues = 20

// QueryFilter holds shared filter, date-range, and sort criteria for sample queries and exports.
type QueryFilter struct {
	Scope        rbac.ScopeFilter `json:"-"`
	Search       string           `json:"search,omitempty"`
	Region       []string         `json:"region,omitempty"`
	Province     []string         `json:"province,omitempty"`
	SubType      []string         `json:"sub_type,omitempty"`
	SampleType   []string         `json:"sample_type,omitempty"`
	FoodFeedType string           `json:"food_feed_type,omitempty"`
	Status       string           `json:"status,omitempty"`
	From         *time.Time       `json:"-"`
	To           *time.Time       `json:"-"`
	Sort         string           `json:"sort,omitempty"`
	// RecordedBy is "me" when the caller asks for samples they recorded; the account id never comes from the query.
	RecordedBy string `json:"recorded_by,omitempty"`
	// RecordedByID is the session actor, filled by NormalizeAndValidate when RecordedBy is "me".
	RecordedByID int64 `json:"-"`
}

// ParseQueryFilter extracts shared sample filter parameters and YYYY-MM-DD bounds from q.
// region, province, sub_type and sample_type may repeat; each is trimmed, deduplicated (first-seen order),
// stripped of blanks and UTF-8 validated. The per-field count limit for region/province/sub_type is a
// business rule: see ValidateFilterLimits.
func ParseQueryFilter(q url.Values, sf rbac.ScopeFilter) (QueryFilter, error) {
	var multi [len(multiValueKeys)][]string
	for i, key := range multiValueKeys {
		vals, err := parseMultiValue(q[key], key)
		if err != nil {
			return QueryFilter{}, err
		}
		multi[i] = vals
	}
	from, err := parseOptionalDate(q, "from")
	if err != nil {
		return QueryFilter{}, err
	}
	to, err := parseOptionalDate(q, "to")
	if err != nil {
		return QueryFilter{}, err
	}
	recordedBy, err := parseRecordedBy(q)
	if err != nil {
		return QueryFilter{}, err
	}
	return QueryFilter{
		Scope:        sf,
		Search:       q.Get("search"),
		Region:       multi[0],
		Province:     multi[1],
		SubType:      multi[2],
		SampleType:   multi[3],
		FoodFeedType: q.Get("food_feed_type"),
		Status:       q.Get("status"),
		From:         from,
		To:           to,
		Sort:         q.Get("sort"),
		RecordedBy:   recordedBy,
	}, nil
}

func parseRecordedBy(q url.Values) (string, error) {
	vals := q["recorded_by"]
	if len(vals) == 0 {
		return "", nil
	}
	if len(vals) != 1 {
		return "", fmt.Errorf("%w: invalid recorded_by", ErrValidation)
	}
	if !utf8.ValidString(vals[0]) {
		return "", fmt.Errorf("%w: recorded_by must be valid UTF-8", ErrValidation)
	}
	return strings.TrimSpace(vals[0]), nil
}

func parseMultiValue(raw []string, key string) ([]string, error) {
	for _, v := range raw {
		if !utf8.ValidString(v) {
			return nil, fmt.Errorf("%w: %s must be valid UTF-8", ErrValidation, key)
		}
	}
	return normalizeValues(raw), nil
}

// ValidateFilterLimits rejects filters whose region, province or sub_type carry more than maxValues
// distinct values (DefaultMaxFilterValues when maxValues <= 0).
func ValidateFilterLimits(f QueryFilter, maxValues int) error {
	if maxValues <= 0 {
		maxValues = DefaultMaxFilterValues
	}
	for i, vals := range [...][]string{f.Region, f.Province, f.SubType} {
		if n := len(normalizeValues(vals)); n > maxValues {
			return fmt.Errorf("%w: %s accepts at most %d values", ErrValidation, multiValueKeys[i], maxValues)
		}
	}
	return nil
}

// normalizeValues trims, drops blanks and deduplicates while keeping first-seen order; empty results are nil.
func normalizeValues(in []string) []string {
	var out []string
	for _, v := range in {
		v = strings.TrimSpace(v)
		if v == "" || slices.Contains(out, v) {
			continue
		}
		out = append(out, v)
	}
	return out
}

func parseOptionalDate(q url.Values, key string) (*time.Time, error) {
	raw := strings.TrimSpace(q.Get(key))
	if raw == "" {
		return nil, nil
	}
	d, err := platform.ParseCalendarDate(time.DateOnly, raw, time.UTC)
	if err != nil {
		return nil, fmt.Errorf("%w: %s must use YYYY-MM-DD format", ErrValidation, key)
	}
	return &d, nil
}

// NormalizeAndValidate trims string filter fields and enforces enum, sort, and date-range rules.
func (f *QueryFilter) NormalizeAndValidate() error {
	f.Search = strings.TrimSpace(f.Search)
	f.Region = normalizeValues(f.Region)
	f.Province = normalizeValues(f.Province)
	f.SubType = normalizeValues(f.SubType)
	f.SampleType = normalizeValues(f.SampleType)
	f.FoodFeedType = strings.TrimSpace(f.FoodFeedType)
	f.Status = strings.TrimSpace(f.Status)
	f.Sort = strings.TrimSpace(f.Sort)
	f.RecordedBy = strings.TrimSpace(f.RecordedBy)
	f.RecordedByID = 0

	for _, v := range f.SampleType {
		if !slices.Contains(ValidSampleType, v) {
			return fmt.Errorf("%w: invalid sample_type", ErrValidation)
		}
	}
	switch f.FoodFeedType {
	case "", "food", "feed":
	default:
		return fmt.Errorf("%w: invalid food_feed_type", ErrValidation)
	}
	switch f.Status {
	case "", "pending", "in_progress", "completed", "flagged", "in_analysis":
	default:
		return fmt.Errorf("%w: invalid status", ErrValidation)
	}
	if _, ok := sortClauses[f.Sort]; !ok {
		return fmt.Errorf("%w: invalid sort", ErrValidation)
	}
	if f.From != nil && f.To != nil && f.From.After(*f.To) {
		return fmt.Errorf("%w: from date must not exceed to date", ErrValidation)
	}
	switch f.RecordedBy {
	case "":
	case "me":
		if f.Scope.ActorID <= 0 {
			return fmt.Errorf("%w: invalid recorded_by", ErrValidation)
		}
		f.RecordedByID = f.Scope.ActorID
	default:
		return fmt.Errorf("%w: invalid recorded_by", ErrValidation)
	}
	return nil
}

// OrderBySQL returns the SQL ORDER BY expression for sort using table alias "s".
func OrderBySQL(sort string) string {
	return cmp.Or(sortClauses[strings.TrimSpace(sort)], sortClauses[""])
}

// statusClause filters s.status and appends its argument to args; it is "" when no status is asked for.
func statusClause(status string, args *[]any) string {
	if status == "in_analysis" {
		return "s.status IN ('pending', 'in_progress')"
	}
	v := strings.TrimSpace(status)
	if v == "" {
		return ""
	}
	*args = append(*args, v)
	return fmt.Sprintf("s.status = $%d", len(*args))
}

// BuildWhere compiles a parameterized SQL WHERE clause against table alias "s".
// It returns ok=false (fail-closed) when Scope is unauthorized or missing an ActorID.
func BuildWhere(f QueryFilter, sampleIDs []string) (string, []any, bool) {
	clauses := make([]string, 0, 10)
	args := make([]any, 0, 11)

	switch f.Scope.Scope {
	case rbac.ScopeOwnSamples:
		if f.Scope.ActorID <= 0 {
			return "", nil, false
		}
		args = append(args, f.Scope.ActorID)
		clauses = append(clauses, fmt.Sprintf("s.recorded_by_id = $%d", len(args)))
	case rbac.ScopeLabAllSamples:
		clauses = append(clauses, "TRUE")
	default:
		return "", nil, false
	}

	if f.RecordedByID > 0 {
		args = append(args, f.RecordedByID)
		clauses = append(clauses, fmt.Sprintf("s.recorded_by_id = $%d", len(args)))
	} else if f.RecordedBy != "" {
		return "", nil, false
	}

	if len(sampleIDs) > 0 {
		args = append(args, sampleIDs)
		clauses = append(clauses, fmt.Sprintf("s.sample_id = ANY($%d)", len(args)))
	}

	if v := strings.TrimSpace(f.Search); v != "" {
		args = append(args, platform.ContainsPattern(v))
		pos := len(args)
		clauses = append(clauses, fmt.Sprintf(`(s.sample_id ILIKE $%d ESCAPE '\' OR s.sub_type ILIKE $%d ESCAPE '\' OR s.province ILIKE $%d ESCAPE '\')`, pos, pos, pos))
	}

	for _, flt := range [...]struct {
		col  string
		vals []string
	}{
		{"s.region", normalizeValues(f.Region)},
		{"s.province", normalizeValues(f.Province)},
		{"s.sub_type", normalizeValues(f.SubType)},
		{"s.sample_type", normalizeValues(f.SampleType)},
	} {
		if len(flt.vals) > 0 {
			args = append(args, flt.vals)
			clauses = append(clauses, fmt.Sprintf("%s = ANY($%d::text[])", flt.col, len(args)))
		}
	}
	if v := strings.TrimSpace(f.FoodFeedType); v != "" {
		args = append(args, v)
		clauses = append(clauses, fmt.Sprintf("s.food_feed_type = $%d", len(args)))
	}
	if clause := statusClause(f.Status, &args); clause != "" {
		clauses = append(clauses, clause)
	}

	if f.From != nil {
		args = append(args, *f.From)
		clauses = append(clauses, fmt.Sprintf("s.collection_date >= $%d", len(args)))
	}
	if f.To != nil {
		args = append(args, *f.To)
		clauses = append(clauses, fmt.Sprintf("s.collection_date <= $%d", len(args)))
	}

	return strings.Join(clauses, " AND "), args, true
}
