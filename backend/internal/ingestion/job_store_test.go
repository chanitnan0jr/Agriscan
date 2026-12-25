package ingestion

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/agriscan-pro/agriscan/backend/internal/audit"
	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
)

// newJobDB returns a pool on a schema of its own holding every migration, so that no other test or server sees the jobs.
func newJobDB(t *testing.T) *pgxpool.Pool {
	t.Helper()
	admin := openIngestionTestPool(t)
	ns := fmt.Sprintf("it_import_jobs_%d", time.Now().UnixNano())
	if _, err := admin.Exec(t.Context(), `CREATE SCHEMA `+ns); err != nil {
		t.Fatalf("create schema: %v", err)
	}
	t.Cleanup(func() { _, _ = admin.Exec(context.Background(), `DROP SCHEMA `+ns+` CASCADE`) })

	dsn := cmp.Or(strings.TrimSpace(os.Getenv("DATABASE_URL")), "postgres://agriscan:agriscan@127.0.0.1:5436/agriscan?sslmode=disable")
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		t.Fatalf("parse dsn: %v", err)
	}
	cfg.ConnConfig.RuntimeParams["search_path"] = ns
	pool, err := pgxpool.NewWithConfig(t.Context(), cfg)
	if err != nil {
		t.Fatalf("schema pool: %v", err)
	}
	t.Cleanup(pool.Close)
	files, err := filepath.Glob("../../db/migrations/*.sql") // sorted, so in migration order
	if err != nil || len(files) == 0 {
		t.Fatalf("migrations: %v %v", files, err)
	}
	for _, name := range files {
		raw, err := os.ReadFile(name) // #nosec G304 -- the project's own migration files
		if err != nil {
			t.Fatalf("read migration: %v", err)
		}
		up, _, _ := strings.Cut(string(raw), "-- +goose Down")
		jobExec(t, pool, up)
	}
	return pool
}

func jobExec(t *testing.T, pool *pgxpool.Pool, sql string, args ...any) {
	t.Helper()
	if _, err := pool.Exec(t.Context(), sql, args...); err != nil {
		t.Fatalf("exec %s: %v", sql, err)
	}
}

func addUser(t *testing.T, pool *pgxpool.Pool, name string, role rbac.Role) int64 {
	t.Helper()
	var id int64
	if err := pool.QueryRow(t.Context(), `INSERT INTO users (email, name, role) VALUES ($1, $2, $3) RETURNING id`,
		strings.ToLower(name)+"@lab.th", name, role).Scan(&id); err != nil {
		t.Fatalf("insert user %s: %v", name, err)
	}
	return id
}

func newJob(userID int64, name string) NewJob {
	return NewJob{
		UserID: userID, Filename: name, FileSHA256: strings.Repeat("ab", 32), Mode: ModeCreate, DuplicatePolicy: PolicySkip,
		ConfirmedIDs: []string{"LAB-1", "LAB-2"}, File: []byte("sample_id\nLAB-1\n"), TotalRows: 3,
	}
}

func mustCreateJob(t *testing.T, store *PGStore, in NewJob) Job {
	t.Helper()
	job, err := store.CreateJob(t.Context(), in)
	if err != nil {
		t.Fatalf("CreateJob %s: %v", in.Filename, err)
	}
	return job
}

func mustClaim(t *testing.T, store *PGStore) ClaimedJob {
	t.Helper()
	job, err := store.ClaimJob(t.Context())
	if err != nil || job == nil {
		t.Fatalf("ClaimJob = %+v, %v, want a job", job, err)
	}
	return *job
}

