package samples

import (
	"context"
	"errors"
	"math"
	"strings"
	"testing"
	"time"

	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
)

type stubStore struct {
	listFn    func(ctx context.Context, f ListFilter) ([]SampleSummary, int64, StatusCounts, error)
	getFn     func(ctx context.Context, sampleID string) (SampleDetail, error)
	optionsFn func(ctx context.Context, scope rbac.ScopeFilter) (FilterOptions, error)
}

func (s *stubStore) ListFilterOptions(ctx context.Context, scope rbac.ScopeFilter) (FilterOptions, error) {
	return s.optionsFn(ctx, scope)
}

func (s *stubStore) List(ctx context.Context, f ListFilter) ([]SampleSummary, int64, StatusCounts, error) {
	return s.listFn(ctx, f)
}

func (s *stubStore) GetBySampleID(ctx context.Context, sampleID string) (SampleDetail, error) {
	return s.getFn(ctx, sampleID)
}

func TestServiceList(t *testing.T) {
	t.Parallel()
	ctx := t.Context()

	t.Run("normalizes pagination, trims enums, accepts valid filters & From==To, and passes results", func(t *testing.T) {
		t.Parallel()
		var gotFilter ListFilter
		wantRow := SampleSummary{ID: 7, SampleID: "LAB-2026-007"}
		wantCounts := StatusCounts{Pending: 1, InProgress: 2, Completed: 3, Flagged: 4}
		svc := NewService(&stubStore{
			listFn: func(_ context.Context, f ListFilter) ([]SampleSummary, int64, StatusCounts, error) {
				gotFilter = f
				if f.PageSize == 25 {
					return nil, 0, StatusCounts{}, nil
				}
				return []SampleSummary{wantRow}, 1, wantCounts, nil
			},
		}, 20)

		res, err := svc.List(ctx, ListFilter{Page: 0, PageSize: 0})
		if err != nil || res.Page != 1 || res.PageSize != 25 || res.Data == nil || len(res.Data) != 0 {
			t.Fatalf("unexpected defaults: res=%+v err=%v", res, err)
		}
		if gotFilter.Page != 1 || gotFilter.PageSize != 25 {
			t.Fatalf("store received unnormalized filter: %+v", gotFilter)
		}

		res2, err := svc.List(ctx, ListFilter{Page: 2, PageSize: 500})
		if err != nil || res2.Page != 2 || res2.PageSize != 100 || gotFilter.PageSize != 100 || len(res2.Data) != 1 || res2.Data[0].SampleID != "LAB-2026-007" || res2.StatusCounts != wantCounts {
			t.Fatalf("expected PageSize capped at 100 with row pass-through, got res=%+v gotFilter=%+v err=%v", res2, gotFilter, err)
		}

		sameDay := time.Date(2026, 5, 12, 0, 0, 0, 0, time.UTC)
		resExact, err := svc.List(ctx, ListFilter{
			QueryFilter: QueryFilter{FoodFeedType: " food ", Status: " completed ", Sort: " sample_id_asc ", From: &sameDay, To: &sameDay},
			Page:        1, PageSize: 100,
		})
		if err != nil || resExact.PageSize != 100 || gotFilter.PageSize != 100 ||
			gotFilter.FoodFeedType != "food" || gotFilter.Status != "completed" || gotFilter.Sort != "sample_id_asc" {
			t.Fatalf("expected trimmed valid filters & PageSize=100, got res=%+v f=%+v err=%v", resExact, gotFilter, err)
		}
	})

	t.Run("rejects overflowing offset but allows the last supported offset", func(t *testing.T) {
		t.Parallel()
		var called int
		svc := NewService(&stubStore{listFn: func(_ context.Context, f ListFilter) ([]SampleSummary, int64, StatusCounts, error) {
			called++
			if f.Page != math.MaxInt/100+1 || f.PageSize != 100 {
				t.Fatalf("unexpected offset boundary filter: %+v", f)
			}
			return nil, 0, StatusCounts{}, nil
		}}, 20)
		if _, err := svc.List(ctx, ListFilter{Page: math.MaxInt/100 + 2, PageSize: 500}); !errors.Is(err, ErrValidation) || called != 0 {
			t.Fatalf("overflow should fail before store: error=%v calls=%d", err, called)
		}
		if _, err := svc.List(ctx, ListFilter{Page: math.MaxInt/100 + 1, PageSize: 100}); err != nil || called != 1 {
			t.Fatalf("valid boundary: error=%v calls=%d", err, called)
		}
	})

	t.Run("rejects invalid filter enums and date range", func(t *testing.T) {
		t.Parallel()
		svc := NewService(&stubStore{}, 20)
		from := time.Date(2026, 5, 10, 0, 0, 0, 0, time.UTC)
		to := time.Date(2026, 5, 1, 0, 0, 0, 0, time.UTC)

		for _, tc := range []struct {
			filter     ListFilter
			wantSubstr string
		}{
			{ListFilter{QueryFilter: QueryFilter{FoodFeedType: "drink"}}, "food_feed_type"},
			{ListFilter{QueryFilter: QueryFilter{Status: "deleted"}}, "status"},
			{ListFilter{QueryFilter: QueryFilter{Sort: "drop_table"}}, "sort"},
			{ListFilter{QueryFilter: QueryFilter{From: &from, To: &to}}, "from date"},
		} {
			if _, err := svc.List(ctx, tc.filter); !errors.Is(err, ErrValidation) || !strings.Contains(err.Error(), tc.wantSubstr) {
				t.Errorf("expected ErrValidation (%q) for %+v, got %v", tc.wantSubstr, tc.filter, err)
			}
		}
	})

	t.Run("propagates store error", func(t *testing.T) {
		t.Parallel()
		dbErr := errors.New("connection lost")
		svc := NewService(&stubStore{
			listFn: func(context.Context, ListFilter) ([]SampleSummary, int64, StatusCounts, error) {
				return nil, 0, StatusCounts{}, dbErr
			},
		}, 20)
		if _, err := svc.List(ctx, ListFilter{}); !errors.Is(err, dbErr) {
			t.Fatalf("expected dbErr, got %v", err)
		}
	})
}

