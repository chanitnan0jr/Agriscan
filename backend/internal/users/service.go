// Package users implements administrator account management: listing, creating, editing, deactivating and
// deleting accounts, issuing temporary passwords, and creating the first administrator.
package users

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"math"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/agriscan-pro/agriscan/backend/internal/auth"
	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
)

// DefaultTemporaryPasswordTTL is how long an administrator-issued password can be used to sign in.
const DefaultTemporaryPasswordTTL = 72 * time.Hour

var (
	// ErrValidation indicates a malformed list query (400 VALIDATION_ERROR).
	ErrValidation = errors.New("validation failed")
	// ErrVersionRequired indicates a write without the updated_at the client read (400 VALIDATION_ERROR).
	ErrVersionRequired = errors.New("updated_at is required in the request body")
	// ErrVersionConflict indicates the account changed since the client read it (409 VERSION_CONFLICT).
	ErrVersionConflict = errors.New("user was modified since it was read")
	// ErrNotFound indicates no account has the requested id (404 USER_NOT_FOUND).
	ErrNotFound = errors.New("user not found")
	// ErrDuplicateEmail indicates another account already uses the email, ignoring case.
	ErrDuplicateEmail = errors.New("email already in use")
	// ErrSelfChange indicates an administrator tried to change their own role, email, active state, password or existence (409 SELF_CHANGE_FORBIDDEN).
	ErrSelfChange = errors.New("administrators cannot change their own role, email, active state or password here")
	// ErrUserHasActivity indicates the account owns or is referenced by data and can only be deactivated (409 USER_HAS_ACTIVITY).
	ErrUserHasActivity = errors.New("user has activity and cannot be deleted")
	// ErrAdministratorExists indicates create-admin found an administrator who has really taken over.
	ErrAdministratorExists = errors.New("an active administrator already exists")
	// ErrActorRevoked indicates the actor stopped being an active administrator while the write waited (401 INVALID_TOKEN).
	ErrActorRevoked = errors.New("actor is no longer an active administrator")
)

// Config holds the tunable parameters of Service.
type Config struct {
	// TemporaryPasswordTTL overrides DefaultTemporaryPasswordTTL when positive.
	TemporaryPasswordTTL time.Duration
}

// Service implements administrator account management independent of HTTP transport.
type Service struct {
	store Store
	ttl   time.Duration
	now   func() time.Time
}

// NewService constructs a users Service backed by store.
func NewService(store Store, cfg Config) *Service {
	return &Service{store: store, ttl: cmp.Or(cfg.TemporaryPasswordTTL, DefaultTemporaryPasswordTTL), now: time.Now}
}

// Issued is an account together with the temporary password that is shown once and stored only as a hash.
type Issued struct {
	User                       User      `json:"user"`
	TemporaryPassword          string    `json:"temporary_password"`
	TemporaryPasswordExpiresAt time.Time `json:"temporary_password_expires_at"`
	// Replaced is set when create-admin replaced a pending administrator.
	Replaced bool `json:"-"`
}

// List normalizes paging (same defaults and limits as the samples list) and fetches one page of accounts.
func (s *Service) List(ctx context.Context, f ListFilter) (ListResult, error) {
	f.Page = max(f.Page, 1)
	if f.PageSize <= 0 {
		f.PageSize = 25
	}
	f.PageSize = min(f.PageSize, 100)
	if f.Page-1 > math.MaxInt/f.PageSize {
		return ListResult{}, fmt.Errorf("%w: page offset is too large", ErrValidation)
	}
	if err := f.normalize(); err != nil {
		return ListResult{}, err
	}
	rows, total, err := s.store.List(ctx, f)
	if err != nil {
		return ListResult{}, err
	}
	if rows == nil {
		rows = []User{}
	}
	return ListResult{Data: rows, Total: total, Page: f.Page, PageSize: f.PageSize}, nil
}

