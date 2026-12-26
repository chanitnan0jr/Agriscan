package users

import (
	"errors"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/agriscan-pro/agriscan/backend/internal/auth"
	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
)

// issuesOf returns the "field:code" pairs of a USER_INVALID error.
func issuesOf(t *testing.T, err error) []string {
	t.Helper()
	bad, ok := errors.AsType[*auth.InvalidError](err)
	if !ok || bad.Code != CodeUserInvalid {
		t.Fatalf("err = %v, want USER_INVALID", err)
	}
	out := make([]string, len(bad.Issues))
	for i, is := range bad.Issues {
		if is.Message == "" {
			t.Fatalf("issue without a message: %+v", is)
		}
		out[i] = is.Field + ":" + is.Code
	}
	return out
}

func TestValidateEmail(t *testing.T) {
	t.Parallel()
	long := strings.Repeat("a", 250) + "@lab.th"
	for raw, code := range map[string]string{
		"": auth.CodeMissingRequired, "  ": auth.CodeMissingRequired,
		"plain": CodeInvalidEmail, "a@localhost": CodeInvalidEmail, "A <a@lab.th>": CodeInvalidEmail,
		"a@lab.th, b@lab.th": CodeInvalidEmail, "a@@lab.th": CodeInvalidEmail, long: CodeInvalidEmail,
	} {
		email, issue := validateEmail(raw)
		if email != "" || issue == nil || issue.Field != "email" || issue.Code != code {
			t.Errorf("validateEmail(%q) = %q %+v, want %s", raw, email, issue, code)
		}
	}
	if email, issue := validateEmail("  Name@Lab.example  "); issue != nil || email != "Name@Lab.example" {
		t.Errorf("valid address = %q %+v", email, issue)
	}
}

func TestCreateRequestNormalize(t *testing.T) {
	t.Parallel()
	_, err := CreateRequest{Email: "bad", Name: " ", Role: "guest"}.normalize()
	want := []string{"email:INVALID_EMAIL", "name:MISSING_REQUIRED_FIELD", "role:INVALID_ENUM"}
	if got := issuesOf(t, err); !slices.Equal(got, want) {
		t.Fatalf("issues = %v, want %v", got, want)
	}
	_, err = CreateRequest{Email: "a@lab.th", Name: "A"}.normalize()
	if got := issuesOf(t, err); !slices.Equal(got, []string{"role:MISSING_REQUIRED_FIELD"}) {
		t.Fatalf("issues = %v", got)
	}
	in, err := CreateRequest{Email: " a@lab.th ", Name: " A ", Role: " researcher "}.normalize()
	if err != nil || in != (CreateInput{Email: "a@lab.th", Name: "A", Role: rbac.RoleResearcher}) {
		t.Fatalf("normalize = %+v err=%v", in, err)
	}
}

func TestPatchRequestNormalize(t *testing.T) {
	t.Parallel()
	bad, at, yes := "x\x00", time.Now(), true
	_, err := PatchRequest{UpdatedAt: at, Email: &bad, Name: &bad, Role: &bad}.normalize()
	want := []string{"email:INVALID_EMAIL", "name:VALIDATION_ERROR", "role:INVALID_ENUM"}
	if got := issuesOf(t, err); !slices.Equal(got, want) {
		t.Fatalf("issues = %v, want %v", got, want)
	}
	_, err = PatchRequest{UpdatedAt: at}.normalize()
	if got := issuesOf(t, err); !slices.Equal(got, []string{"body:NO_UPDATABLE_FIELDS"}) {
		t.Fatalf("issues = %v", got)
	}
	email, name, role := " b@lab.th ", " B ", "administrator"
	in, err := PatchRequest{UpdatedAt: at, Email: &email, Name: &name, Role: &role, IsActive: &yes}.normalize()
	if err != nil || *in.Email != "b@lab.th" || *in.Name != "B" || *in.Role != rbac.RoleAdministrator || !*in.IsActive || !in.ExpectedUpdatedAt.Equal(at) {
		t.Fatalf("normalize = %+v err=%v", in, err)
	}
	if in, err := (PatchRequest{UpdatedAt: at, IsActive: &yes}).normalize(); err != nil || in.Email != nil || in.Name != nil || in.Role != nil {
		t.Fatalf("is_active only = %+v err=%v", in, err)
	}
}

func TestValidateStoredRoles(t *testing.T) {
	t.Parallel()
	roles := []string{"administrator", "head_researcher", "researcher", "research_assistant", "user"}
	for _, name := range roles {
		if role, issue := validateRole(" " + name + " "); string(role) != name || issue != nil {
			t.Errorf("validateRole(%q) = %q, %+v", name, role, issue)
		}
	}
	for _, name := range []string{"guest", "unknown"} {
		role, issue := validateRole(name)
		if role != "" || issue == nil || issue.Field != "role" || issue.Code != CodeInvalidEnum {
			t.Fatalf("validateRole(%q) = %q, %+v, want INVALID_ENUM", name, role, issue)
		}
		for _, want := range roles {
			if !strings.Contains(issue.Message, want) {
				t.Errorf("message %q omits %q", issue.Message, want)
			}
		}
	}
}
