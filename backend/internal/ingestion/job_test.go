package ingestion

import (
	"bytes"
	"cmp"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"runtime"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/agriscan-pro/agriscan/backend/internal/audit"
	"github.com/agriscan-pro/agriscan/backend/internal/platform"
	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
)

type stubJob struct {
	NewJob
	job     Job
	started bool
	outcome *JobOutcome
}

// stubJobs keeps jobs in memory the way import_jobs and audit_logs do.
type stubJobs struct {
	mu       sync.Mutex
	jobs     []*stubJob
	written  map[int]audit.Action
	role     rbac.Role // role of every account now; "" reads as researcher, "gone" as no account
	progress []JobCounts
	// errs makes the named method fail once per error listed.
	errs   map[string][]error
	scopes []rbac.ScopeFilter
	report []byte
}

func (s *stubJobs) fail(method string) error {
	if len(s.errs[method]) == 0 {
		return nil
	}
	err := s.errs[method][0]
	s.errs[method] = s.errs[method][1:]
	return err
}

func (s *stubJobs) roleNow() rbac.Role {
	if s.role == "gone" {
		return ""
	}
	return cmp.Or(s.role, rbac.RoleResearcher)
}

func (s *stubJobs) CreateJob(_ context.Context, in NewJob) (Job, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.fail("create"); err != nil {
		return Job{}, err
	}
	job := Job{ID: int64(len(s.jobs) + 1), UserID: &in.UserID, Filename: in.Filename, Mode: in.Mode, Status: JobQueued, TotalRows: in.TotalRows}
	s.jobs = append(s.jobs, &stubJob{NewJob: in, job: job})
	return job, nil
}

func (s *stubJobs) ListJobs(_ context.Context, scope rbac.ScopeFilter, before int64, limit int) ([]Job, error) {
	s.scopes = append(s.scopes, scope)
	out := []Job{}
	for _, j := range slices.Backward(s.jobs) {
		if (before == 0 || j.job.ID < before) && len(out) < limit {
			out = append(out, j.job)
		}
	}
	return out, s.fail("list")
}

func (s *stubJobs) FindJob(_ context.Context, scope rbac.ScopeFilter, id int64) (Job, []byte, error) {
	s.scopes = append(s.scopes, scope)
	if err := s.fail("find"); err != nil {
		return Job{}, nil, err
	}
	return s.jobs[id-1].job, s.report, nil
}

func (s *stubJobs) WithJobLock(_ context.Context, work func() error) error {
	s.mu.Lock()
	err := s.fail("lock")
	s.mu.Unlock()
	if err != nil {
		return err
	}
	return work()
}

func (s *stubJobs) ClaimJob(context.Context) (*ClaimedJob, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.fail("claim"); err != nil {
		return nil, err
	}
	for i, j := range s.jobs {
		if j.outcome != nil {
			continue
		}
		claimed := &ClaimedJob{
			ID: int64(i + 1), UserID: j.UserID, Role: s.roleNow(), Filename: j.Filename, Mode: j.Mode,
			DuplicatePolicy: j.DuplicatePolicy, ConfirmedIDs: j.ConfirmedIDs, File: j.File, CreatedAt: j.job.CreatedAt, Resumed: j.started,
		}
		j.started = true
		return claimed, nil
	}
	return nil, nil //nolint:nilnil // no job to do is an answer, not an error
}

func (s *stubJobs) WrittenRows(context.Context, ClaimedJob) (map[int]audit.Action, error) {
	return s.written, s.fail("written")
}

func (s *stubJobs) JobRole(context.Context, int64) (rbac.Role, error) {
	return s.roleNow(), s.fail("role")
}

func (s *stubJobs) SaveProgress(_ context.Context, _ int64, counts JobCounts) (rbac.Role, error) {
	s.progress = append(s.progress, counts)
	return s.roleNow(), s.fail("progress")
}

func (s *stubJobs) FinishJob(_ context.Context, id int64, outcome JobOutcome) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.fail("finish"); err != nil {
		return err
	}
	s.jobs[id-1].outcome = &outcome
	return nil
}

func testSigner(t *testing.T) *platform.HMACSigner {
	t.Helper()
	signer, err := platform.NewHMACSigner("import-job-test-preview-token-secret")
	if err != nil {
		t.Fatal(err)
	}
	return signer
}

