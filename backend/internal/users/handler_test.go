package users

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/agriscan-pro/agriscan/backend/internal/platform"
	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
)

// serve runs one request through the registered routes as the given identity (nil means a guest).
func serve(store Store, id *rbac.Identity, method, target, body string) *httptest.ResponseRecorder {
	mux := http.NewServeMux()
	NewHandler(NewService(store, Config{})).Register(mux)
	req := httptest.NewRequest(method, target, strings.NewReader(body))
	if id != nil {
		req = req.WithContext(rbac.WithIdentity(req.Context(), *id))
	}
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	return rec
}

var (
	adminIdentity = &rbac.Identity{UserID: 7, Role: rbac.RoleAdministrator}
	routes        = [][2]string{
		{"GET", "/api/v1/users"}, {"POST", "/api/v1/users"}, {"GET", "/api/v1/users/5"}, {"PATCH", "/api/v1/users/5"},
		{"POST", "/api/v1/users/5/reset-password"}, {"DELETE", "/api/v1/users/5"},
	}
	patchBody = `{"updated_at":"2026-01-02T03:04:05Z","name":"New"}`
	postBody  = `{"email":"a@lab.th","name":"Ann","role":"researcher"}`
)

func wantProblem(t *testing.T, rec *httptest.ResponseRecorder, status int, code string) platform.Problem {
	t.Helper()
	var p platform.Problem
	if rec.Code != status || json.Unmarshal(rec.Body.Bytes(), &p) != nil || p.Code != code {
		t.Fatalf("got %d %s, want %d %s", rec.Code, rec.Body.String(), status, code)
	}
	return p
}

func TestHandlerRequiresAdministrator(t *testing.T) {
	t.Parallel()
	for _, route := range routes {
		store := &fakeStore{}
		rec := serve(store, nil, route[0], route[1], patchBody)
		wantProblem(t, rec, 401, "MISSING_TOKEN")
		rec = serve(store, &rbac.Identity{UserID: 2, Role: rbac.RoleResearcher}, route[0], route[1], patchBody)
		wantProblem(t, rec, 403, "INSUFFICIENT_PERMISSION")
		if rec.Header().Get("Cache-Control") != "no-store" || store.id != 0 || store.create.Email != "" {
			t.Fatalf("%v: a denied request reached the store or may be cached", route)
		}
	}
}

func TestHandlerSuccess(t *testing.T) {
	t.Parallel()
	at := time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC)
	user := User{ID: 5, Email: "a@lab.th", Name: "Ann", Role: rbac.RoleResearcher, IsActive: true, SampleCount: 2, CreatedAt: at, UpdatedAt: at}
	store := &fakeStore{user: user, rows: []User{user}, total: 1}

	rec := serve(store, adminIdentity, "GET", "/api/v1/users?search=ann&role=researcher&status=active&page=2&page_size=10", "")
	wantJSON := `{"data":[{"id":5,"email":"a@lab.th","name":"Ann","role":"researcher","is_active":true,"must_change_password":false,"has_password":false,` +
		`"google_linked":false,"sample_count":2,"deletable":false,"created_at":"2026-01-02T03:04:05Z","updated_at":"2026-01-02T03:04:05Z"}],"total":1,"page":2,"page_size":10}` + "\n"
	if rec.Code != 200 || rec.Body.String() != wantJSON || store.filter != (ListFilter{Search: "ann", Role: "researcher", Status: "active", Page: 2, PageSize: 10}) {
		t.Fatalf("list = %d %s filter=%+v", rec.Code, rec.Body.String(), store.filter)
	}

	type issued struct {
		User              *User  `json:"user"`
		TemporaryPassword string `json:"temporary_password"`
		ExpiresAt         string `json:"temporary_password_expires_at"`
	}
	decode := func(rec *httptest.ResponseRecorder, status int) issued {
		t.Helper()
		var got issued
		if rec.Code != status || json.Unmarshal(rec.Body.Bytes(), &got) != nil || got.User == nil || got.User.ID != 5 {
			t.Fatalf("got %d %s", rec.Code, rec.Body.String())
		}
		return got
	}
	got := decode(serve(store, adminIdentity, "POST", "/api/v1/users", postBody), 201)
	if got.TemporaryPassword == "" || got.ExpiresAt == "" || *store.create.ActorID != 7 {
		t.Fatalf("create = %+v", got)
	}
	if got := decode(serve(store, adminIdentity, "PATCH", "/api/v1/users/5", patchBody), 200); got.TemporaryPassword != "" || store.update.ActorID != 7 {
		t.Fatalf("update = %+v input=%+v", got, store.update)
	}
	if got := decode(serve(store, adminIdentity, "GET", "/api/v1/users/5", ""), 200); got.TemporaryPassword != "" || store.id != 5 {
		t.Fatalf("get = %+v", got)
	}
	got = decode(serve(store, adminIdentity, "POST", "/api/v1/users/5/reset-password", ""), 200)
	if got.TemporaryPassword == "" || store.reset.ActorID != 7 || store.id != 5 {
		t.Fatalf("reset = %+v", got)
	}
	rec = serve(store, adminIdentity, "DELETE", "/api/v1/users/5", "")
	if rec.Code != 204 || rec.Body.Len() != 0 || store.actor != 7 {
		t.Fatalf("delete = %d %s", rec.Code, rec.Body.String())
	}
}

