package auth

import (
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

func loginRequest(body string) *http.Request {
	req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	return req
}

func findCookie(t *testing.T, rec *httptest.ResponseRecorder, name string) *http.Cookie {
	t.Helper()
	for _, c := range rec.Result().Cookies() {
		if c.Name == name {
			return c
		}
	}
	t.Fatalf("expected cookie %q in response, got %+v", name, rec.Result().Cookies())
	return nil
}

func assertProblem(t *testing.T, rec *httptest.ResponseRecorder, wantStatus int, wantCode string) {
	t.Helper()
	if rec.Code != wantStatus {
		t.Fatalf("status = %d, want %d (body=%s)", rec.Code, wantStatus, rec.Body.String())
	}
	if rec.Header().Get("Content-Type") != platform.ProblemContentType {
		t.Fatalf("Content-Type = %q, want %q", rec.Header().Get("Content-Type"), platform.ProblemContentType)
	}
	if rec.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("expected Cache-Control: no-store")
	}
	var prob platform.Problem
	if err := json.Unmarshal(rec.Body.Bytes(), &prob); err != nil || prob.Code != wantCode {
		t.Fatalf("problem = %+v (err=%v), want code=%q", prob, err, wantCode)
	}
}

func TestAuthHandlersFlow(t *testing.T) {
	t.Parallel()

	signer, err := platform.NewHMACSigner("test-jwt-secret-at-least-32-chars!!")
	if err != nil {
		t.Fatalf("NewHMACSigner: %v", err)
	}
	tm := NewTokenManager(signer)
	argonHash := testHashPassword(t, "researcherPass")
	store := newMemStore(
		User{ID: 1, Email: "admin@lab.th", Name: "Lab Admin", Role: rbac.RoleAdministrator, PasswordHash: &argonHash, TokenVersion: 1, IsActive: true},
		User{ID: 2, Email: "a@lab.th", Name: "Researcher A", Role: rbac.RoleResearcher, PasswordHash: &argonHash, TokenVersion: 1, IsActive: true},
		User{ID: 3, Email: "disabled@lab.th", Name: "Disabled", Role: rbac.RoleResearcher, PasswordHash: &argonHash, TokenVersion: 1, IsActive: false},
		User{ID: 4, Email: "googleonly@lab.th", Name: "Google Only", Role: rbac.RoleResearcher, PasswordHash: nil, TokenVersion: 1, IsActive: true},
	)
	gStub := &stubGoogle{id: GoogleIdentity{Sub: "google-sub-4", Email: "googleonly@lab.th", EmailVerified: true, HostedDomain: "lab.th"}}
	svc := NewService(store, tm, gStub, Config{})
	h := NewHandler(svc, false)
	mux := http.NewServeMux()
	h.Register(mux, platform.NewIPRateLimiter(100, 100, 0), platform.NewIPRateLimiter(100, 100, 0))
	srv := platform.RequestID(h.Middleware(mux))

	// Secure=true cookie flag is forwarded by Handler.
	recSec := httptest.NewRecorder()
	NewHandler(svc, true).Login(recSec, loginRequest(`{"email":"a@lab.th","password":"researcherPass"}`))
	if secCookie := findCookie(t, recSec, RefreshCookieName); !secCookie.Secure {
		t.Fatalf("expected Secure=true cookie when secureCookies=true, got %+v", secCookie)
	}

	// 1. Login with Argon2id password.
	reqLogin := loginRequest(`{"email":"A@lab.th","password":"researcherPass"}`)
	recLogin := httptest.NewRecorder()
	srv.ServeHTTP(recLogin, reqLogin)
	if recLogin.Code != http.StatusOK || recLogin.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("login status = %d headers=%v", recLogin.Code, recLogin.Header())
	}
	var loginResp Session
	if err := json.Unmarshal(recLogin.Body.Bytes(), &loginResp); err != nil {
		t.Fatalf("unmarshal login: %v", err)
	}
	if loginResp.AccessToken == "" || loginResp.ExpiresIn != 900 || loginResp.User.ID != 2 ||
		!slices.Equal(loginResp.Permissions, rbac.PermissionsFor(rbac.RoleResearcher)) {
		t.Fatalf("unexpected login response: %+v", loginResp)
	}
	refreshCookie := findCookie(t, recLogin, RefreshCookieName)
	if !refreshCookie.HttpOnly || refreshCookie.Path != "/api/v1/auth" || refreshCookie.MaxAge != 7*24*3600 || refreshCookie.SameSite != http.SameSiteLaxMode || refreshCookie.Secure {
		t.Fatalf("unexpected refresh cookie attrs: %+v", refreshCookie)
	}

	// 2. GET /api/v1/auth/me (including case-insensitive scheme "bearer ") -> 200 OK with profile + permissions.
	reqMe := httptest.NewRequest(http.MethodGet, "/api/v1/auth/me", nil)
	reqMe.Header.Set("Authorization", "bearer "+loginResp.AccessToken)
	recMe := httptest.NewRecorder()
	srv.ServeHTTP(recMe, reqMe)
	var meResp Session
	if recMe.Code != http.StatusOK || recMe.Header().Get("Cache-Control") != "no-store" || json.Unmarshal(recMe.Body.Bytes(), &meResp) != nil ||
		meResp.User.ID != 2 || meResp.User.Email != "a@lab.th" || !slices.Equal(meResp.Permissions, rbac.PermissionsFor(rbac.RoleResearcher)) {
		t.Fatalf("GET /me mismatch: code=%d resp=%+v", recMe.Code, meResp)
	}

	// 3. POST /api/v1/auth/refresh -> rotated session JSON + new cookie.
	reqRef := httptest.NewRequest(http.MethodPost, "/api/v1/auth/refresh", nil)
	reqRef.AddCookie(refreshCookie)
	recRef := httptest.NewRecorder()
	srv.ServeHTTP(recRef, reqRef)
	var refResp Session
	if recRef.Code != http.StatusOK || json.Unmarshal(recRef.Body.Bytes(), &refResp) != nil ||
		refResp.AccessToken == "" || refResp.User.ID != 2 || !slices.Equal(refResp.Permissions, rbac.PermissionsFor(rbac.RoleResearcher)) {
		t.Fatalf("POST /refresh mismatch: code=%d resp=%+v", recRef.Code, refResp)
	}
	_ = findCookie(t, recRef, RefreshCookieName)

	// 4. POST /api/v1/auth/logout -> clears cookie and immediately revokes refresh + access tokens.
	store.logoutErr = errors.New("database unavailable")
	reqFailedOut := httptest.NewRequest(http.MethodPost, "/api/v1/auth/logout", nil)
	reqFailedOut.AddCookie(refreshCookie)
	recFailedOut := httptest.NewRecorder()
	srv.ServeHTTP(recFailedOut, reqFailedOut)
	assertProblem(t, recFailedOut, http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE")
	if len(recFailedOut.Result().Cookies()) != 0 {
		t.Fatalf("logout failure cleared a cookie needed to retry: %v", recFailedOut.Result().Cookies())
	}
	store.logoutErr = nil

	reqOut := httptest.NewRequest(http.MethodPost, "/api/v1/auth/logout", nil)
	reqOut.AddCookie(refreshCookie)
	recOut := httptest.NewRecorder()
	srv.ServeHTTP(recOut, reqOut)
	if recOut.Code != http.StatusNoContent || recOut.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("POST /logout status = %d", recOut.Code)
	}
	if cleared := findCookie(t, recOut, RefreshCookieName); cleared.MaxAge != -1 {
		t.Fatalf("expected MaxAge=-1 on cleared cookie, got %+v", cleared)
	}

	reqRefAfter := httptest.NewRequest(http.MethodPost, "/api/v1/auth/refresh", nil)
	reqRefAfter.AddCookie(refreshCookie)
	recRefAfter := httptest.NewRecorder()
	srv.ServeHTTP(recRefAfter, reqRefAfter)
	assertProblem(t, recRefAfter, http.StatusUnauthorized, "INVALID_TOKEN")
	if revokedClear := findCookie(t, recRefAfter, RefreshCookieName); revokedClear.MaxAge != -1 {
		t.Fatalf("expected revoked refresh to clear cookie with MaxAge=-1, got %+v", revokedClear)
	}

	reqMeAfter := httptest.NewRequest(http.MethodGet, "/api/v1/auth/me", nil)
	reqMeAfter.Header.Set("Authorization", "Bearer "+loginResp.AccessToken)
	recMeAfter := httptest.NewRecorder()
	srv.ServeHTTP(recMeAfter, reqMeAfter)
	assertProblem(t, recMeAfter, http.StatusUnauthorized, "INVALID_TOKEN")

	// 5. Negative login cases (unknown fields, >16 KiB payload, bad JSON, empty, invalid creds).
	for _, nc := range []struct {
		name       string
		body       string
		wantStatus int
		wantCode   string
	}{
		{"bad json", `{bad`, http.StatusBadRequest, "VALIDATION_ERROR"},
		{"unknown json field", `{"email":"a@lab.th","password":"p","extra":1}`, http.StatusBadRequest, "VALIDATION_ERROR"},
		{"oversized body", `{"email":"` + strings.Repeat("a", 20<<10) + `","password":"p"}`, http.StatusBadRequest, "VALIDATION_ERROR"},
		{"empty fields", `{"email":"","password":""}`, http.StatusBadRequest, "VALIDATION_ERROR"},
		{"wrong password", `{"email":"admin@lab.th","password":"wrong"}`, http.StatusUnauthorized, "INVALID_CREDENTIALS"},
		{"unknown email", `{"email":"nobody@lab.th","password":"researcherPass"}`, http.StatusUnauthorized, "INVALID_CREDENTIALS"},
		{"disabled account", `{"email":"disabled@lab.th","password":"researcherPass"}`, http.StatusUnauthorized, "INVALID_CREDENTIALS"},
		{"google-only account", `{"email":"googleonly@lab.th","password":"researcherPass"}`, http.StatusUnauthorized, "INVALID_CREDENTIALS"},
	} {
		t.Run(nc.name, func(t *testing.T) {
			rec := httptest.NewRecorder()
			srv.ServeHTTP(rec, loginRequest(nc.body))
			assertProblem(t, rec, nc.wantStatus, nc.wantCode)
		})
	}

	// Only JSON signs in: a refused request neither opens a session nor changes a cookie.
	for contentType, wantStatus := range map[string]int{
		"application/json": 200, "Application/JSON; charset=utf-8": 200,
		"": 400, "text/plain;charset=UTF-8": 400, "application/x-www-form-urlencoded": 400, "text/plain; application/json": 400,
	} {
		req := loginRequest(`{"email":"a@lab.th","password":"researcherPass"}`)
		req.Header.Set("Content-Type", contentType)
		rec := httptest.NewRecorder()
		sessions := len(store.sessions)
		srv.ServeHTTP(rec, req)
		signedIn := wantStatus == 200
		if rec.Code != wantStatus || (len(store.sessions) > sessions) != signedIn || (len(rec.Result().Cookies()) > 0) != signedIn {
			t.Errorf("login as %q = %d cookies %v sessions %d to %d, want %d", contentType, rec.Code, rec.Result().Cookies(), sessions, len(store.sessions), wantStatus)
		}
		if !signedIn {
			assertProblem(t, rec, wantStatus, "VALIDATION_ERROR")
		}
	}

	// 6. Rate limiting triggers 429 RATE_LIMIT_EXCEEDED on both /login and /refresh.
	rlMux := http.NewServeMux()
	h.Register(rlMux, platform.NewIPRateLimiter(0.001, 1, 0), platform.NewIPRateLimiter(0.001, 1, 0))
	for i := range 2 {
		req := loginRequest(`{"email":"a@lab.th","password":"researcherPass"}`)
		req.RemoteAddr = "198.51.100.55:9999"
		rec := httptest.NewRecorder()
		rlMux.ServeHTTP(rec, req)
		if i == 0 && rec.Code != http.StatusOK {
			t.Fatalf("first rate-limited request expected 200, got %d", rec.Code)
		}
		if i == 1 {
			assertProblem(t, rec, http.StatusTooManyRequests, "RATE_LIMIT_EXCEEDED")
		}
	}
	for i := range 2 {
		req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/refresh", nil)
		req.RemoteAddr = "198.51.100.56:9999"
		rec := httptest.NewRecorder()
		rlMux.ServeHTTP(rec, req)
		if i == 0 {
			assertProblem(t, rec, http.StatusUnauthorized, "MISSING_TOKEN")
		}
		if i == 1 {
			assertProblem(t, rec, http.StatusTooManyRequests, "RATE_LIMIT_EXCEEDED")
		}
	}

	// 7. Me/Refresh/Middleware error cases with RFC 9457 verification.
	for _, tc := range []struct {
		name       string
		method     string
		path       string
		authHeader string
		cookie     *http.Cookie
		wantCode   string
	}{
		{"me unauthenticated", http.MethodGet, "/api/v1/auth/me", "", nil, "MISSING_TOKEN"},
		{"me malformed scheme", http.MethodGet, "/api/v1/auth/me", "Basic abc", nil, "INVALID_TOKEN"},
		{"me empty bearer", http.MethodGet, "/api/v1/auth/me", "Bearer   ", nil, "INVALID_TOKEN"},
		{"me invalid bearer token", http.MethodGet, "/api/v1/auth/me", "Bearer bad.tok", nil, "INVALID_TOKEN"},
		{"refresh missing cookie", http.MethodPost, "/api/v1/auth/refresh", "", nil, "MISSING_TOKEN"},
		{"refresh blank cookie", http.MethodPost, "/api/v1/auth/refresh", "", &http.Cookie{Name: RefreshCookieName, Value: "   "}, "MISSING_TOKEN"},
		{"refresh invalid cookie", http.MethodPost, "/api/v1/auth/refresh", "", &http.Cookie{Name: RefreshCookieName, Value: "bad.tok"}, "INVALID_TOKEN"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest(tc.method, tc.path, nil)
			if tc.authHeader != "" {
				req.Header.Set("Authorization", tc.authHeader)
			}
			if tc.cookie != nil {
				req.AddCookie(tc.cookie)
			}
			rec := httptest.NewRecorder()
			srv.ServeHTTP(rec, req)
			assertProblem(t, rec, http.StatusUnauthorized, tc.wantCode)
		})
	}

	// Logout without a cookie or a token has nobody to sign out and leaves the cookies of the browser alone.
	recNobody := httptest.NewRecorder()
	srv.ServeHTTP(recNobody, httptest.NewRequest(http.MethodPost, "/api/v1/auth/logout", nil))
	if recNobody.Code != http.StatusNoContent || len(recNobody.Result().Cookies()) != 0 {
		t.Fatalf("logout of nobody = %d cookies %v, want 204 and none", recNobody.Code, recNobody.Result().Cookies())
	}

	// 8. Bearer-authenticated logout ends that session even without the refresh cookie.
	adminSess, err := svc.Login(t.Context(), "admin@lab.th", "researcherPass")
	if err != nil {
		t.Fatalf("admin Login: %v", err)
	}
	reqOutBearer := httptest.NewRequest(http.MethodPost, "/api/v1/auth/logout", nil)
	reqOutBearer.Header.Set("Authorization", "Bearer "+adminSess.AccessToken)
	recOutBearer := httptest.NewRecorder()
	srv.ServeHTTP(recOutBearer, reqOutBearer)
	if recOutBearer.Code != http.StatusNoContent {
		t.Fatalf("expected 204 on bearer logout, got %d", recOutBearer.Code)
	}
	if cleared := findCookie(t, recOutBearer, RefreshCookieName); cleared.MaxAge != -1 {
		t.Fatalf("bearer logout left the cookie: %+v", cleared)
	}
	reqAdminMe := httptest.NewRequest(http.MethodGet, "/api/v1/auth/me", nil)
	reqAdminMe.Header.Set("Authorization", "Bearer "+adminSess.AccessToken)
	recAdminMe := httptest.NewRecorder()
	srv.ServeHTTP(recAdminMe, reqAdminMe)
	assertProblem(t, recAdminMe, http.StatusUnauthorized, "INVALID_TOKEN")

	// 9. Google OIDC HTTP Start & Callback endpoints.
	reqStart := httptest.NewRequest(http.MethodGet, "/api/v1/auth/google/start?redirect_to=/samples", nil)
	recStart := httptest.NewRecorder()
	srv.ServeHTTP(recStart, reqStart)
	if recStart.Code != http.StatusFound || recStart.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("google start status = %d", recStart.Code)
	}
	stateCookie := findCookie(t, recStart, OAuthStateCookieName)
	if !stateCookie.HttpOnly || stateCookie.Path != "/api/v1/auth/google" {
		t.Fatalf("unexpected oauth state cookie: %+v", stateCookie)
	}
	locURL, err := url.Parse(recStart.Header().Get("Location"))
	if err != nil {
		t.Fatalf("parse location: %v", err)
	}
	oauthState := locURL.Query().Get("state")

	doCallback := func(state, code string, c *http.Cookie) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodGet, "/api/v1/auth/google/callback?state="+state+"&code="+code, nil)
		if c != nil {
			req.AddCookie(c)
		}
		rec := httptest.NewRecorder()
		srv.ServeHTTP(rec, req)
		return rec
	}

	// Invited user callback -> 302 /samples + ag_refresh cookie set + ag_oauth_state cleared.
	recCB := doCallback(oauthState, "ok-code", stateCookie)
	if recCB.Code != http.StatusFound || recCB.Header().Get("Location") != "/samples" {
		t.Fatalf("google callback status=%d loc=%q, want 302 /samples", recCB.Code, recCB.Header().Get("Location"))
	}
	if clearedState := findCookie(t, recCB, OAuthStateCookieName); clearedState.MaxAge != -1 {
		t.Fatalf("expected ag_oauth_state cleared MaxAge=-1, got %+v", clearedState)
	}
	if gRef := findCookie(t, recCB, RefreshCookieName); !gRef.HttpOnly || gRef.Value == "" {
		t.Fatalf("expected valid ag_refresh cookie on Google callback, got %+v", gRef)
	}

	// These endpoints are opened by navigation, so every failure returns to the site with its code, signed out.
	assertSignInError := func(rec *httptest.ResponseRecorder, code string) {
		t.Helper()
		if rec.Code != http.StatusFound || rec.Header().Get("Location") != "/?signin_error="+code {
			t.Fatalf("status=%d loc=%q, want 302 /?signin_error=%s", rec.Code, rec.Header().Get("Location"), code)
		}
		if rec.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("expected Cache-Control: no-store")
		}
		for _, c := range rec.Result().Cookies() {
			if c.Name == RefreshCookieName {
				t.Fatalf("a failed sign-in must not set %s", RefreshCookieName)
			}
		}
	}
	assertSignInError(doCallback(oauthState, "ok-code", nil), "VALIDATION_ERROR")
	assertSignInError(doCallback(oauthState, "ok-code", &http.Cookie{Name: OAuthStateCookieName, Value: "bad"}), "VALIDATION_ERROR")
	assertSignInError(doCallback("wrong", "ok-code", stateCookie), "VALIDATION_ERROR")

	gStub.id = GoogleIdentity{Sub: "stranger-sub", Email: "stranger@gmail.com", EmailVerified: true}
	assertSignInError(doCallback(oauthState, "ok-code", stateCookie), "ACCOUNT_NOT_INVITED")

	gStub.id = GoogleIdentity{Sub: "sub-3", Email: "disabled@lab.th", EmailVerified: true, HostedDomain: "lab.th"}
	assertSignInError(doCallback(oauthState, "ok-code", stateCookie), "ACCOUNT_NOT_INVITED")

	store.forceErr = ErrProviderMismatch
	assertSignInError(doCallback(oauthState, "ok-code", stateCookie), "INVALID_CREDENTIALS")
	store.forceErr = errors.New("dbboom")
	gStub.id = GoogleIdentity{Sub: "google-sub-4", Email: "googleonly@lab.th", EmailVerified: true}
	assertSignInError(doCallback(oauthState, "ok-code", stateCookie), "INTERNAL_ERROR")
	store.forceErr = nil

	gStub.err = errors.New("exchange failed")
	assertSignInError(doCallback(oauthState, "ok-code", stateCookie), "INVALID_CREDENTIALS")

	hNoGoogle := NewHandler(NewService(store, tm, nil, Config{}), false)
	for _, serve := range []http.HandlerFunc{hNoGoogle.GoogleStart, hNoGoogle.GoogleCallback} {
		rec := httptest.NewRecorder()
		serve(rec, httptest.NewRequest(http.MethodGet, "/api/v1/auth/google/start", nil))
		if rec.Code != http.StatusFound || rec.Header().Get("Location") != "/?signin_error=SERVICE_UNAVAILABLE" {
			t.Fatalf("unconfigured: status=%d loc=%q", rec.Code, rec.Header().Get("Location"))
		}
	}
}

