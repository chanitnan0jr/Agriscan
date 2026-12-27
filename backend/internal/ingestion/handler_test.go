package ingestion

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"mime/multipart"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"slices"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/agriscan-pro/agriscan/backend/internal/platform"
	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
)

func buildMultipartReq(t *testing.T, target, filename, fileContent string, fields map[string]string) *http.Request {
	t.Helper()
	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	for k, v := range fields {
		if err := mw.WriteField(k, v); err != nil {
			t.Fatalf("WriteField %s: %v", k, err)
		}
	}
	if filename != "" {
		fw, err := mw.CreateFormFile("file", filename)
		if err != nil {
			t.Fatalf("CreateFormFile: %v", err)
		}
		_, _ = io.WriteString(fw, fileContent)
	}
	_ = mw.Close()

	req := httptest.NewRequest(http.MethodPost, target, &body)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	return req
}

func assertIngestionProblem(t *testing.T, rec *httptest.ResponseRecorder, wantStatus int, wantCode string) {
	t.Helper()
	if rec.Code != wantStatus || rec.Header().Get("Content-Type") != platform.ProblemContentType || rec.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("got status=%d ct=%q cc=%q, want %d problem+json no-store", rec.Code, rec.Header().Get("Content-Type"), rec.Header().Get("Cache-Control"), wantStatus)
	}
	var prob platform.Problem
	if err := json.Unmarshal(rec.Body.Bytes(), &prob); err != nil || prob.Code != wantCode {
		t.Fatalf("problem = %+v (err=%v), want code=%q", prob, err, wantCode)
	}
}