// createRequest is a confirmed "create" import: the proof is what Preview would have issued for file and ids.
func createRequest(signer *platform.HMACSigner, userID int64, file string, policy DuplicatePolicy, ids ...string) CommitRequest {
	clean := normalizeIDSet(ids)
	dups := make([]ExistingSample, len(clean))
	for i, id := range clean {
		dups[i] = ExistingSample{SampleID: id}
	}
	return CommitRequest{
		Mode: ModeCreate, Filename: "new.csv", File: strings.NewReader(file), ConfirmedDuplicateIDs: idsJSON(ids), DuplicatePolicy: policy,
		PreviewToken: issuePreviewToken(signer, 0, userID, ModeCreate, csvFile(file), dups, previewRows(file), time.Now()),
	}
}

func idsJSON(ids []string) string {
	raw, _ := json.Marshal(append([]string{}, ids...))
	return string(raw)
}

func csvFile(data string) importFile {
	return importFile{ext: ".csv", data: []byte(data), sha256: sha256.Sum256([]byte(data))}
}

func previewRows(file string) int {
	return strings.Count(strings.TrimSuffix(file, "\n"), "\n")
}

func updateRequest(file string) CommitRequest {
	return CommitRequest{Mode: ModeUpdate, Filename: "results.csv", File: strings.NewReader(file), DuplicatePolicy: "ignored", ConfirmedDuplicateIDs: "ignored"}
}

var researcher10 = rbac.Identity{UserID: 10, Role: rbac.RoleResearcher}

func TestServiceStartQueuesACheckedFile(t *testing.T) {
	t.Parallel()
	signer := testSigner(t)
	store := &stubStore{} // a row written here would panic: starting only queues
	svc := NewService(store, signer, Config{})
	const file = "sample_id,sub_type,region,province,AFB1\nDUP,Rice,Central,Bangkok,1\nTEST-1,Rice,Central,Bangkok,2\nNEW-1,Rice,Central,Bangkok,3\n"
	job, err := svc.Start(t.Context(), researcher10, true, createRequest(signer, 10, file, PolicyOverwrite, "DUP", " DUP ", ""))
	if err != nil || job.ID != 1 || job.Status != JobQueued {
		t.Fatalf("Start = %+v, %v", job, err)
	}
	sum := sha256.Sum256([]byte(file))
	got := store.jobs[0].NewJob
	if got.UserID != 10 || got.Filename != "new.csv" || got.FileSHA256 != hex.EncodeToString(sum[:]) || got.Mode != ModeCreate ||
		got.DuplicatePolicy != PolicyOverwrite || !slices.Equal(got.ConfirmedIDs, []string{"DUP"}) || string(got.File) != file || got.TotalRows != 3 {
		t.Fatalf("queued = %+v", got)
	}

	if _, err := svc.Start(t.Context(), researcher10, true, updateRequest("sample_id,AFB1\nLAB-1,1\n")); err != nil {
		t.Fatalf("update: %v", err)
	}
	if got := store.jobs[1].NewJob; got.Mode != ModeUpdate || got.DuplicatePolicy != "" || got.ConfirmedIDs != nil || got.TotalRows != 1 {
		t.Fatalf("queued update = %+v, want no duplicate choice", got)
	}
}

func TestServiceStartUsesPreviewRowsWithoutParsingFile(t *testing.T) {
	t.Parallel()
	signer := testSigner(t)
	const file = "sample_id,sub_type,region,province,AFB1\nLAB-1,Rice,Central,Bangkok,1\n"
	store := &stubStore{}
	svc := NewService(store, signer, Config{})
	req := CommitRequest{
		Mode: ModeCreate, Filename: "new.csv", File: strings.NewReader(file), DuplicatePolicy: PolicySkip,
		PreviewToken: issuePreviewToken(signer, 0, 10, ModeCreate, csvFile(file), nil, 7, time.Now()),
	}
	job, err := svc.Start(t.Context(), researcher10, true, req)
	if err != nil || job.TotalRows != 7 || store.jobs[0].TotalRows != 7 {
		t.Fatalf("Start with token rows = %+v, %v; queued total = %d", job, err, store.jobs[0].TotalRows)
	}

	const broken = "sample_id,sub_type,region,province\nLAB-1,Rice,Central,Bangkok\nLAB-2,\""
	req = CommitRequest{
		Mode: ModeCreate, Filename: "broken.csv", File: strings.NewReader(broken), DuplicatePolicy: PolicySkip,
		PreviewToken: issuePreviewToken(signer, 0, 10, ModeCreate, csvFile(broken), nil, 1, time.Now()),
	}
	if job, err := svc.Start(t.Context(), researcher10, true, req); err != nil || job.TotalRows != 1 {
		t.Fatalf("Start did not take a signed token for a file the reader refuses: %+v, %v", job, err)
	}
}