func TestOwnAccountHandlers(t *testing.T) {
	t.Parallel()
	signer, err := platform.NewHMACSigner("test-jwt-secret-at-least-32-chars!!")
	if err != nil {
		t.Fatalf("NewHMACSigner: %v", err)
	}
	tm := NewTokenManager(signer)
	hash := testHashPassword(t, "current-Password-1")
	later, earlier := time.Now().Add(time.Hour), time.Now().Add(-time.Hour)
	store := newMemStore(
		User{ID: 1, Email: "temp@lab.th", Name: "Temp User", Role: rbac.RoleAdministrator, PasswordHash: &hash, TokenVersion: 1, IsActive: true, MustChangePassword: true, TemporaryPasswordExpiresAt: &later},
		User{ID: 2, Email: "late@lab.th", Name: "Late User", Role: rbac.RoleResearcher, PasswordHash: &hash, TokenVersion: 1, IsActive: true, MustChangePassword: true, TemporaryPasswordExpiresAt: &earlier},
	)
	svc := NewService(store, tm, nil, Config{})
	mux := http.NewServeMux()
	NewHandler(svc, false).Register(mux, platform.NewIPRateLimiter(100, 100, 0), platform.NewIPRateLimiter(100, 100, 0))
	mux.HandleFunc("GET /api/v1/samples/{id}", func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusTeapot) })
	srv := platform.RequestID(NewHandler(svc, false).Middleware(mux))

	do := func(method, target, token, body string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, target, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
		rec := httptest.NewRecorder()
		srv.ServeHTTP(rec, req)
		return rec
	}
	login := func(email string) *httptest.ResponseRecorder {
		return do("POST", "/api/v1/auth/login", "", `{"email":"`+email+`","password":"current-Password-1"}`)
	}
	assertProblem(t, login("late@lab.th"), 401, "TEMPORARY_PASSWORD_EXPIRED")
	assertProblem(t, do("POST", "/api/v1/auth/login", "", `{"email":"late@lab.th","password":"wrong"}`), 401, "INVALID_CREDENTIALS")

	var sess struct {
		AccessToken string `json:"access_token"`
		User        struct {
			MustChangePassword bool `json:"must_change_password"`
		} `json:"user"`
	}
	rec := login("temp@lab.th")
	if rec.Code != 200 || json.Unmarshal(rec.Body.Bytes(), &sess) != nil || !sess.User.MustChangePassword {
		t.Fatalf("login = %d %s", rec.Code, rec.Body.String())
	}
	token := sess.AccessToken

	t.Run("a session with a temporary password stays inside the auth routes", func(t *testing.T) {
		for _, target := range []string{
			"/api/v1/samples/1", "/api/v1/nowhere", "/api/v1/auth", "/api/v1/auth/../samples/1", "/api/v1/auth/%2e%2e/samples/1",
			"/api/v1/auth/..%2Fsamples", "/api/v1/samples/%2E%2E%2Fauth%2Fme", "//api/v1/samples/1",
		} {
			rec := do("GET", target, token, "")
			if rec.Code != 403 || !strings.Contains(rec.Body.String(), `"PASSWORD_CHANGE_REQUIRED"`) {
				t.Errorf("%s = %d %s", target, rec.Code, rec.Body.String())
			}
		}
		if rec := do("GET", "/api/v1/auth/me", token, ""); rec.Code != 200 || !strings.Contains(rec.Body.String(), `"must_change_password":true`) {
			t.Errorf("me = %d %s", rec.Code, rec.Body.String())
		}
	})

	for _, route := range [][2]string{{"GET", "/api/v1/auth/account"}, {"PATCH", "/api/v1/auth/account"}, {"POST", "/api/v1/auth/password"}} {
		assertProblem(t, do(route[0], route[1], "", `{}`), 401, "MISSING_TOKEN")
	}
	// An account removed after its token was checked ends the session.
	gone := httptest.NewRequest(http.MethodGet, "/api/v1/auth/account", nil)
	recGone := httptest.NewRecorder()
	recGone.Header().Set("Cache-Control", "no-store")
	NewHandler(svc, false).Account(recGone, gone.WithContext(rbac.WithIdentity(gone.Context(), rbac.Identity{UserID: 99})))
	assertProblem(t, recGone, 401, "INVALID_TOKEN")
	rec = do("GET", "/api/v1/auth/account", token, "")
	want := `{"email":"temp@lab.th","name":"Temp User","role":"administrator","has_password":true,"must_change_password":true,"google_email":null,"created_at":"0001-01-01T00:00:00Z"}` + "\n"
	if rec.Code != 200 || rec.Body.String() != want || rec.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("account = %d %s", rec.Code, rec.Body.String())
	}
	if rec := do("PATCH", "/api/v1/auth/account", token, `{"name":" Renamed "}`); rec.Code != 200 || !strings.Contains(rec.Body.String(), `"name":"Renamed"`) {
		t.Fatalf("rename = %d %s", rec.Code, rec.Body.String())
	}
	assertProblem(t, do("PATCH", "/api/v1/auth/account", token, `{"name":" "}`), 422, "ACCOUNT_INVALID")
	assertProblem(t, do("PATCH", "/api/v1/auth/account", token, `{"email":"x@lab.th"}`), 400, "VALIDATION_ERROR")
	assertProblem(t, do("POST", "/api/v1/auth/password", token, `{"new_password":1}`), 400, "VALIDATION_ERROR")
	rec = do("POST", "/api/v1/auth/password", token, `{"current_password":"wrong","new_password":"short"}`)
	assertProblem(t, rec, 422, "PASSWORD_INVALID")
	if body := rec.Body.String(); !strings.Contains(body, "INCORRECT_PASSWORD") || !strings.Contains(body, "PASSWORD_TOO_SHORT") {
		t.Fatalf("field errors = %s", body)
	}

	rec = do("POST", "/api/v1/auth/password", token, `{"current_password":"current-Password-1","new_password":"a-brand-new-passphrase"}`)
	if rec.Code != 200 || json.Unmarshal(rec.Body.Bytes(), &sess) != nil || sess.User.MustChangePassword || sess.AccessToken == token {
		t.Fatalf("change = %d %s", rec.Code, rec.Body.String())
	}
	if c := findCookie(t, rec, RefreshCookieName); c.Value == "" || !c.HttpOnly || c.Path != "/api/v1/auth" {
		t.Fatalf("cookie = %+v", c)
	}
	if strings.Contains(rec.Body.String(), "passphrase") || strings.Contains(rec.Body.String(), "argon2") {
		t.Fatalf("the response carries a password or hash: %s", rec.Body.String())
	}
	assertProblem(t, do("GET", "/api/v1/auth/account", token, ""), 401, "INVALID_TOKEN")
	if rec := do("GET", "/api/v1/samples/1", sess.AccessToken, ""); rec.Code != http.StatusTeapot {
		t.Fatalf("after the change the application is open: %d", rec.Code)
	}
}