func TestHandlerRoutesTemplatesPreviewAndStart(t *testing.T) {
	t.Parallel()
	signer, err := platform.NewHMACSigner("handler-test-preview-token-secret-32b")
	if err != nil {
		t.Fatalf("NewHMACSigner: %v", err)
	}
	researcher := rbac.Identity{UserID: 10, Role: rbac.RoleResearcher}
	withResearcher := func(r *http.Request) *http.Request {
		return r.WithContext(rbac.WithIdentity(r.Context(), researcher))
	}

	store := &stubStore{
		findFn: func(_ context.Context, ids []string) (map[string]ExistingSample, error) {
			if len(ids) > 0 && ids[0] == "DB-FAIL" {
				return nil, errors.New("db down")
			}
			if slices.Equal(ids, []string{"LAB-HTTP-OV"}) {
				return map[string]ExistingSample{"LAB-HTTP-OV": {SampleID: "LAB-HTTP-OV"}}, nil
			}
			return map[string]ExistingSample{}, nil
		},
	}
	h := NewHandler(NewService(store, signer, Config{MaxFileBytes: 1024}))
	h.maxBodyBytes = 2048

	mux := http.NewServeMux()
	h.Register(mux, nil)

	do := func(req *http.Request) *httptest.ResponseRecorder {
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		return rec
	}

	t.Run("DownloadTemplate auth, permission, validation, CSV BOM and XLSX", func(t *testing.T) {
		t.Parallel()
		assertIngestionProblem(t, do(httptest.NewRequest(http.MethodGet, "/api/v1/import-templates?mode=create&format=csv", nil)), http.StatusUnauthorized, "MISSING_TOKEN")

		reqGuest := httptest.NewRequest(http.MethodGet, "/api/v1/import-templates?mode=create&format=csv", nil)
		assertIngestionProblem(t, do(reqGuest.WithContext(rbac.WithIdentity(reqGuest.Context(), rbac.Identity{Role: rbac.RoleGuest}))), http.StatusForbidden, "INSUFFICIENT_PERMISSION")

		assertIngestionProblem(t, do(withResearcher(httptest.NewRequest(http.MethodGet, "/api/v1/import-templates?mode=bad&format=csv", nil))), http.StatusBadRequest, "VALIDATION_ERROR")

		recCSV := do(withResearcher(httptest.NewRequest(http.MethodGet, "/api/v1/import-templates?mode=create&format=csv", nil)))
		if recCSV.Code != http.StatusOK || recCSV.Header().Get("Content-Type") != "text/csv; charset=utf-8" ||
			recCSV.Header().Get("Cache-Control") != "no-store" || !bytes.HasPrefix(recCSV.Body.Bytes(), utf8BOM) ||
			!strings.Contains(recCSV.Header().Get("Content-Disposition"), "agriscan-create-template.csv") {
			t.Fatalf("unexpected CSV template response: code=%d headers=%v", recCSV.Code, recCSV.Header())
		}

		recXLSX := do(withResearcher(httptest.NewRequest(http.MethodGet, "/api/v1/import-templates?mode=update&format=xlsx", nil)))
		if recXLSX.Code != http.StatusOK ||
			recXLSX.Header().Get("Content-Type") != "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" ||
			!strings.Contains(recXLSX.Header().Get("Content-Disposition"), "agriscan-update-template.xlsx") ||
			recXLSX.Body.Len() < 100 {
			t.Fatalf("unexpected XLSX template response: code=%d headers=%v len=%d", recXLSX.Code, recXLSX.Header(), recXLSX.Body.Len())
		}
	})

	t.Run("Preview and Start cover 400, 409, 413 MaxBytesError, 413 ErrFileTooLarge, 422, 503, 200 and 202", func(t *testing.T) {
		assertIngestionProblem(t, do(withResearcher(httptest.NewRequest(http.MethodPost, "/api/v1/imports/preview", strings.NewReader("plain")))), http.StatusBadRequest, "VALIDATION_ERROR")
		assertIngestionProblem(t, do(withResearcher(buildMultipartReq(t, "/api/v1/imports/preview", "", "", map[string]string{"mode": "create"}))), http.StatusBadRequest, "VALIDATION_ERROR")
		assertIngestionProblem(t, do(withResearcher(buildMultipartReq(t, "/api/v1/imports", "", "", map[string]string{"mode": "create"}))), http.StatusBadRequest, "VALIDATION_ERROR")
		assertIngestionProblem(t, do(withResearcher(buildMultipartReq(t, "/api/v1/imports/preview", "big.csv", strings.Repeat("A", 3000), map[string]string{"mode": "update"}))), http.StatusRequestEntityTooLarge, "FILE_TOO_LARGE")
		assertIngestionProblem(t, do(withResearcher(buildMultipartReq(t, "/api/v1/imports/preview", "big.csv", strings.Repeat("B", 1100), map[string]string{"mode": "update"}))), http.StatusRequestEntityTooLarge, "FILE_TOO_LARGE")
		assertIngestionProblem(t, do(withResearcher(buildMultipartReq(t, "/api/v1/imports/preview", "bad.txt", "abc", map[string]string{"mode": "update"}))), http.StatusUnprocessableEntity, "INVALID_FILE_FORMAT")
		missingRec := do(withResearcher(buildMultipartReq(t, "/api/v1/imports/preview", "missing.csv", "sample_id,sub_type,region\nLAB-1,Rice,Central\n", map[string]string{"mode": "create"})))
		assertIngestionProblem(t, missingRec, http.StatusUnprocessableEntity, "INVALID_FILE_FORMAT")
		var missingProb platform.Problem
		if err := json.Unmarshal(missingRec.Body.Bytes(), &missingProb); err != nil || !slices.Equal(missingProb.MissingColumns, []string{"province"}) {
			t.Fatalf("missing columns problem = %+v err=%v body=%s", missingProb, err, missingRec.Body.String())
		}
		if strings.Contains(missingRec.Body.String(), `"sub_type"`) {
			t.Fatalf("problem named a column that is present: %s", missingRec.Body.String())
		}
		assertIngestionProblem(t, do(withResearcher(buildMultipartReq(t, "/api/v1/imports/preview", "db.csv", "sample_id,AFB1\nDB-FAIL,1\n", map[string]string{"mode": "update"}))), http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE")

		csvBody := "sample_id,sub_type,region,province,AFB1\nLAB-HTTP-1,Rice,Central,Bangkok,0.00001\n"
		recPrev := do(withResearcher(buildMultipartReq(t, "/api/v1/imports/preview", "ok.csv", csvBody, map[string]string{"mode": "create"})))
		var prev PreviewResponse
		if recPrev.Code != http.StatusOK || json.Unmarshal(recPrev.Body.Bytes(), &prev) != nil || prev.PreviewToken == "" ||
			!bytes.Contains(recPrev.Body.Bytes(), []byte(`"blank_toxin_cells":0`)) ||
			!bytes.Contains(recPrev.Body.Bytes(), []byte(`"ignored_columns":[]`)) {
			t.Fatalf("preview mismatch: code=%d body=%s", recPrev.Code, recPrev.Body.String())
		}

		assertIngestionProblem(t, do(withResearcher(buildMultipartReq(t, "/api/v1/imports", "ok.csv", csvBody, map[string]string{
			"mode": "create", "preview_token": prev.PreviewToken, "confirmed_duplicate_ids": "not-json", "duplicate_policy": "skip",
		}))), http.StatusBadRequest, "VALIDATION_ERROR")

		// Without a valid preview the list of duplicates is not read, so its shape is no reason to refuse.
		assertIngestionProblem(t, do(withResearcher(buildMultipartReq(t, "/api/v1/imports", "ok.csv", csvBody, map[string]string{
			"mode": "create", "preview_token": "tampered", "confirmed_duplicate_ids": "not-json", "duplicate_policy": "skip",
		}))), http.StatusUnprocessableEntity, "PREVIEW_INVALID")
		assertIngestionProblem(t, do(withResearcher(buildMultipartReq(t, "/api/v1/imports", "ok.xlsx", csvBody, map[string]string{
			"mode": "create", "preview_token": prev.PreviewToken, "confirmed_duplicate_ids": "[]", "duplicate_policy": "skip",
		}))), http.StatusUnprocessableEntity, "PREVIEW_INVALID")
		if len(store.jobs) != 0 {
			t.Fatalf("a refused start queued %d jobs", len(store.jobs))
		}

		// The answer comes before any row is saved: the job carries the choices the person confirmed.
		started := func(rec *httptest.ResponseRecorder) NewJob {
			t.Helper()
			var job Job
			if rec.Code != http.StatusAccepted || json.Unmarshal(rec.Body.Bytes(), &job) != nil || job.Status != JobQueued ||
				rec.Header().Get("Location") != fmt.Sprintf("/api/v1/imports/%d", job.ID) || rec.Header().Get("Cache-Control") != "no-store" {
				t.Fatalf("start: code=%d headers=%v body=%s", rec.Code, rec.Header(), rec.Body.String())
			}
			return store.jobs[job.ID-1].NewJob
		}
		if got := started(do(withResearcher(buildMultipartReq(t, "/api/v1/imports", "ok.csv", csvBody, map[string]string{
			"mode": "create", "preview_token": prev.PreviewToken, "confirmed_duplicate_ids": "[]", "duplicate_policy": "skip",
		})))); got.Mode != ModeCreate || got.DuplicatePolicy != PolicySkip || len(got.ConfirmedIDs) != 0 || string(got.File) != csvBody || got.Filename != "ok.csv" || got.TotalRows != 1 {
			t.Fatalf("create job = %+v", got)
		}

		ovCSV := "sample_id,sub_type,region,province,AFB1\nLAB-HTTP-OV,Rice,Central,Bangkok,2\n"
		tokOV := issuePreviewToken(signer, 0, researcher.UserID, ModeCreate, csvFile(ovCSV), []ExistingSample{{SampleID: "LAB-HTTP-OV"}}, 1, time.Now())
		if got := started(do(withResearcher(buildMultipartReq(t, "/api/v1/imports", "ov.csv", ovCSV, map[string]string{
			"mode": "create", "preview_token": tokOV, "confirmed_duplicate_ids": `["LAB-HTTP-OV"]`, "duplicate_policy": "overwrite",
		})))); got.DuplicatePolicy != PolicyOverwrite || !slices.Equal(got.ConfirmedIDs, []string{"LAB-HTTP-OV"}) || got.TotalRows != 1 {
			t.Fatalf("overwrite job = %+v", got)
		}

		update := func() *httptest.ResponseRecorder {
			return do(withResearcher(buildMultipartReq(t, "/api/v1/imports", "upd.csv", "sample_id,AFB1\nLAB-HTTP-1,2.5\n", map[string]string{"mode": "update"})))
		}
		if got := started(update()); got.Mode != ModeUpdate || got.TotalRows != 1 {
			t.Fatalf("update job = %+v", got)
		}
		store.errs = map[string][]error{"create": {ErrImportInProgress}}
		assertIngestionProblem(t, update(), http.StatusConflict, "IMPORT_IN_PROGRESS")
	})

	t.Run("Rate limiter enforces 429 RATE_LIMIT_EXCEEDED on preview upload", func(t *testing.T) {
		t.Parallel()
		rlMux := http.NewServeMux()
		h.Register(rlMux, platform.NewIPRateLimiter(0.001, 1, 0))
		for i := range 2 {
			req := withResearcher(buildMultipartReq(t, "/api/v1/imports/preview", "ok.csv", "sample_id,AFB1\nLAB-RL-1,1\n", map[string]string{"mode": "update"}))
			req.RemoteAddr = "198.51.100.77:1234"
			rec := httptest.NewRecorder()
			rlMux.ServeHTTP(rec, req)
			if i == 0 && rec.Code != http.StatusOK {
				t.Fatalf("first import request expected 200, got %d", rec.Code)
			}
			if i == 1 {
				assertIngestionProblem(t, rec, http.StatusTooManyRequests, "RATE_LIMIT_EXCEEDED")
			}
		}
	})
}

func TestHandlerGuestUploadDoesNotReadBody(t *testing.T) {
	t.Parallel()
	h := NewHandler(NewService(&stubStore{}, nil, Config{}))
	mux := http.NewServeMux()
	h.Register(mux, nil)

	for _, route := range []struct {
		path    string
		handler http.HandlerFunc
	}{
		{"/api/v1/imports/preview", h.Preview},
		{"/api/v1/imports", h.Start},
		{"/api/v1/import-templates", h.downloadPrefilledTemplate},
	} {
		body := bytes.NewBufferString("invalid multipart payload")
		before := body.Len()
		req := httptest.NewRequest(http.MethodPost, route.path, body)
		req.Header.Set("Content-Type", "multipart/form-data; boundary=upload")
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		assertIngestionProblem(t, rec, http.StatusUnauthorized, "MISSING_TOKEN")
		direct := httptest.NewRecorder()
		platform.NoStore(route.handler).ServeHTTP(direct, req)
		assertIngestionProblem(t, direct, http.StatusUnauthorized, "MISSING_TOKEN")
		if body.Len() != before || req.MultipartForm != nil {
			t.Fatalf("guest upload was read at %s", route.path)
		}
	}
}

func TestHandlerLimitsConcurrentUploadsAndReportSize(t *testing.T) {
	t.Parallel()
	svc := NewService(&stubStore{}, nil, Config{MaxReportCost: 500, MaxConcurrentUploads: 1})
	h := NewHandler(svc)
	actor := rbac.Identity{UserID: 4, Role: rbac.RoleResearcher}
	request := func(csv string) *http.Request {
		r := buildMultipartReq(t, "/api/v1/imports/preview", "bulk.csv", csv, map[string]string{"mode": "update"})
		return r.WithContext(rbac.WithIdentity(r.Context(), actor))
	}
	release, ok := svc.tryStartUpload(actor.UserID + 1)
	if !ok {
		t.Fatal("first upload slot unavailable")
	}
	busyReq := request("sample_id,AFB1\n")
	busy := httptest.NewRecorder()
	h.Preview(busy, busyReq)
	release()
	assertIngestionProblem(t, busy, http.StatusTooManyRequests, "RATE_LIMIT_EXCEEDED")
	if busy.Header().Get("Retry-After") != "1" || busyReq.MultipartForm != nil {
		t.Fatalf("busy response must tell clients to retry without parsing the upload: %+v", busy.Header())
	}

	limited := httptest.NewRecorder()
	h.Preview(limited, request("sample_id,AFB1\nLAB-1,1\nLAB-2,2\n"))
	assertIngestionProblem(t, limited, http.StatusRequestEntityTooLarge, "FILE_TOO_LARGE")
	if !strings.Contains(limited.Body.String(), "split the file") {
		t.Fatalf("response should explain how to retry: %s", limited.Body.String())
	}

	empty := httptest.NewRecorder()
	h.Preview(empty, request("sample_id,AFB1\n"))
	if empty.Code != http.StatusOK {
		t.Fatalf("upload slot unavailable after report limit response: %d %s", empty.Code, empty.Body.String())
	}
}

// lateBody is a request body that begins to arrive when arrived is closed.
type lateBody struct {
	arrived <-chan struct{}
	io.ReadCloser
}

func (b lateBody) Read(p []byte) (int, error) {
	<-b.arrived
	return b.ReadCloser.Read(p)
}

type sentUpload struct {
	rec    *httptest.ResponseRecorder
	req    *http.Request
	cancel context.CancelFunc
}

func (u sentUpload) wantAnswered(t *testing.T, when string) {
	t.Helper()
	if u.rec.Code != http.StatusOK || !strings.Contains(u.rec.Body.String(), `"total_rows":1`) {
		t.Fatalf("%s: %d %s", when, u.rec.Code, u.rec.Body.String())
	}
}

func (u sentUpload) wantBusy(t *testing.T) {
	t.Helper()
	assertIngestionProblem(t, u.rec, http.StatusTooManyRequests, "RATE_LIMIT_EXCEEDED")
	if u.rec.Header().Get("Retry-After") != "1" {
		t.Fatalf("busy headers = %v", u.rec.Header())
	}
}

// sendUpload previews a file of one row for the account and returns once the handler has answered or waits. It belongs in a synctest bubble.
func sendUpload(t *testing.T, h *Handler, userID int64, note string, arrived <-chan struct{}) sentUpload {
	t.Helper()
	req := buildMultipartReq(t, "/api/v1/imports/preview", "one.csv", "sample_id,AFB1,additional_info\nLAB-1,1,"+note+"\n", map[string]string{"mode": "update"})
	req.Body = lateBody{arrived, req.Body}
	ctx, cancel := context.WithCancel(t.Context())
	t.Cleanup(cancel)
	req = req.WithContext(rbac.WithIdentity(ctx, rbac.Identity{UserID: userID, Role: rbac.RoleResearcher}))
	rec := httptest.NewRecorder()
	go h.Preview(rec, req)
	synctest.Wait()
	return sentUpload{rec, req, cancel}
}

func TestHandlerSlowUploadHoldsUpOnlyItsAccount(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		h := NewHandler(NewService(&stubStore{}, nil, Config{}))
		now, late := make(chan struct{}), make(chan struct{})
		close(now)

		slow := sendUpload(t, h, 1, "", late)
		same := sendUpload(t, h, 1, "", now)
		same.wantBusy(t)
		if same.req.MultipartForm != nil {
			t.Error("a second upload of the account was read")
		}
		sendUpload(t, h, 2, "", now).wantAnswered(t, "another account beside a slow upload")

		alsoSlow := sendUpload(t, h, 2, "", late)
		third := sendUpload(t, h, 3, "", now)
		third.wantBusy(t)
		if third.req.MultipartForm != nil {
			t.Error("a refused upload was read")
		}

		close(late)
		synctest.Wait()
		slow.wantAnswered(t, "the slow upload")
		alsoSlow.wantAnswered(t, "the second slow upload")
		for userID := range int64(4) {
			sendUpload(t, h, userID, "", now).wantAnswered(t, "after the slow uploads")
		}
	})
}

