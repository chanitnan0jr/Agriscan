package rbac_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"slices"
	"testing"

	"github.com/agriscan-pro/agriscan/backend/internal/platform"
	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
)

func TestResolvePolicyMatrix(t *testing.T) {
	t.Parallel()

	// Columns are the six actors in roles. An empty cell denies the action.
	roles := [...]rbac.Role{"guest", "administrator", "head_researcher", "researcher", "research_assistant", "user"}
	public, aggregate := rbac.ScopePublic, rbac.ScopePublicAggregate
	own, lab, accounts := rbac.ScopeOwnSamples, rbac.ScopeLabAllSamples, rbac.ScopeAllAccounts
	tests := []struct {
		action rbac.Action
		scopes [len(roles)]rbac.DataScope
	}{
		{rbac.ActionHomepageViewPublic, [6]rbac.DataScope{public, public, public, public, public, public}},
		{rbac.ActionDashboardViewPublic, [6]rbac.DataScope{aggregate, aggregate, aggregate, aggregate, aggregate, aggregate}},
		{rbac.ActionSampleImportCreate, [6]rbac.DataScope{"", own, own, own, own, ""}},
		{rbac.ActionSampleImportResults, [6]rbac.DataScope{"", lab, lab, lab, own, ""}},
		{rbac.ActionSampleCreate, [6]rbac.DataScope{"", own, own, own, own, ""}},
		{rbac.ActionSampleEdit, [6]rbac.DataScope{"", lab, lab, lab, own, ""}},
		{rbac.ActionSampleDelete, [6]rbac.DataScope{"", lab, "", "", "", ""}},
		{rbac.ActionSampleAdvanceProcess, [6]rbac.DataScope{"", lab, "", "", "", ""}},
		{rbac.ActionSampleReverseProcess, [6]rbac.DataScope{"", lab, "", "", "", ""}},
		{rbac.ActionSampleViewList, [6]rbac.DataScope{"", lab, lab, lab, lab, ""}},
		{rbac.ActionSampleExportRecords, [6]rbac.DataScope{"", lab, lab, lab, lab, ""}},
		{rbac.ActionDashboardInternal, [6]rbac.DataScope{"", lab, lab, lab, lab, ""}},
		{rbac.ActionUserManage, [6]rbac.DataScope{"", accounts, "", "", "", ""}},
		{rbac.ActionAuditView, [6]rbac.DataScope{"", accounts, "", "", "", ""}},
	}
	for i, role := range roles {
		t.Run(string(role), func(t *testing.T) {
			t.Parallel()
			var wantPermissions []rbac.Permission
			for _, tc := range tests {
				want := tc.scopes[i]
				if scope, ok := rbac.Resolve(role, tc.action); scope != want || ok != (want != "") {
					t.Errorf("Resolve(%q, %q) = (%q, %v), want scope %q", role, tc.action, scope, ok, want)
				}
				if want != "" {
					wantPermissions = append(wantPermissions, rbac.Permission{tc.action, want})
				}
			}
			if got := rbac.PermissionsFor(role); !slices.Equal(got, wantPermissions) {
				t.Errorf("PermissionsFor(%q) = %v, want %v", role, got, wantPermissions)
			}
		})
	}
	if scope, ok := rbac.Resolve("custom_empty", rbac.ActionSampleExportRecords); scope != "" || ok {
		t.Errorf("unknown role got (%q, %v)", scope, ok)
	}
	if scope, ok := rbac.Resolve(rbac.RoleAdministrator, "unknown:action"); scope != "" || ok {
		t.Errorf("unknown action got (%q, %v)", scope, ok)
	}
}

func TestPermissionsForAndScopeFilter(t *testing.T) {
	t.Parallel()

	if got := rbac.PermissionsFor(rbac.Role("nonexistent")); got != nil {
		t.Fatalf("expected nil permissions for unknown role, got %+v", got)
	}

	wantGuest := []rbac.Permission{
		{rbac.ActionHomepageViewPublic, rbac.ScopePublic},
		{rbac.ActionDashboardViewPublic, rbac.ScopePublicAggregate},
	}
	guestPerms := rbac.PermissionsFor(rbac.RoleGuest)
	if !slices.Equal(guestPerms, wantGuest) {
		t.Fatalf("guest permissions = %+v, want %+v", guestPerms, wantGuest)
	}
	guestPerms[0].DataScope = rbac.ScopeLabAllSamples
	if !slices.Equal(rbac.PermissionsFor(rbac.RoleGuest), wantGuest) {
		t.Fatal("mutating returned PermissionsFor slice leaked into policy")
	}

	ownerA, ownerB, zeroOwner := int64(10), int64(20), int64(0)
	for _, tc := range []struct {
		name  string
		sf    rbac.ScopeFilter
		owner *int64
		want  bool
	}{
		{"own match", rbac.ScopeFilter{10, rbac.ScopeOwnSamples}, &ownerA, true},
		{"own mismatch", rbac.ScopeFilter{10, rbac.ScopeOwnSamples}, &ownerB, false},
		{"own nil owner", rbac.ScopeFilter{10, rbac.ScopeOwnSamples}, nil, false},
		{"own zero actor", rbac.ScopeFilter{0, rbac.ScopeOwnSamples}, &zeroOwner, false},
		{"lab any owner", rbac.ScopeFilter{1, rbac.ScopeLabAllSamples}, &ownerB, true},
		{"lab nil owner", rbac.ScopeFilter{1, rbac.ScopeLabAllSamples}, nil, true},
		{"public denied", rbac.ScopeFilter{1, rbac.ScopePublic}, &ownerA, false},
	} {
		if got := tc.sf.CanAccessOwner(tc.owner); got != tc.want {
			t.Errorf("%s: CanAccessOwner = %v, want %v", tc.name, got, tc.want)
		}
	}

	if _, ok := rbac.ScopeFilterFromContext(t.Context()); ok {
		t.Fatal("expected empty context to return false for ScopeFilterFromContext")
	}
	if _, ok := rbac.ScopeFilterFromContext(rbac.WithIdentity(t.Context(), rbac.Identity{UserID: 5, Role: rbac.RoleResearcher})); ok {
		t.Fatal("expected identity without DataScope to return false for ScopeFilterFromContext")
	}
}

