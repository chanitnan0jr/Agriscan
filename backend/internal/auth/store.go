package auth

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
)

var (
	// ErrUserNotFound indicates no user record matches the lookup criteria.
	ErrUserNotFound = errors.New("user not found")
	// ErrAccountNotInvited indicates a Google OIDC identity has no invited users row.
	ErrAccountNotInvited = errors.New("account not invited")
	// ErrAccountInactive indicates the user account is disabled (is_active = false).
	ErrAccountInactive = errors.New("account inactive")
	// ErrProviderMismatch indicates the user is already linked to a different Google subject ID.
	ErrProviderMismatch = errors.New("google subject does not match linked provider identity")
)

// User represents a row in the PostgreSQL users table.
type User struct {
	ID           int64     `json:"id"`
	Email        string    `json:"email"`
	Name         string    `json:"name"`
	Role         rbac.Role `json:"role"`
	PasswordHash *string   `json:"-"`
	TokenVersion int       `json:"-"`
	IsActive     bool      `json:"-"`
}

// Store defines the persistence operations required by the authentication service.
type Store interface {
	GetUserByEmail(ctx context.Context, email string) (User, error)
	GetUserByID(ctx context.Context, id int64) (User, error)
	IncrementTokenVersion(ctx context.Context, userID int64, expectedVersion int) error
	ResolveGoogleUser(ctx context.Context, providerUserID, email string, linkByEmail bool) (User, error)
}

// PGStore implements Store backed by a PostgreSQL 16 pgxpool.Pool.
type PGStore struct {
	pool *pgxpool.Pool
}

// NewPGStore creates a PGStore backed by pool.
func NewPGStore(pool *pgxpool.Pool) *PGStore {
	return &PGStore{pool: pool}
}

func (s *PGStore) queryUser(ctx context.Context, query string, arg any) (User, error) {
	var u User
	err := s.pool.QueryRow(ctx, query, arg).Scan(
		&u.ID, &u.Email, &u.Name, &u.Role, &u.PasswordHash, &u.TokenVersion, &u.IsActive,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return User{}, ErrUserNotFound
	}
	if err != nil {
		return User{}, fmt.Errorf("query user: %w", err)
	}
	return u, nil
}

// GetUserByEmail looks up a user case-insensitively using uq_users_email_ci (LOWER(email)).
func (s *PGStore) GetUserByEmail(ctx context.Context, email string) (User, error) {
	return s.queryUser(ctx, `SELECT id, email, name, role, password_hash, token_version, is_active FROM users WHERE LOWER(email) = LOWER($1)`, strings.TrimSpace(email))
}

// GetUserByID looks up a user by primary key.
func (s *PGStore) GetUserByID(ctx context.Context, id int64) (User, error) {
	return s.queryUser(ctx, `SELECT id, email, name, role, password_hash, token_version, is_active FROM users WHERE id = $1`, id)
}

// IncrementTokenVersion revokes the matching session generation. Already-revoked sessions are a no-op.
func (s *PGStore) IncrementTokenVersion(ctx context.Context, userID int64, expectedVersion int) error {
	_, err := s.pool.Exec(ctx, `
		UPDATE users
		SET token_version = token_version + 1, updated_at = NOW()
		WHERE id = $1 AND token_version = $2
	`, userID, expectedVersion)
	if err != nil {
		return fmt.Errorf("increment token version: %w", err)
	}
	return nil
}

// ResolveGoogleUser finds a linked Google subject or uses an authoritative email to link an invite.
func (s *PGStore) ResolveGoogleUser(ctx context.Context, providerUserID, email string, linkByEmail bool) (User, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return User{}, fmt.Errorf("begin google auth tx: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	const lookupQ = `
		SELECT u.id, u.email, u.name, u.role, u.password_hash, u.token_version, u.is_active
		FROM users u
		LEFT JOIN user_auth_providers p ON p.user_id = u.id AND p.provider = 'google'
		WHERE p.provider_user_id = $1 OR ($3 AND LOWER(u.email) = LOWER($2))
		ORDER BY (p.provider_user_id = $1) DESC NULLS LAST
		LIMIT 1
		FOR UPDATE OF u
	`
	cleanEmail := strings.TrimSpace(email)
	var u User
	err = tx.QueryRow(ctx, lookupQ, providerUserID, cleanEmail, linkByEmail).Scan(
		&u.ID, &u.Email, &u.Name, &u.Role, &u.PasswordHash, &u.TokenVersion, &u.IsActive,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return User{}, ErrAccountNotInvited
	}
	if err != nil {
		return User{}, fmt.Errorf("lookup google user: %w", err)
	}
	if !u.IsActive {
		return User{}, ErrAccountInactive
	}
	const upsertProviderQ = `
		INSERT INTO user_auth_providers (user_id, provider, provider_user_id, email, last_used_at)
		VALUES ($1, 'google', $2, $3, NOW())
		ON CONFLICT (user_id, provider)
		DO UPDATE SET email = EXCLUDED.email,
		              last_used_at = NOW()
		WHERE user_auth_providers.provider_user_id = EXCLUDED.provider_user_id
	`
	tag, err := tx.Exec(ctx, upsertProviderQ, u.ID, providerUserID, cleanEmail)
	if err != nil {
		return User{}, fmt.Errorf("upsert user_auth_providers: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return User{}, ErrProviderMismatch
	}

	if err := tx.Commit(ctx); err != nil {
		return User{}, fmt.Errorf("commit google auth tx: %w", err)
	}
	return u, nil
}
