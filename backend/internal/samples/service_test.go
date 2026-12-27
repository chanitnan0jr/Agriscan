package samples

import (
	"context"
	"errors"
	"fmt"
	"math"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
)

type stubStore struct {
	listFn       func(ctx context.Context, f ListFilter) ([]SampleListItem, int64, StatusCounts, error)
	getFn        func(ctx context.Context, sampleID string) (SampleDetail, error)
	optionsFn    func(ctx context.Context, scope rbac.ScopeFilter) (FilterOptions, error)
	createFn     func(ctx context.Context, in CreateInput, actorID int64) (SampleDetail, error)
	updateFn     func(ctx context.Context, sampleID string, scope rbac.ScopeFilter, patch SamplePatch) (SampleDetail, error)
	deleteFn     func(ctx context.Context, sampleID string, scope rbac.ScopeFilter) error
	deleteManyFn func(ctx context.Context, sampleIDs []string, scope rbac.ScopeFilter) error
	advanceFn    func(ctx context.Context, sampleID string, scope rbac.ScopeFilter, in ProcessStepInput) (SampleDetail, error)
	reverseFn    func(ctx context.Context, sampleID string, scope rbac.ScopeFilter, in ProcessStepReversalInput) (SampleDetail, error)
}

func (s *stubStore) AdvanceProcess(ctx context.Context, sampleID string, scope rbac.ScopeFilter, in ProcessStepInput) (SampleDetail, error) {
	return s.advanceFn(ctx, sampleID, scope, in)
}

func (s *stubStore) ReverseProcess(ctx context.Context, sampleID string, scope rbac.ScopeFilter, in ProcessStepReversalInput) (SampleDetail, error) {
	return s.reverseFn(ctx, sampleID, scope, in)
}

func (s *stubStore) CreateSample(ctx context.Context, in CreateInput, actorID int64) (SampleDetail, error) {
	return s.createFn(ctx, in, actorID)
}

func (s *stubStore) UpdateSample(ctx context.Context, sampleID string, scope rbac.ScopeFilter, patch SamplePatch) (SampleDetail, error) {
	return s.updateFn(ctx, sampleID, scope, patch)
}

func (s *stubStore) DeleteSample(ctx context.Context, sampleID string, scope rbac.ScopeFilter) error {
	return s.deleteFn(ctx, sampleID, scope)
}

func (s *stubStore) DeleteSamples(ctx context.Context, sampleIDs []string, scope rbac.ScopeFilter) error {
	return s.deleteManyFn(ctx, sampleIDs, scope)
}

func (s *stubStore) ListFilterOptions(ctx context.Context, scope rbac.ScopeFilter) (FilterOptions, error) {
	return s.optionsFn(ctx, scope)
}