func TestHandlerReadsOneUploadAtATime(t *testing.T) {
	t.Parallel()
	for wait, cfg := range map[time.Duration]Config{defaultReadWait: {}, 3 * time.Second: {ReadWait: 3 * time.Second}} {
		t.Run(wait.String(), func(t *testing.T) { synctest.Test(t, func(t *testing.T) { testReadsOneUploadAtATime(t, cfg, wait) }) })
	}
}

func testReadsOneUploadAtATime(t *testing.T, cfg Config, wait time.Duration) {
	t.Helper()
	held := make(chan struct{})
	store := &stubStore{findFn: func(context.Context, []string) (map[string]ExistingSample, error) {
		<-held
		return map[string]ExistingSample{"LAB-1": {SampleID: "LAB-1"}}, nil
	}}
	h := NewHandler(NewService(store, nil, cfg))
	now := make(chan struct{})
	close(now)

	first := sendUpload(t, h, 1, strings.Repeat("x", 5<<20), now) // more than is kept in memory
	if _, err := first.req.MultipartForm.File["file"][0].Open(); !errors.Is(err, fs.ErrNotExist) {
		t.Errorf("the temporary copy stays after the file was read: %v", err)
	}
	second := sendUpload(t, h, 2, "", now)
	time.Sleep(wait - time.Nanosecond)
	synctest.Wait()
	if first.rec.Body.Len()+second.rec.Body.Len() != 0 {
		t.Fatalf("answers before the first file is read: %q %q", first.rec.Body, second.rec.Body)
	}
	held <- struct{}{}
	synctest.Wait()
	first.wantAnswered(t, "the first file")
	if second.rec.Body.Len() != 0 {
		t.Fatalf("the second file was answered with the first: %s", second.rec.Body)
	}
	held <- struct{}{}
	synctest.Wait()
	second.wantAnswered(t, "the file that waited")

	// A file whose turn does not come in time is dropped, and its account can send it again.
	first = sendUpload(t, h, 1, "", now)
	gone := sendUpload(t, h, 2, "", now)
	gone.cancel() // the person closed the page: the place is free at once
	synctest.Wait()
	tooLate := sendUpload(t, h, 2, strings.Repeat("x", 5<<20), now) // more than is kept in memory
	time.Sleep(wait)
	synctest.Wait()
	tooLate.wantBusy(t)
	if tooLate.req.MultipartForm == nil {
		t.Fatal("the file was refused before it arrived")
	}
	if _, err := tooLate.req.MultipartForm.File["file"][0].Open(); !errors.Is(err, fs.ErrNotExist) {
		t.Errorf("the dropped file is still there: %v", err)
	}
	again := sendUpload(t, h, 2, "", now)
	close(held)
	synctest.Wait()
	first.wantAnswered(t, "the first file of the second round")
	again.wantAnswered(t, "the file that was sent again")
}

