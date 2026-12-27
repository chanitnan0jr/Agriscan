package samples

import (
	"errors"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
)

func TestQueryFilterAndSQLBuilders(t *testing.T) {
	t.Parallel()

	sf := rbac.ScopeFilter{ActorID: 7, Scope: rbac.ScopeOwnSamples}

	t.Run("ParseQueryFilter parses valid query and rejects malformed dates", func(t *testing.T) {
		t.Parallel()
		q := url.Values{
			"search":         {"  LAB  "},
			"region":         {" Central "},
			"province":       {" Bangkok "},
			"sub_type":       {" Rice "},
			"food_feed_type": {" food "},
			"status":         {" completed "},
			"sort":           {" sample_id_asc "},
			"from":           {" 2026-05-01 "},
			"to":             {"2026-05-31"},
		}
		got, err := ParseQueryFilter(q, sf)
		if err != nil || got.Scope != sf || got.Search != "  LAB  " ||
			got.From == nil || !got.From.Equal(time.Date(2026, 5, 1, 0, 0, 0, 0, time.UTC)) ||
			got.To == nil || !got.To.Equal(time.Date(2026, 5, 31, 0, 0, 0, 0, time.UTC)) {
			t.Fatalf("ParseQueryFilter unexpected: got=%+v err=%v", got, err)
		}

		for _, bad := range []url.Values{{"from": {"2026/05/01"}}, {"to": {"not-a-date"}}} {
			if _, err := ParseQueryFilter(bad, sf); !errors.Is(err, ErrValidation) {
				t.Errorf("ParseQueryFilter(%v) expected ErrValidation, got %v", bad, err)
			}
		}
	})

	t.Run("NormalizeAndValidate trims all fields and enforces domain bounds", func(t *testing.T) {
		t.Parallel()
		day := time.Date(2026, 5, 10, 0, 0, 0, 0, time.UTC)
		f := QueryFilter{
			Search: " q ", Region: []string{" r ", "r", " "}, Province: []string{" p "}, SubType: []string{" s "},
			FoodFeedType: " food ", Status: " flagged ", Sort: " sample_id_desc ",
			From: &day, To: &day,
		}
		if err := f.NormalizeAndValidate(); err != nil {
			t.Fatalf("valid boundary NormalizeAndValidate failed: %v", err)
		}
		if f.Search != "q" || !slices.Equal(f.Region, []string{"r"}) || !slices.Equal(f.Province, []string{"p"}) || !slices.Equal(f.SubType, []string{"s"}) ||
			f.FoodFeedType != "food" || f.Status != "flagged" || f.Sort != "sample_id_desc" {
			t.Fatalf("fields not trimmed: %+v", f)
		}

		later := day.Add(24 * time.Hour)
		for _, tc := range []struct {
			name string
			mod  QueryFilter
			want string
		}{
			{"food_feed_type", QueryFilter{FoodFeedType: "drink"}, "food_feed_type"},
			{"status", QueryFilter{Status: "deleted"}, "status"},
			{"sort", QueryFilter{Sort: "invalid"}, "sort"},
			{"from > to", QueryFilter{From: &later, To: &day}, "from date"},
		} {
			err := tc.mod.NormalizeAndValidate()
			if !errors.Is(err, ErrValidation) || !strings.Contains(err.Error(), tc.want) {
				t.Errorf("%s: got %v, want ErrValidation (%q)", tc.name, err, tc.want)
			}
		}
	})

	t.Run("column sorts validate and map to exact ORDER BY clauses", func(t *testing.T) {
		t.Parallel()
		want := map[string]string{
			"region_asc":          "s.region ASC, s.id ASC",
			"region_desc":         "s.region DESC, s.id DESC",
			"province_asc":        "s.province ASC, s.id ASC",
			"province_desc":       "s.province DESC, s.id DESC",
			"district_asc":        "s.district ASC, s.id ASC",
			"district_desc":       "s.district DESC, s.id DESC",
			"food_feed_type_asc":  "s.food_feed_type ASC NULLS LAST, s.id ASC",
			"food_feed_type_desc": "s.food_feed_type DESC NULLS LAST, s.id DESC",
			"status_asc":          "s.status ASC, s.id ASC",
			"status_desc":         "s.status DESC, s.id DESC",
		}
		for key, clause := range want {
			f := QueryFilter{Sort: key}
			if err := f.NormalizeAndValidate(); err != nil {
				t.Errorf("sort %q should validate: %v", key, err)
			}
			if got := OrderBySQL(key); got != clause {
				t.Errorf("OrderBySQL(%q) = %q, want %q", key, got, clause)
			}
		}
		bad := QueryFilter{Sort: "region_sideways"}
		if err := bad.NormalizeAndValidate(); !errors.Is(err, ErrValidation) {
			t.Fatalf("unknown sort err = %v, want ErrValidation", err)
		}
	})

	t.Run("OrderBySQL and BuildWhere compile scoped parameterized SQL", func(t *testing.T) {
		t.Parallel()
		for sortKey, wantExpr := range sortClauses {
			if got := OrderBySQL(" " + sortKey + " "); got != wantExpr {
				t.Errorf("OrderBySQL(%q) = %q, want %q", sortKey, got, wantExpr)
			}
		}
		if got := OrderBySQL("unknown"); got != sortClauses[""] {
			t.Fatalf("OrderBySQL(unknown) = %q, want default", got)
		}

		for _, denied := range []QueryFilter{
			{Scope: rbac.ScopeFilter{ActorID: 0, Scope: rbac.ScopeOwnSamples}},
			{Scope: rbac.ScopeFilter{ActorID: 1, Scope: rbac.ScopePublic}},
		} {
			if _, _, ok := BuildWhere(denied, nil); ok {
				t.Fatalf("expected fail-closed ok=false for %+v", denied)
			}
		}

		from := time.Date(2026, 5, 1, 0, 0, 0, 0, time.UTC)
		to := time.Date(2026, 5, 31, 0, 0, 0, 0, time.UTC)
		where, args, ok := BuildWhere(QueryFilter{
			Scope:        sf,
			Search:       `a%b_c\d`,
			Region:       []string{"Central"},
			Province:     []string{"Bangkok"},
			SubType:      []string{"Rice"},
			SampleType:   []string{"field"},
			FoodFeedType: "food",
			Status:       "completed",
			From:         &from,
			To:           &to,
		}, []string{"S1", "S2"})
		if !ok || len(args) != 11 || !strings.Contains(where, "s.sample_type = ANY($7") || !slices.Equal(args[6].([]string), []string{"field"}) || !strings.Contains(where, "s.recorded_by_id = $1") ||
			!strings.Contains(where, "s.sample_id = ANY($2)") || !strings.Contains(where, "ESCAPE '\\'") ||
			args[2] != `%a\%b\_c\\d%` || !slices.Equal(args[1].([]string), []string{"S1", "S2"}) {
			t.Fatalf("BuildWhere own unexpected: ok=%v where=%q args=%#v", ok, where, args)
		}

		labWhere, labArgs, labOK := BuildWhere(QueryFilter{Scope: rbac.ScopeFilter{Scope: rbac.ScopeLabAllSamples}}, nil)
		if !labOK || labWhere != "TRUE" || len(labArgs) != 0 {
			t.Fatalf("BuildWhere lab unexpected: ok=%v where=%q args=%v", labOK, labWhere, labArgs)
		}
	})
}

