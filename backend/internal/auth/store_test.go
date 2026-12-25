package auth

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
)

func TestPGStoreIntegration(t *testing.T) {
	dsn := cmp.Or(strings.TrimSpace(os.Getenv("DATABASE_URL")), "postgres://agriscan:agriscan@127.0.0.1:5436/agriscan?sslmode=disable")

	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()

	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Skipf("skipping PG integration test (pool create): %v", err)
	}
	t.Cleanup(pool.Close) // registered first so LIFO executes it AFTER row/trigger cleanup

	if err := pool.Ping(ctx); err != nil {
		t.Skipf("skipping PG integration test (db unreachable): %v", err)
	}

	email := fmt.Sprintf("it-auth-%d@lab.th", time.Now().UnixNano())
	argonHash := testHashPassword(t, "secretPass")

	var userID int64
	if err := pool.QueryRow(ctx,
		`INSERT INTO users (email, name, password_hash, role, is_active) VALUES ($1, 'IT Researcher', $2, 'researcher', TRUE) RETURNING id`,
		email, argonHash,
	).Scan(&userID); err != nil {
		t.Fatalf("insert test user: %v", err)
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM audit_logs WHERE resource_type = 'user' AND resource_id = $1::bigint::text`, userID)
		_, _ = pool.Exec(context.Background(), `DELETE FROM users WHERE id = $1`, userID)
	})

	store := NewPGStore(pool)

	u, err := store.GetUserByEmail(ctx, " "+strings.ToUpper(email)+" ")
	if err != nil || u.ID != userID || u.Email != email || u.Name != "IT Researcher" ||
		u.Role != rbac.RoleResearcher || u.PasswordHash == nil || *u.PasswordHash != argonHash ||
		u.TokenVersion != 1 || !u.IsActive {
		t.Fatalf("GetUserByEmail mismatch: u=%+v err=%v", u, err)
	}

	if again, err := store.GetUserByID(ctx, userID); err != nil || again.TokenVersion != 1 || again.Email != email {
		t.Fatalf("GetUserByID = %+v err=%v", again, err)
	}
	// Signing out leaves updated_at alone: it is the version an administrator's edit is checked against.
	updatedAt := func() (at time.Time) {
		t.Helper()
		if err := pool.QueryRow(ctx, `SELECT updated_at FROM users WHERE id = $1`, userID).Scan(&at); err != nil {
			t.Fatalf("read updated_at: %v", err)
		}
		return at
	}
	before := updatedAt()
	sessionID, err := store.StartSession(ctx, userID, MethodPassword, inAWeek())
	if err != nil {
		t.Fatalf("StartSession: %v", err)
	}
	if ended, err := store.EndSession(ctx, userID, sessionID); err != nil || !ended {
		t.Fatalf("EndSession: ended=%v err=%v", ended, err)
	}
	if err := store.EndAllSessions(ctx, userID); err != nil {
		t.Fatalf("EndAllSessions: %v", err)
	}
	if after := updatedAt(); !after.Equal(before) {
		t.Fatalf("signing out moved updated_at from %s to %s", before, after)
	}
	if _, err := store.GetUserByID(ctx, userID+999999); !errors.Is(err, ErrUserNotFound) {
		t.Fatalf("expected ErrUserNotFound for GetUserByID, got %v", err)
	}

	sub := "google-sub-" + email
	if _, _, err := store.SignInWithGoogle(ctx, sub, email, false, inAWeek()); !errors.Is(err, ErrAccountNotInvited) {
		t.Fatalf("non-authoritative email should leave the invite unlinked, got %v", err)
	}
	var providerCount int
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM user_auth_providers WHERE user_id = $1`, userID).Scan(&providerCount); err != nil || providerCount != 0 {
		t.Fatalf("rejected email created a provider link: count=%d err=%v", providerCount, err)
	}
	gUser, _, err := store.SignInWithGoogle(ctx, sub, "  "+email+"  ", true, inAWeek())
	if err != nil || gUser.ID != userID || gUser.TokenVersion != 1 {
		t.Fatalf("SignInWithGoogle invited: %+v err=%v", gUser, err)
	}
	// Verify persisted user_auth_providers row and provider_user_id priority lookup even with a different email.
	var gotSub, gotProvEmail string
	var gotLastUsed *time.Time
	if err := pool.QueryRow(ctx,
		`SELECT provider_user_id, email, last_used_at FROM user_auth_providers WHERE user_id = $1 AND provider = 'google'`,
		userID,
	).Scan(&gotSub, &gotProvEmail, &gotLastUsed); err != nil || gotSub != sub || gotProvEmail != email || gotLastUsed == nil {
		t.Fatalf("unexpected user_auth_providers row: sub=%q email=%q lastUsed=%v err=%v", gotSub, gotProvEmail, gotLastUsed, err)
	}

	gUser2, _, err := store.SignInWithGoogle(ctx, sub, "renamed-"+email, false, inAWeek())
	if err != nil || gUser2.ID != userID {
		t.Fatalf("SignInWithGoogle repeat/provider-priority lookup: %+v err=%v", gUser2, err)
	}
	// Attempting to link a different Google subject ID to an already-linked user rejects with ErrProviderMismatch
	// and preserves the original provider_user_id in user_auth_providers.
	if _, _, err := store.SignInWithGoogle(ctx, "different-sub-"+email, email, true, inAWeek()); !errors.Is(err, ErrProviderMismatch) {
		t.Fatalf("expected ErrProviderMismatch for conflicting Google sub, got %v", err)
	}
	var keptSub, keptEmail string
	if err := pool.QueryRow(ctx, `SELECT provider_user_id, email FROM user_auth_providers WHERE user_id = $1`, userID).Scan(&keptSub, &keptEmail); err != nil || keptSub != sub || keptEmail != "renamed-"+email {
		t.Fatalf("expected linked provider and its email preserved, got sub=%q email=%q err=%v", keptSub, keptEmail, err)
	}
	if _, _, err := store.SignInWithGoogle(ctx, "uninvited-sub", "uninvited-it@lab.th", true, inAWeek()); !errors.Is(err, ErrAccountNotInvited) {
		t.Fatalf("expected ErrAccountNotInvited, got %v", err)
	}
	if _, err := store.GetUserByEmail(ctx, "nonexistent-"+email); !errors.Is(err, ErrUserNotFound) {
		t.Fatalf("expected ErrUserNotFound, got %v", err)
	}
	if _, err := store.GetUserByEmail(ctx, "bad\x00@lab.th"); !errors.Is(err, ErrUserNotFound) {
		t.Fatalf("an email with a NUL byte: expected ErrUserNotFound, got %v", err)
	}

	// Second active unlinked user tests initial upsert failures (>255-char sub + deferred tx commit error).
	email2 := fmt.Sprintf("it-auth2-%d@lab.th", time.Now().UnixNano())
	var user2ID int64
	if err := pool.QueryRow(ctx,
		`INSERT INTO users (email, name, role, is_active) VALUES ($1, 'IT Researcher 2', 'researcher', TRUE) RETURNING id`,
		email2,
	).Scan(&user2ID); err != nil {
		t.Fatalf("insert second test user: %v", err)
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM audit_logs WHERE resource_type = 'user' AND resource_id = $1::bigint::text`, user2ID)
		_, _ = pool.Exec(context.Background(), `DELETE FROM users WHERE id = $1`, user2ID)
	})

	// Active unlinked user with >255-char provider_user_id fails upsert VARCHAR(255).
	if _, _, err := store.SignInWithGoogle(ctx, strings.Repeat("x", 260), email2, true, inAWeek()); err == nil {
		t.Fatal("expected SignInWithGoogle with >255-char providerUserID to fail upsert VARCHAR(255)")
	}

	// Invalid UTF-8 NUL byte fails tx.QueryRow after tx.Begin succeeds.
	if _, _, err := store.SignInWithGoogle(ctx, sub, "bad\x00@lab.th", true, inAWeek()); err == nil || !strings.Contains(err.Error(), "lookup google user") {
		t.Fatalf("expected lookup google user error on NUL byte email, got %v", err)
	}

	// Deferred constraint trigger (registered cleanly with t.Cleanup) fails tx.Commit after lookup & upsert succeed.
	commitSub := "trigger-commit-fail-" + email2
	if _, err := pool.Exec(ctx, `
		CREATE OR REPLACE FUNCTION fail_auth_commit_fn() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN
			IF NEW.provider_user_id LIKE 'trigger-commit-fail-%' THEN
				RAISE EXCEPTION 'simulated deferred commit failure';
			END IF;
			RETURN NEW;
		END;
		$$;
		DROP TRIGGER IF EXISTS trg_fail_auth_commit ON user_auth_providers;
		CREATE CONSTRAINT TRIGGER trg_fail_auth_commit
		AFTER INSERT OR UPDATE ON user_auth_providers
		DEFERRABLE INITIALLY DEFERRED
		FOR EACH ROW EXECUTE FUNCTION fail_auth_commit_fn();
	`); err != nil {
		t.Fatalf("create deferred constraint trigger: %v", err)
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DROP TRIGGER IF EXISTS trg_fail_auth_commit ON user_auth_providers; DROP FUNCTION IF EXISTS fail_auth_commit_fn();`)
	})

	if _, _, commitErr := store.SignInWithGoogle(ctx, commitSub, email2, true, inAWeek()); commitErr == nil || !strings.Contains(commitErr.Error(), "commit google auth tx") {
		t.Fatalf("expected commit google auth tx error, got %v", commitErr)
	}
	_, _ = pool.Exec(ctx, `DROP TRIGGER IF EXISTS trg_fail_auth_commit ON user_auth_providers`)

	// Inactive user rejected by SignInWithGoogle -> ErrAccountInactive.
	if _, err := pool.Exec(ctx, `UPDATE users SET is_active = FALSE WHERE id = $1`, userID); err != nil {
		t.Fatalf("disable user: %v", err)
	}
	if _, _, err := store.SignInWithGoogle(ctx, sub, email, true, inAWeek()); !errors.Is(err, ErrAccountInactive) {
		t.Fatalf("expected ErrAccountInactive, got %v", err)
	}

	// Cancelled context triggers query/tx error returns carrying context.Canceled.
	cancelCtx, cancelChild := context.WithCancel(ctx)
	cancelChild()
	if _, err := store.GetUserByEmail(cancelCtx, email); !errors.Is(err, context.Canceled) {
		t.Fatalf("expected context.Canceled from GetUserByEmail, got %v", err)
	}
	if _, _, err := store.SignInWithGoogle(cancelCtx, sub, email, true, inAWeek()); !errors.Is(err, context.Canceled) {
		t.Fatalf("expected context.Canceled from SignInWithGoogle, got %v", err)
	}
}

