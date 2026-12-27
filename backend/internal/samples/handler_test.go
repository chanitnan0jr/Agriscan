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
		listFn: func(_ context.Context, f ListFilter) ([]SampleListItem, int64, StatusCounts, error) {
			lastFilter = f
			if f.Search == "dbfail" {
				return nil, 0, StatusCounts{}, errors.New("db down")
			}
			return []SampleListItem{{SampleSummary: SampleSummary{ID: 1, SampleID: "LAB-2026-001", RecordedByID: &ownerA}, ProcessState: new("completed")}, {SampleSummary: SampleSummary{ID: 2, SampleID: "LAB-2026-002"}}}, 2, StatusCounts{Pending: 1, Completed: 1}, nil
		},
		getFn: func(_ context.Context, sampleID string) (SampleDetail, error) {
			switch sampleID {
			case "FORBIDDEN":
				return SampleDetail{}, ErrScopeForbidden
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

	h := NewHandler(NewService(store, Config{MaxFilterValues: 20}))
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
	assistant := rbac.Identity{UserID: 99, Role: rbac.RoleResearchAssistant}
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
			"/api/v1/samples?sample_type=bogus",
			"/api/v1/samples?sample_type=FIELD",
			"/api/v1/samples?sample_type=%FF",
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
		if !strings.Contains(recOK.Body.String(), `"status_counts":{"pending":1,"in_progress":0,"completed":1,"flagged":0}`) {
			t.Fatalf("status_counts missing from list JSON: %s", recOK.Body.String())
		}
		var out ListResult
		if err := json.Unmarshal(recOK.Body.Bytes(), &out); err != nil || out.Total != 2 || len(out.Data) != 2 || out.Page != 2 || out.PageSize != 10 {
			t.Fatalf("unexpected list response: %+v err=%v", out, err)
		}
		if lastFilter.Scope.ActorID != 10 || lastFilter.Scope.Scope != rbac.ScopeLabAllSamples ||
			lastFilter.Search != "LAB" || !slices.Equal(lastFilter.Region, []string{"Central"}) || !slices.Equal(lastFilter.Province, []string{"Bangkok"}) ||
			!slices.Equal(lastFilter.SubType, []string{"Rice"}) || lastFilter.FoodFeedType != "food" || lastFilter.Status != "completed" ||
			lastFilter.Sort != "sample_id_asc" || lastFilter.From == nil || !lastFilter.From.Equal(time.Date(2026, 5, 1, 0, 0, 0, 0, time.UTC)) ||
			lastFilter.To == nil || !lastFilter.To.Equal(time.Date(2026, 5, 31, 0, 0, 0, 0, time.UTC)) {
			t.Fatalf("query params did not wire cleanly to ListFilter: %+v", lastFilter)
		}
	})

	t.Run("recorded_by=me uses the session actor and unknown values are 400", func(t *testing.T) {
		rec := do("/api/v1/samples?recorded_by=me", &researcher)
		if rec.Code != http.StatusOK || lastFilter.RecordedBy != "me" || lastFilter.RecordedByID != 10 || lastFilter.Scope.ActorID != 10 {
			t.Fatalf("recorded_by=me: code=%d filter=%+v", rec.Code, lastFilter)
		}
		other := do("/api/v1/samples?recorded_by=me", &assistant)
		if other.Code != http.StatusOK || lastFilter.RecordedByID != 99 {
			t.Fatalf("the same link must use the opener: code=%d filter=%+v", other.Code, lastFilter)
		}
		for _, target := range []string{
			"/api/v1/samples?recorded_by=7",
			"/api/v1/samples?recorded_by=10",
			"/api/v1/samples?recorded_by=ME",
			"/api/v1/samples?recorded_by=me&recorded_by=me",
		} {
			assertSampleProblem(t, do(target, &researcher), http.StatusBadRequest, "VALIDATION_ERROR")
		}
	})

	t.Run("repeated filter values reach the service deduplicated and capped at the injected limit", func(t *testing.T) {
		rec := do("/api/v1/samples?region=Central&region=%20North%20&region=Central&province=Bangkok&sub_type=Rice&sub_type=Maize&sample_type=%20field%20&sample_type=market&sample_type=field&sample_type=", &researcher)
		if rec.Code != http.StatusOK || !slices.Equal(lastFilter.Region, []string{"Central", "North"}) ||
			!slices.Equal(lastFilter.Province, []string{"Bangkok"}) || !slices.Equal(lastFilter.SubType, []string{"Rice", "Maize"}) ||
			!slices.Equal(lastFilter.SampleType, []string{"field", "market"}) ||
			lastFilter.Scope.Scope != rbac.ScopeLabAllSamples || lastFilter.Scope.ActorID != 10 {
			t.Fatalf("multi-value forwarding: code=%d filter=%+v", rec.Code, lastFilter)
		}
		strict := http.NewServeMux()
		NewHandler(NewService(store, Config{MaxFilterValues: 2})).Register(strict)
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
		for _, query := range []string{"", "?sample_id=", "?sample_id=one&sample_id=two"} {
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
			{"FORBIDDEN", &assistant, http.StatusForbidden, "SCOPE_FORBIDDEN"},
			{"MISSING", &admin, http.StatusNotFound, "RESOURCE_NOT_FOUND"},
			{"DBFAIL", &admin, http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE"},
		} {
			assertSampleProblem(t, do("/api/v1/samples/"+url.PathEscape(tc.id), tc.actor), tc.wantStatus, tc.wantCode)
			assertSampleProblem(t, do("/api/v1/sample-details?sample_id="+url.QueryEscape(tc.id), tc.actor), tc.wantStatus, tc.wantCode)
		}

		scope := rbac.ScopeFilter{ActorID: assistant.UserID, Scope: rbac.ScopeOwnSamples}
		if _, err := h.svc.GetBySampleID(t.Context(), scope, "LAB-2026-001"); !errors.Is(err, ErrScopeForbidden) {
			t.Fatalf("detail with own scope: %v, want ErrScopeForbidden", err)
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

	t.Run("list rows carry process_state; detail and write answers do not", func(t *testing.T) {
		listRec := do("/api/v1/samples", &researcher)
		var listBody struct {
			Data []map[string]any `json:"data"`
		}
		if listRec.Code != http.StatusOK || json.Unmarshal(listRec.Body.Bytes(), &listBody) != nil || len(listBody.Data) != 2 {
			t.Fatalf("list body: %d %s", listRec.Code, listRec.Body.String())
		}
		if listBody.Data[0]["process_state"] != "completed" {
			t.Fatalf("list process_state = %v", listBody.Data[0]["process_state"])
		}
		if state, sent := listBody.Data[1]["process_state"]; !sent || state != nil {
			t.Fatalf("a sample without steps must say null: %v, sent %v", state, sent)
		}
		listKeys := make([]string, 0, len(listBody.Data[0]))
		for k := range listBody.Data[0] {
			listKeys = append(listKeys, k)
		}
		slices.Sort(listKeys)
		wantListKeys := []string{
			"collected_by", "collection_date", "district", "food_feed_type", "id", "positive_toxin_count",
			"process_state", "processing_type", "province", "purpose", "received_at", "recorded_by_id",
			"recorded_by_name", "region", "sample_id", "sample_type", "screening_result", "status", "sub_type",
			"tested_toxin_count", "updated_at", "updated_by_id",
		}
		if !slices.Equal(listKeys, wantListKeys) {
			t.Fatalf("list row keys = %v, want %v", listKeys, wantListKeys)
		}

		detailRec := do("/api/v1/samples/LAB-2026-001", &researcher)
		var detailBody map[string]any
		if detailRec.Code != http.StatusOK || json.Unmarshal(detailRec.Body.Bytes(), &detailBody) != nil {
			t.Fatalf("detail body: %d %s", detailRec.Code, detailRec.Body.String())
		}
		if _, ok := detailBody["process_state"]; ok {
			t.Fatalf("detail must not include process_state: %s", detailRec.Body.String())
		}
		detailKeys := make([]string, 0, len(detailBody))
		for k := range detailBody {
			detailKeys = append(detailKeys, k)
		}
		slices.Sort(detailKeys)
		wantDetailKeys := append(slices.Clone(wantListKeys), "additional_info", "created_at", "mycotoxin_results", "process_logs")
		slices.Sort(wantDetailKeys)
		wantDetailKeys = slices.DeleteFunc(wantDetailKeys, func(k string) bool { return k == "process_state" })
		if !slices.Equal(detailKeys, wantDetailKeys) {
			t.Fatalf("detail keys = %v, want %v", detailKeys, wantDetailKeys)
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
	NewHandler(NewService(store, Config{MaxFilterValues: 20})).Register(mux)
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
			!strings.HasPrefix(w.Body.String(), "{\"locations\":[{\"region\":\"North\",\"province\":\"Chiang Mai\"}],\"sub_types\":[\"Maize\"],\"toxins\":[{\"code\":\"AFB1\",\"label\":\"Aflatoxin B1\",\"family\":\"aflatoxin\"},") ||
			strings.Contains(w.Body.String(), "UNKNOWN") ||
			!strings.Contains(w.Body.String(), `"provinces":[{"province":"Chiang Mai","province_th":"เชียงใหม่","region":"Northern","districts":["Mueang Chiang Mai",`) ||
			!strings.HasSuffix(strings.TrimSpace(w.Body.String()), `{"province":"Yala","province_th":"ยะลา","region":"Southern","districts":[]}]}`) {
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

func TestHandlerWrites(t *testing.T) {
	t.Parallel()
	stamp := time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC)
	var gotCreate CreateInput
	var gotActor int64
	var gotPatch SamplePatch
	var gotScope rbac.ScopeFilter
	var gotDeleteID string
	failWith := func(id string) error {
		switch id {
		case "NOTFOUND":
			return ErrNotFound
		case "FORBIDDEN":
			return ErrScopeForbidden
		case "STALE":
			return ErrVersionConflict
		case "DUP":
			return ErrDuplicateSampleID
		case "ORDER":
			return ErrProcessOutOfOrder
		case "DONE":
			return ErrProcessComplete
		case "START":
			return ErrProcessAtStart
		case "DOWN":
			return errors.New("db down")
		}
		return nil
	}
	var gotStep ProcessStepInput
	var gotReverse ProcessStepReversalInput
	store := &stubStore{
		createFn: func(_ context.Context, in CreateInput, actorID int64) (SampleDetail, error) {
			gotCreate, gotActor = in, actorID
			if in.Fields.SubType == "Dup" {
				return SampleDetail{}, ErrDuplicateSampleID
			}
			return SampleDetail{SampleSummary: SampleSummary{SampleID: "RIC/2026 001"}}, nil
		},
		updateFn: func(_ context.Context, id string, sc rbac.ScopeFilter, p SamplePatch) (SampleDetail, error) {
			gotScope, gotPatch = sc, p
			if err := failWith(id); err != nil {
				return SampleDetail{}, err
			}
			return SampleDetail{SampleSummary: SampleSummary{SampleID: id}}, nil
		},
		deleteFn: func(_ context.Context, id string, _ rbac.ScopeFilter) error {
			gotDeleteID = id
			return failWith(id)
		},
		advanceFn: func(_ context.Context, id string, sc rbac.ScopeFilter, in ProcessStepInput) (SampleDetail, error) {
			gotScope, gotStep = sc, in
			if err := failWith(id); err != nil {
				return SampleDetail{}, err
			}
			return SampleDetail{SampleSummary: SampleSummary{SampleID: id}}, nil
		},
		reverseFn: func(_ context.Context, id string, sc rbac.ScopeFilter, in ProcessStepReversalInput) (SampleDetail, error) {
			gotScope, gotReverse = sc, in
			if err := failWith(id); err != nil {
				return SampleDetail{}, err
			}
			return SampleDetail{SampleSummary: SampleSummary{SampleID: id}}, nil
		},
	}
	mux := http.NewServeMux()
	NewHandler(NewService(store, Config{MaxFilterValues: 20})).Register(mux)

	do := func(method, target, body string, actor *rbac.Identity) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, target, strings.NewReader(body))
		if actor != nil {
			req = req.WithContext(rbac.WithIdentity(req.Context(), *actor))
		}
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		return rec
	}
	researcher := &rbac.Identity{UserID: 10, Role: rbac.RoleResearcher}
	admin := &rbac.Identity{UserID: 1, Role: rbac.RoleAdministrator}
	createBody := `{"sub_type":"Rice","region":"Central","province":"Bangkok","mycotoxin_results":{"AFB1":0.00001}}`
	patchBody := `{"updated_at":"2026-01-02T03:04:05Z","province":"Phuket"}`

	t.Run("RBAC: guest 401, researcher cannot delete, unknown role 403", func(t *testing.T) {
		t.Parallel()
		for _, tc := range []struct{ method, target string }{{"POST", "/api/v1/samples"}, {"PATCH", "/api/v1/samples/A"}, {"DELETE", "/api/v1/samples/A"}, {"POST", "/api/v1/samples/A/process-steps"}, {"POST", "/api/v1/samples/A/process-step-reversals"}, {"POST", "/api/v1/sample-deletions"}} {
			assertSampleProblem(t, do(tc.method, tc.target, "{}", nil), http.StatusUnauthorized, "MISSING_TOKEN")
			assertSampleProblem(t, do(tc.method, tc.target, "{}", &rbac.Identity{UserID: 5, Role: "none"}), http.StatusForbidden, "INSUFFICIENT_PERMISSION")
		}
		assertSampleProblem(t, do("DELETE", "/api/v1/samples/A", "", researcher), http.StatusForbidden, "INSUFFICIENT_PERMISSION")
		assertSampleProblem(t, do("POST", "/api/v1/samples/A/process-steps", "{}", researcher), http.StatusForbidden, "INSUFFICIENT_PERMISSION")
		assertSampleProblem(t, do("POST", "/api/v1/samples/A/process-step-reversals", "{}", researcher), http.StatusForbidden, "INSUFFICIENT_PERMISSION")
	})

	t.Run("process step is admin-only, maps the body and every domain error", func(t *testing.T) {
		stepBody := `{"state":"preparing","test_id":"T-9","notes":"ok","performed_by":"Nok","updated_at":"2026-01-02T03:04:05Z"}`
		rec := do("POST", "/api/v1/samples/OK-1/process-steps", stepBody, admin)
		if rec.Code != http.StatusOK || rec.Header().Get("Cache-Control") != "no-store" || !strings.Contains(rec.Body.String(), `"sample_id":"OK-1"`) || !strings.Contains(rec.Body.String(), `"process_logs":[]`) || strings.Contains(rec.Body.String(), `"process_state"`) {
			t.Fatalf("advance: %d %s", rec.Code, rec.Body.String())
		}
		if gotScope.ActorID != 1 || gotScope.Scope != rbac.ScopeLabAllSamples || gotStep.State != "preparing" || gotStep.TestID != "T-9" || gotStep.Notes != "ok" || gotStep.PerformedBy != "Nok" || !gotStep.ExpectedUpdatedAt.Equal(stamp) {
			t.Fatalf("store got scope=%+v in=%+v", gotScope, gotStep)
		}
		for id, want := range map[string][2]any{
			"NOTFOUND": {http.StatusNotFound, "RESOURCE_NOT_FOUND"}, "FORBIDDEN": {http.StatusForbidden, "SCOPE_FORBIDDEN"},
			"STALE": {http.StatusConflict, "VERSION_CONFLICT"}, "ORDER": {http.StatusConflict, "PROCESS_STEP_OUT_OF_ORDER"},
			"DONE": {http.StatusConflict, "PROCESS_COMPLETE"}, "DOWN": {http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE"},
		} {
			rec := do("POST", "/api/v1/samples/"+id+"/process-steps", stepBody, admin)
			assertSampleProblem(t, rec, want[0].(int), want[1].(string))
			if id == "ORDER" {
				var prob platform.Problem
				if err := json.Unmarshal(rec.Body.Bytes(), &prob); err != nil || !strings.Contains(prob.Detail, "taken back") {
					t.Fatalf("ORDER detail = %q err=%v, want a message that also covers taking a step back", prob.Detail, err)
				}
			}
		}
		assertSampleProblem(t, do("POST", "/api/v1/samples/A/process-steps", `{"state":"preparing","status":"completed"}`, admin), http.StatusBadRequest, "VALIDATION_ERROR")
		assertSampleProblem(t, do("POST", "/api/v1/samples/A/process-steps", `{"state":"preparing"}`, admin), http.StatusBadRequest, "VALIDATION_ERROR")
		assertSampleProblem(t, do("POST", "/api/v1/samples/A/process-steps", `{"state":"nope","updated_at":"2026-01-02T03:04:05Z"}`, admin), http.StatusUnprocessableEntity, "SAMPLE_INVALID")
	})

	t.Run("process step reversal is admin-only, maps the body and every domain error", func(t *testing.T) {
		body := `{"state":"preparing","reason":"wrong step","updated_at":"2026-01-02T03:04:05Z"}`
		rec := do("POST", "/api/v1/samples/OK-1/process-step-reversals", body, admin)
		if rec.Code != http.StatusOK || rec.Header().Get("Cache-Control") != "no-store" || !strings.Contains(rec.Body.String(), `"sample_id":"OK-1"`) || !strings.Contains(rec.Body.String(), `"process_logs":[]`) {
			t.Fatalf("reverse: %d %s", rec.Code, rec.Body.String())
		}
		if gotScope.ActorID != 1 || gotScope.Scope != rbac.ScopeLabAllSamples || gotReverse.State != "preparing" || gotReverse.Reason != "wrong step" || !gotReverse.ExpectedUpdatedAt.Equal(stamp) {
			t.Fatalf("store got scope=%+v in=%+v", gotScope, gotReverse)
		}
		for id, want := range map[string][2]any{
			"NOTFOUND": {http.StatusNotFound, "RESOURCE_NOT_FOUND"}, "FORBIDDEN": {http.StatusForbidden, "SCOPE_FORBIDDEN"},
			"STALE": {http.StatusConflict, "VERSION_CONFLICT"}, "ORDER": {http.StatusConflict, "PROCESS_STEP_OUT_OF_ORDER"},
			"START": {http.StatusConflict, "PROCESS_AT_START"}, "DOWN": {http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE"},
		} {
			rec := do("POST", "/api/v1/samples/"+id+"/process-step-reversals", body, admin)
			assertSampleProblem(t, rec, want[0].(int), want[1].(string))
			if id == "ORDER" {
				var prob platform.Problem
				if err := json.Unmarshal(rec.Body.Bytes(), &prob); err != nil || !strings.Contains(prob.Detail, "taken back") {
					t.Fatalf("ORDER detail = %q err=%v, want a message that also covers taking a step back", prob.Detail, err)
				}
			}
		}
		assertSampleProblem(t, do("POST", "/api/v1/samples/A/process-step-reversals", `{"state":"preparing","reason":"x","status":"completed"}`, admin), http.StatusBadRequest, "VALIDATION_ERROR")
		assertSampleProblem(t, do("POST", "/api/v1/samples/A/process-step-reversals", `{"state":"preparing","reason":"x"}`, admin), http.StatusBadRequest, "VALIDATION_ERROR")
		assertSampleProblem(t, do("POST", "/api/v1/samples/A/process-step-reversals", `{"state":"preparing","reason":"  ","updated_at":"2026-01-02T03:04:05Z"}`, admin), http.StatusUnprocessableEntity, "SAMPLE_INVALID")
		assertSampleProblem(t, do("POST", "/api/v1/samples/A/process-step-reversals", `{"state":"nope","reason":"x","updated_at":"2026-01-02T03:04:05Z"}`, admin), http.StatusUnprocessableEntity, "SAMPLE_INVALID")
	})

	t.Run("create returns 201 with Location, owner from the token, and exact decimals", func(t *testing.T) {
		rec := do("POST", "/api/v1/samples", createBody, researcher)
		if rec.Code != http.StatusCreated || rec.Header().Get("Location") != "/api/v1/sample-details?sample_id=RIC%2F2026+001" || rec.Header().Get("Cache-Control") != "no-store" || strings.Contains(rec.Body.String(), `"process_state"`) {
			t.Fatalf("create: %d %v %s", rec.Code, rec.Header(), rec.Body.String())
		}
		if gotActor != 10 || len(gotCreate.Results) != 1 || gotCreate.Results[0].Value != "0.00001" {
			t.Fatalf("store got actor=%d in=%+v", gotActor, gotCreate)
		}
	})

	t.Run("create error mapping", func(t *testing.T) {
		t.Parallel()
		assertSampleProblem(t, do("POST", "/api/v1/samples", `{"sub_type":"Dup","region":"Northern","province":"Chiang Mai"}`, researcher), http.StatusConflict, "DUPLICATE_SAMPLE_ID")
		for _, body := range []string{`{`, `{"nope":1}`, `{"sub_type":"S"} {}`, `{"recorded_by_id":3}`, `{"mycotoxin_results":{"AFB1":true}}`} {
			assertSampleProblem(t, do("POST", "/api/v1/samples", body, researcher), http.StatusBadRequest, "VALIDATION_ERROR")
		}
		rec := do("POST", "/api/v1/samples", `{"sample_id":"test-1"}`, researcher)
		assertSampleProblem(t, rec, http.StatusUnprocessableEntity, "SAMPLE_INVALID")
		var prob platform.Problem
		_ = json.Unmarshal(rec.Body.Bytes(), &prob)
		if len(prob.Errors) != 4 || prob.Errors[0].Field != "sample_id" || prob.Errors[0].Code != "RESERVED_SAMPLE_ID" {
			t.Fatalf("field errors = %+v", prob.Errors)
		}
	})

	t.Run("update maps patch, scope and every domain error", func(t *testing.T) {
		rec := do("PATCH", "/api/v1/samples/OK-1", patchBody, admin)
		if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"sample_id":"OK-1"`) || strings.Contains(rec.Body.String(), `"process_state"`) {
			t.Fatalf("update: %d %s", rec.Code, rec.Body.String())
		}
		if gotScope.ActorID != 1 || gotScope.Scope != rbac.ScopeLabAllSamples || !gotPatch.ExpectedUpdatedAt.Equal(stamp) || *gotPatch.Region.Value != "Southern" {
			t.Fatalf("store got scope=%+v patch=%+v", gotScope, gotPatch)
		}
		rec = do("PATCH", "/api/v1/samples/OK-1", `{"updated_at":"2026-01-02T03:04:05Z","remove_mycotoxin_results":["AFB1"]}`, admin)
		if rec.Code != http.StatusOK || len(gotPatch.Removed) != 1 || gotPatch.Removed[0] != "AFB1" {
			t.Fatalf("removal: %d %s, store got %+v", rec.Code, rec.Body.String(), gotPatch)
		}
		for id, want := range map[string][2]any{
			"NOTFOUND": {http.StatusNotFound, "RESOURCE_NOT_FOUND"}, "FORBIDDEN": {http.StatusForbidden, "SCOPE_FORBIDDEN"},
			"STALE": {http.StatusConflict, "VERSION_CONFLICT"}, "DOWN": {http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE"},
		} {
			assertSampleProblem(t, do("PATCH", "/api/v1/samples/"+id, patchBody, researcher), want[0].(int), want[1].(string))
		}
		assertSampleProblem(t, do("PATCH", "/api/v1/samples/A", `{"region":"R"}`, researcher), http.StatusBadRequest, "VALIDATION_ERROR")
		assertSampleProblem(t, do("PATCH", "/api/v1/samples/A", `{"updated_at":"2026-01-02T03:04:05Z","status":"completed"}`, researcher), http.StatusBadRequest, "VALIDATION_ERROR")
		assertSampleProblem(t, do("PATCH", "/api/v1/samples/A", `{"updated_at":"2026-01-02T03:04:05Z","sample_id":"B"}`, researcher), http.StatusBadRequest, "VALIDATION_ERROR")
		assertSampleProblem(t, do("PATCH", "/api/v1/samples/A", `{"updated_at":"2026-01-02T03:04:05Z"}`, researcher), http.StatusUnprocessableEntity, "SAMPLE_INVALID")
		for _, rec := range []*httptest.ResponseRecorder{
			do("PATCH", "/api/v1/samples/A", `{"region":"R2"}`, researcher),
			do("POST", "/api/v1/samples/A/process-steps", `{"state":"preparing"}`, admin),
			do("POST", "/api/v1/samples/A/process-step-reversals", `{"state":"preparing","reason":"x"}`, admin),
		} {
			if body := rec.Body.String(); !strings.Contains(body, `"detail":"updated_at is required in the request body"`) {
				t.Errorf("missing updated_at body = %s", body)
			}
			assertSampleProblem(t, rec, http.StatusBadRequest, "VALIDATION_ERROR")
		}
	})

	t.Run("delete is admin-only, returns 204, and maps errors", func(t *testing.T) {
		rec := do("DELETE", "/api/v1/samples/DEL-1", "", admin)
		if rec.Code != http.StatusNoContent || rec.Body.Len() != 0 || gotDeleteID != "DEL-1" {
			t.Fatalf("delete: %d %q id=%q", rec.Code, rec.Body.String(), gotDeleteID)
		}
		assertSampleProblem(t, do("DELETE", "/api/v1/samples/NOTFOUND", "", admin), http.StatusNotFound, "RESOURCE_NOT_FOUND")
		assertSampleProblem(t, do("DELETE", "/api/v1/samples/DOWN", "", admin), http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE")
	})

	t.Run("duplicate and blank path ids", func(t *testing.T) {
		t.Parallel()
		assertSampleProblem(t, do("PATCH", "/api/v1/samples/DUP", patchBody, admin), http.StatusConflict, "DUPLICATE_SAMPLE_ID")
		assertSampleProblem(t, do("PATCH", "/api/v1/samples/%20", patchBody, admin), http.StatusBadRequest, "VALIDATION_ERROR")
		assertSampleProblem(t, do("DELETE", "/api/v1/samples/%20", "", admin), http.StatusBadRequest, "VALIDATION_ERROR")
	})
}

func TestHandlerDeleteSamples(t *testing.T) {
	t.Parallel()
	var gotIDs []string
	var gotScope rbac.ScopeFilter
	calls := 0
	var fail error
	store := &stubStore{deleteManyFn: func(_ context.Context, ids []string, sc rbac.ScopeFilter) error {
		calls++
		gotIDs, gotScope = ids, sc
		return fail
	}}
	mux := http.NewServeMux()
	NewHandler(NewService(store, Config{MaxFilterValues: 20, MaxDelete: 2})).Register(mux)
	do := func(body string, actor *rbac.Identity) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodPost, "/api/v1/sample-deletions", strings.NewReader(body))
		if actor != nil {
			req = req.WithContext(rbac.WithIdentity(req.Context(), *actor))
		}
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		return rec
	}
	researcher := &rbac.Identity{UserID: 10, Role: rbac.RoleResearcher}
	admin := &rbac.Identity{UserID: 1, Role: rbac.RoleAdministrator}

	t.Run("checks authentication and permission before reading the body", func(t *testing.T) {
		for _, tc := range []struct {
			name   string
			actor  *rbac.Identity
			status int
			code   string
		}{
			{"guest", nil, http.StatusUnauthorized, "MISSING_TOKEN"},
			{"unknown role", &rbac.Identity{UserID: 5, Role: "none"}, http.StatusForbidden, "INSUFFICIENT_PERMISSION"},
			{"researcher", researcher, http.StatusForbidden, "INSUFFICIENT_PERMISSION"},
		} {
			assertSampleProblem(t, do(`{`, tc.actor), tc.status, tc.code)
		}
		if calls != 0 {
			t.Fatalf("store called %d times for refused requests", calls)
		}
	})

	t.Run("admin deletes trimmed unique IDs and answers 204", func(t *testing.T) {
		gotIDs, calls, fail = nil, 0, nil
		rec := do(`{"sample_ids":[" A ","B","A"]}`, admin)
		if rec.Code != http.StatusNoContent || rec.Header().Get("Cache-Control") != "no-store" || rec.Body.Len() != 0 || !slices.Equal(gotIDs, []string{"A", "B"}) ||
			gotScope.ActorID != 1 || gotScope.Scope != rbac.ScopeLabAllSamples || calls != 1 {
			t.Fatalf("delete: code=%d body=%q ids=%v scope=%+v calls=%d", rec.Code, rec.Body.String(), gotIDs, gotScope, calls)
		}
	})

	t.Run("malformed request bodies, blank IDs and over-limit lists are 400", func(t *testing.T) {
		gotIDs, calls, fail = nil, 0, nil
		for _, tc := range []struct {
			body string
			want string
		}{
			{`{`, "valid JSON"},
			{`{"sample_ids":["A"]} {}`, "exactly one JSON object"},
			{`{"nope":1}`, "unknown field"},
			{`{"sample_ids":"A"}`, "wrong type"},
			{`{"sample_ids":[]}`, "sample_ids"},
			{`{"sample_ids":["A"," "]}`, "sample_ids"},
			{`{"sample_ids":["A","B","C"]}`, "at most 2 values"},
		} {
			rec := do(tc.body, admin)
			assertSampleProblem(t, rec, http.StatusBadRequest, "VALIDATION_ERROR")
			if !strings.Contains(rec.Body.String(), tc.want) {
				t.Errorf("%s: body = %s, want %q", tc.body, rec.Body.String(), tc.want)
			}
		}
		if calls != 0 {
			t.Fatalf("store called %d times for malformed requests", calls)
		}
	})

	t.Run("missing IDs answer 404 with every missing ID in errors[]", func(t *testing.T) {
		gotIDs, calls, fail = nil, 0, &MissingSamplesError{IDs: []string{"A", "B"}}
		rec := do(`{"sample_ids":["A","B"]}`, admin)
		assertSampleProblem(t, rec, http.StatusNotFound, "RESOURCE_NOT_FOUND")
		var prob platform.Problem
		if err := json.Unmarshal(rec.Body.Bytes(), &prob); err != nil {
			t.Fatalf("unmarshal: %v", err)
		}
		want := []platform.FieldError{{Field: "sample_ids", Code: "NOT_FOUND", Message: "A"}, {Field: "sample_ids", Code: "NOT_FOUND", Message: "B"}}
		if !slices.Equal(prob.Errors, want) || calls != 1 || !slices.Equal(gotIDs, []string{"A", "B"}) {
			t.Fatalf("problem=%+v errors=%+v ids=%v calls=%d", prob, prob.Errors, gotIDs, calls)
		}
	})

	t.Run("scope and database errors map like the other writes", func(t *testing.T) {
		gotIDs, calls = nil, 0
		fail = ErrScopeForbidden
		assertSampleProblem(t, do(`{"sample_ids":["A"]}`, admin), http.StatusForbidden, "SCOPE_FORBIDDEN")
		fail = errors.New("db down")
		assertSampleProblem(t, do(`{"sample_ids":["A"]}`, admin), http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE")
	})
}
