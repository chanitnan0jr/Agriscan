package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/csv"
	"encoding/json"
	"errors"
	"fmt"
	"go/ast"
	"go/parser"
	"go/token"
	"io"
	"io/fs"
	"log/slog"
	"mime/multipart"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/agriscan-pro/agriscan/backend/internal/apidoc"
	"github.com/agriscan-pro/agriscan/backend/internal/audit"
	"github.com/agriscan-pro/agriscan/backend/internal/auth"
	"github.com/agriscan-pro/agriscan/backend/internal/dashboard"
	"github.com/agriscan-pro/agriscan/backend/internal/export"
	"github.com/agriscan-pro/agriscan/backend/internal/ingestion"
	"github.com/agriscan-pro/agriscan/backend/internal/platform"
	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
	"github.com/agriscan-pro/agriscan/backend/internal/samples"
	"github.com/agriscan-pro/agriscan/backend/internal/testdb"
	"github.com/agriscan-pro/agriscan/backend/internal/users"
	"github.com/agriscan-pro/agriscan/backend/internal/weather"
)

const testSyntheticDSN = "postgres://agriscan:agriscan@127.0.0.1:5436/agriscan?sslmode=disable"

type stubSamplesStore struct{}

func (stubSamplesStore) List(context.Context, samples.ListFilter) ([]samples.SampleListItem, int64, samples.StatusCounts, error) {
	return nil, 0, samples.StatusCounts{}, nil
}

func (stubSamplesStore) GetBySampleID(context.Context, string) (samples.SampleDetail, error) {
	return samples.SampleDetail{}, samples.ErrNotFound
}

func (stubSamplesStore) ListFilterOptions(context.Context, rbac.ScopeFilter) (samples.FilterOptions, error) {
	return samples.FilterOptions{}, nil
}

func (stubSamplesStore) CreateSample(context.Context, samples.CreateInput, int64) (samples.SampleDetail, error) {
	return samples.SampleDetail{}, nil
}

func (stubSamplesStore) UpdateSample(context.Context, string, rbac.ScopeFilter, samples.SamplePatch) (samples.SampleDetail, error) {
	return samples.SampleDetail{}, nil
}

func (stubSamplesStore) DeleteSample(context.Context, string, rbac.ScopeFilter) error { return nil }

func (stubSamplesStore) DeleteSamples(context.Context, []string, rbac.ScopeFilter) error { return nil }

func (stubSamplesStore) AdvanceProcess(context.Context, string, rbac.ScopeFilter, samples.ProcessStepInput) (samples.SampleDetail, error) {
	return samples.SampleDetail{}, nil
}

func (stubSamplesStore) ReverseProcess(context.Context, string, rbac.ScopeFilter, samples.ProcessStepReversalInput) (samples.SampleDetail, error) {
	return samples.SampleDetail{}, nil
}

// testHandlers wires every module without a database, for tests that only need the routes.
func testHandlers(t *testing.T) appHandlers {
	t.Helper()
	signer, err := platform.NewHMACSigner("test-secret-for-wiring-check-32-chars")
	if err != nil {
		t.Fatal(err)
	}
	return appHandlers{
		auth:      auth.NewHandler(auth.NewService(nil, auth.NewTokenManager(signer), nil, auth.Config{}), false),
		samples:   samples.NewHandler(samples.NewService(stubSamplesStore{}, samples.Config{MaxFilterValues: 20})),
		users:     users.NewHandler(users.NewService(nil, users.Config{})),
		audit:     audit.NewHandler(audit.NewService(nil)),
		ingestion: ingestion.NewHandler(ingestion.NewService(nil, signer, ingestion.Config{})),
		export:    export.NewHandler(export.NewService(nil, export.Config{})),
		dashboard: dashboard.NewHandler(dashboard.NewService(nil, 20)),
		weather:   weather.NewHandler(weather.NewService(nil, nil, weather.Config{})),
	}
}

func TestHealthAndWiring(t *testing.T) {
	t.Parallel()
	logger := slog.New(slog.NewJSONHandler(io.Discard, nil))
	okPing := func(context.Context) error { return nil }
	failPing := func(context.Context) error { return errors.New("down") }

	for _, tc := range []struct {
		name       string
		ping       func(context.Context) error
		secret     string
		header     string
		wantStatus int
		wantCT     string
		wantCode   string
	}{
		{"ok", okPing, "", "", http.StatusOK, "application/json", ""},
		{"db down", failPing, "", "", http.StatusServiceUnavailable, platform.ProblemContentType, "SERVICE_UNAVAILABLE"},
		{"origin rejected", okPing, "s3cr3t", "", http.StatusForbidden, platform.ProblemContentType, "ORIGIN_VERIFY_FAILED"},
		{"origin accepted", okPing, "s3cr3t", "s3cr3t", http.StatusOK, "application/json", ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			req := httptest.NewRequest(http.MethodGet, "/health", nil)
			if tc.header != "" {
				req.Header.Set(platform.HeaderOriginVerify, tc.header)
			}
			rec := httptest.NewRecorder()
			newHandler(tc.ping, tc.secret, logger, testHandlers(t)).ServeHTTP(rec, req)
			if rec.Code != tc.wantStatus || rec.Header().Get("Content-Type") != tc.wantCT ||
				rec.Header().Get("X-Content-Type-Options") != "nosniff" ||
				rec.Header().Get("X-Frame-Options") != "DENY" ||
				rec.Header().Get("Referrer-Policy") != "no-referrer" {
				t.Fatalf("got (%d, %q) headers=%v, want (%d, %q) + security headers", rec.Code, rec.Header().Get("Content-Type"), rec.Header(), tc.wantStatus, tc.wantCT)
			}
			if tc.wantStatus == http.StatusOK {
				var okBody map[string]string
				if err := json.Unmarshal(rec.Body.Bytes(), &okBody); err != nil || okBody["status"] != "ok" || rec.Header().Get("Cache-Control") != "no-store" {
					t.Fatalf("unexpected healthy body=%+v cc=%q err=%v", okBody, rec.Header().Get("Cache-Control"), err)
				}
			} else {
				var prob platform.Problem
				if err := json.Unmarshal(rec.Body.Bytes(), &prob); err != nil || prob.Code != tc.wantCode {
					t.Fatalf("unexpected problem=%+v err=%v, want code=%q", prob, err, tc.wantCode)
				}
			}
		})
	}

	// Verify all 6 feature modules register their routes cleanly.
	wired := newHandler(okPing, "", logger, testHandlers(t))
	for _, target := range []string{
		"/api/v1/auth/me",
		"/api/v1/samples",
		"/api/v1/sample-filter-options",
		"/api/v1/samples/export?format=csv",
		"/api/v1/import-templates?mode=create&format=csv",
		"/api/v1/dashboard",
		"/api/v1/dashboard/weather",
	} {
		rec := httptest.NewRecorder()
		wired.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, target, nil))
		var prob platform.Problem
		if rec.Code != http.StatusUnauthorized || json.Unmarshal(rec.Body.Bytes(), &prob) != nil || prob.Code != "MISSING_TOKEN" {
			t.Fatalf("route %s got (%d, %+v), want 401 MISSING_TOKEN", target, rec.Code, prob)
		}
	}

	// Verify /api/v1/samples/export is not shadowed by /api/v1/samples/{sample_id}.
	for _, tc := range []struct {
		target     string
		wantStatus int
		wantCode   string
	}{
		{"/api/v1/samples/export?format=pdf", http.StatusBadRequest, "VALIDATION_ERROR"},
		{"/api/v1/samples/LAB-2026-001", http.StatusNotFound, "RESOURCE_NOT_FOUND"},
	} {
		req := httptest.NewRequest(http.MethodGet, tc.target, nil)
		req = req.WithContext(rbac.WithIdentity(req.Context(), rbac.Identity{UserID: 1, Role: rbac.RoleResearcher}))
		rec := httptest.NewRecorder()
		wired.ServeHTTP(rec, req)
		var prob platform.Problem
		if rec.Code != tc.wantStatus || json.Unmarshal(rec.Body.Bytes(), &prob) != nil || prob.Code != tc.wantCode {
			t.Fatalf("precedence %s got (%d, %+v), want (%d, %q)", tc.target, rec.Code, prob, tc.wantStatus, tc.wantCode)
		}
	}
}

