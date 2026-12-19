package samples

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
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

func assertSampleProblem(t *testing.T, rec *httptest.ResponseRecorder, wantStatus int, wantCode string) {
	t.Helper()
	if rec.Code != wantStatus || rec.Header().Get("Content-Type") != platform.ProblemContentType || rec.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("got status=%d ct=%q cc=%q, want %d problem+json no-store", rec.Code, rec.Header().Get("Content-Type"), rec.Header().Get("Cache-Control"), wantStatus)
	}
	var prob platform.Problem
	if err := json.Unmarshal(rec.Body.Bytes(), &prob); err != nil || prob.Code != wantCode {
		t.Fatalf("problem = %+v (err=%v), want code=%q", prob, err, wantCode)
	}
}

func TestHandlerRoutesAndRBAC(t *testing.T) {
	t.Parallel()
	ownerA := int64(10)
	var lastFilter ListFilter

	store := &stubStore{
		listFn: func(_ context.Context, f ListFilter) ([]SampleSummary, int64, StatusCounts, error) {
			lastFilter = f
			if f.Search == "dbfail" {
				return nil, 0, StatusCounts{}, errors.New("db down")
			}
			return []SampleSummary{{ID: 1, SampleID: "LAB-2026-001", RecordedByID: &ownerA}}, 1, StatusCounts{Completed: 1}, nil
		},
		getFn: func(_ context.Context, sampleID string) (SampleDetail, error) {
			switch sampleID {
			case "MISSING":
				return SampleDetail{}, ErrNotFound
			case "DBFAIL":
				return SampleDetail{}, errors.New("db down")
			default:
				return SampleDetail{
					SampleSummary:    SampleSummary{ID: 1, SampleID: sampleID, RecordedByID: &ownerA},
					MycotoxinResults: []MycotoxinResult{{ToxinCode: "AFB1", Value: "0.00001", Unit: "ug_kg"}},
				}, nil
			}
		},
	}

	h := NewHandler(NewService(store, 20))
	mux := http.NewServeMux()
	h.Register(mux)

	do := func(target string, actor *rbac.Identity) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodGet, target, nil)
		if actor != nil {
			req = req.WithContext(rbac.WithIdentity(req.Context(), *actor))
		}
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		return rec
	}

	researcher := rbac.Identity{UserID: 10, Role: rbac.RoleResearcher}
	researcherB := rbac.Identity{UserID: 99, Role: rbac.RoleResearcher}
	admin := rbac.Identity{UserID: 1, Role: rbac.RoleAdministrator}
	noPerm := rbac.Identity{UserID: 5, Role: rbac.Role("no_samples_role")}

	t.Run("unauthenticated Guest gets 401 MISSING_TOKEN and missing-role gets 403 INSUFFICIENT_PERMISSION", func(t *testing.T) {
		t.Parallel()
		for _, target := range []string{"/api/v1/samples", "/api/v1/samples/LAB-2026-001", "/api/v1/sample-details?sample_id=LAB-2026-001"} {
			assertSampleProblem(t, do(target, nil), http.StatusUnauthorized, "MISSING_TOKEN")
			assertSampleProblem(t, do(target, &noPerm), http.StatusForbidden, "INSUFFICIENT_PERMISSION")
		}
	})

	t.Run("list validation errors, DB failure, query forwarding, and happy path", func(t *testing.T) {
		badQueries := []string{
			"/api/v1/samples?page=abc",
			"/api/v1/samples?page=-1",
			"/api/v1/samples?page_size=xyz",
			"/api/v1/samples?page_size=0",
			"/api/v1/samples?from=2026/05/01",
			"/api/v1/samples?to=bad-date",
			"/api/v1/samples?status=bogus",
			"/api/v1/samples?region=bad%FF",
			overLimitQuery("/api/v1/samples?page=1", "region"),
			overLimitQuery("/api/v1/samples?page=1", "province"),
			overLimitQuery("/api/v1/samples?page=1", "sub_type"),
		}
		for _, target := range badQueries {
			assertSampleProblem(t, do(target, &researcher), http.StatusBadRequest, "VALIDATION_ERROR")
		}

		recBoundary := do("/api/v1/samples?page=1&page_size=1", &researcher)
		var outB ListResult
		if recBoundary.Code != http.StatusOK || json.Unmarshal(recBoundary.Body.Bytes(), &outB) != nil || outB.PageSize != 1 {
			t.Fatalf("page_size=1 boundary failed: code=%d body=%s", recBoundary.Code, recBoundary.Body.String())
		}

		assertSampleProblem(t, do("/api/v1/samples?search=dbfail", &researcher), http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE")

		recOK := do("/api/v1/samples?page=2&page_size=10&search=LAB&region=Central&province=Bangkok&sub_type=Rice&food_feed_type=food&status=completed&sort=sample_id_asc&from=2026-05-01&to=2026-05-31", &researcher)
		if recOK.Code != http.StatusOK || recOK.Header().Get("Cache-Control") != "no-store" || recOK.Header().Get("Content-Type") != "application/json" {
			t.Fatalf("unexpected 200 list headers/code: %d %v", recOK.Code, recOK.Header())
		}
		if !strings.Contains(recOK.Body.String(), `"status_counts":{"pending":0,"in_progress":0,"completed":1,"flagged":0}`) {
			t.Fatalf("status_counts missing from list JSON: %s", recOK.Body.String())
		}
		var out ListResult
		if err := json.Unmarshal(recOK.Body.Bytes(), &out); err != nil || out.Total != 1 || len(out.Data) != 1 || out.Page != 2 || out.PageSize != 10 {
			t.Fatalf("unexpected list response: %+v err=%v", out, err)
		}
		if lastFilter.Scope.ActorID != 10 || lastFilter.Scope.Scope != rbac.ScopeOwnSamples ||
			lastFilter.Search != "LAB" || !slices.Equal(lastFilter.Region, []string{"Central"}) || !slices.Equal(lastFilter.Province, []string{"Bangkok"}) ||
			!slices.Equal(lastFilter.SubType, []string{"Rice"}) || lastFilter.FoodFeedType != "food" || lastFilter.Status != "completed" ||
			lastFilter.Sort != "sample_id_asc" || lastFilter.From == nil || !lastFilter.From.Equal(time.Date(2026, 5, 1, 0, 0, 0, 0, time.UTC)) ||
			lastFilter.To == nil || !lastFilter.To.Equal(time.Date(2026, 5, 31, 0, 0, 0, 0, time.UTC)) {
			t.Fatalf("query params did not wire cleanly to ListFilter: %+v", lastFilter)
		}
	})

	t.Run("repeated filter values reach the service deduplicated and capped at the injected limit", func(t *testing.T) {
		rec := do("/api/v1/samples?region=Central&region=%20North%20&region=Central&province=Bangkok&sub_type=Rice&sub_type=Maize", &researcher)
		if rec.Code != http.StatusOK || !slices.Equal(lastFilter.Region, []string{"Central", "North"}) ||
			!slices.Equal(lastFilter.Province, []string{"Bangkok"}) || !slices.Equal(lastFilter.SubType, []string{"Rice", "Maize"}) ||
			lastFilter.Scope.Scope != rbac.ScopeOwnSamples || lastFilter.Scope.ActorID != 10 {
			t.Fatalf("multi-value forwarding: code=%d filter=%+v", rec.Code, lastFilter)
		}
		strict := http.NewServeMux()
		NewHandler(NewService(store, 2)).Register(strict)
		req := httptest.NewRequest(http.MethodGet, "/api/v1/samples?region=a&region=b&region=c", nil)
		req = req.WithContext(rbac.WithIdentity(req.Context(), researcher))
		over := httptest.NewRecorder()
		strict.ServeHTTP(over, req)
		assertSampleProblem(t, over, http.StatusBadRequest, "VALIDATION_ERROR")
		if !strings.Contains(over.Body.String(), "region accepts at most 2 values") {
			t.Fatalf("limit not injected: %s", over.Body.String())
		}
	})

	t.Run("query detail validates and preserves encoded IDs", func(t *testing.T) {
		t.Parallel()
		for _, query := range []string{"", "?sample_id=", "?sample_id=one&sample_id=two", "?sample_id=%ZZ"} {
			assertSampleProblem(t, do("/api/v1/sample-details"+query, &admin), http.StatusBadRequest, "VALIDATION_ERROR")
		}
		for _, id := range []string{"import", "export", ".", "..", "A/B", "A+B", "A%B", "A,B", "ตัวอย่าง"} {
			response := do("/api/v1/sample-details?sample_id="+url.QueryEscape(id), &admin)
			var detail SampleDetail
			if response.Code != http.StatusOK || response.Header().Get("Cache-Control") != "no-store" ||
				json.Unmarshal(response.Body.Bytes(), &detail) != nil || detail.SampleID != id {
				t.Fatalf("ID %q: unexpected response %d %s", id, response.Code, response.Body.String())
			}
		}
	})

	t.Run("detail error mapping and happy path", func(t *testing.T) {
		t.Parallel()
		for _, tc := range []struct {
			id         string
			actor      *rbac.Identity
			wantStatus int
			wantCode   string
		}{
			{" ", &researcher, http.StatusBadRequest, "VALIDATION_ERROR"},
			{"LAB-2026-001", &researcherB, http.StatusForbidden, "SCOPE_FORBIDDEN"},
			{"MISSING", &admin, http.StatusNotFound, "RESOURCE_NOT_FOUND"},
			{"DBFAIL", &admin, http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE"},
		} {
			assertSampleProblem(t, do("/api/v1/samples/"+url.PathEscape(tc.id), tc.actor), tc.wantStatus, tc.wantCode)
			assertSampleProblem(t, do("/api/v1/sample-details?sample_id="+url.QueryEscape(tc.id), tc.actor), tc.wantStatus, tc.wantCode)
		}

		rec200 := do("/api/v1/samples/LAB-2026-001", &admin)
		if rec200.Code != http.StatusOK || rec200.Header().Get("Cache-Control") != "no-store" || rec200.Header().Get("Content-Type") != "application/json" {
			t.Fatalf("expected 200 JSON no-store, got %d %v", rec200.Code, rec200.Header())
		}
		var d SampleDetail
		if err := json.Unmarshal(rec200.Body.Bytes(), &d); err != nil || d.SampleID != "LAB-2026-001" || len(d.MycotoxinResults) != 1 ||
			d.MycotoxinResults[0].Value != "0.00001" || d.MycotoxinResults[0].Label != "Aflatoxin B1" {
			t.Fatalf("unexpected detail: %+v err=%v", d, err)
		}
	})
}

func TestListFilterOptionsHTTP(t *testing.T) {
	t.Parallel()
	const path = "/api/v1/sample-filter-options"
	mux := http.NewServeMux()
	store := &stubStore{optionsFn: func(_ context.Context, scope rbac.ScopeFilter) (FilterOptions, error) {
		switch scope.ActorID {
		case 1:
			return FilterOptions{Locations: []SampleLocation{{Region: "North", Province: "Chiang Mai"}}, SubTypes: []string{"Maize"}}, nil
		case 2:
			return FilterOptions{}, ErrScopeForbidden
		default:
			return FilterOptions{}, errors.New("database unavailable")
		}
	}}
	NewHandler(NewService(store, 20)).Register(mux)
	for _, tc := range []struct {
		id     int64
		role   rbac.Role
		status int
		code   string
	}{
		{0, "", 401, "MISSING_TOKEN"},
		{1, "unknown", 403, "INSUFFICIENT_PERMISSION"},
		{1, rbac.RoleResearcher, 200, ""},
		{2, rbac.RoleResearcher, 403, "SCOPE_FORBIDDEN"},
		{3, rbac.RoleAdministrator, 503, "SERVICE_UNAVAILABLE"},
	} {
		req := httptest.NewRequest(http.MethodGet, path, nil)
		if tc.id != 0 {
			req = req.WithContext(rbac.WithIdentity(req.Context(), rbac.Identity{UserID: tc.id, Role: tc.role}))
		}
		w := httptest.NewRecorder()
		mux.ServeHTTP(w, req)
		if tc.code != "" {
			assertSampleProblem(t, w, tc.status, tc.code)
		} else if w.Code != tc.status || w.Header().Get("Cache-Control") != "no-store" ||
			w.Body.String() != "{\"locations\":[{\"region\":\"North\",\"province\":\"Chiang Mai\"}],\"sub_types\":[\"Maize\"]}\n" {
			t.Fatalf("unexpected options response %d %s", w.Code, w.Body.String())
		}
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
