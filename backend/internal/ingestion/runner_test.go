package ingestion

import (
	"bytes"
	"compress/gzip"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"maps"
	"slices"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/jackc/pgx/v5/pgconn"

	"github.com/agriscan-pro/agriscan/backend/internal/audit"
	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
)

// errBadRow is how PostgreSQL refuses the values of a row.
var errBadRow = fmt.Errorf("insert samples: %w", &pgconn.PgError{Code: "23514", Message: "violates check constraint"})

type countingBackup struct{ n int }

func (c *countingBackup) Request() { c.n++ }

type unpacked struct {
	Unmatched []string    `json:"unmatched_sample_ids"`
	Failed    []FailedRow `json:"failed_rows"`
}

func unpack(t *testing.T, report []byte) (out unpacked) {
	t.Helper()
	gz, err := gzip.NewReader(bytes.NewReader(report))
	if err == nil {
		err = json.NewDecoder(gz).Decode(&out)
	}
	if err != nil {
		t.Fatalf("report %q: %v", report, err)
	}
	return out
}

// failures lists "row:code" of every failed row, in report order.
func (u unpacked) failures() []string {
	out := []string{}
	for _, f := range u.Failed {
		out = append(out, f.SampleID+":"+f.Code)
	}
	return out
}

func start(t *testing.T, svc *Service, actor rbac.Identity, req CommitRequest) {
	t.Helper()
	if _, err := svc.Start(t.Context(), actor, true, req); err != nil {
		t.Fatalf("Start: %v", err)
	}
}

// ended returns how job id ended, and fails when it has not.
func ended(t *testing.T, store *stubStore, id int) (JobOutcome, unpacked) {
	t.Helper()
	outcome := store.jobs[id-1].outcome
	if outcome == nil {
		t.Fatalf("job %d has not ended", id)
	}
	return *outcome, unpack(t, outcome.Report)
}

func TestJobCreatesSkipsAndReportsRows(t *testing.T) {
	t.Parallel()
	signer := testSigner(t)
	const file = "sample_id,sub_type,region,province,AFB1\nDUP,Rice,Central,Bangkok,1\nDUP-GONE,Rice,Central,Bangkok,1\n" +
		"NEW,Rice,Central,Bangkok,2\nRACE,Rice,Central,Bangkok,3\nDB-ERR,Rice,Central,Bangkok,4\nTEST-1,Rice,Central,Bangkok,5\n"
	var rows []ParsedRow
	lookups := 0
	store := &stubStore{
		findFn: func(_ context.Context, ids []string) (map[string]ExistingSample, error) {
			if !slices.Equal(ids, []string{"DUP", "DUP-GONE"}) {
				t.Errorf("looked up %v, want only the confirmed duplicates", ids)
			}
			lookups++
			if lookups == 1 { // Start checks both confirmed samples still exist; before the run one is gone.
				return map[string]ExistingSample{"DUP": {SampleID: "DUP"}, "DUP-GONE": {SampleID: "DUP-GONE"}}, nil
			}
			return map[string]ExistingSample{"DUP": {SampleID: "DUP"}}, nil
		},
		createFn: func(_ context.Context, row ParsedRow, actorID int64) error {
			rows = append(rows, row)
			switch {
			case actorID != 10:
				t.Errorf("actor = %d", actorID)
			case row.SampleID == "RACE":
				return ErrDuplicateRace
			case row.SampleID == "DB-ERR":
				return errBadRow
			}
			return nil
		},
	}
	svc := NewService(store, signer, Config{})
	start(t, svc, researcher10, createRequest(signer, 10, file, PolicySkip, "DUP", "DUP-GONE"))
	if err := svc.runPending(t.Context()); err != nil {
		t.Fatalf("runPending: %v", err)
	}
	outcome, report := ended(t, store, 1)
	if want := (JobCounts{ProcessedRows: 6, CreatedCount: 1, SkippedCount: 1, FailedCount: 4}); outcome.Counts != want || outcome.ErrorCode != "" {
		t.Errorf("outcome = %+v, want %+v", outcome, want)
	}
	want := []string{"DUP-GONE:DUPLICATE_REQUIRES_CONFIRMATION", "RACE:DUPLICATE_REQUIRES_CONFIRMATION", "DB-ERR:INTERNAL_ERROR", "TEST-1:RESERVED_SAMPLE_ID"}
	if got := report.failures(); !slices.Equal(got, want) || report.Unmatched == nil {
		t.Fatalf("failures = %v unmatched=%v, want %v in file order", got, report.Unmatched, want)
	}
	if gone, race := report.Failed[0].ImportError, report.Failed[1].ImportError; !strings.Contains(gone, "no longer exists") || !strings.Contains(race, "already exists") {
		t.Errorf("messages = %q, %q, want each to say what happened to the sample", gone, race)
	}
	if rows[0].SampleID != "NEW" || rows[0].ImportID != 1 || rows[0].RowNumber != 4 {
		t.Errorf("saved row = %+v, want it to carry the import and its row number", rows[0])
	}
}