func TestStrictURLThroughMiddleware(t *testing.T) {
	t.Parallel()
	for _, route := range []struct {
		path, escapeQuery, semicolonQuery string
		role                              rbac.Role
	}{
		{"/api/v1/audit-logs", "action=%ZZ", "action=a;b", rbac.RoleAdministrator},
		{"/api/v1/dashboard", "region=%ZZ", "region=a;b", rbac.RoleResearcher},
		{"/api/v1/dashboard/weather", "region=%ZZ", "region=a;b", rbac.RoleResearcher},
		{"/api/v1/samples", "from=2026-01-01&region=%ZZ", "from=2026-01-01&region=a;b", rbac.RoleResearcher},
		{"/api/v1/sample-details", "sample_id=%ZZ", "sample_id=S1&sample_id=a;b", rbac.RoleAdministrator},
		{"/api/v1/samples/export", "format=csv&sample_id=%ZZ", "format=csv&sample_id=a;b", rbac.RoleResearcher},
		{"/api/v1/users", "search=%ZZ", "search=a;b", rbac.RoleAdministrator},
		{"/api/v1/import-templates", "mode=create&format=csv&sub_type=%ZZ", "mode=create&format=csv&sub_type=a;b", rbac.RoleResearcher},
		{"/api/v1/imports", "status=%ZZ", "status=a;b", rbac.RoleResearcher},
		{"/api/v1/auth/google/start", "redirect_to=%ZZ", "redirect_to=a;b", rbac.RoleGuest},
		{"/api/v1/auth/google/callback", "state=state&code=code&extra=%ZZ", "state=state&code=code&extra=a;b", rbac.RoleGuest},
	} {
		t.Run(route.path, func(t *testing.T) {
			for _, query := range []string{route.escapeQuery, route.semicolonQuery} {
				req := httptest.NewRequest(http.MethodGet, route.path+"?"+query, nil)
				req = req.WithContext(rbac.WithIdentity(req.Context(), rbac.Identity{UserID: 1, Role: route.role}))
				req.Header.Set(platform.HeaderOriginVerify, "test-origin")
				assertQueryProblemThroughMiddleware(t, req, http.StatusBadRequest, "VALIDATION_ERROR")
			}
		})
	}
	t.Run("origin before query before authentication", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/health?filter=%ZZ", nil)
		req.Header.Set("Authorization", "malformed")
		assertQueryProblemThroughMiddleware(t, req, http.StatusForbidden, "ORIGIN_VERIFY_FAILED")
		req.Header.Set(platform.HeaderOriginVerify, "test-origin")
		assertQueryProblemThroughMiddleware(t, req, http.StatusBadRequest, "VALIDATION_ERROR")
	})
	t.Run("text that the database cannot take", func(t *testing.T) {
		for _, target := range []string{"/api/v1/samples?search=a%00", "/api/v1/samples/A%00", "/api/v1/dashboard?province=%FF"} {
			req := httptest.NewRequest(http.MethodGet, target, nil)
			req.Header.Set(platform.HeaderOriginVerify, "test-origin")
			assertQueryProblemThroughMiddleware(t, req, http.StatusBadRequest, "VALIDATION_ERROR")
		}
	})
	t.Run("valid samples query", func(t *testing.T) {
		h := newHandler(func(context.Context) error { return nil }, "test-origin", slog.New(slog.NewJSONHandler(io.Discard, nil)), testHandlers(t))
		req := httptest.NewRequest(http.MethodGet, "/api/v1/samples?region=เหนือ&region=Central&search=A%2BB", nil)
		req = req.WithContext(rbac.WithIdentity(req.Context(), rbac.Identity{UserID: 1, Role: rbac.RoleResearcher}))
		req.Header.Set(platform.HeaderOriginVerify, "test-origin")
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("valid query got %d %s", rec.Code, rec.Body.String())
		}
	})
}

func assertQueryProblemThroughMiddleware(t *testing.T, req *http.Request, status int, code string) {
	t.Helper()
	var logs bytes.Buffer
	h := newHandler(func(context.Context) error { return nil }, "test-origin", slog.New(slog.NewJSONHandler(&logs, nil)), testHandlers(t))
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	var prob platform.Problem
	requestID := rec.Header().Get(platform.HeaderRequestID)
	if err := json.Unmarshal(rec.Body.Bytes(), &prob); err != nil || rec.Code != status || prob.Status != status || prob.Code != code ||
		requestID == "" || prob.RequestID != requestID || rec.Header().Get("Content-Type") != platform.ProblemContentType ||
		rec.Header().Get("Cache-Control") != "no-store" || rec.Header().Get("X-Content-Type-Options") != "nosniff" ||
		rec.Header().Get("X-Frame-Options") != "DENY" || rec.Header().Get("Referrer-Policy") != "no-referrer" ||
		rec.Header().Get("Location") != "" || len(rec.Result().Cookies()) != 0 {
		t.Errorf("%s: got %d %s, headers %v; want %d %s with request ID and security headers, no redirect or cookies",
			req.URL, rec.Code, rec.Body.String(), rec.Header(), status, code)
	}
	var access struct {
		Message   string `json:"msg"`
		Status    int    `json:"status"`
		RequestID string `json:"request_id"`
		Path      string `json:"path"`
	}
	if err := json.Unmarshal(logs.Bytes(), &access); err != nil || access.Message != "http_request" || access.Status != status ||
		access.RequestID != requestID || access.Path != req.URL.Path {
		t.Errorf("%s: unexpected access log %s", req.URL, logs.String())
	}
}

func TestResolvePort(t *testing.T) {
	t.Parallel()

	for _, tc := range []struct {
		raw     string
		want    int
		wantErr bool
	}{
		{"", 8080, false},
		{":9090", 9090, false},
		{"65535", 65535, false},
		{"1", 1, false},
		{"0", 0, true},
		{"65536", 0, true},
		{"not-a-port", 0, true},
	} {
		got, err := resolvePort(tc.raw)
		if (err != nil) != tc.wantErr || (!tc.wantErr && got != tc.want) {
			t.Errorf("resolvePort(%q) = (%d, %v), want (%d, wantErr=%v)", tc.raw, got, err, tc.want, tc.wantErr)
		}
	}
}

