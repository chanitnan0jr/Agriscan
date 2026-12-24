package main

import (
	"bytes"
	"cmp"
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/agriscan-pro/agriscan/backend/internal/auth"
)

// newTestSchema applies the real migrations to a throwaway schema, so that the test depends on no account of
// the shared database. It returns a pool and a DSN that both see only that schema.
func newTestSchema(t *testing.T) (*pgxpool.Pool, string) {
	t.Helper()
	dsn := cmp.Or(strings.TrimSpace(os.Getenv("DATABASE_URL")), testSyntheticDSN)
	ctx := t.Context()
	admin, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Skipf("skipping PG integration test (pool create): %v", err)
	}
	t.Cleanup(admin.Close)
	if err := admin.Ping(ctx); err != nil {
		t.Skipf("skipping PG integration test (db unreachable): %v", err)
	}
	ns := fmt.Sprintf("it_cmd_%d", time.Now().UnixNano())
	if _, err := admin.Exec(ctx, `CREATE SCHEMA `+ns); err != nil {
		t.Fatalf("create schema: %v", err)
	}
	t.Cleanup(func() { _, _ = admin.Exec(context.Background(), `DROP SCHEMA `+ns+` CASCADE`) })

	sep := "?"
	if strings.Contains(dsn, "?") {
		sep = "&"
	}
	scoped := dsn + sep + "search_path=" + ns
	pool, err := pgxpool.New(ctx, scoped)
	if err != nil {
		t.Fatalf("schema pool: %v", err)
	}
	t.Cleanup(pool.Close)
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
		if _, err := pool.Exec(ctx, up); err != nil {
			t.Fatalf("apply %s: %v", name, err)
		}
	}
	return pool, scoped
}

// waitForLockWaiters returns once n connections named app are blocked on a lock.
func waitForLockWaiters(t *testing.T, pool *pgxpool.Pool, app string, n int) {
	t.Helper()
	deadline := time.Now().Add(10 * time.Second)
	for waiting := 0; waiting < n; time.Sleep(5 * time.Millisecond) {
		if time.Now().After(deadline) {
			t.Fatalf("only %d of %d callers reached the lock", waiting, n)
		}
		q := `SELECT COUNT(*) FROM pg_stat_activity WHERE application_name = $1 AND wait_event_type = 'Lock'`
		if err := pool.QueryRow(t.Context(), q, app).Scan(&waiting); err != nil {
			t.Fatalf("waiting callers: %v", err)
		}
	}
}

