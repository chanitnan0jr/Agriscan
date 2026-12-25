package users

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
)

// firstAdmin runs create-admin at store level and fails the test on an error.
func (db testDB) firstAdmin(t *testing.T, email, name string) (User, bool) {
	t.Helper()
	in := input(email, rbac.RoleAdministrator, nil)
	in.Name = name
	in.PasswordHash = fmt.Sprintf("hash-%d", time.Now().UnixNano())
	u, replaced, err := NewPGStore(db.Pool).CreateFirstAdmin(t.Context(), in)
	if err != nil {
		t.Fatalf("create-admin %s: %v", email, err)
	}
	return u, replaced
}

func (db testDB) refused(t *testing.T, email string, want error) {
	t.Helper()
	snapshot := func() (out string) {
		q := `SELECT COALESCE((SELECT string_agg(u::text, '' ORDER BY id) FROM users u), '') || (SELECT count(*) FROM audit_logs)`
		if err := db.QueryRow(t.Context(), q).Scan(&out); err != nil {
			t.Fatalf("snapshot: %v", err)
		}
		return out
	}
	before := snapshot()
	u, replaced, err := NewPGStore(db.Pool).CreateFirstAdmin(t.Context(), input(email, rbac.RoleAdministrator, nil))
	if !errors.Is(err, want) || replaced || u.ID != 0 {
		t.Fatalf("create-admin %s = %+v %v %v, want %v", email, u, replaced, err, want)
	}
	if after := snapshot(); after != before {
		t.Fatalf("a refused run changed data:\n%s\n%s", before, after)
	}
}

func (db testDB) activeAdmins(t *testing.T) int64 {
	t.Helper()
	return db.num(t, `SELECT COUNT(*) FROM users WHERE role = 'administrator' AND is_active`)
}

func (db testDB) actions(t *testing.T, id int64) (out string) {
	t.Helper()
	q := `SELECT string_agg(action || ':' || (metadata->>'source') || ':' || (actor_id IS NULL), ' ' ORDER BY id) FROM audit_logs WHERE resource_id = $1::text`
	if err := db.QueryRow(t.Context(), q, fmt.Sprint(id)).Scan(&out); err != nil {
		t.Fatalf("actions: %v", err)
	}
	return out
}

func TestPGStoreCreateFirstAdmin(t *testing.T) {
	db := newTestDB(t)
	// Researchers and deactivated administrators do not count.
	db.seed(t, "r@lab.th", "R", rbac.RoleResearcher)
	old := db.seed(t, "old@lab.th", "Old", rbac.RoleAdministrator)
	db.exec(t, `UPDATE users SET is_active = FALSE WHERE id = $1`, old)

	typo, replaced := db.firstAdmin(t, "bsos@lab.th", "Boss")
	if replaced || typo.Role != rbac.RoleAdministrator || !typo.MustChangePassword || db.actions(t, typo.ID) != "user.create:cli:true" {
		t.Fatalf("first = %+v %v", typo, replaced)
	}

	// Another email: the mistyped account is deactivated.
	boss, replaced := db.firstAdmin(t, "boss@lab.th", "Boss")
	if !replaced || boss.ID == typo.ID || db.activeAdmins(t) != 1 {
		t.Fatalf("other email = %+v %v", boss, replaced)
	}
	if got := db.account(t, typo.ID); got.version != 2 || db.actions(t, typo.ID) != "user.create:cli:true user.update:cli:true" {
		t.Fatalf("mistyped account = %+v %s", got, db.actions(t, typo.ID))
	}

	// Same email, any case, expired or not: a new temporary password, expiry and name on the same account.
	for _, expired := range []bool{false, true} {
		if expired {
			db.exec(t, `UPDATE users SET temporary_password_expires_at = NOW() - INTERVAL '1 hour' WHERE id = $1`, boss.ID)
		}
		before := db.account(t, boss.ID)
		name := fmt.Sprintf("Boss %v", expired)
		got, replaced := db.firstAdmin(t, "BOSS@lab.th", name)
		after := db.account(t, boss.ID)
		if !replaced || got.ID != boss.ID || got.Email != "boss@lab.th" || got.Name != name || after.version != before.version+1 ||
			*after.hash == *before.hash || !after.expires.After(time.Now()) || db.activeAdmins(t) != 1 {
			t.Fatalf("expired=%v: %+v %+v", expired, got, after)
		}
	}
	if got := db.actions(t, boss.ID); got != "user.create:cli:true user.update:cli:true user.reset_password:cli:true user.update:cli:true user.reset_password:cli:true" {
		t.Fatalf("reissue audit = %s", got)
	}
	// An unchanged name is not audited as a change.
	rows := db.num(t, `SELECT COUNT(*) FROM audit_logs`)
	db.firstAdmin(t, "boss@lab.th", "Boss true")
	if db.num(t, `SELECT COUNT(*) FROM audit_logs`) != rows+1 {
		t.Fatal("same name must add only the reset row")
	}

	// An email that belongs to any other account stays a duplicate, and the pending admin keeps working.
	db.refused(t, "R@lab.th", ErrDuplicateEmail)
}

