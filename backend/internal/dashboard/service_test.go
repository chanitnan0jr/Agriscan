package dashboard

import (
	"context"
	"errors"
	"testing"

	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
	"github.com/agriscan-pro/agriscan/backend/internal/samples"
)

type stubDashboardStore struct {
	filterOpts FilterOptions
	rows       []SampleRow
	err        error
}

func (s stubDashboardStore) Load(context.Context, samples.QueryFilter) ([]SampleRow, FilterOptions, error) {
	return s.rows, s.filterOpts, s.err
}

func TestServiceGetDashboard(t *testing.T) {
	t.Parallel()

	// 1. Validation error (invalid food_feed_type).
	svc := NewService(stubDashboardStore{}, 20)
	if _, err := svc.GetDashboard(t.Context(), samples.QueryFilter{FoodFeedType: "bad"}); !errors.Is(err, samples.ErrValidation) {
		t.Fatalf("expected ErrValidation, got %v", err)
	}

	// 2. The error of the store reaches the caller as it is.
	svc = NewService(stubDashboardStore{err: samples.ErrScopeForbidden}, 20)
	if _, err := svc.GetDashboard(t.Context(), samples.QueryFilter{}); !errors.Is(err, samples.ErrScopeForbidden) {
		t.Fatalf("expected ErrScopeForbidden from Load, got %v", err)
	}

	// 3. Happy path preserves filter_options even when rows is empty.
	svc = NewService(stubDashboardStore{
		filterOpts: FilterOptions{
			Commodities: []string{"Corn"},
			Regions:     []string{"North"},
			Provinces:   []string{"Chiang Mai"},
		},
		rows: nil,
	}, 20)
	resp, err := svc.GetDashboard(t.Context(), samples.QueryFilter{
		Scope: rbac.ScopeFilter{ActorID: 7, Scope: rbac.ScopeOwnSamples},
	})
	if err != nil || resp.SchemaVersion != SchemaVersion || resp.DataScope != string(rbac.ScopeOwnSamples) ||
		resp.Sections.KPIs.TotalSamples != 0 || len(resp.Sections.FilterOptions.Commodities) != 1 {
		t.Fatalf("unexpected dashboard response: (%+v, %v)", resp, err)
	}
}

func TestServiceRejectsTooManyFilterValues(t *testing.T) {
	t.Parallel()
	f := samples.QueryFilter{
		Scope:  rbac.ScopeFilter{ActorID: 7, Scope: rbac.ScopeOwnSamples},
		Region: []string{"A", "B", "C"},
	}
	_, err := NewService(stubDashboardStore{}, 2).GetDashboard(t.Context(), f)
	if !errors.Is(err, samples.ErrValidation) || err.Error() != "invalid query parameter: region accepts at most 2 values" {
		t.Fatalf("over limit: %v", err)
	}
	if _, err := NewService(stubDashboardStore{}, 3).GetDashboard(t.Context(), f); err != nil {
		t.Fatalf("at limit: %v", err)
	}
}
