package weather

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/agriscan-pro/agriscan/backend/internal/platform"
	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
	"github.com/agriscan-pro/agriscan/backend/internal/samples"
)

func TestHandlerGetWeather(t *testing.T) {
	t.Parallel()

	buildMux := func(store Store, client Client) *http.ServeMux {
		mux := http.NewServeMux()
		NewHandler(NewService(store, client, Config{})).Register(mux, platform.NewIPRateLimiter(100, 100, 0))
		return mux
	}

	validClient := stubWeatherClient{
		raw: HourlyParameters{
			T2M: map[string]float64{"2026032001": 28.5},
		},
	}

	// 1. Guest rejected by RBAC (403 FORBIDDEN).
	mux := buildMux(&stubWeatherStore{}, validClient)
	req := httptest.NewRequest(http.MethodGet, "/api/v1/dashboard/weather", nil)
	req = req.WithContext(rbac.WithIdentity(req.Context(), rbac.Identity{Role: rbac.RoleGuest}))
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("guest status = %d, want 403", rec.Code)
	}

	for _, target := range []string{"/api/v1/dashboard/weather?recorded_by=7", "/api/v1/dashboard/weather?recorded_by=me&recorded_by=me"} {
		req = httptest.NewRequest(http.MethodGet, target, nil)
		req = req.WithContext(rbac.WithIdentity(req.Context(), rbac.Identity{UserID: 1, Role: rbac.RoleResearcher}))
		rec = httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		if rec.Code != http.StatusBadRequest {
			t.Fatalf("%s status = %d, want 400", target, rec.Code)
		}
	}

	// 2. Malformed date query parameter -> 400 VALIDATION_ERROR.
	req = httptest.NewRequest(http.MethodGet, "/api/v1/dashboard/weather?from=not-a-date", nil)
	req = req.WithContext(rbac.WithIdentity(req.Context(), rbac.Identity{UserID: 1, Role: rbac.RoleResearcher}))
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("bad date status = %d, want 400", rec.Code)
	}

	// 3. Domain validation error (from > to) -> 400 VALIDATION_ERROR.
	req = httptest.NewRequest(http.MethodGet, "/api/v1/dashboard/weather?from=2026-03-20&to=2026-03-10", nil)
	req = req.WithContext(rbac.WithIdentity(req.Context(), rbac.Identity{UserID: 1, Role: rbac.RoleResearcher}))
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("from > to status = %d, want 400", rec.Code)
	}

	// 3b. Over-limit or non-UTF-8 repeated filter values -> 400 VALIDATION_ERROR.
	for _, target := range []string{
		overLimitQuery("/api/v1/dashboard/weather?x=1", "region"),
		overLimitQuery("/api/v1/dashboard/weather?x=1", "province"),
		overLimitQuery("/api/v1/dashboard/weather?x=1", "sub_type"),
		"/api/v1/dashboard/weather?sub_type=%FF",
	} {
		req = httptest.NewRequest(http.MethodGet, target, nil)
		req = req.WithContext(rbac.WithIdentity(req.Context(), rbac.Identity{UserID: 1, Role: rbac.RoleResearcher}))
		rec = httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		var prob platform.Problem
		if rec.Code != http.StatusBadRequest || json.Unmarshal(rec.Body.Bytes(), &prob) != nil || prob.Code != "VALIDATION_ERROR" {
			t.Fatalf("%.60s status = %d body=%s, want 400 VALIDATION_ERROR", target, rec.Code, rec.Body.String())
		}
	}

	// 3c. The domain limit error keeps its exact detail text in the 400 problem.
	req = httptest.NewRequest(http.MethodGet, overLimitQuery("/api/v1/dashboard/weather?x=1", "region"), nil)
	req = req.WithContext(rbac.WithIdentity(req.Context(), rbac.Identity{UserID: 1, Role: rbac.RoleResearcher}))
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	var limitProb platform.Problem
	if json.Unmarshal(rec.Body.Bytes(), &limitProb) != nil || limitProb.Detail != "invalid query parameter: region accepts at most 20 values" {
		t.Fatalf("limit detail = %+v", limitProb)
	}

	// 4. ErrScopeForbidden from store -> 403 SCOPE_FORBIDDEN.
	muxForbidden := buildMux(&stubWeatherStore{statsErr: samples.ErrScopeForbidden}, validClient)
	req = httptest.NewRequest(http.MethodGet, "/api/v1/dashboard/weather", nil)
	req = req.WithContext(rbac.WithIdentity(req.Context(), rbac.Identity{UserID: 1, Role: rbac.RoleResearcher}))
	rec = httptest.NewRecorder()
	muxForbidden.ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden || !strings.Contains(rec.Body.String(), `"code":"SCOPE_FORBIDDEN"`) {
		t.Fatalf("scope forbidden = %d %s, want 403 SCOPE_FORBIDDEN", rec.Code, rec.Body)
	}

	// 5. Unexpected DB error -> 503 SERVICE_UNAVAILABLE.
	muxDBDown := buildMux(&stubWeatherStore{statsErr: errors.New("db down")}, validClient)
	req = httptest.NewRequest(http.MethodGet, "/api/v1/dashboard/weather", nil)
	req = req.WithContext(rbac.WithIdentity(req.Context(), rbac.Identity{UserID: 1, Role: rbac.RoleResearcher}))
	rec = httptest.NewRecorder()
	muxDBDown.ServeHTTP(rec, req)
	if rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("db down status = %d, want 503", rec.Code)
	}

	// 6. Happy path -> 200 OK with Cache-Control: no-store and status="fresh".
	req = httptest.NewRequest(http.MethodGet, "/api/v1/dashboard/weather?province=Chiang+Mai", nil)
	req = req.WithContext(rbac.WithIdentity(req.Context(), rbac.Identity{UserID: 1, Role: rbac.RoleResearcher}))
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK || rec.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("happy status = %d cc=%q", rec.Code, rec.Header().Get("Cache-Control"))
	}
	var got Response
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil || got.Status != StatusFresh || got.Data == nil || got.Data.Location.Label != "Chiang Mai" ||
		got.Data.Window.MaxDays != 30 || got.Data.Window.Start == "" || got.Data.Window.End == "" || !strings.Contains(rec.Body.String(), `"window":{"start":`) {
		t.Fatalf("happy response = %+v, err=%v", got, err)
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