// A, then B, then A again: the deactivated pending account comes back and B's password dies.
func TestPGStoreCreateFirstAdminReturnsToEarlierEmail(t *testing.T) {
	db := newTestDB(t)
	a, _ := db.firstAdmin(t, "a@lab.th", "A")
	b, _ := db.firstAdmin(t, "b@lab.th", "B")
	hashB := *db.account(t, b.ID).hash

	got, replaced := db.firstAdmin(t, "A@lab.th", "A")
	if !replaced || got.ID != a.ID || !got.IsActive || db.activeAdmins(t) != 1 || db.num(t, `SELECT COUNT(*) FROM users`) != 2 {
		t.Fatalf("third run = %+v %v", got, replaced)
	}
	if acct := db.account(t, a.ID); acct.version != 3 || *acct.hash == hashB || !acct.expires.After(time.Now()) {
		t.Fatalf("account A = %+v", acct)
	}
	// Sign-in refuses an inactive account, and the token version ends B's sessions.
	if n := db.num(t, `SELECT COUNT(*) FROM users WHERE id = $1 AND NOT is_active AND token_version = 2`, b.ID); n != 1 {
		t.Fatal("B must be deactivated")
	}
	if got := db.actions(t, a.ID); got != "user.create:cli:true user.update:cli:true user.update:cli:true user.reset_password:cli:true" {
		t.Fatalf("audit A = %s", got)
	}
	var change string
	q := `SELECT metadata::text FROM audit_logs WHERE resource_id = $1::text AND action = 'user.update' ORDER BY id DESC LIMIT 1`
	if err := db.QueryRow(t.Context(), q, fmt.Sprint(a.ID)).Scan(&change); err != nil || change != `{"source": "cli", "is_active": {"to": true, "from": false}}` {
		t.Fatalf("reactivation audit = %s %v", change, err)
	}
	if got := db.actions(t, b.ID); got != "user.create:cli:true user.update:cli:true" {
		t.Fatalf("audit B = %s", got)
	}
}

// Only a pending account comes back: one that had taken over before it was deactivated stays a duplicate.
func TestPGStoreCreateFirstAdminKeepsTakenOverAccountsClosed(t *testing.T) {
	db := newTestDB(t)
	used := db.seed(t, "used@lab.th", "Used", rbac.RoleAdministrator)
	linked := db.seed(t, "linked@lab.th", "Linked", rbac.RoleAdministrator)
	former := db.seed(t, "former@lab.th", "Former", rbac.RoleResearcher)
	db.exec(t, `UPDATE users SET is_active = FALSE`)
	db.exec(t, `UPDATE users SET temporary_password_expires_at = NOW() WHERE id IN ($1, $2)`, linked, former)
	db.exec(t, `INSERT INTO user_auth_providers (user_id, provider, provider_user_id) VALUES ($1, 'google', 'sub-linked')`, linked)
	for _, id := range []int64{used, linked, former} {
		var email string
		if err := db.QueryRow(t.Context(), `SELECT email FROM users WHERE id = $1`, id).Scan(&email); err != nil {
			t.Fatalf("email: %v", err)
		}
		db.refused(t, email, ErrDuplicateEmail)
	}
}

func TestPGStoreCreateFirstAdminRefusesEstablished(t *testing.T) {
	for name, takeOver := range map[string]string{
		"set a password": `UPDATE users SET temporary_password_expires_at = NULL WHERE id = %d`,
		"linked Google":  `INSERT INTO user_auth_providers (user_id, provider, provider_user_id) VALUES (%d, 'google', 'sub-x')`,
	} {
		t.Run(name, func(t *testing.T) {
			db := newTestDB(t)
			boss, _ := db.firstAdmin(t, "boss@lab.th", "Boss")
			db.exec(t, fmt.Sprintf(takeOver, boss.ID))
			db.refused(t, "boss@lab.th", ErrAdministratorExists)
			db.refused(t, "new@lab.th", ErrAdministratorExists)
		})
	}
}

