package weather

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
	"github.com/agriscan-pro/agriscan/backend/internal/samples"
)

func openWeatherTestPool(t *testing.T) *pgxpool.Pool {
	t.Helper()
	dsn := cmp.Or(strings.TrimSpace(os.Getenv("DATABASE_URL")), "postgres://agriscan:agriscan@127.0.0.1:5436/agriscan?sslmode=disable")
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()

	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Skipf("skipping PG integration test (pool create): %v", err)
	}
	t.Cleanup(pool.Close)
	if err := pool.Ping(ctx); err != nil {
		t.Skipf("skipping PG integration test (db unreachable): %v", err)
	}
	return pool
}

func TestPGStoreIntegration(t *testing.T) {
	pool := openWeatherTestPool(t)
	ctx := t.Context()
	ns := fmt.Sprintf("IT-WEA-%d", time.Now().UnixNano())

	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM external_weather_cache WHERE cache_key LIKE $1`, ns+"%")
		_, _ = pool.Exec(context.Background(), `DELETE FROM samples WHERE sample_id LIKE $1`, ns+"%")
		_, _ = pool.Exec(context.Background(), `DELETE FROM users WHERE email LIKE $1`, strings.ToLower(ns+"%"))
	})

	var userAID, userBID int64
	if err := pool.QueryRow(ctx, `INSERT INTO users (email, name, role, is_active) VALUES ($1, 'Wea A', 'researcher', TRUE) RETURNING id`, strings.ToLower(ns+"-a@lab.th")).Scan(&userAID); err != nil {
		t.Fatalf("seed user A: %v", err)
	}
	if err := pool.QueryRow(ctx, `INSERT INTO users (email, name, role, is_active) VALUES ($1, 'Wea B', 'researcher', TRUE) RETURNING id`, strings.ToLower(ns+"-b@lab.th")).Scan(&userBID); err != nil {
		t.Fatalf("seed user B: %v", err)
	}

	if _, err := pool.Exec(ctx, `
		INSERT INTO samples (sample_id, food_feed_type, sub_type, region, province, collection_date, status, recorded_by_id)
		VALUES
			($1, 'food', 'Corn', 'North', 'Chiang Mai', '2026-03-01', 'completed', $4),
			($2, 'food', 'Corn', 'North', 'Chiang Mai', '2026-03-15', 'completed', $4),
			($3, 'food', 'Rice', 'Central', 'Bangkok', '2026-03-20', 'completed', $5)
	`, ns+"-1", ns+"-2", ns+"-3", userAID, userBID); err != nil {
		t.Fatalf("seed samples: %v", err)
	}

	store := NewPGStore(pool)

	// 1. Fail-closed on invalid scope.
	if _, _, err := store.ResolveScopeStats(ctx, samples.QueryFilter{Scope: rbac.ScopeFilter{ActorID: 0, Scope: rbac.ScopeOwnSamples}}); !errors.Is(err, samples.ErrScopeForbidden) {
		t.Fatalf("expected ErrScopeForbidden, got %v", err)
	}

	// 2. Researcher A sees topProvince = Chiang Mai and maxDate = 2026-03-15.
	topProv, maxDate, err := store.ResolveScopeStats(ctx, samples.QueryFilter{
		Scope: rbac.ScopeFilter{ActorID: userAID, Scope: rbac.ScopeOwnSamples},
	})
	if err != nil || topProv != "Chiang Mai" || maxDate == nil || maxDate.Format(time.DateOnly) != "2026-03-15" {
		t.Fatalf("ResolveScopeStats userA = (%q, %v, %v), want (Chiang Mai, 2026-03-15, nil)", topProv, maxDate, err)
	}

	// 3. Empty match returns ("", nil, nil).
	topProv, maxDate, err = store.ResolveScopeStats(ctx, samples.QueryFilter{
		Scope:  rbac.ScopeFilter{ActorID: userAID, Scope: rbac.ScopeOwnSamples},
		Region: []string{"South"},
	})
	if err != nil || topProv != "" || maxDate != nil {
		t.Fatalf("ResolveScopeStats empty = (%q, %v, %v), want ('', nil, nil)", topProv, maxDate, err)
	}

	// 3b. Repeated filter values: OR within a field, and own_samples scope is never widened by them.
	adminScope := rbac.ScopeFilter{ActorID: userAID, Scope: rbac.ScopeLabAllSamples}
	for _, tc := range []struct {
		name     string
		filter   samples.QueryFilter
		wantProv string
		wantMax  string
	}{
		{"province OR", samples.QueryFilter{Scope: adminScope, Search: ns, Province: []string{"Bangkok", "Chiang Mai"}}, "Chiang Mai", "2026-03-20"},
		{"region OR", samples.QueryFilter{Scope: adminScope, Search: ns, Region: []string{"Central", "North"}}, "Chiang Mai", "2026-03-20"},
		{"single of two", samples.QueryFilter{Scope: adminScope, Search: ns, Province: []string{"Bangkok", "Nowhere"}}, "Bangkok", "2026-03-20"},
		{"own scope not widened", samples.QueryFilter{Scope: rbac.ScopeFilter{ActorID: userAID, Scope: rbac.ScopeOwnSamples}, Province: []string{"Bangkok", "Chiang Mai"}}, "Chiang Mai", "2026-03-15"},
		{"own scope other owner only", samples.QueryFilter{Scope: rbac.ScopeFilter{ActorID: userBID, Scope: rbac.ScopeOwnSamples}, Region: []string{"North", "Central"}}, "Bangkok", "2026-03-20"},
	} {
		prov, maxD, err := store.ResolveScopeStats(ctx, tc.filter)
		if err != nil || prov != tc.wantProv || maxD == nil || maxD.Format(time.DateOnly) != tc.wantMax {
			t.Errorf("%s: got (%q, %v, %v), want (%q, %s)", tc.name, prov, maxD, err, tc.wantProv, tc.wantMax)
		}
	}

	// 4. Cache miss -> Upsert -> Cache hit -> Conflict update.
	cacheKey := ns + "-key"
	got, err := store.GetCache(ctx, cacheKey)
	if err != nil || got != nil {
		t.Fatalf("GetCache miss = (%+v, %v), want (nil, nil)", got, err)
	}

	exp1 := time.Now().UTC().Add(time.Hour).Truncate(time.Second)
	if err := store.UpsertCache(ctx, cacheKey, []byte(`{"summary":{"precipitation_total_mm":1.5}}`), exp1); err != nil {
		t.Fatalf("UpsertCache insert: %v", err)
	}
	got, err = store.GetCache(ctx, cacheKey)
	if err != nil || got == nil || !strings.Contains(string(got.Payload), "1.5") {
		t.Fatalf("GetCache after insert = (%+v, %v)", got, err)
	}

	exp2 := exp1.Add(2 * time.Hour)
	if err := store.UpsertCache(ctx, cacheKey, []byte(`{"summary":{"precipitation_total_mm":4.2}}`), exp2); err != nil {
		t.Fatalf("UpsertCache update: %v", err)
	}
	got, err = store.GetCache(ctx, cacheKey)
	if err != nil || got == nil || !strings.Contains(string(got.Payload), "4.2") || !got.ExpiresAt.Equal(exp2) {
		t.Fatalf("GetCache after update = (%+v, %v), want exp=%v", got, err, exp2)
	}

	// 5. Invalid JSON payload & cancelled context errors.
	if err := store.UpsertCache(ctx, cacheKey, []byte(`{invalid-json`), exp2); err == nil {
		t.Fatal("expected invalid JSONB error on UpsertCache")
	}

	canceledCtx, cancel := context.WithCancel(ctx)
	cancel()
	if _, _, err := store.ResolveScopeStats(canceledCtx, samples.QueryFilter{
		Scope: rbac.ScopeFilter{ActorID: userAID, Scope: rbac.ScopeOwnSamples},
	}); err == nil {
		t.Fatal("expected canceled context error on ResolveScopeStats")
	}
	if _, err := store.GetCache(canceledCtx, cacheKey); err == nil {
		t.Fatal("expected canceled context error on GetCache")
	}
}