func (s *stubStore) List(ctx context.Context, f ListFilter) ([]SampleListItem, int64, StatusCounts, error) {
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
		wantRow := SampleListItem{SampleSummary: SampleSummary{ID: 7, SampleID: "LAB-2026-007"}, ProcessState: new("registered")}
		wantCounts := StatusCounts{Pending: 1, InProgress: 2, Completed: 3, Flagged: 4}
		svc := NewService(&stubStore{
			listFn: func(_ context.Context, f ListFilter) ([]SampleListItem, int64, StatusCounts, error) {
				gotFilter = f
				if f.PageSize == 25 {
					return nil, 0, StatusCounts{}, nil
				}
				return []SampleListItem{wantRow}, 1, wantCounts, nil
			},
		}, Config{MaxFilterValues: 20})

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
		svc := NewService(&stubStore{listFn: func(_ context.Context, f ListFilter) ([]SampleListItem, int64, StatusCounts, error) {
			called++
			if f.Page != math.MaxInt/100+1 || f.PageSize != 100 {
				t.Fatalf("unexpected offset boundary filter: %+v", f)
			}
			return nil, 0, StatusCounts{}, nil
		}}, Config{MaxFilterValues: 20})
		if _, err := svc.List(ctx, ListFilter{Page: math.MaxInt/100 + 2, PageSize: 500}); !errors.Is(err, ErrValidation) || called != 0 {
			t.Fatalf("overflow should fail before store: error=%v calls=%d", err, called)
		}
		if _, err := svc.List(ctx, ListFilter{Page: math.MaxInt/100 + 1, PageSize: 100}); err != nil || called != 1 {
			t.Fatalf("valid boundary: error=%v calls=%d", err, called)
		}
	})

	t.Run("rejects invalid filter enums and date range", func(t *testing.T) {
		t.Parallel()
		svc := NewService(&stubStore{}, Config{MaxFilterValues: 20})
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

	t.Run("recorded_by=me is filled from the session actor", func(t *testing.T) {
		t.Parallel()
		var got ListFilter
		svc := NewService(&stubStore{listFn: func(_ context.Context, f ListFilter) ([]SampleListItem, int64, StatusCounts, error) {
			got = f
			return []SampleListItem{}, 0, StatusCounts{}, nil
		}}, Config{MaxFilterValues: 20})
		_, err := svc.List(ctx, ListFilter{QueryFilter: QueryFilter{
			Scope: rbac.ScopeFilter{ActorID: 10, Scope: rbac.ScopeLabAllSamples}, RecordedBy: "me",
		}})
		if err != nil || got.RecordedBy != "me" || got.RecordedByID != 10 {
			t.Fatalf("session actor not applied: filter=%+v err=%v", got, err)
		}
		if _, err := svc.List(ctx, ListFilter{QueryFilter: QueryFilter{
			Scope: rbac.ScopeFilter{ActorID: 10, Scope: rbac.ScopeLabAllSamples}, RecordedBy: "11",
		}}); !errors.Is(err, ErrValidation) {
			t.Fatalf("other account id err=%v, want ErrValidation", err)
		}
	})

	t.Run("propagates store error", func(t *testing.T) {
		t.Parallel()
		dbErr := errors.New("connection lost")
		svc := NewService(&stubStore{
			listFn: func(context.Context, ListFilter) ([]SampleListItem, int64, StatusCounts, error) {
				return nil, 0, StatusCounts{}, dbErr
			},
		}, Config{MaxFilterValues: 20})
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
		}, Config{MaxFilterValues: 20})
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
		}, Config{MaxFilterValues: 20})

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
	service := NewService(store, Config{MaxFilterValues: 20})
	options, err := service.ListFilterOptions(t.Context(), scope)
	if err != nil || len(options.Locations) != 1 || options.Locations[0] != want || len(options.SubTypes) != 2 || options.SubTypes[1] != "Rice" {
		t.Fatalf("options = %+v, err = %v", options, err)
	}
	if !slices.Equal(options.Toxins, WritableToxins()) || len(options.Toxins) != 40 || options.Toxins[0].Family != "aflatoxin" {
		t.Fatalf("toxins = %+v, want the writable catalog", options.Toxins)
	}
	if len(options.Provinces) != 77 {
		t.Fatalf("provinces = %d, want 77", len(options.Provinces))
	}
	if first, last := options.Provinces[0], options.Provinces[76]; first.Province != "Chiang Mai" || last.Province != "Yala" {
		t.Errorf("provinces run %s .. %s, want region order then name: Chiang Mai .. Yala", first.Province, last.Province)
	}
	byName := map[string]ProvinceOption{}
	for _, p := range options.Provinces {
		if p.Districts == nil {
			t.Errorf("%s districts must be [] not null", p.Province)
		}
		byName[p.Province] = p
	}
	if cm := byName["Chiang Mai"]; cm.ProvinceTH != "เชียงใหม่" || cm.Region != "Northern" || len(cm.Districts) != 25 || cm.Districts[0] != "Mueang Chiang Mai" {
		t.Errorf("Chiang Mai option = %+v", cm)
	}
	if yala := byName["Yala"]; yala.Region != "Southern" || len(yala.Districts) != 0 {
		t.Errorf("Yala option = %+v", yala)
	}
	store.optionsFn = func(context.Context, rbac.ScopeFilter) (FilterOptions, error) { return FilterOptions{}, nil }
	options, err = service.ListFilterOptions(t.Context(), scope)
	if err != nil || options.Locations == nil || len(options.Locations) != 0 || options.SubTypes == nil || len(options.SubTypes) != 0 || len(options.Toxins) != 40 {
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
	svc := NewService(&stubStore{listFn: func(context.Context, ListFilter) ([]SampleListItem, int64, StatusCounts, error) {
		called++
		return nil, 0, StatusCounts{}, nil
	}}, Config{MaxFilterValues: 2})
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

func TestServiceWrites(t *testing.T) {
	t.Parallel()
	ctx := t.Context()
	scope := rbac.ScopeFilter{ActorID: 7, Scope: rbac.ScopeOwnSamples}
	clock := time.Date(2026, 12, 20, 0, 0, 0, 0, time.UTC)
	stamp := time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC)
	boom := errors.New("db down")

	t.Run("Create normalizes, passes the actor, labels results, and uses the injected clock", func(t *testing.T) {
		t.Parallel()
		var gotIn CreateInput
		var gotActor int64
		svc := NewService(&stubStore{createFn: func(_ context.Context, in CreateInput, actorID int64) (SampleDetail, error) {
			gotIn, gotActor = in, actorID
			return SampleDetail{MycotoxinResults: []MycotoxinResult{{ToxinCode: "AFB1"}}}, nil
		}}, Config{MaxFilterValues: 20})
		svc.now = func() time.Time { return clock }
		detail, err := svc.Create(ctx, scope, CreateRequest{SubType: "Rice", Region: "Northern", Province: "Chiang Mai", MycotoxinResults: map[string]ToxinInput{"AFB1": "1.5"}})
		if err != nil || gotActor != 7 || gotIn.IDPrefix != "RIC-2026-" || gotIn.Fields.Status != "completed" || detail.MycotoxinResults[0].Label == "" {
			t.Fatalf("Create: in=%+v actor=%d detail=%+v err=%v", gotIn, gotActor, detail, err)
		}
	})

	t.Run("Create surfaces validation and store errors without touching the store on 422", func(t *testing.T) {
		t.Parallel()
		svc := NewService(&stubStore{createFn: func(context.Context, CreateInput, int64) (SampleDetail, error) {
			return SampleDetail{}, ErrDuplicateSampleID
		}}, Config{MaxFilterValues: 20})
		if _, err := svc.Create(ctx, scope, CreateRequest{}); issueFields(t, err)["sub_type"] == "" {
			t.Errorf("expected validation issues, got %v", err)
		}
		if _, err := svc.Create(ctx, scope, CreateRequest{SubType: "S", Region: "Northern", Province: "Chiang Mai"}); !errors.Is(err, ErrDuplicateSampleID) {
			t.Errorf("err = %v, want ErrDuplicateSampleID", err)
		}
	})

	t.Run("Update validates id, updated_at and body before the store, then forwards a trimmed id", func(t *testing.T) {
		t.Parallel()
		var gotID string
		var gotScope rbac.ScopeFilter
		var gotPatch SamplePatch
		svc := NewService(&stubStore{updateFn: func(_ context.Context, id string, sc rbac.ScopeFilter, p SamplePatch) (SampleDetail, error) {
			gotID, gotScope, gotPatch = id, sc, p
			if id == "ERR" {
				return SampleDetail{}, boom
			}
			return SampleDetail{}, nil
		}}, Config{MaxFilterValues: 20})
		if _, err := svc.Update(ctx, scope, "  ", PatchRequest{}); !errors.Is(err, ErrValidation) {
			t.Errorf("blank id err = %v", err)
		}
		if _, err := svc.Update(ctx, scope, "A", PatchRequest{}); !errors.Is(err, ErrVersionRequired) {
			t.Errorf("missing updated_at err = %v", err)
		}
		if _, err := svc.Update(ctx, scope, "A", PatchRequest{UpdatedAt: stamp}); issueFields(t, err)["body"] != "NO_UPDATABLE_FIELDS" {
			t.Errorf("empty patch err = %v", err)
		}
		detail, err := svc.Update(ctx, scope, " A ", PatchRequest{UpdatedAt: stamp, Province: Field[string]{Set: true, Value: strp("จังหวัดเชียงราย")}})
		if err != nil || detail.MycotoxinResults == nil || gotID != "A" || gotScope != scope || !gotPatch.ExpectedUpdatedAt.Equal(stamp) || *gotPatch.Region.Value != "Northern" || *gotPatch.Province.Value != "Chiang Rai" {
			t.Fatalf("Update: id=%q scope=%+v patch=%+v detail=%+v err=%v", gotID, gotScope, gotPatch, detail, err)
		}
		if _, err := svc.Update(ctx, scope, "ERR", PatchRequest{UpdatedAt: stamp, Province: Field[string]{Set: true, Value: strp("จังหวัดเชียงราย")}}); !errors.Is(err, boom) {
			t.Errorf("store error not propagated: %v", err)
		}
	})

	t.Run("AdvanceProcess validates id, updated_at and body before the store, then forwards the normalized step", func(t *testing.T) {
		t.Parallel()
		var gotID string
		var gotIn ProcessStepInput
		svc := NewService(&stubStore{advanceFn: func(_ context.Context, id string, _ rbac.ScopeFilter, in ProcessStepInput) (SampleDetail, error) {
			gotID, gotIn = id, in
			if id == "ERR" {
				return SampleDetail{}, ErrProcessComplete
			}
			return SampleDetail{}, nil
		}}, Config{MaxFilterValues: 20})
		if _, err := svc.AdvanceProcess(ctx, scope, " ", ProcessStepRequest{}); !errors.Is(err, ErrValidation) {
			t.Errorf("blank id err = %v", err)
		}
		if _, err := svc.AdvanceProcess(ctx, scope, "A", ProcessStepRequest{State: "preparing"}); !errors.Is(err, ErrVersionRequired) {
			t.Errorf("missing updated_at err = %v", err)
		}
		if _, err := svc.AdvanceProcess(ctx, scope, "A", ProcessStepRequest{UpdatedAt: stamp, State: "done"}); issueFields(t, err)["state"] != "INVALID_ENUM" {
			t.Errorf("bad state err = %v", err)
		}
		detail, err := svc.AdvanceProcess(ctx, scope, " A ", ProcessStepRequest{UpdatedAt: stamp, State: "Preparing", TestID: " T-1 "})
		if err != nil || detail.ProcessLogs == nil || gotID != "A" || gotIn.State != "preparing" || gotIn.TestID != "T-1" || !gotIn.ExpectedUpdatedAt.Equal(stamp) {
			t.Fatalf("AdvanceProcess: id=%q in=%+v detail=%+v err=%v", gotID, gotIn, detail, err)
		}
		if _, err := svc.AdvanceProcess(ctx, scope, "ERR", ProcessStepRequest{UpdatedAt: stamp, State: "preparing"}); !errors.Is(err, ErrProcessComplete) {
			t.Errorf("store error not propagated: %v", err)
		}
	})

	t.Run("ReverseProcess validates id, updated_at and body before the store, then forwards the trimmed reason", func(t *testing.T) {
		t.Parallel()
		var gotID string
		var gotIn ProcessStepReversalInput
		svc := NewService(&stubStore{reverseFn: func(_ context.Context, id string, _ rbac.ScopeFilter, in ProcessStepReversalInput) (SampleDetail, error) {
			gotID, gotIn = id, in
			if id == "ERR" {
				return SampleDetail{}, ErrProcessAtStart
			}
			return SampleDetail{}, nil
		}}, Config{MaxFilterValues: 20})
		if _, err := svc.ReverseProcess(ctx, scope, " ", ProcessStepReversalRequest{}); !errors.Is(err, ErrValidation) {
			t.Errorf("blank id err = %v", err)
		}
		if _, err := svc.ReverseProcess(ctx, scope, "A", ProcessStepReversalRequest{State: "preparing", Reason: "why"}); !errors.Is(err, ErrVersionRequired) {
			t.Errorf("missing updated_at err = %v", err)
		}
		if _, err := svc.ReverseProcess(ctx, scope, "A", ProcessStepReversalRequest{UpdatedAt: stamp, State: "done", Reason: "why"}); issueFields(t, err)["state"] != "INVALID_ENUM" {
			t.Errorf("bad state err = %v", err)
		}
		if _, err := svc.ReverseProcess(ctx, scope, "A", ProcessStepReversalRequest{UpdatedAt: stamp, State: "preparing", Reason: "  "}); issueFields(t, err)["reason"] != "MISSING_REQUIRED_FIELD" {
			t.Errorf("blank reason err = %v", err)
		}
		detail, err := svc.ReverseProcess(ctx, scope, " A ", ProcessStepReversalRequest{UpdatedAt: stamp, State: "Preparing", Reason: " wrong "})
		if err != nil || detail.ProcessLogs == nil || gotID != "A" || gotIn.State != "preparing" || gotIn.Reason != "wrong" || !gotIn.ExpectedUpdatedAt.Equal(stamp) {
			t.Fatalf("ReverseProcess: id=%q in=%+v detail=%+v err=%v", gotID, gotIn, detail, err)
		}
		if _, err := svc.ReverseProcess(ctx, scope, "ERR", ProcessStepReversalRequest{UpdatedAt: stamp, State: "registered", Reason: "why"}); !errors.Is(err, ErrProcessAtStart) {
			t.Errorf("store error not propagated: %v", err)
		}
	})

	t.Run("Delete validates id and forwards scope", func(t *testing.T) {
		t.Parallel()
		var gotID string
		svc := NewService(&stubStore{deleteFn: func(_ context.Context, id string, _ rbac.ScopeFilter) error {
			gotID = id
			return ErrNotFound
		}}, Config{MaxFilterValues: 20})
		if err := svc.Delete(ctx, scope, " "); !errors.Is(err, ErrValidation) {
			t.Errorf("blank id err = %v", err)
		}
		if err := svc.Delete(ctx, scope, " X-1 "); !errors.Is(err, ErrNotFound) || gotID != "X-1" {
			t.Errorf("Delete err=%v id=%q", err, gotID)
		}
	})
}