// newSchemaPool applies the real migrations to a throwaway schema, so that failure triggers and locks cannot
// touch the shared database. It returns a pool and a DSN that both see only that schema.
func newSchemaPool(t *testing.T) (*pgxpool.Pool, string) {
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
	ns := fmt.Sprintf("it_auth_%d", time.Now().UnixNano())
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
		mustExec(t, pool, up)
	}
	return pool, scoped
}

func mustExec(t *testing.T, pool *pgxpool.Pool, sql string, args ...any) {
	t.Helper()
	if _, err := pool.Exec(t.Context(), sql, args...); err != nil {
		t.Fatalf("exec %s: %v", sql, err)
	}
}

// seedUser inserts an account; a non-nil expires makes its password temporary.
func seedUser(t *testing.T, pool *pgxpool.Pool, email string, hash *string, expires *time.Time) (id int64) {
	t.Helper()
	q := `INSERT INTO users (email, name, role, password_hash, temporary_password_expires_at) VALUES ($1, 'Old Name', 'researcher', $2, $3) RETURNING id`
	if err := pool.QueryRow(t.Context(), q, email, hash, expires).Scan(&id); err != nil {
		t.Fatalf("seed: %v", err)
	}
	return id
}

// auditRows lists "actor action metadata" of every audit row, oldest first.
func auditRows(t *testing.T, pool *pgxpool.Pool) []string {
	t.Helper()
	rows, _ := pool.Query(t.Context(), `SELECT actor_id::text || ' ' || action || ' ' || resource_type || '/' || resource_id || ' ' || metadata::text FROM audit_logs ORDER BY id`)
	out, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		t.Fatalf("audit rows: %v", err)
	}
	return out
}

