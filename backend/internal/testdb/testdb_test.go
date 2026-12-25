package testdb

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
)

func count(t *testing.T, pool *pgxpool.Pool, sql string, args ...any) (n int) {
	t.Helper()
	if err := pool.QueryRow(context.Background(), sql, args...).Scan(&n); err != nil {
		t.Fatalf("%s: %v", sql, err)
	}
	return n
}

func TestNewKeepsTestsApart(t *testing.T) {
	var gone string
	a, dsn := New(t)
	t.Run("a second test", func(t *testing.T) {
		b, _ := New(t)
		if err := b.QueryRow(t.Context(), `SELECT current_schema()`).Scan(&gone); err != nil {
			t.Fatal(err)
		}
		if _, err := b.Exec(t.Context(), `INSERT INTO users (email, name, role) VALUES ('b@lab.th', 'B', 'researcher')`); err != nil {
			t.Fatal(err)
		}
		if n := count(t, a, `SELECT count(*) FROM users`); n != 0 {
			t.Fatalf("the first schema sees %d users of the second", n)
		}
	})
	const schemas = `SELECT count(*) FROM pg_namespace WHERE nspname = $1`
	if n := count(t, a, schemas, gone); n != 0 {
		t.Fatalf("schema %s is still there after its test", gone)
	}

	// The DSN leads to the same schema, and every migration is in it.
	again, err := pgxpool.New(t.Context(), dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer again.Close()
	var one, two string
	_ = a.QueryRow(t.Context(), `SELECT current_schema()`).Scan(&one)
	_ = again.QueryRow(t.Context(), `SELECT current_schema()`).Scan(&two)
	if one == "" || one != two {
		t.Fatalf("pool is on %q, DSN on %q", one, two)
	}
	if n := count(t, a, `SELECT count(*) FROM pg_tables WHERE schemaname = $1 AND tablename IN ('samples', 'import_jobs', 'user_sessions')`, one); n != 3 {
		t.Fatalf("%d of 3 tables found in %s", n, one)
	}
}

// recorder stands in for a test that New ends.
type recorder struct {
	testing.TB
	said string
}

func (r *recorder) Skipf(format string, args ...any)  { r.end("skip: "+format, args) }
func (r *recorder) Fatalf(format string, args ...any) { r.end("fatal: "+format, args) }
func (r *recorder) end(format string, args []any) {
	r.said = fmt.Sprintf(format, args...)
	panic(r)
}

func TestNewSaysWhyItCannotStart(t *testing.T) {
	workDir := func(files map[string]string) string {
		root := t.TempDir()
		for name, body := range files {
			path := filepath.Join(root, "db", "migrations", name)
			if err := os.MkdirAll(filepath.Dir(path), 0o750); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(path, []byte(body), 0o600); err != nil {
				t.Fatal(err)
			}
		}
		pkg := filepath.Join(root, "internal", "pkg")
		if err := os.MkdirAll(pkg, 0o750); err != nil {
			t.Fatal(err)
		}
		return pkg
	}
	for _, tt := range []struct {
		name, dsn, dir, want string
	}{
		{"no server", "postgres://127.0.0.1:1/x?sslmode=disable&connect_timeout=1", ".", "skip: no PostgreSQL at DATABASE_URL"},
		{"a DSN that is not one", "://", ".", "skip: no PostgreSQL at DATABASE_URL"},
		{"no migrations", "", workDir(nil), "fatal: no migrations in ../../db/migrations"},
		{"a migration that cannot be read", "", workDir(map[string]string{"1.sql/x": ""}), "fatal: read migration"},
		{"a broken migration", "", workDir(map[string]string{"1.sql": "CREATE TABLE ("}), "fatal: apply migrations"},
	} {
		t.Run(tt.name, func(t *testing.T) {
			if tt.dsn != "" {
				t.Setenv("DATABASE_URL", tt.dsn)
			}
			t.Chdir(tt.dir)
			r := &recorder{TB: t}
			defer func() {
				if recover() != r || !strings.HasPrefix(r.said, tt.want) {
					t.Fatalf("New said %q, want %q", r.said, tt.want)
				}
			}()
			New(r)
		})
	}
}