func TestJobOverwritesInsideTheScope(t *testing.T) {
	t.Parallel()
	signer := testSigner(t)
	const file = "sample_id,sub_type,region,province,AFB1\nOK,Rice,Central,Bangkok,1\nSCOPE,Rice,Central,Bangkok,2\nGONE,Rice,Central,Bangkok,3\nERR,Rice,Central,Bangkok,4\n"
	for _, tc := range []struct {
		role rbac.Role
		want rbac.DataScope
	}{{rbac.RoleResearchAssistant, rbac.ScopeOwnSamples}, {rbac.RoleAdministrator, rbac.ScopeLabAllSamples}} {
		store := &stubStore{
			overwriteFn: func(_ context.Context, row ParsedRow, actorID int64, scope rbac.ScopeFilter) error {
				if actorID != 10 || scope != (rbac.ScopeFilter{ActorID: 10, Scope: tc.want}) {
					t.Errorf("%s: actor=%d scope=%+v", tc.role, actorID, scope)
				}
				return map[string]error{"SCOPE": ErrScopeForbidden, "GONE": ErrDuplicateRace, "ERR": errBadRow}[row.SampleID]
			},
			stubJobs: stubJobs{role: tc.role},
		}
		backup := &countingBackup{}
		svc := NewService(store, signer, Config{Backup: backup})
		start(t, svc, researcher10, createRequest(signer, 10, file, PolicyOverwrite, "OK", "SCOPE", "GONE", "ERR"))
		if err := svc.runPending(t.Context()); err != nil {
			t.Fatalf("runPending: %v", err)
		}
		outcome, report := ended(t, store, 1)
		want := []string{"SCOPE:SCOPE_FORBIDDEN", "GONE:DUPLICATE_REQUIRES_CONFIRMATION", "ERR:INTERNAL_ERROR"}
		if outcome.Counts != (JobCounts{ProcessedRows: 4, OverwrittenCount: 1, FailedCount: 3}) || !slices.Equal(report.failures(), want) || backup.n != 1 {
			t.Fatalf("%s: outcome = %+v failures = %v backups = %d, want a recovery point for the replaced row", tc.role, outcome, report.failures(), backup.n)
		}
		if got := report.Failed[1].ImportError; !strings.Contains(got, "deleted or replaced") {
			t.Errorf("message = %q, want it to say that the sample is another one now", got)
		}
		for i, field := range []string{"sample_id", "sample_id", ""} {
			if row := report.Failed[i]; row.Field != field || (field != "" && row.Value != row.SampleID) {
				t.Errorf("%s names field %q value %q, want field %q", row.Code, row.Field, row.Value, field)
			}
		}
	}
}

