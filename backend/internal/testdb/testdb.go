// Package testdb gives a test a PostgreSQL schema of its own. Only tests import it.
package testdb

import (
	"cmp"
	"context"
	"crypto/rand"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
)

const defaultDSN = "postgres://agriscan:agriscan@127.0.0.1:5436/agriscan?sslmode=disable" // #nosec G101 -- the public default of the local Compose file

// New applies every migration to a new schema of the DATABASE_URL server and returns a pool and a DSN that see only
// that schema. The schema is dropped when the test ends. Rows, triggers and locks of one test cannot reach another
// test, a second run of the same test, or the data of a developer.
//
// The calling package has to sit two folders below backend, such as internal/samples. Without a server the test is
// skipped, and scripts/verify.sh then fails on coverage.
func New(t testing.TB) (*pgxpool.Pool, string) {
	t.Helper()
	up := migrations(t)
	dsn := cmp.Or(strings.TrimSpace(os.Getenv("DATABASE_URL")), defaultDSN)
	sep := "?"
	if strings.Contains(dsn, "?") {
		sep = "&"
	}
	schema := "it_" + strings.ToLower(rand.Text())
	dsn += sep + "search_path=" + schema

	pool, err := pgxpool.New(t.Context(), dsn)
	if err == nil {
		t.Cleanup(pool.Close)
		err = pool.Ping(t.Context())
	}
	if err != nil {
		t.Skipf("no PostgreSQL at DATABASE_URL: %v", err)
	}
	t.Cleanup(func() { _, _ = pool.Exec(context.Background(), "DROP SCHEMA IF EXISTS "+schema+" CASCADE") })
	if _, err := pool.Exec(t.Context(), "CREATE SCHEMA "+schema+";\n"+up); err != nil {
		t.Fatalf("apply migrations: %v", err)
	}
	return pool, dsn
}

// migrations joins the Up part of every migration, in order.
func migrations(t testing.TB) string {
	t.Helper()
	const dir = "../../db/migrations"
	files, _ := filepath.Glob(dir + "/*.sql") // sorted; only a malformed pattern gives an error
	if len(files) == 0 {
		t.Fatalf("no migrations in %s", dir)
	}
	var all strings.Builder
	for _, name := range files {
		raw, err := os.ReadFile(name) // #nosec G304 -- the project's own migration files
		if err != nil {
			t.Fatalf("read migration: %v", err)
		}
		up, _, _ := strings.Cut(string(raw), "-- +goose Down")
		all.WriteString(up + "\n")
	}
	return all.String()
}
