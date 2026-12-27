package auth

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/agriscan-pro/agriscan/backend/internal/testdb"
)

// link is a request for a link whose hash is token, valid for an hour and not held back by an earlier one.
func link(email, token string) PasswordReset {
	return PasswordReset{Email: email, TokenHash: []byte(token), ExpiresAt: time.Now().Add(time.Hour), NotSentFrom: time.Now().Add(time.Hour)}
}

func resetAudit(t *testing.T, pool *pgxpool.Pool) (rows []string) {
	t.Helper()
	var all string
	q := `SELECT COALESCE(string_agg(COALESCE(actor_id::text, 'nobody') || ' ' || action || ' ' || resource_type || '/' || resource_id || ' ' || metadata::text, E'\n' ORDER BY id), '') FROM audit_logs`
	if err := pool.QueryRow(t.Context(), q).Scan(&all); err != nil {
		t.Fatalf("audit: %v", err)
	}
	return strings.Split(all, "\n")
}

func TestPGStorePasswordReset(t *testing.T) {
	pool, _ := testdb.New(t)
	ctx := t.Context()
	store := NewPGStore(pool)
	hash, expired := "old-hash", time.Now().Add(-time.Hour)
	id := seedUser(t, pool, "me@lab.test", &hash, &expired) // an invitation whose temporary password ran out
	other := seedUser(t, pool, "other@lab.test", &hash, nil)
	for _, user := range []int64{id, id, other} {
		if _, err := store.StartSession(ctx, user, MethodPassword, inAWeek()); err != nil {
			t.Fatalf("session: %v", err)
		}
	}
	mustExec(t, pool, `DELETE FROM audit_logs`)

	u, err := store.CreatePasswordReset(ctx, link("ME@lab.test", "first"))
	if err != nil || u.ID != id || u.Email != "me@lab.test" {
		t.Fatalf("create = %+v err=%v", u, err)
	}
	if _, err := store.CreatePasswordReset(ctx, link("me@lab.test", "second")); err != nil {
		t.Fatalf("create again: %v", err)
	}
	if _, err := store.CreatePasswordReset(ctx, link("other@lab.test", "of-other")); err != nil {
		t.Fatalf("create for another account: %v", err)
	}
	if err := errOf(store.GetPasswordResetUser(ctx, []byte("first"))); !errors.Is(err, ErrResetLinkInvalid) {
		t.Fatalf("replaced link = %v", err)
	}
	if u, err := store.GetPasswordResetUser(ctx, []byte("second")); err != nil || u.ID != id || u.Name != "Old Name" {
		t.Fatalf("newest link = %+v err=%v", u, err)
	}

	if err := store.ResetPassword(ctx, []byte("second"), "new-hash"); err != nil {
		t.Fatalf("reset: %v", err)
	}
	u, err = store.GetUserByID(ctx, id)
	if err != nil || *u.PasswordHash != "new-hash" || u.TokenVersion != 2 || u.MustChangePassword {
		t.Fatalf("after reset = %+v err=%v", u, err)
	}
	if mine, others := openSessions(t, pool, id), openSessions(t, pool, other); len(mine) != 0 || len(others) != 1 {
		t.Fatalf("sessions = %v and %v, want none and one", mine, others)
	}
	if err := store.ResetPassword(ctx, []byte("second"), "x"); !errors.Is(err, ErrResetLinkInvalid) {
		t.Fatalf("second use = %v", err)
	}
	if err := errOf(store.GetPasswordResetUser(ctx, []byte("of-other"))); err != nil {
		t.Fatalf("the link of the other account = %v", err)
	}
	want := []string{
		fmt.Sprintf("nobody account.password_reset_request user/%d {}", id),
		fmt.Sprintf("nobody account.password_reset_request user/%d {}", id),
		fmt.Sprintf("nobody account.password_reset_request user/%d {}", other),
		fmt.Sprintf("%d account.password_reset user/%d {}", id, id),
	}
	if got := resetAudit(t, pool); !slices.Equal(got, want) {
		t.Fatalf("audit = %q, want %q", got, want)
	}

	// A used link leaves no row behind, so the next request is not held back.
	soon := link("me@lab.test", "third")
	soon.NotSentFrom = time.Now().Add(-time.Hour)
	if _, err := store.CreatePasswordReset(ctx, soon); err != nil {
		t.Fatalf("request after a reset: %v", err)
	}
}