func TestRunAndMainCLI(t *testing.T) {
	ctx := t.Context()

	if err := run(ctx, nil); err == nil || !strings.Contains(err.Error(), "usage:") {
		t.Fatalf("expected usage error, got %v", err)
	}
	if err := run(ctx, []string{"unknown-cmd"}); err == nil || !strings.Contains(err.Error(), "unknown command") {
		t.Fatalf("expected unknown command error, got %v", err)
	}

	if err := run(ctx, []string{"create-admin"}); err == nil || err.Error() != createAdminUsage {
		t.Fatalf("create-admin must be wired to its command, got %v", err)
	}
	if err := run(ctx, []string{"import-legacy", "-nope"}); err == nil || err.Error() != importLegacyUsage {
		t.Fatalf("import-legacy must be wired to its command, got %v", err)
	}

	origArgs := os.Args
	origExit := exitFunc
	t.Cleanup(func() {
		os.Args = origArgs
		exitFunc = origExit
	})

	var exitCode int
	exitFunc = func(code int) { exitCode = code }
	os.Args = []string{"agriscan"}
	main()
	if exitCode != 1 {
		t.Fatalf("expected exitCode=1, got %d", exitCode)
	}

	// Clean success path of main() using ephemeral httptest health server.
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet || r.URL.Path != "/health" {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		w.WriteHeader(http.StatusOK)
	}))
	defer srv.Close()
	_, srvPort, _ := net.SplitHostPort(srv.Listener.Addr().String())
	t.Setenv("PORT", srvPort)
	t.Setenv("ORIGIN_VERIFY_SECRET", "")
	exitCode = 0
	os.Args = []string{"agriscan", "healthcheck"}
	main()
	if exitCode != 0 {
		t.Fatalf("expected clean main() healthcheck exitCode=0, got %d", exitCode)
	}
}

func TestRunHealthcheck(t *testing.T) {
	ctx := t.Context()

	t.Setenv("PORT", "not-a-port")
	if err := run(ctx, []string{"healthcheck"}); err == nil || !strings.Contains(err.Error(), "invalid PORT") {
		t.Fatalf("expected invalid PORT error, got %v", err)
	}

	// Unreachable loopback listener -> network dial error.
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen ephemeral: %v", err)
	}
	_, closedPort, _ := net.SplitHostPort(ln.Addr().String())
	_ = ln.Close()
	t.Setenv("PORT", closedPort)
	if err := runHealthcheck(ctx); err == nil {
		t.Fatal("expected network error on closed port")
	}

	status := http.StatusOK
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet || r.URL.Path != "/health" {
			t.Errorf("unexpected healthcheck request %s %s", r.Method, r.URL.Path)
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		if r.Header.Get(platform.HeaderOriginVerify) != "hc-secret" {
			w.WriteHeader(http.StatusForbidden)
			return
		}
		w.WriteHeader(status)
	}))
	defer srv.Close()

	_, srvPort, _ := net.SplitHostPort(srv.Listener.Addr().String())
	t.Setenv("PORT", srvPort)
	for _, secret := range []string{"hc-secret", " hc-secret\n"} {
		t.Setenv("ORIGIN_VERIFY_SECRET", secret)
		if err := run(ctx, []string{"healthcheck"}); err != nil {
			t.Fatalf("expected healthy check with secret %q to pass, got %v", secret, err)
		}
	}

	status = http.StatusServiceUnavailable
	if err := runHealthcheck(ctx); err == nil || !strings.Contains(err.Error(), "status 503") {
		t.Fatalf("expected status 503 error, got %v", err)
	}

	t.Setenv("ORIGIN_VERIFY_SECRET", " \n")
	if err := runHealthcheck(ctx); err == nil || !strings.Contains(err.Error(), "invalid ORIGIN_VERIFY_SECRET") {
		t.Fatalf("expected a refused blank secret, got %v", err)
	}
}

func TestRunServe(t *testing.T) {
	t.Setenv("DATABASE_URL", "")
	if err := run(t.Context(), []string{"serve"}); err == nil || !strings.Contains(err.Error(), "DATABASE_URL is required") {
		t.Fatalf("expected missing DATABASE_URL error, got %v", err)
	}

	t.Setenv("DATABASE_URL", testSyntheticDSN)
	t.Setenv("PORT", "99999")
	if err := runServe(t.Context()); err == nil || !strings.Contains(err.Error(), "invalid PORT") {
		t.Fatalf("expected invalid PORT error, got %v", err)
	}

	t.Setenv("PORT", "")
	for _, tc := range []struct{ name, value string }{
		{"WEATHER_MAX_WINDOW_DAYS", "0"},
		{"WEATHER_MAX_WINDOW_DAYS", "367"},
		{"WEATHER_MAX_WINDOW_DAYS", "abc"},
		{"SAMPLES_MAX_FILTER_VALUES", "0"},
		{"SAMPLES_MAX_FILTER_VALUES", "x"},
		{"SAMPLES_MAX_DELETE", "0"},
		{"SAMPLES_MAX_DELETE", "251"},
		{"SAMPLES_MAX_DELETE", "x"},
		{"ORIGIN_VERIFY_SECRET", "  "},
	} {
		t.Setenv(tc.name, tc.value)
		if err := runServe(t.Context()); err == nil || !strings.Contains(err.Error(), "invalid "+tc.name) {
			t.Fatalf("expected invalid %s error for %q, got %v", tc.name, tc.value, err)
		}
		t.Setenv(tc.name, "")
	}

	for _, badSecret := range []string{"", "too-short"} {
		t.Setenv("JWT_SECRET", badSecret)
		if err := runServe(t.Context()); err == nil || !strings.Contains(err.Error(), "init token signer") {
			t.Fatalf("expected init token signer error for %q, got %v", badSecret, err)
		}
	}

	t.Setenv("DATABASE_URL", "://invalid-dsn")
	t.Setenv("JWT_SECRET", "valid-test-jwt-secret-at-least-32-chars")
	if err := runServe(t.Context()); err == nil || !strings.Contains(err.Error(), "connect db") {
		t.Fatalf("expected connect db error, got %v", err)
	}

	t.Setenv("SMTP_HOST", "smtp.example.test")
	if err := runServe(t.Context()); err == nil || !strings.Contains(err.Error(), "invalid MAIL_FROM") {
		t.Fatalf("expected invalid MAIL_FROM error, got %v", err)
	}
	t.Setenv("SMTP_HOST", "")

	t.Setenv("DATABASE_URL", testSyntheticDSN)
	t.Setenv("PORT", "")
	t.Setenv("BACKUP_REQUEST_FILE", filepath.Join(t.TempDir(), "request"))
	t.Setenv("BACKUP_DEBOUNCE", "never")
	if err := runServe(t.Context()); err == nil || !strings.Contains(err.Error(), "invalid BACKUP_DEBOUNCE") {
		t.Fatalf("expected invalid BACKUP_DEBOUNCE error, got %v", err)
	}
	t.Setenv("BACKUP_REQUEST_FILE", "")
	t.Setenv("BACKUP_DEBOUNCE", "")

	// Bind occupied TCP port so ListenAndServe returns an immediate bind error via errCh without touching PG or sleeping.
	busyLn, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen busy port: %v", err)
	}
	defer func() { _ = busyLn.Close() }()
	_, busyPort, _ := net.SplitHostPort(busyLn.Addr().String())
	t.Setenv("DATABASE_URL", testSyntheticDSN)
	t.Setenv("JWT_SECRET", "valid-test-jwt-secret-at-least-32-chars")
	t.Setenv("PORT", busyPort)
	if err := runServe(t.Context()); err == nil {
		t.Fatal("expected ListenAndServe bind error on occupied port")
	}

	// Clean startup on 127.0.0.1 / ephemeral port + deterministic graceful shutdown.
	// Use cancelled-after-startup context; occupy no port by pre-finding free ephemeral port, then cancelling right after /health responds!
	freeLn, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen free port: %v", err)
	}
	_, freePort, _ := net.SplitHostPort(freeLn.Addr().String())
	_ = freeLn.Close()

	t.Setenv("PORT", freePort)
	t.Setenv("ORIGIN_VERIFY_SECRET", " edge\n")
	srvCtx, cancel := context.WithCancel(t.Context())
	doneCh := make(chan error, 1)
	go func() {
		doneCh <- runServe(srvCtx)
	}()

	// Poll health endpoint up to 2s instead of fixed blind sleep so race/CI runs are deterministic.
	health := func(secret string) int {
		req, _ := http.NewRequestWithContext(t.Context(), http.MethodGet, "http://127.0.0.1:"+freePort+"/health", nil)
		req.Header.Set(platform.HeaderOriginVerify, secret)
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			return 0
		}
		_ = resp.Body.Close()
		return resp.StatusCode
	}
	deadline := time.Now().Add(2 * time.Second)
	status := 0
	for status == 0 && time.Now().Before(deadline) {
		time.Sleep(10 * time.Millisecond)
		status = health("edge")
	}
	wrongSecret := health("other")
	cancel()
	if err := <-doneCh; err != nil {
		t.Fatalf("expected clean graceful shutdown, got %v", err)
	}
	if status == 0 || status == http.StatusForbidden || wrongSecret != http.StatusForbidden {
		t.Fatalf("health with the trimmed secret = %d, with another one = %d; want only the second refused", status, wrongSecret)
	}
}

