package platform_test

import (
	"bytes"
	"cmp"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"reflect"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/agriscan-pro/agriscan/backend/internal/platform"
)

var okHandler = http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
	w.WriteHeader(http.StatusOK)
})

func TestStrictURL(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		name, path, raw, detail string
		values                  url.Values
	}{
		{name: "empty", values: url.Values{}},
		{name: "repeated and encoded", raw: "region=เหนือ&region=Central&search=A%2BB%3B%25ZZ",
			values: url.Values{"region": {"เหนือ", "Central"}, "search": {"A+B;%ZZ"}}},
		{name: "written escapes", path: "/%E0%B8%82%2500", raw: "search=%2500%25FF", values: url.Values{"search": {"%00%FF"}}},
		{name: "bad escape", raw: "from=2026-01-01&region=%ZZ", detail: `invalid URL escape "%ZZ"`},
		{name: "semicolon", raw: "from=2026-01-01&region=a;b", detail: "invalid semicolon separator in query"},
		{name: "NUL in a value", raw: "region=Central&search=a%00", detail: "the URL must be UTF-8 text without NUL"},
		{name: "NUL in a name", raw: "a%00=1", detail: "the URL must be UTF-8 text without NUL"},
		{name: "value that is not UTF-8", raw: "search=%FF", detail: "the URL must be UTF-8 text without NUL"},
		{name: "NUL in the path", path: "/samples/A%00", detail: "the URL must be UTF-8 text without NUL"},
		{name: "path that is not UTF-8", path: "/samples/%FF", detail: "the URL must be UTF-8 text without NUL"},
		{name: "character cut in two", path: "/%C3", raw: "%A9", detail: "the URL must be UTF-8 text without NUL"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			called := false
			h := platform.StrictURL(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				called = true
				if r.URL.RawQuery != tc.raw || !reflect.DeepEqual(r.URL.Query(), tc.values) {
					t.Errorf("forwarded query %q (%v), want %q (%v)", r.URL.RawQuery, r.URL.Query(), tc.raw, tc.values)
				}
				w.WriteHeader(http.StatusNoContent)
			}))
			rec := httptest.NewRecorder()
			h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, cmp.Or(tc.path, "/")+"?"+tc.raw, nil))
			if tc.detail == "" {
				if !called || rec.Code != http.StatusNoContent {
					t.Fatalf("called = %t, response = %d %s", called, rec.Code, rec.Body.String())
				}
				return
			}
			var prob platform.Problem
			if err := json.Unmarshal(rec.Body.Bytes(), &prob); called || err != nil || rec.Code != http.StatusBadRequest ||
				rec.Header().Get("Content-Type") != platform.ProblemContentType || prob.Code != "VALIDATION_ERROR" || prob.Detail != tc.detail {
				t.Fatalf("called = %t, response = %d %s, err = %v", called, rec.Code, rec.Body.String(), err)
			}
		})
	}
}

func TestToday(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		name              string
		year              int
		month             time.Month
		day, hour, minute int
		want              string
	}{
		{"23:59 Bangkok", 2026, 12, 31, 23, 59, "2026-12-31"},
		{"00:00 Bangkok across year end", 2027, 1, 1, 0, 0, "2027-01-01"},
		{"06:59 Bangkok across year end", 2027, 1, 1, 6, 59, "2027-01-01"},
	} {
		now := time.Date(tc.year, tc.month, tc.day, tc.hour, tc.minute, 0, 0, platform.Bangkok).UTC()
		got := platform.Today(now)
		if got.Format(time.DateOnly) != tc.want || got.Location() != time.UTC || got.Hour() != 0 || got.Minute() != 0 || got.Second() != 0 || got.Nanosecond() != 0 {
			t.Errorf("%s: Today(%s) = %s (%s), want %s UTC midnight", tc.name, now, got, got.Location(), tc.want)
		}
	}
}

