package users

import (
	"context"
	"errors"
	"math"
	"slices"
	"testing"
	"time"

	"github.com/agriscan-pro/agriscan/backend/internal/auth"
	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
)

// fakeStore records what the service and handler pass down and answers with user and err.
type fakeStore struct {
	user   User
	err    error
	rows   []User
	total  int64
	getErr error

	filter ListFilter
	create CreateInput
	first  CreateInput
	swap   bool // CreateFirstAdmin reports that it replaced a pending administrator
	update UpdateInput
	reset  ResetInput
	id     int64
	actor  int64
}

func (f *fakeStore) List(_ context.Context, filter ListFilter) ([]User, int64, error) {
	f.filter = filter
	return f.rows, f.total, f.err
}

func (f *fakeStore) Get(_ context.Context, id int64) (User, error) {
	f.id = id
	return f.user, f.getErr
}

func (f *fakeStore) Create(_ context.Context, in CreateInput) (User, error) {
	f.create = in
	return f.user, f.err
}

func (f *fakeStore) CreateFirstAdmin(_ context.Context, in CreateInput) (User, bool, error) {
	f.first = in
	return f.user, f.swap, f.err
}

func (f *fakeStore) Update(_ context.Context, id int64, in UpdateInput) (User, error) {
	f.id, f.update = id, in
	return f.user, f.err
}

func (f *fakeStore) ResetPassword(_ context.Context, id int64, in ResetInput) (User, error) {
	f.id, f.reset = id, in
	return f.user, f.err
}

func (f *fakeStore) Delete(_ context.Context, id, actorID int64) error {
	f.id, f.actor = id, actorID
	return f.err
}

func TestNewService(t *testing.T) {
	t.Parallel()
	if got := NewService(nil, Config{}).ttl; got != 72*time.Hour {
		t.Errorf("default ttl = %v", got)
	}
	if got := NewService(nil, Config{TemporaryPasswordTTL: time.Hour}).ttl; got != time.Hour {
		t.Errorf("configured ttl = %v", got)
	}
}

func TestServiceList(t *testing.T) {
	t.Parallel()
	ctx := t.Context()
	store := &fakeStore{total: 3}
	svc := NewService(store, Config{})

	got, err := svc.List(ctx, ListFilter{Search: "  ann ", Role: " researcher ", Status: " inactive "})
	wantFilter := ListFilter{Search: "ann", Role: "researcher", Status: StatusInactive, Page: 1, PageSize: 25}
	if err != nil || store.filter != wantFilter || got.Data == nil || got.Total != 3 || got.Page != 1 || got.PageSize != 25 {
		t.Fatalf("list = %+v filter=%+v err=%v", got, store.filter, err)
	}
	store.rows = []User{{ID: 9}}
	got, err = svc.List(ctx, ListFilter{Status: StatusActive, Page: 4, PageSize: 500})
	if err != nil || got.PageSize != 100 || got.Page != 4 || len(got.Data) != 1 || got.Data[0].ID != 9 {
		t.Fatalf("capped list = %+v err=%v", got, err)
	}
	for name, f := range map[string]ListFilter{
		"huge page": {Page: math.MaxInt}, "bad role": {Role: "guest"}, "bad status": {Status: "gone"},
		"NUL search": {Search: "a\x00"}, "invalid UTF-8": {Search: "\xff"},
	} {
		if _, err := svc.List(ctx, f); !errors.Is(err, ErrValidation) {
			t.Errorf("%s: err = %v, want ErrValidation", name, err)
		}
	}
	store.err = errors.New("db down")
	if _, err := svc.List(ctx, ListFilter{}); !errors.Is(err, store.err) {
		t.Errorf("store error = %v", err)
	}
}

