package dashboard

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
	"github.com/agriscan-pro/agriscan/backend/internal/samples"
	"github.com/agriscan-pro/agriscan/backend/internal/testdb"
)

func openDashboardTestPool(t *testing.T) *pgxpool.Pool {
	t.Helper()
	pool, _ := testdb.New(t)
	return pool
}

func TestPGStoreIntegration(t *testing.T) {
	pool := openDashboardTestPool(t)
	ctx := t.Context()
	ns := fmt.Sprintf("IT-DASH-%d", time.Now().UnixNano())

	mustID := func(q string, args ...any) int64 {
		var id int64
		if err := pool.QueryRow(ctx, q, args...).Scan(&id); err != nil {
			t.Fatalf("seed row: %v", err)
		}
		return id
	}

	userAID := mustID(`INSERT INTO users (email, name, role, is_active) VALUES ($1, 'Researcher A', 'researcher', TRUE) RETURNING id`, strings.ToLower(ns+"-a@lab.th"))
	userBID := mustID(`INSERT INTO users (email, name, role, is_active) VALUES ($1, 'Researcher B', 'researcher', TRUE) RETURNING id`, strings.ToLower(ns+"-b@lab.th"))
	adminID := mustID(`INSERT INTO users (email, name, role, is_active) VALUES ($1, 'Admin', 'administrator', TRUE) RETURNING id`, strings.ToLower(ns+"-admin@lab.th"))

	// Seed LAB-2026-001 scenario from doc/SequenceDiagram/README.md Step 4:
	// - Sample A1 (Researcher A): Corn, Chiang Mai, dated 2026-03-10, AFB1=12.50 (positive), OTA=0 (<LOD), DON=0 (exact 0).
	// - Sample B1 (Researcher B): Rice, Bangkok, collection_date=NULL, OTA=0 (<LOD).
	sA1 := mustID(`
		INSERT INTO samples (sample_id, food_feed_type, sub_type, region, province, collection_date, sample_type, status, recorded_by_id)
		VALUES ($1, 'food', 'Corn', 'North', 'Chiang Mai', '2026-03-10', 'field', 'completed', $2)
		RETURNING id`, ns+"-LAB-2026-001", userAID)
	sB1 := mustID(`
		INSERT INTO samples (sample_id, food_feed_type, sub_type, region, province, collection_date, sample_type, status, recorded_by_id)
		VALUES ($1, 'food', 'Rice', 'Central', 'Bangkok', NULL, 'market', 'completed', $2)
		RETURNING id`, ns+"-LAB-2026-002", userBID)

	if _, err := pool.Exec(ctx, `
		INSERT INTO mycotoxin_results (sample_id, toxin_code, value, is_below_lod)
		VALUES
			($1, ' afb1 ', 12.50, FALSE),
			($1, 'AFB1', 5.00, FALSE),
			($1, 'OTA', 0, TRUE),
			($1, 'DON', 0, FALSE),
			($2, 'OTA', 0, TRUE)
	`, sA1, sB1); err != nil {
		t.Fatalf("seed mycotoxin_results: %v", err)
	}

	store := NewPGStore(pool)

	// 1. Fail-closed scope checks.
	if _, err := store.LoadFilterOptions(ctx, rbac.ScopeFilter{ActorID: 0, Scope: rbac.ScopeOwnSamples}); !errors.Is(err, samples.ErrScopeForbidden) {
		t.Fatalf("LoadFilterOptions invalid scope err = %v", err)
	}
	if _, err := store.LoadSamples(ctx, samples.QueryFilter{Scope: rbac.ScopeFilter{ActorID: 0, Scope: rbac.ScopeOwnSamples}}); !errors.Is(err, samples.ErrScopeForbidden) {
		t.Fatalf("LoadSamples invalid scope err = %v", err)
	}

	// 2. Researcher A (own_samples): 1 sample, 1 positive (100.0%), 3 tested toxins, 1 positive toxin (AFB1).
	scopeA := rbac.ScopeFilter{ActorID: userAID, Scope: rbac.ScopeOwnSamples}
	foA, err := store.LoadFilterOptions(ctx, scopeA)
	if err != nil || len(foA.Commodities) != 1 || foA.Commodities[0] != "Corn" ||
		foA.DateRange == nil || foA.DateRange.From != "2026-03-10" || foA.DateRange.To != "2026-03-10" {
		t.Fatalf("LoadFilterOptions A = (%+v, %v)", foA, err)
	}
	rowsA, err := store.LoadSamples(ctx, samples.QueryFilter{Scope: scopeA})
	if err != nil || len(rowsA) != 1 || !slices.Equal(rowsA[0].TestedToxins, []string{"AFB1", "DON", "OTA"}) || !slices.Equal(rowsA[0].PositiveToxins, []string{"AFB1"}) {
		t.Fatalf("LoadSamples A = (%+v, %v)", rowsA, err)
	}

	// 3. Researcher B (own_samples): 1 sample with NULL collection_date -> DateRange is nil, 0 positive (0.0%).
	scopeB := rbac.ScopeFilter{ActorID: userBID, Scope: rbac.ScopeOwnSamples}
	foB, err := store.LoadFilterOptions(ctx, scopeB)
	if err != nil || foB.DateRange != nil || len(foB.Commodities) != 1 || foB.Commodities[0] != "Rice" {
		t.Fatalf("LoadFilterOptions B = (%+v, %v)", foB, err)
	}
	rowsB, err := store.LoadSamples(ctx, samples.QueryFilter{Scope: scopeB})
	if err != nil || len(rowsB) != 1 || !slices.Equal(rowsB[0].TestedToxins, []string{"OTA"}) || len(rowsB[0].PositiveToxins) != 0 {
		t.Fatalf("LoadSamples B = (%+v, %v)", rowsB, err)
	}

	// 4. Administrator (lab_all_samples, filtered to our test namespace via Search): sees both samples (1/2 = 50.0%).
	scopeAdmin := rbac.ScopeFilter{ActorID: adminID, Scope: rbac.ScopeLabAllSamples}
	rowsAdmin, err := store.LoadSamples(ctx, samples.QueryFilter{Scope: scopeAdmin, Search: ns})
	if err != nil || len(rowsAdmin) != 2 {
		t.Fatalf("LoadSamples Admin = (%+v, %v)", rowsAdmin, err)
	}
	secAdmin := BuildSections(rowsAdmin, foA)
	if secAdmin.KPIs.TotalSamples != 2 || secAdmin.KPIs.PositiveSamples != 1 || secAdmin.KPIs.PositivePct != 50.0 {
		t.Fatalf("Admin KPIs = %+v, want 2 total, 1 positive, 50.0%%", secAdmin.KPIs)
	}

	// 4b. Repeated filter values: OR within a field, AND across fields, own_samples never widened.
	for _, tc := range []struct {
		name   string
		filter samples.QueryFilter
		want   int
	}{
		{"region OR", samples.QueryFilter{Scope: scopeAdmin, Search: ns, Region: []string{"North", "Central"}}, 2},
		{"region single of two", samples.QueryFilter{Scope: scopeAdmin, Search: ns, Region: []string{"North", "South"}}, 1},
		{"province and sub_type OR", samples.QueryFilter{Scope: scopeAdmin, Search: ns, Province: []string{"Bangkok", "Chiang Mai"}, SubType: []string{"Rice", "Corn"}}, 2},
		{"mixed fields AND", samples.QueryFilter{Scope: scopeAdmin, Search: ns, Region: []string{"North", "Central"}, SubType: []string{"Rice"}}, 1},
		{"mixed fields AND empty", samples.QueryFilter{Scope: scopeAdmin, Search: ns, Region: []string{"North"}, Province: []string{"Bangkok"}}, 0},
		{"own A not widened", samples.QueryFilter{Scope: scopeA, Region: []string{"North", "Central"}}, 1},
		{"own B not widened", samples.QueryFilter{Scope: scopeB, Province: []string{"Chiang Mai", "Bangkok"}}, 1},
		{"own B excludes A region", samples.QueryFilter{Scope: scopeB, Region: []string{"North"}}, 0},
		{"sample_type OR", samples.QueryFilter{Scope: scopeAdmin, Search: ns, SampleType: []string{"market", "field"}}, 2},
		{"sample_type single", samples.QueryFilter{Scope: scopeAdmin, Search: ns, SampleType: []string{"field"}}, 1},
		{"sample_type own A not widened", samples.QueryFilter{Scope: scopeA, SampleType: []string{"field", "market"}}, 1},
		{"sample_type storage empty", samples.QueryFilter{Scope: scopeAdmin, Search: ns, SampleType: []string{"storage"}}, 0},
	} {
		rows, err := store.LoadSamples(ctx, tc.filter)
		if err != nil || len(rows) != tc.want {
			t.Errorf("%s: got %d rows err=%v, want %d", tc.name, len(rows), err, tc.want)
		}
	}

	// 4c. Heatmap cells carry the exact positive_count from the same aggregate.
	cells := secAdmin.Heatmap.Cells
	if len(cells) != 2 || cells[0].Region != "Central" || cells[0].SampleCount != 1 || cells[0].PositiveCount != 0 ||
		cells[1].Region != "North" || cells[1].SampleCount != 1 || cells[1].PositiveCount != 1 || cells[1].PositivePct != 100.0 {
		t.Fatalf("admin heatmap cells = %+v", cells)
	}

	// 5. Cancelled context errors.
	canceledCtx, cancel := context.WithCancel(ctx)
	cancel()
	if _, err := store.LoadFilterOptions(canceledCtx, scopeA); err == nil {
		t.Fatal("expected canceled context error on LoadFilterOptions")
	}
	if _, err := store.LoadSamples(canceledCtx, samples.QueryFilter{Scope: scopeA}); err == nil {
		t.Fatal("expected canceled context error on LoadSamples")
	}
}