func TestHandlerPreviewStreamsCompleteFailureReport(t *testing.T) {
	t.Parallel()
	h := NewHandler(NewService(&stubStore{}, nil, Config{}))
	actor := rbac.Identity{UserID: 4, Role: rbac.RoleResearcher}
	csv := "sample_id,AFB1\nLAB-1,invalid\n\nLAB-2,<unknown\n"
	r := buildMultipartReq(t, "/api/v1/imports/preview", "results.csv", csv, map[string]string{"mode": "update"})
	rec := httptest.NewRecorder()
	h.Preview(rec, r.WithContext(rbac.WithIdentity(r.Context(), actor)))
	var report PreviewResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &report); err != nil || rec.Code != http.StatusOK ||
		report.TotalRows != 2 || report.ValidRows != 0 || len(report.FailedRows) != 2 ||
		bytes.Count(rec.Body.Bytes(), []byte(`"failed_rows"`)) != 1 {
		t.Fatalf("failure report: status=%d response=%s decode err=%v", rec.Code, rec.Body.String(), err)
	}
	if report.FailedRows[0].RowNumber != 2 || report.FailedRows[1].RowNumber != 4 || report.FailedRows[1].RawRow["AFB1"] != "<unknown" {
		t.Fatalf("failure report rows: %+v", report.FailedRows)
	}
}

