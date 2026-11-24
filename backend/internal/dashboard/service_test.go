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
	filterErr  error
	rows       []SampleRow
	rowsErr    error
}

func (s stubDashboardStore) LoadFilterOptions(context.Context, rbac.ScopeFilter) (FilterOptions, error) {
	return s.filterOpts, s.filterErr
}

func (s stubDashboardStore) LoadSamples(context.Context, samples.QueryFilter) ([]SampleRow, error) {
	return s.rows, s.rowsErr
}

func TestServiceGetDashboard(t *testing.T) {
	t.Parallel()

	// 1. Validation error (invalid food_feed_type).
	svc := NewService(stubDashboardStore{})
	if _, err := svc.GetDashboard(t.Context(), samples.QueryFilter{FoodFeedType: "bad"}); !errors.Is(err, samples.ErrValidation) {
		t.Fatalf("expected ErrValidation, got %v", err)
	}

	// 2. LoadFilterOptions error propagation.
	svc = NewService(stubDashboardStore{filterErr: samples.ErrScopeForbidden})
	if _, err := svc.GetDashboard(t.Context(), samples.QueryFilter{}); !errors.Is(err, samples.ErrScopeForbidden) {
		t.Fatalf("expected ErrScopeForbidden from LoadFilterOptions, got %v", err)
	}

	// 3. LoadSamples error propagation.
	dbErr := errors.New("query failed")
	svc = NewService(stubDashboardStore{rowsErr: dbErr})
	if _, err := svc.GetDashboard(t.Context(), samples.QueryFilter{}); !errors.Is(err, dbErr) {
		t.Fatalf("expected dbErr from LoadSamples, got %v", err)
	}

	// 4. Happy path preserves filter_options even when rows is empty.
	svc = NewService(stubDashboardStore{
		filterOpts: FilterOptions{
			Commodities: []string{"Corn"},
			Regions:     []string{"North"},
			Provinces:   []string{"Chiang Mai"},
		},
		rows: nil,
	})
	resp, err := svc.GetDashboard(t.Context(), samples.QueryFilter{
		Scope: rbac.ScopeFilter{ActorID: 7, Scope: rbac.ScopeOwnSamples},
	})
	if err != nil || resp.SchemaVersion != SchemaVersion || resp.DataScope != string(rbac.ScopeOwnSamples) ||
		resp.Sections.KPIs.TotalSamples != 0 || len(resp.Sections.FilterOptions.Commodities) != 1 {
		t.Fatalf("unexpected dashboard response: (%+v, %v)", resp, err)
	}
}