// The store compares each overwrite with the job's own time, so the runner hands that time along with the row.
func TestJobPassesTheJobTimeWithOverwrites(t *testing.T) {
	t.Parallel()
	signer := testSigner(t)
	const file = "sample_id,sub_type,region,province,AFB1\nDUP,Rice,Central,Bangkok,1\n"
	store := &stubStore{overwriteFn: func(context.Context, ParsedRow, int64, rbac.ScopeFilter) error { return nil }}
	svc := NewService(store, signer, Config{})
	start(t, svc, researcher10, createRequest(signer, 10, file, PolicyOverwrite, "DUP"))
	queuedAt := time.Date(2026, 3, 4, 5, 6, 7, 0, time.UTC)
	store.jobs[0].job.CreatedAt = queuedAt
	if err := svc.runPending(t.Context()); err != nil {
		t.Fatalf("runPending: %v", err)
	}
	if len(store.writes) != 1 || !store.writes[0].JobCreatedAt.Equal(queuedAt) {
		t.Fatalf("writes = %+v, want the queued job time on the overwrite", store.writes)
	}
}

func TestJobUpdatesResults(t *testing.T) {
	t.Parallel()
	store := &stubStore{stubJobs: stubJobs{role: rbac.RoleResearchAssistant}, updateFn: func(_ context.Context, row ParsedRow, actorID int64, scope rbac.ScopeFilter) error {
		if actorID != 10 || scope != (rbac.ScopeFilter{ActorID: 10, Scope: rbac.ScopeOwnSamples}) {
			t.Errorf("actor=%d scope=%+v", actorID, scope)
		}
		return map[string]error{"MISS": ErrSampleNotFound, "SCOPE": ErrScopeForbidden, "ERR": errBadRow}[row.SampleID]
	}}
	svc := NewService(store, nil, Config{})
	start(t, svc, researcher10, updateRequest("sample_id,AFB1\nOK,1\nMISS,2\nBAD,x\nSCOPE,3\nERR,4\n"))
	if err := svc.runPending(t.Context()); err != nil {
		t.Fatalf("runPending: %v", err)
	}
	outcome, report := ended(t, store, 1)
	want := []string{"BAD:INVALID_TOXIN_VALUE", "SCOPE:SCOPE_FORBIDDEN", "ERR:INTERNAL_ERROR"}
	if outcome.Counts != (JobCounts{ProcessedRows: 5, UpdatedCount: 1, UnmatchedCount: 1, FailedCount: 3}) ||
		!slices.Equal(report.Unmatched, []string{"MISS"}) || !slices.Equal(report.failures(), want) {
		t.Fatalf("outcome = %+v report = %+v", outcome, report)
	}
}

const fourRows = "sample_id,AFB1\nR2,1\nR3,2\nR4,3\nR5,4\n"

// A worker that stops leaves the job; the next one must neither repeat nor miss a row.
func TestJobResumesAfterTheSavedRows(t *testing.T) {
	t.Parallel()
	var saved []string
	stop := errors.New("process stopped")
	store := &stubStore{updateFn: func(_ context.Context, row ParsedRow, _ int64, _ rbac.ScopeFilter) error {
		saved = append(saved, row.SampleID)
		return nil
	}}
	store.errs = map[string][]error{"progress": {nil, stop}}
	backup := &countingBackup{}
	svc := NewService(store, nil, Config{Backup: backup, ProgressEvery: 1})
	start(t, svc, researcher10, updateRequest(fourRows))
	if err := svc.runPending(t.Context()); !errors.Is(err, stop) || store.jobs[0].outcome != nil {
		t.Fatalf("interrupted run: err=%v outcome=%+v, want the error and an unfinished job", err, store.jobs[0].outcome)
	}
	if !slices.Equal(saved, []string{"R2", "R3"}) || backup.n != 1 {
		t.Fatalf("saved %v, backups %d, want two rows and a recovery point for them", saved, backup.n)
	}

	store.written = map[int]audit.Action{2: audit.ImportResults, 3: audit.ImportResults}
	if err := svc.runPending(t.Context()); err != nil {
		t.Fatalf("second run: %v", err)
	}
	outcome, _ := ended(t, store, 1)
	if !slices.Equal(saved, []string{"R2", "R3", "R4", "R5"}) || outcome.Counts != (JobCounts{ProcessedRows: 4, UpdatedCount: 4}) {
		t.Fatalf("saved %v outcome %+v, want every row once and all four counted", saved, outcome)
	}
}

