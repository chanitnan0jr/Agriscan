package audit

import (
	"cmp"
	"context"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// testDB is a throwaway schema built from the real migrations, so that the log holds only this test's rows.
type testDB struct{ *pgxpool.Pool }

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
	ns := fmt.Sprintf("it_audit_%d", time.Now().UnixNano())
	if _, err := admin.Exec(ctx, `CREATE SCHEMA `+ns); err != nil {
		t.Fatalf("create schema: %v", err)
	}
	t.Cleanup(func() { _, _ = admin.Exec(context.Background(), `DROP SCHEMA `+ns+` CASCADE`) })

	sep := "?"
	if strings.Contains(dsn, "?") {
		sep = "&"
	}
	pool, err := pgxpool.New(ctx, dsn+sep+"search_path="+ns)
	if err != nil {
		t.Fatalf("schema pool: %v", err)
	}
	t.Cleanup(pool.Close)
	db := testDB{pool}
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

func (db testDB) user(t *testing.T, email, name string) (id int64) {
	t.Helper()
	q := `INSERT INTO users (email, name, role) VALUES ($1, $2, 'researcher') RETURNING id`
	if err := db.QueryRow(t.Context(), q, email, name).Scan(&id); err != nil {
		t.Fatalf("seed user: %v", err)
	}
	return id
}

func (db testDB) row(t *testing.T, actor *int64, action Action, resourceType, resourceID, at string) (id int64) {
	t.Helper()
	q := `INSERT INTO audit_logs (actor_id, action, resource_type, resource_id, created_at) VALUES ($1, $2, $3, $4, $5) RETURNING id`
	if err := db.QueryRow(t.Context(), q, actor, action, resourceType, resourceID, at).Scan(&id); err != nil {
		t.Fatalf("seed row: %v", err)
	}
	return id
}

func TestPGStoreList(t *testing.T) {
	db := newTestDB(t)
	store := NewPGStore(db.Pool)
	ann := db.user(t, "ann@lab.th", "Ann")
	bob := db.user(t, "bob@lab.th", "Bob")
	annID, gone := fmt.Sprint(ann), "999999"

	r1 := db.row(t, &ann, SampleCreate, "sample", "S-1", "2026-03-01T10:00:00+07:00")
	r2 := db.row(t, &bob, UserUpdate, "user", annID, "2026-03-02T00:00:00+07:00")
	r3 := db.row(t, &ann, SignIn, "user", annID, "2026-03-02T23:59:59+07:00")
	r4 := db.row(t, nil, SignInFailed, "user", gone, "2026-03-03T00:00:00+07:00")
	r5 := db.row(t, &bob, ExportRecords, "sample", "", "2026-03-04T10:00:00+07:00")
	r6 := db.row(t, &bob, "legacy.thing", "weird", "not-a-number", "2026-03-05T10:00:00+07:00")
	r7 := db.row(t, &bob, SampleUpdate, "sample", "S-1", "2026-03-06T10:00:00+07:00")

	day := func(s string) *time.Time {
		d, err := time.Parse(time.RFC3339, s+"T00:00:00+07:00")
		if err != nil {
			t.Fatalf("day: %v", err)
		}
		return &d
	}
	list := func(q Query) []int64 {
		t.Helper()
		q.Limit = cmp.Or(q.Limit, 100)
		items, err := store.List(t.Context(), q)
		if err != nil {
			t.Fatalf("list %+v: %v", q, err)
		}
		var ids []int64
		for _, it := range items {
			ids = append(ids, it.ID)
		}
		return ids
	}
	samples := []string{string(SampleCreate), string(SampleUpdate)}
	for _, tc := range []struct {
		name string
		q    Query
		want []int64
	}{
		{"all, newest first", Query{}, []int64{r7, r6, r5, r4, r3, r2, r1}},
		{"limit", Query{Limit: 2}, []int64{r7, r6}},
		{"before", Query{Before: r3}, []int64{r2, r1}},
		{"from and until", Query{From: day("2026-03-02"), Until: day("2026-03-03")}, []int64{r3, r2}},
		{"actions", Query{Actions: samples}, []int64{r7, r1}},
		{"actions page across kinds", Query{Actions: samples, Limit: 1}, []int64{r7}},
		{"actions before", Query{Actions: samples, Before: r7}, []int64{r1}},
		{"one item", Query{ResourceType: "sample", ResourceID: "S-1"}, []int64{r7, r1}},
		{"one item and actions", Query{ResourceType: "sample", ResourceID: "S-1", Actions: []string{string(SampleCreate)}}, []int64{r1}},
		{"did and received, once each", Query{UserID: ann}, []int64{r3, r2, r1}},
		{"person and actions", Query{UserID: ann, Actions: []string{string(SignIn), string(UserUpdate)}}, []int64{r3, r2}},
		{"person page", Query{UserID: ann, Before: r3, Limit: 1}, []int64{r2}},
		{"person and item", Query{UserID: ann, ResourceType: "sample", ResourceID: "S-1"}, []int64{r1}},
		{"person and date", Query{UserID: bob, From: day("2026-03-05")}, []int64{r7, r6}},
		{"nobody", Query{UserID: 424242}, nil},
	} {
		if got := list(tc.q); !slices.Equal(got, tc.want) {
			t.Errorf("%s: %v, want %v", tc.name, got, tc.want)
		}
	}

	items, err := store.List(t.Context(), Query{Limit: 100})
	if err != nil {
		t.Fatalf("list: %v", err)
	}
	byID := map[int64]Item{}
	for _, it := range items {
		byID[it.ID] = it
	}
	annP := Person{ID: ann, Name: "Ann", Email: "ann@lab.th"}
	if it := byID[r2]; it.Group != GroupUser || it.Actor == nil || it.Actor.Name != "Bob" || it.Target == nil || *it.Target != annP ||
		string(it.Metadata) != "{}" || it.ResourceID != annID || it.CreatedAt.IsZero() {
		t.Errorf("user row = %+v", it)
	}
	if it := byID[r4]; it.Actor != nil || it.Target != nil || it.Group != GroupSignIn {
		t.Errorf("deleted target, no actor = %+v", it)
	}
	if it := byID[r1]; it.Target != nil || it.Actor == nil || *it.Actor != annP {
		t.Errorf("sample row = %+v", it)
	}
	if it := byID[r6]; it.Group != GroupOther || it.Action != "legacy.thing" || it.Target != nil {
		t.Errorf("unknown action = %+v", it)
	}

	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if _, err := store.List(ctx, Query{Limit: 1}); err == nil || !strings.Contains(err.Error(), "list audit logs") {
		t.Errorf("cancelled = %v", err)
	}
}

// A user row whose resource id is a number that names a sample must not borrow an account as its target.
func TestPGStoreListTargetsOnlyUserRows(t *testing.T) {
	db := newTestDB(t)
	id := db.user(t, "ann@lab.th", "Ann")
	db.row(t, nil, SampleCreate, "sample", fmt.Sprint(id), "2026-03-01T10:00:00+07:00")
	items, err := NewPGStore(db.Pool).List(t.Context(), Query{Limit: 1})
	if err != nil || len(items) != 1 || items[0].Target != nil {
		t.Fatalf("items = %+v err=%v", items, err)
	}
}

func TestPGStoreListResourceExists(t *testing.T) {
	db := newTestDB(t)
	ann := db.user(t, "ann@lab.th", "Ann")
	gone := db.user(t, "gone@lab.th", "Gone")
	for _, sample := range []string{"S-kept", "S-gone", fmt.Sprint(gone)} {
		db.exec(t, `INSERT INTO samples (sample_id, sub_type, region, province) VALUES ($1, 'Maize', 'Central', 'Bangkok')`, sample)
	}
	at := "2026-03-01T10:00:00+07:00"
	want := []struct {
		id     int64
		exists bool
	}{
		{db.row(t, &ann, SampleCreate, "sample", "S-kept", at), true},
		{db.row(t, &ann, SampleDelete, "sample", "S-gone", at), false},
		{db.row(t, &ann, ExportRecords, "sample", "", at), false},
		{db.row(t, &ann, UserUpdate, "user", fmt.Sprint(ann), at), true},
		// A deleted account does not borrow the sample that has its number as an ID.
		{db.row(t, &ann, UserDelete, "user", fmt.Sprint(gone), at), false},
		// Nor does a sample row borrow the account.
		{db.row(t, &ann, SampleUpdate, "sample", fmt.Sprint(ann), at), false},
		{db.row(t, &ann, "legacy.thing", "weird", "S-kept", at), false},
	}
	db.exec(t, `DELETE FROM samples WHERE sample_id = 'S-gone'`)
	db.exec(t, `DELETE FROM users WHERE id = $1`, gone)

	items, err := NewPGStore(db.Pool).List(t.Context(), Query{Limit: 100})
	if err != nil || len(items) != len(want) {
		t.Fatalf("items = %d err=%v", len(items), err)
	}
	for i, w := range want {
		if it := items[len(items)-1-i]; it.ID != w.id || it.ResourceExists != w.exists {
			t.Errorf("row %d (%s %s/%s): exists = %v, want %v", w.id, it.Action, it.ResourceType, it.ResourceID, it.ResourceExists, w.exists)
		}
	}
}
