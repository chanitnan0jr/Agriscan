// Package audit owns the audit_logs table: the catalog of actions, the only writer of rows, and the
// administrator's read API.
package audit

import "slices"

// Action is the name stored in audit_logs.action. Every action the application writes is declared here.
type Action string

// Actions written by the application.
const (
	SignIn       Action = "auth.sign_in"
	SignInFailed Action = "auth.sign_in_failed"
	SignOut      Action = "auth.sign_out"

	AccountUpdate                   Action = "account.update"
	AccountPasswordChange           Action = "account.password_change"
	AccountPasswordResetRequest     Action = "account.password_reset_request"
	AccountPasswordReset            Action = "account.password_reset"
	AccountTemporaryPasswordCleared Action = "account.temporary_password_cleared"
	AccountGoogleLinked             Action = "account.google_linked"

	UserCreate        Action = "user.create"
	UserUpdate        Action = "user.update"
	UserResetPassword Action = "user.reset_password"
	UserDelete        Action = "user.delete"

	SampleCreate          Action = "sample.create"
	SampleUpdate          Action = "sample.update"
	SampleDelete          Action = "sample.delete"
	SampleProcessStep     Action = "sample.process_step"
	SampleProcessStepBack Action = "sample.process_step_back"

	ImportCreate    Action = "sample.import_create"
	ImportOverwrite Action = "sample.import_overwrite"
	ImportResults   Action = "sample.import_results"

	ExportRecords Action = "sample.export_records"
)

// Resource types stored in audit_logs.resource_type.
const (
	ResourceSample = "sample"
	ResourceUser   = "user"
)

// Group is the kind of action the activity log filters by.
type Group string

// Groups of the catalog; GroupOther is what an action missing from it reads as, and cannot be filtered on.
const (
	GroupSignIn  Group = "sign_in"
	GroupAccount Group = "account"
	GroupUser    Group = "user"
	GroupSample  Group = "sample"
	GroupImport  Group = "import"
	GroupExport  Group = "export"
	GroupOther   Group = "other"
)

// catalog is the single table from action to group.
var catalog = map[Action]Group{
	SignIn:       GroupSignIn,
	SignInFailed: GroupSignIn,
	SignOut:      GroupSignIn,

	AccountUpdate:                   GroupAccount,
	AccountPasswordChange:           GroupAccount,
	AccountPasswordResetRequest:     GroupAccount,
	AccountPasswordReset:            GroupAccount,
	AccountTemporaryPasswordCleared: GroupAccount,
	AccountGoogleLinked:             GroupAccount,

	UserCreate:        GroupUser,
	UserUpdate:        GroupUser,
	UserResetPassword: GroupUser,
	UserDelete:        GroupUser,

	SampleCreate:          GroupSample,
	SampleUpdate:          GroupSample,
	SampleDelete:          GroupSample,
	SampleProcessStep:     GroupSample,
	SampleProcessStepBack: GroupSample,

	ImportCreate:    GroupImport,
	ImportOverwrite: GroupImport,
	ImportResults:   GroupImport,

	ExportRecords: GroupExport,
}

// groupOf returns the group of a stored action.
func groupOf(a Action) Group {
	if g, ok := catalog[a]; ok {
		return g
	}
	return GroupOther
}

// actionsIn lists, sorted, the actions of the named groups; ok is false when a name is not a filterable group.
func actionsIn(groups []string) (actions []string, ok bool) {
	wanted := map[Group]bool{}
	for _, g := range groups {
		wanted[Group(g)] = false
	}
	for action, g := range catalog {
		if _, asked := wanted[g]; asked {
			wanted[g] = true
			actions = append(actions, string(action))
		}
	}
	for _, found := range wanted {
		if !found {
			return nil, false
		}
	}
	slices.Sort(actions)
	return actions, true
}