func TestJobCountsSavedRowsByWhatWasDone(t *testing.T) {
	t.Parallel()
	signer := testSigner(t)
	const file = "sample_id,sub_type,region,province\nA,Rice,Central,Bangkok\nB,Rice,Central,Bangkok\n"
	store := &stubStore{}
	backup := &countingBackup{}
	svc := NewService(store, signer, Config{Backup: backup})
	start(t, svc, researcher10, createRequest(signer, 10, file, PolicyOverwrite, "B"))
	store.jobs[0].started = true
	store.written = map[int]audit.Action{2: audit.ImportCreate, 3: audit.ImportOverwrite}
	if err := svc.runPending(t.Context()); err != nil {
		t.Fatalf("runPending: %v", err)
	}
	outcome, _ := ended(t, store, 1)
	if outcome.Counts != (JobCounts{ProcessedRows: 2, CreatedCount: 1, OverwrittenCount: 1}) || backup.n != 0 {
		t.Fatalf("outcome = %+v backups = %d, want both rows counted and no new backup", outcome, backup.n)
	}
}

func TestJobFollowsTheAccountsRole(t *testing.T) {
	t.Parallel()
	run := func(t *testing.T, before, after rbac.Role, written map[int]audit.Action) (JobOutcome, []rbac.DataScope) {
		t.Helper()
		var scopes []rbac.DataScope
		store := &stubStore{stubJobs: stubJobs{role: before, written: written}}
		store.updateFn = func(_ context.Context, _ ParsedRow, _ int64, scope rbac.ScopeFilter) error {
			scopes = append(scopes, scope.Scope)
			if len(scopes) == 2 {
				store.role = after
			}
			return nil
		}
		svc := NewService(store, nil, Config{ChunkRows: 2, ProgressEvery: time.Hour})
		start(t, svc, researcher10, updateRequest(fourRows))
		store.jobs[0].started = written != nil
		if err := svc.runPending(t.Context()); err != nil {
			t.Fatalf("runPending: %v", err)
		}
		outcome, _ := ended(t, store, 1)
		return outcome, scopes
	}

	outcome, scopes := run(t, rbac.RoleAdministrator, rbac.RoleResearchAssistant, nil)
	lab, own := rbac.ScopeLabAllSamples, rbac.ScopeOwnSamples
	if outcome.ErrorCode != "" || !slices.Equal(scopes, []rbac.DataScope{lab, lab, own, own}) {
		t.Errorf("role lowered while running: outcome=%+v scopes=%v", outcome, scopes)
	}
	outcome, scopes = run(t, rbac.RoleResearcher, "gone", nil)
	if outcome.ErrorCode != "INSUFFICIENT_PERMISSION" || outcome.Counts != (JobCounts{ProcessedRows: 2, UpdatedCount: 2}) || len(scopes) != 2 {
		t.Errorf("account disabled while running: outcome=%+v rows=%d, want it to stop and keep the count", outcome, len(scopes))
	}
	outcome, scopes = run(t, rbac.RoleResearcher, rbac.RoleUser, nil)
	if outcome.ErrorCode != "INSUFFICIENT_PERMISSION" || outcome.Counts != (JobCounts{ProcessedRows: 2, UpdatedCount: 2}) || !slices.Equal(scopes, []rbac.DataScope{lab, lab}) {
		t.Errorf("account lost import permission while running: outcome=%+v scopes=%v", outcome, scopes)
	}
	outcome, scopes = run(t, rbac.RoleUser, rbac.RoleUser, nil)
	if outcome.ErrorCode != "INSUFFICIENT_PERMISSION" || outcome.Counts != (JobCounts{}) || len(scopes) != 0 {
		t.Errorf("account lost import permission while waiting: outcome=%+v scopes=%v", outcome, scopes)
	}
	outcome, scopes = run(t, "gone", "gone", nil)
	if outcome.ErrorCode != "INSUFFICIENT_PERMISSION" || outcome.Counts != (JobCounts{}) || len(scopes) != 0 {
		t.Errorf("account disabled while waiting: outcome=%+v rows=%d, want nothing saved", outcome, len(scopes))
	}
	outcome, scopes = run(t, "gone", "gone", map[int]audit.Action{2: audit.ImportResults})
	if outcome.ErrorCode != "INSUFFICIENT_PERMISSION" || outcome.Counts != (JobCounts{ProcessedRows: 1, UpdatedCount: 1}) || len(scopes) != 0 {
		t.Errorf("account disabled during a restart: outcome=%+v, want the row saved earlier to be counted", outcome)
	}
}

