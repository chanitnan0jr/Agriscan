package samples

import (
	"errors"
	"strings"
	"testing"
	"time"
)

func TestProcessCatalog(t *testing.T) {
	t.Parallel()
	wantStatus := map[string]string{
		"registered": "pending", "preparing": "in_progress", "prepared": "in_progress",
		"analyzing": "in_progress", "recorded": "in_progress", "completed": "completed",
	}
	for state, want := range wantStatus {
		if got := StatusForState(state); got != want {
			t.Errorf("StatusForState(%q) = %q, want %q", state, got, want)
		}
	}
	if StatusForState("") != "pending" || StatusForState("bogus") != "pending" {
		t.Error("unknown or empty state must map to pending")
	}

	order := []string{"registered", "preparing", "prepared", "analyzing", "recorded", "completed"}
	for i, s := range processSteps {
		if s.State != order[i] {
			t.Fatalf("catalog order[%d] = %q, want %q", i, s.State, order[i])
		}
	}
}

func TestNextProcessStateAndCheckAdvance(t *testing.T) {
	t.Parallel()
	for latest, want := range map[string]string{
		"": "registered", "registered": "preparing", "preparing": "prepared",
		"prepared": "analyzing", "analyzing": "recorded", "recorded": "completed",
	} {
		next, err := nextProcessState(latest)
		if err != nil || next != want {
			t.Errorf("nextProcessState(%q) = %q, %v; want %q", latest, next, err, want)
		}
		if err := checkAdvance(latest, want); err != nil {
			t.Errorf("checkAdvance(%q, %q) = %v", latest, want, err)
		}
	}
	if _, err := nextProcessState("completed"); !errors.Is(err, ErrProcessComplete) {
		t.Errorf("after completed err = %v, want ErrProcessComplete", err)
	}
	if err := checkAdvance("completed", "completed"); !errors.Is(err, ErrProcessComplete) {
		t.Errorf("checkAdvance after completed = %v, want ErrProcessComplete", err)
	}
	for _, want := range []string{"analyzing", "registered", "preparing", "completed"} {
		if err := checkAdvance("preparing", want); want != "prepared" && !errors.Is(err, ErrProcessOutOfOrder) {
			t.Errorf("checkAdvance(preparing, %q) = %v, want ErrProcessOutOfOrder", want, err)
		}
	}
}

func TestProcessStepRequestNormalize(t *testing.T) {
	t.Parallel()
	stamp := time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC)

	in, err := ProcessStepRequest{State: " Analyzing ", TestID: " T-1 ", Notes: " ok ", PerformedBy: " Nok ", UpdatedAt: stamp}.Normalize()
	if err != nil || in.State != "analyzing" || in.TestID != "T-1" || in.Notes != "ok" || in.PerformedBy != "Nok" || !in.ExpectedUpdatedAt.Equal(stamp) {
		t.Fatalf("Normalize = %+v, %v", in, err)
	}
	if in, err = (ProcessStepRequest{State: "completed", UpdatedAt: stamp}).Normalize(); err != nil || in.TestID != "" || in.Notes != "" || in.PerformedBy != "" {
		t.Fatalf("optional fields: %+v, %v", in, err)
	}

	_, err = ProcessStepRequest{State: " "}.Normalize()
	if got := issueFields(t, err); len(got) != 1 || got["state"] != "MISSING_REQUIRED_FIELD" {
		t.Errorf("blank state issues = %v", got)
	}
	_, err = ProcessStepRequest{State: "done"}.Normalize()
	if got := issueFields(t, err); got["state"] != "INVALID_ENUM" {
		t.Errorf("unknown state issues = %v", got)
	}
	name := strings.Repeat("ก", 255)
	if in, err = (ProcessStepRequest{State: "preparing", PerformedBy: name, UpdatedAt: stamp}).Normalize(); err != nil || in.PerformedBy != name {
		t.Fatalf("255-character performed_by = %q err=%v", in.PerformedBy, err)
	}
	_, err = ProcessStepRequest{State: "preparing", PerformedBy: name + "ก"}.Normalize()
	if got := issueFields(t, err); len(got) != 1 || got["performed_by"] != "VALIDATION_ERROR" {
		t.Fatalf("256-character performed_by issues = %v", got)
	}
	_, err = ProcessStepRequest{State: "preparing", TestID: strings.Repeat("t", 101), Notes: strings.Repeat("n", 4097)}.Normalize()
	if got := issueFields(t, err); got["test_id"] != "VALIDATION_ERROR" || got["notes"] != "VALIDATION_ERROR" {
		t.Errorf("too long issues = %v", got)
	}
	_, err = ProcessStepRequest{State: "preparing", Notes: "bad\x00"}.Normalize()
	if got := issueFields(t, err); got["notes"] != "INVALID_TEXT" {
		t.Errorf("NUL issues = %v", got)
	}
	if _, err = (ProcessStepRequest{State: "preparing", Notes: strings.Repeat("ก", 4096)}).Normalize(); err != nil {
		t.Errorf("4096 runes must pass: %v", err)
	}
}