func TestOpenPoolTurnsJITOff(t *testing.T) {
	_, dsn := testdb.New(t)
	ctx := t.Context()

	pool, err := openPool(ctx, dsn)
	if err != nil {
		t.Fatalf("openPool: %v", err)
	}
	t.Cleanup(pool.Close)
	var jit string
	if err := pool.QueryRow(ctx, "SHOW jit").Scan(&jit); err != nil || jit != "off" {
		t.Fatalf("SHOW jit = %q, err=%v, want off", jit, err)
	}

	on, err := openPool(ctx, dsn+"&jit=on")
	if err != nil {
		t.Fatalf("openPool with jit=on: %v", err)
	}
	t.Cleanup(on.Close)
	if err := on.QueryRow(ctx, "SHOW jit").Scan(&jit); err != nil || jit != "on" {
		t.Fatalf("SHOW jit with jit=on in the DSN = %q, err=%v, want on", jit, err)
	}

	if _, err := openPool(ctx, "://invalid-dsn"); err == nil {
		t.Fatal("expected a parse error for an invalid DSN")
	}
}

func TestResolveBoundedInt(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		raw     string
		want    int
		wantErr bool
	}{
		{"", 30, false},
		{"  ", 30, false},
		{"1", 1, false},
		{" 366 ", 366, false},
		{"0", 0, true},
		{"367", 0, true},
		{"1.5", 0, true},
	} {
		got, err := resolveBoundedInt("X", tc.raw, 30, 1, 366)
		if got != tc.want || (err != nil) != tc.wantErr {
			t.Errorf("resolveBoundedInt(%q) = (%d, %v), want (%d, wantErr=%v)", tc.raw, got, err, tc.want, tc.wantErr)
		}
		if err != nil && !strings.Contains(err.Error(), "invalid X") {
			t.Errorf("error should name variable: %v", err)
		}
	}
}

