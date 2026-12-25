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

	tests := []struct {
		name      string
		role      rbac.Role
		action    rbac.Action
		wantScope rbac.DataScope
		wantOK    bool
	}{
		{"guest homepage", rbac.RoleGuest, rbac.ActionHomepageViewPublic, rbac.ScopePublic, true},
		{"guest public dashboard", rbac.RoleGuest, rbac.ActionDashboardViewPublic, rbac.ScopePublicAggregate, true},
		{"guest denied import create", rbac.RoleGuest, rbac.ActionSampleImportCreate, "", false},
		{"guest denied import results", rbac.RoleGuest, rbac.ActionSampleImportResults, "", false},
		{"guest denied create", rbac.RoleGuest, rbac.ActionSampleCreate, "", false},
		{"guest denied edit", rbac.RoleGuest, rbac.ActionSampleEdit, "", false},
		{"guest denied delete", rbac.RoleGuest, rbac.ActionSampleDelete, "", false},
		{"guest denied advance process", rbac.RoleGuest, rbac.ActionSampleAdvanceProcess, "", false},
		{"researcher denied advance process", rbac.RoleResearcher, rbac.ActionSampleAdvanceProcess, "", false},
		{"admin advance process lab", rbac.RoleAdministrator, rbac.ActionSampleAdvanceProcess, rbac.ScopeLabAllSamples, true},
		{"researcher create own", rbac.RoleResearcher, rbac.ActionSampleCreate, rbac.ScopeOwnSamples, true},
		{"researcher edit own", rbac.RoleResearcher, rbac.ActionSampleEdit, rbac.ScopeOwnSamples, true},
		{"researcher denied delete", rbac.RoleResearcher, rbac.ActionSampleDelete, "", false},
		{"admin create own", rbac.RoleAdministrator, rbac.ActionSampleCreate, rbac.ScopeOwnSamples, true},
		{"admin edit lab", rbac.RoleAdministrator, rbac.ActionSampleEdit, rbac.ScopeLabAllSamples, true},
		{"admin delete lab", rbac.RoleAdministrator, rbac.ActionSampleDelete, rbac.ScopeLabAllSamples, true},
		{"guest denied view list", rbac.RoleGuest, rbac.ActionSampleViewList, "", false},
		{"guest denied export", rbac.RoleGuest, rbac.ActionSampleExportRecords, "", false},
		{"guest denied internal dashboard", rbac.RoleGuest, rbac.ActionDashboardInternal, "", false},
		{"researcher homepage", rbac.RoleResearcher, rbac.ActionHomepageViewPublic, rbac.ScopePublic, true},
		{"researcher public dashboard", rbac.RoleResearcher, rbac.ActionDashboardViewPublic, rbac.ScopePublicAggregate, true},
		{"researcher import create own", rbac.RoleResearcher, rbac.ActionSampleImportCreate, rbac.ScopeOwnSamples, true},
		{"researcher import results own", rbac.RoleResearcher, rbac.ActionSampleImportResults, rbac.ScopeOwnSamples, true},
		{"researcher list detail own", rbac.RoleResearcher, rbac.ActionSampleViewList, rbac.ScopeOwnSamples, true},
		{"researcher export own", rbac.RoleResearcher, rbac.ActionSampleExportRecords, rbac.ScopeOwnSamples, true},
		{"researcher internal dashboard own", rbac.RoleResearcher, rbac.ActionDashboardInternal, rbac.ScopeOwnSamples, true},
		{"admin homepage", rbac.RoleAdministrator, rbac.ActionHomepageViewPublic, rbac.ScopePublic, true},
		{"admin public dashboard", rbac.RoleAdministrator, rbac.ActionDashboardViewPublic, rbac.ScopePublicAggregate, true},
		{"admin import create own", rbac.RoleAdministrator, rbac.ActionSampleImportCreate, rbac.ScopeOwnSamples, true},
		{"admin import results lab", rbac.RoleAdministrator, rbac.ActionSampleImportResults, rbac.ScopeLabAllSamples, true},
		{"admin list detail lab", rbac.RoleAdministrator, rbac.ActionSampleViewList, rbac.ScopeLabAllSamples, true},
		{"admin export lab", rbac.RoleAdministrator, rbac.ActionSampleExportRecords, rbac.ScopeLabAllSamples, true},
		{"admin internal dashboard lab", rbac.RoleAdministrator, rbac.ActionDashboardInternal, rbac.ScopeLabAllSamples, true},
		{"guest denied user management", rbac.RoleGuest, rbac.ActionUserManage, "", false},
		{"researcher denied user management", rbac.RoleResearcher, rbac.ActionUserManage, "", false},
		{"admin manages all accounts", rbac.RoleAdministrator, rbac.ActionUserManage, rbac.ScopeAllAccounts, true},
		{"researcher denied audit log", rbac.RoleResearcher, rbac.ActionAuditView, "", false},
		{"admin reads the audit log", rbac.RoleAdministrator, rbac.ActionAuditView, rbac.ScopeAllAccounts, true},
		{"unknown role denied", rbac.Role("custom_empty"), rbac.ActionSampleExportRecords, "", false},
		{"unknown action denied", rbac.RoleAdministrator, rbac.Action("unknown:action"), "", false},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			scope, ok := rbac.Resolve(tc.role, tc.action)
			if ok != tc.wantOK || scope != tc.wantScope {
				t.Fatalf("Resolve(%q, %q) = (%q, %v), want (%q, %v)", tc.role, tc.action, scope, ok, tc.wantScope, tc.wantOK)
			}
		})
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

	wantResearcher := []rbac.Permission{
		{rbac.ActionHomepageViewPublic, rbac.ScopePublic},
		{rbac.ActionDashboardViewPublic, rbac.ScopePublicAggregate},
		{rbac.ActionSampleImportCreate, rbac.ScopeOwnSamples},
		{rbac.ActionSampleImportResults, rbac.ScopeOwnSamples},
		{rbac.ActionSampleCreate, rbac.ScopeOwnSamples},
		{rbac.ActionSampleEdit, rbac.ScopeOwnSamples},
		{rbac.ActionSampleViewList, rbac.ScopeOwnSamples},
		{rbac.ActionSampleExportRecords, rbac.ScopeOwnSamples},
		{rbac.ActionDashboardInternal, rbac.ScopeOwnSamples},
	}
	if got := rbac.PermissionsFor(rbac.RoleResearcher); !slices.Equal(got, wantResearcher) {
		t.Fatalf("researcher permissions = %+v, want %+v", got, wantResearcher)
	}

	wantAdmin := []rbac.Permission{
		{rbac.ActionHomepageViewPublic, rbac.ScopePublic},
		{rbac.ActionDashboardViewPublic, rbac.ScopePublicAggregate},
		{rbac.ActionSampleImportCreate, rbac.ScopeOwnSamples},
		{rbac.ActionSampleImportResults, rbac.ScopeLabAllSamples},
		{rbac.ActionSampleCreate, rbac.ScopeOwnSamples},
		{rbac.ActionSampleEdit, rbac.ScopeLabAllSamples},
		{rbac.ActionSampleDelete, rbac.ScopeLabAllSamples},
		{rbac.ActionSampleAdvanceProcess, rbac.ScopeLabAllSamples},
		{rbac.ActionSampleViewList, rbac.ScopeLabAllSamples},
		{rbac.ActionSampleExportRecords, rbac.ScopeLabAllSamples},
		{rbac.ActionDashboardInternal, rbac.ScopeLabAllSamples},
		{rbac.ActionUserManage, rbac.ScopeAllAccounts},
		{rbac.ActionAuditView, rbac.ScopeAllAccounts},
	}
	if got := rbac.PermissionsFor(rbac.RoleAdministrator); !slices.Equal(got, wantAdmin) {
		t.Fatalf("admin permissions = %+v, want %+v", got, wantAdmin)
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

	t.Run("researcher receives own_samples ScopeFilter in context", func(t *testing.T) {
		t.Parallel()
		var gotFilter rbac.ScopeFilter
		h := rbac.Require(rbac.ActionDashboardInternal)(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			sf, ok := rbac.ScopeFilterFromContext(r.Context())
			if !ok {
				t.Fatal("expected ScopeFilter in context")
			}
			gotFilter = sf
			w.WriteHeader(http.StatusOK)
		}))

		req := httptest.NewRequest(http.MethodGet, "/api/v1/dashboard", nil)
		req = req.WithContext(rbac.WithIdentity(req.Context(), rbac.Identity{UserID: 42, Role: rbac.RoleResearcher}))
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK || gotFilter.ActorID != 42 || gotFilter.Scope != rbac.ScopeOwnSamples {
			t.Fatalf("got status=%d filter=%+v, want 200 {42 own_samples}", rec.Code, gotFilter)
		}
	})
}