func TestPGStoreOwnAccount(t *testing.T) {
	pool, _ := newSchemaPool(t)
	ctx := t.Context()
	store := NewPGStore(pool)
	expires := time.Now().Add(time.Hour).Truncate(time.Microsecond)
	hash := "old-hash"
	id := seedUser(t, pool, "me@lab.th", &hash, &expires)

	u, err := store.GetUserByID(ctx, id)
	if err != nil || !u.MustChangePassword || !u.TemporaryPasswordExpiresAt.Equal(expires) {
		t.Fatalf("temporary user = %+v err=%v", u, err)
	}
	a, err := store.GetAccount(ctx, id)
	if err != nil || a.Email != "me@lab.th" || a.Name != "Old Name" || a.Role != rbac.RoleResearcher || !a.HasPassword || !a.MustChangePassword || a.GoogleEmail != nil || a.CreatedAt.IsZero() {
		t.Fatalf("account = %+v err=%v", a, err)
	}

	a, err = store.UpdateName(ctx, id, "New Name")
	if err != nil || a.Name != "New Name" {
		t.Fatalf("update name = %+v err=%v", a, err)
	}
	wantAudit := fmt.Sprintf(`%d account.update user/%d {"name": {"to": "New Name", "from": "Old Name"}}`, id, id)
	if _, err := store.UpdateName(ctx, id, "New Name"); err != nil {
		t.Fatalf("unchanged name: %v", err)
	}
	if got := auditRows(t, pool); len(got) != 1 || got[0] != wantAudit {
		t.Fatalf("audit = %q, want one %q", got, wantAudit)
	}

	change := PasswordChange{UserID: id, ExpectedVersion: 1, ExpectedHash: &hash, NewHash: "new-hash", WasTemporary: true, SessionExpiresAt: inAWeek()}
	for name, bad := range map[string]PasswordChange{
		"stale version": {UserID: id, ExpectedVersion: 2, ExpectedHash: &hash, NewHash: "x"},
		"stale hash":    {UserID: id, ExpectedVersion: 1, NewHash: "x"},
		"unknown user":  {UserID: id + 99, ExpectedVersion: 1, ExpectedHash: &hash, NewHash: "x"},
	} {
		if _, _, err := store.ChangePassword(ctx, bad); !errors.Is(err, ErrPasswordChangeConflict) {
			t.Errorf("%s = %v", name, err)
		}
	}
	u, _, err = store.ChangePassword(ctx, change)
	if err != nil || *u.PasswordHash != "new-hash" || u.TokenVersion != 2 || u.MustChangePassword || u.TemporaryPasswordExpiresAt != nil {
		t.Fatalf("change = %+v err=%v", u, err)
	}
	wantAudit = fmt.Sprintf(`%d account.password_change user/%d {"was_temporary": true}`, id, id)
	if got := auditRows(t, pool); len(got) != 2 || got[1] != wantAudit {
		t.Fatalf("audit = %q", got)
	}

	// An account without a password gets its first one; a deactivated account cannot change it.
	googleOnly := seedUser(t, pool, "g@lab.th", nil, nil)
	mustExec(t, pool, `INSERT INTO user_auth_providers (user_id, provider, provider_user_id, email) VALUES ($1, 'google', 'sub-g', 'g@lab.th')`, googleOnly)
	if a, err := store.GetAccount(ctx, googleOnly); err != nil || a.HasPassword || a.MustChangePassword || *a.GoogleEmail != "g@lab.th" {
		t.Fatalf("google account = %+v err=%v", a, err)
	}
	first := PasswordChange{UserID: googleOnly, ExpectedVersion: 1, NewHash: "first-hash", SessionExpiresAt: inAWeek()}
	mustExec(t, pool, `UPDATE users SET is_active = FALSE WHERE id = $1`, googleOnly)
	if _, _, err := store.ChangePassword(ctx, first); !errors.Is(err, ErrPasswordChangeConflict) {
		t.Fatalf("inactive = %v", err)
	}
	mustExec(t, pool, `UPDATE users SET is_active = TRUE WHERE id = $1`, googleOnly)
	if u, _, err := store.ChangePassword(ctx, first); err != nil || *u.PasswordHash != "first-hash" {
		t.Fatalf("first password = %+v err=%v", u, err)
	}

	for name, err := range map[string]error{
		"account": errOf(store.GetAccount(ctx, id+99)),
		"name":    errOf(store.UpdateName(ctx, id+99, "x")),
	} {
		if !errors.Is(err, ErrUserNotFound) {
			t.Errorf("unknown %s = %v", name, err)
		}
	}
}