// TestAccountFlowThroughRealMux drives account management through the handler chain that serves production,
// on a throwaway schema, and checks that no response, log line or audit row carries a password or a hash.
func TestAccountFlowThroughRealMux(t *testing.T) {
	pool, _ := testdb.New(t)
	ctx := t.Context()
	signer, err := platform.NewHMACSigner("test-secret-for-account-flow-32-chars")
	if err != nil {
		t.Fatalf("NewHMACSigner: %v", err)
	}
	var logs bytes.Buffer
	usersSvc := users.NewService(users.NewPGStore(pool), users.Config{})
	h := newHandler(pool.Ping, "", slog.New(slog.NewJSONHandler(&logs, nil)), appHandlers{
		auth:      auth.NewHandler(auth.NewService(auth.NewPGStore(pool), auth.NewTokenManager(signer), nil, auth.Config{}), false),
		samples:   samples.NewHandler(samples.NewService(samples.NewPGStore(pool), samples.Config{MaxFilterValues: 20})),
		users:     users.NewHandler(usersSvc),
		ingestion: ingestion.NewHandler(ingestion.NewService(nil, signer, ingestion.Config{})),
		export:    export.NewHandler(export.NewService(nil, export.Config{})),
		dashboard: dashboard.NewHandler(dashboard.NewService(nil, 20)),
		weather:   weather.NewHandler(weather.NewService(nil, nil, weather.Config{})),
	})

	// secrets are every password used; bodies are every response except the two that show a temporary password.
	var secrets, bodies []string
	requests := 0
	call := func(method, target, token, body string, wantStatus int, wantCode string) map[string]any {
		t.Helper()
		req := httptest.NewRequest(method, target, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		requests++
		req.RemoteAddr = fmt.Sprintf("198.51.100.%d:1000", requests) // one login rate-limit bucket per request
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		var got map[string]any
		_ = json.Unmarshal(rec.Body.Bytes(), &got)
		if rec.Code != wantStatus || (wantCode != "" && got["code"] != wantCode) {
			t.Fatalf("%s %s = %d %s, want %d %s", method, target, rec.Code, rec.Body.String(), wantStatus, wantCode)
		}
		if _, issued := got["temporary_password"]; !issued {
			bodies = append(bodies, rec.Body.String())
		}
		return got
	}
	login := func(email, password string) string {
		t.Helper()
		got := call("POST", "/api/v1/auth/login", "", fmt.Sprintf(`{"email":%q,"password":%q}`, email, password), 200, "")
		return got["access_token"].(string)
	}
	choose := func(token, current, next string) string {
		t.Helper()
		secrets = append(secrets, next)
		got := call("POST", "/api/v1/auth/password", token, fmt.Sprintf(`{"current_password":%q,"new_password":%q}`, current, next), 200, "")
		return got["access_token"].(string)
	}

	first, err := usersSvc.CreateFirstAdmin(ctx, "boss@lab.th", "Boss")
	if err != nil {
		t.Fatalf("first admin: %v", err)
	}
	secrets = append(secrets, first.TemporaryPassword)
	admin := choose(login("boss@lab.th", first.TemporaryPassword), first.TemporaryPassword, "admin-own-passphrase-1")

	created := call("POST", "/api/v1/users", admin, `{"email":"new@lab.th","name":"Newcomer","role":"researcher"}`, 201, "")
	temp := created["temporary_password"].(string)
	id := int(created["user"].(map[string]any)["id"].(float64))
	secrets = append(secrets, temp)
	session := call("POST", "/api/v1/auth/login", "", fmt.Sprintf(`{"email":"new@lab.th","password":%q}`, temp), 200, "")
	if session["user"].(map[string]any)["must_change_password"] != true {
		t.Fatalf("session = %v", session["user"])
	}
	gated := session["access_token"].(string)

	for _, tc := range []struct{ method, target string }{
		{"GET", "/api/v1/samples"}, {"GET", "/api/v1/users"}, {"GET", "/api/v1/dashboard/summary"}, {"GET", "/health"},
		{"GET", "/api/v1/does-not-exist"}, {"GET", "/api/v1/auth"}, {"GET", "/api/v1/authx/me"},
		{"GET", "/api/v1/auth/../samples"}, {"GET", "/api/v1/auth/%2e%2e/samples"}, {"GET", "/api/v1/auth/..%2Fsamples"},
		{"GET", "/api/v1/samples/%2E%2E%2Fauth%2Fme"}, {"PATCH", "/api/v1/samples/%2E%2E%2Fauth%2Fme"}, {"GET", "//api/v1/samples"},
	} {
		call(tc.method, tc.target, gated, "", 403, "PASSWORD_CHANGE_REQUIRED")
	}
	call("GET", "/api/v1/auth/me", gated, "", 200, "")
	call("GET", "/api/v1/auth/account", gated, "", 200, "")
	call("PATCH", "/api/v1/auth/account", gated, `{"name":"Newcomer N"}`, 200, "")
	call("GET", "/api/v1/auth/nothing-here", gated, "", 404, "")
	call("POST", "/api/v1/auth/password", gated, fmt.Sprintf(`{"current_password":%q,"new_password":"short"}`, temp), 422, "PASSWORD_INVALID")

	own := choose(gated, temp, "newcomer-own-passphrase-2")
	call("GET", "/api/v1/samples", own, "", 200, "")
	call("GET", "/api/v1/auth/me", gated, "", 401, "INVALID_TOKEN")
	call("GET", "/api/v1/users", own, "", 403, "INSUFFICIENT_PERMISSION")
	call("GET", "/api/v1/users", "", "", 401, "MISSING_TOKEN")
	call("GET", "/api/v1/users", admin, "", 200, "")

	reset := call("POST", fmt.Sprintf("/api/v1/users/%d/reset-password", id), admin, "", 200, "")
	secrets = append(secrets, reset["temporary_password"].(string))
	call("GET", "/api/v1/samples", own, "", 401, "INVALID_TOKEN")
	updatedAt := reset["user"].(map[string]any)["updated_at"].(string)
	// The user signs in and out after the administrator read the account; the edit must still be accepted.
	leaving := login("new@lab.th", reset["temporary_password"].(string))
	call("POST", "/api/v1/auth/logout", leaving, "", 204, "")
	call("GET", "/api/v1/auth/me", leaving, "", 401, "INVALID_TOKEN")
	call("PATCH", fmt.Sprintf("/api/v1/users/%d", id), admin, fmt.Sprintf(`{"updated_at":%q,"is_active":false}`, updatedAt), 200, "")

	var audit string
	var actions []string
	err = pool.QueryRow(ctx, `SELECT string_agg(metadata::text || action || resource_id, ' '), array_agg(DISTINCT action) FROM audit_logs`).Scan(&audit, &actions)
	if err != nil || len(actions) != 7 {
		t.Fatalf("audit actions = %v err=%v", actions, err)
	}
	var hashes []string
	if err := pool.QueryRow(ctx, `SELECT array_agg(password_hash) FROM users`).Scan(&hashes); err != nil || len(hashes) != 2 {
		t.Fatalf("hashes = %d err=%v", len(hashes), err)
	}
	seen := strings.Join(bodies, "\n") + logs.String() + audit
	for _, secret := range append(append(secrets, hashes...), "$argon2") {
		if strings.Contains(seen, secret) {
			t.Fatalf("a password or hash leaked into a response, log line or audit row: %q", secret)
		}
	}
	if !strings.Contains(logs.String(), "http_request") {
		t.Fatal("expected request log lines to be checked")
	}
}

// registeredRoutes reads every pattern passed to mux.Handle or mux.HandleFunc in the backend's sources,
// because ServeMux cannot list what it holds.
func registeredRoutes(t *testing.T) []string {
	t.Helper()
	var patterns []string
	collect := func(n ast.Node) bool {
		call, ok := n.(*ast.CallExpr)
		if !ok {
			return true
		}
		if fun, ok := call.Fun.(*ast.SelectorExpr); !ok || (fun.Sel.Name != "Handle" && fun.Sel.Name != "HandleFunc") || len(call.Args) != 2 {
			return true
		}
		lit, ok := call.Args[0].(*ast.BasicLit)
		if !ok {
			t.Errorf("a route pattern is not a string literal; this test cannot see it: %v", call.Args[0])
			return true
		}
		pattern, err := strconv.Unquote(lit.Value)
		if err != nil {
			t.Fatalf("unquote %s: %v", lit.Value, err)
		}
		patterns = append(patterns, pattern)
		return true
	}
	for _, root := range []string{".", "../../internal"} {
		err := filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
			if err != nil || d.IsDir() || !strings.HasSuffix(path, ".go") || strings.HasSuffix(path, "_test.go") {
				return err
			}
			file, err := parser.ParseFile(token.NewFileSet(), path, nil, 0)
			if err == nil {
				ast.Inspect(file, collect)
			}
			return err
		})
		if err != nil {
			t.Fatalf("scan %s: %v", root, err)
		}
	}
	return patterns
}

type documentedOperation struct {
	Actions []string `json:"x-rbac-actions"`
	Access  string   `json:"x-access"`
	Limit   *struct {
		Burst int `json:"burst"`
	} `json:"x-rate-limit"`
}

// documentedOperations returns "METHOD /path" as written in openapi.json.
func documentedOperations(t *testing.T) map[string]documentedOperation {
	t.Helper()
	var doc struct {
		Paths map[string]map[string]documentedOperation `json:"paths"`
	}
	if err := json.Unmarshal(apidoc.Spec(), &doc); err != nil {
		t.Fatalf("openapi.json: %v", err)
	}
	ops := map[string]documentedOperation{}
	for path, methods := range doc.Paths {
		for method, op := range methods {
			ops[strings.ToUpper(method)+" "+path] = op
		}
	}
	return ops
}

// routeRequest builds a request for a documented operation, filling path parameters with 1.
func routeRequest(key string) *http.Request {
	method, path, _ := strings.Cut(key, " ")
	return httptest.NewRequest(method, regexp.MustCompile(`\{\w+\}`).ReplaceAllString(path, "1"), nil)
}

func TestOpenAPIMatchesRoutes(t *testing.T) {
	t.Parallel()
	mux := newMux(func(context.Context) error { return nil }, "", slog.New(slog.DiscardHandler), testHandlers(t))
	ops := documentedOperations(t)
	for key := range ops {
		if _, pattern := mux.Handler(routeRequest(key)); pattern != key {
			t.Errorf("documented %q is served by %q", key, pattern)
		}
	}
	routes := registeredRoutes(t)
	for _, route := range routes {
		if _, ok := ops[route]; !ok {
			t.Errorf("registered route %q is not in openapi.json", route)
		}
	}
	if len(routes) != len(ops) {
		t.Errorf("%d routes registered, %d documented", len(routes), len(ops))
	}
}

// The access rules in the document are checked against what the routes answer, without reaching a store.
func TestOpenAPIAccessRules(t *testing.T) {
	t.Parallel()
	handlers := testHandlers(t)
	for key, op := range documentedOperations(t) {
		mux := newMux(func(context.Context) error { return nil }, "", slog.New(slog.DiscardHandler), handlers)
		rec := httptest.NewRecorder()
		if op.Access == "signed_in" || op.Access == "permission" {
			mux.ServeHTTP(rec, routeRequest(key))
			if rec.Code != http.StatusUnauthorized || !strings.Contains(rec.Body.String(), `"MISSING_TOKEN"`) {
				t.Errorf("%s as guest: %d %s", key, rec.Code, rec.Body)
			}
		}
		if op.Access == "permission" {
			req := routeRequest(key)
			rec = httptest.NewRecorder()
			mux.ServeHTTP(rec, req.WithContext(rbac.WithIdentity(req.Context(), rbac.Identity{UserID: 1, Role: rbac.RoleUser})))
			if rec.Code != http.StatusForbidden || !strings.Contains(rec.Body.String(), `"INSUFFICIENT_PERMISSION"`) {
				t.Errorf("%s as user: %d %s", key, rec.Code, rec.Body)
			}
		}
		researcherMay := slices.ContainsFunc(op.Actions, func(a string) bool {
			_, ok := rbac.Resolve(rbac.RoleResearcher, rbac.Action(a))
			return ok
		})
		if op.Access == "permission" && !researcherMay {
			req := routeRequest(key)
			rec = httptest.NewRecorder()
			mux.ServeHTTP(rec, req.WithContext(rbac.WithIdentity(req.Context(), rbac.Identity{UserID: 1, Role: rbac.RoleResearcher})))
			if rec.Code != http.StatusForbidden {
				t.Errorf("%s as researcher: %d %s", key, rec.Code, rec.Body)
			}
		}
	}
}

