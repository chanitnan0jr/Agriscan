package samples

import (
	"cmp"
	"fmt"
	"net/url"
	"strings"
	"time"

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

	likeEscaper = strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)
)

// QueryFilter holds shared filter, date-range, and sort criteria for sample queries and exports.
type QueryFilter struct {
	Scope        rbac.ScopeFilter `json:"-"`
	Search       string           `json:"search,omitempty"`
	Region       string           `json:"region,omitempty"`
	Province     string           `json:"province,omitempty"`
	SubType      string           `json:"sub_type,omitempty"`
	FoodFeedType string           `json:"food_feed_type,omitempty"`
	Status       string           `json:"status,omitempty"`
	From         *time.Time       `json:"-"`
	To           *time.Time       `json:"-"`
	Sort         string           `json:"sort,omitempty"`
}

// ParseQueryFilter extracts shared sample filter parameters and YYYY-MM-DD bounds from q.
func ParseQueryFilter(q url.Values, sf rbac.ScopeFilter) (QueryFilter, error) {
	from, err := parseOptionalDate(q, "from")
	if err != nil {
		return QueryFilter{}, err
	}
	to, err := parseOptionalDate(q, "to")
	if err != nil {
		return QueryFilter{}, err
	}
	return QueryFilter{
		Scope:        sf,
		Search:       q.Get("search"),
		Region:       q.Get("region"),
		Province:     q.Get("province"),
		SubType:      q.Get("sub_type"),
		FoodFeedType: q.Get("food_feed_type"),
		Status:       q.Get("status"),
		From:         from,
		To:           to,
		Sort:         q.Get("sort"),
	}, nil
}

func parseOptionalDate(q url.Values, key string) (*time.Time, error) {
	raw := strings.TrimSpace(q.Get(key))
	if raw == "" {
		return nil, nil
	}
	d, err := time.Parse(time.DateOnly, raw)
	if err != nil {
		return nil, fmt.Errorf("%w: %s must use YYYY-MM-DD format", ErrValidation, key)
	}
	return &d, nil
}

// NormalizeAndValidate trims string filter fields and enforces enum, sort, and date-range rules.
func (f *QueryFilter) NormalizeAndValidate() error {
	f.Search = strings.TrimSpace(f.Search)
	f.Region = strings.TrimSpace(f.Region)
	f.Province = strings.TrimSpace(f.Province)
	f.SubType = strings.TrimSpace(f.SubType)
	f.FoodFeedType = strings.TrimSpace(f.FoodFeedType)
	f.Status = strings.TrimSpace(f.Status)
	f.Sort = strings.TrimSpace(f.Sort)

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
	return nil
}

// OrderBySQL returns the SQL ORDER BY expression for sort using table alias "s".
func OrderBySQL(sort string) string {
	return cmp.Or(sortClauses[strings.TrimSpace(sort)], sortClauses[""])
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

	if len(sampleIDs) > 0 {
		args = append(args, sampleIDs)
		clauses = append(clauses, fmt.Sprintf("s.sample_id = ANY($%d)", len(args)))
	}

	if v := strings.TrimSpace(f.Search); v != "" {
		args = append(args, "%"+likeEscaper.Replace(v)+"%")
		pos := len(args)
		clauses = append(clauses, fmt.Sprintf(`(s.sample_id ILIKE $%d ESCAPE '\' OR s.sub_type ILIKE $%d ESCAPE '\' OR s.province ILIKE $%d ESCAPE '\')`, pos, pos, pos))
	}

	for _, flt := range [][2]string{
		{"s.region", f.Region},
		{"s.province", f.Province},
		{"s.sub_type", f.SubType},
		{"s.food_feed_type", f.FoodFeedType},
	} {
		if v := strings.TrimSpace(flt[1]); v != "" {
			args = append(args, v)
			clauses = append(clauses, fmt.Sprintf("%s = $%d", flt[0], len(args)))
		}
	}
	if f.Status == "in_analysis" {
		clauses = append(clauses, "s.status IN ('pending', 'in_progress')")
	} else if v := strings.TrimSpace(f.Status); v != "" {
		args = append(args, v)
		clauses = append(clauses, fmt.Sprintf("s.status = $%d", len(args)))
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