func TestParseCalendarDate(t *testing.T) {
	t.Parallel()
	for _, raw := range []string{"2026-02-30", "0000-01-01"} {
		if got, err := platform.ParseCalendarDate(time.DateOnly, raw, time.UTC); err == nil {
			t.Errorf("ParseCalendarDate(%q) = %v, want an error", raw, got)
		}
	}
	for _, loc := range []*time.Location{time.UTC, platform.Bangkok} {
		got, err := platform.ParseCalendarDate(time.DateOnly, "0001-01-01", loc)
		want := time.Date(1, 1, 1, 0, 0, 0, 0, loc)
		if err != nil || got != want {
			t.Errorf("ParseCalendarDate(0001-01-01, %s) = %v, %v, want %v", loc, got, err, want)
		}
	}
}

func TestWriteJSONStream(t *testing.T) {
	t.Parallel()
	rec := httptest.NewRecorder()
	platform.WriteJSON(rec, http.StatusAccepted, platform.JSONStream(func(w io.Writer) error {
		_, err := io.WriteString(w, `{"data":[1,2]}`)
		return err
	}))
	if rec.Code != http.StatusAccepted || rec.Header().Get("Content-Type") != "application/json" || rec.Body.String() != `{"data":[1,2]}` {
		t.Fatalf("streamed JSON: status=%d headers=%v body=%q", rec.Code, rec.Header(), rec.Body.String())
	}
}