func (f *ListFilter) normalize() error {
	f.Search = strings.TrimSpace(f.Search)
	f.Role = strings.TrimSpace(f.Role)
	f.Status = strings.TrimSpace(f.Status)
	if !utf8.ValidString(f.Search) || strings.ContainsRune(f.Search, 0) {
		return fmt.Errorf("%w: search must be valid text", ErrValidation)
	}
	if f.Role != "" {
		if _, issue := validateRole(f.Role); issue != nil {
			return fmt.Errorf("%w: invalid role", ErrValidation)
		}
	}
	switch f.Status {
	case "", StatusActive, StatusInactive:
		return nil
	default:
		return fmt.Errorf("%w: invalid status", ErrValidation)
	}
}

// Create registers an account for an administrator and issues its temporary password.
func (s *Service) Create(ctx context.Context, actorID int64, req CreateRequest) (Issued, error) {
	in, err := req.normalize()
	if err != nil {
		return Issued{}, err
	}
	in.ActorID = &actorID
	return s.issue(ctx, in, s.store.Create)
}

// CreateFirstAdmin registers the administrator for the create-admin command. It can be run again until an
// administrator has really taken over, after which it fails with ErrAdministratorExists.
func (s *Service) CreateFirstAdmin(ctx context.Context, email, name string) (Issued, error) {
	in, err := CreateRequest{Email: email, Name: name, Role: string(rbac.RoleAdministrator)}.normalize()
	if err != nil {
		return Issued{}, err
	}
	var replaced bool
	issued, err := s.issue(ctx, in, func(ctx context.Context, in CreateInput) (u User, err error) {
		u, replaced, err = s.store.CreateFirstAdmin(ctx, in)
		return u, err
	})
	issued.Replaced = replaced
	return issued, err
}

// Get loads one account.
func (s *Service) Get(ctx context.Context, id int64) (User, error) {
	return s.store.Get(ctx, id)
}

// issue generates and hashes the temporary password before the store opens its transaction.
func (s *Service) issue(ctx context.Context, in CreateInput, create func(context.Context, CreateInput) (User, error)) (Issued, error) {
	temp := auth.NewTemporaryPassword(in.Email, in.Name)
	in.PasswordHash = auth.HashPassword(temp)
	in.ExpiresAt = s.now().Add(s.ttl)
	u, err := create(ctx, in)
	if err != nil {
		return Issued{}, duplicateAsInvalid(err)
	}
	return Issued{User: u, TemporaryPassword: temp, TemporaryPasswordExpiresAt: in.ExpiresAt}, nil
}

// Update applies a validated partial update guarded by the client's updated_at; the store enforces
// the actor and self-change rules under lock.
func (s *Service) Update(ctx context.Context, actorID, id int64, req PatchRequest) (User, error) {
	if req.UpdatedAt.IsZero() {
		return User{}, ErrVersionRequired
	}
	in, err := req.normalize()
	if err != nil {
		return User{}, err
	}
	in.ActorID = actorID
	u, err := s.store.Update(ctx, id, in)
	return u, duplicateAsInvalid(err)
}

// ResetPassword issues a new temporary password for an existing account and ends its sessions.
func (s *Service) ResetPassword(ctx context.Context, actorID, id int64) (Issued, error) {
	target, err := s.store.Get(ctx, id)
	if err != nil {
		return Issued{}, err
	}
	temp := auth.NewTemporaryPassword(target.Email, target.Name)
	in := ResetInput{ActorID: actorID, PasswordHash: auth.HashPassword(temp), ExpiresAt: s.now().Add(s.ttl)}
	u, err := s.store.ResetPassword(ctx, id, in)
	if err != nil {
		return Issued{}, err
	}
	return Issued{User: u, TemporaryPassword: temp, TemporaryPasswordExpiresAt: in.ExpiresAt}, nil
}

// Delete removes an account that was never used; everything else is deactivated instead.
func (s *Service) Delete(ctx context.Context, actorID, id int64) error {
	return s.store.Delete(ctx, id, actorID)
}

func duplicateAsInvalid(err error) error {
	if errors.Is(err, ErrDuplicateEmail) {
		return &auth.InvalidError{Code: CodeUserInvalid, Issues: []auth.FieldIssue{{Field: "email", Code: CodeDuplicateEmail, Message: "email is already used by another account"}}}
	}
	return err
}