// Each route answers 429 exactly after the burst the document gives it; a fresh mux has full buckets.
// The Google sign-in routes are opened by navigation and redirect with the code instead.
func TestOpenAPIRateLimits(t *testing.T) {
	t.Parallel()
	handlers := testHandlers(t)
	for key, op := range documentedOperations(t) {
		mux := newMux(func(context.Context) error { return nil }, "", slog.New(slog.DiscardHandler), handlers)
		tries, burst := 40, 0
		if op.Limit != nil {
			burst = op.Limit.Burst
		}
		allowed := 0
		for range tries {
			rec := httptest.NewRecorder()
			mux.ServeHTTP(rec, routeRequest(key))
			limited := rec.Code == http.StatusTooManyRequests
			if strings.HasPrefix(key, "GET /api/v1/auth/google/") {
				limited = rec.Header().Get("Location") == "/?signin_error=RATE_LIMIT_EXCEEDED"
			}
			if limited {
				break
			}
			allowed++
		}
		if (burst == 0 && allowed != tries) || (burst > 0 && allowed != burst) {
			t.Errorf("%s: %d requests allowed, documented burst %d", key, allowed, burst)
		}
	}
}

// The server itself must do the queued imports, and stop the worker before the last backup request goes out.
func TestServeWorksThroughImportJobs(t *testing.T) {
	pool, dsn := testdb.New(t)
	ctx := t.Context()
	if _, err := pool.Exec(ctx, `
		INSERT INTO users (id, email, name, role) VALUES (7, 'ann@lab.th', 'Ann', 'researcher');
		INSERT INTO samples (sample_id, sub_type, region, province, recorded_by_id) VALUES ('LAB-1', 'Rice', 'Central', 'Bangkok', 7);
		INSERT INTO import_jobs (user_id, filename, file_sha256, mode, file_data, total_rows)
		VALUES (7, 'results.csv', '', 'update', convert_to(E'sample_id,AFB1\nLAB-1,0.00001\n', 'UTF8'), 1)`); err != nil {
		t.Fatalf("seed: %v", err)
	}
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen free port: %v", err)
	}
	_, port, _ := net.SplitHostPort(ln.Addr().String())
	_ = ln.Close()
	marker := filepath.Join(t.TempDir(), "request")
	for name, value := range map[string]string{
		"DATABASE_URL": dsn, "PORT": port, "JWT_SECRET": "valid-test-jwt-secret-at-least-32-chars", "BACKUP_REQUEST_FILE": marker,
	} {
		t.Setenv(name, value)
	}
	srvCtx, cancel := context.WithCancel(ctx)
	defer cancel()
	done := make(chan error, 1)
	go func() { done <- runServe(srvCtx) }()

	var status, value string
	for deadline := time.Now().Add(10 * time.Second); status != "completed" && time.Now().Before(deadline); time.Sleep(10 * time.Millisecond) {
		if err := pool.QueryRow(ctx, `SELECT status FROM import_jobs`).Scan(&status); err != nil {
			t.Fatalf("job status: %v", err)
		}
	}
	cancel()
	if err := <-done; err != nil {
		t.Fatalf("shutdown: %v", err)
	}
	if err := pool.QueryRow(ctx, `SELECT value::text FROM mycotoxin_results WHERE toxin_code = 'AFB1'`).Scan(&value); err != nil || status != "completed" || value != "0.00001" {
		t.Fatalf("status=%q value=%q err=%v, want the queued file saved", status, value, err)
	}
	if _, err := os.Stat(marker); err != nil {
		t.Fatalf("the import must leave a backup request on shutdown: %v", err)
	}
}

func TestStoredRolesThroughRealMux(t *testing.T) {
	pool, _ := testdb.New(t)
	ctx := t.Context()
	const password = "development-test-passphrase"
	hash := auth.HashPassword(password)
	for _, role := range []string{"researcher", "research_assistant", "user"} {
		if _, err := pool.Exec(ctx, `INSERT INTO users (email, name, role, password_hash) VALUES ($1, $2, $2, $3)`,
			role+"@lab.th", role, hash); err != nil {
			t.Fatalf("seed %s: %v", role, err)
		}
	}
	if _, err := pool.Exec(ctx, `
		INSERT INTO samples (sample_id, sub_type, region, province, recorded_by_id)
		SELECT CASE role WHEN 'research_assistant' THEN 'LAB-OWN' ELSE 'LAB-OTHER' END, 'Rice', 'Central', 'Bangkok', id
		FROM users WHERE role IN ('research_assistant', 'researcher');
		INSERT INTO mycotoxin_results (sample_id, toxin_code, value, is_below_lod)
		SELECT id, 'AFB1', 1, false FROM samples;
		INSERT INTO import_jobs (user_id, filename, file_sha256, mode, status, total_rows, report, finished_at)
		SELECT id, 'other.csv', '', 'update', 'completed', 0, ''::bytea, NOW() FROM users WHERE role = 'researcher'`); err != nil {
		t.Fatalf("seed samples and history: %v", err)
	}
	signer, err := platform.NewHMACSigner("test-secret-for-stored-roles-32-chars")
	if err != nil {
		t.Fatal(err)
	}
	imports := ingestion.NewService(ingestion.NewPGStore(pool), signer, ingestion.Config{})
	handlers := testHandlers(t)
	handlers.auth = auth.NewHandler(auth.NewService(auth.NewPGStore(pool), auth.NewTokenManager(signer), nil, auth.Config{}), false)
	handlers.samples = samples.NewHandler(samples.NewService(samples.NewPGStore(pool), samples.Config{MaxFilterValues: 20}))
	handlers.ingestion = ingestion.NewHandler(imports)
	handlers.export = export.NewHandler(export.NewService(export.NewPGStore(pool), export.Config{}))
	handlers.dashboard = dashboard.NewHandler(dashboard.NewService(dashboard.NewPGStore(pool), 20))
	router := newHandler(pool.Ping, "", slog.New(slog.DiscardHandler), handlers)

	t.Run("assistant reads the lab and writes their own samples", func(t *testing.T) {
		otherSample := func() string {
			t.Helper()
			var snapshot string
			err := pool.QueryRow(ctx, `SELECT jsonb_build_array(to_jsonb(s), to_jsonb(r))::text
				FROM samples s JOIN mycotoxin_results r ON s.id = r.sample_id
				WHERE s.sample_id = 'LAB-OTHER' AND r.toxin_code = 'AFB1'`).Scan(&snapshot)
			if err != nil {
				t.Fatalf("snapshot other sample and result: %v", err)
			}
			return snapshot
		}
		before := otherSample()
		api := roleAPI{router: router}
		api.login(t, "research_assistant", password)
		api.checkAssistantSamples(t)
		workCtx, cancel := context.WithCancel(t.Context())
		done := make(chan struct{})
		go func() {
			defer close(done)
			imports.RunJobs(workCtx)
		}()
		t.Cleanup(func() { cancel(); <-done })
		api.checkAssistantImports(t, func() {
			t.Helper()
			var value string
			err := pool.QueryRow(ctx, `SELECT r.value::text FROM samples s JOIN mycotoxin_results r ON s.id = r.sample_id
				WHERE s.sample_id = 'LAB-OWN' AND r.toxin_code = 'AFB1'`).Scan(&value)
			if err != nil || value != "2" {
				t.Fatalf("own sample after results import = %q, %v", value, err)
			}
		})
		if after := otherSample(); before != after {
			t.Fatalf("refused writes changed the other sample: before %s, after %s", before, after)
		}
		var subType, value string
		err := pool.QueryRow(ctx, `SELECT s.sub_type, r.value::text FROM samples s JOIN mycotoxin_results r ON s.id = r.sample_id
			WHERE s.sample_id = 'LAB-OWN' AND r.toxin_code = 'AFB1'`).Scan(&subType, &value)
		if err != nil || subType != "Maize" || value != "3" {
			t.Fatalf("own sample after overwrite = %q, %q, %v", subType, value, err)
		}
	})

	t.Run("user keeps self-service and public permissions", func(t *testing.T) {
		api := roleAPI{router: router}
		api.login(t, "user", password)
		var me struct {
			Permissions []rbac.Permission `json:"permissions"`
		}
		api.json(t, "GET", "/api/v1/auth/me", "", 200, &me)
		want := []rbac.Permission{
			{Action: rbac.ActionHomepageViewPublic, DataScope: rbac.ScopePublic},
			{Action: rbac.ActionDashboardViewPublic, DataScope: rbac.ScopePublicAggregate},
		}
		if !slices.Equal(me.Permissions, want) {
			t.Fatalf("user permissions = %v, want %v", me.Permissions, want)
		}
		api.json(t, "GET", "/api/v1/auth/account", "", 200, nil)
		api.json(t, "PATCH", "/api/v1/auth/account", `{"name":"Own profile"}`, 200, nil)
		var changed struct {
			AccessToken string `json:"access_token"`
		}
		api.json(t, "POST", "/api/v1/auth/password", fmt.Sprintf(`{"current_password":%q,"new_password":"different-passphrase-789"}`, password), 200, &changed)
		api.token = changed.AccessToken
		api.json(t, "GET", "/api/v1/auth/me", "", 200, nil)
		api.json(t, "POST", "/api/v1/auth/logout", "", 204, nil)
		api.json(t, "GET", "/api/v1/auth/me", "", 401, nil)
	})
}