func TestMiddlewareAndProblem(t *testing.T) {
	t.Parallel()

	t.Run("RequestID preserves valid ID, replaces absent or >128-char ID, and propagates in context", func(t *testing.T) {
		t.Parallel()
		h := platform.RequestID(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			platform.WriteJSON(w, http.StatusOK, map[string]string{"id": platform.RequestIDFromContext(r.Context())})
		}))

		cases := []struct {
			name     string
			incoming string
			wantSame bool
		}{
			{"absent", "", false},
			{"too long", strings.Repeat("x", 129), false},
			{"valid", "custom-req-123", true},
		}
		for _, tc := range cases {
			req := httptest.NewRequest(http.MethodGet, "/test", nil)
			if tc.incoming != "" {
				req.Header.Set(platform.HeaderRequestID, tc.incoming)
			}
			rec := httptest.NewRecorder()
			h.ServeHTTP(rec, req)
			hdrID := rec.Header().Get(platform.HeaderRequestID)
			var body map[string]string
			if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
				t.Fatalf("%s: unmarshal body: %v", tc.name, err)
			}
			if rec.Code != http.StatusOK || hdrID == "" || body["id"] != hdrID {
				t.Fatalf("%s: code=%d header=%q body=%+v", tc.name, rec.Code, hdrID, body)
			}
			if tc.wantSame && hdrID != tc.incoming {
				t.Fatalf("%s: expected incoming ID %q preserved, got %q", tc.name, tc.incoming, hdrID)
			}
			if !tc.wantSame && hdrID == tc.incoming {
				t.Fatalf("%s: expected new generated ID replacing %q", tc.name, tc.incoming)
			}
		}
	})

	t.Run("OriginVerify blocks invalid header and allows valid header", func(t *testing.T) {
		t.Parallel()
		h := platform.RequestID(platform.OriginVerify("edge-secret")(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.WriteHeader(http.StatusNoContent)
		})))

		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/v1/samples", nil))
		if rec.Code != http.StatusForbidden {
			t.Fatalf("expected 403, got %d", rec.Code)
		}
		var prob platform.Problem
		if err := json.Unmarshal(rec.Body.Bytes(), &prob); err != nil {
			t.Fatalf("unmarshal problem: %v", err)
		}
		if prob.Code != "ORIGIN_VERIFY_FAILED" || prob.Status != http.StatusForbidden || prob.RequestID == "" {
			t.Fatalf("unexpected problem: %+v", prob)
		}

		reqOK := httptest.NewRequest(http.MethodGet, "/api/v1/samples", nil)
		reqOK.Header.Set(platform.HeaderOriginVerify, "edge-secret")
		recOK := httptest.NewRecorder()
		h.ServeHTTP(recOK, reqOK)
		if recOK.Code != http.StatusNoContent {
			t.Fatalf("expected 204, got %d", recOK.Code)
		}
	})

	t.Run("Recover logs panic and returns 500 RFC 9457, and works with nil logger", func(t *testing.T) {
		t.Parallel()
		var logBuf bytes.Buffer
		logger := slog.New(slog.NewJSONHandler(&logBuf, nil))
		h := platform.RequestID(platform.Logger(logger)(platform.Recover(logger)(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {
			panic("boom")
		}))))

		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/panic", nil))
		if rec.Code != http.StatusInternalServerError || rec.Header().Get("Content-Type") != platform.ProblemContentType {
			t.Fatalf("expected 500 problem+json, got code=%d ct=%q", rec.Code, rec.Header().Get("Content-Type"))
		}
		var prob platform.Problem
		if err := json.Unmarshal(rec.Body.Bytes(), &prob); err != nil || prob.Code != "INTERNAL_ERROR" || prob.RequestID == "" {
			t.Fatalf("unexpected panic problem: %+v err=%v", prob, err)
		}
		logText := logBuf.String()
		if !strings.Contains(logText, `"http_panic_recovered"`) || !strings.Contains(logText, `"http_request"`) || !strings.Contains(logText, `"status":500`) {
			t.Fatalf("expected panic and request log entries, got %s", logText)
		}

		// Normal non-panicking requests pass through untouched.
		recPass := httptest.NewRecorder()
		platform.Recover(logger)(okHandler).ServeHTTP(recPass, httptest.NewRequest(http.MethodGet, "/ok", nil))
		if recPass.Code != http.StatusOK {
			t.Fatalf("expected 200 pass-through, got %d", recPass.Code)
		}

		recNil := httptest.NewRecorder()
		platform.Recover(nil)(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {
			panic("nil-logger")
		})).ServeHTTP(recNil, httptest.NewRequest(http.MethodGet, "/panic2", nil))
		if recNil.Code != http.StatusInternalServerError {
			t.Fatalf("expected 500 with nil logger, got %d", recNil.Code)
		}

		// http.ErrAbortHandler must be re-panicked untouched without appending RFC 9457 JSON or logging panic.
		var abortBuf bytes.Buffer
		abortLogger := slog.New(slog.NewJSONHandler(&abortBuf, nil))
		recAbort := httptest.NewRecorder()
		var gotPanic any
		func() {
			defer func() { gotPanic = recover() }()
			platform.Recover(abortLogger)(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
				_, _ = w.Write([]byte("partial-csv"))
				panic(http.ErrAbortHandler)
			})).ServeHTTP(recAbort, httptest.NewRequest(http.MethodGet, "/abort", nil))
		}()
		abortErr, ok := gotPanic.(error)
		if !ok || !errors.Is(abortErr, http.ErrAbortHandler) || recAbort.Body.String() != "partial-csv" || abortBuf.Len() != 0 {
			t.Fatalf("ErrAbortHandler mismatch: panic=%v body=%q log=%q", gotPanic, recAbort.Body.String(), abortBuf.String())
		}
		// Non-abort error value still triggers 500 recovery.
		recOtherErr := httptest.NewRecorder()
		platform.Recover(nil)(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {
			panic(errors.New("other error"))
		})).ServeHTTP(recOtherErr, httptest.NewRequest(http.MethodGet, "/panic3", nil))
		if recOtherErr.Code != http.StatusInternalServerError {
			t.Fatalf("expected 500 for non-abort error panic, got %d", recOtherErr.Code)
		}
	})

	t.Run("IPRateLimiter enforces limits, Retry-After floor, trusted rightmost XFF hops, and >4096 reset", func(t *testing.T) {
		t.Parallel()
		rl := platform.NewIPRateLimiter(0.5, 1, 1)
		h := platform.RequestID(rl.Wrap(okHandler))
		send := func(handler http.Handler, remote string, xff ...string) *httptest.ResponseRecorder {
			req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", nil)
			req.RemoteAddr = remote
			for _, line := range xff {
				req.Header.Add("X-Forwarded-For", line)
			}
			rec := httptest.NewRecorder()
			handler.ServeHTTP(rec, req)
			return rec
		}

		if rec := send(h, "192.0.2.10:1234"); rec.Code != http.StatusOK {
			t.Fatalf("first request status = %d, want 200", rec.Code)
		}
		rec429 := send(h, "192.0.2.10:1234")
		var prob429 platform.Problem
		_ = json.Unmarshal(rec429.Body.Bytes(), &prob429)
		if rec429.Code != http.StatusTooManyRequests || rec429.Header().Get("Retry-After") != "2" || prob429.Code != "RATE_LIMIT_EXCEEDED" {
			t.Fatalf("second request status=%d Retry-After=%q prob=%+v", rec429.Code, rec429.Header().Get("Retry-After"), prob429)
		}

		// Nil IPRateLimiter acts as transparent pass-through.
		var nilRL *platform.IPRateLimiter
		recNilRL := send(nilRL.Wrap(okHandler), "192.0.2.1:1")
		if recNilRL.Code != http.StatusOK {
			t.Fatalf("nil IPRateLimiter expected 200, got %d", recNilRL.Code)
		}

		// Rightmost hop (trustedProxyHops=1) resists XFF prefix spoofing: shared trailing proxy IP triggers 429.
		if rec := send(h, "", "1.2.3.4, 203.0.113.9"); rec.Code != http.StatusOK {
			t.Fatalf("expected 200 for first rightmost XFF IP, got %d", rec.Code)
		}
		if rec := send(h, "", "9.9.9.9, 203.0.113.9"); rec.Code != http.StatusTooManyRequests {
			t.Fatalf("expected 429 for spoofed XFF prefix sharing rightmost trusted hop, got %d", rec.Code)
		}
		if rec := send(h, "", "203.0.113.2"); rec.Code != http.StatusOK {
			t.Fatalf("expected 200 for single XFF IP, got %d", rec.Code)
		}
		// Several header lines are one list, so the trusted hop is on the last line.
		if rec := send(h, "", "198.51.100.1", "203.0.113.77"); rec.Code != http.StatusOK {
			t.Fatalf("expected 200 for the first request with two XFF lines, got %d", rec.Code)
		}
		if rec := send(h, "", "198.51.100.2", "203.0.113.77"); rec.Code != http.StatusTooManyRequests {
			t.Fatalf("expected 429 for the same last XFF line, got %d", rec.Code)
		}
		if rec := send(h, "", "198.51.100.1"); rec.Code != http.StatusOK {
			t.Fatalf("expected 200 for the address of the earlier line on its own, got %d", rec.Code)
		}
		if rec := send(h, "192.0.2.99"); rec.Code != http.StatusOK {
			t.Fatalf("expected 200 for bare RemoteAddr, got %d", rec.Code)
		}

		// trustedProxyHops=0 ignores spoofed XFF completely and limits on RemoteAddr.
		hNoTrust := platform.NewIPRateLimiter(0.001, 1, 0).Wrap(okHandler)
		if rec := send(hNoTrust, "192.0.2.20:5000", "198.51.100.1"); rec.Code != http.StatusOK {
			t.Fatalf("trustedProxyHops=0 first req got %d", rec.Code)
		}
		if rec := send(hNoTrust, "192.0.2.20:5001", "198.51.100.2"); rec.Code != http.StatusTooManyRequests {
			t.Fatalf("trustedProxyHops=0 should ignore XFF and rate limit by RemoteAddr host, got %d", rec.Code)
		}

		// trustedProxyHops=2 with too few hops or blank hop falls back cleanly to RemoteAddr.
		hTwoHops := platform.NewIPRateLimiter(0.001, 1, 2).Wrap(okHandler)
		if rec := send(hTwoHops, "192.0.2.30:1000", "203.0.113.5"); rec.Code != http.StatusOK {
			t.Fatalf("short XFF fallback first req got %d", rec.Code)
		}
		if rec := send(hTwoHops, "192.0.2.30:1001", ", 10.0.0.1"); rec.Code != http.StatusTooManyRequests {
			t.Fatalf("blank selected XFF hop should fall back to RemoteAddr host and return 429, got %d", rec.Code)
		}

		// Two trusted hops on two header lines: the address before them counts, whatever the last hop is.
		if rec := send(hTwoHops, "192.0.2.41:1", "198.51.100.40", "203.0.113.1"); rec.Code != http.StatusOK {
			t.Fatalf("two XFF lines first req got %d", rec.Code)
		}
		if rec := send(hTwoHops, "192.0.2.42:1", "198.51.100.40", "203.0.113.2"); rec.Code != http.StatusTooManyRequests {
			t.Fatalf("the address on the earlier XFF line should be limited, got %d", rec.Code)
		}

		// High-rate limiter (limit >= 1) clamps Retry-After at >= 1 and resets >4096 IPs cleanly.
		rlFast := platform.NewIPRateLimiter(5, 1, 1)
		hFast := rlFast.Wrap(okHandler)
		exhaustFirst := func() int {
			return send(hFast, "", "198.51.100.1").Code
		}
		if code := exhaustFirst(); code != http.StatusOK {
			t.Fatalf("expected 200 before exhaustion, got %d", code)
		}
		if recFast429 := send(hFast, "", "198.51.100.1"); recFast429.Code != http.StatusTooManyRequests || recFast429.Header().Get("Retry-After") != "1" {
			t.Fatalf("expected 429 Retry-After=1, got code=%d header=%q", recFast429.Code, recFast429.Header().Get("Retry-After"))
		}
		for i := range 4100 {
			if rec := send(hFast, "", "10.0."+strconv.Itoa(i/256)+"."+strconv.Itoa(i%256)); rec.Code != http.StatusOK {
				t.Fatalf("bucket %d expected 200, got %d", i, rec.Code)
			}
		}
		if code := exhaustFirst(); code != http.StatusOK {
			t.Fatalf("expected 198.51.100.1 bucket reset back to 200 after >4096 IPs, got %d", code)
		}
	})

	t.Run("SecurityHeaders, NoStore, OriginVerify empty, Logger nil, and WriteProblem without RequestID", func(t *testing.T) {
		t.Parallel()
		h := platform.SecurityHeaders(platform.Logger(nil)(platform.OriginVerify("")(platform.NoStore(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			platform.WriteProblem(w, r, http.StatusBadRequest, "BAD", "bad req")
		})))))
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/nostore", nil))
		var prob platform.Problem
		if err := json.Unmarshal(rec.Body.Bytes(), &prob); err != nil {
			t.Fatalf("unmarshal problem: %v", err)
		}
		if rec.Code != http.StatusBadRequest || rec.Header().Get("Cache-Control") != "no-store" ||
			rec.Header().Get("X-Content-Type-Options") != "nosniff" ||
			rec.Header().Get("X-Frame-Options") != "DENY" ||
			rec.Header().Get("Referrer-Policy") != "no-referrer" ||
			rec.Header().Get("Content-Type") != platform.ProblemContentType ||
			prob.Code != "BAD" || prob.Detail != "bad req" || prob.RequestID != "" {
			t.Fatalf("unexpected problem response: code=%d headers=%v prob=%+v", rec.Code, rec.Header(), prob)
		}
	})
}