func TestPGStorePasswordResetSendsNothing(t *testing.T) {
	pool, _ := testdb.New(t)
	ctx := t.Context()
	store := NewPGStore(pool)
	hash := "old-hash"
	seedUser(t, pool, "me@lab.test", &hash, nil)
	off := seedUser(t, pool, "off@lab.test", &hash, nil)
	mustExec(t, pool, `UPDATE users SET is_active = FALSE WHERE id = $1`, off)
	for _, email := range []string{"nobody@lab.test", "off@lab.test", "", "me@lab.test\x00"} {
		if err := errOf(store.CreatePasswordReset(ctx, link(email, "x"))); !errors.Is(err, ErrUserNotFound) {
			t.Errorf("%q = %v", email, err)
		}
	}
	if got := resetAudit(t, pool); got[0] != "" {
		t.Fatalf("audit = %q", got)
	}

	if _, err := store.CreatePasswordReset(ctx, link("me@lab.test", "first")); err != nil {
		t.Fatalf("create: %v", err)
	}
	mustExec(t, pool, `UPDATE password_resets SET requested_at = NOW() - INTERVAL '90 seconds'`)
	again := link("me@lab.test", "second")
	again.NotSentFrom = time.Now().Add(-2 * time.Minute)
	if err := errOf(store.CreatePasswordReset(ctx, again)); !errors.Is(err, ErrUserNotFound) {
		t.Fatalf("90 seconds later = %v", err)
	}
	if err := errOf(store.GetPasswordResetUser(ctx, []byte("first"))); err != nil {
		t.Fatalf("a request that was held back broke the link: %v", err)
	}
	again.NotSentFrom = time.Now().Add(-time.Minute)
	if _, err := store.CreatePasswordReset(ctx, again); err != nil {
		t.Fatalf("after the pause: %v", err)
	}
	// The pause counts from the newest link.
	if err := errOf(store.CreatePasswordReset(ctx, PasswordReset{Email: "me@lab.test", TokenHash: []byte("third"), ExpiresAt: inAWeek(), NotSentFrom: time.Now().Add(-time.Minute)})); !errors.Is(err, ErrUserNotFound) {
		t.Fatalf("moments after the second link = %v", err)
	}

	// An email that could not be sent ends the pause of its own account and leaves the link as it is.
	seedUser(t, pool, "other@lab.test", &hash, nil)
	if _, err := store.CreatePasswordReset(ctx, link("other@lab.test", "of-other")); err != nil {
		t.Fatalf("create for another account: %v", err)
	}
	if err := store.ReleasePasswordReset(ctx, []byte("second")); err != nil {
		t.Fatalf("release: %v", err)
	}
	if err := errOf(store.GetPasswordResetUser(ctx, []byte("second"))); err != nil {
		t.Fatalf("released link = %v", err)
	}
	for email, want := range map[string]error{"me@lab.test": nil, "other@lab.test": ErrUserNotFound} {
		next := link(email, "next of "+email)
		next.NotSentFrom = time.Now().Add(-2 * time.Minute)
		if err := errOf(store.CreatePasswordReset(ctx, next)); !errors.Is(err, want) {
			t.Errorf("%s asks again after the release = %v, want %v", email, err, want)
		}
	}
}

// Whatever ends the sessions of an account also ends its link: an old mailbox must not outlive an email change.
func TestPGStoreResetLinkEnds(t *testing.T) {
	pool, _ := testdb.New(t)
	ctx := t.Context()
	store := NewPGStore(pool)
	hash := "old-hash"
	id := seedUser(t, pool, "me@lab.test", &hash, nil)
	for name, change := range map[string]string{
		"time ran out":  `UPDATE password_resets SET expires_at = NOW()`,
		"sessions end":  `UPDATE users SET token_version = token_version + 1`,
		"switched off":  `UPDATE users SET is_active = FALSE`,
		"unknown token": `UPDATE password_resets SET token_hash = 'another'`,
	} {
		mustExec(t, pool, `UPDATE users SET is_active = TRUE`)
		if _, err := store.CreatePasswordReset(ctx, link("me@lab.test", "token")); err != nil {
			t.Fatalf("%s: create: %v", name, err)
		}
		mustExec(t, pool, change)
		if err := errOf(store.GetPasswordResetUser(ctx, []byte("token"))); !errors.Is(err, ErrResetLinkInvalid) {
			t.Errorf("%s: look up = %v", name, err)
		}
		if err := store.ResetPassword(ctx, []byte("token"), "stolen"); !errors.Is(err, ErrResetLinkInvalid) {
			t.Errorf("%s: reset = %v", name, err)
		}
	}
	if u, err := store.GetUserByID(ctx, id); err != nil || *u.PasswordHash != "old-hash" {
		t.Fatalf("account = %+v err=%v", u, err)
	}
}