func TestServiceStartKeepsHeaderOnlyPreviewToken(t *testing.T) {
	t.Parallel()
	signer := testSigner(t)
	for _, tc := range []struct {
		name, filename string
		data           []byte
	}{
		{name: "csv", filename: "header.csv", data: []byte("sample_id,sub_type,region,province\n")},
		{name: "xlsx", filename: "header.xlsx", data: func() []byte {
			var buf bytes.Buffer
			if err := writeTemplate(&buf, ModeCreate, FormatXLSX); err != nil {
				t.Fatal(err)
			}
			return buf.Bytes()
		}()},
	} {
		t.Run(tc.name, func(t *testing.T) {
			store := &stubStore{}
			svc := NewService(store, signer, Config{})
			prev, err := svc.Preview(t.Context(), researcher10, true, ModeCreate, tc.filename, bytes.NewReader(tc.data))
			if err != nil || prev.TotalRows != 0 || prev.PreviewToken == "" {
				t.Fatalf("header-only preview = %+v, %v", prev, err)
			}
			job, err := svc.Start(t.Context(), researcher10, true, CommitRequest{
				Mode: ModeCreate, Filename: tc.filename, File: bytes.NewReader(tc.data), DuplicatePolicy: PolicySkip, PreviewToken: prev.PreviewToken,
			})
			if err != nil || job.TotalRows != 0 || store.jobs[0].TotalRows != 0 {
				t.Fatalf("header-only Start = %+v, %v; queued total = %d", job, err, store.jobs[0].TotalRows)
			}
		})
	}
}

func TestCreateJobWhoseFileTheWorkerRefusesEndsFailed(t *testing.T) {
	t.Parallel()
	signer := testSigner(t)
	const file = "sample_id,sub_type,region,province\nOK,Rice,Central,Bangkok\nBAD,\""
	store := &stubStore{createFn: func(context.Context, ParsedRow, int64) error { return nil }}
	svc := NewService(store, signer, Config{})
	start(t, svc, researcher10, createRequest(signer, 10, file, PolicySkip))
	if err := svc.runPending(t.Context()); err != nil {
		t.Fatalf("runPending: %v", err)
	}
	outcome, _ := ended(t, store, 1)
	if outcome.ErrorCode != jobErrFile || outcome.Counts != (JobCounts{ProcessedRows: 1, CreatedCount: 1}) {
		t.Fatalf("outcome = %+v, want failed with %s after the saved row", outcome, jobErrFile)
	}
}

