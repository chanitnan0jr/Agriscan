package dashboard

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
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
	noActor := samples.QueryFilter{Scope: rbac.ScopeFilter{ActorID: 0, Scope: rbac.ScopeOwnSamples}}
	if rows, _, err := store.Load(ctx, noActor); !errors.Is(err, samples.ErrScopeForbidden) || rows != nil {
		t.Fatalf("Load invalid scope = (%+v, %v)", rows, err)
	}

	// 2. Researcher A (own_samples): 1 sample, 1 positive (100.0%), 3 tested toxins, 1 positive toxin (AFB1).
	scopeA := rbac.ScopeFilter{ActorID: userAID, Scope: rbac.ScopeOwnSamples}
	rowsA, foA, err := store.Load(ctx, samples.QueryFilter{Scope: scopeA})
	if err != nil || len(foA.Commodities) != 1 || foA.Commodities[0] != "Corn" ||
		foA.DateRange == nil || foA.DateRange.From != "2026-03-10" || foA.DateRange.To != "2026-03-10" {
		t.Fatalf("options A = (%+v, %v)", foA, err)
	}
	if len(rowsA) != 1 || !slices.Equal(rowsA[0].TestedToxins, []string{"AFB1", "DON", "OTA"}) || !slices.Equal(rowsA[0].PositiveToxins, []string{"AFB1"}) {
		t.Fatalf("rows A = %+v", rowsA)
	}

	// 3. Researcher B (own_samples): 1 sample with NULL collection_date -> DateRange is nil, 0 positive (0.0%).
	scopeB := rbac.ScopeFilter{ActorID: userBID, Scope: rbac.ScopeOwnSamples}
	rowsB, foB, err := store.Load(ctx, samples.QueryFilter{Scope: scopeB})
	if err != nil || foB.DateRange != nil || len(foB.Commodities) != 1 || foB.Commodities[0] != "Rice" {
		t.Fatalf("options B = (%+v, %v)", foB, err)
	}
	if len(rowsB) != 1 || !slices.Equal(rowsB[0].TestedToxins, []string{"OTA"}) || len(rowsB[0].PositiveToxins) != 0 {
		t.Fatalf("rows B = %+v", rowsB)
	}

	// 4. Administrator (lab_all_samples, filtered to our test namespace via Search): sees both samples (1/2 = 50.0%).
	scopeAdmin := rbac.ScopeFilter{ActorID: adminID, Scope: rbac.ScopeLabAllSamples}
	rowsAdmin, _, err := store.Load(ctx, samples.QueryFilter{Scope: scopeAdmin, Search: ns})
	if err != nil || len(rowsAdmin) != 2 {
		t.Fatalf("rows Admin = (%+v, %v)", rowsAdmin, err)
	}
	noRows, allOptions, err := store.Load(ctx, samples.QueryFilter{Scope: scopeAdmin, Search: ns, Region: []string{"nowhere"}})
	if err != nil || len(noRows) != 0 || !slices.Equal(allOptions.Regions, []string{"Central", "North"}) {
		t.Fatalf("a filter without a match = (%+v, %+v, %v), want no rows and the options of the whole scope", noRows, allOptions, err)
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
		rows, _, err := store.Load(ctx, tc.filter)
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
	if _, _, err := store.Load(canceledCtx, samples.QueryFilter{Scope: scopeA}); !errors.Is(err, context.Canceled) {
		t.Fatalf("Load with a canceled context: %v", err)
	}
}

// statements keeps the SQL that a pool runs and calls after when one is done.
type statements struct {
	sql   []string
	after func(sql string)
}

func (s *statements) TraceQueryStart(ctx context.Context, _ *pgx.Conn, data pgx.TraceQueryStartData) context.Context {
	s.sql = append(s.sql, data.SQL)
	return ctx
}

func (s *statements) TraceQueryEnd(context.Context, *pgx.Conn, pgx.TraceQueryEndData) {
	s.after(s.sql[len(s.sql)-1])
}

const beginMoment = "begin isolation level repeatable read read only"