type disconnectedUploadWriter struct {
	*httptest.ResponseRecorder
	writes int
}

func (w *disconnectedUploadWriter) Write([]byte) (int, error) {
	w.writes++
	return 0, io.ErrClosedPipe
}

func TestWriteUploadJSONOnDisconnect(t *testing.T) {
	t.Parallel()
	w := &disconnectedUploadWriter{ResponseRecorder: httptest.NewRecorder()}
	large := strings.Repeat("invalid cell ", 1024)
	meta := struct {
		TotalRows int `json:"total_rows"`
	}{TotalRows: 2}
	writeUploadJSON(w, meta, []FailedRow{{ImportError: large}, {ImportError: large}})
	if w.Code != http.StatusOK || w.writes != 1 {
		t.Fatalf("disconnected response: status=%d, write attempts=%d", w.Code, w.writes)
	}
}

func TestPrefilledTemplateRoutes(t *testing.T) {
	t.Parallel()
	owner := int64(10)
	svc := NewService(&stubStore{findFn: func(context.Context, []string) (map[string]ExistingSample, error) {
		return map[string]ExistingSample{"A-001": {RecordedByID: &owner}}, nil
	}}, nil, Config{})
	mux := http.NewServeMux()
	NewHandler(svc).Register(mux, nil)

	do := func(method, query, body string, role rbac.Role) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, "/api/v1/import-templates"+query, strings.NewReader(body))
		if role != "" {
			req = req.WithContext(rbac.WithIdentity(req.Context(), rbac.Identity{UserID: owner, Role: role}))
		}
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		return rec
	}
	const options = "?mode=update&format=columns"
	const valid = `{"sample_ids":["A-001"],"columns":["AFB1"]}`
	rec := do(http.MethodGet, options, "", rbac.RoleResearcher)
	var columns map[string][]string
	if rec.Code != http.StatusOK || json.Unmarshal(rec.Body.Bytes(), &columns) != nil ||
		!slices.Contains(columns["columns"], "AFB1") || !slices.Contains(columns["columns"], "screening_result") {
		t.Fatalf("unexpected template options: %d %s", rec.Code, rec.Body.String())
	}
	assertIngestionProblem(t, do(http.MethodGet, options, "", ""), http.StatusUnauthorized, "MISSING_TOKEN")
	assertIngestionProblem(t, do(http.MethodPost, "", valid, ""), http.StatusUnauthorized, "MISSING_TOKEN")
	assertIngestionProblem(t, do(http.MethodPost, "", valid, rbac.RoleGuest), http.StatusForbidden, "INSUFFICIENT_PERMISSION")
	assertIngestionProblem(t, do(http.MethodPost, "", "{}", rbac.RoleResearcher), http.StatusBadRequest, "VALIDATION_ERROR")
	assertIngestionProblem(t, do(http.MethodPost, "", "{", rbac.RoleResearcher), http.StatusBadRequest, "VALIDATION_ERROR")
	assertIngestionProblem(t, do(http.MethodPost, "", valid+"{}", rbac.RoleResearcher), http.StatusBadRequest, "VALIDATION_ERROR")
	rec = do(http.MethodPost, "", valid, rbac.RoleResearcher)
	if rec.Code != http.StatusOK || rec.Header().Get("Content-Type") != xlsxTemplateContentType ||
		!strings.Contains(rec.Header().Get("Content-Disposition"), "agriscan-update-samples.xlsx") ||
		!bytes.HasPrefix(rec.Body.Bytes(), []byte("PK")) {
		t.Fatalf("unexpected prefilled workbook: %d %v", rec.Code, rec.Header())
	}
}

