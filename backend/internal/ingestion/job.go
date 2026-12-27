package ingestion

import (
	"cmp"
	"context"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"strings"
	"time"

	"github.com/agriscan-pro/agriscan/backend/internal/audit"
	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
)

const (
	defaultJobPage   = 20
	maxJobPage       = 100
	maxFilenameRunes = 255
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
	CreatedAt       time.Time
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
	// JobRole returns the job account's current active role before a batch is written.
	JobRole(ctx context.Context, id int64) (rbac.Role, error)
	// SaveProgress records how far the job is and returns the account's role now, empty when it is disabled or gone.
	SaveProgress(ctx context.Context, id int64, counts JobCounts) (rbac.Role, error)
	// FinishJob ends the job and drops the file.
	FinishJob(ctx context.Context, id int64, outcome JobOutcome) error
}

// JobPage is one page of the import history. NextBefore is nil on the last page.
type JobPage struct {
	Items      []Job  `json:"items"`
	NextBefore *int64 `json:"next_before"`
}

// Start checks the confirmation proof (for create) or the whole file (for update), then queues it for the worker.
func (s *Service) Start(ctx context.Context, actor rbac.Identity, authenticated bool, req CommitRequest) (Job, error) {
	if _, err := s.requireModeScope(actor, authenticated, req.Mode); err != nil {
		return Job{}, err
	}
	if req.Mode == ModeCreate && req.DuplicatePolicy != PolicySkip && req.DuplicatePolicy != PolicyOverwrite {
		return Job{}, fmt.Errorf("%w: duplicate_policy must be skip or overwrite", ErrValidation)
	}
	upload, err := loadImportFile(req.Filename, req.File, req.Mode, s.maxFileBytes)
	if err != nil {
		return Job{}, err
	}
	in := NewJob{
		UserID: actor.UserID, Filename: jobFilename(req.Filename), FileSHA256: hex.EncodeToString(upload.sha256[:]),
		Mode: req.Mode, File: upload.data,
	}
	// Everything that refuses a file as a whole is found here, while the person is still waiting for the answer.
	if req.Mode == ModeCreate { // by the preview, which read these very bytes
		var claims previewClaims
		claims, err = verifyPreviewToken(s.signer, req.PreviewToken, actor.UserID, ModeCreate, upload, time.Now())
		if err != nil {
			return Job{}, err
		}
		var confirmed []string
		if confirmed, err = parseConfirmedIDs(req.ConfirmedDuplicateIDs, claims.Rows); err != nil {
			return Job{}, err
		}
		in.TotalRows, in.DuplicatePolicy, in.ConfirmedIDs = claims.Rows, req.DuplicatePolicy, normalizeIDSet(confirmed)
		var existing map[string]ExistingSample
		if len(in.ConfirmedIDs) > 0 {
			if existing, err = s.store.FindExistingBySampleIDs(ctx, in.ConfirmedIDs); err != nil {
				return Job{}, err
			}
		}
		if !claims.matchesDuplicates(in.ConfirmedIDs, existing) {
			return Job{}, ErrPreviewInvalid
		}
	} else {
		in.TotalRows, _, err = s.scanValidated(ctx, upload, req.Mode, func(ParsedRow, *FailedRow) error { return nil })
		if err != nil {
			return Job{}, err
		}
	}
	job, err := s.store.CreateJob(ctx, in)
	if err != nil {
		return Job{}, err
	}
	select {
	case s.wake <- struct{}{}:
	default: // the worker already has a reason to look
	}
	return job, nil
}

// parseConfirmedIDs reads a JSON array of sample IDs and stops at the first one over limit: a preview finds at most one duplicate per row.
func parseConfirmedIDs(raw string, limit int) ([]string, error) {
	if strings.TrimSpace(raw) == "" {
		return nil, nil
	}
	errShape := fmt.Errorf("%w: confirmed_duplicate_ids must be a JSON string array", ErrValidation)
	dec := json.NewDecoder(strings.NewReader(raw))
	if start, err := dec.Token(); err != nil || start != json.Delim('[') {
		return nil, errShape
	}
	var ids []string
	for dec.More() {
		if len(ids) == limit {
			return nil, ErrPreviewInvalid
		}
		token, _ := dec.Token()
		id, isText := token.(string)
		if !isText {
			return nil, errShape
		}
		if !validCellText(id) {
			return nil, ErrPreviewInvalid
		}
		ids = append(ids, id)
	}
	if _, err := dec.Token(); err != nil {
		return nil, errShape
	}
	if _, err := dec.Token(); !errors.Is(err, io.EOF) { // something after the array
		return nil, errShape
	}
	return ids, nil
}

// jobFilename makes the uploaded name storable. A long name keeps its end, where the extension is.
func jobFilename(name string) string {
	runes := []rune(strings.ReplaceAll(strings.ToValidUTF8(strings.TrimSpace(name), "\uFFFD"), "\x00", ""))
	return string(runes[max(0, len(runes)-maxFilenameRunes):])
}

// Jobs returns a page of the import history in the account's import-results scope.
func (s *Service) Jobs(ctx context.Context, actor rbac.Identity, authenticated bool, before int64, limit int) (JobPage, error) {
	scope, err := s.requireModeScope(actor, authenticated, ModeUpdate)
	if err != nil {
		return JobPage{}, err
	}
	if limit > maxJobPage {
		return JobPage{}, fmt.Errorf("%w: limit must be at most %d", ErrValidation, maxJobPage)
	}
	limit = cmp.Or(limit, defaultJobPage)
	jobs, err := s.store.ListJobs(ctx, scope, before, limit+1)
	if err != nil {
		return JobPage{}, err
	}
	page := JobPage{Items: jobs}
	if len(jobs) > limit {
		page.Items = jobs[:limit]
		page.NextBefore = &page.Items[limit-1].ID
	}
	return page, nil
}

// Job returns one job with its packed report, in the same scope as Jobs.
func (s *Service) Job(ctx context.Context, actor rbac.Identity, authenticated bool, id int64) (Job, []byte, error) {
	scope, err := s.requireModeScope(actor, authenticated, ModeUpdate)
	if err != nil {
		return Job{}, nil, err
	}
	return s.store.FindJob(ctx, scope, id)
}