func TestLoggerUnwrapsResponseWriter(t *testing.T) {
	t.Parallel()
	logger := slog.New(slog.NewJSONHandler(io.Discard, nil))
	rec := httptest.NewRecorder()
	var reached bool
	h := platform.Logger(logger)(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		unwrapper, ok := w.(interface{ Unwrap() http.ResponseWriter })
		if !ok {
			t.Fatal("Logger ResponseWriter has no Unwrap")
		}
		if unwrapper.Unwrap() != rec {
			t.Fatalf("Unwrap = %T, want the recorder underneath", unwrapper.Unwrap())
		}
		reached = true
		w.WriteHeader(http.StatusNoContent)
	}))
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/unwrap", nil))
	if !reached || rec.Code != http.StatusNoContent {
		t.Fatalf("handler reached=%v status=%d", reached, rec.Code)
	}
}

func TestWriteFieldProblem(t *testing.T) {
	t.Parallel()
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/x", nil)
	platform.WriteFieldProblem(rec, req, http.StatusUnprocessableEntity, "SAMPLE_INVALID", "bad", []platform.FieldError{{Field: "region", Code: "MISSING_REQUIRED_FIELD", Message: "region is required"}})
	var got platform.Problem
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil || rec.Code != http.StatusUnprocessableEntity || rec.Header().Get("Content-Type") != platform.ProblemContentType ||
		len(got.Errors) != 1 || got.Errors[0].Field != "region" || got.Code != "SAMPLE_INVALID" {
		t.Fatalf("field problem = %d %+v err=%v", rec.Code, got, err)
	}
	rec = httptest.NewRecorder()
	platform.WriteProblem(rec, req, http.StatusBadRequest, "VALIDATION_ERROR", "bad")
	if strings.Contains(rec.Body.String(), `"errors"`) {
		t.Fatalf("plain problems must omit errors: %s", rec.Body.String())
	}
}

