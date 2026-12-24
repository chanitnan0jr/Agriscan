package auth

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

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
	// ErrPasswordChangeConflict indicates the password or session the change was verified against has since changed.
	ErrPasswordChangeConflict = errors.New("password changed concurrently")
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
	// MustChangePassword is true while the password is an administrator-issued temporary one.
	MustChangePassword bool `json:"must_change_password"`
	// TemporaryPasswordExpiresAt is when that temporary password stops working for sign-in; nil otherwise.
	TemporaryPasswordExpiresAt *time.Time `json:"-"`
}

// Account is the signed-in user's own account page payload.
type Account struct {
	Email              string    `json:"email"`
	Name               string    `json:"name"`
	Role               rbac.Role `json:"role"`
	HasPassword        bool      `json:"has_password"`
	MustChangePassword bool      `json:"must_change_password"`
	GoogleEmail        *string   `json:"google_email"`
	CreatedAt          time.Time `json:"created_at"`
}

// PasswordChange is a password replacement verified against one session generation and one stored hash.
type PasswordChange struct {
	UserID          int64
	ExpectedVersion int
	ExpectedHash    *string
	NewHash         string
	WasTemporary    bool
}

// Store defines the persistence operations required by the authentication service.
type Store interface {
	GetUserByEmail(ctx context.Context, email string) (User, error)
	GetUserByID(ctx context.Context, id int64) (User, error)
	IncrementTokenVersion(ctx context.Context, userID int64, expectedVersion int) error
	GetAccount(ctx context.Context, id int64) (Account, error)
	UpdateName(ctx context.Context, id int64, name string) (Account, error)
	ChangePassword(ctx context.Context, change PasswordChange) (User, error)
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

// userColumns is the column list scanUser reads; every user query selects exactly these.
const userColumns = `id, email, name, role, password_hash, token_version, is_active, temporary_password_expires_at`

func scanUser(row pgx.Row) (User, error) {
	var u User
	err := row.Scan(&u.ID, &u.Email, &u.Name, &u.Role, &u.PasswordHash, &u.TokenVersion, &u.IsActive, &u.TemporaryPasswordExpiresAt)
	u.MustChangePassword = u.TemporaryPasswordExpiresAt != nil
	return u, err
}

func (s *PGStore) queryUser(ctx context.Context, query string, arg any) (User, error) {
	u, err := scanUser(s.pool.QueryRow(ctx, query, arg))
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
	return s.queryUser(ctx, `SELECT `+userColumns+` FROM users WHERE LOWER(email) = LOWER($1)`, strings.TrimSpace(email))
}

// GetUserByID looks up a user by primary key.
func (s *PGStore) GetUserByID(ctx context.Context, id int64) (User, error) {
	return s.queryUser(ctx, `SELECT `+userColumns+` FROM users WHERE id = $1`, id)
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

	cleanEmail := strings.TrimSpace(email)
	u, err := lockGoogleUser(ctx, tx, providerUserID, cleanEmail, linkByEmail)
	if err != nil {
		return User{}, err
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
	if u, err = clearTemporaryPassword(ctx, tx, u); err != nil {
		return User{}, err
	}

	if err := tx.Commit(ctx); err != nil {
		return User{}, fmt.Errorf("commit google auth tx: %w", err)
	}
	return u, nil
}

// lockGoogleUser locks and returns the account a verified Google identity signs in to. It looks the account up twice:
// a lookup that waited for a row lock re-checks only the locked users row, not the provider row joined to it, so an
// administrator's email change committed meanwhile (which removes the link) would go unseen. The second statement
// reads the committed state; a different account then means the identity moved, and the sign-in is refused.
func lockGoogleUser(ctx context.Context, tx pgx.Tx, providerUserID, email string, linkByEmail bool) (User, error) {
	const q = `
		SELECT u.id, u.email, u.name, u.role, u.password_hash, u.token_version, u.is_active, u.temporary_password_expires_at
		FROM users u
		LEFT JOIN user_auth_providers p ON p.user_id = u.id AND p.provider = 'google'
		WHERE p.provider_user_id = $1 OR ($3 AND LOWER(u.email) = LOWER($2))
		ORDER BY (p.provider_user_id = $1) DESC NULLS LAST
		LIMIT 1
		FOR UPDATE OF u
	`
	var locked, fresh User
	for _, dst := range [...]*User{&locked, &fresh} {
		u, err := scanUser(tx.QueryRow(ctx, q, providerUserID, email, linkByEmail))
		if errors.Is(err, pgx.ErrNoRows) {
			return User{}, ErrAccountNotInvited
		}
		if err != nil {
			return User{}, fmt.Errorf("lookup google user: %w", err)
		}
		*dst = u
	}
	if fresh.ID != locked.ID {
		return User{}, ErrAccountNotInvited
	}
	return fresh, nil
}

// clearTemporaryPassword drops a pending administrator-issued password after a verified Google sign-in:
// the person proved who they are, so a password the administrator knows must not stay valid.
// It also ends sessions opened with that password and records the change in the audit log, with the user
// as actor. Accounts without a pending temporary password are untouched.
func clearTemporaryPassword(ctx context.Context, tx pgx.Tx, u User) (User, error) {
	if !u.MustChangePassword {
		return u, nil
	}
	const q = `
		UPDATE users
		SET password_hash = NULL, temporary_password_expires_at = NULL, token_version = token_version + 1, updated_at = NOW()
		WHERE id = $1
		RETURNING token_version
	`
	if err := tx.QueryRow(ctx, q, u.ID).Scan(&u.TokenVersion); err != nil {
		return User{}, fmt.Errorf("clear temporary password: %w", err)
	}
	if err := WriteAudit(ctx, tx, &u.ID, AuditAccountTemporaryPasswordCleared, u.ID, map[string]any{"by": "google_sign_in"}); err != nil {
		return User{}, err
	}
	u.PasswordHash, u.TemporaryPasswordExpiresAt, u.MustChangePassword = nil, nil, false
	return u, nil
}

// rowQuerier is the QueryRow surface shared by the pool and a transaction.
type rowQuerier interface {
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

func queryAccount(ctx context.Context, q rowQuerier, id int64) (Account, error) {
	const accountQ = `
		SELECT u.email, u.name, u.role, u.password_hash IS NOT NULL, u.temporary_password_expires_at IS NOT NULL,
		       (SELECT NULLIF(p.email, '') FROM user_auth_providers p WHERE p.user_id = u.id AND p.provider = 'google'),
		       u.created_at
		FROM users u WHERE u.id = $1
	`
	var a Account
	err := q.QueryRow(ctx, accountQ, id).Scan(&a.Email, &a.Name, &a.Role, &a.HasPassword, &a.MustChangePassword, &a.GoogleEmail, &a.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return Account{}, ErrUserNotFound
	}
	if err != nil {
		return Account{}, fmt.Errorf("query account: %w", err)
	}
	return a, nil
}

// GetAccount loads the own-account view of one user.
func (s *PGStore) GetAccount(ctx context.Context, id int64) (Account, error) {
	return queryAccount(ctx, s.pool, id)
}

// UpdateName changes the user's display name and audits the change in one transaction; an unchanged name writes nothing.
func (s *PGStore) UpdateName(ctx context.Context, id int64, name string) (Account, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Account{}, fmt.Errorf("begin update name tx: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var old string
	err = tx.QueryRow(ctx, `SELECT name FROM users WHERE id = $1 FOR UPDATE`, id).Scan(&old)
	if errors.Is(err, pgx.ErrNoRows) {
		return Account{}, ErrUserNotFound
	}
	if err != nil {
		return Account{}, fmt.Errorf("lock user: %w", err)
	}
	if old != name {
		if _, err := tx.Exec(ctx, `UPDATE users SET name = $2, updated_at = NOW() WHERE id = $1`, id, name); err != nil {
			return Account{}, fmt.Errorf("update name: %w", err)
		}
		changes := map[string]any{"name": map[string]string{"from": old, "to": name}}
		if err := WriteAudit(ctx, tx, &id, AuditAccountUpdate, id, changes); err != nil {
			return Account{}, err
		}
	}
	acct, err := queryAccount(ctx, tx, id)
	if err != nil {
		return Account{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return Account{}, fmt.Errorf("commit update name tx: %w", err)
	}
	return acct, nil
}

// ChangePassword sets a new hash only if the session generation and stored hash that were verified are still current,
// so two parallel changes, or a reset in between, cannot both win. It ends every other session and clears a temporary password.
func (s *PGStore) ChangePassword(ctx context.Context, c PasswordChange) (User, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return User{}, fmt.Errorf("begin change password tx: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	const q = `
		UPDATE users
		SET password_hash = $3, temporary_password_expires_at = NULL, token_version = token_version + 1, updated_at = NOW()
		WHERE id = $1 AND is_active AND token_version = $2 AND password_hash IS NOT DISTINCT FROM $4
		RETURNING ` + userColumns
	u, err := scanUser(tx.QueryRow(ctx, q, c.UserID, c.ExpectedVersion, c.NewHash, c.ExpectedHash))
	if errors.Is(err, pgx.ErrNoRows) {
		return User{}, ErrPasswordChangeConflict
	}
	if err != nil {
		return User{}, fmt.Errorf("change password: %w", err)
	}
	if err := WriteAudit(ctx, tx, &c.UserID, AuditAccountPasswordChange, c.UserID, map[string]any{"was_temporary": c.WasTemporary}); err != nil {
		return User{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return User{}, fmt.Errorf("commit change password tx: %w", err)
	}
	return u, nil
}

// Audit actions written by this package; resource_type is always "user".
const (
	AuditAccountUpdate                   = "account.update"
	AuditAccountPasswordChange           = "account.password_change"
	AuditAccountTemporaryPasswordCleared = "account.temporary_password_cleared"
)

// WriteAudit appends one audit_logs row about a user inside tx. actorID is nil for actions with no signed-in actor
// (the create-admin command). changes must never contain a password or a hash.
func WriteAudit(ctx context.Context, tx pgx.Tx, actorID *int64, action string, userID int64, changes any) error {
	meta, _ := json.Marshal(changes) // callers pass only maps of strings, bools and times, which always encode
	const q = `
		INSERT INTO audit_logs (actor_id, action, resource_type, resource_id, metadata)
		VALUES ($1, $2, 'user', $3, $4::jsonb)
	`
	if _, err := tx.Exec(ctx, q, actorID, action, fmt.Sprint(userID), meta); err != nil {
		return fmt.Errorf("insert audit log: %w", err)
	}
	return nil
}