func TestServiceIssuesTemporaryPasswords(t *testing.T) {
	t.Parallel()
	ctx := t.Context()
	now := time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC)
	newService := func(store *fakeStore) *Service {
		svc := NewService(store, Config{})
		svc.now = func() time.Time { return now }
		return svc
	}
	check := func(t *testing.T, got Issued, hash string, expires time.Time) {
		t.Helper()
		want := now.Add(72 * time.Hour)
		if got.User.ID != 5 || !got.TemporaryPasswordExpiresAt.Equal(want) || !expires.Equal(want) ||
			len(got.TemporaryPassword) < auth.MinPasswordLen || !auth.VerifyPassword(got.TemporaryPassword, hash) {
			t.Fatalf("issued = %+v expires=%v", got.User, got.TemporaryPasswordExpiresAt)
		}
	}
	req := CreateRequest{Email: "a@lab.th", Name: "Ann", Role: "researcher"}

	t.Run("create", func(t *testing.T) {
		t.Parallel()
		store := &fakeStore{user: User{ID: 5}}
		got, err := newService(store).Create(ctx, 7, req)
		if err != nil || store.create.ActorID == nil || *store.create.ActorID != 7 || store.create.Role != rbac.RoleResearcher {
			t.Fatalf("create = %+v err=%v", store.create, err)
		}
		check(t, got, store.create.PasswordHash, store.create.ExpiresAt)
	})

	t.Run("first administrator", func(t *testing.T) {
		t.Parallel()
		store := &fakeStore{user: User{ID: 5}}
		got, err := newService(store).CreateFirstAdmin(ctx, "boss@lab.th", "Boss")
		if err != nil || store.first.ActorID != nil || store.first.Role != rbac.RoleAdministrator || store.first.Email != "boss@lab.th" {
			t.Fatalf("first = %+v err=%v", store.first, err)
		}
		check(t, got, store.first.PasswordHash, store.first.ExpiresAt)
		if got.Replaced {
			t.Fatal("nothing was replaced")
		}
		store.swap = true
		if got, err = newService(store).CreateFirstAdmin(ctx, "boss@lab.th", "Boss"); err != nil || !got.Replaced {
			t.Fatalf("replaced = %v err=%v", got.Replaced, err)
		}
	})

	t.Run("reset", func(t *testing.T) {
		t.Parallel()
		store := &fakeStore{user: User{ID: 5, Email: "a@lab.th", Name: "Ann"}}
		got, err := newService(store).ResetPassword(ctx, 7, 5)
		if err != nil || store.id != 5 || store.reset.ActorID != 7 {
			t.Fatalf("reset = %+v err=%v", store.reset, err)
		}
		check(t, got, store.reset.PasswordHash, store.reset.ExpiresAt)
	})

	t.Run("errors issue nothing", func(t *testing.T) {
		t.Parallel()
		store := &fakeStore{err: ErrDuplicateEmail}
		svc := newService(store)
		got, err := svc.Create(ctx, 7, req)
		if issues := issuesOf(t, err); !slices.Equal(issues, []string{"email:DUPLICATE_EMAIL"}) || got.TemporaryPassword != "" {
			t.Fatalf("duplicate = %v %+v", issues, got)
		}
		if _, err := svc.Create(ctx, 7, CreateRequest{}); len(issuesOf(t, err)) != 3 {
			t.Fatalf("invalid create = %v", err)
		}
		if _, err := svc.CreateFirstAdmin(ctx, "bad", ""); len(issuesOf(t, err)) != 2 {
			t.Fatalf("invalid first admin = %v", err)
		}
		store.err = ErrSelfChange
		if got, err := svc.ResetPassword(ctx, 7, 7); !errors.Is(err, ErrSelfChange) || got.TemporaryPassword != "" {
			t.Fatalf("reset store error = %+v %v", got, err)
		}
		store.getErr = ErrNotFound
		if _, err := svc.ResetPassword(ctx, 7, 99); !errors.Is(err, ErrNotFound) {
			t.Fatalf("reset unknown = %v", err)
		}
	})
}

func TestServiceUpdateAndDelete(t *testing.T) {
	t.Parallel()
	ctx := t.Context()
	store := &fakeStore{user: User{ID: 5}}
	svc := NewService(store, Config{})
	name := "New"
	at := time.Now()

	u, err := svc.Update(ctx, 7, 5, PatchRequest{UpdatedAt: at, Name: &name})
	if err != nil || u.ID != 5 || store.id != 5 || store.update.ActorID != 7 || *store.update.Name != "New" {
		t.Fatalf("update = %+v input=%+v err=%v", u, store.update, err)
	}
	if _, err := svc.Update(ctx, 7, 5, PatchRequest{Name: &name}); !errors.Is(err, ErrVersionRequired) {
		t.Fatalf("missing updated_at = %v", err)
	}
	if _, err := svc.Update(ctx, 7, 5, PatchRequest{UpdatedAt: at}); len(issuesOf(t, err)) != 1 {
		t.Fatalf("empty patch = %v", err)
	}
	store.err = ErrDuplicateEmail
	_, err = svc.Update(ctx, 7, 5, PatchRequest{UpdatedAt: at, Name: &name})
	if issues := issuesOf(t, err); !slices.Equal(issues, []string{"email:DUPLICATE_EMAIL"}) {
		t.Fatalf("duplicate = %v", issues)
	}

	store.err = nil
	if got, err := svc.Get(ctx, 9); err != nil || got.ID != 5 || store.id != 9 {
		t.Fatalf("get = %+v id=%d err=%v", got, store.id, err)
	}
	store.getErr = ErrNotFound
	if _, err := svc.Get(ctx, 9); !errors.Is(err, ErrNotFound) {
		t.Fatalf("get unknown = %v", err)
	}
	if err := svc.Delete(ctx, 7, 5); err != nil || store.id != 5 || store.actor != 7 {
		t.Fatalf("delete id=%d actor=%d err=%v", store.id, store.actor, err)
	}
	store.err = ErrUserHasActivity
	if err := svc.Delete(ctx, 7, 5); !errors.Is(err, ErrUserHasActivity) {
		t.Fatalf("delete error = %v", err)
	}
}