func TestServiceDeleteSamples(t *testing.T) {
	t.Parallel()
	ctx := t.Context()
	scope := rbac.ScopeFilter{ActorID: 7, Scope: rbac.ScopeLabAllSamples}

	t.Run("trims and deduplicates IDs, keeping first-seen order, and forwards scope", func(t *testing.T) {
		t.Parallel()
		var gotIDs []string
		var gotScope rbac.ScopeFilter
		svc := NewService(&stubStore{deleteManyFn: func(_ context.Context, ids []string, sc rbac.ScopeFilter) error {
			gotIDs, gotScope = ids, sc
			return nil
		}}, Config{MaxFilterValues: 20})
		err := svc.DeleteSamples(ctx, scope, DeleteSamplesRequest{SampleIDs: []string{" B ", "A", "B", " A "}})
		if err != nil || !slices.Equal(gotIDs, []string{"B", "A"}) || gotScope != scope {
			t.Fatalf("DeleteSamples: ids=%v scope=%+v err=%v", gotIDs, gotScope, err)
		}
	})

	t.Run("rejects empty, blank, invalid UTF-8 and NUL IDs before the store", func(t *testing.T) {
		t.Parallel()
		called := 0
		svc := NewService(&stubStore{deleteManyFn: func(context.Context, []string, rbac.ScopeFilter) error {
			called++
			return nil
		}}, Config{MaxFilterValues: 20})
		for _, req := range []DeleteSamplesRequest{
			{},
			{SampleIDs: []string{}},
			{SampleIDs: []string{"A", " "}},
			{SampleIDs: []string{"bad\xff"}},
			{SampleIDs: []string{"bad\x00id"}},
		} {
			if err := svc.DeleteSamples(ctx, scope, req); !errors.Is(err, ErrValidation) {
				t.Errorf("DeleteSamples(%+v) err = %v, want ErrValidation", req, err)
			}
		}
		if called != 0 {
			t.Fatalf("store called %d times for malformed requests", called)
		}
	})

	t.Run("caps distinct IDs at the configured limit and counts duplicates once", func(t *testing.T) {
		t.Parallel()
		var got []string
		svc := NewService(&stubStore{deleteManyFn: func(_ context.Context, ids []string, _ rbac.ScopeFilter) error {
			got = ids
			return nil
		}}, Config{MaxFilterValues: 20, MaxDelete: 2})
		if err := svc.DeleteSamples(ctx, scope, DeleteSamplesRequest{SampleIDs: []string{"A", "B", "A", "B"}}); err != nil || !slices.Equal(got, []string{"A", "B"}) {
			t.Fatalf("duplicates at the limit: ids=%v err=%v", got, err)
		}
		err := svc.DeleteSamples(ctx, scope, DeleteSamplesRequest{SampleIDs: []string{"A", "B", "C"}})
		if !errors.Is(err, ErrValidation) || !strings.Contains(err.Error(), "sample_ids accepts at most 2 values") {
			t.Fatalf("over the limit err = %v", err)
		}
	})

	t.Run("defaults to 100 distinct IDs for zero or negative config", func(t *testing.T) {
		t.Parallel()
		ids := make([]string, DefaultMaxDelete+1)
		for i := range ids {
			ids[i] = fmt.Sprintf("ID-%03d", i)
		}
		for _, cfg := range []Config{{MaxFilterValues: 20}, {MaxFilterValues: 20, MaxDelete: -1}} {
			called := 0
			svc := NewService(&stubStore{deleteManyFn: func(context.Context, []string, rbac.ScopeFilter) error {
				called++
				return nil
			}}, cfg)
			if err := svc.DeleteSamples(ctx, scope, DeleteSamplesRequest{SampleIDs: ids[:DefaultMaxDelete]}); err != nil || called != 1 {
				t.Fatalf("at default limit: called=%d err=%v", called, err)
			}
			err := svc.DeleteSamples(ctx, scope, DeleteSamplesRequest{SampleIDs: ids})
			if !errors.Is(err, ErrValidation) || !strings.Contains(err.Error(), fmt.Sprintf("at most %d values", DefaultMaxDelete)) {
				t.Fatalf("over default limit: err=%v", err)
			}
		}
	})

	t.Run("propagates store and missing-ID errors", func(t *testing.T) {
		t.Parallel()
		missing := &MissingSamplesError{IDs: []string{"B", "C"}}
		boom := errors.New("db down")
		svc := NewService(&stubStore{deleteManyFn: func(_ context.Context, _ []string, _ rbac.ScopeFilter) error {
			if len(missing.IDs) > 0 {
				return missing
			}
			return boom
		}}, Config{MaxFilterValues: 20})
		err := svc.DeleteSamples(ctx, scope, DeleteSamplesRequest{SampleIDs: []string{"A", "B", "C"}})
		if !errors.Is(err, missing) {
			t.Fatalf("missing err = %v", err)
		}
		missing.IDs = nil
		if err := svc.DeleteSamples(ctx, scope, DeleteSamplesRequest{SampleIDs: []string{"A"}}); !errors.Is(err, boom) {
			t.Fatalf("store err = %v, want boom", err)
		}
	})
}
