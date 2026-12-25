package ingestion

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"path/filepath"
	"runtime/debug"
	"slices"
	"strings"
	"time"

	"github.com/agriscan-pro/agriscan/backend/internal/audit"
	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
)

// Why a job failed, as stored in import_jobs.error_code.
const (
	jobErrPermission = "INSUFFICIENT_PERMISSION"
	jobErrFile       = "INVALID_FILE_FORMAT"
	jobErrInternal   = "INTERNAL_ERROR"
)

var errJobPanicked = errors.New("import job panicked")

// RunJobs works through the import jobs one at a time and returns when ctx ends. A job it could not end, because the
// process stopped or the database failed, is taken up again from the first row that is not saved.
func (s *Service) RunJobs(ctx context.Context) {
	for ctx.Err() == nil {
		err := s.store.WithJobLock(ctx, func() error { return s.runPending(ctx) })
		if err != nil && ctx.Err() == nil {
			slog.ErrorContext(ctx, "import worker stopped and will retry", "error", err)
		}
		select {
		case <-ctx.Done():
		case <-s.wake:
		case <-time.After(s.pollEvery):
		}
	}
}

// runPending ends every waiting job, or returns the error that stopped it.
func (s *Service) runPending(ctx context.Context) error {
	for {
		job, err := s.store.ClaimJob(ctx)
		if err != nil || job == nil {
			return err
		}
		if err := s.runJob(ctx, *job); err != nil {
			return err
		}
	}
}

func (s *Service) runJob(ctx context.Context, job ClaimedJob) error {
	run := jobRun{svc: s, job: job, result: rowResults{unmatched: []string{}}, savedAt: time.Now()}
	if job.Resumed {
		var err error
		if run.written, err = s.store.WrittenRows(ctx, job); err != nil {
			return err
		}
	}
	err := run.do(ctx)
	// Rows written before an error still need a recovery point.
	if s.backup != nil && run.result.saved() > len(run.written) {
		s.backup.Request()
	}
	var code string
	switch {
	case err == nil:
	case errors.Is(err, ErrInsufficientPermission):
		code = jobErrPermission
	case errors.Is(err, ErrInvalidFileFormat):
		code = jobErrFile
	case errors.Is(err, errJobPanicked):
		code = jobErrInternal
	default:
		return err
	}
	return s.store.FinishJob(ctx, job.ID, JobOutcome{
		ErrorCode: code, Counts: run.result.totals(), Report: packReport(run.result.unmatched, run.result.failed),
	})
}

// rowResults collects what came of the rows of one job.
type rowResults struct {
	counts    JobCounts
	unmatched []string
	failed    []FailedRow
}

func (r *rowResults) saved() int {
	return r.counts.CreatedCount + r.counts.OverwrittenCount + r.counts.UpdatedCount
}

func (r *rowResults) totals() JobCounts {
	c := r.counts
	c.UnmatchedCount, c.FailedCount = len(r.unmatched), len(r.failed)
	return c
}

func (r *rowResults) countSaved(action audit.Action) {
	switch action {
	case audit.ImportCreate:
		r.counts.CreatedCount++
	case audit.ImportOverwrite:
		r.counts.OverwrittenCount++
	default:
		r.counts.UpdatedCount++
	}
}

// jobRun is one attempt at a job.
type jobRun struct {
	svc     *Service
	job     ClaimedJob
	written map[int]audit.Action // rows an earlier attempt saved
	scope   rbac.ScopeFilter     // whose samples the job may change
	toSkip  map[string]ExistingSample
	result  rowResults
	savedAt time.Time // when the progress was last recorded
}

// do handles every row of the file. A panic ends the job rather than the process, which would restart into it.
func (r *jobRun) do(ctx context.Context) (err error) {
	defer func() {
		if p := recover(); p != nil {
			slog.ErrorContext(ctx, "import job panicked", "job_id", r.job.ID, "panic", p, "stack", string(debug.Stack()))
			err = errJobPanicked
		}
	}()
	if err := r.prepare(ctx); err != nil {
		return err
	}
	file := importFile{ext: strings.ToLower(filepath.Ext(r.job.Filename)), data: r.job.File}
	_, err = file.scan(r.job.Mode, func(row ParsedRow, failure *FailedRow) error {
		r.handle(ctx, row, failure)
		r.result.counts.ProcessedRows++
		// Checked after the row: when the process is stopping, a row that failed for that reason is not a result.
		if err := ctx.Err(); err != nil {
			return err
		}
		return r.saveProgress(ctx)
	})
	return err
}