func TestWriteAccountProblem(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		err    error
		status int
		code   string
	}{
		{ErrPasswordChangeConflict, 401, "INVALID_TOKEN"},
		{ErrUserNotFound, 401, "INVALID_TOKEN"},
		{errors.New("db secret detail"), 503, "SERVICE_UNAVAILABLE"},
	} {
		rec := httptest.NewRecorder()
		rec.Header().Set("Cache-Control", "no-store")
		writeAccountProblem(rec, httptest.NewRequest(http.MethodGet, "/api/v1/auth/account", nil), tc.err)
		assertProblem(t, rec, tc.status, tc.code)
		if strings.Contains(rec.Body.String(), "secret detail") || strings.Contains(rec.Body.String(), "update") {
			t.Fatalf("body = %s", rec.Body.String())
		}
	}
}

func TestUnderAuthPath(t *testing.T) {
	t.Parallel()
	for raw, want := range map[string]bool{
		"/api/v1/auth/me": true, "/api/v1/auth/google/start?x=1": true,
		"/api/v1/auth": false, "/api/v1/samples": false, "/api/v1/auth/../samples": false,
		"/api/v1/auth/%2e%2e/samples": false, "/api/v1/samples/%2e%2e%2fauth%2fme": false,
	} {
		u, err := url.Parse(raw)
		if err != nil || underAuthPath(u) != want {
			t.Errorf("underAuthPath(%q) = %v err=%v, want %v", raw, !want, err, want)
		}
	}
}