func TestServiceStartRefusesBeforeQueueing(t *testing.T) {
	t.Parallel()
	signer := testSigner(t)
	const file = "sample_id,sub_type,region,province,AFB1\nLAB-1,Rice,Central,Bangkok,1\n"
	valid := func() CommitRequest { return createRequest(signer, 10, file, PolicySkip) }
	with := func(change func(*CommitRequest)) CommitRequest { req := valid(); change(&req); return req }
	for _, tc := range []struct {
		name   string
		actor  rbac.Identity
		guest  bool
		req    CommitRequest
		budget int64
		queue  error
		want   error
	}{
		{name: "not signed in", guest: true, req: valid(), want: ErrUnauthenticated},
		{name: "no permission", actor: rbac.Identity{Role: rbac.RoleGuest}, req: valid(), want: ErrInsufficientPermission},
		{name: "unknown policy", actor: researcher10, req: with(func(r *CommitRequest) { r.DuplicatePolicy = "other" }), want: ErrValidation},
		{name: "not a spreadsheet", actor: researcher10, req: with(func(r *CommitRequest) { r.Filename = "a.txt" }), want: ErrInvalidFileFormat},
		{name: "syntax error in the last row", actor: researcher10, req: updateRequest("sample_id,AFB1\nLAB-1,1\nLAB-2,\""), want: ErrInvalidFileFormat},
		{name: "report could be too large", actor: researcher10, req: updateRequest("sample_id,AFB1\nLAB-1,1\nLAB-2,2\n"), budget: 500, want: ErrReportTooLarge},
		{name: "missing preview", actor: researcher10, req: with(func(r *CommitRequest) { r.PreviewToken = "" }), want: ErrPreviewInvalid},
		{name: "forged preview", actor: researcher10, req: with(func(r *CommitRequest) { r.PreviewToken = "bad" }), want: ErrPreviewInvalid},
		{name: "duplicates changed", actor: researcher10, req: with(func(r *CommitRequest) { r.ConfirmedDuplicateIDs = `["LAB-1"]` }), want: ErrPreviewInvalid},
		{name: "file kind changed", actor: researcher10, req: with(func(r *CommitRequest) { r.Filename = "new.xlsx" }), want: ErrPreviewInvalid},
		{name: "preview from before deployment", actor: researcher10, req: with(func(r *CommitRequest) {
			r.PreviewToken = legacyPreviewToken(signer, 10, ModeCreate, csvFile(file), nil, time.Now())
		}), want: ErrPreviewInvalid},
		{name: "broken file and forged preview", actor: researcher10, req: with(func(r *CommitRequest) {
			r.File = strings.NewReader("sample_id,sub_type,region,province\nLAB-1,Rice,Central,Bangkok\nLAB-2,\"")
			r.PreviewToken = "bad"
		}), want: ErrPreviewInvalid},
		{name: "another import is running", actor: researcher10, req: valid(), queue: ErrImportInProgress, want: ErrImportInProgress},
	} {
		store := &stubStore{stubJobs: stubJobs{errs: map[string][]error{"create": {tc.queue}}}}
		svc := NewService(store, signer, Config{MaxReportCost: tc.budget})
		if job, err := svc.Start(t.Context(), tc.actor, !tc.guest, tc.req); !errors.Is(err, tc.want) || job != (Job{}) || len(store.jobs) != 0 {
			t.Errorf("%s: job=%+v err=%v queued=%d, want %v and nothing queued", tc.name, job, err, len(store.jobs), tc.want)
		}
	}
}

func TestServiceStartChecksConfirmedDuplicateSamples(t *testing.T) {
	t.Parallel()
	signer := testSigner(t)
	const file = "sample_id,sub_type,region,province,AFB1\nDUP,Rice,Central,Bangkok,1\n"
	lookupErr := errors.New("lookup failed")
	for _, policy := range []DuplicatePolicy{PolicySkip, PolicyOverwrite} {
		for _, tc := range []struct {
			name     string
			reply    func() (map[string]ExistingSample, error)
			wantErr  error
			wantJobs int
		}{
			{"same sample", func() (map[string]ExistingSample, error) {
				return map[string]ExistingSample{"DUP": {ID: 41, SampleID: "DUP"}}, nil
			}, nil, 1},
			{"another sample with the ID", func() (map[string]ExistingSample, error) {
				return map[string]ExistingSample{"DUP": {ID: 42, SampleID: "DUP"}}, nil
			}, ErrPreviewInvalid, 0},
			{"confirmed sample gone", func() (map[string]ExistingSample, error) {
				return map[string]ExistingSample{}, nil
			}, ErrPreviewInvalid, 0},
			{"lookup failed", func() (map[string]ExistingSample, error) {
				return nil, lookupErr
			}, lookupErr, 0},
		} {
			t.Run(string(policy)+"/"+tc.name, func(t *testing.T) {
				t.Parallel()
				calls := 0
				reply := func() (map[string]ExistingSample, error) {
					return map[string]ExistingSample{"DUP": {ID: 41, SampleID: "DUP"}}, nil
				}
				store := &stubStore{findFn: func(_ context.Context, ids []string) (map[string]ExistingSample, error) {
					calls++
					if !slices.Equal(ids, []string{"DUP"}) {
						t.Errorf("looked up %v, want only the confirmed duplicate", ids)
					}
					return reply()
				}}
				svc := NewService(store, signer, Config{})
				prev, err := svc.Preview(t.Context(), researcher10, true, ModeCreate, "dup.csv", strings.NewReader(file))
				if err != nil || !slices.Equal(prev.DuplicateSampleIDs, []string{"DUP"}) || prev.PreviewToken == "" {
					t.Fatalf("preview = %+v, %v", prev, err)
				}
				calls = 0
				reply = tc.reply
				req := CommitRequest{
					Mode: ModeCreate, Filename: "dup.csv", File: strings.NewReader(file), DuplicatePolicy: policy,
					PreviewToken: prev.PreviewToken, ConfirmedDuplicateIDs: `["DUP"]`,
				}
				job, err := svc.Start(t.Context(), researcher10, true, req)
				if !errors.Is(err, tc.wantErr) || len(store.jobs) != tc.wantJobs || calls != 1 {
					t.Fatalf("Start = %+v, %v, jobs=%d, lookups=%d, want err=%v jobs=%d lookups=1",
						job, err, len(store.jobs), calls, tc.wantErr, tc.wantJobs)
				}
				if tc.wantErr == nil && job.ID != 1 {
					t.Fatalf("queued job = %+v", job)
				}
			})
		}
	}
}