func TestServiceGetBySampleID(t *testing.T) {
	t.Parallel()
	ctx := t.Context()
	ownerA := int64(10)

	t.Run("trims sample_id, rejects blank, and propagates store error", func(t *testing.T) {
		t.Parallel()
		var gotID string
		svc := NewService(&stubStore{
			getFn: func(_ context.Context, sid string) (SampleDetail, error) {
				gotID = sid
				return SampleDetail{}, ErrNotFound
			},
		}, 20)
		if _, err := svc.GetBySampleID(ctx, rbac.ScopeFilter{ActorID: 10, Scope: rbac.ScopeOwnSamples}, "   "); !errors.Is(err, ErrValidation) {
			t.Fatalf("expected ErrValidation for blank id")
		}
		if _, err := svc.GetBySampleID(ctx, rbac.ScopeFilter{ActorID: 10, Scope: rbac.ScopeOwnSamples}, "  MISSING  "); !errors.Is(err, ErrNotFound) || gotID != "MISSING" {
			t.Fatalf("expected ErrNotFound with trimmed ID MISSING, got err=%v gotID=%q", err, gotID)
		}
	})

	t.Run("enforces DataScope ownership (including nil owner & public scope) and enriches toxin labels", func(t *testing.T) {
		t.Parallel()
		svc := NewService(&stubStore{
			getFn: func(_ context.Context, sid string) (SampleDetail, error) {
				switch sid {
				case "NO-RESULTS":
					return SampleDetail{SampleSummary: SampleSummary{SampleID: sid, RecordedByID: &ownerA}}, nil
				case "NIL-OWNER":
					return SampleDetail{SampleSummary: SampleSummary{SampleID: sid, RecordedByID: nil}}, nil
				default:
					return SampleDetail{
						SampleSummary:    SampleSummary{SampleID: sid, RecordedByID: &ownerA},
						MycotoxinResults: []MycotoxinResult{{ToxinCode: "AFB1", Value: "0.00001", Unit: "ug_kg"}},
					}, nil
				}
			},
		}, 20)

		for _, tc := range []struct {
			name  string
			scope rbac.ScopeFilter
			sid   string
		}{
			{"other researcher", rbac.ScopeFilter{ActorID: 99, Scope: rbac.ScopeOwnSamples}, "LAB-2026-001"},
			{"researcher nil owner", rbac.ScopeFilter{ActorID: 10, Scope: rbac.ScopeOwnSamples}, "NIL-OWNER"},
			{"public scope", rbac.ScopeFilter{ActorID: 10, Scope: rbac.ScopePublic}, "LAB-2026-001"},
		} {
			if _, err := svc.GetBySampleID(ctx, tc.scope, tc.sid); !errors.Is(err, ErrScopeForbidden) {
				t.Errorf("%s: expected ErrScopeForbidden, got %v", tc.name, err)
			}
		}

		detail, err := svc.GetBySampleID(ctx, rbac.ScopeFilter{ActorID: 10, Scope: rbac.ScopeOwnSamples}, "LAB-2026-001")
		if err != nil || len(detail.MycotoxinResults) != 1 || detail.MycotoxinResults[0].Label != "Aflatoxin B1" {
			t.Fatalf("unexpected detail: %+v err=%v", detail, err)
		}

		noRes, err := svc.GetBySampleID(ctx, rbac.ScopeFilter{ActorID: 1, Scope: rbac.ScopeLabAllSamples}, "NO-RESULTS")
		if err != nil || noRes.MycotoxinResults == nil || len(noRes.MycotoxinResults) != 0 {
			t.Fatalf("expected empty non-nil results, got %+v err=%v", noRes, err)
		}
	})
}

