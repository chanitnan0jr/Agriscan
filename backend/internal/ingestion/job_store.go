package ingestion

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/agriscan-pro/agriscan/backend/internal/audit"
	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
)

// jobColumns lists the fields of Job in order, from import_jobs j and its account u.
const jobColumns = `
	j.id, j.user_id, u.name, j.filename, j.file_sha256, j.mode, j.duplicate_policy, j.status, j.error_code, j.total_rows,
	j.processed_rows, j.created_count, j.overwritten_count, j.updated_count, j.skipped_count, j.unmatched_count, j.failed_count,
	j.created_at, j.started_at, j.finished_at`

// jobInScope limits j to what the scope in $1 (the whole lab) and $2 (the actor) may see.
const jobInScope = `($1::boolean OR j.user_id = $2)`

// roleNow is the role of the job's account at this moment, empty when it is disabled or gone.
const roleNow = `COALESCE((SELECT u.role FROM users u WHERE u.id = j.user_id AND u.is_active), '')`

// jobLockKey names the worker's lock by the table itself, so it is one per database schema.
const jobLockKey = `'import_jobs'::regclass::oid::bigint`

// CreateJob queues a job. The unique index on unfinished jobs decides whether the account may have another one.
func (s *PGStore) CreateJob(ctx context.Context, in NewJob) (Job, error) {
	const q = `
		WITH j AS (
			INSERT INTO import_jobs (user_id, filename, file_sha256, mode, duplicate_policy, confirmed_ids, file_data, total_rows)
			VALUES ($1, $2, $3, $4, NULLIF($5, ''), $6, $7, $8)
			RETURNING *
		)
		SELECT ` + jobColumns + ` FROM j LEFT JOIN users u ON u.id = j.user_id`
	rows, _ := s.pool.Query(ctx, q, in.UserID, in.Filename, in.FileSHA256, in.Mode, in.DuplicatePolicy, in.ConfirmedIDs, in.File, in.TotalRows)
	job, err := pgx.CollectExactlyOneRow(rows, pgx.RowToStructByPos[Job])
	if pgErr, ok := errors.AsType[*pgconn.PgError](err); ok && pgErr.ConstraintName == "uq_import_jobs_active_user" {
		return Job{}, ErrImportInProgress
	}
	if err != nil {
		return Job{}, fmt.Errorf("insert import job: %w", err)
	}
	return job, nil
}

// ListJobs returns one page of the import history, newest first.
func (s *PGStore) ListJobs(ctx context.Context, scope rbac.ScopeFilter, before int64, limit int) ([]Job, error) {
	const q = `
		SELECT ` + jobColumns + ` FROM import_jobs j LEFT JOIN users u ON u.id = j.user_id
		WHERE ` + jobInScope + ` AND ($3::bigint = 0 OR j.id < $3)
		ORDER BY j.id DESC LIMIT $4`
	rows, _ := s.pool.Query(ctx, q, scope.Scope == rbac.ScopeLabAllSamples, scope.ActorID, before, limit)
	jobs, err := pgx.CollectRows(rows, pgx.RowToStructByPos[Job])
	if err != nil {
		return nil, fmt.Errorf("list import jobs: %w", err)
	}
	return jobs, nil
}

// FindJob returns one job and its packed report.
func (s *PGStore) FindJob(ctx context.Context, scope rbac.ScopeFilter, id int64) (Job, []byte, error) {
	const q = `
		SELECT ` + jobColumns + `, j.report FROM import_jobs j LEFT JOIN users u ON u.id = j.user_id
		WHERE ` + jobInScope + ` AND j.id = $3`
	type record struct {
		Job
		Report []byte
	}
	rows, _ := s.pool.Query(ctx, q, scope.Scope == rbac.ScopeLabAllSamples, scope.ActorID, id)
	found, err := pgx.CollectExactlyOneRow(rows, pgx.RowToStructByPos[record])
	if errors.Is(err, pgx.ErrNoRows) {
		return Job{}, nil, ErrJobNotFound
	}
	if err != nil {
		return Job{}, nil, fmt.Errorf("find import job: %w", err)
	}
	return found.Job, found.Report, nil
}

// WithJobLock holds a session lock on one connection while work runs, so PostgreSQL frees it when the process dies.
func (s *PGStore) WithJobLock(ctx context.Context, work func() error) error {
	conn, err := s.pool.Acquire(ctx)
	if err != nil {
		return fmt.Errorf("acquire import worker connection: %w", err)
	}
	defer conn.Release()
	var locked bool
	if err := conn.QueryRow(ctx, `SELECT pg_try_advisory_lock(`+jobLockKey+`)`).Scan(&locked); err != nil {
		return fmt.Errorf("lock import jobs: %w", err)
	}
	if !locked {
		return nil
	}
	// This fails only when the connection is gone, and then so is the lock.
	defer func() { _, _ = conn.Exec(context.WithoutCancel(ctx), `SELECT pg_advisory_unlock(`+jobLockKey+`)`) }()
	return work()
}