func TestPGStoreResetFailuresRollBack(t *testing.T) {
	pool, dsn := testdb.New(t)
	ctx := t.Context()
	store := NewPGStore(pool)
	hash := "old-hash"
	id := seedUser(t, pool, "me@lab.test", &hash, nil)
	mustExec(t, pool, `INSERT INTO user_sessions (user_id, expires_at) VALUES ($1, NOW() + INTERVAL '1 day')`, id)
	mustExec(t, pool, `INSERT INTO password_resets (user_id, token_hash, token_version, expires_at) VALUES ($1, 'token', 1, NOW() + INTERVAL '1 hour')`, id)
	mustExec(t, pool, `CREATE FUNCTION fail_fn() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'simulated failure'; END $$`)

	writes := map[string]func(*PGStore) error{
		"request": func(s *PGStore) error { return errOf(s.CreatePasswordReset(ctx, link("me@lab.test", "newer"))) },
		"reset":   func(s *PGStore) error { return s.ResetPassword(ctx, []byte("token"), "new-hash") },
	}
	for _, tc := range []struct{ write, trigger, table, want string }{
		{"request", `BEFORE UPDATE`, "password_resets", "store reset link"},
		{"request", `BEFORE INSERT`, "audit_logs", "insert audit log"},
		{"request", `AFTER INSERT`, "audit_logs", "commit reset request tx"},
		{"reset", `BEFORE UPDATE`, "users", "reset password"},
		{"reset", `BEFORE DELETE`, "user_sessions", "end reset link and sessions"},
		{"reset", `BEFORE DELETE`, "password_resets", "end reset link and sessions"},
		{"reset", `BEFORE INSERT`, "audit_logs", "insert audit log"},
		{"reset", `AFTER INSERT`, "audit_logs", "commit reset password tx"},
	} {
		kind, deferred := "TRIGGER", ""
		if strings.HasPrefix(tc.want, "commit") {
			kind, deferred = "CONSTRAINT TRIGGER", " DEFERRABLE INITIALLY DEFERRED"
		}
		mustExec(t, pool, `CREATE `+kind+` broken `+tc.trigger+` ON `+tc.table+deferred+` FOR EACH ROW EXECUTE FUNCTION fail_fn()`)
		err := writes[tc.write](store)
		mustExec(t, pool, `DROP TRIGGER broken ON `+tc.table)
		if err == nil || !strings.Contains(err.Error(), tc.want) {
			t.Errorf("%s with a broken %s: err = %v, want %q", tc.write, tc.table, err, tc.want)
		}
		var state string
		q := `SELECT password_hash || token_version || (SELECT convert_from(token_hash, 'UTF8') FROM password_resets)
			|| (SELECT COUNT(*) FROM user_sessions) || (SELECT COUNT(*) FROM audit_logs) FROM users`
		if err := pool.QueryRow(ctx, q).Scan(&state); err != nil || state != "old-hash1token10" {
			t.Errorf("%s (%s) was not rolled back: %q err=%v", tc.write, tc.want, state, err)
		}
	}

	closed, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatalf("closed pool: %v", err)
	}
	closed.Close()
	for name, want := range map[string]string{"request": "begin reset request tx", "reset": "begin reset password tx"} {
		if err := writes[name](NewPGStore(closed)); err == nil || !strings.Contains(err.Error(), want) {
			t.Errorf("%s on a closed pool = %v", name, err)
		}
	}
	if err := NewPGStore(closed).ReleasePasswordReset(ctx, []byte("token")); err == nil || !strings.Contains(err.Error(), "release reset link") {
		t.Errorf("release on a closed pool = %v", err)
	}
	if err := errOf(NewPGStore(closed).GetPasswordResetUser(ctx, []byte("token"))); err == nil || errors.Is(err, ErrResetLinkInvalid) {
		t.Errorf("look up on a closed pool = %v", err)
	}
}

// Two people press the button with one link: both wait for the row of the account, and only one password is set.
func TestPGStoreParallelResets(t *testing.T) {
	pool, dsn := testdb.New(t)
	ctx := t.Context()
	hash := "old-hash"
	seedUser(t, pool, "me@lab.test", &hash, nil)
	if _, err := NewPGStore(pool).CreatePasswordReset(ctx, link("me@lab.test", "token")); err != nil {
		t.Fatalf("create: %v", err)
	}
	app := fmt.Sprintf("it-reset-race-%d", time.Now().UnixNano())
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
		wg.Go(func() { errs[i] = NewPGStore(racePool).ResetPassword(ctx, []byte("token"), fmt.Sprintf("new-%d", i)) })
	}
	deadline := time.Now().Add(10 * time.Second)
	for waiting := 0; waiting < len(errs); time.Sleep(5 * time.Millisecond) {
		if time.Now().After(deadline) {
			t.Fatalf("only %d resets reached the row lock", waiting)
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
	if (errs[0] == nil) == (errs[1] == nil) || !errors.Is(errors.Join(errs[0], errs[1]), ErrResetLinkInvalid) {
		t.Fatalf("errors = %v, want one success and one ErrResetLinkInvalid", errs)
	}
}