func TestServiceListFilterOptions(t *testing.T) {
	t.Parallel()
	scope := rbac.ScopeFilter{ActorID: 42, Scope: rbac.ScopeOwnSamples}
	want := SampleLocation{Region: "Northern", Province: "Chiang Mai"}
	store := &stubStore{optionsFn: func(_ context.Context, got rbac.ScopeFilter) (FilterOptions, error) {
		if got != scope {
			t.Fatalf("scope = %+v, want %+v", got, scope)
		}
		return FilterOptions{Locations: []SampleLocation{want}, SubTypes: []string{"Maize", "Rice"}}, nil
	}}
	service := NewService(store, 20)
	options, err := service.ListFilterOptions(t.Context(), scope)
	if err != nil || len(options.Locations) != 1 || options.Locations[0] != want || len(options.SubTypes) != 2 || options.SubTypes[1] != "Rice" {
		t.Fatalf("options = %+v, err = %v", options, err)
	}
	store.optionsFn = func(context.Context, rbac.ScopeFilter) (FilterOptions, error) { return FilterOptions{}, nil }
	options, err = service.ListFilterOptions(t.Context(), scope)
	if err != nil || options.Locations == nil || len(options.Locations) != 0 || options.SubTypes == nil || len(options.SubTypes) != 0 {
		t.Fatalf("empty options = %+v, err = %v", options, err)
	}
	store.optionsFn = func(context.Context, rbac.ScopeFilter) (FilterOptions, error) {
		return FilterOptions{}, ErrScopeForbidden
	}
	if _, err := service.ListFilterOptions(t.Context(), scope); !errors.Is(err, ErrScopeForbidden) {
		t.Fatalf("err = %v, want ErrScopeForbidden", err)
	}
}

func TestServiceListRejectsTooManyFilterValues(t *testing.T) {
	t.Parallel()
	called := 0
	svc := NewService(&stubStore{listFn: func(context.Context, ListFilter) ([]SampleSummary, int64, StatusCounts, error) {
		called++
		return nil, 0, StatusCounts{}, nil
	}}, 2)
	over := ListFilter{QueryFilter: QueryFilter{Province: []string{"A", "B", "C"}}}
	if _, err := svc.List(t.Context(), over); !errors.Is(err, ErrValidation) || called != 0 ||
		err.Error() != "invalid query parameter: province accepts at most 2 values" {
		t.Fatalf("over limit: err=%v calls=%d", err, called)
	}
	ok := ListFilter{QueryFilter: QueryFilter{Province: []string{"A", "B", "A"}}}
	if _, err := svc.List(t.Context(), ok); err != nil || called != 1 {
		t.Fatalf("at limit: err=%v calls=%d", err, called)
	}
}
