package auth

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/agriscan-pro/agriscan/backend/internal/platform"
)

func resetCall(method, path, body string) *http.Request {
	req := httptest.NewRequest(method, "/api/v1/auth/password-reset"+path, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	return req
}

// resetServer serves the auth routes of svc and returns a caller for them.
func resetServer(svc *Service) func(method, path, body string) *httptest.ResponseRecorder {
	h := NewHandler(svc, false)
	mux := http.NewServeMux()
	h.Register(mux, platform.NewIPRateLimiter(100, 100, 0), platform.NewIPRateLimiter(100, 100, 0))
	return func(method, path, body string) *httptest.ResponseRecorder {
		rec := httptest.NewRecorder()
		h.Middleware(mux).ServeHTTP(rec, resetCall(method, path, body))
		return rec
	}
}

func TestPasswordResetStatus(t *testing.T) {
	t.Parallel()
	for want, mailer := range map[string]Mailer{`{"enabled":true}`: &stubMailer{}, `{"enabled":false}`: nil} {
		svc, _ := resetService(t, mailer)
		rec := resetServer(svc)(http.MethodGet, "", "")
		if rec.Code != http.StatusOK || strings.TrimSpace(rec.Body.String()) != want || rec.Header().Get("Cache-Control") != "no-store" {
			t.Errorf("status = %d %s, want %s", rec.Code, rec.Body, want)
		}
	}
}

func TestRequestPasswordResetHandler(t *testing.T) {
	t.Parallel()
	svc, _ := resetService(t, &stubMailer{})
	call := resetServer(svc)
	for _, email := range []string{"somchai@lab.test", "nobody@lab.test", "not an email", `a\u0000b`} {
		rec := call(http.MethodPost, "", `{"email":"`+email+`"}`)
		if rec.Code != http.StatusAccepted || rec.Body.Len() != 0 || rec.Header().Get("Cache-Control") != "no-store" {
			t.Errorf("%s: %d %q", email, rec.Code, rec.Body)
		}
	}
	for _, body := range []string{`{`, `{}`, `{"email":" "}`, `{"email":"a@b.test","locale":"th"}`} {
		assertProblem(t, call(http.MethodPost, "", body), http.StatusBadRequest, "VALIDATION_ERROR")
	}
	off, _ := resetService(t, nil)
	assertProblem(t, resetServer(off)(http.MethodPost, "", `{"email":"somchai@lab.test"}`), http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE")
}

func TestConfirmPasswordResetHandler(t *testing.T) {
	t.Parallel()
	mailer := &stubMailer{}
	svc, store := resetService(t, mailer)
	call := resetServer(svc)
	svc.sendResetLink(t.Context(), resetRequest{email: "somchai@lab.test"})
	token := mailer.token(t)

	assertProblem(t, call(http.MethodPost, "/confirm", `[`), http.StatusBadRequest, "VALIDATION_ERROR")
	assertProblem(t, call(http.MethodPost, "/confirm", `{"token":"","new_password":"a good long password"}`), http.StatusBadRequest, "RESET_LINK_INVALID")
	short := call(http.MethodPost, "/confirm", `{"token":"`+token+`","new_password":"short"}`)
	assertProblem(t, short, http.StatusUnprocessableEntity, "PASSWORD_INVALID")
	if !strings.Contains(short.Body.String(), CodePasswordTooShort) {
		t.Fatalf("field error missing: %s", short.Body)
	}

	good := `{"token":"` + token + `","new_password":"a good long password"}`
	store.lookupErr = errors.New("simulated outage")
	assertProblem(t, call(http.MethodPost, "/confirm", good), http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE")
	store.lookupErr = nil
	if rec := call(http.MethodPost, "/confirm", good); rec.Code != http.StatusNoContent || len(rec.Result().Cookies()) != 0 {
		t.Fatalf("confirm = %d %s", rec.Code, rec.Body)
	}
	assertProblem(t, call(http.MethodPost, "/confirm", good), http.StatusBadRequest, "RESET_LINK_INVALID")
}

// Both routes work without a session, so a form of another site must not reach them, and both share one limit.
func TestPasswordResetRoutesAreGuarded(t *testing.T) {
	t.Parallel()
	svc, _ := resetService(t, &stubMailer{})
	h := NewHandler(svc, false)
	bodies := map[string]string{"": `{"email":"somchai@lab.test"}`, "/confirm": `{"token":"x","new_password":"a good long password"}`}
	for path, body := range bodies {
		mux := http.NewServeMux()
		h.Register(mux, platform.NewIPRateLimiter(0.001, 2, 0), platform.NewIPRateLimiter(100, 100, 0))
		form := resetCall(http.MethodPost, path, body)
		form.Header.Set("Content-Type", "text/plain")
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, form)
		assertProblem(t, rec, http.StatusBadRequest, "VALIDATION_ERROR")
		mux.ServeHTTP(httptest.NewRecorder(), resetCall(http.MethodPost, path, body))
		rec = httptest.NewRecorder()
		mux.ServeHTTP(rec, resetCall(http.MethodPost, path, body))
		assertProblem(t, rec, http.StatusTooManyRequests, "RATE_LIMIT_EXCEEDED")
	}
	if len(svc.resets) != 1 {
		t.Fatalf("%d requests were queued, want the one sent as JSON", len(svc.resets))
	}
}
