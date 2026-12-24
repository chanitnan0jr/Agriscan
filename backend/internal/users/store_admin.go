package users

import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5"

	"github.com/agriscan-pro/agriscan/backend/internal/audit"
)

// cliAdmin is an administrator row, active or not, as create-admin sees it under lock.
type cliAdmin struct {
	ID        int64
	Name      string
	SameEmail bool
	IsActive  bool
	// Pending means it never took over: its temporary password still stands and Google is not linked.
	Pending bool
}

// CreateFirstAdmin creates the administrator of a deployment that nobody has taken over yet. It refuses with
// ErrAdministratorExists when any active administrator has taken over. Otherwise a pending administrator with the same
// email, active or deactivated by an earlier run, gets a new temporary password; another email gets a new account.
// The other active pending administrators are deactivated. replaced reports that a pending one was reissued or
// deactivated. The advisory lock serializes parallel runs.
func (s *PGStore) CreateFirstAdmin(ctx context.Context, in CreateInput) (u User, replaced bool, err error) {
	u, err = s.inTx(ctx, "create first administrator", func(tx pgx.Tx) (int64, error) {
		admins, err := lockAdmins(ctx, tx, in.Email)
		if err != nil {
			return 0, err
		}
		var same cliAdmin
		for _, a := range admins {
			switch {
			case a.Pending && a.SameEmail:
				same, replaced = a, true
			case a.Pending && a.IsActive:
				replaced = true
				if err := deactivatePendingAdmin(ctx, tx, a.ID); err != nil {
					return 0, err
				}
			}
		}
		if same.ID != 0 {
			return same.ID, reissuePendingAdmin(ctx, tx, same, in)
		}
		return insertUser(ctx, tx, in, "cli")
	})
	return u, replaced && err == nil, err
}

// lockAdmins locks the administrator rows and only then, in a new statement, reads them: a password change or a Google
// sign-in that held a row has committed by now and is seen. It fails when an active one has taken over.
func lockAdmins(ctx context.Context, tx pgx.Tx, email string) ([]cliAdmin, error) {
	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))`, firstAdminLockKey); err != nil {
		return nil, fmt.Errorf("lock first administrator: %w", err)
	}
	if _, err := tx.Exec(ctx, `SELECT 1 FROM users WHERE role = 'administrator' ORDER BY id FOR NO KEY UPDATE`); err != nil {
		return nil, fmt.Errorf("lock administrators: %w", err)
	}
	const q = `
		SELECT u.id, u.name, LOWER(u.email) = LOWER($1), u.is_active,
		       u.temporary_password_expires_at IS NOT NULL
		       AND NOT EXISTS (SELECT 1 FROM user_auth_providers p WHERE p.user_id = u.id AND p.provider = 'google')
		FROM users u WHERE u.role = 'administrator' ORDER BY u.id
	`
	rows, _ := tx.Query(ctx, q, email) // a failed query surfaces from CollectRows
	admins, err := pgx.CollectRows(rows, pgx.RowToStructByPos[cliAdmin])
	if err != nil {
		return nil, fmt.Errorf("check administrators: %w", err)
	}
	for _, a := range admins {
		if a.IsActive && !a.Pending {
			return nil, ErrAdministratorExists
		}
	}
	return admins, nil
}

func deactivatePendingAdmin(ctx context.Context, tx pgx.Tx, id int64) error {
	const q = `UPDATE users SET is_active = FALSE, token_version = token_version + 1, updated_at = NOW() WHERE id = $1`
	if _, err := tx.Exec(ctx, q, id); err != nil {
		return fmt.Errorf("deactivate pending administrator: %w", err)
	}
	changes := map[string]any{"is_active": map[string]any{"from": true, "to": false}, "source": "cli"}
	return audit.WriteUser(ctx, tx, nil, auditUpdate, id, changes)
}

// reissuePendingAdmin gives the pending administrator a new temporary password and the name of this run, and
// activates it again if an earlier run had deactivated it.
func reissuePendingAdmin(ctx context.Context, tx pgx.Tx, a cliAdmin, in CreateInput) error {
	const q = `
		UPDATE users
		SET name = $2, password_hash = $3, temporary_password_expires_at = $4, is_active = TRUE,
		    token_version = token_version + 1, updated_at = NOW()
		WHERE id = $1
	`
	if _, err := tx.Exec(ctx, q, a.ID, in.Name, in.PasswordHash, in.ExpiresAt); err != nil {
		return fmt.Errorf("reissue pending administrator: %w", err)
	}
	changes := map[string]any{}
	if a.Name != in.Name {
		changes["name"] = map[string]any{"from": a.Name, "to": in.Name}
	}
	if !a.IsActive {
		changes["is_active"] = map[string]any{"from": false, "to": true}
	}
	if len(changes) > 0 {
		changes["source"] = "cli"
		if err := audit.WriteUser(ctx, tx, nil, auditUpdate, a.ID, changes); err != nil {
			return err
		}
	}
	return audit.WriteUser(ctx, tx, nil, auditResetPassword, a.ID, map[string]any{"expires_at": in.ExpiresAt, "source": "cli"})
}
