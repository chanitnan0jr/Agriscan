package users

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/agriscan-pro/agriscan/backend/internal/audit"
	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
)

const (
	auditCreate        = audit.UserCreate
	auditUpdate        = audit.UserUpdate
	auditResetPassword = audit.UserResetPassword
	auditDelete        = audit.UserDelete

	pgerrUniqueViolation = "23505"
	// firstAdminLockKey serializes concurrent create-admin runs through one advisory transaction lock.
	firstAdminLockKey = "agriscan:create-admin"
)

// lockRow is a user row read under lock.
type lockRow struct {
	ID        int64
	Email     string
	Name      string
	Role      rbac.Role
	IsActive  bool
	UpdatedAt time.Time
}

// versionMatches compares the locked row version with the client's updated_at at PostgreSQL's microsecond precision.
func (l lockRow) versionMatches(expected time.Time) bool {
	return l.UpdatedAt.Truncate(time.Microsecond).Equal(expected.Truncate(time.Microsecond))
}

// lockUser locks the target and every administrator row in ascending id order, in one statement, and then checks
// that the actor is still an active administrator: it may have been demoted while this write waited. Every users write
// takes this lock set in this order, so concurrent writes serialize instead of deadlocking. With the self-change rule
// this also means an active administrator always remains. NO KEY UPDATE lets inserts that reference an administrator
// carry on. id 0 means there is no target (create).
func lockUser(ctx context.Context, tx pgx.Tx, id, actorID int64) (lockRow, error) {
	const q = `
		SELECT id, email, name, role, is_active, updated_at
		FROM users WHERE id = $1 OR role = 'administrator'
		ORDER BY id FOR NO KEY UPDATE
	`
	rows, _ := tx.Query(ctx, q, id) // a failed query surfaces from CollectRows
	all, err := pgx.CollectRows(rows, pgx.RowToStructByPos[lockRow])
	if err != nil {
		return lockRow{}, fmt.Errorf("lock users: %w", err)
	}
	var target lockRow
	found, actorOK := id == 0, false
	for _, r := range all {
		if r.ID == actorID {
			scope, _ := rbac.Resolve(r.Role, rbac.ActionUserManage)
			actorOK = scope == rbac.ScopeAllAccounts && r.IsActive
		}
		if r.ID == id {
			target, found = r, true
		}
	}
	if !actorOK {
		return lockRow{}, ErrActorRevoked
	}
	if !found {
		return lockRow{}, ErrNotFound
	}
	return target, nil
}