func errOf[T any](_ T, err error) error { return err }

func errOfSession(_ User, _ int64, err error) error { return err }

func inAWeek() time.Time { return time.Now().Add(defaultRefreshTTL) }

// openSessions lists the ids of the account's sessions, oldest first.
func openSessions(t *testing.T, pool *pgxpool.Pool, userID int64) []int64 {
	t.Helper()
	rows, _ := pool.Query(t.Context(), `SELECT id FROM user_sessions WHERE user_id = $1 ORDER BY id`, userID)
	ids, err := pgx.CollectRows(rows, pgx.RowTo[int64])
	if err != nil {
		t.Fatalf("sessions: %v", err)
	}
	return ids
}

func TestPGStoreGoogleSignInClearsTemporaryPassword(t *testing.T) {
	pool, _ := newSchemaPool(t)
	ctx := t.Context()
	store := NewPGStore(pool)
	expires := time.Now().Add(time.Hour)
	hash := "admin-knows-this"
	id := seedUser(t, pool, "invited@lab.th", &hash, &expires)
	seedUser(t, pool, "keeper@lab.th", &hash, nil)

	u, _, err := store.SignInWithGoogle(ctx, "sub-invited", "invited@lab.th", true, inAWeek())
	if err != nil || u.PasswordHash != nil || u.TemporaryPasswordExpiresAt != nil || u.MustChangePassword || u.TokenVersion != 2 {
		t.Fatalf("sign-in = %+v err=%v", u, err)
	}
	stored, err := store.GetUserByID(ctx, id)
	if err != nil || stored.PasswordHash != nil || stored.TemporaryPasswordExpiresAt != nil || stored.TokenVersion != 2 {
		t.Fatalf("stored = %+v err=%v", stored, err)
	}
	row := func(id int64, action, meta string) string {
		return fmt.Sprintf(`%d %s user/%d %s`, id, action, id, meta)
	}
	want := []string{
		row(id, "account.google_linked", "{}"),
		row(id, "account.temporary_password_cleared", `{"by": "google_sign_in"}`),
		row(id, "auth.sign_in", `{"method": "google"}`),
	}
	if got := auditRows(t, pool); !slices.Equal(got, want) {
		t.Fatalf("audit = %q, want %q", got, want)
	}

	// A password the user chose is kept. Signing in again records the sign-in, not another link.
	for range 2 {
		if u, _, err := store.SignInWithGoogle(ctx, "sub-keeper", "keeper@lab.th", true, inAWeek()); err != nil || u.PasswordHash == nil || u.TokenVersion != 1 {
			t.Fatalf("own password = %+v err=%v", u, err)
		}
	}
	keeper := id + 1
	want = append(want, row(keeper, "account.google_linked", "{}"), row(keeper, "auth.sign_in", `{"method": "google"}`), row(keeper, "auth.sign_in", `{"method": "google"}`))
	if got := auditRows(t, pool); !slices.Equal(got, want) {
		t.Fatalf("audit = %q, want %q", got, want)
	}
}