// ClaimJob starts the oldest unfinished job. A job that is already processing was left by a worker that stopped.
func (s *PGStore) ClaimJob(ctx context.Context) (*ClaimedJob, error) {
	const q = `
		UPDATE import_jobs j SET status = 'processing', started_at = COALESCE(j.started_at, NOW())
		FROM (SELECT id, status FROM import_jobs WHERE status IN ('queued', 'processing') ORDER BY id LIMIT 1) next
		WHERE j.id = next.id
		RETURNING j.id, COALESCE(j.user_id, 0), ` + roleNow + `, j.filename, j.mode, COALESCE(j.duplicate_policy, ''),
		          j.confirmed_ids, j.file_data, j.created_at, next.status = 'processing'`
	rows, _ := s.pool.Query(ctx, q)
	job, err := pgx.CollectExactlyOneRow(rows, pgx.RowToAddrOfStructByPos[ClaimedJob])
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil //nolint:nilnil // no job to do is an answer, not an error
	}
	if err != nil {
		return nil, fmt.Errorf("claim import job: %w", err)
	}
	return job, nil
}

// WrittenRows reads the audit rows that were committed together with the samples of this job.
func (s *PGStore) WrittenRows(ctx context.Context, job ClaimedJob) (map[int]audit.Action, error) {
	const q = `
		SELECT (metadata->>'row_number')::int, action FROM audit_logs
		WHERE actor_id = $1 AND action IN ('` + string(audit.ImportCreate) + `', '` + string(audit.ImportOverwrite) + `', '` + string(audit.ImportResults) + `')
		  AND metadata->'import_id' = to_jsonb($2::bigint)`
	written := map[int]audit.Action{}
	rows, _ := s.pool.Query(ctx, q, job.UserID, job.ID)
	var number int
	var action audit.Action
	if _, err := pgx.ForEachRow(rows, []any{&number, &action}, func() error {
		written[number] = action
		return nil
	}); err != nil {
		return nil, fmt.Errorf("read written import rows: %w", err)
	}
	return written, nil
}

// JobRole reads the active role of the account that queued the job.
func (s *PGStore) JobRole(ctx context.Context, id int64) (rbac.Role, error) {
	var role rbac.Role
	err := s.pool.QueryRow(ctx, `SELECT `+roleNow+` FROM import_jobs j WHERE j.id = $1`, id).Scan(&role)
	if err != nil {
		return "", fmt.Errorf("read import job role: %w", err)
	}
	return role, nil
}

// SaveProgress records how far the job is and reads the account's role in the same statement.
func (s *PGStore) SaveProgress(ctx context.Context, id int64, c JobCounts) (rbac.Role, error) {
	const q = `
		UPDATE import_jobs j SET processed_rows = $2, created_count = $3, overwritten_count = $4, updated_count = $5,
		       skipped_count = $6, unmatched_count = $7, failed_count = $8
		WHERE j.id = $1 RETURNING ` + roleNow
	var role rbac.Role
	err := s.pool.QueryRow(ctx, q, id, c.ProcessedRows, c.CreatedCount, c.OverwrittenCount, c.UpdatedCount,
		c.SkippedCount, c.UnmatchedCount, c.FailedCount).Scan(&role)
	if err != nil {
		return "", fmt.Errorf("save import progress: %w", err)
	}
	return role, nil
}

// FinishJob ends the job, stores its report and drops the file.
func (s *PGStore) FinishJob(ctx context.Context, id int64, o JobOutcome) error {
	const q = `
		UPDATE import_jobs SET status = CASE WHEN $2 = '' THEN 'completed' ELSE 'failed' END, error_code = NULLIF($2, ''),
		       processed_rows = $3, created_count = $4, overwritten_count = $5, updated_count = $6,
		       skipped_count = $7, unmatched_count = $8, failed_count = $9,
		       report = $10, finished_at = NOW(), file_data = NULL, confirmed_ids = NULL
		WHERE id = $1`
	c := o.Counts
	if _, err := s.pool.Exec(ctx, q, id, o.ErrorCode, c.ProcessedRows, c.CreatedCount, c.OverwrittenCount, c.UpdatedCount,
		c.SkippedCount, c.UnmatchedCount, c.FailedCount, o.Report); err != nil {
		return fmt.Errorf("finish import job: %w", err)
	}
	return nil
}