func TestImportConfirmationRejectsNULBeforeLookup(t *testing.T) {
	t.Parallel()
	signer := testSigner(t)
	const file = "sample_id,sub_type,region,province,AFB1\nLAB-1,Rice,Central,Bangkok,1\n"
	lookups := 0
	store := &stubStore{findFn: func(context.Context, []string) (map[string]ExistingSample, error) {
		lookups++
		return nil, errors.New("database rejects NUL")
	}}
	mux := http.NewServeMux()
	NewHandler(NewService(store, signer, Config{})).Register(mux, nil)
	proof := createRequest(signer, researcher10.UserID, file, PolicySkip, "LAB-1")
	req := buildMultipartReq(t, "/api/v1/imports", proof.Filename, file, map[string]string{
		"mode": "create", "preview_token": proof.PreviewToken, "duplicate_policy": "skip",
		"confirmed_duplicate_ids": `["LAB\u00001"]`,
	})
	req = req.WithContext(rbac.WithIdentity(req.Context(), researcher10))
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if lookups != 0 || len(store.jobs) != 0 {
		t.Errorf("store lookups = %d, jobs = %d, want 0 for both", lookups, len(store.jobs))
	}
	assertIngestionProblem(t, rec, http.StatusUnprocessableEntity, "PREVIEW_INVALID")
}

func TestParseConfirmedIDs(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		raw  string
		want []string
		err  error
	}{
		{raw: ""},
		{raw: " \n"},
		{raw: "[]"},
		{raw: ` ["A", "B"] `, want: []string{"A", "B"}},
		{raw: `["A","B","C"]`, err: ErrPreviewInvalid},
		{raw: `["A","B",` + strings.Repeat(`"",`, 1000), err: ErrPreviewInvalid}, // the rest is not read
		{raw: `["A\u0000"]`, err: ErrPreviewInvalid},
		{raw: "not-json", err: ErrValidation},
		{raw: "null", err: ErrValidation},
		{raw: "[null]", err: ErrValidation},
		{raw: `["A",]`, err: ErrValidation},
		{raw: `"A"`, err: ErrValidation},
		{raw: `{"A":"B"}`, err: ErrValidation},
		{raw: `["A",1]`, err: ErrValidation},
		{raw: `["A"`, err: ErrValidation},
		{raw: `["A"}`, err: ErrValidation},
		{raw: `["A"] "B"`, err: ErrValidation},
	} {
		got, err := parseConfirmedIDs(tc.raw, 2)
		if !errors.Is(err, tc.err) || !slices.Equal(got, tc.want) {
			t.Errorf("parseConfirmedIDs(%.40q) = %q, %v, want %q, %v", tc.raw, got, err, tc.want, tc.err)
		}
	}
}

func TestServiceStartReadsNoMoreConfirmedIDsThanRows(t *testing.T) {
	signer := testSigner(t)
	const file = "sample_id,sub_type,region,province,AFB1\nLAB-1,Rice,Central,Bangkok,1\n"
	many := "[" + strings.Repeat(`"",`, 1<<20) + `""]`
	proven := func() CommitRequest { return createRequest(signer, researcher10.UserID, file, PolicySkip) }
	forged := proven()
	forged.PreviewToken = "bad"
	update := updateRequest("sample_id,AFB1\nLAB-1,1\n")
	noPermission := rbac.Identity{UserID: 10, Role: rbac.RoleUser}
	for _, tc := range []struct {
		name  string
		actor rbac.Identity
		req   CommitRequest
		want  error
	}{
		{"with a valid preview", researcher10, proven(), ErrPreviewInvalid},
		{"with a forged preview", researcher10, forged, ErrPreviewInvalid},
		{"without permission", noPermission, proven(), ErrInsufficientPermission},
		{"in update mode, which has no use for them", researcher10, update, nil},
	} {
		tc.req.ConfirmedDuplicateIDs = many
		svc := NewService(&stubStore{}, signer, Config{})
		var before, after runtime.MemStats
		runtime.ReadMemStats(&before)
		_, err := svc.Start(t.Context(), tc.actor, true, tc.req)
		runtime.ReadMemStats(&after)
		if !errors.Is(err, tc.want) {
			t.Errorf("%s: err = %v, want %v", tc.name, err, tc.want)
		}
		if used := after.TotalAlloc - before.TotalAlloc; used > 2<<20 { // all of them take more than 16 MiB
			t.Errorf("%s: %d bytes allocated for a list that is refused or not needed", tc.name, used)
		}
	}
}