func TestWriteMissingColumnsProblem(t *testing.T) {
	t.Parallel()
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/x", nil)
	platform.WriteMissingColumnsProblem(rec, req, http.StatusUnprocessableEntity, "INVALID_FILE_FORMAT", "missing province", []string{"province"})
	var got platform.Problem
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil || rec.Code != http.StatusUnprocessableEntity ||
		got.Code != "INVALID_FILE_FORMAT" || !slices.Equal(got.MissingColumns, []string{"province"}) {
		t.Fatalf("missing columns problem = %d %+v err=%v", rec.Code, got, err)
	}
	rec = httptest.NewRecorder()
	platform.WriteProblem(rec, req, http.StatusBadRequest, "VALIDATION_ERROR", "bad")
	if strings.Contains(rec.Body.String(), `"missing_columns"`) {
		t.Fatalf("plain problems must omit missing_columns: %s", rec.Body.String())
	}
}

func TestDecodeJSONBody(t *testing.T) {
	t.Parallel()
	type body struct {
		Name string `json:"name"`
	}
	for _, tc := range []struct {
		name, raw string
		maxBytes  int64
		ok        bool
		wantName  string
	}{
		{"valid object", `{"name":"a"}`, 64, true, "a"},
		{"unknown field", `{"other":1}`, 64, false, ""},
		{"not an object", `[1]`, 64, false, ""},
		{"trailing second object", `{"name":"a"}{"name":"b"}`, 64, false, ""},
		{"over the size cap", `{"name":"` + strings.Repeat("x", 80) + `"}`, 64, false, ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			rec := httptest.NewRecorder()
			req := httptest.NewRequest(http.MethodPost, "/x", strings.NewReader(tc.raw))
			var got body
			ok := platform.DecodeJSONBody(rec, req, &got, tc.maxBytes)
			if ok != tc.ok || (tc.ok && got.Name != tc.wantName) { // a rejected body may have filled dst partly
				t.Fatalf("ok=%v body=%+v, want ok=%v name=%q", ok, got, tc.ok, tc.wantName)
			}
			if !tc.ok {
				var prob platform.Problem
				if rec.Code != http.StatusBadRequest || json.Unmarshal(rec.Body.Bytes(), &prob) != nil || prob.Code != "VALIDATION_ERROR" {
					t.Fatalf("status=%d problem=%+v", rec.Code, prob)
				}
			}
		})
	}
}