func TestLoginThatCannotBeRecorded(t *testing.T) {
	t.Parallel()
	hash := testHashPassword(t, "right-password")
	store := newMemStore(User{ID: 1, Email: "ok@lab.th", PasswordHash: &hash, TokenVersion: 1, IsActive: true})
	store.signInErr = errors.New("audit broken")
	svc, _ := newTestService(t, store)
	rec := httptest.NewRecorder()
	NewHandler(svc, false).Login(rec, loginRequest(`{"email":"ok@lab.th","password":"right-password"}`))
	if rec.Code != http.StatusServiceUnavailable || !strings.Contains(rec.Body.String(), "SERVICE_UNAVAILABLE") || len(rec.Result().Cookies()) != 0 {
		t.Fatalf("got %d %s cookies=%v", rec.Code, rec.Body.String(), rec.Result().Cookies())
	}
}

// During an outage every auth entry point answers 503 without a cookie change, logs once, and keeps the session.
func TestAuthOutageAnswers503(t *testing.T) {
	var logs strings.Builder
	old := slog.Default()
	slog.SetDefault(slog.New(slog.NewJSONHandler(&logs, nil)))
	t.Cleanup(func() { slog.SetDefault(old) })

	signer, err := platform.NewHMACSigner("test-jwt-secret-at-least-32-chars!!")
	if err != nil {
		t.Fatalf("NewHMACSigner: %v", err)
	}
	tm := NewTokenManager(signer)
	hash := testHashPassword(t, "right-password")
	store := newMemStore(User{ID: 1, Email: "me@lab.th", Name: "Me", Role: rbac.RoleResearcher, PasswordHash: &hash, TokenVersion: 1, IsActive: true})
	svc := NewService(store, tm, nil, Config{})
	h := NewHandler(svc, false)
	mux := http.NewServeMux()
	h.Register(mux, platform.NewIPRateLimiter(100, 100, 0), platform.NewIPRateLimiter(100, 100, 0))
	reached := 0
	mux.Handle("GET /api/v1/samples/protected", platform.NoStore(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		reached++
		w.WriteHeader(http.StatusOK)
	})))
	srv := platform.RequestID(h.Middleware(mux))

	sess, err := svc.Login(t.Context(), "me@lab.th", "right-password")
	if err != nil {
		t.Fatalf("sign in: %v", err)
	}
	signedIn := len(store.recorded)
	do := func(method, target, requestID, bearer, body string, cookie *http.Cookie) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, target, strings.NewReader(body))
		req.Header.Set("X-Request-ID", requestID)
		req.Header.Set("Content-Type", "application/json")
		if bearer != "" {
			req.Header.Set("Authorization", "Bearer "+bearer)
		}
		if cookie != nil {
			req.AddCookie(cookie)
		}
		rec := httptest.NewRecorder()
		srv.ServeHTTP(rec, req)
		return rec
	}
	refreshCookie := &http.Cookie{Name: RefreshCookieName, Value: sess.RefreshToken}
	secret := errors.New("store secret: dial tcp 10.0.0.7:5432")
	store.lookupErr = secret

	checkOutage := func(name string, rec *httptest.ResponseRecorder) {
		t.Helper()
		assertProblem(t, rec, http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE")
		if body := rec.Body.String(); strings.Contains(body, "store secret") || strings.Contains(body, "10.0.0.7") {
			t.Fatalf("%s body leaks the store error: %s", name, body)
		}
		if cookies := rec.Header().Values("Set-Cookie"); len(cookies) != 0 {
			t.Fatalf("%s changed cookies on 503: %v", name, cookies)
		}
	}
	checkOutage("refresh", do(http.MethodPost, "/api/v1/auth/refresh", "req-refresh-out", "", "", refreshCookie))
	checkOutage("login", do(http.MethodPost, "/api/v1/auth/login", "req-login-out", "", `{"email":"me@lab.th","password":"right-password"}`, nil))
	if len(store.recorded) != signedIn {
		t.Fatalf("outage login wrote an audit row: %q", store.recorded)
	}
	checkOutage("bearer", do(http.MethodGet, "/api/v1/samples/protected", "req-bearer-out", sess.AccessToken, "", nil))
	if reached != 0 {
		t.Fatalf("a protected handler ran during the outage: %d", reached)
	}

	lines := strings.Split(strings.TrimSpace(logs.String()), "\n")
	if len(lines) != 3 {
		t.Fatalf("want one log line per outage request, got %d: %s", len(lines), logs.String())
	}
	for i, id := range []string{"req-refresh-out", "req-login-out", "req-bearer-out"} {
		if !strings.Contains(lines[i], `"request_id":"`+id+`"`) || !strings.Contains(lines[i], "store secret") {
			t.Errorf("log line %d = %s", i, lines[i])
		}
	}

	// The same cookie works again once the store is back.
	store.lookupErr = nil
	rec := do(http.MethodPost, "/api/v1/auth/refresh", "req-recovered", "", "", refreshCookie)
	if rec.Code != http.StatusOK {
		t.Fatalf("refresh after outage = %d %s", rec.Code, rec.Body.String())
	}
	if c := findCookie(t, rec, RefreshCookieName); c.Value == "" || c.MaxAge != refreshCookieMaxAge {
		t.Fatalf("renewed cookie = %+v", c)
	}

	// A genuinely invalid token still gets 401 INVALID_TOKEN and clears the cookie.
	logs.Reset()
	rec = do(http.MethodPost, "/api/v1/auth/refresh", "req-invalid", "", "", &http.Cookie{Name: RefreshCookieName, Value: "bad.token"})
	assertProblem(t, rec, http.StatusUnauthorized, "INVALID_TOKEN")
	if c := findCookie(t, rec, RefreshCookieName); c.MaxAge != -1 {
		t.Fatalf("invalid token cookie = %+v", c)
	}

	// A caller that hung up gets 503 but no log line.
	logs.Reset()
	store.lookupErr = secret
	cancelled, cancel := context.WithCancel(t.Context())
	cancel()
	req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/refresh", nil).WithContext(cancelled)
	req.Header.Set("X-Request-ID", "req-cancelled")
	req.AddCookie(refreshCookie)
	recCancel := httptest.NewRecorder()
	srv.ServeHTTP(recCancel, req)
	assertProblem(t, recCancel, http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE")
	if logs.Len() != 0 {
		t.Fatalf("a cancelled request was logged: %s", logs.String())
	}
}

// A caller cannot tell an unknown email from a wrong password, an inactive account or a Google-only one,
// whether or not the refusal could be written.
func TestRefusedSignInsAnswerAlike(t *testing.T) {
	t.Parallel()
	hash := testHashPassword(t, "right-password")
	store := newMemStore(
		User{ID: 1, Email: "ok@lab.th", PasswordHash: &hash, TokenVersion: 1, IsActive: true},
		User{ID: 2, Email: "off@lab.th", PasswordHash: &hash, TokenVersion: 1},
		User{ID: 3, Email: "google@lab.th", TokenVersion: 1, IsActive: true},
	)
	svc, _ := newTestService(t, store)
	h := NewHandler(svc, false)
	answers := map[string]bool{}
	for _, broken := range []error{nil, errors.New("audit broken")} {
		store.failureErr = broken
		for _, email := range []string{"ok@lab.th", "off@lab.th", "google@lab.th", "nobody@lab.th"} {
			rec := httptest.NewRecorder()
			body := `{"email":"` + email + `","password":"wrong-password"}`
			h.Login(rec, loginRequest(body))
			answers[fmt.Sprintf("%d %v %s", rec.Code, rec.Header(), rec.Body.String())] = true
		}
	}
	if len(answers) != 1 || len(store.recorded) != 8 {
		t.Fatalf("answers = %v, records = %q", answers, store.recorded)
	}
}

// Two devices of one account: signing out of one leaves the other, and "all devices" ends both.
func TestSignOutOneOrAllDevices(t *testing.T) {
	t.Parallel()
	hash := testHashPassword(t, "right-password")
	store := newMemStore(User{ID: 1, Email: "me@lab.th", Role: rbac.RoleResearcher, PasswordHash: &hash, TokenVersion: 1, IsActive: true})
	svc, _ := newTestService(t, store)
	mux := http.NewServeMux()
	NewHandler(svc, false).Register(mux, platform.NewIPRateLimiter(100, 100, 0), platform.NewIPRateLimiter(0.001, 4, 0))
	srv := platform.RequestID(NewHandler(svc, false).Middleware(mux))
	do := func(method, target, bearer string, cookie *http.Cookie) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, target, nil)
		if bearer != "" {
			req.Header.Set("Authorization", "Bearer "+bearer)
		}
		if cookie != nil {
			req.AddCookie(cookie)
		}
		rec := httptest.NewRecorder()
		srv.ServeHTTP(rec, req)
		return rec
	}
	signIn := func() (string, *http.Cookie) {
		sess, err := svc.Login(t.Context(), "me@lab.th", "right-password")
		if err != nil {
			t.Fatalf("sign in: %v", err)
		}
		return sess.AccessToken, &http.Cookie{Name: RefreshCookieName, Value: sess.RefreshToken}
	}
	const me, all = "/api/v1/auth/me", "/api/v1/auth/logout-all"
	phone, phoneCookie := signIn()
	laptop, laptopCookie := signIn()

	if rec := do(http.MethodPost, "/api/v1/auth/logout", phone, phoneCookie); rec.Code != http.StatusNoContent {
		t.Fatalf("sign out = %d", rec.Code)
	}
	assertProblem(t, do(http.MethodGet, me, phone, nil), http.StatusUnauthorized, "INVALID_TOKEN")
	if rec := do(http.MethodGet, me, laptop, nil); rec.Code != http.StatusOK {
		t.Fatalf("the other device = %d", rec.Code)
	}

	// It needs a signed-in caller: the cookie alone is not enough.
	assertProblem(t, do(http.MethodPost, all, "", laptopCookie), http.StatusUnauthorized, "MISSING_TOKEN")
	store.logoutErr = errors.New("database unavailable")
	rec := do(http.MethodPost, all, laptop, laptopCookie)
	assertProblem(t, rec, http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE")
	if len(rec.Result().Cookies()) != 0 {
		t.Fatalf("a failed sign-out cleared the cookie: %v", rec.Result().Cookies())
	}
	store.logoutErr = nil

	tablet, _ := signIn()
	rec = do(http.MethodPost, all, laptop, laptopCookie)
	if rec.Code != http.StatusNoContent || rec.Header().Get("Cache-Control") != "no-store" || findCookie(t, rec, RefreshCookieName).MaxAge != -1 {
		t.Fatalf("sign out everywhere = %d %v", rec.Code, rec.Header())
	}
	for _, token := range []string{laptop, tablet} {
		assertProblem(t, do(http.MethodGet, me, token, nil), http.StatusUnauthorized, "INVALID_TOKEN")
	}
	assertProblem(t, do(http.MethodPost, all, "", nil), http.StatusTooManyRequests, "RATE_LIMIT_EXCEEDED")
}