func TestServiceStartWithoutDuplicatesDoesNotQuery(t *testing.T) {
	t.Parallel()
	signer := testSigner(t)
	const file = "sample_id,sub_type,region,province,AFB1\nNEW,Rice,Central,Bangkok,1\n"
	for _, policy := range []DuplicatePolicy{PolicySkip, PolicyOverwrite} {
		t.Run(string(policy), func(t *testing.T) {
			t.Parallel()
			lookups := 0
			store := &stubStore{findFn: func(context.Context, []string) (map[string]ExistingSample, error) {
				lookups++
				return map[string]ExistingSample{}, nil
			}}
			svc := NewService(store, signer, Config{})
			prev, err := svc.Preview(t.Context(), researcher10, true, ModeCreate, "new.csv", strings.NewReader(file))
			if err != nil || len(prev.DuplicateSampleIDs) != 0 || prev.PreviewToken == "" {
				t.Fatalf("preview = %+v, %v", prev, err)
			}
			lookups = 0
			job, err := svc.Start(t.Context(), researcher10, true, CommitRequest{
				Mode: ModeCreate, Filename: "new.csv", File: strings.NewReader(file), DuplicatePolicy: policy,
				PreviewToken: prev.PreviewToken, ConfirmedDuplicateIDs: `[" "]`,
			})
			if err != nil || job.ID != 1 || lookups != 0 {
				t.Fatalf("Start = %+v, %v, lookups=%d, want a job without a lookup", job, err, lookups)
			}
		})
	}
}

func TestServiceStartAcceptsAConfirmedDuplicateForEveryRow(t *testing.T) {
	t.Parallel()
	signer := testSigner(t)
	const file = "sample_id,sub_type,region,province,AFB1\nDUP-1,Rice,Central,Bangkok,1\nDUP-2,Rice,Central,Bangkok,2\n"
	store := &stubStore{findFn: func(_ context.Context, ids []string) (map[string]ExistingSample, error) {
		if !slices.Equal(ids, []string{"DUP-1", "DUP-2"}) {
			t.Errorf("looked up %v, want both confirmed duplicates", ids)
		}
		return map[string]ExistingSample{
			"DUP-1": {ID: 41, SampleID: "DUP-1"},
			"DUP-2": {ID: 42, SampleID: "DUP-2"},
		}, nil
	}}
	svc := NewService(store, signer, Config{})
	prev, err := svc.Preview(t.Context(), researcher10, true, ModeCreate, "dups.csv", strings.NewReader(file))
	if err != nil || !slices.Equal(prev.DuplicateSampleIDs, []string{"DUP-1", "DUP-2"}) || prev.PreviewToken == "" {
		t.Fatalf("preview = %+v, %v", prev, err)
	}
	job, err := svc.Start(t.Context(), researcher10, true, CommitRequest{
		Mode: ModeCreate, Filename: "dups.csv", File: strings.NewReader(file), DuplicatePolicy: PolicySkip,
		PreviewToken: prev.PreviewToken, ConfirmedDuplicateIDs: `["DUP-1", "DUP-2"]`,
	})
	if err != nil || job.ID != 1 || job.TotalRows != 2 || len(store.jobs) != 1 {
		t.Fatalf("Start = %+v, %v, jobs=%d, want the at-limit confirmation accepted", job, err, len(store.jobs))
	}
}