func TestQueryFilterCalendarYears(t *testing.T) {
	t.Parallel()
	scope := rbac.ScopeFilter{ActorID: 7, Scope: rbac.ScopeOwnSamples}
	for _, key := range []string{"from", "to"} {
		for _, raw := range []string{"2026-02-30", "0000-01-01"} {
			_, err := ParseQueryFilter(url.Values{key: {raw}}, scope)
			if !errors.Is(err, ErrValidation) || err.Error() != "invalid query parameter: "+key+" must use YYYY-MM-DD format" {
				t.Errorf("%s=%s: got %v, want date validation error", key, raw, err)
			}
		}
	}
	got, err := ParseQueryFilter(url.Values{"from": {"0001-01-01"}, "to": {"0001-01-01"}}, scope)
	want := time.Date(1, 1, 1, 0, 0, 0, 0, time.UTC)
	if err != nil || got.From == nil || *got.From != want || got.To == nil || *got.To != want {
		t.Fatalf("from=%v to=%v err=%v, want both dates to be %v", got.From, got.To, err, want)
	}
}

func TestInAnalysisFilter(t *testing.T) {
	t.Parallel()
	filter := QueryFilter{Status: " in_analysis ", Scope: rbac.ScopeFilter{Scope: rbac.ScopeOwnSamples, ActorID: 7}}
	if err := filter.NormalizeAndValidate(); err != nil {
		t.Fatal(err)
	}
	where, args, ok := BuildWhere(filter, nil)
	if !ok || where != "s.recorded_by_id = $1 AND s.status IN ('pending', 'in_progress')" || !slices.Equal(args, []any{int64(7)}) {
		t.Fatalf("analysis where=%q args=%v authorized=%v", where, args, ok)
	}
}