// An administrator who sets a password while create-admin waits for the row wins.
func TestPGStoreCreateFirstAdminLosesToPasswordChange(t *testing.T) {
	db := newTestDB(t)
	boss, _ := db.firstAdmin(t, "boss@lab.th", "Boss")
	change := fmt.Sprintf(`UPDATE users SET password_hash = 'mine', temporary_password_expires_at = NULL, token_version = token_version + 1 WHERE id = %d`, boss.ID)
	run := func(email string) func(*PGStore) error {
		return func(s *PGStore) error {
			_, _, err := s.CreateFirstAdmin(t.Context(), input(email, rbac.RoleAdministrator, nil))
			return err
		}
	}
	for _, email := range []string{"boss@lab.th", "new@lab.th"} {
		db.exec(t, `UPDATE users SET temporary_password_expires_at = NOW() + INTERVAL '1 hour' WHERE id = $1`, boss.ID)
		if errs := db.race(t, change, run(email)); !errors.Is(errs[0], ErrAdministratorExists) {
			t.Fatalf("%s = %v, want ErrAdministratorExists", email, errs[0])
		}
		if a := db.account(t, boss.ID); *a.hash != "mine" || a.expires != nil || db.activeAdmins(t) != 1 || db.num(t, `SELECT COUNT(*) FROM users`) != 1 {
			t.Fatalf("%s overwrote the new password: %+v", email, a)
		}
	}
}

func TestPGStoreCreateFirstAdminFailuresRollBack(t *testing.T) {
	db := newTestDB(t)
	ctx := t.Context()
	db.firstAdmin(t, "boss@lab.th", "Boss")
	db.exec(t, `CREATE FUNCTION fail_fn() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'simulated failure'; END $$`)
	const (
		onUser  = `CREATE TRIGGER broken BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION fail_fn()`
		onAudit = `CREATE TRIGGER broken BEFORE INSERT ON audit_logs FOR EACH ROW EXECUTE FUNCTION fail_fn()`
		onReset = `CREATE TRIGGER broken BEFORE INSERT ON audit_logs FOR EACH ROW WHEN (NEW.action = 'user.reset_password') EXECUTE FUNCTION fail_fn()`
	)
	for _, tc := range []struct{ email, name, table, trigger, want string }{
		{"new@lab.th", "New", "users", onUser, "deactivate pending administrator"},
		{"new@lab.th", "New", "audit_logs", onAudit, "insert audit log"},
		{"boss@lab.th", "Boss", "users", onUser, "reissue pending administrator"},
		{"boss@lab.th", "Renamed", "audit_logs", onAudit, "insert audit log"},
		{"boss@lab.th", "Renamed", "audit_logs", onReset, "insert audit log"},
	} {
		db.exec(t, tc.trigger)
		in := input(tc.email, rbac.RoleAdministrator, nil)
		in.Name = tc.name
		_, replaced, err := NewPGStore(db.Pool).CreateFirstAdmin(ctx, in)
		db.exec(t, `DROP TRIGGER broken ON `+tc.table)
		if err == nil || !strings.Contains(err.Error(), tc.want) || replaced {
			t.Errorf("%s: replaced=%v err=%v, want %q", tc.name, replaced, err, tc.want)
		}
		if db.activeAdmins(t) != 1 || db.num(t, `SELECT COUNT(*) FROM users WHERE name = 'Boss' AND token_version = 1`) != 1 {
			t.Errorf("%s (%s) was not rolled back", tc.name, tc.want)
		}
	}

	impatient, err := pgxpool.New(ctx, db.dsn+"&lock_timeout=100ms")
	if err != nil {
		t.Fatalf("pool: %v", err)
	}
	defer impatient.Close()
	hold, err := db.Begin(ctx)
	if err != nil {
		t.Fatalf("hold: %v", err)
	}
	defer func() { _ = hold.Rollback(context.Background()) }()
	if _, err := hold.Exec(ctx, `SELECT 1 FROM users FOR UPDATE`); err != nil {
		t.Fatalf("rows: %v", err)
	}
	// The lock before the rows is one per server, so another test run can hold it for a moment: ask again then.
	for range 50 {
		_, _, err = NewPGStore(impatient).CreateFirstAdmin(ctx, input("x@lab.th", rbac.RoleAdministrator, nil))
		if err == nil || !strings.Contains(err.Error(), "lock first administrator") {
			break
		}
	}
	if err == nil || !strings.Contains(err.Error(), "lock administrators") {
		t.Errorf("locked rows = %v", err)
	}
	if err := hold.Rollback(ctx); err != nil {
		t.Fatalf("release: %v", err)
	}
	db.exec(t, `ALTER TABLE users RENAME COLUMN is_active TO hidden`)
	_, _, err = NewPGStore(db.Pool).CreateFirstAdmin(ctx, input("x@lab.th", rbac.RoleAdministrator, nil))
	if err == nil || !strings.Contains(err.Error(), "check administrators") {
		t.Errorf("broken check = %v", err)
	}
}
