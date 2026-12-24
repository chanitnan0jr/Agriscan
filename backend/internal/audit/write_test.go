package audit

import (
	"strings"
	"testing"
)

func TestWriteAndWriteUser(t *testing.T) {
	db := newTestDB(t)
	ctx := t.Context()
	ann := db.user(t, "ann@lab.th", "Ann")

	if err := Write(ctx, db.Pool, Entry{ActorID: &ann, Action: SampleCreate, ResourceType: ResourceSample, ResourceID: "S-1", Metadata: map[string]int{"n": 2}}); err != nil {
		t.Fatalf("write: %v", err)
	}
	tx, err := db.Begin(ctx)
	if err != nil {
		t.Fatalf("begin: %v", err)
	}
	if err := WriteUser(ctx, tx, nil, UserUpdate, ann, struct {
		Source string `json:"source"`
	}{"cli"}); err != nil {
		t.Fatalf("write user: %v", err)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatalf("commit: %v", err)
	}
	var got string
	q := `SELECT string_agg(concat_ws(' ', actor_id::text, action, resource_type, resource_id, metadata::text), '; ' ORDER BY id) FROM audit_logs`
	if err := db.QueryRow(ctx, q).Scan(&got); err != nil {
		t.Fatalf("read: %v", err)
	}
	want := strings.ReplaceAll(`A sample.create sample S-1 {"n": 2}; user.update user A {"source": "cli"}`, "A", "1")
	if got != want {
		t.Fatalf("rows = %q, want %q", got, want)
	}
	// An action the catalog lacks reaches no database: there is none to call here.
	for _, unknown := range []Action{"toxin.purge", ""} {
		if err := Write(ctx, nil, Entry{Action: unknown}); err == nil || !strings.Contains(err.Error(), "not in the catalog") {
			t.Fatalf("%q = %v", unknown, err)
		}
	}
	// Metadata that cannot be encoded is refused, not stored empty.
	if err := Write(ctx, db.Pool, Entry{Action: SampleCreate, Metadata: func() {}}); err == nil || !strings.Contains(err.Error(), "insert audit log") {
		t.Fatalf("unencodable = %v", err)
	}
}

func TestWriteSignInFailure(t *testing.T) {
	db := newTestDB(t)
	ctx := t.Context()
	ann := db.user(t, "ann@lab.th", "Ann")
	// Record, per inserted row, the commit mode in force when it was written.
	db.exec(t, `CREATE TABLE seen (mode TEXT)`)
	db.exec(t, `CREATE FUNCTION see() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN INSERT INTO seen VALUES (current_setting('synchronous_commit')); RETURN NEW; END $$`)
	db.exec(t, `CREATE TRIGGER see BEFORE INSERT ON audit_logs FOR EACH ROW EXECUTE FUNCTION see()`)

	conn, err := db.Acquire(ctx)
	if err != nil {
		t.Fatalf("acquire: %v", err)
	}
	defer conn.Release()
	var before, after, during string
	if err := conn.QueryRow(ctx, `SHOW synchronous_commit`).Scan(&before); err != nil {
		t.Fatalf("show: %v", err)
	}
	if err := WriteSignInFailure(ctx, conn, ann, "password", "wrong_password"); err != nil {
		t.Fatalf("write: %v", err)
	}
	if err := conn.QueryRow(ctx, `SELECT mode, current_setting('synchronous_commit') FROM seen`).Scan(&during, &after); err != nil {
		t.Fatalf("seen: %v", err)
	}
	if during != "off" || after != before {
		t.Fatalf("synchronous_commit during=%s after=%s before=%s", during, after, before)
	}
	// The same account within the minute, and an account that does not exist, add nothing.
	for _, id := range []int64{ann, 0, 999999} {
		if err := WriteSignInFailure(ctx, db.Pool, id, "password", "wrong_password"); err != nil {
			t.Fatalf("write %d: %v", id, err)
		}
	}
	var rows int
	if err := db.QueryRow(ctx, `SELECT COUNT(*) FROM audit_logs`).Scan(&rows); err != nil || rows != 1 {
		t.Fatalf("rows = %d err=%v", rows, err)
	}
	db.exec(t, `DROP TABLE audit_logs`)
	if err := WriteSignInFailure(ctx, db.Pool, ann, "password", "wrong_password"); err == nil || !strings.Contains(err.Error(), "insert sign-in failure") {
		t.Fatalf("broken table = %v", err)
	}
}