func TestPGStoreJobRunsFromQueuedToCompleted(t *testing.T) {
	t.Parallel()
	pool := newJobDB(t)
	store := NewPGStore(pool)
	ctx := t.Context()
	ann := addUser(t, pool, "Ann", rbac.RoleResearcher)
	own := rbac.ScopeFilter{ActorID: ann, Scope: rbac.ScopeOwnSamples}

	job := mustCreateJob(t, store, newJob(ann, "batch.csv"))
	if job.ID < 1 || job.UserID == nil || *job.UserID != ann || job.UserName == nil || *job.UserName != "Ann" ||
		job.Filename != "batch.csv" || job.FileSHA256 != strings.Repeat("ab", 32) || job.Mode != ModeCreate ||
		job.DuplicatePolicy == nil || *job.DuplicatePolicy != PolicySkip || job.Status != JobQueued || job.ErrorCode != nil ||
		job.TotalRows != 3 || job.JobCounts != (JobCounts{}) || job.CreatedAt.IsZero() || job.StartedAt != nil || job.FinishedAt != nil {
		t.Fatalf("queued job = %+v", job)
	}

	claimed := mustClaim(t, store)
	if claimed.ID != job.ID || claimed.UserID != ann || claimed.Role != rbac.RoleResearcher || claimed.Filename != "batch.csv" ||
		claimed.Mode != ModeCreate || claimed.DuplicatePolicy != PolicySkip || !slices.Equal(claimed.ConfirmedIDs, []string{"LAB-1", "LAB-2"}) ||
		string(claimed.File) != "sample_id\nLAB-1\n" || claimed.Resumed {
		t.Fatalf("claimed job = %+v", claimed)
	}

	role, err := store.SaveProgress(ctx, job.ID, JobCounts{ProcessedRows: 2, CreatedCount: 1, FailedCount: 1})
	if err != nil || role != rbac.RoleResearcher {
		t.Fatalf("SaveProgress = %q, %v", role, err)
	}
	running, report, err := store.FindJob(ctx, own, job.ID)
	if err != nil || running.Status != JobProcessing || running.StartedAt == nil || running.FinishedAt != nil || report != nil ||
		running.JobCounts != (JobCounts{ProcessedRows: 2, CreatedCount: 1, FailedCount: 1}) {
		t.Fatalf("running job = %+v report=%q err=%v", running, report, err)
	}

	done := JobCounts{ProcessedRows: 3, CreatedCount: 1, OverwrittenCount: 2, UpdatedCount: 3, SkippedCount: 4, UnmatchedCount: 5, FailedCount: 6}
	if err := store.FinishJob(ctx, job.ID, JobOutcome{Counts: done, Report: []byte("packed")}); err != nil {
		t.Fatalf("FinishJob: %v", err)
	}
	ended, report, err := store.FindJob(ctx, own, job.ID)
	if err != nil || ended.Status != JobCompleted || ended.ErrorCode != nil || ended.FinishedAt == nil || ended.JobCounts != done || string(report) != "packed" {
		t.Fatalf("completed job = %+v report=%q err=%v", ended, report, err)
	}
	var emptied bool
	if err := pool.QueryRow(ctx, `SELECT file_data IS NULL AND confirmed_ids IS NULL FROM import_jobs WHERE id = $1`, job.ID).Scan(&emptied); err != nil || !emptied {
		t.Fatalf("the file must be dropped when the job ends: emptied=%v err=%v", emptied, err)
	}
	if next, err := store.ClaimJob(ctx); err != nil || next != nil {
		t.Fatalf("ClaimJob after the last job = %+v, %v, want nothing", next, err)
	}
}

func TestPGStoreJobFailsWithItsReason(t *testing.T) {
	t.Parallel()
	pool := newJobDB(t)
	store := NewPGStore(pool)
	ann := addUser(t, pool, "Ann", rbac.RoleAdministrator)
	in := newJob(ann, "results.xlsx")
	in.Mode, in.DuplicatePolicy, in.ConfirmedIDs = ModeUpdate, "", nil
	job := mustCreateJob(t, store, in)
	if job.DuplicatePolicy != nil {
		t.Fatalf("an update has no duplicate policy, got %q", *job.DuplicatePolicy)
	}
	if claimed := mustClaim(t, store); claimed.DuplicatePolicy != "" || claimed.ConfirmedIDs != nil {
		t.Fatalf("claimed update = %+v", claimed)
	}
	if err := store.FinishJob(t.Context(), job.ID, JobOutcome{ErrorCode: "INSUFFICIENT_PERMISSION", Report: []byte("packed")}); err != nil {
		t.Fatalf("FinishJob: %v", err)
	}
	failed, _, err := store.FindJob(t.Context(), rbac.ScopeFilter{ActorID: ann, Scope: rbac.ScopeLabAllSamples}, job.ID)
	if err != nil || failed.Status != JobFailed || failed.ErrorCode == nil || *failed.ErrorCode != "INSUFFICIENT_PERMISSION" {
		t.Fatalf("failed job = %+v err=%v", failed, err)
	}
}

