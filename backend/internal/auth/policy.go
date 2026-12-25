package auth

import (
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/agriscan-pro/agriscan/backend/internal/platform"
)

// Password and name limits shared by every endpoint that sets either value.
const (
	// MinPasswordLen and MaxPasswordLen bound a password in characters; there are no composition rules.
	MinPasswordLen = 12
	MaxPasswordLen = 128
	// MaxNameLen matches users.name VARCHAR(255).
	MaxNameLen = 255

	// minSimilarLen is the shortest email local part or name that a password may not contain.
	minSimilarLen = 4
)

// Field issue codes returned in errors[] of PASSWORD_INVALID, ACCOUNT_INVALID and USER_INVALID.
const (
	CodeMissingRequired   = "MISSING_REQUIRED_FIELD"
	CodeValidation        = "VALIDATION_ERROR"
	CodeIncorrectPassword = "INCORRECT_PASSWORD"
	CodePasswordTooShort  = "PASSWORD_TOO_SHORT"
	CodePasswordTooLong   = "PASSWORD_TOO_LONG"
	CodePasswordSimilar   = "PASSWORD_TOO_SIMILAR"
)

// FieldIssue describes one invalid request field.
type FieldIssue struct {
	Field   string
	Code    string
	Message string
}

// InvalidError carries every field issue of one request under the problem code that reports it (422).
type InvalidError struct {
	Code   string
	Issues []FieldIssue
}

func (e *InvalidError) Error() string {
	parts := make([]string, len(e.Issues))
	for i, is := range e.Issues {
		parts[i] = is.Message
	}
	return strings.Join(parts, "; ")
}

// FieldErrors converts the issues to the errors[] entries of a problem response.
func (e *InvalidError) FieldErrors() []platform.FieldError {
	fields := make([]platform.FieldError, len(e.Issues))
	for i, is := range e.Issues {
		fields[i] = platform.FieldError{Field: is.Field, Code: is.Code, Message: is.Message}
	}
	return fields
}

// ValidateName trims raw and checks it is a non-empty name of at most MaxNameLen characters without control characters.
func ValidateName(raw string) (string, *FieldIssue) {
	name := strings.TrimSpace(raw)
	switch {
	case name == "":
		return "", &FieldIssue{Field: "name", Code: CodeMissingRequired, Message: "name is required"}
	case !utf8.ValidString(name) || utf8.RuneCountInString(name) > MaxNameLen || strings.ContainsFunc(name, unicode.IsControl):
		return "", &FieldIssue{Field: "name", Code: CodeValidation, Message: "name must be at most 255 characters without control characters"}
	}
	return name, nil
}

// CheckPassword applies the password policy to next for the account with the given email and name.
// currentPassword is the password being replaced ("" when the account has none). It returns nil when next is acceptable.
func CheckPassword(next, currentPassword, email, name string) *FieldIssue {
	n := utf8.RuneCountInString(next)
	switch {
	case next == "":
		return &FieldIssue{Field: "new_password", Code: CodeMissingRequired, Message: "new_password is required"}
	case n < MinPasswordLen:
		return &FieldIssue{Field: "new_password", Code: CodePasswordTooShort, Message: "new_password must be at least 12 characters"}
	case n > MaxPasswordLen:
		return &FieldIssue{Field: "new_password", Code: CodePasswordTooLong, Message: "new_password must be at most 128 characters"}
	case isSimilar(next, currentPassword, email, name):
		return &FieldIssue{Field: "new_password", Code: CodePasswordSimilar, Message: "new_password must not contain the email name or the account name, or equal the current password"}
	}
	return nil
}

func isSimilar(next, currentPassword, email, name string) bool {
	if currentPassword != "" && next == currentPassword {
		return true
	}
	lower := strings.ToLower(next)
	local, _, _ := strings.Cut(email, "@")
	for _, part := range [...]string{local, strings.TrimSpace(name)} {
		if utf8.RuneCountInString(part) >= minSimilarLen && strings.Contains(lower, strings.ToLower(part)) {
			return true
		}
	}
	return false
}
