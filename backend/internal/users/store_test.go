package users

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
)

// testDB is a throwaway schema built from the real migrations: administrator counts, failure triggers and
// renamed columns there cannot touch the shared database or the tests of other packages.
type testDB struct {
	*pgxpool.Pool
	dsn string // connects to the same schema
}

func newTestDB(t *testing.T) testDB {
	t.Helper()
	dsn := cmp.Or(strings.TrimSpace(os.Getenv("DATABASE_URL")), "postgres://agriscan:agriscan@127.0.0.1:5436/agriscan?sslmode=disable")
	ctx := t.Context()
	admin, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Skipf("skipping PG integration test (pool create): %v", err)
	}
	t.Cleanup(admin.Close)
	if err := admin.Ping(ctx); err != nil {
		t.Skipf("skipping PG integration test (db unreachable): %v", err)
	}
	ns := fmt.Sprintf("it_users_%d", time.Now().UnixNano())
	if _, err := admin.Exec(ctx, `CREATE SCHEMA `+ns); err != nil {
		t.Fatalf("create schema: %v", err)
	}
	t.Cleanup(func() { _, _ = admin.Exec(context.Background(), `DROP SCHEMA `+ns+` CASCADE`) })

	sep := "?"
	if strings.Contains(dsn, "?") {
		sep = "&"
	}
	db := testDB{dsn: dsn + sep + "search_path=" + ns}
	if db.Pool, err = pgxpool.New(ctx, db.dsn); err != nil {
		t.Fatalf("schema pool: %v", err)
	}
	t.Cleanup(db.Close)
	files, err := filepath.Glob("../../db/migrations/*.sql") // sorted, so in migration order
	if err != nil || len(files) == 0 {
		t.Fatalf("migrations: %v %v", files, err)
	}
	for _, name := range files {
		raw, err := os.ReadFile(name)
		if err != nil {
			t.Fatalf("read migration: %v", err)
		}
		up, _, _ := strings.Cut(string(raw), "-- +goose Down")
		db.exec(t, up)
	}
	return db
}

func (db testDB) exec(t *testing.T, sql string, args ...any) {
	t.Helper()
	if _, err := db.Exec(t.Context(), sql, args...); err != nil {
		t.Fatalf("exec %s: %v", sql, err)
	}
}

func (db testDB) num(t *testing.T, sql string, args ...any) (n int64) {
	t.Helper()
	if err := db.QueryRow(t.Context(), sql, args...).Scan(&n); err != nil {
		t.Fatalf("query %s: %v", sql, err)
	}
	return n
}

func (db testDB) seed(t *testing.T, email, name string, role rbac.Role) int64 {
	t.Helper()
	return db.num(t, `INSERT INTO users (email, name, role) VALUES ($1, $2, $3) RETURNING id`, email, name, role)
}

func closedStore(t *testing.T, dsn string) *PGStore {
	t.Helper()
	pool, err := pgxpool.New(t.Context(), dsn)
	if err != nil {
		t.Fatalf("closed pool: %v", err)
	}
	pool.Close()
	return NewPGStore(pool)
}