func TestContainsPattern(t *testing.T) {
	t.Parallel()
	for in, want := range map[string]string{"": "%%", "rice": "%rice%", `50%_\ off`: `%50\%\_\\ off%`} {
		if got := platform.ContainsPattern(in); got != want {
			t.Errorf("ContainsPattern(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestParsePositiveInt(t *testing.T) {
	t.Parallel()
	for in, want := range map[string]int{"": 0, "  ": 0, "1": 1, " 25 ": 25} {
		if got, err := platform.ParsePositiveInt(in, "page"); err != nil || got != want {
			t.Errorf("ParsePositiveInt(%q) = %d %v, want %d", in, got, err, want)
		}
	}
	for _, in := range []string{"0", "-1", "x", "1.5", "99999999999999999999"} {
		if got, err := platform.ParsePositiveInt(in, "page"); got != 0 || err == nil || err.Error() != "page must be a positive integer" {
			t.Errorf("ParsePositiveInt(%q) = %d %v", in, got, err)
		}
	}
}

// The detail of a refused body speaks of JSON fields, never of Go types.
func TestDecodeJSONBody_Detail(t *testing.T) {
	t.Parallel()
	type body struct {
		Name    string            `json:"name"`
		Active  *bool             `json:"is_active"`
		At      time.Time         `json:"updated_at"`
		Results map[string]string `json:"mycotoxin_results"`
	}
	wrong := func(field string) string { return `the value of "` + field + `" has the wrong type or format` }
	for raw, want := range map[string]string{
		`{"name":5}`:                           wrong("name"),
		`{"NAME":5}`:                           wrong("NAME"),
		`{"name":"a","is_active":"yes"}`:       wrong("is_active"),
		`{"updated_at":"tomorrow"}`:            wrong("updated_at"),
		`{"mycotoxin_results":{"AFB1":true}}`:  wrong("mycotoxin_results"),
		`{"other":1,"name":"a"}`:               `unknown field "other"`,
		`{"other":1}`:                          `unknown field "other"`,
		`{"name":5,"name":"a"}`:                "request body has a field of the wrong type",
		`[1]`:                                  "request body must be a valid JSON object",
		`{"name":`:                             "request body must be a valid JSON object",
		``:                                     "request body must be a valid JSON object",
		`{"name":"` + strings.Repeat("x", 300): "request body is too large or could not be read",
		`{"name":"a"} {"name":"b"}`:            "request body must contain exactly one JSON object",
	} {
		rec := httptest.NewRecorder()
		var got body
		if platform.DecodeJSONBody(rec, httptest.NewRequest(http.MethodPost, "/x", strings.NewReader(raw)), &got, 256) {
			t.Errorf("%s was accepted", raw)
			continue
		}
		var prob platform.Problem
		if err := json.Unmarshal(rec.Body.Bytes(), &prob); err != nil || rec.Code != http.StatusBadRequest || prob.Detail != want {
			t.Errorf("%s: %d %q, want %q", raw, rec.Code, prob.Detail, want)
		}
	}
}

func TestIPRateLimiterWrapWith(t *testing.T) {
	next := http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusOK) })
	limited := http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusFound) })
	var none *platform.IPRateLimiter
	rl := platform.NewIPRateLimiter(0.001, 1, 0)
	for _, tc := range []struct {
		name    string
		handler http.Handler
		want    int
	}{
		{"within the limit", rl.WrapWith(next, limited), http.StatusOK},
		{"over the limit", rl.WrapWith(next, limited), http.StatusFound},
		{"no limiter", none.WrapWith(next, limited), http.StatusOK},
	} {
		rec := httptest.NewRecorder()
		tc.handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/", nil))
		if rec.Code != tc.want || rec.Header().Get("Retry-After") != "" {
			t.Errorf("%s: status = %d, Retry-After = %q, want %d and none", tc.name, rec.Code, rec.Header().Get("Retry-After"), tc.want)
		}
	}
}