func TestJobRetriesWhenItCannotReadTheCurrentRole(t *testing.T) {
	t.Parallel()
	down := errors.New("role lookup failed")
	store := &stubStore{
		stubJobs: stubJobs{errs: map[string][]error{"role": {down}}},
		updateFn: func(context.Context, ParsedRow, int64, rbac.ScopeFilter) error { return nil },
	}
	svc := NewService(store, nil, Config{ChunkRows: 2})
	start(t, svc, researcher10, updateRequest(fourRows))
	if err := svc.runPending(t.Context()); !errors.Is(err, down) || len(store.writes) != 0 || store.jobs[0].outcome != nil {
		t.Fatalf("role lookup failure: err=%v writes=%v outcome=%+v", err, store.writes, store.jobs[0].outcome)
	}
	if err := svc.runPending(t.Context()); err != nil {
		t.Fatalf("retry after role lookup: %v", err)
	}
	outcome, _ := ended(t, store, 1)
	if outcome.Counts != (JobCounts{ProcessedRows: 4, UpdatedCount: 4}) {
		t.Fatalf("retry counts = %+v", outcome.Counts)
	}
}

func TestJobSavesRowsTogether(t *testing.T) {
	t.Parallel()
	file := func(n int) string {
		var b strings.Builder
		b.WriteString("sample_id,AFB1\n")
		for i := range n {
			fmt.Fprintf(&b, "S%d,1\n", i+1)
		}
		return b.String()
	}
	failing := map[string]bool{}
	for _, tc := range []struct {
		name     string
		cfg      Config
		file     string
		failing  string
		want     [][]string // the rows of every committed transaction
		wantSize []int
	}{
		{name: "chunks and the rest", cfg: Config{ChunkRows: 2}, file: file(5), want: [][]string{{"S1", "S2"}, {"S3", "S4"}, {"S5"}}},
		{name: "exactly one chunk", cfg: Config{ChunkRows: 2}, file: file(2), want: [][]string{{"S1", "S2"}}},
		{name: "a row that breaks its chunk is reported alone", cfg: Config{ChunkRows: 3}, file: file(4), failing: "S2", want: [][]string{{"S1"}, {"S3"}, {"S4"}}},
		{name: "saved before the progress is", cfg: Config{ProgressEvery: 1}, file: file(3), want: [][]string{{"S1"}, {"S2"}, {"S3"}}},
		{name: "fifty by default", file: file(120), wantSize: []int{50, 50, 20}},
	} {
		clear(failing)
		failing[tc.failing] = true
		store := &stubStore{updateFn: func(_ context.Context, row ParsedRow, _ int64, _ rbac.ScopeFilter) error {
			if failing[row.SampleID] {
				return errBadRow
			}
			return nil
		}}
		svc := NewService(store, nil, tc.cfg)
		start(t, svc, researcher10, updateRequest(tc.file))
		if err := svc.runPending(t.Context()); err != nil {
			t.Fatalf("%s: %v", tc.name, err)
		}
		if tc.want != nil && !slices.EqualFunc(store.saved, tc.want, slices.Equal) {
			t.Errorf("%s: saved %v, want %v", tc.name, store.saved, tc.want)
		}
		for i, size := range tc.wantSize {
			if len(store.saved) != len(tc.wantSize) || len(store.saved[i]) != size {
				t.Fatalf("%s: %d transactions, want sizes %v", tc.name, len(store.saved), tc.wantSize)
			}
		}
		outcome, report := ended(t, store, 1)
		rows := strings.Count(tc.file, "\n") - 1
		wantFailed := len(report.Failed)
		if tc.failing != "" {
			wantFailed = 1
		}
		if outcome.Counts != (JobCounts{ProcessedRows: rows, UpdatedCount: rows - wantFailed, FailedCount: wantFailed}) || len(report.Failed) != wantFailed {
			t.Errorf("%s: outcome = %+v", tc.name, outcome)
		}
	}
}