func TestPGStoreListAndGet(t *testing.T) {
	db := newTestDB(t)
	ctx := t.Context()
	store := NewPGStore(db.Pool)

	boss := db.seed(t, "boss@lab.th", "Boss", rbac.RoleAdministrator)
	ann := db.seed(t, "ann@lab.th", "Ann", rbac.RoleResearcher)
	ann2 := db.seed(t, "second.ann@lab.th", "Ann", rbac.RoleResearcher)
	wild := db.seed(t, "percent@lab.th", `50%_\ off`, rbac.RoleResearcher)
	db.exec(t, `UPDATE users SET is_active = FALSE WHERE id = $1`, ann2)
	db.exec(t, `UPDATE users SET password_hash = 'x', temporary_password_expires_at = NOW() WHERE id = $1`, wild)
	db.exec(t, `INSERT INTO samples (sample_id, sub_type, region, province, recorded_by_id) SELECT 'S' || g, 'Rice', 'C', 'P', $1 FROM generate_series(1, 3) g`, ann)
	db.exec(t, `INSERT INTO user_auth_providers (user_id, provider, provider_user_id) VALUES ($1, 'google', 'sub-boss')`, boss)

	ids := func(f ListFilter) (got []int64, total int64) {
		t.Helper()
		f.Page, f.PageSize = max(f.Page, 1), cmp.Or(f.PageSize, 25)
		rows, total, err := store.List(ctx, f)
		if err != nil {
			t.Fatalf("list %+v: %v", f, err)
		}
		for _, u := range rows {
			got = append(got, u.ID)
		}
		return got, total
	}
	for _, tc := range []struct {
		name  string
		f     ListFilter
		want  []int64
		total int64
	}{
		{"ordered by name then id", ListFilter{}, []int64{wild, ann, ann2, boss}, 4},
		{"second page", ListFilter{Page: 2, PageSize: 3}, []int64{boss}, 4},
		{"search name, any case", ListFilter{Search: "aNN"}, []int64{ann, ann2}, 2},
		{"search email", ListFilter{Search: "boss@"}, []int64{boss}, 1},
		{"percent is literal", ListFilter{Search: "%"}, []int64{wild}, 1},
		{"underscore and backslash are literal", ListFilter{Search: `_\`}, []int64{wild}, 1},
		{"role", ListFilter{Role: "administrator"}, []int64{boss}, 1},
		{"active", ListFilter{Status: StatusActive}, []int64{wild, ann, boss}, 3},
		{"inactive", ListFilter{Status: StatusInactive}, []int64{ann2}, 1},
		{"no match", ListFilter{Search: "nobody"}, nil, 0},
	} {
		if got, total := ids(tc.f); !slices.Equal(got, tc.want) || total != tc.total {
			t.Errorf("%s: ids = %v total = %d, want %v %d", tc.name, got, total, tc.want, tc.total)
		}
	}

	u, err := store.Get(ctx, ann)
	if err != nil || u.Email != "ann@lab.th" || u.Name != "Ann" || u.Role != rbac.RoleResearcher || !u.IsActive ||
		u.SampleCount != 3 || u.Deletable || u.GoogleLinked || u.MustChangePassword || u.HasPassword || u.CreatedAt.IsZero() || u.UpdatedAt.IsZero() {
		t.Fatalf("ann = %+v err=%v", u, err)
	}
	if u, _ = store.Get(ctx, boss); !u.GoogleLinked || u.Deletable {
		t.Fatalf("a linked account = %+v", u)
	}
	if u, _ = store.Get(ctx, wild); !u.MustChangePassword || !u.HasPassword || !u.Deletable || u.GoogleLinked || u.SampleCount != 0 {
		t.Fatalf("an unused account = %+v", u)
	}
	if _, err := store.Get(ctx, 999999); !errors.Is(err, ErrNotFound) {
		t.Fatalf("unknown id = %v", err)
	}

	// Every kind of reference makes an account used.
	for name, sql := range map[string]string{
		"updated a sample": `UPDATE samples SET updated_by_id = $1 WHERE sample_id = 'S1'`,
		"approved a step":  `INSERT INTO sample_process_logs (sample_id, state, conducted_by_id) SELECT id, 'registered', $1 FROM samples LIMIT 1`,
		"imported a file":  `INSERT INTO import_jobs (user_id, filename, file_sha256, mode, file_data, total_rows) VALUES ($1, 'a.csv', '', 'update', '', 0)`,
		"acted in audit":   `INSERT INTO audit_logs (actor_id, action, resource_type) VALUES ($1, 'x', 'user')`,
		"has a session":    `INSERT INTO user_sessions (user_id, expires_at) VALUES ($1, NOW())`,
		"signed in":        `INSERT INTO audit_logs (actor_id, action, resource_type, resource_id) VALUES ($1, 'auth.sign_in', 'user', $1::bigint::text)`,
	} {
		id := db.seed(t, fmt.Sprintf("used-%d@lab.th", time.Now().UnixNano()), name, rbac.RoleResearcher)
		db.exec(t, sql, id)
		if u, err := store.Get(ctx, id); err != nil || u.Deletable {
			t.Errorf("%s: deletable = %v err=%v", name, u.Deletable, err)
		}
	}

	// A refused sign-in names the account but nobody acted: it does not count as use.
	tried := db.seed(t, "tried@lab.th", "Tried", rbac.RoleResearcher)
	db.exec(t, `INSERT INTO audit_logs (actor_id, action, resource_type, resource_id) VALUES (NULL, 'auth.sign_in_failed', 'user', $1::bigint::text)`, tried)
	if u, err := store.Get(ctx, tried); err != nil || !u.Deletable {
		t.Errorf("failed sign-in only: deletable = %v err=%v", u.Deletable, err)
	}
	if err := store.Delete(ctx, tried, boss); err != nil {
		t.Errorf("delete after failed sign-ins: %v", err)
	}

	if _, _, err := closedStore(t, db.dsn).List(ctx, ListFilter{Page: 1, PageSize: 1}); err == nil || !strings.Contains(err.Error(), "count users") {
		t.Errorf("count error = %v", err)
	}
	if _, err := closedStore(t, db.dsn).Get(ctx, ann); err == nil || !strings.Contains(err.Error(), "get user") {
		t.Errorf("get error = %v", err)
	}
	db.exec(t, `ALTER TABLE samples RENAME TO samples_hidden`)
	if _, _, err := store.List(ctx, ListFilter{Page: 1, PageSize: 1}); err == nil || !strings.Contains(err.Error(), "list users") {
		t.Errorf("list error = %v", err)
	}
}

// TestEveryUserForeignKeyIsCovered fails when a migration adds a reference to users(id) that neverUsed ignores,
// which would let Delete remove an account that data still points at.
func TestEveryUserForeignKeyIsCovered(t *testing.T) {
	db := newTestDB(t)
	var want []string
	err := db.QueryRow(t.Context(), `
		SELECT array_agg(DISTINCT c.relname || '.' || a.attname)
		FROM pg_constraint f
		JOIN pg_class c ON c.oid = f.conrelid
		JOIN pg_attribute a ON a.attrelid = f.conrelid AND a.attnum = ANY (f.conkey)
		WHERE f.contype = 'f' AND f.confrelid = 'users'::regclass`).Scan(&want)
	if err != nil {
		t.Fatalf("foreign keys: %v", err)
	}
	var covered []string
	// ">= u.id" is half of the range form of an equality, used on the audit log.
	for _, sub := range regexp.MustCompile(`FROM (\w+) (\w+) WHERE ([^)]*)\)`).FindAllStringSubmatch(neverUsed, -1) {
		table, alias, where := sub[1], sub[2], sub[3]
		for _, col := range regexp.MustCompile(`\b`+alias+`\.(\w+) >?= u\.id`).FindAllStringSubmatch(where, -1) {
			covered = append(covered, table+"."+col[1])
		}
	}
	slices.Sort(want)
	slices.Sort(covered)
	if !slices.Equal(covered, want) {
		t.Fatalf("neverUsed covers %v, but the foreign keys to users(id) are %v", covered, want)
	}
}