func TestPGStoreSessions(t *testing.T) {
	pool, dsn := newSchemaPool(t)
	ctx := t.Context()
	store := NewPGStore(pool)
	hash := "old-hash"
	me := seedUser(t, pool, "me@lab.th", &hash, nil)
	other := seedUser(t, pool, "other@lab.th", nil, nil)
	start := func(userID int64, expiresAt time.Time) int64 {
		t.Helper()
		id, err := store.StartSession(ctx, userID, MethodPassword, expiresAt)
		if err != nil || id <= 0 {
			t.Fatalf("start: id=%d err=%v", id, err)
		}
		return id
	}
	wantOpen := func(when string, userID int64, want ...int64) {
		t.Helper()
		if got := openSessions(t, pool, userID); !slices.Equal(got, want) {
			t.Errorf("%s: sessions = %v, want %v", when, got, want)
		}
	}

	phone, laptop, theirs := start(me, inAWeek()), start(me, inAWeek()), start(other, inAWeek())
	if u, err := store.GetSessionUser(ctx, me, phone); err != nil || u.ID != me || u.Email != "me@lab.th" || u.TokenVersion != 1 {
		t.Fatalf("session user = %+v err=%v", u, err)
	}
	for name, ids := range map[string][2]int64{"someone else's": {me, theirs}, "unknown": {me, theirs + 1000}, "unknown user": {me + 1000, phone}} {
		if _, err := store.GetSessionUser(ctx, ids[0], ids[1]); !errors.Is(err, ErrUserNotFound) {
			t.Errorf("%s session = %v", name, err)
		}
		if _, err := store.RenewSession(ctx, ids[0], ids[1], inAWeek()); !errors.Is(err, ErrUserNotFound) {
			t.Errorf("renewing the %s session = %v", name, err)
		}
		if ended, err := store.EndSession(ctx, ids[0], ids[1]); err != nil || ended {
			t.Errorf("ending the %s session = %v err=%v", name, ended, err)
		}
	}

	// Renewing moves the end of that session only.
	later := inAWeek().Add(48 * time.Hour).Truncate(time.Microsecond)
	if u, err := store.RenewSession(ctx, me, laptop, later); err != nil || u.ID != me {
		t.Fatalf("renew = %+v err=%v", u, err)
	}
	var moved int64
	if err := pool.QueryRow(ctx, `SELECT COALESCE(SUM(id), 0) FROM user_sessions WHERE expires_at = $1`, later).Scan(&moved); err != nil || moved != laptop {
		t.Errorf("renewed session = %d err=%v, want %d", moved, err, laptop)
	}

	// Ending one leaves the others, the second attempt finds nothing, and the account itself is not touched.
	for i, want := range []bool{true, false} {
		if ended, err := store.EndSession(ctx, me, phone); err != nil || ended != want {
			t.Errorf("end %d: ended=%v err=%v, want %v", i, ended, err, want)
		}
	}
	if _, err := store.GetSessionUser(ctx, me, phone); !errors.Is(err, ErrUserNotFound) {
		t.Errorf("ended session = %v", err)
	}
	wantOpen("after ending one", me, laptop)
	if u, err := store.GetUserByID(ctx, me); err != nil || u.TokenVersion != 1 {
		t.Errorf("account after a sign-out = %+v err=%v", u, err)
	}

	// Signing in removes the account's own expired sessions.
	stale, theirStale := start(me, time.Now().Add(-time.Minute)), start(other, time.Now().Add(-time.Minute))
	tablet := start(me, inAWeek())
	wantOpen("after a sign-in", me, laptop, tablet)
	wantOpen("someone else", other, theirs, theirStale)
	if stale == tablet {
		t.Errorf("session id %d was used twice", stale)
	}

	// A new password leaves only the session it returns.
	_, fresh, err := store.ChangePassword(ctx, PasswordChange{UserID: me, ExpectedVersion: 1, ExpectedHash: &hash, NewHash: "new-hash", SessionExpiresAt: later})
	if err != nil {
		t.Fatalf("change password: %v", err)
	}
	wantOpen("after a new password", me, fresh)
	_, google, err := store.SignInWithGoogle(ctx, "sub-me", "me@lab.th", true, later)
	if err != nil {
		t.Fatalf("google: %v", err)
	}
	wantOpen("after a Google sign-in", me, fresh, google)

	if err := store.EndAllSessions(ctx, me); err != nil {
		t.Fatalf("end all: %v", err)
	}
	wantOpen("after ending all", me)
	wantOpen("someone else after ending all", other, theirs, theirStale)
	mustExec(t, pool, `DELETE FROM users WHERE id = $1`, other)
	wantOpen("after the account was deleted", other)

	closed, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatalf("pool: %v", err)
	}
	closed.Close()
	down := NewPGStore(closed)
	for want, err := range map[string]error{
		"begin sign-in tx": errOf(down.StartSession(ctx, me, MethodPassword, later)),
		"query user":       errOf(down.GetSessionUser(ctx, me, fresh)),
		"end session":      errOf(down.EndSession(ctx, me, fresh)),
		"end all sessions": down.EndAllSessions(ctx, me),
	} {
		if err == nil || !strings.Contains(err.Error(), want) {
			t.Errorf("closed pool: err = %v, want %q", err, want)
		}
	}
}

