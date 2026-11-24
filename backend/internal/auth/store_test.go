package auth

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"os"
	"strings"
	"testing"
	"time"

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
		_, _ = pool.Exec(context.Background(), `DELETE FROM users WHERE id = $1`, userID)
	})

	store := NewPGStore(pool)

	u, err := store.GetUserByEmail(ctx, " "+strings.ToUpper(email)+" ")
	if err != nil || u.ID != userID || u.Email != email || u.Name != "IT Researcher" ||
		u.Role != rbac.RoleResearcher || u.PasswordHash == nil || *u.PasswordHash != argonHash ||
		u.TokenVersion != 1 || !u.IsActive {
		t.Fatalf("GetUserByEmail mismatch: u=%+v err=%v", u, err)
	}

	if err := store.IncrementTokenVersion(ctx, userID, u.TokenVersion); err != nil {
		t.Fatalf("IncrementTokenVersion: %v", err)
	}
	if err := store.IncrementTokenVersion(ctx, userID, u.TokenVersion); err != nil {
		t.Fatalf("retry IncrementTokenVersion with a revoked version: %v", err)
	}
	uAfter, err := store.GetUserByID(ctx, userID)
	if err != nil || uAfter.TokenVersion != 2 || uAfter.Email != email {
		t.Fatalf("expected token_version=2, got %+v err=%v", uAfter, err)
	}
	if _, err := store.GetUserByID(ctx, userID+999999); !errors.Is(err, ErrUserNotFound) {
		t.Fatalf("expected ErrUserNotFound for GetUserByID, got %v", err)
	}

	sub := "google-sub-" + email
	if _, err := store.ResolveGoogleUser(ctx, sub, email, false); !errors.Is(err, ErrAccountNotInvited) {
		t.Fatalf("non-authoritative email should leave the invite unlinked, got %v", err)
	}
	var providerCount int
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM user_auth_providers WHERE user_id = $1`, userID).Scan(&providerCount); err != nil || providerCount != 0 {
		t.Fatalf("rejected email created a provider link: count=%d err=%v", providerCount, err)
	}
	gUser, err := store.ResolveGoogleUser(ctx, sub, "  "+email+"  ", true)
	if err != nil || gUser.ID != userID || gUser.TokenVersion != 2 {
		t.Fatalf("ResolveGoogleUser invited: %+v err=%v", gUser, err)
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

	gUser2, err := store.ResolveGoogleUser(ctx, sub, "renamed-"+email, false)
	if err != nil || gUser2.ID != userID {
		t.Fatalf("ResolveGoogleUser repeat/provider-priority lookup: %+v err=%v", gUser2, err)
	}
	// Attempting to link a different Google subject ID to an already-linked user rejects with ErrProviderMismatch
	// and preserves the original provider_user_id in user_auth_providers.
	if _, err := store.ResolveGoogleUser(ctx, "different-sub-"+email, email, true); !errors.Is(err, ErrProviderMismatch) {
		t.Fatalf("expected ErrProviderMismatch for conflicting Google sub, got %v", err)
	}
	var keptSub, keptEmail string
	if err := pool.QueryRow(ctx, `SELECT provider_user_id, email FROM user_auth_providers WHERE user_id = $1`, userID).Scan(&keptSub, &keptEmail); err != nil || keptSub != sub || keptEmail != "renamed-"+email {
		t.Fatalf("expected linked provider and its email preserved, got sub=%q email=%q err=%v", keptSub, keptEmail, err)
	}
	if _, err := store.ResolveGoogleUser(ctx, "uninvited-sub", "uninvited-it@lab.th", true); !errors.Is(err, ErrAccountNotInvited) {
		t.Fatalf("expected ErrAccountNotInvited, got %v", err)
	}
	if _, err := store.GetUserByEmail(ctx, "nonexistent-"+email); !errors.Is(err, ErrUserNotFound) {
		t.Fatalf("expected ErrUserNotFound, got %v", err)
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
		_, _ = pool.Exec(context.Background(), `DELETE FROM users WHERE id = $1`, user2ID)
	})

	// Active unlinked user with >255-char provider_user_id fails upsert VARCHAR(255).
	if _, err := store.ResolveGoogleUser(ctx, strings.Repeat("x", 260), email2, true); err == nil {
		t.Fatal("expected ResolveGoogleUser with >255-char providerUserID to fail upsert VARCHAR(255)")
	}

	// Invalid UTF-8 NUL byte fails tx.QueryRow after tx.Begin succeeds.
	if _, err := store.ResolveGoogleUser(ctx, sub, "bad\x00@lab.th", true); err == nil || !strings.Contains(err.Error(), "lookup google user") {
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

	if _, commitErr := store.ResolveGoogleUser(ctx, commitSub, email2, true); commitErr == nil || !strings.Contains(commitErr.Error(), "commit google auth tx") {
		t.Fatalf("expected commit google auth tx error, got %v", commitErr)
	}
	_, _ = pool.Exec(ctx, `DROP TRIGGER IF EXISTS trg_fail_auth_commit ON user_auth_providers`)

	// Inactive user rejected by ResolveGoogleUser -> ErrAccountInactive.
	if _, err := pool.Exec(ctx, `UPDATE users SET is_active = FALSE WHERE id = $1`, userID); err != nil {
		t.Fatalf("disable user: %v", err)
	}
	if _, err := store.ResolveGoogleUser(ctx, sub, email, true); !errors.Is(err, ErrAccountInactive) {
		t.Fatalf("expected ErrAccountInactive, got %v", err)
	}

	// Cancelled context triggers query/tx error returns carrying context.Canceled.
	cancelCtx, cancelChild := context.WithCancel(ctx)
	cancelChild()
	if _, err := store.GetUserByEmail(cancelCtx, email); !errors.Is(err, context.Canceled) {
		t.Fatalf("expected context.Canceled from GetUserByEmail, got %v", err)
	}
	if err := store.IncrementTokenVersion(cancelCtx, userID, uAfter.TokenVersion); !errors.Is(err, context.Canceled) {
		t.Fatalf("expected context.Canceled from IncrementTokenVersion, got %v", err)
	}
	if _, err := store.ResolveGoogleUser(cancelCtx, sub, email, true); !errors.Is(err, context.Canceled) {
		t.Fatalf("expected context.Canceled from ResolveGoogleUser, got %v", err)
	}
}
