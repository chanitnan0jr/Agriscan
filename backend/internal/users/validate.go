package users

import (
	"net/mail"
	"slices"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/agriscan-pro/agriscan/backend/internal/auth"
	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
)

// Problem code and field issue codes of the user management API.
const (
	CodeUserInvalid      = "USER_INVALID"
	CodeInvalidEmail     = "INVALID_EMAIL"
	CodeDuplicateEmail   = "DUPLICATE_EMAIL"
	CodeInvalidEnum      = "INVALID_ENUM"
	CodeNoUpdatableField = "NO_UPDATABLE_FIELDS"

	maxEmailLen = 255
)

// assignableRoles is the catalog of roles an administrator may give to an account.
var assignableRoles = []string{
	string(rbac.RoleAdministrator), string(rbac.RoleHeadResearcher), string(rbac.RoleResearcher),
	string(rbac.RoleResearchAssistant), string(rbac.RoleUser),
}

// CreateRequest is the body of POST /api/v1/users.
type CreateRequest struct {
	Email string `json:"email"`
	Name  string `json:"name"`
	Role  string `json:"role"`
}

// PatchRequest is the body of PATCH /api/v1/users/{id}; absent and null members are left unchanged.
type PatchRequest struct {
	UpdatedAt time.Time `json:"updated_at"`
	Email     *string   `json:"email"`
	Name      *string   `json:"name"`
	Role      *string   `json:"role"`
	IsActive  *bool     `json:"is_active"`
}

func invalid(issues []auth.FieldIssue) error {
	if len(issues) == 0 {
		return nil
	}
	return &auth.InvalidError{Code: CodeUserInvalid, Issues: issues}
}

// validateEmail trims raw and accepts only a bare address such as "name@lab.example".
func validateEmail(raw string) (string, *auth.FieldIssue) {
	email := strings.TrimSpace(raw)
	if email == "" {
		return "", &auth.FieldIssue{Field: "email", Code: auth.CodeMissingRequired, Message: "email is required"}
	}
	addr, err := mail.ParseAddress(email)
	_, domain, _ := strings.Cut(email, "@")
	if err != nil || addr.Address != email || utf8.RuneCountInString(email) > maxEmailLen ||
		!strings.Contains(domain, ".") || strings.ContainsFunc(email, unicode.IsControl) {
		return "", &auth.FieldIssue{Field: "email", Code: CodeInvalidEmail, Message: "email must be a single address such as name@lab.example"}
	}
	return email, nil
}

func validateRole(raw string) (rbac.Role, *auth.FieldIssue) {
	role := strings.TrimSpace(raw)
	if role == "" {
		return "", &auth.FieldIssue{Field: "role", Code: auth.CodeMissingRequired, Message: "role is required"}
	}
	if slices.Contains(assignableRoles, role) {
		return rbac.Role(role), nil
	}
	return "", &auth.FieldIssue{Field: "role", Code: CodeInvalidEnum, Message: "role must be one of: " + strings.Join(assignableRoles, ", ")}
}

// normalize validates every field of the request and returns the create command without credentials.
func (r CreateRequest) normalize() (CreateInput, error) {
	var issues []auth.FieldIssue
	email, emailIssue := validateEmail(r.Email)
	name, nameIssue := auth.ValidateName(r.Name)
	role, roleIssue := validateRole(r.Role)
	for _, issue := range [...]*auth.FieldIssue{emailIssue, nameIssue, roleIssue} {
		if issue != nil {
			issues = append(issues, *issue)
		}
	}
	if err := invalid(issues); err != nil {
		return CreateInput{}, err
	}
	return CreateInput{Email: email, Name: name, Role: role}, nil
}

// normalize validates the members that are present and returns the update command; ActorID is filled by the caller.
func (r PatchRequest) normalize() (UpdateInput, error) {
	in := UpdateInput{ExpectedUpdatedAt: r.UpdatedAt, IsActive: r.IsActive}
	var issues []auth.FieldIssue
	add := func(issue *auth.FieldIssue) {
		if issue != nil {
			issues = append(issues, *issue)
		}
	}
	if r.Email != nil {
		email, issue := validateEmail(*r.Email)
		in.Email = &email
		add(issue)
	}
	if r.Name != nil {
		name, issue := auth.ValidateName(*r.Name)
		in.Name = &name
		add(issue)
	}
	if r.Role != nil {
		role, issue := validateRole(*r.Role)
		in.Role = &role
		add(issue)
	}
	if in.Email == nil && in.Name == nil && in.Role == nil && in.IsActive == nil {
		issues = append(issues, auth.FieldIssue{Field: "body", Code: CodeNoUpdatableField, Message: "send at least one of email, name, role, is_active"})
	}
	return in, invalid(issues)
}
