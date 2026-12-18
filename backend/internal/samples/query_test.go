package samples

import (
	"errors"
	"net/url"
	"slices"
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
			Search: " q ", Region: " r ", Province: " p ", SubType: " s ",
			FoodFeedType: " food ", Status: " flagged ", Sort: " sample_id_desc ",
			From: &day, To: &day,
		}
		if err := f.NormalizeAndValidate(); err != nil {
			t.Fatalf("valid boundary NormalizeAndValidate failed: %v", err)
		}
		if f.Search != "q" || f.Region != "r" || f.Province != "p" || f.SubType != "s" ||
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
			Region:       "Central",
			Province:     "Bangkok",
			SubType:      "Rice",
			FoodFeedType: "food",
			Status:       "completed",
			From:         &from,
			To:           &to,
		}, []string{"S1", "S2"})
		if !ok || len(args) != 10 || !strings.Contains(where, "s.recorded_by_id = $1") ||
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