// The Google endpoints are opened by navigation, so at the request limit they send the visitor back to the site.
// Only the callback ends a sign-in, so only it clears the state cookie there.
func TestGoogleSignInAtTheRequestLimit(t *testing.T) {
	const limitedAt = "/?signin_error=RATE_LIMIT_EXCEEDED"
	svc := NewService(nil, nil, nil, Config{})
	for _, tc := range []struct {
		target string
		clears bool
	}{
		{"/api/v1/auth/google/start?redirect_to=/samples", false},
		{"/api/v1/auth/google/callback?state=s&code=c", true},
	} {
		mux := http.NewServeMux()
		NewHandler(svc, false).Register(mux, nil, platform.NewIPRateLimiter(0.001, 1, 0))
		serve := func() *httptest.ResponseRecorder {
			rec := httptest.NewRecorder()
			mux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, tc.target, nil))
			return rec
		}
		if got := serve().Header().Get("Location"); got == limitedAt {
			t.Errorf("%s: the first request is within the limit, loc=%q", tc.target, got)
		}
		rec := serve()
		if rec.Code != http.StatusFound || rec.Header().Get("Location") != limitedAt {
			t.Errorf("%s: status=%d loc=%q", tc.target, rec.Code, rec.Header().Get("Location"))
		}
		if got := rec.Header().Get("Cache-Control"); got != "no-store" {
			t.Errorf("%s: Cache-Control = %q", tc.target, got)
		}
		cookies := rec.Result().Cookies()
		cleared := len(cookies) == 1 && cookies[0].Name == OAuthStateCookieName && cookies[0].MaxAge < 0 &&
			cookies[0].Path == "/api/v1/auth/google"
		if cleared != tc.clears || (!tc.clears && len(cookies) != 0) {
			t.Errorf("%s: cookies = %v, want the state cleared: %t", tc.target, cookies, tc.clears)
		}
	}

	mux := http.NewServeMux()
	NewHandler(svc, false).Register(mux, nil, platform.NewIPRateLimiter(0.001, 0, 0))
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/v1/auth/refresh", nil))
	assertProblem(t, rec, http.StatusTooManyRequests, "RATE_LIMIT_EXCEEDED")
	if got := rec.Header().Get("Retry-After"); got != "1000" {
		t.Errorf("Retry-After = %q, want 1000", got)
	}
}