func TestPGStoreOneUnfinishedJobPerAccount(t *testing.T) {
	t.Parallel()
	pool := newJobDB(t)
	store := NewPGStore(pool)
	ctx := t.Context()
	ann, bob := addUser(t, pool, "Ann", rbac.RoleResearcher), addUser(t, pool, "Bob", rbac.RoleResearcher)

	first := mustCreateJob(t, store, newJob(ann, "one.csv"))
	if _, err := store.CreateJob(ctx, newJob(ann, "again.csv")); !errors.Is(err, ErrImportInProgress) {
		t.Fatalf("second job while queued: %v, want ErrImportInProgress", err)
	}
	mustCreateJob(t, store, newJob(bob, "bob.csv"))

	// Oldest first, and a job that was started but never finished comes back before newer ones.
	if got := mustClaim(t, store); got.ID != first.ID || got.Resumed {
		t.Fatalf("first claim = %+v", got)
	}
	if _, err := store.CreateJob(ctx, newJob(ann, "again.csv")); !errors.Is(err, ErrImportInProgress) {
		t.Fatalf("second job while processing: %v, want ErrImportInProgress", err)
	}
	if got := mustClaim(t, store); got.ID != first.ID || !got.Resumed {
		t.Fatalf("claim after a restart = %+v, want the same job as resumed", got)
	}
	if err := store.FinishJob(ctx, first.ID, JobOutcome{Report: []byte("packed")}); err != nil {
		t.Fatalf("FinishJob: %v", err)
	}
	if got := mustClaim(t, store); got.UserID != bob {
		t.Fatalf("next claim = %+v, want Bob's", got)
	}
	mustCreateJob(t, store, newJob(ann, "two.csv"))
}

func TestPGStoreJobSeesTheAccountAsItIsNow(t *testing.T) {
	t.Parallel()
	pool := newJobDB(t)
	store := NewPGStore(pool)
	ann := addUser(t, pool, "Ann", rbac.RoleAdministrator)
	job := mustCreateJob(t, store, newJob(ann, "one.csv"))

	jobExec(t, pool, `UPDATE users SET role = 'researcher' WHERE id = $1`, ann)
	if got := mustClaim(t, store); got.Role != rbac.RoleResearcher {
		t.Fatalf("role at claim = %q, want the current one", got.Role)
	}
	jobExec(t, pool, `UPDATE users SET is_active = FALSE WHERE id = $1`, ann)
	if got := mustClaim(t, store); got.Role != "" {
		t.Fatalf("role of a disabled account = %q, want none", got.Role)
	}
	if role, err := store.SaveProgress(t.Context(), job.ID, JobCounts{}); err != nil || role != "" {
		t.Fatalf("progress of a disabled account = %q, %v, want no role", role, err)
	}
	jobExec(t, pool, `DELETE FROM users WHERE id = $1`, ann)
	if got := mustClaim(t, store); got.ID != job.ID || got.UserID != 0 || got.Role != "" {
		t.Fatalf("job of a deleted account = %+v", got)
	}
}