type roleAPI struct {
	router http.Handler
	token  string
	calls  int
}

func (api *roleAPI) send(t *testing.T, req *http.Request, status int) *httptest.ResponseRecorder {
	t.Helper()
	api.calls++
	req.RemoteAddr = fmt.Sprintf("192.0.%d.%d:1000", api.calls/256, api.calls%256)
	if api.token != "" {
		req.Header.Set("Authorization", "Bearer "+api.token)
	}
	rec := httptest.NewRecorder()
	api.router.ServeHTTP(rec, req)
	if rec.Code != status {
		t.Fatalf("%s %s = %d %s, want %d", req.Method, req.URL, rec.Code, rec.Body.String(), status)
	}
	return rec
}

func (api *roleAPI) json(t *testing.T, method, path, body string, status int, out any) {
	t.Helper()
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	rec := api.send(t, req, status)
	if out != nil {
		if err := json.Unmarshal(rec.Body.Bytes(), out); err != nil {
			t.Fatalf("%s %s: decode %s: %v", method, path, rec.Body.String(), err)
		}
	}
}

func (api *roleAPI) login(t *testing.T, role, password string) {
	t.Helper()
	var session struct {
		AccessToken string `json:"access_token"`
	}
	api.json(t, "POST", "/api/v1/auth/login", fmt.Sprintf(`{"email":%q,"password":%q}`, role+"@lab.th", password), 200, &session)
	if session.AccessToken == "" {
		t.Fatal("login has no access token")
	}
	api.token = session.AccessToken
}

func (api *roleAPI) checkAssistantSamples(t *testing.T) {
	t.Helper()
	var list samples.ListResult
	api.json(t, "GET", "/api/v1/samples", "", 200, &list)
	var chart dashboard.Response
	api.json(t, "GET", "/api/v1/dashboard", "", 200, &chart)
	if list.Total != 2 || chart.DataScope != "lab_all_samples" || chart.Sections.KPIs.TotalSamples != 2 {
		t.Fatalf("list total = %d, dashboard scope = %s and KPIs = %+v", list.Total, chart.DataScope, chart.Sections.KPIs)
	}
	rec := api.send(t, httptest.NewRequest("GET", "/api/v1/samples/export?format=csv&sample_id=LAB-OTHER&sample_id=LAB-OWN", nil), 200)
	rows, err := csv.NewReader(rec.Body).ReadAll()
	if err != nil || len(rows) != 3 {
		t.Fatalf("export rows = %v, %v", rows, err)
	}
	ids := []string{rows[1][0], rows[2][0]}
	slices.Sort(ids)
	if !slices.Equal(ids, []string{"LAB-OTHER", "LAB-OWN"}) {
		t.Fatalf("export contains sample IDs %v, want both samples", ids)
	}
	for _, id := range []string{"LAB-OTHER", "LAB-OWN"} {
		var detail samples.SampleDetail
		path := "/api/v1/samples/" + id
		api.json(t, "GET", path, "", 200, &detail)
		if detail.SampleID != id {
			t.Fatalf("detail ID = %q, want %q", detail.SampleID, id)
		}
		body := fmt.Sprintf(`{"updated_at":%q,"sub_type":"Maize"}`, detail.UpdatedAt.Format(time.RFC3339Nano))
		if id == "LAB-OTHER" {
			var problem platform.Problem
			api.json(t, "PATCH", path, body, 403, &problem)
			if problem.Code != "SCOPE_FORBIDDEN" {
				t.Fatalf("patch other sample = %+v, want SCOPE_FORBIDDEN", problem)
			}
			continue
		}
		api.json(t, "PATCH", path, body, 200, &detail)
		if detail.SubType != "Maize" {
			t.Fatalf("patch own sample sub_type = %q", detail.SubType)
		}
	}
}

func (api *roleAPI) upload(t *testing.T, path, content string, fields map[string]string, status int, out any) {
	t.Helper()
	var buf bytes.Buffer
	form := multipart.NewWriter(&buf)
	for k, v := range fields {
		if err := form.WriteField(k, v); err != nil {
			t.Fatal(err)
		}
	}
	part, err := form.CreateFormFile("file", "samples.csv")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := io.WriteString(part, content); err != nil {
		t.Fatal(err)
	}
	if err := form.Close(); err != nil {
		t.Fatal(err)
	}
	req := httptest.NewRequest("POST", path, &buf)
	req.Header.Set("Content-Type", form.FormDataContentType())
	rec := api.send(t, req, status)
	if err := json.Unmarshal(rec.Body.Bytes(), out); err != nil {
		t.Fatalf("upload response %s: %v", rec.Body.String(), err)
	}
}