func TestJobProgressIsSavedAtIntervals(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		store := &stubStore{updateFn: func(context.Context, ParsedRow, int64, rbac.ScopeFilter) error {
			time.Sleep(400 * time.Millisecond)
			return nil
		}}
		svc := NewService(store, nil, Config{ChunkRows: 1})
		start(t, svc, researcher10, updateRequest(fourRows))
		if err := svc.runPending(t.Context()); err != nil {
			t.Fatalf("runPending: %v", err)
		}
		if want := []JobCounts{{ProcessedRows: 3, UpdatedCount: 3}}; !slices.Equal(store.progress, want) {
			t.Fatalf("progress = %+v, want one save per second: %+v", store.progress, want)
		}
	})
}

func TestJobThatCannotGoOnDoesNotBlockTheNext(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		name string
		file string // replaces the queued file
		want JobOutcome
	}{
		{"panic while saving", "", JobOutcome{ErrorCode: "INTERNAL_ERROR"}},
		{"file no longer readable", "sample_id,AFB1\nR2,1\nR3,\"", JobOutcome{ErrorCode: "INVALID_FILE_FORMAT", Counts: JobCounts{ProcessedRows: 1, UpdatedCount: 1}}},
	} {
		panics := tc.file == ""
		store := &stubStore{updateFn: func(context.Context, ParsedRow, int64, rbac.ScopeFilter) error {
			if panics {
				panics = false
				panic("bug")
			}
			return nil
		}}
		svc := NewService(store, nil, Config{})
		start(t, svc, researcher10, updateRequest("sample_id,AFB1\nR2,1\n"))
		if tc.file != "" {
			store.jobs[0].File = []byte(tc.file)
		}
		start(t, svc, rbac.Identity{UserID: 11, Role: rbac.RoleResearcher}, updateRequest("sample_id,AFB1\nR2,1\n"))
		if err := svc.runPending(t.Context()); err != nil {
			t.Fatalf("%s: %v", tc.name, err)
		}
		bad, _ := ended(t, store, 1)
		good, _ := ended(t, store, 2)
		if bad.ErrorCode != tc.want.ErrorCode || bad.Counts != tc.want.Counts || good.ErrorCode != "" || good.Counts.UpdatedCount != 1 {
			t.Errorf("%s: first=%+v second=%+v, want %+v and then a normal run", tc.name, bad, good, tc.want)
		}
	}
}

func TestJobStaysForLaterWhenTheDatabaseFails(t *testing.T) {
	t.Parallel()
	down := errors.New("db down")
	signer := testSigner(t)
	const file = "sample_id,sub_type,region,province\nDUP,Rice,Central,Bangkok\n"
	for _, method := range []string{"claim", "written", "find duplicates", "finish"} {
		lookups := 0
		store := &stubStore{findFn: func(context.Context, []string) (map[string]ExistingSample, error) {
			if lookups++; method == "find duplicates" && lookups == 2 {
				return nil, down
			}
			return map[string]ExistingSample{"DUP": {}}, nil
		}}
		store.errs = map[string][]error{method: {down}}
		svc := NewService(store, signer, Config{})
		start(t, svc, researcher10, createRequest(signer, 10, file, PolicySkip, "DUP"))
		store.jobs[0].started = method == "written"
		if err := svc.runPending(t.Context()); !errors.Is(err, down) || store.jobs[0].outcome != nil {
			t.Errorf("%s: err=%v outcome=%+v, want the error and an unfinished job", method, err, store.jobs[0].outcome)
		}
		if err := svc.runPending(t.Context()); err != nil {
			t.Errorf("%s: second run: %v", method, err)
		}
		if outcome, _ := ended(t, store, 1); outcome.Counts != (JobCounts{ProcessedRows: 1, SkippedCount: 1}) {
			t.Errorf("%s: outcome = %+v", method, outcome)
		}
	}
}