func TestPGStoreJobHistoryFollowsTheScope(t *testing.T) {
	t.Parallel()
	pool := newJobDB(t)
	store := NewPGStore(pool)
	ctx := t.Context()
	ann, bob := addUser(t, pool, "Ann", rbac.RoleResearcher), addUser(t, pool, "Bob", rbac.RoleAdministrator)
	add := func(userID int64, name string) int64 {
		job := mustCreateJob(t, store, newJob(userID, name))
		if err := store.FinishJob(ctx, job.ID, JobOutcome{Report: []byte("packed")}); err != nil {
			t.Fatalf("FinishJob: %v", err)
		}
		return job.ID
	}
	a1, b1, a2 := add(ann, "a1.csv"), add(bob, "b1.csv"), add(ann, "a2.csv")

	own := rbac.ScopeFilter{ActorID: ann, Scope: rbac.ScopeOwnSamples}
	lab := rbac.ScopeFilter{ActorID: bob, Scope: rbac.ScopeLabAllSamples}
	for _, tc := range []struct {
		name   string
		scope  rbac.ScopeFilter
		before int64
		limit  int
		want   []int64
	}{
		{"own newest first", own, 0, 10, []int64{a2, a1}},
		{"the whole lab", lab, 0, 10, []int64{a2, b1, a1}},
		{"limit", lab, 0, 2, []int64{a2, b1}},
		{"next page", lab, b1, 10, []int64{a1}},
		{"no scope sees nothing", rbac.ScopeFilter{}, 0, 10, []int64{}},
	} {
		jobs, err := store.ListJobs(ctx, tc.scope, tc.before, tc.limit)
		if err != nil {
			t.Fatalf("%s: %v", tc.name, err)
		}
		got := make([]int64, len(jobs))
		for i, job := range jobs {
			got[i] = job.ID
		}
		if !slices.Equal(got, tc.want) {
			t.Errorf("%s: ids = %v, want %v", tc.name, got, tc.want)
		}
	}

	if _, _, err := store.FindJob(ctx, own, b1); !errors.Is(err, ErrJobNotFound) {
		t.Fatalf("someone else's job: %v, want ErrJobNotFound", err)
	}
	if job, _, err := store.FindJob(ctx, lab, a1); err != nil || job.ID != a1 {
		t.Fatalf("administrator reads any job: %+v, %v", job, err)
	}
	if _, _, err := store.FindJob(ctx, lab, a2+1000); !errors.Is(err, ErrJobNotFound) {
		t.Fatalf("missing job: %v, want ErrJobNotFound", err)
	}
}

// The audit row of a sample is what tells a restarted worker that the row is saved: they commit together.
func TestPGStoreWrittenRowsComeFromTheAuditLog(t *testing.T) {
	t.Parallel()
	pool := newJobDB(t)
	store := NewPGStore(pool)
	ctx := t.Context()
	ann := addUser(t, pool, "Ann", rbac.RoleResearcher)
	scope := rbac.ScopeFilter{ActorID: ann, Scope: rbac.ScopeOwnSamples}
	job := mustCreateJob(t, store, newJob(ann, "one.csv"))
	row := func(importID int64, number int, id string) ParsedRow {
		return ParsedRow{ImportID: importID, RowNumber: number, SampleID: id, SubType: "Rice", Region: "Central", Province: "Bangkok",
			Results: []ParsedToxin{{Code: "AFB1", Value: "0.00001"}}}
	}
	if err := store.CreateSampleRow(ctx, row(job.ID, 2, "LAB-1"), ann); err != nil {
		t.Fatalf("CreateSampleRow: %v", err)
	}
	if err := store.OverwriteSampleRow(ctx, row(job.ID, 3, "LAB-1"), ann, scope); err != nil {
		t.Fatalf("OverwriteSampleRow: %v", err)
	}
	if err := store.UpdateResultsRow(ctx, row(job.ID, 5, "LAB-1"), ann, scope); err != nil {
		t.Fatalf("UpdateResultsRow: %v", err)
	}
	if err := store.CreateSampleRow(ctx, row(job.ID+1, 4, "LAB-2"), ann); err != nil {
		t.Fatalf("row of another import: %v", err)
	}
	if err := store.CreateSampleRow(ctx, row(job.ID, 6, "LAB-1"), ann); !errors.Is(err, ErrDuplicateRace) {
		t.Fatalf("refused row: %v, want ErrDuplicateRace", err)
	}

	got, err := store.WrittenRows(ctx, ClaimedJob{ID: job.ID, UserID: ann})
	want := map[int]audit.Action{2: audit.ImportCreate, 3: audit.ImportOverwrite, 5: audit.ImportResults}
	if err != nil || !maps.Equal(got, want) {
		t.Fatalf("WrittenRows = %v, %v, want %v", got, err, want)
	}
}

