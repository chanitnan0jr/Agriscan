package main

import (
	"bytes"
	"context"
	"os"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/agriscan-pro/agriscan/backend/internal/testdb"
)

func TestRunImportLegacy(t *testing.T) {
	ctx := t.Context()
	_, destDSN := testdb.New(t)
	runCmd := func(args ...string) (string, error) {
		var out bytes.Buffer
		err := runImportLegacy(ctx, args, &out)
		return out.String(), err
	}

	if out, err := runCmd("-nope"); err == nil || err.Error() != importLegacyUsage || out != "" {
		t.Fatalf("unknown flag: out=%q err=%v", out, err)
	}
	if out, err := runCmd("extra"); err == nil || err.Error() != importLegacyUsage || out != "" {
		t.Fatalf("extra arg: out=%q err=%v", out, err)
	}

	t.Setenv("DATABASE_URL", "")
	t.Setenv("LEGACY_DATABASE_URL", "postgres://legacy")
	if _, err := runCmd(); err == nil || err.Error() != "DATABASE_URL is required" {
		t.Fatalf("missing dest: %v", err)
	}
	t.Setenv("DATABASE_URL", "postgres://ours")
	t.Setenv("LEGACY_DATABASE_URL", "")
	if _, err := runCmd(); err == nil || err.Error() != "LEGACY_DATABASE_URL is required" {
		t.Fatalf("missing legacy: %v", err)
	}

	secret := "postgres://agriscan:super-secret-password@127.0.0.1:1/none?sslmode=disable"
	t.Setenv("DATABASE_URL", secret)
	t.Setenv("LEGACY_DATABASE_URL", secret)
	_, err := runCmd()
	if err == nil {
		t.Fatal("expected connect error")
	}
	if strings.Contains(err.Error(), "super-secret-password") || strings.Contains(err.Error(), secret) {
		t.Fatalf("DSN leaked in error: %v", err)
	}

	t.Setenv("DATABASE_URL", destDSN)
	t.Setenv("LEGACY_DATABASE_URL", destDSN)
	if _, err := runCmd(); err == nil {
		t.Fatal("a destination without the old tables must fail the trial")
	} else if strings.Contains(err.Error(), destDSN) {
		t.Fatalf("DSN leaked: %v", err)
	}

	if hideDSN(nil, "x") != nil {
		t.Fatal("nil error")
	}
	plain := hideDSN(errString("plain"), "secret")
	if plain.Error() != "plain" {
		t.Fatalf("unrelated error changed: %v", plain)
	}
	hidden := hideDSN(errString("cannot use secret here"), "secret")
	if strings.Contains(hidden.Error(), "secret") || !strings.Contains(hidden.Error(), "[redacted]") {
		t.Fatalf("secret not hidden: %v", hidden)
	}

	t.Setenv("DATABASE_URL", destDSN)
	t.Setenv("LEGACY_DATABASE_URL", "postgres://agriscan:agriscan@127.0.0.1:1/none?sslmode=disable")
	if _, err := runCmd(); err == nil {
		t.Fatal("legacy connect: expected an error")
	} else if strings.Contains(err.Error(), "127.0.0.1:1") && strings.Contains(err.Error(), "agriscan:agriscan") {
		t.Fatalf("legacy DSN leaked: %v", err)
	}

	t.Setenv("DATABASE_URL", "://bad-dest")
	t.Setenv("LEGACY_DATABASE_URL", destDSN)
	if _, err := runCmd(); err == nil || !strings.Contains(err.Error(), "connect destination") {
		t.Fatalf("dest connect: %v", err)
	}
	t.Setenv("DATABASE_URL", destDSN)
	t.Setenv("LEGACY_DATABASE_URL", "://bad-legacy")
	if _, err := runCmd(); err == nil || !strings.Contains(err.Error(), "connect legacy") {
		t.Fatalf("legacy parse: %v", err)
	}

	legacyDSN := attachLegacySchema(t, destDSN)
	t.Setenv("DATABASE_URL", destDSN)
	t.Setenv("LEGACY_DATABASE_URL", legacyDSN)
	out, err := runCmd()
	if err != nil {
		t.Fatalf("trial: %v", err)
	}
	if !strings.HasPrefix(out, "Trial run: nothing was written. Run again with -write after a backup.") || strings.Contains(out, destDSN) || strings.Contains(out, legacyDSN) {
		t.Fatalf("trial output: %q", out)
	}
	out, err = runCmd("-write")
	if err != nil || !strings.HasPrefix(out, "Write run:") {
		t.Fatalf("write: out=%q err=%v", out, err)
	}
}

func attachLegacySchema(t *testing.T, destDSN string) string {
	t.Helper()
	base := destDSN
	if i := strings.Index(base, "&search_path="); i >= 0 {
		base = base[:i]
	}
	schema := "lg_cmd_" + strings.ToLower(strings.ReplaceAll(t.Name(), "/", "_"))
	admin, err := pgxpool.New(t.Context(), base)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(admin.Close)
	sql, err := os.ReadFile("../../internal/legacydata/testdata/legacy_schema.sql")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := admin.Exec(t.Context(), "CREATE SCHEMA "+schema+"; SET search_path TO "+schema+";\n"+string(sql)); err != nil {
		t.Fatalf("legacy schema: %v", err)
	}
	t.Cleanup(func() { _, _ = admin.Exec(context.Background(), "DROP SCHEMA IF EXISTS "+schema+" CASCADE") })
	sep := "?"
	if strings.Contains(base, "?") {
		sep = "&"
	}
	return base + sep + "search_path=" + schema
}

type errString string

func (e errString) Error() string { return string(e) }
