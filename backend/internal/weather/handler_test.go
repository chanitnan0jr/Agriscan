package weather

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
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

	// 4. ErrScopeForbidden from store -> 403 FORBIDDEN.
	muxForbidden := buildMux(&stubWeatherStore{statsErr: samples.ErrScopeForbidden}, validClient)
	req = httptest.NewRequest(http.MethodGet, "/api/v1/dashboard/weather", nil)
	req = req.WithContext(rbac.WithIdentity(req.Context(), rbac.Identity{UserID: 1, Role: rbac.RoleResearcher}))
	rec = httptest.NewRecorder()
	muxForbidden.ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("scope forbidden status = %d, want 403", rec.Code)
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
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil || got.Status != StatusFresh || got.Data == nil || got.Data.Location.Label != "Chiang Mai" {
		t.Fatalf("happy response = %+v, err=%v", got, err)
	}
}
