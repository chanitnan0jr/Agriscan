package users

import (
	"context"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/agriscan-pro/agriscan/backend/internal/platform"
	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
)

// Status filter values of the list endpoint.
const (
	StatusActive   = "active"
	StatusInactive = "inactive"
)

// User is one account as the administrator sees it.
type User struct {
	ID                 int64     `json:"id"`
	Email              string    `json:"email"`
	Name               string    `json:"name"`
	Role               rbac.Role `json:"role"`
	IsActive           bool      `json:"is_active"`
	MustChangePassword bool      `json:"must_change_password"`
	HasPassword        bool      `json:"has_password"`
	GoogleLinked       bool      `json:"google_linked"`
	SampleCount        int64     `json:"sample_count"`
	Deletable          bool      `json:"deletable"`
	CreatedAt          time.Time `json:"created_at"`
	UpdatedAt          time.Time `json:"updated_at"`
}

// ListFilter is a validated page request: Role is "" or a role, Status is "", "active" or "inactive".
type ListFilter struct {
	Search   string
	Role     string
	Status   string
	Page     int
	PageSize int
}

// ListResult is the paginated account listing payload.
type ListResult struct {
	Data     []User `json:"data"`
	Total    int64  `json:"total"`
	Page     int    `json:"page"`
	PageSize int    `json:"page_size"`
}

// CreateInput is a validated create command; ActorID is nil when no signed-in administrator acts (create-admin).
type CreateInput struct {
	Email        string
	Name         string
	Role         rbac.Role
	PasswordHash string
	ExpiresAt    time.Time
	ActorID      *int64
}

// UpdateInput is a validated partial update; nil members stay unchanged.
type UpdateInput struct {
	ActorID           int64
	ExpectedUpdatedAt time.Time
	Email             *string
	Name              *string
	Role              *rbac.Role
	IsActive          *bool
}

// ResetInput is a new temporary password, already hashed.
type ResetInput struct {
	ActorID      int64
	PasswordHash string
	ExpiresAt    time.Time
}

// Store defines the persistence operations required by the users service.
type Store interface {
	List(ctx context.Context, f ListFilter) ([]User, int64, error)
	Get(ctx context.Context, id int64) (User, error)
	Create(ctx context.Context, in CreateInput) (User, error)
	CreateFirstAdmin(ctx context.Context, in CreateInput) (u User, replaced bool, err error)
	Update(ctx context.Context, id int64, in UpdateInput) (User, error)
	ResetPassword(ctx context.Context, id int64, in ResetInput) (User, error)
	Delete(ctx context.Context, id, actorID int64) error
}

// PGStore implements Store backed by a PostgreSQL 16 pgxpool.Pool.
type PGStore struct {
	pool *pgxpool.Pool
}

// NewPGStore creates a PGStore backed by pool.
func NewPGStore(pool *pgxpool.Pool) *PGStore {
	return &PGStore{pool: pool}
}

// neverUsed is the single definition of "this account was never used", shared by the deletable flag
// and by Delete. It lists every foreign key that references users(id); TestEveryUserForeignKeyIsCovered
// fails when a migration adds another one. Samples, process logs and the audit log grow without bound, so
// each lookup uses the range form of the equality and a matching ORDER BY and stops at the first index entry.
// One OR over recorded_by_id and updated_by_id would make the planner scan samples. The smaller tables still count:
// NOT EXISTS made the planner read those whole tables for an unused account.
const neverUsed = `
	(SELECT s.recorded_by_id FROM samples s WHERE s.recorded_by_id >= u.id AND s.recorded_by_id <= u.id
	     ORDER BY s.recorded_by_id LIMIT 1) IS NULL
	AND (SELECT s.updated_by_id FROM samples s WHERE s.updated_by_id >= u.id AND s.updated_by_id <= u.id
	     ORDER BY s.updated_by_id LIMIT 1) IS NULL
	AND (SELECT l.conducted_by_id FROM sample_process_logs l WHERE l.conducted_by_id >= u.id AND l.conducted_by_id <= u.id
	     ORDER BY l.conducted_by_id LIMIT 1) IS NULL
	AND (SELECT COUNT(*) FROM import_jobs j WHERE j.user_id = u.id) = 0
	AND (SELECT COUNT(*) FROM user_sessions e WHERE e.user_id = u.id) = 0
	AND (SELECT a.id FROM audit_logs a WHERE a.actor_id >= u.id AND a.actor_id <= u.id
	     ORDER BY a.actor_id, a.id DESC LIMIT 1) IS NULL
	AND (SELECT COUNT(*) FROM user_auth_providers p WHERE p.user_id = u.id) = 0`

const userSelect = `
	SELECT u.id, u.email, u.name, u.role, u.is_active,
	       u.temporary_password_expires_at IS NOT NULL,
	       u.password_hash IS NOT NULL,
	       EXISTS (SELECT 1 FROM user_auth_providers g WHERE g.user_id = u.id),
	       (SELECT COUNT(*) FROM samples o WHERE o.recorded_by_id >= u.id AND o.recorded_by_id <= u.id),` + neverUsed + `,
	       u.created_at, u.updated_at
	FROM users u`

const listWhere = `
	WHERE ($1::text IS NULL OR u.name ILIKE $1 ESCAPE '\' OR u.email ILIKE $1 ESCAPE '\')
	  AND ($2::text IS NULL OR u.role = $2)
	  AND ($3::boolean IS NULL OR u.is_active = $3)`

// rowQuerier is the Query surface shared by the pool and a transaction.
type rowQuerier interface {
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
}

func collectUsers(ctx context.Context, q rowQuerier, sql string, args ...any) ([]User, error) {
	rows, _ := q.Query(ctx, sql, args...) // a failed query surfaces from CollectRows
	return pgx.CollectRows(rows, pgx.RowToStructByPos[User])
}

// List returns one page ordered by name then id, and the total number of accounts matching the filter.
func (s *PGStore) List(ctx context.Context, f ListFilter) ([]User, int64, error) {
	var search, role *string
	var active *bool
	if f.Search != "" {
		pattern := platform.ContainsPattern(f.Search)
		search = &pattern
	}
	if f.Role != "" {
		role = &f.Role
	}
	if f.Status != "" {
		isActive := f.Status == StatusActive
		active = &isActive
	}
	var total int64
	if err := s.pool.QueryRow(ctx, `SELECT COUNT(*) FROM users u`+listWhere, search, role, active).Scan(&total); err != nil {
		return nil, 0, fmt.Errorf("count users: %w", err)
	}
	rows, err := collectUsers(ctx, s.pool, userSelect+listWhere+` ORDER BY u.name, u.id LIMIT $4 OFFSET $5`,
		search, role, active, f.PageSize, (f.Page-1)*f.PageSize)
	if err != nil {
		return nil, 0, fmt.Errorf("list users: %w", err)
	}
	return rows, total, nil
}

// Get loads one account, or ErrNotFound.
func (s *PGStore) Get(ctx context.Context, id int64) (User, error) {
	return getUser(ctx, s.pool, id)
}

func getUser(ctx context.Context, q rowQuerier, id int64) (User, error) {
	rows, err := collectUsers(ctx, q, userSelect+` WHERE u.id = $1`, id)
	if err != nil {
		return User{}, fmt.Errorf("get user: %w", err)
	}
	if len(rows) == 0 {
		return User{}, ErrNotFound
	}
	return rows[0], nil
}