func TestPGStoreSignInRecords(t *testing.T) {
	pool, _ := newSchemaPool(t)
	ctx := t.Context()
	store := NewPGStore(pool)
	id := seedUser(t, pool, "me@lab.th", nil, nil)

	session, err := store.StartSession(ctx, id, MethodPassword, inAWeek())
	if err != nil {
		t.Fatalf("sign in: %v", err)
	}
	for _, everywhere := range []bool{false, true} {
		if err := store.RecordSignOut(ctx, id, everywhere); err != nil {
			t.Fatalf("record sign out: %v", err)
		}
	}
	for _, unknown := range []int64{0, id + 1000} {
		if err := store.RecordSignInFailure(ctx, unknown, MethodPassword, reasonNoPassword); err != nil {
			t.Fatalf("unknown account: %v", err)
		}
	}
	if err := store.RecordSignInFailure(ctx, id, MethodPassword, reasonWrongPassword); err != nil {
		t.Fatalf("failure: %v", err)
	}
	want := []string{
		fmt.Sprintf(`%d auth.sign_in user/%d {"method": "password"}`, id, id),
		fmt.Sprintf(`%d auth.sign_out user/%d {}`, id, id),
		fmt.Sprintf(`%d auth.sign_out user/%d {"everywhere": true}`, id, id),
		fmt.Sprintf(`auth.sign_in_failed user/%d {"method": "password", "reason": "wrong_password"}`, id),
	}
	rows, _ := pool.Query(ctx, `SELECT concat_ws(' ', actor_id::text, action, resource_type || '/' || resource_id, metadata::text) FROM audit_logs ORDER BY id`)
	got, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil || !slices.Equal(got, want) {
		t.Fatalf("audit = %q err=%v, want %q", got, err, want)
	}

	// Without its record a sign-in opens nothing; a sign-out is kept, only the row is lost.
	mustExec(t, pool, `CREATE FUNCTION fail_fn() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'simulated failure'; END $$`)
	for trigger, wantErr := range map[string]string{
		`CREATE TRIGGER broken BEFORE INSERT ON user_sessions FOR EACH ROW EXECUTE FUNCTION fail_fn()`:                                         "open session",
		`CREATE CONSTRAINT TRIGGER broken AFTER INSERT ON user_sessions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fail_fn()`: "commit sign-in tx",
	} {
		mustExec(t, pool, trigger)
		_, err := store.StartSession(ctx, id, MethodPassword, inAWeek())
		mustExec(t, pool, `DROP TRIGGER broken ON user_sessions`)
		if err == nil || !strings.Contains(err.Error(), wantErr) {
			t.Errorf("start = %v, want %q", err, wantErr)
		}
	}
	mustExec(t, pool, `CREATE TRIGGER broken BEFORE INSERT ON audit_logs FOR EACH ROW EXECUTE FUNCTION fail_fn()`)
	if _, err := store.StartSession(ctx, id, MethodPassword, inAWeek()); err == nil || !strings.Contains(err.Error(), "insert audit log") {
		t.Errorf("unrecorded sign-in = %v", err)
	}
	if got := openSessions(t, pool, id); !slices.Equal(got, []int64{session}) {
		t.Errorf("sessions after refused sign-ins = %v, want %d", got, session)
	}
	if ended, err := store.EndSession(ctx, id, session); err != nil || !ended {
		t.Errorf("sign out: ended=%v err=%v", ended, err)
	}
	if err := store.RecordSignOut(ctx, id, false); err == nil || !strings.Contains(err.Error(), "insert audit log") {
		t.Errorf("record = %v", err)
	}
	if got := openSessions(t, pool, id); len(got) != 0 {
		t.Errorf("sessions after a sign-out = %v", got)
	}
}

