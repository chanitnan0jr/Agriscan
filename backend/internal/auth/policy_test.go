package auth

import (
	"strings"
	"testing"
)

func TestValidateName(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		raw, want, code string
	}{
		{"  Somchai Jaidee ", "Somchai Jaidee", ""},
		{strings.Repeat("ก", 255), strings.Repeat("ก", 255), ""},
		{"", "", CodeMissingRequired},
		{" \t ", "", CodeMissingRequired},
		{strings.Repeat("ก", 256), "", CodeValidation},
		{"two\nlines", "", CodeValidation},
		{"nul\x00byte", "", CodeValidation},
		{"bad\xffutf8", "", CodeValidation},
	} {
		got, issue := ValidateName(tc.raw)
		switch {
		case tc.code == "" && (issue != nil || got != tc.want):
			t.Errorf("ValidateName(%q) = %q, %+v", tc.raw, got, issue)
		case tc.code != "" && (issue == nil || issue.Code != tc.code || issue.Field != "name" || got != ""):
			t.Errorf("ValidateName(%q) = %q, %+v, want code %s", tc.raw, got, issue, tc.code)
		}
	}
}

func TestCheckPassword(t *testing.T) {
	t.Parallel()
	const email, name, current = "somchai.j@lab.th", "Somchai Jaidee", "old-Password-77"
	for _, tc := range []struct {
		name, next, current, email, account, code string
	}{
		{"accepts a plain passphrase", "correct horse battery", current, email, name, ""},
		{"exactly 12 characters", "abcdefghijkl", "", email, name, ""},
		{"exactly 128 characters", strings.Repeat("a1", 64), "", email, name, ""},
		{"counts characters, not bytes", strings.Repeat("ก", 12), "", email, name, ""},
		{"empty", "", current, email, name, CodeMissingRequired},
		{"11 characters", "abcdefghijk", "", email, name, CodePasswordTooShort},
		{"11 multibyte characters", strings.Repeat("ก", 11), "", email, name, CodePasswordTooShort},
		{"129 characters", strings.Repeat("a", 129), "", email, name, CodePasswordTooLong},
		{"contains the email local part", "xx-SOMCHAI.J-xx9", "", email, name, CodePasswordSimilar},
		{"contains the name", "my somchai jaidee pw", "", email, name, CodePasswordSimilar},
		{"equals the current password", current, current, email, name, CodePasswordSimilar},
		{"equal text is fine without a current password", current, "", email, name, ""},
		{"local part under 4 characters is ignored", "xx-abc-passphrase", "", "abc@lab.th", name, ""},
		{"name under 4 characters is ignored", "xx-bob-passphrase", "", email, " bob ", ""},
		{"email without an at sign still checks the whole value", "xx-localonly-pw", "", "localonly", name, CodePasswordSimilar},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			issue := CheckPassword(tc.next, tc.current, tc.email, tc.account)
			switch {
			case tc.code == "" && issue != nil:
				t.Fatalf("unexpected issue %+v", issue)
			case tc.code != "" && (issue == nil || issue.Code != tc.code || issue.Field != "new_password"):
				t.Fatalf("issue = %+v, want %s", issue, tc.code)
			}
		})
	}
}

func TestInvalidError(t *testing.T) {
	t.Parallel()
	err := &InvalidError{Code: "USER_INVALID", Issues: []FieldIssue{{Field: "a", Code: "X", Message: "first"}, {Field: "b", Code: "Y", Message: "second"}}}
	fields := err.FieldErrors()
	if err.Error() != "first; second" || len(fields) != 2 || fields[1].Field != "b" || fields[1].Code != "Y" || fields[1].Message != "second" {
		t.Fatalf("Error()=%q FieldErrors()=%+v", err.Error(), fields)
	}
}
