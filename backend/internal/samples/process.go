package samples

import (
	"errors"
	"slices"
	"strings"
	"time"
)

// Sample statuses a process step can map to, plus the flagged override.
const (
	statusPending    = "pending"
	statusInProgress = "in_progress"
	statusCompleted  = "completed"
	statusFlagged    = "flagged"
)

// ProcessStep binds one legacy process state to the sample status it implies.
type ProcessStep struct {
	State  string
	Status string
}

// processSteps is the single catalog of process states: its order is the only allowed progression
// and each entry's Status drives samples.status (flagged stays a sticky override).
var processSteps = []ProcessStep{
	{"registered", statusPending},
	{"preparing", statusInProgress},
	{"prepared", statusInProgress},
	{"analyzing", statusInProgress},
	{"recorded", statusInProgress},
	{"completed", statusCompleted},
}

const (
	registeredState = "registered"
	completedState  = "completed"
	// autoCompletedNote marks a completed step written because results were recorded.
	autoCompletedNote = "Completed automatically: test results were recorded"
)

// Limits of the text of a process step, in characters.
const (
	MaxTestIDLen      = 100
	MaxNotesLen       = 4096
	MaxPerformedByLen = 255
)

var (
	// ErrProcessOutOfOrder indicates the requested state is not the step right after the latest one (409 PROCESS_STEP_OUT_OF_ORDER).
	ErrProcessOutOfOrder = errors.New("process step is out of order")
	// ErrProcessComplete indicates the process already reached completed (409 PROCESS_COMPLETE).
	ErrProcessComplete = errors.New("process is already completed")
	// ErrProcessAtStart indicates the first step, which cannot be taken back (409 PROCESS_AT_START).
	ErrProcessAtStart = errors.New("process is already at its first step")
)

// ProcessLog is one entry of a sample's process timeline. ConductedBy is the account that recorded the step;
// PerformedBy names who did the work when that was someone else, and is empty otherwise.
type ProcessLog struct {
	State       string    `json:"state"`
	TestID      string    `json:"test_id"`
	Notes       string    `json:"notes"`
	ConductedBy *string   `json:"conducted_by"`
	PerformedBy string    `json:"performed_by"`
	CreatedAt   time.Time `json:"created_at"`
}

// ProcessStepRequest is the body of POST /api/v1/samples/{sample_id}/process-steps.
type ProcessStepRequest struct {
	State       string    `json:"state"`
	TestID      string    `json:"test_id"`
	Notes       string    `json:"notes"`
	PerformedBy string    `json:"performed_by"`
	UpdatedAt   time.Time `json:"updated_at"`
}

// ProcessStepInput is a validated advance command.
type ProcessStepInput struct {
	State             string
	TestID            string
	Notes             string
	PerformedBy       string
	ExpectedUpdatedAt time.Time
}

// KnownProcessState reports whether state is one of the six catalog steps.
func KnownProcessState(state string) bool {
	return slices.ContainsFunc(processSteps, func(s ProcessStep) bool { return s.State == state })
}

// StatusForState returns the sample status a process state implies; an unknown or empty state means pending.
func StatusForState(state string) string {
	for _, s := range processSteps {
		if s.State == state {
			return s.Status
		}
	}
	return statusPending
}

// nextProcessState returns the step after latest; an empty latest (no step yet) yields the first step
// and the last step reports ErrProcessComplete.
func nextProcessState(latest string) (string, error) {
	i := slices.IndexFunc(processSteps, func(s ProcessStep) bool { return s.State == latest })
	if i == len(processSteps)-1 {
		return "", ErrProcessComplete
	}
	return processSteps[i+1].State, nil
}

// checkAdvance verifies want is exactly the step after latest.
func checkAdvance(latest, want string) error {
	next, err := nextProcessState(latest)
	if err != nil {
		return err
	}
	if next != want {
		return ErrProcessOutOfOrder
	}
	return nil
}

// Normalize validates an advance request.
func (r ProcessStepRequest) Normalize() (ProcessStepInput, error) {
	v := &validator{}
	state := strings.ToLower(v.required("state", r.State, MaxLabelLen))
	if state != "" && !KnownProcessState(state) {
		v.add("state", "INVALID_ENUM", "invalid state %q", state)
	}
	in := ProcessStepInput{
		State:             state,
		TestID:            v.text("test_id", r.TestID, MaxTestIDLen),
		Notes:             v.text("notes", r.Notes, MaxNotesLen),
		PerformedBy:       v.text("performed_by", r.PerformedBy, MaxPerformedByLen),
		ExpectedUpdatedAt: r.UpdatedAt,
	}
	if err := v.err(); err != nil {
		return ProcessStepInput{}, err
	}
	return in, nil
}

// ProcessStepReversalRequest is the body of POST /api/v1/samples/{sample_id}/process-step-reversals.
type ProcessStepReversalRequest struct {
	State     string    `json:"state"`
	Reason    string    `json:"reason"`
	UpdatedAt time.Time `json:"updated_at"`
}

// ProcessStepReversalInput is a validated take-back command. State is the latest step the caller saw.
type ProcessStepReversalInput struct {
	State             string
	Reason            string
	ExpectedUpdatedAt time.Time
}

// checkReverse verifies want is still the latest step and that it is not registered.
func checkReverse(latest, want string) error {
	if latest != want {
		return ErrProcessOutOfOrder
	}
	if latest == registeredState {
		return ErrProcessAtStart
	}
	return nil
}

// Normalize validates a take-back request.
func (r ProcessStepReversalRequest) Normalize() (ProcessStepReversalInput, error) {
	v := &validator{}
	state := strings.ToLower(v.required("state", r.State, MaxLabelLen))
	if state != "" && !KnownProcessState(state) {
		v.add("state", "INVALID_ENUM", "invalid state %q", state)
	}
	in := ProcessStepReversalInput{
		State:             state,
		Reason:            v.required("reason", r.Reason, MaxNotesLen),
		ExpectedUpdatedAt: r.UpdatedAt,
	}
	if err := v.err(); err != nil {
		return ProcessStepReversalInput{}, err
	}
	return in, nil
}
