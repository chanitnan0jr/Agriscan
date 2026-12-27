package export

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/agriscan-pro/agriscan/backend/internal/platform"
	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
)

func TestHandlerRoutesAndResponses(t *testing.T) {
	var logBuf bytes.Buffer
	origLogger := slog.Default()
	slog.SetDefault(slog.New(slog.NewJSONHandler(&logBuf, nil)))
	t.Cleanup(func() { slog.SetDefault(origLogger) })

	fixedNow := func() time.Time { return time.Date(2026, 5, 22, 10, 0, 0, 0, time.UTC) }

	withIdentity := func(id rbac.Identity, next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			next.ServeHTTP(w, r.WithContext(rbac.WithIdentity(r.Context(), id)))
		})
	}

	researcher := rbac.Identity{UserID: 7, Role: rbac.RoleResearcher, Email: "a@lab.th"}

	// 1. Guest -> 401 MISSING_TOKEN; unknown role without export permission -> 403 INSUFFICIENT_PERMISSION.
	baseMux := http.NewServeMux()
	NewHandler(NewService(&stubStore{
		streamFn: func(_ context.Context, _ Filter, onToxins func([]string) error, _ func(Row) error) error {
			return onToxins(nil)
		},
	}, Config{})).Register(baseMux, nil)

	recGuest := httptest.NewRecorder()
	baseMux.ServeHTTP(recGuest, httptest.NewRequest(http.MethodGet, "/api/v1/samples/export?format=csv", nil))
	var prob platform.Problem
	if recGuest.Code != http.StatusUnauthorized || json.Unmarshal(recGuest.Body.Bytes(), &prob) != nil ||
		prob.Code != "MISSING_TOKEN" || recGuest.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("guest got (%d, %+v) cc=%q", recGuest.Code, prob, recGuest.Header().Get("Cache-Control"))
	}

	recDenied := httptest.NewRecorder()
	withIdentity(rbac.Identity{UserID: 99, Role: rbac.Role("lab_viewer")}, baseMux).ServeHTTP(
		recDenied, httptest.NewRequest(http.MethodGet, "/api/v1/samples/export?format=csv", nil),
	)
	if recDenied.Code != http.StatusForbidden || json.Unmarshal(recDenied.Body.Bytes(), &prob) != nil || prob.Code != "INSUFFICIENT_PERMISSION" {
		t.Fatalf("insufficient permission got (%d, %+v)", recDenied.Code, prob)
	}

	// 2. Query validation errors (format, empty sample_ids, bad from/to, from > to).
	for _, target := range []string{
		"/api/v1/samples/export",
		"/api/v1/samples/export?format=pdf",
		"/api/v1/samples/export?format=csv&sample_ids=,",
		"/api/v1/samples/export?format=csv&sample_ids=A%00B",
		"/api/v1/samples/export?format=csv&sample_ids=A%FFB",
		"/api/v1/samples/export?format=csv&sample_id=",
		"/api/v1/samples/export?format=csv&sample_id=S1&sample_id=%20",
		"/api/v1/samples/export?format=csv&sample_id=S1&sample_ids=",
		"/api/v1/samples/export?format=csv&sample_id=%FF",
		"/api/v1/samples/export?format=csv&sample_id=S%001",
		"/api/v1/samples/export?format=csv&from=2026-99-99",
		"/api/v1/samples/export?format=csv&to=bad",
		"/api/v1/samples/export?format=csv&from=2026-05-20&to=2026-05-01",
		"/api/v1/samples/export?format=csv&region=%FF",
		"/api/v1/samples/export?format=csv&sample_type=bogus",
	} {
		rec := httptest.NewRecorder()
		withIdentity(researcher, baseMux).ServeHTTP(rec, httptest.NewRequest(http.MethodGet, target, nil))
		if rec.Code != http.StatusBadRequest || json.Unmarshal(rec.Body.Bytes(), &prob) != nil ||
			prob.Code != "VALIDATION_ERROR" || rec.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("%s got (%d, %+v)", target, rec.Code, prob)
		}
	}

	for _, target := range []string{
		"/api/v1/samples/export?format=csv&recorded_by=7",
		"/api/v1/samples/export?format=csv&recorded_by=ME",
		"/api/v1/samples/export?format=csv&recorded_by=me&recorded_by=me",
	} {
		rec := httptest.NewRecorder()
		withIdentity(researcher, baseMux).ServeHTTP(rec, httptest.NewRequest(http.MethodGet, target, nil))
		if rec.Code != http.StatusBadRequest || json.Unmarshal(rec.Body.Bytes(), &prob) != nil ||
			prob.Code != "VALIDATION_ERROR" || rec.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("%s got (%d, %+v), want 400 VALIDATION_ERROR", target, rec.Code, prob)
		}
	}

	for _, target := range []string{
		overLimitQuery("/api/v1/samples/export?format=csv", "region"),
		overLimitQuery("/api/v1/samples/export?format=csv", "province"),
		overLimitQuery("/api/v1/samples/export?format=csv", "sub_type"),
	} {
		rec := httptest.NewRecorder()
		withIdentity(researcher, baseMux).ServeHTTP(rec, httptest.NewRequest(http.MethodGet, target, nil))
		if rec.Code != http.StatusBadRequest || json.Unmarshal(rec.Body.Bytes(), &prob) != nil ||
			prob.Code != "VALIDATION_ERROR" || rec.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("%s got (%d, %+v)", target, rec.Code, prob)
		}
	}

	recLimit := httptest.NewRecorder()
	withIdentity(researcher, baseMux).ServeHTTP(recLimit, httptest.NewRequest(http.MethodGet, overLimitQuery("/api/v1/samples/export?format=csv", "region"), nil))
	if json.Unmarshal(recLimit.Body.Bytes(), &prob) != nil || prob.Detail != "invalid query parameter: region accepts at most 20 values" {
		t.Fatalf("limit detail = %+v", prob)
	}

	// 3. Domain error -> HTTP problem mappings (403 SCOPE_FORBIDDEN, 404 NO_RECORDS_TO_EXPORT, 429 + Retry-After, logged 503).
	for _, tc := range []struct {
		err        error
		wantStatus int
		wantCode   string
		retryAfter string
	}{
		{ErrScopeForbidden, http.StatusForbidden, "SCOPE_FORBIDDEN", ""},
		{ErrNoRecordsToExport, http.StatusNotFound, "NO_RECORDS_TO_EXPORT", ""},
		{ErrTooManyExports, http.StatusTooManyRequests, "RATE_LIMIT_EXCEEDED", "1"},
		{errors.New("pg down"), http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE", ""},
	} {
		mux := http.NewServeMux()
		NewHandler(NewService(&stubStore{
			streamFn: func(context.Context, Filter, func([]string) error, func(Row) error) error {
				return tc.err
			},
		}, Config{})).Register(mux, nil)

		rec := httptest.NewRecorder()
		withIdentity(researcher, mux).ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/v1/samples/export?format=csv", nil))
		if rec.Code != tc.wantStatus || json.Unmarshal(rec.Body.Bytes(), &prob) != nil ||
			prob.Code != tc.wantCode || rec.Header().Get("Retry-After") != tc.retryAfter {
			t.Fatalf("err=%v got (%d, %+v) Retry-After=%q, want (%d, %q, %q)", tc.err, rec.Code, prob, rec.Header().Get("Retry-After"), tc.wantStatus, tc.wantCode, tc.retryAfter)
		}
	}
	if !strings.Contains(logBuf.String(), `"export failed"`) {
		t.Fatalf("expected 503 failure log, got %q", logBuf.String())
	}

	// 4. Success CSV & XLSX downloads, repeated + comma-separated sample_ids, and filter forwarding.
	var capturedFilter Filter
	okMux := http.NewServeMux()
	NewHandler(NewService(&stubStore{
		streamFn: func(_ context.Context, f Filter, onToxins func([]string) error, emit func(Row) error) error {
			capturedFilter = f
			if err := onToxins([]string{"DON", "AFB1"}); err != nil {
				return err
			}
			return emit(Row{
				Meta:   [16]string{0: "S1", 2: "Rice", 3: "Central", 4: "Bangkok", 13: "completed"},
				Codes:  []string{"AFB1", "DON"},
				Values: []string{"8", BelowLODText},
			})
		},
	}, Config{Now: fixedNow})).Register(okMux, platform.NewIPRateLimiter(100, 10, 0))

	recCSV := httptest.NewRecorder()
	withIdentity(researcher, okMux).ServeHTTP(recCSV, httptest.NewRequest(
		http.MethodGet,
		"/api/v1/samples/export?format=csv&sample_ids=S1,S2&sample_ids=S3&region=Central&region=%20North&region=Central&sample_type=%20field%20&sample_type=market&sample_type=field&from=2026-05-01&to=2026-05-31",
		nil,
	))
	if recCSV.Code != http.StatusOK || recCSV.Header().Get("Content-Type") != "text/csv; charset=utf-8" ||
		recCSV.Header().Get("Content-Disposition") != `attachment; filename="samples_export_20260522T100000Z.csv"` ||
		recCSV.Header().Get("Cache-Control") != "no-store" || !bytes.HasPrefix(recCSV.Body.Bytes(), utf8BOM) {
		t.Fatalf("unexpected CSV response: code=%d headers=%v", recCSV.Code, recCSV.Header())
	}
	if !slices.Equal(capturedFilter.SampleIDs, []string{"S1", "S2", "S3"}) || !slices.Equal(capturedFilter.Region, []string{"Central", "North"}) ||
		!slices.Equal(capturedFilter.SampleType, []string{"field", "market"}) || capturedFilter.From == nil || capturedFilter.To == nil {
		t.Fatalf("capturedFilter mismatch: %+v", capturedFilter)
	}

	recBlankParts := httptest.NewRecorder()
	withIdentity(researcher, okMux).ServeHTTP(recBlankParts, httptest.NewRequest(
		http.MethodGet, "/api/v1/samples/export?format=csv&sample_ids=A,,B,", nil,
	))
	if recBlankParts.Code != http.StatusOK || !slices.Equal(capturedFilter.SampleIDs, []string{"A", "B"}) {
		t.Fatalf("blank parts of sample_ids got status %d and IDs %q", recBlankParts.Code, capturedFilter.SampleIDs)
	}

	const exactID = "ข้าว/A+B,2569"
	selected := url.Values{"format": {"csv"}, "sample_id": {exactID, "..", ".", exactID, "export"}}
	recSelected := httptest.NewRecorder()
	withIdentity(researcher, okMux).ServeHTTP(recSelected, httptest.NewRequest(
		http.MethodGet, "/api/v1/samples/export?"+selected.Encode(), nil,
	))
	if recSelected.Code != http.StatusOK || !slices.Equal(capturedFilter.SampleIDs, []string{".", "..", "export", exactID}) {
		t.Fatalf("sample_id round trip got status %d and IDs %q", recSelected.Code, capturedFilter.SampleIDs)
	}

	recXLSX := httptest.NewRecorder()
	withIdentity(researcher, okMux).ServeHTTP(recXLSX, httptest.NewRequest(http.MethodGet, "/api/v1/samples/export?format=xlsx", nil))
	if recXLSX.Code != http.StatusOK || recXLSX.Header().Get("Content-Type") != "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" ||
		recXLSX.Header().Get("Content-Disposition") != `attachment; filename="samples_export_20260522T100000Z.xlsx"` {
		t.Fatalf("unexpected XLSX response: code=%d headers=%v", recXLSX.Code, recXLSX.Header())
	}

	// 5. Post-started ErrAuditLog logs alert and finishes cleanly (no panic, no trailing JSON).
	auditFailMux := http.NewServeMux()
	NewHandler(NewService(&stubStore{
		streamFn: func(_ context.Context, _ Filter, onToxins func([]string) error, emit func(Row) error) error {
			if err := onToxins([]string{"AFB1"}); err != nil {
				return err
			}
			return emit(Row{Meta: [16]string{"S1"}, Codes: []string{"AFB1"}, Values: []string{"1"}})
		},
		auditFn: func(context.Context, int64, AuditMetadata) error { return errors.New("audit error") },
	}, Config{Now: fixedNow})).Register(auditFailMux, nil)

	recAuditErr := httptest.NewRecorder()
	withIdentity(researcher, auditFailMux).ServeHTTP(recAuditErr, httptest.NewRequest(http.MethodGet, "/api/v1/samples/export?format=csv", nil))
	if recAuditErr.Code != http.StatusOK || strings.Contains(recAuditErr.Body.String(), "SERVICE_UNAVAILABLE") || !strings.Contains(logBuf.String(), "export audit log failed") {
		t.Fatalf("post-started audit error mismatch: code=%d body=%q log=%q", recAuditErr.Code, recAuditErr.Body.String(), logBuf.String())
	}

	// 6. Mid-stream error after headers sent logs and panics http.ErrAbortHandler through platform.Recover.
	streamAbortMux := http.NewServeMux()
	NewHandler(NewService(&stubStore{
		streamFn: func(_ context.Context, _ Filter, onToxins func([]string) error, emit func(Row) error) error {
			if err := onToxins([]string{"AFB1"}); err != nil {
				return err
			}
			if err := emit(Row{Meta: [16]string{"S1"}, Codes: []string{"AFB1"}, Values: []string{"1"}}); err != nil {
				return err
			}
			return errors.New("mid-stream db crash")
		},
	}, Config{Now: fixedNow})).Register(streamAbortMux, nil)

	recAbort := httptest.NewRecorder()
	var gotPanic any
	func() {
		defer func() { gotPanic = recover() }()
		platform.Recover(slog.Default())(withIdentity(researcher, streamAbortMux)).ServeHTTP(
			recAbort, httptest.NewRequest(http.MethodGet, "/api/v1/samples/export?format=csv", nil),
		)
	}()
	abortErr, ok := gotPanic.(error)
	if !ok || !errors.Is(abortErr, http.ErrAbortHandler) || strings.Contains(recAbort.Body.String(), "INTERNAL_ERROR") ||
		!strings.Contains(logBuf.String(), "export stream aborted") || strings.Contains(logBuf.String(), "http_panic_recovered") {
		t.Fatalf("mid-stream abort mismatch: panic=%v body=%q log=%q", gotPanic, recAbort.Body.String(), logBuf.String())
	}
}

// overLimitQuery returns base with 21 distinct repeated values for key (one more than the test limit of 20).
func overLimitQuery(base, key string) string {
	var b strings.Builder
	b.WriteString(base)
	for i := 0; i <= 20; i++ {
		fmt.Fprintf(&b, "&%s=v%d", key, i)
	}
	return b.String()
}