func TestJobRequestsBackupOnlyForNewRows(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		name string
		file string
		err  error
		want int
	}{
		{"a saved row", "sample_id,AFB1\nR2,1\n", nil, 1},
		{"every row refused", "sample_id,AFB1\nR2,bad\n", nil, 0},
		{"nothing could be saved", "sample_id,AFB1\nR2,1\n", errBadRow, 0},
	} {
		backup := &countingBackup{}
		store := &stubStore{updateFn: func(context.Context, ParsedRow, int64, rbac.ScopeFilter) error { return tc.err }}
		svc := NewService(store, nil, Config{Backup: backup})
		start(t, svc, researcher10, updateRequest(tc.file))
		if err := svc.runPending(t.Context()); err != nil || backup.n != tc.want {
			t.Errorf("%s: err=%v backups=%d, want %d", tc.name, err, backup.n, tc.want)
		}
	}
}

// Rows that failed with the database are not failed rows: the job waits, and the next attempt saves them.
func TestJobKeepsItsRowsWhenTheDatabaseIsInTrouble(t *testing.T) {
	t.Parallel()
	restart := &pgconn.PgError{Code: "57P01", Message: "terminating connection due to administrator command"}
	for _, tc := range []struct {
		name        string
		trouble     []error // what the first tries of R3 end with
		wantTried   []string
		wantSaved   [][]string
		wantBackups int
	}{
		// The chunk may have been saved although the answer was lost, so its rows are not offered again before the log is read.
		{"while saving a chunk", []error{errors.New("unexpected EOF")}, []string{"R2", "R3"}, nil, 0},
		{"while saving its rows alone", []error{errBadRow, restart}, []string{"R2", "R3", "R2", "R3"}, [][]string{{"R2"}}, 1},
	} {
		store := &stubStore{}
		store.updateFn = func(_ context.Context, row ParsedRow, _ int64, _ rbac.ScopeFilter) error {
			if row.SampleID != "R3" || len(tc.trouble) == 0 {
				return nil
			}
			err := tc.trouble[0]
			tc.trouble = tc.trouble[1:]
			return err
		}
		tried := func() (ids []string) {
			for _, w := range store.writes {
				ids = append(ids, w.Row.SampleID)
			}
			return ids
		}
		backup := &countingBackup{}
		svc := NewService(store, nil, Config{Backup: backup})
		start(t, svc, researcher10, updateRequest(fourRows))
		last := tc.trouble[len(tc.trouble)-1]
		if err := svc.runPending(t.Context()); !errors.Is(err, last) || store.jobs[0].outcome != nil {
			t.Fatalf("%s: err=%v outcome=%+v, want the error and an unfinished job", tc.name, err, store.jobs[0].outcome)
		}
		if !slices.Equal(tried(), tc.wantTried) || !slices.EqualFunc(store.saved, tc.wantSaved, slices.Equal) || backup.n != tc.wantBackups {
			t.Errorf("%s: tried %v saved %v backups %d, want %v, %v, %d", tc.name, tried(), store.saved, backup.n, tc.wantTried, tc.wantSaved, tc.wantBackups)
		}

		store.written = map[int]audit.Action{}
		for _, saved := range store.saved {
			store.written[slices.Index([]string{"R2", "R3", "R4", "R5"}, saved[0])+2] = audit.ImportResults
		}
		if err := svc.runPending(t.Context()); err != nil {
			t.Fatalf("%s: second run: %v", tc.name, err)
		}
		if outcome, _ := ended(t, store, 1); outcome.ErrorCode != "" || outcome.Counts != (JobCounts{ProcessedRows: 4, UpdatedCount: 4}) {
			t.Errorf("%s: outcome = %+v, want every row saved and none failed", tc.name, outcome)
		}
	}
}