func TestRequireMiddleware(t *testing.T) {
	t.Parallel()

	for _, tc := range []struct {
		name       string
		identity   *rbac.Identity
		wantStatus int
		wantCode   string
	}{
		{"guest gets 401 MISSING_TOKEN", nil, http.StatusUnauthorized, "MISSING_TOKEN"},
		{"authenticated lacking action gets 403 INSUFFICIENT_PERMISSION", &rbac.Identity{UserID: 7, Role: rbac.Role("lab_viewer")}, http.StatusForbidden, "INSUFFICIENT_PERMISSION"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			h := platform.RequestID(rbac.Require(rbac.ActionSampleExportRecords)(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
				w.WriteHeader(http.StatusOK)
			})))
			req := httptest.NewRequest(http.MethodGet, "/api/v1/samples/export", nil)
			if tc.identity != nil {
				req = req.WithContext(rbac.WithIdentity(req.Context(), *tc.identity))
			}
			rec := httptest.NewRecorder()
			h.ServeHTTP(rec, req)
			var prob platform.Problem
			if rec.Code != tc.wantStatus || json.Unmarshal(rec.Body.Bytes(), &prob) != nil || prob.Code != tc.wantCode {
				t.Fatalf("status=%d prob=%+v, want %d %s", rec.Code, prob, tc.wantStatus, tc.wantCode)
			}
		})
	}

	t.Run("guest permitted on public action without identity", func(t *testing.T) {
		t.Parallel()
		var gotOK bool
		h := rbac.Require(rbac.ActionDashboardViewPublic)(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			_, hasSF := rbac.ScopeFilterFromContext(r.Context())
			gotOK = !hasSF
			w.WriteHeader(http.StatusOK)
		}))
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/public", nil))
		if rec.Code != http.StatusOK || !gotOK {
			t.Fatalf("status=%d gotOK=%v, want 200 true", rec.Code, gotOK)
		}
	})

	t.Run("research assistant receives own_samples edit ScopeFilter in context", func(t *testing.T) {
		t.Parallel()
		var gotFilter rbac.ScopeFilter
		h := rbac.Require(rbac.ActionSampleEdit)(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			sf, ok := rbac.ScopeFilterFromContext(r.Context())
			if !ok {
				t.Fatal("expected ScopeFilter in context")
			}
			gotFilter = sf
			w.WriteHeader(http.StatusOK)
		}))

		req := httptest.NewRequest(http.MethodPatch, "/api/v1/samples/A", nil)
		req = req.WithContext(rbac.WithIdentity(req.Context(), rbac.Identity{UserID: 42, Role: rbac.RoleResearchAssistant}))
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK || gotFilter.ActorID != 42 || gotFilter.Scope != rbac.ScopeOwnSamples {
			t.Fatalf("got status=%d filter=%+v, want 200 {42 own_samples}", rec.Code, gotFilter)
		}
	})
}

func TestRequireUsesFirstGrantedAction(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		name string
		role rbac.Role
		want rbac.DataScope
	}{
		{"primary granted", rbac.RoleAdministrator, rbac.ScopeAllAccounts},
		{"alternative granted", rbac.RoleResearchAssistant, rbac.ScopeOwnSamples},
		{"neither granted", rbac.RoleUser, ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			reached := false
			handler := rbac.Require(rbac.ActionUserManage, rbac.ActionSampleEdit)(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				reached = true
				sf, ok := rbac.ScopeFilterFromContext(r.Context())
				if !ok || sf.ActorID != 5 || sf.Scope != tc.want {
					t.Errorf("scope filter = %+v, %v, want actor 5 scope %q", sf, ok, tc.want)
				}
				w.WriteHeader(http.StatusNoContent)
			}))
			req := httptest.NewRequest(http.MethodPatch, "/api/v1/samples/A", nil)
			req = req.WithContext(rbac.WithIdentity(req.Context(), rbac.Identity{UserID: 5, Role: tc.role}))
			rec := httptest.NewRecorder()
			handler.ServeHTTP(rec, req)
			if tc.want == "" {
				var prob platform.Problem
				if reached || rec.Code != http.StatusForbidden || json.Unmarshal(rec.Body.Bytes(), &prob) != nil || prob.Code != "INSUFFICIENT_PERMISSION" {
					t.Fatalf("denied request reached=%v response=%d %s", reached, rec.Code, rec.Body.String())
				}
				return
			}
			if !reached || rec.Code != http.StatusNoContent {
				t.Fatalf("permitted request reached=%v response=%d %s", reached, rec.Code, rec.Body.String())
			}
		})
	}
}