func TestHandlerImportJobs(t *testing.T) {
	t.Parallel()
	store := &stubStore{stubJobs: stubJobs{
		jobs:   []*stubJob{{job: Job{ID: 1, Filename: "old.csv"}}, {job: Job{ID: 2, Filename: "new.csv", Status: JobCompleted}}},
		report: packReport([]string{"GONE-1"}, []FailedRow{{RowNumber: 4, SampleID: "LAB-4", Code: "INVALID_DATE"}}),
	}}
	mux := http.NewServeMux()
	NewHandler(NewService(store, nil, Config{})).Register(mux, nil)
	get := func(target string, actor *rbac.Identity) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodGet, target, nil)
		if actor != nil {
			req = req.WithContext(rbac.WithIdentity(req.Context(), *actor))
		}
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		return rec
	}

	var page struct {
		Items      []map[string]any `json:"items"`
		NextBefore *int64           `json:"next_before"`
	}
	rec := get("/api/v1/imports?limit=1", &researcher10)
	if rec.Code != http.StatusOK || json.Unmarshal(rec.Body.Bytes(), &page) != nil || len(page.Items) != 1 || page.Items[0]["filename"] != "new.csv" ||
		page.NextBefore == nil || *page.NextBefore != 2 || rec.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("history: code=%d body=%s", rec.Code, rec.Body.String())
	}
	if _, has := page.Items[0]["failed_rows"]; has {
		t.Error("the history must not carry the reports")
	}
	if rec := get("/api/v1/imports?before=2", &researcher10); !strings.Contains(rec.Body.String(), "old.csv") || strings.Contains(rec.Body.String(), "new.csv") {
		t.Errorf("next page = %s", rec.Body.String())
	}

	var detail struct {
		Status     JobStatus   `json:"status"`
		Unmatched  []string    `json:"unmatched_sample_ids"`
		FailedRows []FailedRow `json:"failed_rows"`
	}
	rec = get("/api/v1/imports/2", &researcher10)
	if rec.Code != http.StatusOK || rec.Header().Get("Content-Type") != "application/json" || json.Unmarshal(rec.Body.Bytes(), &detail) != nil ||
		detail.Status != JobCompleted || !slices.Equal(detail.Unmatched, []string{"GONE-1"}) || len(detail.FailedRows) != 1 || detail.FailedRows[0].RowNumber != 4 {
		t.Fatalf("detail: code=%d body=%s", rec.Code, rec.Body.String())
	}

	for _, target := range []string{"/api/v1/imports", "/api/v1/imports/2"} {
		assertIngestionProblem(t, get(target, nil), http.StatusUnauthorized, "MISSING_TOKEN")
		assertIngestionProblem(t, get(target, &rbac.Identity{Role: rbac.RoleGuest}), http.StatusForbidden, "INSUFFICIENT_PERMISSION")
	}
	if rec := get("/api/v1/imports/1", &researcher10); rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), "old.csv") {
		t.Errorf("the first import ever: code=%d body=%s", rec.Code, rec.Body.String())
	}
	for _, target := range []string{"/api/v1/imports?before=x", "/api/v1/imports?limit=0", "/api/v1/imports?limit=101", "/api/v1/imports/x", "/api/v1/imports/0"} {
		assertIngestionProblem(t, get(target, &researcher10), http.StatusBadRequest, "VALIDATION_ERROR")
	}
	store.errs = map[string][]error{"find": {ErrJobNotFound, errors.New("db down")}}
	assertIngestionProblem(t, get("/api/v1/imports/2", &researcher10), http.StatusNotFound, "RESOURCE_NOT_FOUND")
	assertIngestionProblem(t, get("/api/v1/imports/2", &researcher10), http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE")
}