func TestRunJobsWakesRetriesAndStops(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		const slow = time.Hour
		saved := map[string]time.Duration{}
		began := time.Now()
		store := &stubStore{updateFn: func(_ context.Context, row ParsedRow, _ int64, _ rbac.ScopeFilter) error {
			saved[row.SampleID] = time.Since(began)
			return nil
		}}
		svc := NewService(store, nil, Config{PollEvery: slow})
		ctx, cancel := context.WithCancel(t.Context())
		done := make(chan struct{})
		go func() { svc.RunJobs(ctx); close(done) }()
		synctest.Wait()

		start(t, svc, researcher10, updateRequest("sample_id,AFB1\nNOW,1\n"))
		synctest.Wait()
		store.mu.Lock()
		store.errs = map[string][]error{"lock": {errors.New("db down")}}
		store.mu.Unlock()
		start(t, svc, researcher10, updateRequest("sample_id,AFB1\nLATER,1\n"))
		synctest.Wait()
		time.Sleep(slow)
		synctest.Wait()
		if want := map[string]time.Duration{"NOW": 0, "LATER": slow}; !maps.Equal(saved, want) {
			t.Errorf("saved at %v, want %v: a new job at once, a failed attempt again after the interval", saved, want)
		}

		cancel()
		<-done
	})
}

// Shutting down in the middle of a file leaves the job for the next start instead of reporting the rest as failed.
func TestRunJobsLeavesTheJobOnShutdown(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		name        string
		cfg         Config
		wantBackups int
	}{
		{"while saving a full chunk", Config{ChunkRows: 2}, 1},
		{"while saving before the progress is recorded", Config{ProgressEvery: 1}, 1},
		{"while saving the last rows", Config{}, 0}, // R4 takes the whole chunk with it
	} {
		ctx, cancel := context.WithCancel(t.Context())
		var tried []string
		store := &stubStore{updateFn: func(_ context.Context, row ParsedRow, _ int64, _ rbac.ScopeFilter) error {
			tried = append(tried, row.SampleID)
			if row.SampleID == "R4" {
				cancel()
				return ctx.Err()
			}
			return nil
		}}
		backup := &countingBackup{}
		tc.cfg.Backup = backup
		svc := NewService(store, nil, tc.cfg)
		start(t, svc, researcher10, updateRequest(fourRows))
		svc.RunJobs(ctx)
		if store.jobs[0].outcome != nil || backup.n != tc.wantBackups || !slices.Equal(tried, []string{"R2", "R3", "R4"}) {
			t.Errorf("%s: outcome=%+v backups=%d tried=%v, want an unfinished job, %d backups for saved rows and no further try",
				tc.name, store.jobs[0].outcome, backup.n, tried, tc.wantBackups)
		}
	}
}

// An operator learns from the log why imports stand still; a normal shutdown says nothing.
// It is not parallel: it captures the default logger.
func TestRunJobsLogsWhatStoppedIt(t *testing.T) {
	var logs strings.Builder
	old := slog.Default()
	slog.SetDefault(slog.New(slog.NewJSONHandler(&logs, nil)))
	t.Cleanup(func() { slog.SetDefault(old) })

	ctx, cancel := context.WithCancel(t.Context())
	store := &stubStore{updateFn: func(context.Context, ParsedRow, int64, rbac.ScopeFilter) error {
		cancel()
		return ctx.Err()
	}}
	svc := NewService(store, nil, Config{})
	start(t, svc, researcher10, updateRequest("sample_id,AFB1\nR1,1\n"))
	svc.RunJobs(ctx)
	if logs.Len() != 0 {
		t.Errorf("shutdown logged %s", logs.String())
	}

	synctest.Test(t, func(t *testing.T) {
		ctx, cancel := context.WithTimeout(t.Context(), time.Second)
		defer cancel()
		store := &stubStore{errs: map[string][]error{"lock": {errors.New("db down")}}}
		NewService(store, nil, Config{PollEvery: time.Hour}).RunJobs(ctx)
	})
	if got := logs.String(); !strings.Contains(got, "import worker stopped") || !strings.Contains(got, "db down") {
		t.Errorf("log = %q, want the reason the worker stopped", got)
	}
}
