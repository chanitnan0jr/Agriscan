package auth

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/agriscan-pro/agriscan/backend/internal/audit"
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

// PasswordChange is a password replacement verified against one token version and one stored hash.
type PasswordChange struct {
	UserID          int64
	ExpectedVersion int
	ExpectedHash    *string
	NewHash         string
	WasTemporary    bool
	// SessionExpiresAt is when the session that the change opens ends.
	SessionExpiresAt time.Time
}

// Store defines the persistence operations required by the authentication service.
type Store interface {
	GetUserByEmail(ctx context.Context, email string) (User, error)
	GetUserByID(ctx context.Context, id int64) (User, error)
	// GetSessionUser and RenewSession return ErrUserNotFound for a session that has ended or is someone else's.
	GetSessionUser(ctx context.Context, userID, sessionID int64) (User, error)
	RenewSession(ctx context.Context, userID, sessionID int64, expiresAt time.Time) (User, error)
	// StartSession records the sign-in and returns the id of the session it opens.
	StartSession(ctx context.Context, userID int64, method string, expiresAt time.Time) (int64, error)
	// EndSession reports whether it ended the session; a repeated request ends nothing.
	EndSession(ctx context.Context, userID, sessionID int64) (bool, error)
	EndAllSessions(ctx context.Context, userID int64) error
	RecordSignOut(ctx context.Context, userID int64, everywhere bool) error
	GetAccount(ctx context.Context, id int64) (Account, error)
	UpdateName(ctx context.Context, id int64, name string) (Account, error)
	// ChangePassword and SignInWithGoogle also return the id of the session they open.
	ChangePassword(ctx context.Context, change PasswordChange) (User, int64, error)
	SignInWithGoogle(ctx context.Context, providerUserID, email string, linkByEmail bool, expiresAt time.Time) (User, int64, error)
	RecordSignInFailure(ctx context.Context, userID int64, method, reason string) error
	// CreatePasswordReset returns the account to send the link to, or ErrUserNotFound when none may be sent.
	CreatePasswordReset(ctx context.Context, reset PasswordReset) (User, error)
	// ReleasePasswordReset lets the account ask again at once, for a link whose email could not be sent.
	ReleasePasswordReset(ctx context.Context, tokenHash []byte) error
	// GetPasswordResetUser and ResetPassword return ErrResetLinkInvalid for a link that cannot be used (any more).
	GetPasswordResetUser(ctx context.Context, tokenHash []byte) (User, error)
	ResetPassword(ctx context.Context, tokenHash []byte, newHash string) error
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

func (s *PGStore) queryUser(ctx context.Context, query string, args ...any) (User, error) {
	u, err := scanUser(s.pool.QueryRow(ctx, query, args...))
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
	// PostgreSQL text cannot hold a NUL byte, so asking would fail like an outage: no account has such an email.
	if strings.ContainsRune(email, 0) {
		return User{}, ErrUserNotFound
	}
	return s.queryUser(ctx, `SELECT `+userColumns+` FROM users WHERE LOWER(email) = LOWER($1)`, strings.TrimSpace(email))
}

// GetUserByID looks up a user by primary key.
func (s *PGStore) GetUserByID(ctx context.Context, id int64) (User, error) {
	return s.queryUser(ctx, `SELECT `+userColumns+` FROM users WHERE id = $1`, id)
}

// GetSessionUser looks up the owner of an open session that has not expired.
func (s *PGStore) GetSessionUser(ctx context.Context, userID, sessionID int64) (User, error) {
	return s.queryUser(ctx, `
		SELECT `+userColumns+` FROM users
		WHERE id = $1 AND EXISTS (SELECT 1 FROM user_sessions s WHERE s.id = $2 AND s.user_id = users.id AND s.expires_at > NOW())
	`, userID, sessionID)
}

// RenewSession moves the end of an open session that has not expired and returns its owner.
func (s *PGStore) RenewSession(ctx context.Context, userID, sessionID int64, expiresAt time.Time) (User, error) {
	return s.queryUser(ctx, `
		WITH renewed AS (
			UPDATE user_sessions SET expires_at = $3 WHERE id = $2 AND user_id = $1 AND expires_at > NOW() RETURNING user_id
		)
		SELECT `+userColumns+` FROM users WHERE id = (SELECT user_id FROM renewed)
	`, userID, sessionID, expiresAt)
}

// StartSession opens a session for a password sign-in and records it.
func (s *PGStore) StartSession(ctx context.Context, userID int64, method string, expiresAt time.Time) (int64, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return 0, fmt.Errorf("begin sign-in tx: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	sessionID, err := signIn(ctx, tx, userID, method, expiresAt)
	if err != nil {
		return 0, err
	}
	if err := tx.Commit(ctx); err != nil {
		return 0, fmt.Errorf("commit sign-in tx: %w", err)
	}
	return sessionID, nil
}

// signIn opens a session and records the sign-in, so that neither exists without the other.
func signIn(ctx context.Context, tx pgx.Tx, userID int64, method string, expiresAt time.Time) (int64, error) {
	sessionID, err := openSession(ctx, tx, userID, expiresAt, false)
	if err != nil {
		return 0, err
	}
	return sessionID, audit.WriteUser(ctx, tx, &userID, audit.SignIn, userID, map[string]any{"method": method})
}

// openSession adds a session and removes the account's expired ones, or with endOthers all its other ones.
func openSession(ctx context.Context, tx pgx.Tx, userID int64, expiresAt time.Time, endOthers bool) (id int64, err error) {
	const q = `
		WITH ended AS (DELETE FROM user_sessions WHERE user_id = $1 AND ($3 OR expires_at <= NOW()))
		INSERT INTO user_sessions (user_id, expires_at) VALUES ($1, $2) RETURNING id
	`
	if err := tx.QueryRow(ctx, q, userID, expiresAt, endOthers).Scan(&id); err != nil {
		return 0, fmt.Errorf("open session: %w", err)
	}
	return id, nil
}

// EndSession signs one device out.
func (s *PGStore) EndSession(ctx context.Context, userID, sessionID int64) (bool, error) {
	tag, err := s.pool.Exec(ctx, `DELETE FROM user_sessions WHERE id = $2 AND user_id = $1`, userID, sessionID)
	if err != nil {
		return false, fmt.Errorf("end session: %w", err)
	}
	return tag.RowsAffected() > 0, nil
}

// EndAllSessions signs every device of the account out.
func (s *PGStore) EndAllSessions(ctx context.Context, userID int64) error {
	if _, err := s.pool.Exec(ctx, `DELETE FROM user_sessions WHERE user_id = $1`, userID); err != nil {
		return fmt.Errorf("end all sessions: %w", err)
	}
	return nil
}

// RecordSignOut records that the person signed out, of one device or everywhere.
func (s *PGStore) RecordSignOut(ctx context.Context, userID int64, everywhere bool) error {
	metadata := map[string]any{}
	if everywhere {
		metadata["everywhere"] = true
	}
	return audit.WriteUser(ctx, s.pool, &userID, audit.SignOut, userID, metadata)
}

// RecordSignInFailure records a refused sign-in; userID 0 (no such account) writes nothing.
func (s *PGStore) RecordSignInFailure(ctx context.Context, userID int64, method, reason string) error {
	return audit.WriteSignInFailure(ctx, s.pool, userID, method, reason)
}

// SignInWithGoogle opens a session for the account linked to a Google subject, or for the invite that an
// authoritative email links to it.
func (s *PGStore) SignInWithGoogle(ctx context.Context, providerUserID, email string, linkByEmail bool, expiresAt time.Time) (User, int64, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return User{}, 0, fmt.Errorf("begin google auth tx: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	cleanEmail := strings.TrimSpace(email)
	u, err := lockGoogleUser(ctx, tx, providerUserID, cleanEmail, linkByEmail)
	if err != nil {
		return User{}, 0, err
	}
	if !u.IsActive {
		return User{ID: u.ID}, 0, ErrAccountInactive // the id lets the refusal be recorded against the account
	}
	if err := linkGoogle(ctx, tx, u.ID, providerUserID, cleanEmail); err != nil {
		return User{}, 0, err
	}
	if u, err = clearTemporaryPassword(ctx, tx, u); err != nil {
		return User{}, 0, err
	}
	sessionID, err := signIn(ctx, tx, u.ID, MethodGoogle, expiresAt)
	if err != nil {
		return User{}, 0, err
	}
	if err := tx.Commit(ctx); err != nil {
		return User{}, 0, fmt.Errorf("commit google auth tx: %w", err)
	}
	return u, sessionID, nil
}

// linkGoogle stores or refreshes the account's Google link; a first link is recorded in the audit log.
func linkGoogle(ctx context.Context, tx pgx.Tx, userID int64, providerUserID, email string) error {
	// xmax is 0 on a freshly inserted row and set on one the conflict clause updated.
	const q = `
		INSERT INTO user_auth_providers (user_id, provider, provider_user_id, email, last_used_at)
		VALUES ($1, 'google', $2, $3, NOW())
		ON CONFLICT (user_id, provider)
		DO UPDATE SET email = EXCLUDED.email,
		              last_used_at = NOW()
		WHERE user_auth_providers.provider_user_id = EXCLUDED.provider_user_id
		RETURNING xmax = 0
	`
	var created bool
	err := tx.QueryRow(ctx, q, userID, providerUserID, email).Scan(&created)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrProviderMismatch
	}
	if err != nil {
		return fmt.Errorf("upsert user_auth_providers: %w", err)
	}
	if !created {
		return nil
	}
	return audit.WriteUser(ctx, tx, &userID, audit.AccountGoogleLinked, userID, map[string]any{})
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
	if err := audit.WriteUser(ctx, tx, &u.ID, audit.AccountTemporaryPasswordCleared, u.ID, map[string]any{"by": "google_sign_in"}); err != nil {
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
		if err := audit.WriteUser(ctx, tx, &id, audit.AccountUpdate, id, changes); err != nil {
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

// ChangePassword sets a new hash only if the token version and stored hash that were verified are still current,
// so two parallel changes, or a reset in between, cannot both win. It clears a temporary password, ends every session
// and opens a new one.
func (s *PGStore) ChangePassword(ctx context.Context, c PasswordChange) (User, int64, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return User{}, 0, fmt.Errorf("begin change password tx: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	const q = `
		UPDATE users
		SET password_hash = $3, temporary_password_expires_at = NULL, token_version = token_version + 1, updated_at = NOW()
		WHERE id = $1 AND is_active AND token_version = $2 AND password_hash IS NOT DISTINCT FROM $4
		RETURNING ` + userColumns
	u, err := scanUser(tx.QueryRow(ctx, q, c.UserID, c.ExpectedVersion, c.NewHash, c.ExpectedHash))
	if errors.Is(err, pgx.ErrNoRows) {
		return User{}, 0, ErrPasswordChangeConflict
	}
	if err != nil {
		return User{}, 0, fmt.Errorf("change password: %w", err)
	}
	sessionID, err := openSession(ctx, tx, c.UserID, c.SessionExpiresAt, true)
	if err != nil {
		return User{}, 0, err
	}
	if err := audit.WriteUser(ctx, tx, &c.UserID, audit.AccountPasswordChange, c.UserID, map[string]any{"was_temporary": c.WasTemporary}); err != nil {
		return User{}, 0, err
	}
	if err := tx.Commit(ctx); err != nil {
		return User{}, 0, fmt.Errorf("commit change password tx: %w", err)
	}
	return u, sessionID, nil
}