// DownloadTemplate also refuses a direct request when the caller mounts it without the route guard.
func TestHandlerDirectUpdateTemplateChecksPermission(t *testing.T) {
	t.Parallel()
	h := NewHandler(NewService(nil, nil, Config{}))
	req := httptest.NewRequest(http.MethodGet, "/api/v1/import-templates?mode=update&format=columns", nil)
	req = req.WithContext(rbac.WithIdentity(req.Context(), rbac.Identity{UserID: 10, Role: rbac.RoleUser}))
	rec := httptest.NewRecorder()
	platform.NoStore(http.HandlerFunc(h.DownloadTemplate)).ServeHTTP(rec, req)
	assertIngestionProblem(t, rec, http.StatusForbidden, "INSUFFICIENT_PERMISSION")
}

func multipartUploadBody(t *testing.T, filename, fileContent string, fields map[string]string) (string, []byte) {
	t.Helper()
	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	for k, v := range fields {
		if err := mw.WriteField(k, v); err != nil {
			t.Fatalf("WriteField %s: %v", k, err)
		}
	}
	fw, err := mw.CreateFormFile("file", filename)
	if err != nil {
		t.Fatalf("CreateFormFile: %v", err)
	}
	_, _ = io.WriteString(fw, fileContent)
	_ = mw.Close()
	return mw.FormDataContentType(), body.Bytes()
}

type rawConn struct {
	net.Conn
	r *bufio.Reader
}