func (r *jobRun) prepare(ctx context.Context) error {
	if err := r.authorize(); err != nil {
		for _, action := range r.written {
			r.result.countSaved(action)
		}
		r.result.counts.ProcessedRows = len(r.written)
		return err
	}
	if r.job.DuplicatePolicy != PolicySkip || len(r.job.ConfirmedIDs) == 0 {
		return nil
	}
	existing, err := r.svc.store.FindExistingBySampleIDs(ctx, r.job.ConfirmedIDs)
	if err != nil {
		return fmt.Errorf("look up confirmed duplicates: %w", err)
	}
	r.toSkip = existing
	return nil
}

// authorize derives what the job may touch from the account's role now, which can change while a job waits or runs.
func (r *jobRun) authorize() error {
	actor := rbac.Identity{UserID: r.job.UserID, Role: r.job.Role}
	if _, err := r.svc.requireModeScope(actor, true, r.job.Mode); err != nil {
		return err
	}
	// Changing an existing sample is sample:import_results in both modes; without it the zero scope refuses each row.
	scope, _ := rbac.Resolve(actor.Role, rbac.ActionSampleImportResults)
	r.scope = rbac.ScopeFilter{ActorID: actor.UserID, Scope: scope}
	return nil
}

func (r *jobRun) handle(ctx context.Context, row ParsedRow, failure *FailedRow) {
	if failure != nil {
		r.result.failed = append(r.result.failed, *failure)
		return
	}
	if action, ok := r.written[row.RowNumber]; ok {
		r.result.countSaved(action)
		return
	}
	row.ImportID = r.job.ID
	if r.job.Mode == ModeUpdate {
		r.updateRow(ctx, row)
		return
	}
	switch _, confirmed := slices.BinarySearch(r.job.ConfirmedIDs, row.SampleID); {
	case !confirmed:
		r.createRow(ctx, row)
	case r.job.DuplicatePolicy == PolicySkip:
		r.skipRow(row)
	default:
		r.overwriteRow(ctx, row)
	}
}

func (r *jobRun) createRow(ctx context.Context, row ParsedRow) {
	switch err := r.svc.store.CreateSampleRow(ctx, row, r.job.UserID); {
	case err == nil:
		r.result.counts.CreatedCount++
	case errors.Is(err, ErrDuplicateRace):
		r.fail(row, "DUPLICATE_REQUIRES_CONFIRMATION", "sample_id already exists; preview again to confirm overwrite or skip")
	default:
		r.fail(row, "INTERNAL_ERROR", "failed to save sample row")
	}
}

func (r *jobRun) skipRow(row ParsedRow) {
	if _, exists := r.toSkip[row.SampleID]; !exists {
		r.fail(row, "DUPLICATE_REQUIRES_CONFIRMATION", "confirmed sample no longer exists; preview again")
		return
	}
	r.result.counts.SkippedCount++
}

func (r *jobRun) overwriteRow(ctx context.Context, row ParsedRow) {
	switch err := r.svc.store.OverwriteSampleRow(ctx, row, r.job.UserID, r.scope); {
	case err == nil:
		r.result.counts.OverwrittenCount++
	case errors.Is(err, ErrScopeForbidden):
		r.fail(row, "SCOPE_FORBIDDEN", "sample is outside your data scope")
	case errors.Is(err, ErrDuplicateRace):
		r.fail(row, "DUPLICATE_REQUIRES_CONFIRMATION", "confirmed sample no longer exists; preview again")
	default:
		r.fail(row, "INTERNAL_ERROR", "failed to overwrite sample row")
	}
}

func (r *jobRun) updateRow(ctx context.Context, row ParsedRow) {
	switch err := r.svc.store.UpdateResultsRow(ctx, row, r.job.UserID, r.scope); {
	case err == nil:
		r.result.counts.UpdatedCount++
	case errors.Is(err, ErrSampleNotFound):
		r.result.unmatched = append(r.result.unmatched, strings.Clone(row.SampleID))
	case errors.Is(err, ErrScopeForbidden):
		r.fail(row, "SCOPE_FORBIDDEN", "sample is outside your data scope")
	default:
		r.fail(row, "INTERNAL_ERROR", "failed to update sample results")
	}
}

func (r *jobRun) fail(row ParsedRow, code, msg string) {
	appendFailure(&r.result.failed, row, code, msg)
}

// saveProgress records the counts once per interval and applies a change of the account's role.
func (r *jobRun) saveProgress(ctx context.Context) error {
	if time.Since(r.savedAt) < r.svc.progressEvery {
		return nil
	}
	role, err := r.svc.store.SaveProgress(ctx, r.job.ID, r.result.totals())
	if err != nil {
		return err
	}
	r.savedAt = time.Now()
	if role == r.job.Role {
		return nil
	}
	r.job.Role = role
	return r.authorize()
}