// inTx runs write inside a transaction, commits, and returns the stored state of the user id it names.
func (s *PGStore) inTx(ctx context.Context, op string, write func(pgx.Tx) (int64, error)) (User, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return User{}, fmt.Errorf("begin %s tx: %w", op, err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	id, err := write(tx)
	if err != nil {
		return User{}, err
	}
	u, err := getUser(ctx, tx, id)
	if err != nil {
		return User{}, fmt.Errorf("reload %s: %w", op, err)
	}
	if err := tx.Commit(ctx); err != nil {
		return User{}, fmt.Errorf("commit %s tx: %w", op, err)
	}
	return u, nil
}

func isUniqueViolation(err error) bool {
	pgErr, ok := errors.AsType[*pgconn.PgError](err)
	return ok && pgErr.Code == pgerrUniqueViolation
}

// insertUser inserts the account and its audit row; a taken email (case-insensitive) is ErrDuplicateEmail.
func insertUser(ctx context.Context, tx pgx.Tx, in CreateInput, source string) (int64, error) {
	const q = `
		INSERT INTO users (email, name, role, password_hash, temporary_password_expires_at)
		VALUES ($1, $2, $3, $4, $5) RETURNING id
	`
	var id int64
	err := tx.QueryRow(ctx, q, in.Email, in.Name, in.Role, in.PasswordHash, in.ExpiresAt).Scan(&id)
	if isUniqueViolation(err) {
		return 0, ErrDuplicateEmail
	}
	if err != nil {
		return 0, fmt.Errorf("insert user: %w", err)
	}
	changes := map[string]any{"email": in.Email, "name": in.Name, "role": in.Role, "source": source}
	return id, audit.WriteUser(ctx, tx, in.ActorID, auditCreate, id, changes)
}

// Create inserts an account and its audit row in one transaction, if the actor is still an administrator.
func (s *PGStore) Create(ctx context.Context, in CreateInput) (User, error) {
	return s.inTx(ctx, "create user", func(tx pgx.Tx) (int64, error) {
		var actorID int64 // 0 matches no account
		if in.ActorID != nil {
			actorID = *in.ActorID
		}
		if _, err := lockUser(ctx, tx, 0, actorID); err != nil {
			return 0, err
		}
		return insertUser(ctx, tx, in, "api")
	})
}

// Update locks the target and the administrators and re-checks the actor, then enforces the optimistic version and the
// self-change rule before writing. A change of role, email or active state ends the account's sessions,
// and a different email address removes the Google link so the old Google account cannot sign in (a change of letter case
// keeps it, because addresses are matched case-insensitively). An update that changes nothing writes nothing.
func (s *PGStore) Update(ctx context.Context, id int64, in UpdateInput) (User, error) {
	return s.inTx(ctx, "update user", func(tx pgx.Tx) (int64, error) {
		cur, err := lockUser(ctx, tx, id, in.ActorID)
		if err != nil {
			return 0, err
		}
		if !cur.versionMatches(in.ExpectedUpdatedAt) {
			return 0, ErrVersionConflict
		}
		next, changes := in.apply(cur)
		sensitive := next.Email != cur.Email || next.Role != cur.Role || next.IsActive != cur.IsActive
		if sensitive && in.ActorID == id {
			return 0, ErrSelfChange
		}
		if len(changes) == 0 {
			return id, nil
		}
		if err := writeUpdate(ctx, tx, next, sensitive); err != nil {
			return 0, err
		}
		if !strings.EqualFold(cur.Email, next.Email) {
			if err := unlinkGoogle(ctx, tx, id, changes); err != nil {
				return 0, err
			}
		}
		return id, audit.WriteUser(ctx, tx, &in.ActorID, auditUpdate, id, changes)
	})
}

// apply returns the row with the update applied and the {from, to} diff of every field that really changed.
func (in UpdateInput) apply(cur lockRow) (lockRow, map[string]any) {
	next, changes := cur, map[string]any{}
	diff := func(field string, from, to any) {
		changes[field] = map[string]any{"from": from, "to": to}
	}
	if in.Email != nil && *in.Email != cur.Email {
		next.Email = *in.Email
		diff("email", cur.Email, next.Email)
	}
	if in.Name != nil && *in.Name != cur.Name {
		next.Name = *in.Name
		diff("name", cur.Name, next.Name)
	}
	if in.Role != nil && *in.Role != cur.Role {
		next.Role = *in.Role
		diff("role", cur.Role, next.Role)
	}
	if in.IsActive != nil && *in.IsActive != cur.IsActive {
		next.IsActive = *in.IsActive
		diff("is_active", cur.IsActive, next.IsActive)
	}
	return next, changes
}

// writeUpdate stores next; sensitive bumps token_version.
func writeUpdate(ctx context.Context, tx pgx.Tx, next lockRow, sensitive bool) error {
	const q = `
		UPDATE users
		SET email = $2, name = $3, role = $4, is_active = $5,
		    token_version = token_version + $6, updated_at = NOW()
		WHERE id = $1
	`
	bump := 0
	if sensitive {
		bump = 1
	}
	if _, err := tx.Exec(ctx, q, next.ID, next.Email, next.Name, next.Role, next.IsActive, bump); err != nil {
		if isUniqueViolation(err) {
			return ErrDuplicateEmail
		}
		return fmt.Errorf("update user: %w", err)
	}
	return nil
}

// unlinkGoogle removes the account's Google link and records that in changes.
func unlinkGoogle(ctx context.Context, tx pgx.Tx, id int64, changes map[string]any) error {
	tag, err := tx.Exec(ctx, `DELETE FROM user_auth_providers WHERE user_id = $1`, id)
	if err != nil {
		return fmt.Errorf("unlink google: %w", err)
	}
	if tag.RowsAffected() > 0 {
		changes["google_unlinked"] = true
	}
	return nil
}

// ResetPassword replaces the account's password with a temporary one and ends its sessions.
func (s *PGStore) ResetPassword(ctx context.Context, id int64, in ResetInput) (User, error) {
	return s.inTx(ctx, "reset password", func(tx pgx.Tx) (int64, error) {
		if _, err := lockUser(ctx, tx, id, in.ActorID); err != nil {
			return 0, err
		}
		if in.ActorID == id {
			return 0, ErrSelfChange
		}
		const q = `
			UPDATE users
			SET password_hash = $2, temporary_password_expires_at = $3, token_version = token_version + 1, updated_at = NOW()
			WHERE id = $1
		`
		if _, err := tx.Exec(ctx, q, id, in.PasswordHash, in.ExpiresAt); err != nil {
			return 0, fmt.Errorf("reset password: %w", err)
		}
		return id, audit.WriteUser(ctx, tx, &in.ActorID, auditResetPassword, id, map[string]any{"expires_at": in.ExpiresAt})
	})
}

// Delete removes an account that no table references. Row locks make the check and the delete one atomic step.
func (s *PGStore) Delete(ctx context.Context, id, actorID int64) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin delete user tx: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	cur, err := lockUser(ctx, tx, id, actorID)
	if err != nil {
		return err
	}
	if actorID == id {
		return ErrSelfChange
	}
	// FOR UPDATE also waits for a first sample or audit row that references the target and is not committed yet,
	// so that the counts of the next statement see it.
	if _, err := tx.Exec(ctx, `SELECT 1 FROM users WHERE id = $1 FOR UPDATE`, id); err != nil {
		return fmt.Errorf("lock delete target: %w", err)
	}
	tag, err := tx.Exec(ctx, `DELETE FROM users u WHERE u.id = $1 AND`+neverUsed, id)
	if err != nil {
		return fmt.Errorf("delete user: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return ErrUserHasActivity
	}
	changes := map[string]any{"email": cur.Email, "name": cur.Name, "role": cur.Role}
	if err := audit.WriteUser(ctx, tx, &actorID, auditDelete, id, changes); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit delete user tx: %w", err)
	}
	return nil
}
