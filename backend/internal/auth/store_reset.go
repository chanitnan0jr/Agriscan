package auth

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/agriscan-pro/agriscan/backend/internal/audit"
)

// PasswordReset is a link to store for the account of Email.
type PasswordReset struct {
	Email     string
	TokenHash []byte
	ExpiresAt time.Time
	// NotSentFrom refuses the request when the account was sent a link after this moment.
	NotSentFrom time.Time
}

// usableReset selects the open link with hash $1: in time, and sent since the sessions of the account last ended.
const usableReset = `r.token_hash = $1 AND r.expires_at > NOW() AND r.user_id = u.id AND r.token_version = u.token_version AND u.is_active`

// CreatePasswordReset replaces the link of an active account and records the request. It returns ErrUserNotFound when
// no link may be sent: no such account, one that is switched off, or one that was sent a link moments ago.
func (s *PGStore) CreatePasswordReset(ctx context.Context, in PasswordReset) (User, error) {
	if strings.ContainsRune(in.Email, 0) { // as in GetUserByEmail
		return User{}, ErrUserNotFound
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return User{}, fmt.Errorf("begin reset request tx: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	const q = `
		WITH sent AS (
			INSERT INTO password_resets AS r (user_id, token_hash, token_version, expires_at)
			SELECT id, $2, token_version, $3 FROM users WHERE LOWER(email) = LOWER($1) AND is_active
			ON CONFLICT (user_id) DO UPDATE
			SET token_hash = EXCLUDED.token_hash, token_version = EXCLUDED.token_version,
			    expires_at = EXCLUDED.expires_at, requested_at = NOW()
			WHERE r.requested_at <= $4
			RETURNING user_id
		)
		SELECT ` + userColumns + ` FROM users WHERE id = (SELECT user_id FROM sent)
	`
	u, err := scanUser(tx.QueryRow(ctx, q, in.Email, in.TokenHash, in.ExpiresAt, in.NotSentFrom))
	if errors.Is(err, pgx.ErrNoRows) {
		return User{}, ErrUserNotFound
	}
	if err != nil {
		return User{}, fmt.Errorf("store reset link: %w", err)
	}
	// No actor: whoever asks has not shown who they are.
	if err := audit.WriteUser(ctx, tx, nil, audit.AccountPasswordResetRequest, u.ID, map[string]any{}); err != nil {
		return User{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return User{}, fmt.Errorf("commit reset request tx: %w", err)
	}
	return u, nil
}

// ReleasePasswordReset ends the pause before the next link. The link itself stays usable: a mail server can fail after
// it took the message.
func (s *PGStore) ReleasePasswordReset(ctx context.Context, tokenHash []byte) error {
	if _, err := s.pool.Exec(ctx, `UPDATE password_resets SET requested_at = '-infinity' WHERE token_hash = $1`, tokenHash); err != nil {
		return fmt.Errorf("release reset link: %w", err)
	}
	return nil
}

// GetPasswordResetUser returns the account that a usable link belongs to, or ErrResetLinkInvalid.
func (s *PGStore) GetPasswordResetUser(ctx context.Context, tokenHash []byte) (User, error) {
	u, err := s.queryUser(ctx, `
		SELECT `+userColumns+` FROM users u WHERE EXISTS (SELECT 1 FROM password_resets r WHERE `+usableReset+`)
	`, tokenHash)
	if errors.Is(err, ErrUserNotFound) {
		return User{}, ErrResetLinkInvalid
	}
	return u, err
}

// ResetPassword uses a link up: it sets the new hash, clears a temporary password, ends every session of the account
// and records it. Of two requests with one link the second finds token_version moved and gets ErrResetLinkInvalid.
func (s *PGStore) ResetPassword(ctx context.Context, tokenHash []byte, newHash string) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin reset password tx: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	const q = `
		UPDATE users u
		SET password_hash = $2, temporary_password_expires_at = NULL, token_version = u.token_version + 1, updated_at = NOW()
		FROM password_resets r
		WHERE ` + usableReset + `
		RETURNING u.id
	`
	var userID int64
	err = tx.QueryRow(ctx, q, tokenHash, newHash).Scan(&userID)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrResetLinkInvalid
	}
	if err != nil {
		return fmt.Errorf("reset password: %w", err)
	}
	const end = `WITH link AS (DELETE FROM password_resets WHERE user_id = $1) DELETE FROM user_sessions WHERE user_id = $1`
	if _, err := tx.Exec(ctx, end, userID); err != nil {
		return fmt.Errorf("end reset link and sessions: %w", err)
	}
	if err := audit.WriteUser(ctx, tx, &userID, audit.AccountPasswordReset, userID, map[string]any{}); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit reset password tx: %w", err)
	}
	return nil
}