func TestServiceStartChecksTokenBeforeLookingUpDuplicates(t *testing.T) {
	t.Parallel()
	signer := testSigner(t)
	const file = "sample_id,sub_type,region,province,AFB1\nDUP,Rice,Central,Bangkok,1\n"
	upload := csvFile(file)
	now := time.Now()
	tamper := func(tok string) string {
		last := byte('A')
		if tok[len(tok)-1] == 'A' {
			last = 'B'
		}
		return tok[:len(tok)-1] + string(last)
	}
	for _, tc := range []struct {
		name  string
		actor rbac.Identity
		req   CommitRequest
	}{
		{"wrong user", rbac.Identity{UserID: 11, Role: rbac.RoleResearcher}, CommitRequest{
			Mode: ModeCreate, Filename: "dup.csv", File: strings.NewReader(file), DuplicatePolicy: PolicySkip,
			PreviewToken: issuePreviewToken(signer, 0, 10, ModeCreate, upload, nil, 1, now), ConfirmedDuplicateIDs: `["DUP"]`,
		}},
		{"wrong mode", researcher10, CommitRequest{
			Mode: ModeCreate, Filename: "dup.csv", File: strings.NewReader(file), DuplicatePolicy: PolicySkip,
			PreviewToken: issuePreviewToken(signer, 0, 10, ModeUpdate, upload, nil, 1, now), ConfirmedDuplicateIDs: `["DUP"]`,
		}},
		{"wrong file", researcher10, CommitRequest{
			Mode: ModeCreate, Filename: "dup.csv", File: strings.NewReader(file + "SECOND,Rice,Central,Bangkok,2\n"), DuplicatePolicy: PolicySkip,
			PreviewToken: issuePreviewToken(signer, 0, 10, ModeCreate, upload, nil, 1, now), ConfirmedDuplicateIDs: `["DUP"]`,
		}},
		{"same bytes as another kind of file", researcher10, CommitRequest{
			Mode: ModeCreate, Filename: "dup.csv", File: strings.NewReader(file), DuplicatePolicy: PolicySkip,
			PreviewToken: issuePreviewToken(signer, 0, 10, ModeCreate, importFile{ext: ".xlsx", sha256: upload.sha256}, nil, 1, now), ConfirmedDuplicateIDs: `["DUP"]`,
		}},
		{"expired", researcher10, CommitRequest{
			Mode: ModeCreate, Filename: "dup.csv", File: strings.NewReader(file), DuplicatePolicy: PolicySkip,
			PreviewToken: issuePreviewToken(signer, 0, 10, ModeCreate, upload, nil, 1, now.Add(-defaultPreviewTTL-time.Minute)), ConfirmedDuplicateIDs: `["DUP"]`,
		}},
		{"tampered", researcher10, CommitRequest{
			Mode: ModeCreate, Filename: "dup.csv", File: strings.NewReader(file), DuplicatePolicy: PolicySkip,
			PreviewToken: tamper(issuePreviewToken(signer, 0, 10, ModeCreate, upload, nil, 1, now)), ConfirmedDuplicateIDs: `["DUP"]`,
		}},
		{"more confirmed IDs than rows", researcher10, CommitRequest{
			Mode: ModeCreate, Filename: "dup.csv", File: strings.NewReader(file), DuplicatePolicy: PolicySkip,
			PreviewToken: issuePreviewToken(signer, 0, 10, ModeCreate, upload, nil, 1, now), ConfirmedDuplicateIDs: `["DUP", "SECOND"]`,
		}},
		{"one ID twice for one row", researcher10, CommitRequest{
			Mode: ModeCreate, Filename: "dup.csv", File: strings.NewReader(file), DuplicatePolicy: PolicySkip,
			PreviewToken: issuePreviewToken(signer, 0, 10, ModeCreate, upload, nil, 1, now), ConfirmedDuplicateIDs: `["DUP", "DUP"]`,
		}},
		{"an ID for a file without rows", researcher10, CommitRequest{
			Mode: ModeCreate, Filename: "dup.csv", File: strings.NewReader(file), DuplicatePolicy: PolicySkip,
			PreviewToken: issuePreviewToken(signer, 0, 10, ModeCreate, upload, nil, 0, now), ConfirmedDuplicateIDs: `["DUP"]`,
		}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			lookups := 0
			store := &stubStore{findFn: func(context.Context, []string) (map[string]ExistingSample, error) {
				lookups++
				return map[string]ExistingSample{"DUP": {ID: 1, SampleID: "DUP"}}, nil
			}}
			svc := NewService(store, signer, Config{})
			if job, err := svc.Start(t.Context(), tc.actor, true, tc.req); !errors.Is(err, ErrPreviewInvalid) || job != (Job{}) || lookups != 0 || len(store.jobs) != 0 {
				t.Fatalf("Start = %+v, %v, lookups=%d jobs=%d, want PREVIEW_INVALID before a lookup", job, err, lookups, len(store.jobs))
			}
		})
	}
}