func (api *roleAPI) checkAssistantImports(t *testing.T, checkOwnResult func()) {
	t.Helper()
	update := "sample_id,AFB1\nLAB-OTHER,2\nLAB-OWN,2\n"
	fields := map[string]string{"mode": "update"}
	var preview ingestion.PreviewResponse
	api.upload(t, "/api/v1/imports/preview", update, fields, 200, &preview)
	assertAssistantScopeFailure(t, preview.FailedRows)
	if preview.ValidRows != 1 {
		t.Fatalf("update preview = %+v, want one valid row", preview)
	}
	updated := api.importResult(t, update, fields)
	if updated.UpdatedCount != 1 || updated.FailedCount != 1 {
		t.Fatalf("update counts = %+v", updated.JobCounts)
	}
	checkOwnResult()

	create := "sample_id,sub_type,region,province,AFB1\nLAB-OTHER,Maize,Central,Bangkok,3\nLAB-OWN,Maize,Central,Bangkok,3\n"
	fields = map[string]string{"mode": "create"}
	api.upload(t, "/api/v1/imports/preview", create, fields, 200, &preview)
	if !slices.Equal(preview.DuplicateSampleIDs, []string{"LAB-OTHER", "LAB-OWN"}) {
		t.Fatalf("overwrite preview = %+v, want both duplicate IDs", preview)
	}
	fields["preview_token"] = preview.PreviewToken
	fields["confirmed_duplicate_ids"] = `["LAB-OTHER","LAB-OWN"]`
	fields["duplicate_policy"] = "overwrite"
	overwritten := api.importResult(t, create, fields)
	if overwritten.OverwrittenCount != 1 || overwritten.FailedCount != 1 {
		t.Fatalf("overwrite counts = %+v", overwritten.JobCounts)
	}

	var history ingestion.JobPage
	api.json(t, "GET", "/api/v1/imports", "", 200, &history)
	if len(history.Items) != 2 || history.Items[0].ID != overwritten.ID || history.Items[1].ID != updated.ID {
		t.Fatalf("assistant history = %+v, want only own jobs", history)
	}
	api.json(t, "GET", "/api/v1/imports/1", "", 404, nil)
}

func (api *roleAPI) importResult(t *testing.T, content string, fields map[string]string) ingestion.Job {
	t.Helper()
	var started ingestion.Job
	api.upload(t, "/api/v1/imports", content, fields, 202, &started)
	var result struct {
		ingestion.Job
		FailedRows []ingestion.FailedRow `json:"failed_rows"`
	}
	for deadline := time.Now().Add(5 * time.Second); time.Now().Before(deadline); time.Sleep(10 * time.Millisecond) {
		api.json(t, "GET", fmt.Sprintf("/api/v1/imports/%d", started.ID), "", 200, &result)
		if result.Status == ingestion.JobQueued || result.Status == ingestion.JobProcessing {
			continue
		}
		if result.Status != ingestion.JobCompleted {
			t.Fatalf("import ended with %+v", result)
		}
		assertAssistantScopeFailure(t, result.FailedRows)
		return result.Job
	}
	t.Fatalf("import did not finish: %+v", result)
	return ingestion.Job{}
}

func assertAssistantScopeFailure(t *testing.T, failures []ingestion.FailedRow) {
	t.Helper()
	if len(failures) != 1 || failures[0].SampleID != "LAB-OTHER" || failures[0].Code != "SCOPE_FORBIDDEN" {
		t.Fatalf("failed rows = %+v, want LAB-OTHER: SCOPE_FORBIDDEN", failures)
	}
}

// A slow upload through the production middleware must still set the connection deadline.
// Logger wraps the ResponseWriter; without Unwrap the longer time never reaches the socket.
func TestUploadDeadlineThroughMainHandler(t *testing.T) {
	pool, _ := testdb.New(t)
	ctx := t.Context()
	const password = "development-test-passphrase"
	if _, err := pool.Exec(ctx, `INSERT INTO users (id, email, name, role, password_hash) VALUES (7, 'ann@lab.th', 'Ann', 'researcher', $1)`,
		auth.HashPassword(password)); err != nil {
		t.Fatalf("seed: %v", err)
	}
	signer, err := platform.NewHMACSigner("test-secret-for-upload-deadline-32ch")
	if err != nil {
		t.Fatal(err)
	}
	handlers := testHandlers(t)
	handlers.auth = auth.NewHandler(auth.NewService(auth.NewPGStore(pool), auth.NewTokenManager(signer), nil, auth.Config{}), false)
	handlers.ingestion = ingestion.NewHandler(ingestion.NewService(ingestion.NewPGStore(pool), signer, ingestion.Config{
		UploadReadTimeout:  400 * time.Millisecond,
		UploadWriteTimeout: 700 * time.Millisecond,
	}))
	h := newHandler(pool.Ping, "", slog.New(slog.DiscardHandler), handlers)

	loginBody := fmt.Sprintf(`{"email":"ann@lab.th","password":%q}`, password)
	loginReq := httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", strings.NewReader(loginBody))
	loginReq.Header.Set("Content-Type", "application/json")
	loginRec := httptest.NewRecorder()
	h.ServeHTTP(loginRec, loginReq)
	var session struct {
		AccessToken string `json:"access_token"`
	}
	if err := json.NewDecoder(loginRec.Body).Decode(&session); err != nil || loginRec.Code != http.StatusOK || session.AccessToken == "" {
		t.Fatalf("login status=%d token empty=%v err=%v body=%s", loginRec.Code, session.AccessToken == "", err, loginRec.Body.String())
	}

	srv := httptest.NewUnstartedServer(h)
	srv.Config.ReadHeaderTimeout = 80 * time.Millisecond
	srv.Config.ReadTimeout = 80 * time.Millisecond
	srv.Config.WriteTimeout = 100 * time.Millisecond
	srv.Start()
	t.Cleanup(srv.Close)

	var form bytes.Buffer
	mw := multipart.NewWriter(&form)
	_ = mw.WriteField("mode", "update")
	fw, err := mw.CreateFormFile("file", "one.csv")
	if err != nil {
		t.Fatal(err)
	}
	_, _ = io.WriteString(fw, "sample_id,AFB1\nLAB-1,1\n")
	_ = mw.Close()
	payload := form.Bytes()

	u, err := url.Parse(srv.URL)
	if err != nil {
		t.Fatal(err)
	}
	conn, err := net.Dial("tcp", u.Host)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	_ = conn.SetDeadline(time.Now().Add(2 * time.Second))
	fmt.Fprintf(conn, "POST /api/v1/imports/preview HTTP/1.1\r\nHost: %s\r\nAuthorization: Bearer %s\r\nContent-Type: %s\r\nContent-Length: %d\r\n\r\n",
		u.Host, session.AccessToken, mw.FormDataContentType(), len(payload))
	half := len(payload) / 2
	if _, err := conn.Write(payload[:half]); err != nil {
		t.Fatalf("first half: %v", err)
	}
	time.Sleep(200 * time.Millisecond)
	if _, err := conn.Write(payload[half:]); err != nil {
		t.Fatalf("second half through main handler: %v", err)
	}
	resp, err := http.ReadResponse(bufio.NewReader(conn), nil)
	if err != nil {
		t.Fatalf("read response: %v", err)
	}
	defer func() { _ = resp.Body.Close() }()
	body, _ := io.ReadAll(resp.Body)
	if resp.StatusCode != http.StatusOK || !bytes.Contains(body, []byte(`"total_rows":1`)) {
		t.Fatalf("slow upload through main handler: %d %s", resp.StatusCode, body)
	}
}