func TestPGStoreJobLockLetsOneWorkerIn(t *testing.T) {
	t.Parallel()
	pool := newJobDB(t)
	store, other := NewPGStore(pool), NewPGStore(pool)
	failure := errors.New("work failed")
	ran, second := 0, 0
	err := store.WithJobLock(t.Context(), func() error {
		ran++
		if err := other.WithJobLock(t.Context(), func() error { second++; return nil }); err != nil {
			t.Fatalf("a busy lock is not an error: %v", err)
		}
		return failure
	})
	if !errors.Is(err, failure) || ran != 1 || second != 0 {
		t.Fatalf("err=%v ran=%d second=%d, want the work's own error, one run and no second worker", err, ran, second)
	}

	// The lock is given back even when the context ended while the work ran.
	ctx, cancel := context.WithCancel(t.Context())
	if err := store.WithJobLock(ctx, func() error { cancel(); return ctx.Err() }); !errors.Is(err, context.Canceled) {
		t.Fatalf("cancelled work: %v", err)
	}
	if err := other.WithJobLock(t.Context(), func() error { second++; return nil }); err != nil || second != 1 {
		t.Fatalf("lock was not given back: err=%v second=%d", err, second)
	}
}

func TestPGStoreJobErrorsAreReported(t *testing.T) {
	t.Parallel()
	pool := newJobDB(t)
	store := NewPGStore(pool)
	ann := addUser(t, pool, "Ann", rbac.RoleResearcher)
	job := mustCreateJob(t, store, newJob(ann, "one.csv"))

	if _, err := store.SaveProgress(t.Context(), job.ID+1, JobCounts{}); err == nil {
		t.Fatal("progress of a missing job must be an error")
	}
	if err := store.FinishJob(t.Context(), job.ID, JobOutcome{Counts: JobCounts{ProcessedRows: -1}, Report: []byte("x")}); err == nil || !strings.Contains(err.Error(), "finish import job") {
		t.Fatalf("a negative count: %v, want a refused update", err)
	}
	bad := newJob(ann, "bad.csv")
	bad.Mode = "other"
	if _, err := store.CreateJob(t.Context(), bad); err == nil || errors.Is(err, ErrImportInProgress) || !strings.Contains(err.Error(), "insert import job") {
		t.Fatalf("unknown mode: %v, want a plain insert error", err)
	}

	dead, cancel := context.WithCancel(t.Context())
	cancel()
	scope := rbac.ScopeFilter{Scope: rbac.ScopeLabAllSamples}
	for name, call := range map[string]func() error{
		"list":     func() error { _, err := store.ListJobs(dead, scope, 0, 1); return err },
		"find":     func() error { _, _, err := store.FindJob(dead, scope, job.ID); return err },
		"claim":    func() error { _, err := store.ClaimJob(dead); return err },
		"written":  func() error { _, err := store.WrittenRows(dead, ClaimedJob{ID: job.ID}); return err },
		"progress": func() error { _, err := store.SaveProgress(dead, job.ID, JobCounts{}); return err },
		"finish":   func() error { return store.FinishJob(dead, job.ID, JobOutcome{}) },
		"acquire":  func() error { return store.WithJobLock(dead, func() error { return nil }) },
	} {
		if err := call(); !errors.Is(err, context.Canceled) {
			t.Errorf("%s with a dead connection: %v, want context.Canceled", name, err)
		}
	}
	jobExec(t, pool, `DROP TABLE import_jobs`)
	if err := store.WithJobLock(t.Context(), func() error { t.Error("work ran without a lock"); return nil }); err == nil || !strings.Contains(err.Error(), "lock import jobs") {
		t.Fatalf("lock without the table: %v", err)
	}
}
