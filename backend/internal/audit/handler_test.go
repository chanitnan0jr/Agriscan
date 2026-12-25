package audit

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
)

func serve(store Store, role rbac.Role, target string) *httptest.ResponseRecorder {
	mux := http.NewServeMux()
	NewHandler(NewService(store)).Register(mux)
	req := httptest.NewRequest(http.MethodGet, target, nil)
	if role != "" {
		req = req.WithContext(rbac.WithIdentity(req.Context(), rbac.Identity{UserID: 1, Role: role}))
	}
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	return rec
}

func TestHandlerList(t *testing.T) {
	t.Parallel()
	at := time.Date(2026, 3, 1, 3, 0, 0, 0, time.UTC)
	ann := &Person{ID: 2, Name: "Ann", Email: "ann@lab.th"}
	store := &fakeStore{items: []Item{
		{ID: 9, CreatedAt: at, Action: UserUpdate, Group: GroupUser, ResourceType: "user", ResourceID: "2", Actor: ann, Target: ann, ResourceExists: true, Metadata: json.RawMessage(`{"name":1}`)},
		{ID: 8, CreatedAt: at, Action: SignInFailed, Group: GroupSignIn, ResourceType: "user", ResourceID: "5", Metadata: json.RawMessage(`{}`)},
	}}
	rec := serve(store, rbac.RoleAdministrator, "/api/v1/audit-logs?group=user&group=sign_in&group=&user_id=2&resource_type=user&resource_id=2&date_from=2026-03-01&date_to=2026-03-02&before=10&limit=1")
	want := `{"data":[{"id":9,"created_at":"2026-03-01T03:00:00Z","action":"user.update","group":"user","resource_type":"user","resource_id":"2",` +
		`"actor":{"id":2,"name":"Ann","email":"ann@lab.th"},"target":{"id":2,"name":"Ann","email":"ann@lab.th"},"resource_exists":true,"metadata":{"name":1}}],"next_before":9}` + "\n"
	if rec.Code != 200 || rec.Body.String() != want || rec.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("got %d %s", rec.Code, rec.Body.String())
	}
	q := store.q
	if q.UserID != 2 || q.Before != 10 || q.Limit != 2 || !slices.Contains(q.Actions, "user.create") || !slices.Contains(q.Actions, "auth.sign_in") {
		t.Fatalf("query = %+v", q)
	}
	store.items = store.items[1:]
	rec = serve(store, rbac.RoleAdministrator, "/api/v1/audit-logs")
	if !strings.Contains(rec.Body.String(), `"actor":null,"target":null,"resource_exists":false,"metadata":{}}],"next_before":null}`) {
		t.Fatalf("got %s", rec.Body.String())
	}
}

func TestHandlerRefusals(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		role   rbac.Role
		target string
		status int
		code   string
	}{
		{"", "", 401, "MISSING_TOKEN"},
		{rbac.RoleResearcher, "", 403, "INSUFFICIENT_PERMISSION"},
		{rbac.RoleAdministrator, "?limit=0", 400, "VALIDATION_ERROR"},
		{rbac.RoleAdministrator, "?limit=x", 400, "VALIDATION_ERROR"},
		{rbac.RoleAdministrator, "?before=-1", 400, "VALIDATION_ERROR"},
		{rbac.RoleAdministrator, "?user_id=abc", 400, "VALIDATION_ERROR"},
		{rbac.RoleAdministrator, "?group=other", 400, "VALIDATION_ERROR"},
		{rbac.RoleAdministrator, "?resource_type=user", 400, "VALIDATION_ERROR"},
		{rbac.RoleAdministrator, "?date_from=yesterday", 400, "VALIDATION_ERROR"},
	} {
		store := &fakeStore{}
		rec := serve(store, tc.role, "/api/v1/audit-logs"+tc.target)
		if rec.Code != tc.status || !strings.Contains(rec.Body.String(), `"code":"`+tc.code+`"`) || store.q.Limit != 0 {
			t.Errorf("%q %s: %d %s", tc.role, tc.target, rec.Code, rec.Body.String())
		}
	}
	rec := serve(&fakeStore{err: errors.New("secret detail")}, rbac.RoleAdministrator, "/api/v1/audit-logs")
	if rec.Code != 503 || strings.Contains(rec.Body.String(), "secret") {
		t.Errorf("store failure: %d %s", rec.Code, rec.Body.String())
	}
}
