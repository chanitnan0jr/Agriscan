package ingestion

import (
	"context"
	"errors"
	"time"

	"github.com/agriscan-pro/agriscan/backend/internal/audit"
	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
)

// JobStatus is where an import job is in its life.
type JobStatus string

// The states of an import job, in order; a job ends as completed or failed.
const (
	JobQueued     JobStatus = "queued"
	JobProcessing JobStatus = "processing"
	JobCompleted  JobStatus = "completed"
	JobFailed     JobStatus = "failed"
)

var (
	// ErrImportInProgress indicates the account already has an import that has not ended.
	ErrImportInProgress = errors.New("an import of this account is still in progress")
	// ErrJobNotFound indicates no import job with that id inside the actor's scope.
	ErrJobNotFound = errors.New("import job not found")
)

// JobCounts is how far a job is and what came of the rows it has handled.
type JobCounts struct {
	ProcessedRows    int `json:"processed_rows"`
	CreatedCount     int `json:"created_count"`
	OverwrittenCount int `json:"overwritten_count"`
	UpdatedCount     int `json:"updated_count"`
	SkippedCount     int `json:"skipped_count"`
	UnmatchedCount   int `json:"unmatched_count"`
	FailedCount      int `json:"failed_count"`
}

// Job is one imported file as the API shows it.
type Job struct {
	ID              int64            `json:"id"`
	UserID          *int64           `json:"user_id"`
	UserName        *string          `json:"user_name"`
	Filename        string           `json:"filename"`
	FileSHA256      string           `json:"file_sha256"`
	Mode            Mode             `json:"mode"`
	DuplicatePolicy *DuplicatePolicy `json:"duplicate_policy"`
	Status          JobStatus        `json:"status"`
	// ErrorCode says why a failed job stopped; rows it saved before that stay saved.
	ErrorCode *string `json:"error_code"`
	TotalRows int     `json:"total_rows"`
	JobCounts
	CreatedAt  time.Time  `json:"created_at"`
	StartedAt  *time.Time `json:"started_at"`
	FinishedAt *time.Time `json:"finished_at"`
}

// NewJob is a checked and confirmed file that waits for the worker. DuplicatePolicy is empty for updates.
type NewJob struct {
	UserID          int64
	Filename        string
	FileSHA256      string
	Mode            Mode
	DuplicatePolicy DuplicatePolicy
	ConfirmedIDs    []string
	File            []byte
	TotalRows       int
}

// ClaimedJob is what the worker needs to do a job. Role is the account's role now, empty when it is disabled or gone.
type ClaimedJob struct {
	ID              int64
	UserID          int64
	Role            rbac.Role
	Filename        string
	Mode            Mode
	DuplicatePolicy DuplicatePolicy
	ConfirmedIDs    []string
	File            []byte
	// Resumed says that a worker started this job before and did not get to its end.
	Resumed bool
}

// JobOutcome ends a job: as failed when ErrorCode is set, otherwise as completed.
type JobOutcome struct {
	ErrorCode string
	Counts    JobCounts
	Report    []byte
}

// JobStore keeps import jobs.
type JobStore interface {
	// CreateJob queues a job, or returns ErrImportInProgress.
	CreateJob(ctx context.Context, in NewJob) (Job, error)
	// ListJobs returns the jobs in scope newest first, older than before unless it is zero.
	ListJobs(ctx context.Context, scope rbac.ScopeFilter, before int64, limit int) ([]Job, error)
	// FindJob returns a job in scope with its packed report, nil until the job ends, or ErrJobNotFound.
	FindJob(ctx context.Context, scope rbac.ScopeFilter, id int64) (Job, []byte, error)

	// WithJobLock runs work while no other process does, and does nothing when one is at it.
	WithJobLock(ctx context.Context, work func() error) error
	// ClaimJob starts the oldest unfinished job, or returns nil when there is none. Call it inside WithJobLock.
	ClaimJob(ctx context.Context) (*ClaimedJob, error)
	// WrittenRows returns the row numbers the job has already saved, and how.
	WrittenRows(ctx context.Context, job ClaimedJob) (map[int]audit.Action, error)
	// SaveProgress records how far the job is and returns the account's role now, empty when it is disabled or gone.
	SaveProgress(ctx context.Context, id int64, counts JobCounts) (rbac.Role, error)
	// FinishJob ends the job and drops the file.
	FinishJob(ctx context.Context, id int64, outcome JobOutcome) error
}