func TestParseQueryFilterMultiValue(t *testing.T) {
	t.Parallel()
	sf := rbac.ScopeFilter{ActorID: 7, Scope: rbac.ScopeOwnSamples}

	q := url.Values{
		"region":   {" Central ", "Northern", "", "  ", "Central", "Northern "},
		"province": {"Bangkok", "Bangkok"},
		"sub_type": {"", " "},
	}
	got, err := ParseQueryFilter(q, sf)
	if err != nil || !slices.Equal(got.Region, []string{"Central", "Northern"}) ||
		!slices.Equal(got.Province, []string{"Bangkok"}) || got.SubType != nil {
		t.Fatalf("dedupe/trim/blank-drop got %+v err=%v", got, err)
	}

	for _, key := range []string{"region", "province", "sub_type"} {
		_, err := ParseQueryFilter(url.Values{key: {"ok", "bad\xff"}}, sf)
		if !errors.Is(err, ErrValidation) || !strings.Contains(err.Error(), key+" must be valid UTF-8") {
			t.Errorf("%s invalid UTF-8 got %v", key, err)
		}
	}
	// Parsing itself applies no count limit.
	if got, err := ParseQueryFilter(url.Values{"region": {"A", "B", "C", "D"}}, sf); err != nil || len(got.Region) != 4 {
		t.Fatalf("parse must not limit counts: %+v %v", got, err)
	}
}

func TestQueryFilterSampleType(t *testing.T) {
	t.Parallel()
	sf := rbac.ScopeFilter{ActorID: 7, Scope: rbac.ScopeOwnSamples}

	got, err := ParseQueryFilter(url.Values{"sample_type": {" field ", "market", "", "field", "  ", "export"}}, sf)
	if err != nil || !slices.Equal(got.SampleType, []string{"field", "market", "export"}) {
		t.Fatalf("ParseQueryFilter sample_type got %+v err=%v", got.SampleType, err)
	}
	if _, err := ParseQueryFilter(url.Values{"sample_type": {"field", "bad\xff"}}, sf); !errors.Is(err, ErrValidation) ||
		!strings.Contains(err.Error(), "sample_type must be valid UTF-8") {
		t.Fatalf("sample_type invalid UTF-8 err = %v", err)
	}

	f := QueryFilter{SampleType: []string{" field ", "field", "", " market "}}
	if err := f.NormalizeAndValidate(); err != nil || !slices.Equal(f.SampleType, []string{"field", "market"}) {
		t.Fatalf("NormalizeAndValidate sample_type got %+v err=%v", f.SampleType, err)
	}
	for _, bad := range []string{"bogus", "FIELD", "field2"} {
		badFilter := QueryFilter{SampleType: []string{"field", bad}}
		err := badFilter.NormalizeAndValidate()
		if !errors.Is(err, ErrValidation) || !strings.Contains(err.Error(), "sample_type") {
			t.Errorf("sample_type %q err = %v, want ErrValidation for sample_type", bad, err)
		}
	}

	where, args, ok := BuildWhere(QueryFilter{
		Scope:      sf,
		SampleType: []string{"field", " market ", "field", ""},
	}, nil)
	want := "s.recorded_by_id = $1 AND s.sample_type = ANY($2::text[])"
	if !ok || where != want || len(args) != 2 || args[0] != int64(7) || !slices.Equal(args[1].([]string), []string{"field", "market"}) {
		t.Fatalf("BuildWhere sample_type where=%q args=%#v ok=%v", where, args, ok)
	}

	// sample_type has only four valid values and no count limit.
	if err := ValidateFilterLimits(QueryFilter{SampleType: []string{"field", "market", "storage", "export"}}, 1); err != nil {
		t.Fatalf("ValidateFilterLimits must not cap sample_type: %v", err)
	}
}

func TestValidateFilterLimits(t *testing.T) {
	t.Parallel()
	many := func(n int) []string {
		out := make([]string, n)
		for i := range out {
			out[i] = "v" + strconv.Itoa(i)
		}
		return out
	}
	// Duplicates and blanks never count toward the limit.
	if err := ValidateFilterLimits(QueryFilter{Region: []string{"A", "B", "A", "", "C"}}, 3); err != nil {
		t.Fatalf("3 distinct values at limit 3 must pass, got %v", err)
	}
	for _, key := range []string{"region", "province", "sub_type"} {
		f := QueryFilter{}
		switch key {
		case "region":
			f.Region = many(4)
		case "province":
			f.Province = many(4)
		default:
			f.SubType = many(4)
		}
		err := ValidateFilterLimits(f, 3)
		if !errors.Is(err, ErrValidation) || err.Error() != "invalid query parameter: "+key+" accepts at most 3 values" {
			t.Errorf("%s over limit got %v", key, err)
		}
	}
	// Non-positive limit falls back to DefaultMaxFilterValues.
	if err := ValidateFilterLimits(QueryFilter{Region: many(DefaultMaxFilterValues)}, 0); err != nil {
		t.Fatalf("default-limit boundary: %v", err)
	}
	if err := ValidateFilterLimits(QueryFilter{Region: many(DefaultMaxFilterValues + 1)}, -1); !errors.Is(err, ErrValidation) {
		t.Fatalf("default limit exceeded must fail, got %v", err)
	}
}

