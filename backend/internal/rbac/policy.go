// Package rbac implements action-based permissions, data scopes and HTTP middleware.
package rbac

import (
	"context"
	"net/http"
	"slices"

	"github.com/agriscan-pro/agriscan/backend/internal/platform"
)

// Role identifies a stored account role or the unauthenticated Guest.
type Role string

// MVP role values.
const (
	RoleGuest             Role = "guest"
	RoleResearcher        Role = "researcher"
	RoleAdministrator     Role = "administrator"
	RoleHeadResearcher    Role = "head_researcher"
	RoleResearchAssistant Role = "research_assistant"
	RoleUser              Role = "user"
)

// Action identifies a discrete permission-controlled capability.
type Action string

// MVP action identifiers from doc/PermissionMatrix/README.md.
const (
	ActionHomepageViewPublic   Action = "homepage:view_public"
	ActionDashboardViewPublic  Action = "dashboard:view_public"
	ActionSampleImportCreate   Action = "sample:import_create"
	ActionSampleImportResults  Action = "sample:import_results"
	ActionSampleCreate         Action = "sample:create"
	ActionSampleEdit           Action = "sample:edit"
	ActionSampleDelete         Action = "sample:delete"
	ActionSampleAdvanceProcess Action = "sample:advance_process"
	ActionSampleReverseProcess Action = "sample:reverse_process"
	ActionSampleViewList       Action = "sample:view_list_detail"
	ActionSampleExportRecords  Action = "sample:export_records"
	ActionDashboardInternal    Action = "dashboard:view_internal"
	ActionUserManage           Action = "user:manage"
	ActionAuditView            Action = "audit:view"
)

// DataScope bounds the records accessible under an Action.
type DataScope string

// MVP data scope values.
const (
	ScopePublic          DataScope = "public"
	ScopePublicAggregate DataScope = "public_aggregate"
	ScopeOwnSamples      DataScope = "own_samples"
	ScopeLabAllSamples   DataScope = "lab_all_samples"
	ScopeAllAccounts     DataScope = "all_accounts"
)

// Permission pairs an Action with its resolved DataScope for /api/v1/auth/me.
type Permission struct {
	Action    Action    `json:"action"`
	DataScope DataScope `json:"data_scope"`
}

// Identity captures the authenticated actor stored in request context.
type Identity struct {
	UserID int64
	Email  string
	Name   string
	Role   Role
	// MustChangePassword is true while the account still uses an administrator-issued temporary password.
	MustChangePassword bool
}

// ScopeFilter carries the resolved actor and DataScope into service/repository queries.
type ScopeFilter struct {
	ActorID int64
	Scope   DataScope
}

// CanAccessOwner reports whether sf permits reading or mutating a record owned by recordedByID.
func (sf ScopeFilter) CanAccessOwner(recordedByID *int64) bool {
	switch sf.Scope {
	case ScopeLabAllSamples:
		return true
	case ScopeOwnSamples:
		return recordedByID != nil && sf.ActorID > 0 && *recordedByID == sf.ActorID
	default:
		return false
	}
}

var (
	publicPermissions = []Permission{
		{ActionHomepageViewPublic, ScopePublic},
		{ActionDashboardViewPublic, ScopePublicAggregate},
	}
	labReadPermissions = []Permission{
		{ActionSampleViewList, ScopeLabAllSamples},
		{ActionSampleExportRecords, ScopeLabAllSamples},
		{ActionDashboardInternal, ScopeLabAllSamples},
	}
	labWritePermissions = []Permission{
		{ActionSampleImportCreate, ScopeOwnSamples},
		{ActionSampleImportResults, ScopeLabAllSamples},
		{ActionSampleCreate, ScopeOwnSamples},
		{ActionSampleEdit, ScopeLabAllSamples},
	}
	researchPermissions = slices.Concat(publicPermissions, labWritePermissions, labReadPermissions)

	policy = map[Role][]Permission{
		RoleGuest:          publicPermissions,
		RoleUser:           publicPermissions,
		RoleHeadResearcher: researchPermissions,
		RoleResearcher:     researchPermissions,
		RoleResearchAssistant: slices.Concat(publicPermissions, []Permission{
			{ActionSampleImportCreate, ScopeOwnSamples},
			{ActionSampleImportResults, ScopeOwnSamples},
			{ActionSampleCreate, ScopeOwnSamples},
			{ActionSampleEdit, ScopeOwnSamples},
		}, labReadPermissions),
		RoleAdministrator: slices.Concat(publicPermissions, labWritePermissions, []Permission{
			{ActionSampleDelete, ScopeLabAllSamples},
			{ActionSampleAdvanceProcess, ScopeLabAllSamples},
			{ActionSampleReverseProcess, ScopeLabAllSamples},
		}, labReadPermissions, []Permission{
			{ActionUserManage, ScopeAllAccounts},
			{ActionAuditView, ScopeAllAccounts},
		}),
	}
)

// Resolve returns the DataScope granted to role for action, or false if denied.
func Resolve(role Role, action Action) (DataScope, bool) {
	for _, perm := range policy[role] {
		if perm.Action == action {
			return perm.DataScope, true
		}
	}
	return "", false
}

// PermissionsFor returns a copy of all granted permissions for role in deterministic order.
func PermissionsFor(role Role) []Permission {
	return slices.Clone(policy[role])
}

type (
	identityKey  struct{}
	dataScopeKey struct{}
)

// WithIdentity attaches an authenticated Identity to ctx.
func WithIdentity(ctx context.Context, id Identity) context.Context {
	return context.WithValue(ctx, identityKey{}, id)
}

// IdentityFromContext retrieves the Identity from ctx, returning false for Guest requests.
func IdentityFromContext(ctx context.Context) (Identity, bool) {
	id, ok := ctx.Value(identityKey{}).(Identity)
	return id, ok
}

// ScopeFilterFromContext extracts both the authenticated user ID and active DataScope.
func ScopeFilterFromContext(ctx context.Context) (ScopeFilter, bool) {
	id, idOK := IdentityFromContext(ctx)
	scope, scopeOK := ctx.Value(dataScopeKey{}).(DataScope)
	if !idOK || !scopeOK {
		return ScopeFilter{}, false
	}
	return ScopeFilter{ActorID: id.UserID, Scope: scope}, true
}

// Require enforces that the actor holds one of the actions and injects the first granted DataScope into context.
// Unauthenticated requests receive 401 MISSING_TOKEN; authenticated actors lacking the action
// receive 403 INSUFFICIENT_PERMISSION.
func Require(action Action, alternatives ...Action) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			id, authenticated := IdentityFromContext(r.Context())
			role := RoleGuest
			if authenticated {
				role = id.Role
			}

			scope, ok := Resolve(role, action)
			for _, alternative := range alternatives {
				if ok {
					break
				}
				scope, ok = Resolve(role, alternative)
			}
			if !ok {
				if !authenticated {
					platform.WriteProblem(w, r, http.StatusUnauthorized, "MISSING_TOKEN", "authentication is required for this endpoint")
					return
				}
				platform.WriteProblem(w, r, http.StatusForbidden, "INSUFFICIENT_PERMISSION", "your account does not have permission for this action")
				return
			}

			next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), dataScopeKey{}, scope)))
		})
	}
}