// Failures that arrive together for one account leave one row for the minute.
func TestPGStoreSignInFailureThrottle(t *testing.T) {
	pool, _ := newSchemaPool(t)
	ctx := t.Context()
	store := NewPGStore(pool)
	a := seedUser(t, pool, "a@lab.th", nil, nil)
	b := seedUser(t, pool, "b@lab.th", nil, nil)
	count := func(id int64) (n int) {
		if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM audit_logs WHERE resource_id = $1::bigint::text`, id).Scan(&n); err != nil {
			t.Fatalf("count: %v", err)
		}
		return n
	}
	// The window is a calendar minute: do not let the burst straddle one.
	var second float64
	if err := pool.QueryRow(ctx, `SELECT EXTRACT(SECOND FROM NOW())`).Scan(&second); err != nil {
		t.Fatalf("clock: %v", err)
	}
	if second > 55 {
		time.Sleep(time.Duration((60.5 - second) * float64(time.Second)))
	}
	var wg sync.WaitGroup
	for range 20 {
		wg.Go(func() {
			if err := store.RecordSignInFailure(ctx, a, MethodPassword, reasonWrongPassword); err != nil {
				t.Errorf("failure: %v", err)
			}
		})
	}
	wg.Wait()
	if err := store.RecordSignInFailure(ctx, b, MethodGoogle, reasonInactive); err != nil {
		t.Fatalf("other account: %v", err)
	}
	if count(a) != 1 || count(b) != 1 {
		t.Fatalf("rows = %d and %d, want 1 each", count(a), count(b))
	}
	// An older failure does not hold back a new one.
	mustExec(t, pool, `UPDATE audit_logs SET created_at = created_at - INTERVAL '1 minute'`)
	if err := store.RecordSignInFailure(ctx, a, MethodPassword, reasonWrongPassword); err != nil || count(a) != 2 {
		t.Fatalf("next minute: rows = %d err=%v", count(a), err)
	}
}

func TestPGStoreAccountFailuresRollBack(t *testing.T) {
	pool, dsn := newSchemaPool(t)
	ctx := t.Context()
	store := NewPGStore(pool)
	hash := "old-hash"
	expires := time.Now().Add(time.Hour)
	id := seedUser(t, pool, "me@lab.th", &hash, &expires)
	mustExec(t, pool, `CREATE FUNCTION fail_fn() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'simulated failure'; END $$`)
	mustExec(t, pool, `CREATE FUNCTION vanish_fn() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN DELETE FROM users WHERE id::text = NEW.resource_id; RETURN NULL; END $$`)

	writes := map[string]func(*PGStore) error{
		"name": func(s *PGStore) error { return errOf(s.UpdateName(ctx, id, "Changed")) },
		"password": func(s *PGStore) error {
			return errOfSession(s.ChangePassword(ctx, PasswordChange{UserID: id, ExpectedVersion: 1, ExpectedHash: &hash, NewHash: "new", SessionExpiresAt: inAWeek()}))
		},
		"google": func(s *PGStore) error {
			return errOfSession(s.SignInWithGoogle(ctx, "sub", "me@lab.th", true, inAWeek()))
		},
	}
	const (
		onUsers    = `CREATE TRIGGER broken BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION fail_fn()`
		onSessions = `CREATE TRIGGER broken BEFORE INSERT ON user_sessions FOR EACH ROW EXECUTE FUNCTION fail_fn()`
		onAudit    = `CREATE TRIGGER broken BEFORE INSERT ON audit_logs FOR EACH ROW EXECUTE FUNCTION fail_fn()`
		onCommit   = `CREATE CONSTRAINT TRIGGER broken AFTER INSERT ON audit_logs DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fail_fn()`
		onReload   = `CREATE TRIGGER broken AFTER INSERT ON audit_logs FOR EACH ROW EXECUTE FUNCTION vanish_fn()`
	)
	onAction := func(action string) string {
		return `CREATE TRIGGER broken BEFORE INSERT ON audit_logs FOR EACH ROW WHEN (NEW.action = '` + action + `') EXECUTE FUNCTION fail_fn()`
	}
	for _, tc := range []struct{ write, table, trigger, want string }{
		{"name", "users", onUsers, "update name"},
		{"name", "audit_logs", onAudit, "insert audit log"},
		{"name", "audit_logs", onCommit, "commit update name tx"},
		{"name", "audit_logs", onReload, "user not found"},
		{"password", "users", onUsers, "change password"},
		{"password", "user_sessions", onSessions, "open session"},
		{"password", "audit_logs", onAudit, "insert audit log"},
		{"password", "audit_logs", onCommit, "commit change password tx"},
		{"google", "users", onUsers, "clear temporary password"},
		{"google", "user_sessions", onSessions, "open session"},
		{"google", "audit_logs", onAudit, "insert audit log"}, // the link
		{"google", "audit_logs", onAction("account.temporary_password_cleared"), "insert audit log"},
		{"google", "audit_logs", onAction("auth.sign_in"), "insert audit log"},
	} {
		mustExec(t, pool, tc.trigger)
		err := writes[tc.write](store)
		mustExec(t, pool, `DROP TRIGGER broken ON `+tc.table)
		if err == nil || !strings.Contains(err.Error(), tc.want) {
			t.Errorf("%s: err = %v, want %q", tc.write, err, tc.want)
		}
		var state string
		q := `SELECT name || password_hash || token_version || (temporary_password_expires_at IS NOT NULL)
			|| (SELECT COUNT(*) FROM audit_logs) || (SELECT COUNT(*) FROM user_auth_providers) || (SELECT COUNT(*) FROM user_sessions) FROM users WHERE id = $1`
		if err := pool.QueryRow(ctx, q, id).Scan(&state); err != nil || state != "Old Nameold-hash1true000" {
			t.Errorf("%s (%s) was not rolled back: %q err=%v", tc.write, tc.want, state, err)
		}
	}

	closed, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatalf("closed pool: %v", err)
	}
	closed.Close()
	for name, want := range map[string]string{"name": "begin update name tx", "password": "begin change password tx"} {
		if err := writes[name](NewPGStore(closed)); err == nil || !strings.Contains(err.Error(), want) {
			t.Errorf("%s on a closed pool = %v", name, err)
		}
	}
	if _, err := NewPGStore(closed).GetAccount(ctx, id); err == nil || !strings.Contains(err.Error(), "query account") {
		t.Errorf("account on a closed pool = %v", err)
	}

	impatient, err := pgxpool.New(ctx, dsn+"&lock_timeout=100ms")
	if err != nil {
		t.Fatalf("pool: %v", err)
	}
	defer impatient.Close()
	hold, err := pool.Begin(ctx)
	if err != nil {
		t.Fatalf("hold: %v", err)
	}
	defer func() { _ = hold.Rollback(context.Background()) }()
	if _, err := hold.Exec(ctx, `SELECT 1 FROM users FOR UPDATE`); err != nil {
		t.Fatalf("lock: %v", err)
	}
	if err := writes["name"](NewPGStore(impatient)); err == nil || !strings.Contains(err.Error(), "lock user") {
		t.Errorf("locked row = %v", err)
	}
	if err := hold.Rollback(ctx); err != nil {
		t.Fatalf("release: %v", err)
	}
	// The account view reads the provider table; breaking it fails the reload inside the name change.
	mustExec(t, pool, `ALTER TABLE user_auth_providers RENAME TO providers_hidden`)
	if err := writes["name"](store); err == nil || !strings.Contains(err.Error(), "query account") {
		t.Errorf("broken reload = %v", err)
	}
}

func TestPGStoreParallelPasswordChanges(t *testing.T) {
	pool, dsn := newSchemaPool(t)
	ctx := t.Context()
	hash := "old-hash"
	id := seedUser(t, pool, "me@lab.th", &hash, nil)

	app := fmt.Sprintf("it-auth-race-%d", time.Now().UnixNano())
	racePool, err := pgxpool.New(ctx, dsn+"&application_name="+app)
	if err != nil {
		t.Fatalf("race pool: %v", err)
	}
	defer racePool.Close()
	hold, err := pool.Begin(ctx)
	if err != nil {
		t.Fatalf("hold: %v", err)
	}
	defer func() { _ = hold.Rollback(context.Background()) }()
	if _, err := hold.Exec(ctx, `SELECT 1 FROM users FOR UPDATE`); err != nil {
		t.Fatalf("lock: %v", err)
	}
	var errs [2]error
	var wg sync.WaitGroup
	for i := range errs {
		wg.Go(func() {
			change := PasswordChange{UserID: id, ExpectedVersion: 1, ExpectedHash: &hash, NewHash: fmt.Sprintf("new-%d", i), SessionExpiresAt: inAWeek()}
			errs[i] = errOfSession(NewPGStore(racePool).ChangePassword(ctx, change))
		})
	}
	deadline := time.Now().Add(10 * time.Second)
	for waiting := 0; waiting < len(errs); time.Sleep(5 * time.Millisecond) {
		if time.Now().After(deadline) {
			t.Fatalf("only %d changes reached the row lock", waiting)
		}
		q := `SELECT COUNT(*) FROM pg_stat_activity WHERE application_name = $1 AND wait_event_type = 'Lock'`
		if err := pool.QueryRow(ctx, q, app).Scan(&waiting); err != nil {
			t.Fatalf("waiting: %v", err)
		}
	}
	if err := hold.Rollback(ctx); err != nil {
		t.Fatalf("release: %v", err)
	}
	wg.Wait()

	won, lost := errs[0], errs[1]
	if won != nil {
		won, lost = lost, won
	}
	if won != nil || !errors.Is(lost, ErrPasswordChangeConflict) {
		t.Fatalf("errors = %v, want one success and one ErrPasswordChangeConflict", errs)
	}
	if got := auditRows(t, pool); len(got) != 1 {
		t.Fatalf("audit = %q", got)
	}
}

// A sign-in that waits while an administrator moves the account to another email must not put the old Google
// subject back: the row re-check after a lock wait still sees the provider row that was deleted meanwhile.
func TestPGStoreGoogleSignInAfterEmailChangeWait(t *testing.T) {
	for _, tc := range []struct {
		name string
		// takeover is an account that holds the Google address once the administrator has committed.
		takeover bool
	}{{"address freed", false}, {"address moved to another account", true}} {
		t.Run(tc.name, func(t *testing.T) {
			pool, dsn := newSchemaPool(t)
			ctx := t.Context()
			id := seedUser(t, pool, "old@gmail.com", nil, nil)
			other := seedUser(t, pool, "other@lab.th", nil, nil)
			mustExec(t, pool, `INSERT INTO user_auth_providers (user_id, provider, provider_user_id) VALUES ($1, 'google', 'sub-old')`, id)

			admin, err := pool.Begin(ctx)
			if err != nil {
				t.Fatalf("begin: %v", err)
			}
			defer func() { _ = admin.Rollback(context.Background()) }()
			write := func(sql string, args ...any) {
				if _, err := admin.Exec(ctx, sql, args...); err != nil {
					t.Fatalf("%s: %v", sql, err)
				}
			}
			write(`UPDATE users SET email = 'new@lab.th' WHERE id = $1`, id)
			write(`DELETE FROM user_auth_providers WHERE user_id = $1`, id)
			if tc.takeover {
				write(`UPDATE users SET email = 'old@gmail.com' WHERE id = $1`, other)
			}

			app := fmt.Sprintf("it-google-%d", time.Now().UnixNano())
			waiting, err := pgxpool.New(ctx, dsn+"&application_name="+app)
			if err != nil {
				t.Fatalf("pool: %v", err)
			}
			defer waiting.Close()
			done := make(chan error, 1)
			go func() {
				_, _, err := NewPGStore(waiting).SignInWithGoogle(ctx, "sub-old", "old@gmail.com", true, inAWeek())
				done <- err
			}()
			deadline := time.Now().Add(10 * time.Second)
			for n := 0; n == 0; time.Sleep(5 * time.Millisecond) {
				if time.Now().After(deadline) {
					t.Fatal("the sign-in never waited")
				}
				q := `SELECT COUNT(*) FROM pg_stat_activity WHERE application_name = $1 AND wait_event_type = 'Lock'`
				if err := pool.QueryRow(ctx, q, app).Scan(&n); err != nil {
					t.Fatalf("waiting: %v", err)
				}
			}
			if err := admin.Commit(ctx); err != nil {
				t.Fatalf("commit: %v", err)
			}
			if err := <-done; !errors.Is(err, ErrAccountNotInvited) {
				t.Errorf("sign-in = %v, want ErrAccountNotInvited", err)
			}
			var links int
			if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM user_auth_providers`).Scan(&links); err != nil || links != 0 {
				t.Errorf("google links = %d err=%v, want 0", links, err)
			}
		})
	}
}