func TestRunCreateAdmin(t *testing.T) {
	pool, dsn := newTestSchema(t)
	ctx := t.Context()

	runCmd := func(args ...string) (stdout, stderr string, err error) {
		var out, errOut bytes.Buffer
		err = runCreateAdmin(ctx, args, &out, &errOut)
		return out.String(), errOut.String(), err
	}
	count := func(q string) (n int) {
		if err := pool.QueryRow(ctx, q).Scan(&n); err != nil {
			t.Fatalf("count: %v", err)
		}
		return n
	}

	t.Setenv("DATABASE_URL", dsn)
	for name, args := range map[string][]string{
		"no flags": nil, "no name": {"-email", "a@lab.th"}, "blank email": {"-email", " ", "-name", "A"},
		"unknown flag": {"-nope"}, "extra argument": {"-email", "a@lab.th", "-name", "A", "extra"},
	} {
		if out, _, err := runCmd(args...); err == nil || err.Error() != createAdminUsage || out != "" {
			t.Errorf("%s: out=%q err=%v, want the usage error", name, out, err)
		}
	}
	if _, _, err := runCmd("-email", "not-an-email", "-name", "A"); err == nil || !strings.Contains(err.Error(), "create administrator: email must be") {
		t.Fatalf("invalid email: %v", err)
	}
	t.Setenv("DATABASE_URL", "")
	if _, _, err := runCmd("-email", "a@lab.th", "-name", "A"); err == nil || err.Error() != "DATABASE_URL is required" {
		t.Fatalf("missing DSN: %v", err)
	}
	t.Setenv("DATABASE_URL", "://invalid-dsn")
	if _, _, err := runCmd("-email", "a@lab.th", "-name", "A"); err == nil || !strings.Contains(err.Error(), "connect db") {
		t.Fatalf("bad DSN: %v", err)
	}
	if count(`SELECT COUNT(*) FROM users`) != 0 {
		t.Fatal("a refused run created an account")
	}

	t.Setenv("DATABASE_URL", dsn)
	out, msg, err := runCmd("-email", " First@Lab.th ", "-name", "First Admin")
	if err != nil {
		t.Fatalf("create: %v", err)
	}
	password := strings.TrimSuffix(out, "\n")
	var hash, role, source string
	var expiresIn float64
	var actor *int64
	err = pool.QueryRow(ctx, `SELECT u.password_hash, u.role, EXTRACT(EPOCH FROM u.temporary_password_expires_at - NOW()), a.actor_id, a.metadata->>'source'
		FROM users u JOIN audit_logs a ON a.resource_id = u.id::text AND a.action = 'user.create' WHERE u.email = 'First@Lab.th'`).Scan(&hash, &role, &expiresIn, &actor, &source)
	if err != nil || role != "administrator" || actor != nil || source != "cli" || expiresIn < 71*3600 || expiresIn > 72*3600+60 || !auth.VerifyPassword(password, hash) {
		t.Fatalf("stored account: role=%q actor=%v source=%q expiresIn=%v err=%v", role, actor, source, expiresIn, err)
	}
	if strings.Contains(msg, password) || !strings.Contains(msg, "created administrator First@Lab.th") || strings.Contains(out, "created") {
		t.Fatalf("the password goes to stdout only and the message to stderr: stdout lines=%d stderr=%q", strings.Count(out, "\n"), msg)
	}

	// Nobody has taken over yet: a second run replaces the pending administrator and says so.
	if strings.Contains(msg, "replaced the pending") {
		t.Fatalf("the first run replaced nothing: %q", msg)
	}
	out, msg, err = runCmd("-email", "second@lab.th", "-name", "Second")
	if err != nil || !strings.Contains(msg, "replaced the pending administrator") || strings.Contains(msg, strings.TrimSuffix(out, "\n")) {
		t.Fatalf("second run: err=%v stderr=%q", err, msg)
	}
	if count(`SELECT COUNT(*) FROM users WHERE is_active`) != 1 || count(`SELECT COUNT(*) FROM users`) != 2 {
		t.Fatal("the second run must leave exactly one active administrator")
	}

	if _, err := pool.Exec(ctx, `UPDATE users SET temporary_password_expires_at = NULL WHERE is_active`); err != nil {
		t.Fatalf("take over: %v", err)
	}
	if out, _, err := runCmd("-email", "third@lab.th", "-name", "Third"); err == nil || !strings.Contains(err.Error(), "already exists") || out != "" {
		t.Fatalf("established: out=%q err=%v", out, err)
	}
	if count(`SELECT COUNT(*) FROM users`) != 2 {
		t.Fatal("the refused run created an account")
	}
}

func TestRunCreateAdminParallelRunsLeaveOne(t *testing.T) {
	pool, dsn := newTestSchema(t)
	ctx := t.Context()
	app := fmt.Sprintf("it-create-admin-%d", time.Now().UnixNano())
	t.Setenv("DATABASE_URL", dsn+"&application_name="+app)

	// A SHARE lock lets the runs read users but not insert, so both are inside their transaction together.
	hold, err := pool.Begin(ctx)
	if err != nil {
		t.Fatalf("hold: %v", err)
	}
	defer func() { _ = hold.Rollback(context.Background()) }()
	if _, err := hold.Exec(ctx, `LOCK TABLE users IN SHARE MODE`); err != nil {
		t.Fatalf("lock users: %v", err)
	}
	var errs [2]error
	var wg sync.WaitGroup
	for i, email := range []string{"one@lab.th", "two@lab.th"} {
		wg.Go(func() {
			var out, errOut bytes.Buffer
			errs[i] = runCreateAdmin(ctx, []string{"-email", email, "-name", "Admin"}, &out, &errOut)
		})
	}
	waitForLockWaiters(t, pool, app, len(errs))
	if err := hold.Rollback(ctx); err != nil {
		t.Fatalf("release: %v", err)
	}
	wg.Wait()

	var active, all int
	q := `SELECT COUNT(*) FILTER (WHERE is_active), COUNT(*) FROM users`
	if err := pool.QueryRow(ctx, q).Scan(&active, &all); err != nil || active != 1 || all != 2 {
		t.Fatalf("active = %d of %d err=%v (errors %v), want exactly 1 of 2", active, all, err, errs)
	}
	if errs[0] != nil || errs[1] != nil {
		t.Fatalf("the later run replaces the earlier one: %v", errs)
	}
}