func TestRecordedByMeFilter(t *testing.T) {
	t.Parallel()
	sf := rbac.ScopeFilter{ActorID: 7, Scope: rbac.ScopeLabAllSamples}

	got, err := ParseQueryFilter(url.Values{"recorded_by": {" me "}}, sf)
	if err != nil || got.RecordedBy != "me" || got.RecordedByID != 0 {
		t.Fatalf("ParseQueryFilter recorded_by=me got %+v err=%v", got, err)
	}
	empty, err := ParseQueryFilter(url.Values{"recorded_by": {"  "}}, sf)
	if err != nil || empty.RecordedBy != "" {
		t.Fatalf("blank recorded_by got %+v err=%v", empty, err)
	}
	kept, err := ParseQueryFilter(url.Values{"recorded_by": {"7"}}, sf)
	if err != nil || kept.RecordedBy != "7" {
		t.Fatalf("ParseQueryFilter keeps the raw recorded_by for the service: %+v err=%v", kept, err)
	}
	for _, bad := range []url.Values{
		{"recorded_by": {"me", "me"}},
		{"recorded_by": {"me\xff"}},
	} {
		if _, err := ParseQueryFilter(bad, sf); !errors.Is(err, ErrValidation) || !strings.Contains(err.Error(), "recorded_by") {
			t.Errorf("ParseQueryFilter(%v) err=%v, want ErrValidation for recorded_by", bad, err)
		}
	}

	filter := QueryFilter{Scope: sf, RecordedBy: " me "}
	if err := filter.NormalizeAndValidate(); err != nil || filter.RecordedBy != "me" || filter.RecordedByID != 7 {
		t.Fatalf("NormalizeAndValidate recorded_by=me got %+v err=%v", filter, err)
	}
	unknown := QueryFilter{Scope: sf, RecordedBy: "7"}
	if err := unknown.NormalizeAndValidate(); !errors.Is(err, ErrValidation) {
		t.Fatalf("account id in recorded_by err=%v, want ErrValidation", err)
	}
	noActor := QueryFilter{Scope: rbac.ScopeFilter{Scope: rbac.ScopeLabAllSamples}, RecordedBy: "me"}
	if err := noActor.NormalizeAndValidate(); !errors.Is(err, ErrValidation) {
		t.Fatalf("recorded_by=me without actor err=%v, want ErrValidation", err)
	}

	where, args, ok := BuildWhere(QueryFilter{Scope: sf, RecordedBy: "me", RecordedByID: 7}, nil)
	if !ok || where != "TRUE AND s.recorded_by_id = $1" || !slices.Equal(args, []any{int64(7)}) {
		t.Fatalf("BuildWhere recorded_by=me where=%q args=%#v ok=%v", where, args, ok)
	}
	if _, _, ok := BuildWhere(QueryFilter{Scope: sf, RecordedBy: "me"}, nil); ok {
		t.Fatal("recorded_by=me without the session id must fail closed")
	}
}

func TestBuildWhereMultiValue(t *testing.T) {
	t.Parallel()
	sf := rbac.ScopeFilter{ActorID: 7, Scope: rbac.ScopeOwnSamples}
	where, args, ok := BuildWhere(QueryFilter{
		Scope:    sf,
		Region:   []string{" Central ", "Northern", "Central", ""},
		SubType:  []string{"Rice"},
		Province: nil,
	}, nil)
	want := "s.recorded_by_id = $1 AND s.region = ANY($2::text[]) AND s.sub_type = ANY($3::text[])"
	if !ok || where != want || len(args) != 3 || args[0] != int64(7) ||
		!slices.Equal(args[1].([]string), []string{"Central", "Northern"}) ||
		!slices.Equal(args[2].([]string), []string{"Rice"}) {
		t.Fatalf("BuildWhere multi where=%q args=%#v ok=%v", where, args, ok)
	}
}
