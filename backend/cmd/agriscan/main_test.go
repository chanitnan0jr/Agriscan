package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/agriscan-pro/agriscan/backend/internal/auth"
	"github.com/agriscan-pro/agriscan/backend/internal/dashboard"
	"github.com/agriscan-pro/agriscan/backend/internal/export"
	"github.com/agriscan-pro/agriscan/backend/internal/ingestion"
	"github.com/agriscan-pro/agriscan/backend/internal/platform"
	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
	"github.com/agriscan-pro/agriscan/backend/internal/samples"
	"github.com/agriscan-pro/agriscan/backend/internal/weather"
)

const testSyntheticDSN = "postgres://agriscan:agriscan@127.0.0.1:5436/agriscan?sslmode=disable"

type stubSamplesStore struct{}

func (stubSamplesStore) List(context.Context, samples.ListFilter) ([]samples.SampleSummary, int64, samples.StatusCounts, error) {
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

func (stubSamplesStore) AdvanceProcess(context.Context, string, rbac.ScopeFilter, samples.ProcessStepInput) (samples.SampleDetail, error) {
	return samples.SampleDetail{}, nil
}

func TestHealthAndWiring(t *testing.T) {
	t.Parallel()
	logger := slog.New(slog.NewJSONHandler(io.Discard, nil))
	okPing := func(context.Context) error { return nil }
	failPing := func(context.Context) error { return errors.New("down") }

	signer, err := platform.NewHMACSigner("test-secret-for-wiring-check-32-chars")
	if err != nil {
		t.Fatalf("NewHMACSigner: %v", err)
	}
	tokens := auth.NewTokenManager(signer)
	makeHandlers := func() appHandlers {
		return appHandlers{
			auth:      auth.NewHandler(auth.NewService(nil, tokens, nil), false),
			samples:   samples.NewHandler(samples.NewService(stubSamplesStore{}, 20)),
			ingestion: ingestion.NewHandler(ingestion.NewService(nil, signer, ingestion.Config{})),
			export:    export.NewHandler(export.NewService(nil, export.Config{})),
			dashboard: dashboard.NewHandler(dashboard.NewService(nil, 20)),
			weather:   weather.NewHandler(weather.NewService(nil, nil, weather.Config{})),
		}
	}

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
			newHandler(tc.ping, tc.secret, logger, makeHandlers()).ServeHTTP(rec, req)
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
	wired := newHandler(okPing, "", logger, makeHandlers())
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
	t.Setenv("ORIGIN_VERIFY_SECRET", "hc-secret")

	if err := run(ctx, []string{"healthcheck"}); err != nil {
		t.Fatalf("expected healthy check to pass, got %v", err)
	}

	status = http.StatusServiceUnavailable
	if err := runHealthcheck(ctx); err == nil || !strings.Contains(err.Error(), "status 503") {
		t.Fatalf("expected status 503 error, got %v", err)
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
	srvCtx, cancel := context.WithCancel(t.Context())
	doneCh := make(chan error, 1)
	go func() {
		doneCh <- runServe(srvCtx)
	}()

	// Poll health endpoint up to 2s instead of fixed blind sleep so race/CI runs are deterministic.
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		req, _ := http.NewRequestWithContext(t.Context(), http.MethodGet, "http://127.0.0.1:"+freePort+"/health", nil)
		resp, err := http.DefaultClient.Do(req)
		if err == nil {
			_ = resp.Body.Close()
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	cancel()
	if err := <-doneCh; err != nil {
		t.Fatalf("expected clean graceful shutdown, got %v", err)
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