func dialServer(t *testing.T, rawURL string) *rawConn {
	t.Helper()
	u, err := url.Parse(rawURL)
	if err != nil {
		t.Fatalf("parse server URL: %v", err)
	}
	conn, err := net.Dial("tcp", u.Host)
	if err != nil {
		t.Fatalf("dial: %v", err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	_ = conn.SetDeadline(time.Now().Add(2 * time.Second))
	return &rawConn{Conn: conn, r: bufio.NewReader(conn)}
}

func (c *rawConn) writeRequest(t *testing.T, method, path, host, contentType, token string, body []byte) {
	t.Helper()
	var b strings.Builder
	fmt.Fprintf(&b, "%s %s HTTP/1.1\r\nHost: %s\r\nContent-Type: %s\r\nContent-Length: %d\r\n", method, path, host, contentType, len(body))
	if token != "" {
		fmt.Fprintf(&b, "Authorization: Bearer %s\r\n", token)
	}
	b.WriteString("\r\n")
	if _, err := io.WriteString(c, b.String()); err != nil {
		t.Fatalf("write headers: %v", err)
	}
}

func (c *rawConn) readResponse(t *testing.T) (int, []byte) {
	t.Helper()
	resp, err := http.ReadResponse(c.r, nil)
	if err != nil {
		t.Fatalf("read response: %v", err)
	}
	body, err := io.ReadAll(resp.Body)
	_ = resp.Body.Close()
	if err != nil {
		t.Fatalf("read body: %v", err)
	}
	return resp.StatusCode, body
}

func TestHandlerUploadDeadlinesOnARealConnection(t *testing.T) {
	t.Parallel()
	actor := rbac.Identity{UserID: 7, Role: rbac.RoleResearcher}
	svc := NewService(&stubStore{}, nil, Config{
		MaxConcurrentUploads: 1,
		UploadReadTimeout:    400 * time.Millisecond,
		UploadWriteTimeout:   700 * time.Millisecond,
	})
	h := NewHandler(svc)
	mux := http.NewServeMux()
	h.Register(mux, nil)
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "" {
			r = r.WithContext(rbac.WithIdentity(r.Context(), actor))
		}
		mux.ServeHTTP(w, r)
	})

	srv := httptest.NewUnstartedServer(handler)
	srv.Config.ReadHeaderTimeout = 80 * time.Millisecond
	srv.Config.ReadTimeout = 80 * time.Millisecond
	srv.Config.WriteTimeout = 100 * time.Millisecond
	srv.Start()
	t.Cleanup(srv.Close)

	u, err := url.Parse(srv.URL)
	if err != nil {
		t.Fatalf("parse URL: %v", err)
	}
	contentType, payload := multipartUploadBody(t, "one.csv", "sample_id,AFB1\nLAB-1,1\n", map[string]string{"mode": "update"})

	t.Run("slow body longer than the server limits still answers", func(t *testing.T) {
		conn := dialServer(t, srv.URL)
		conn.writeRequest(t, http.MethodPost, "/api/v1/imports/preview", u.Host, contentType, "session", payload)
		half := len(payload) / 2
		if _, err := conn.Write(payload[:half]); err != nil {
			t.Fatalf("first half: %v", err)
		}
		time.Sleep(200 * time.Millisecond) // longer than ReadTimeout 80ms and WriteTimeout 100ms
		if _, err := conn.Write(payload[half:]); err != nil {
			t.Fatalf("second half: %v", err)
		}
		status, body := conn.readResponse(t)
		if status != http.StatusOK || !bytes.Contains(body, []byte(`"total_rows":1`)) {
			t.Fatalf("slow upload: %d %s", status, body)
		}

		// The next request on this connection keeps the server limits: a slow JSON body is cut.
		slowJSON := []byte(`{"sample_ids":["LAB-1"],"columns":["AFB1"]}`)
		conn.writeRequest(t, http.MethodPost, "/api/v1/import-templates", u.Host, "application/json", "session", slowJSON)
		started := time.Now()
		if _, err := conn.Write(slowJSON[:1]); err != nil {
			t.Fatalf("next request first byte: %v", err)
		}
		time.Sleep(200 * time.Millisecond)
		_, writeErr := conn.Write(slowJSON[1:])
		resp2, err := http.ReadResponse(conn.r, nil)
		elapsed := time.Since(started)
		if err == nil {
			_, _ = io.Copy(io.Discard, resp2.Body)
			_ = resp2.Body.Close()
			if resp2.StatusCode == http.StatusOK {
				t.Fatalf("next request kept the upload deadline: %d after %s", resp2.StatusCode, elapsed)
			}
		}
		if writeErr == nil && err == nil && elapsed > 350*time.Millisecond {
			t.Fatalf("next request waited %s, want the server limit", elapsed)
		}
	})

	t.Run("too slow a body gets 408 and frees the place", func(t *testing.T) {
		conn := dialServer(t, srv.URL)
		conn.writeRequest(t, http.MethodPost, "/api/v1/imports/preview", u.Host, contentType, "session", payload)
		if _, err := conn.Write(payload[:len(payload)/2]); err != nil {
			t.Fatalf("first half: %v", err)
		}
		time.Sleep(550 * time.Millisecond)
		status, body := conn.readResponse(t)
		if status != http.StatusRequestTimeout {
			t.Fatalf("timeout status = %d %s, want 408", status, body)
		}
		var prob platform.Problem
		if err := json.Unmarshal(body, &prob); err != nil || prob.Code != "UPLOAD_TIMEOUT" {
			t.Fatalf("timeout problem = %+v err=%v body=%s", prob, err, body)
		}

		fast := dialServer(t, srv.URL)
		fast.writeRequest(t, http.MethodPost, "/api/v1/imports/preview", u.Host, contentType, "session", payload)
		if _, err := fast.Write(payload); err != nil {
			t.Fatalf("fast body: %v", err)
		}
		ok, okBody := fast.readResponse(t)
		if ok != http.StatusOK {
			t.Fatalf("place still held after timeout: %d %s", ok, okBody)
		}
	})

	t.Run("request without a session is cut at the server limit", func(t *testing.T) {
		conn := dialServer(t, srv.URL)
		conn.writeRequest(t, http.MethodPost, "/api/v1/imports/preview", u.Host, contentType, "", payload)
		if _, err := conn.Write(payload[:len(payload)/2]); err != nil {
			t.Fatalf("first half: %v", err)
		}
		started := time.Now()
		time.Sleep(200 * time.Millisecond)
		_, writeErr := conn.Write(payload[len(payload)/2:])
		resp, err := http.ReadResponse(conn.r, nil)
		elapsed := time.Since(started)
		if err == nil {
			got, _ := io.ReadAll(resp.Body)
			_ = resp.Body.Close()
			if resp.StatusCode == http.StatusOK || resp.StatusCode == http.StatusRequestTimeout {
				t.Fatalf("guest received upload handling: %d %s", resp.StatusCode, got)
			}
		}
		if writeErr == nil && err == nil && elapsed > 350*time.Millisecond {
			t.Fatalf("guest upload waited %s, want the server limit", elapsed)
		}
	})
}