func TestJobFilenameFitsTheColumn(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct{ in, want string }{
		{"  ผลตรวจ.csv ", "ผลตรวจ.csv"},
		{"bad\xffname\x00.csv", "bad\uFFFDname.csv"},
		{strings.Repeat("ก", 300) + ".xlsx", strings.Repeat("ก", 250) + ".xlsx"},
	} {
		if got := jobFilename(tc.in); got != tc.want {
			t.Errorf("jobFilename(%q) = %q, want %q", tc.in, got, tc.want)
		}
	}
}

func TestServiceJobHistoryPages(t *testing.T) {
	t.Parallel()
	store := &stubStore{}
	assistant := rbac.Identity{UserID: 10, Role: rbac.RoleResearchAssistant}
	for i := range 3 {
		store.jobs = append(store.jobs, &stubJob{job: Job{ID: int64(i + 1)}})
	}
	svc := NewService(store, nil, Config{})
	page, err := svc.Jobs(t.Context(), assistant, true, 0, 2)
	if err != nil || len(page.Items) != 2 || page.Items[0].ID != 3 || page.NextBefore == nil || *page.NextBefore != 2 {
		t.Fatalf("first page = %+v, %v", page, err)
	}
	page, err = svc.Jobs(t.Context(), assistant, true, *page.NextBefore, 0)
	if err != nil || len(page.Items) != 1 || page.Items[0].ID != 1 || page.NextBefore != nil {
		t.Fatalf("last page = %+v, %v", page, err)
	}
	for _, limit := range []int{3, maxJobPage} { // exactly as many as there are, and the most that may be asked for
		if page, err := svc.Jobs(t.Context(), assistant, true, 0, limit); err != nil || len(page.Items) != 3 || page.NextBefore != nil {
			t.Errorf("limit %d = %+v, %v", limit, page, err)
		}
	}
	if want := (rbac.ScopeFilter{ActorID: 10, Scope: rbac.ScopeOwnSamples}); store.scopes[0] != want {
		t.Fatalf("research assistant scope = %+v, want %+v", store.scopes[0], want)
	}

	if _, err := svc.Jobs(t.Context(), rbac.Identity{}, false, 0, 0); !errors.Is(err, ErrUnauthenticated) {
		t.Errorf("guest: %v", err)
	}
	if _, err := svc.Jobs(t.Context(), assistant, true, 0, maxJobPage+1); !errors.Is(err, ErrValidation) {
		t.Errorf("limit over the maximum: %v", err)
	}
	down := errors.New("db down")
	store.errs = map[string][]error{"list": {down}}
	if _, err := svc.Jobs(t.Context(), assistant, true, 0, 0); !errors.Is(err, down) {
		t.Errorf("store error: %v", err)
	}
}

func TestServiceJobReadsOneInScope(t *testing.T) {
	t.Parallel()
	store := &stubStore{stubJobs: stubJobs{jobs: []*stubJob{{job: Job{ID: 1, Filename: "a.csv"}}}, report: []byte("packed")}}
	svc := NewService(store, nil, Config{})
	job, report, err := svc.Job(t.Context(), rbac.Identity{UserID: 1, Role: rbac.RoleAdministrator}, true, 1)
	if err != nil || job.Filename != "a.csv" || string(report) != "packed" || store.scopes[0].Scope != rbac.ScopeLabAllSamples {
		t.Fatalf("Job = %+v, %q, %v scope=%+v", job, report, err, store.scopes)
	}
	if _, _, err := svc.Job(t.Context(), rbac.Identity{Role: rbac.RoleGuest}, true, 1); !errors.Is(err, ErrInsufficientPermission) {
		t.Errorf("no permission: %v", err)
	}
	store.errs = map[string][]error{"find": {ErrJobNotFound}}
	if _, _, err := svc.Job(t.Context(), researcher10, true, 1); !errors.Is(err, ErrJobNotFound) {
		t.Errorf("missing: %v", err)
	}
}