// tracedStore gives a store on the schema of pool that calls after with each statement that is done.
func tracedStore(t *testing.T, pool *pgxpool.Pool, after func(sql string)) (*PGStore, *statements) {
	t.Helper()
	trace := &statements{after: after}
	cfg := pool.Config()
	cfg.ConnConfig.Tracer = trace
	traced, err := pgxpool.NewWithConfig(t.Context(), cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(traced.Close)
	return NewPGStore(traced), trace
}

func TestLoadReadsOneMoment(t *testing.T) {
	pool := openDashboardTestPool(t)
	insert := func(id, region, date string) {
		if _, err := pool.Exec(t.Context(), `
			INSERT INTO samples (sample_id, food_feed_type, sub_type, region, province, collection_date, sample_type, status)
			VALUES ($1, 'food', 'Corn', $2, 'Rayong', $3, 'field', 'completed')`, id, region, date); err != nil {
			t.Error(err)
		}
	}
	insert("IT-MOMENT-1", "East", "2026-03-10")

	saved := false
	store, trace := tracedStore(t, pool, func(sql string) {
		if !saved && sql != beginMoment { // the first of the two queries is done
			saved = true
			insert("IT-MOMENT-2", "North", "2026-04-20")
		}
	})
	everything := samples.QueryFilter{Scope: rbac.ScopeFilter{Scope: rbac.ScopeLabAllSamples}}
	rows, options, err := store.Load(t.Context(), everything)
	if err != nil || len(trace.sql) != 4 || trace.sql[0] != beginMoment || trace.sql[3] != "commit" {
		t.Fatalf("Load: %v, statements = %q, want two queries in one read-only transaction", err, trace.sql)
	}
	if len(rows) != 1 || !slices.Equal(options.Regions, []string{"East"}) || options.DateRange == nil || options.DateRange.To != "2026-03-10" {
		t.Fatalf("rows = %+v, options = %+v: want both without the sample saved in between", rows, options)
	}
	rows, options, err = store.Load(t.Context(), everything)
	if err != nil || len(rows) != 2 || !slices.Equal(options.Regions, []string{"East", "North"}) || options.DateRange.To != "2026-04-20" {
		t.Fatalf("second Load = (%+v, %+v, %v): want both samples in both", rows, options, err)
	}
}

// 100,000 samples of a laboratory have a handful of different lists: a list for each sample would not fit in the memory.
func TestLoadSharesEqualToxinLists(t *testing.T) {
	pool := openDashboardTestPool(t)
	for _, q := range []string{
		`INSERT INTO samples (sample_id, food_feed_type, sub_type, region, province, status) SELECT 'SHARE-' || n, 'food', 'Corn', 'North', 'Nan', 'completed' FROM generate_series(1, 6) n`,
		// Two panels in turn, one of them with codes that have to be normalised; the last sample has no result.
		`INSERT INTO mycotoxin_results (sample_id, toxin_code, value, is_below_lod)
			SELECT s.id, code, CASE WHEN code = 'AFB1' AND s.sample_id IN ('SHARE-1', 'SHARE-3') THEN 2 ELSE 0 END, FALSE
			FROM samples s, unnest(CASE WHEN s.id % 2 = (SELECT MIN(id) % 2 FROM samples) THEN ARRAY['AFB1', 'DON', 'OTA'] ELSE ARRAY[' zea ', 'ZEA', 'afb2'] END) code
			WHERE s.sample_id <> 'SHARE-6'`,
	} {
		if _, err := pool.Exec(t.Context(), q); err != nil {
			t.Fatal(err)
		}
	}
	rows, _, err := NewPGStore(pool).Load(t.Context(), samples.QueryFilter{Scope: rbac.ScopeFilter{Scope: rbac.ScopeLabAllSamples}})
	if err != nil || len(rows) != 6 {
		t.Fatalf("Load = (%+v, %v), want 6 rows", rows, err)
	}
	first, second, none := []string{"AFB1", "DON", "OTA"}, []string{"AFB2", "ZEA"}, []string{}
	wantTested := [][]string{first, second, first, second, first, none}
	wantPositive := [][]string{{"AFB1"}, none, {"AFB1"}, none, none, none}
	for i, row := range rows {
		if !slices.Equal(row.TestedToxins, wantTested[i]) || !slices.Equal(row.PositiveToxins, wantPositive[i]) {
			t.Errorf("row %d: tested %v, positive %v; want %v and %v", i, row.TestedToxins, row.PositiveToxins, wantTested[i], wantPositive[i])
		}
	}
	for _, pair := range [][2][]string{
		{rows[0].TestedToxins, rows[2].TestedToxins}, {rows[0].TestedToxins, rows[4].TestedToxins},
		{rows[1].TestedToxins, rows[3].TestedToxins}, {rows[0].PositiveToxins, rows[2].PositiveToxins},
	} {
		if &pair[0][0] != &pair[1][0] {
			t.Errorf("%v is in memory twice", pair[0])
		}
	}
}

func TestToxinListsScanEachListOnce(t *testing.T) {
	t.Parallel()
	lists := make(toxinLists)
	var dst []string
	if got := lists.target([]byte("raw"), &dst); got != &dst {
		t.Fatalf("target of a new list = %v, want the slice to scan it into", got)
	}
	lists.keep([]byte("raw"), []string{"AFB1"})
	if got := lists.target([]byte("raw"), &dst); got != nil {
		t.Fatalf("target of a known list = %v, want nil", got)
	}
}

func TestLoadErrors(t *testing.T) {
	pool := openDashboardTestPool(t)
	scope := rbac.ScopeFilter{Scope: rbac.ScopeLabAllSamples}
	// The options have the scope only, so a broken search text stops the second query alone.
	if rows, options, err := NewPGStore(pool).Load(t.Context(), samples.QueryFilter{Scope: scope, Search: "\xff"}); err == nil || rows != nil || options.Regions != nil {
		t.Fatalf("Load with invalid UTF-8 = (%+v, %+v, %v), want an error and nothing else", rows, options, err)
	}
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	store, trace := tracedStore(t, pool, func(string) { cancel() })
	if _, _, err := store.Load(ctx, samples.QueryFilter{Scope: scope}); !errors.Is(err, context.Canceled) || trace.sql[0] != beginMoment {
		t.Fatalf("Load canceled after %q: %v", trace.sql, err)
	}
	if _, _, err := store.Load(t.Context(), samples.QueryFilter{Scope: scope}); err != nil {
		t.Fatalf("Load after a canceled one: %v", err)
	}
}