func TestHandlerRejectsBadInput(t *testing.T) {
	t.Parallel()
	store := &fakeStore{}
	for _, tc := range []struct{ method, target, body string }{
		{"GET", "/api/v1/users?page=0", ""},
		{"GET", "/api/v1/users?page_size=x", ""},
		{"GET", "/api/v1/users?role=guest", ""},
		{"POST", "/api/v1/users", `{"email":"a@lab.th","password":"x"}`},
		{"POST", "/api/v1/users", `{`},
		{"GET", "/api/v1/users/0", ""},
		{"PATCH", "/api/v1/users/0", patchBody},
		{"PATCH", "/api/v1/users/abc", patchBody},
		{"PATCH", "/api/v1/users/5", `{"name":"New"}`},
		{"PATCH", "/api/v1/users/5", patchBody + `{}`},
		{"POST", "/api/v1/users/-1/reset-password", ""},
		{"DELETE", "/api/v1/users/x", ""},
	} {
		wantProblem(t, serve(store, adminIdentity, tc.method, tc.target, tc.body), 400, "VALIDATION_ERROR")
	}
	p := wantProblem(t, serve(store, adminIdentity, "POST", "/api/v1/users", `{"email":"x","name":"A","role":"researcher"}`), 422, "USER_INVALID")
	if len(p.Errors) != 1 || p.Errors[0].Field != "email" || p.Errors[0].Code != CodeInvalidEmail {
		t.Fatalf("errors = %+v", p.Errors)
	}
	if store.create.Email != "" || store.id != 0 {
		t.Fatal("rejected input reached the store")
	}
}

func TestHandlerMapsStoreErrors(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		err    error
		status int
		code   string
	}{
		{ErrActorRevoked, 401, "INVALID_TOKEN"},
		{ErrNotFound, 404, "USER_NOT_FOUND"},
		{ErrVersionConflict, 409, "VERSION_CONFLICT"},
		{ErrSelfChange, 409, "SELF_CHANGE_FORBIDDEN"},
		{ErrUserHasActivity, 409, "USER_HAS_ACTIVITY"},
		{ErrDuplicateEmail, 422, "USER_INVALID"},
		{errors.New("boom secret detail"), 503, "SERVICE_UNAVAILABLE"},
	} {
		for _, route := range routes {
			// Only writes to an email report a duplicate; the other routes never receive it from the store.
			if errors.Is(tc.err, ErrDuplicateEmail) && route[0] != "PATCH" && route[1] != "/api/v1/users" {
				continue
			}
			if errors.Is(tc.err, ErrDuplicateEmail) && route[0] == "GET" {
				continue
			}
			body := patchBody
			if route[0] == "POST" {
				body = postBody
			}
			// Get, and the lookup before a reset, report through getErr.
			fake := &fakeStore{err: tc.err}
			if route[0] == "GET" && route[1] != "/api/v1/users" {
				fake.getErr = tc.err
			}
			rec := serve(fake, adminIdentity, route[0], route[1], body)
			wantProblem(t, rec, tc.status, tc.code)
			if strings.Contains(rec.Body.String(), "secret detail") {
				t.Fatalf("%v: internal error text reached the client", route)
			}
		}
	}
}
