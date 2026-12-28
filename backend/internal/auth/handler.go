package auth

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"mime"
	"net/http"
	"net/url"
	"path"
	"strings"
	"time"

	"github.com/agriscan-pro/agriscan/backend/internal/platform"
	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
)

const (
	refreshCookieMaxAge    = int(defaultRefreshTTL / time.Second)
	oauthStateCookieMaxAge = int(defaultOAuthStateTTL / time.Second)

	// authPathPrefix is the only route tree open to a session that must still replace its temporary password.
	authPathPrefix = "/api/v1/auth/"
	// maxAccountBodyBytes caps JSON bodies of own-account writes.
	maxAccountBodyBytes = 16 << 10
)

type sessionIDKey struct{}

// Handler is the HTTP controller layer for /api/v1/auth/* endpoints, delegating business logic to Service.
type Handler struct {
	svc           *Service
	secureCookies bool
}

// NewHandler constructs an auth HTTP Handler backed by svc and cookie security setting.
func NewHandler(svc *Service, secureCookies bool) *Handler {
	return &Handler{svc: svc, secureCookies: secureCookies}
}

// Register wires the auth and own-account endpoints onto mux. loginLimiter also guards password changes
// and resets.
func (h *Handler) Register(mux *http.ServeMux, loginLimiter, authLimiter *platform.IPRateLimiter) {
	mux.Handle("POST /api/v1/auth/login", platform.NoStore(loginLimiter.Wrap(http.HandlerFunc(h.Login))))
	mux.Handle("POST /api/v1/auth/refresh", platform.NoStore(authLimiter.Wrap(http.HandlerFunc(h.Refresh))))
	mux.Handle("POST /api/v1/auth/logout", platform.NoStore(authLimiter.Wrap(http.HandlerFunc(h.Logout))))
	mux.Handle("POST /api/v1/auth/logout-all", platform.NoStore(authLimiter.Wrap(http.HandlerFunc(h.LogoutEverywhere))))
	mux.Handle("GET /api/v1/auth/me", platform.NoStore(http.HandlerFunc(h.Me)))
	mux.Handle("GET /api/v1/auth/account", platform.NoStore(http.HandlerFunc(h.Account)))
	mux.Handle("PATCH /api/v1/auth/account", platform.NoStore(http.HandlerFunc(h.UpdateAccount)))
	mux.Handle("POST /api/v1/auth/password", platform.NoStore(loginLimiter.Wrap(http.HandlerFunc(h.ChangePassword))))
	mux.Handle("GET /api/v1/auth/password-reset", platform.NoStore(http.HandlerFunc(h.PasswordResetStatus)))
	mux.Handle("POST /api/v1/auth/password-reset", platform.NoStore(loginLimiter.Wrap(http.HandlerFunc(h.RequestPasswordReset))))
	mux.Handle("POST /api/v1/auth/password-reset/confirm", platform.NoStore(loginLimiter.Wrap(http.HandlerFunc(h.ConfirmPasswordReset))))
	overLimit := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { signInFailed(w, r, "RATE_LIMIT_EXCEEDED") })
	mux.Handle("GET /api/v1/auth/google/start", platform.NoStore(authLimiter.WrapWith(http.HandlerFunc(h.GoogleStart), overLimit)))
	// A callback ends its sign-in even over the limit; a start over the limit leaves one in another tab alone.
	callbackOverLimit := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h.clearOAuthState(w)
		overLimit.ServeHTTP(w, r)
	})
	mux.Handle("GET /api/v1/auth/google/callback", platform.NoStore(authLimiter.WrapWith(http.HandlerFunc(h.GoogleCallback), callbackOverLimit)))
}

// Middleware authenticates incoming Bearer tokens via Service and attaches rbac.Identity to context.
func (h *Handler) Middleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		rawAuth := strings.TrimSpace(r.Header.Get("Authorization"))
		if rawAuth == "" {
			next.ServeHTTP(w, r)
			return
		}
		scheme, tokenStr, ok := strings.Cut(rawAuth, " ")
		tokenStr = strings.TrimSpace(tokenStr)
		if !ok || !strings.EqualFold(scheme, "Bearer") || tokenStr == "" {
			platform.WriteProblem(w, r, http.StatusUnauthorized, "INVALID_TOKEN", "malformed authorization header")
			return
		}
		id, sessionID, err := h.svc.AuthenticateToken(r.Context(), tokenStr)
		if errors.Is(err, ErrInvalidToken) {
			platform.WriteProblem(w, r, http.StatusUnauthorized, "INVALID_TOKEN", "access token is invalid or expired")
			return
		}
		if err != nil {
			logStoreFailure(r.Context(), "authentication failed", err)
			platform.WriteProblem(w, r, http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE", "authentication is temporarily unavailable")
			return
		}
		if id.MustChangePassword && !underAuthPath(r.URL) {
			platform.WriteProblem(w, r, http.StatusForbidden, "PASSWORD_CHANGE_REQUIRED", "replace your temporary password before using the application")
			return
		}
		ctx := rbac.WithIdentity(r.Context(), id)
		next.ServeHTTP(w, r.WithContext(context.WithValue(ctx, sessionIDKey{}, sessionID)))
	})
}

// underAuthPath reports whether u stays inside authPathPrefix both as ServeMux routes it (the escaped path,
// where "%2F" does not separate segments) and after "." and ".." are resolved in the decoded path.
func underAuthPath(u *url.URL) bool {
	return strings.HasPrefix(u.EscapedPath(), authPathPrefix) && strings.HasPrefix(path.Clean(u.Path), authPathPrefix)
}

// LoginRequest is the body of POST /api/v1/auth/login.
type LoginRequest struct {
	Email    string `json:"email"`
	Password string `json:"password"`
}

// UpdateAccountRequest is the body of PATCH /api/v1/auth/account.
type UpdateAccountRequest struct {
	Name string `json:"name"`
}

// ChangePasswordRequest is the body of POST /api/v1/auth/password.
type ChangePasswordRequest struct {
	CurrentPassword string `json:"current_password"`
	NewPassword     string `json:"new_password"`
}

// requireJSON guards the routes that work without a session: a browser asks this server before it sends JSON for
// another site, but sends a plain form at once.
func requireJSON(w http.ResponseWriter, r *http.Request) bool {
	mediaType, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if mediaType != "application/json" {
		platform.WriteProblem(w, r, http.StatusBadRequest, "VALIDATION_ERROR", "the body must be sent as application/json")
		return false
	}
	return true
}

// Login handles POST /api/v1/auth/login.
func (h *Handler) Login(w http.ResponseWriter, r *http.Request) {
	if !requireJSON(w, r) {
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 16<<10)
	var req LoginRequest
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	if err := dec.Decode(&req); err != nil || strings.TrimSpace(req.Email) == "" || req.Password == "" {
		platform.WriteProblem(w, r, http.StatusBadRequest, "VALIDATION_ERROR", "valid email and password are required")
		return
	}

	sess, err := h.svc.Login(r.Context(), req.Email, req.Password)
	if err != nil {
		switch {
		case errors.Is(err, ErrTemporaryPasswordExpired):
			platform.WriteProblem(w, r, http.StatusUnauthorized, "TEMPORARY_PASSWORD_EXPIRED", "the temporary password has expired; ask an administrator for a new one")
		case errors.Is(err, ErrInvalidCredentials):
			platform.WriteProblem(w, r, http.StatusUnauthorized, "INVALID_CREDENTIALS", "invalid email or password")
		default:
			logStoreFailure(r.Context(), "login failed", err)
			platform.WriteProblem(w, r, http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE", "failed to sign in; try again")
		}
		return
	}
	h.setCookie(w, RefreshCookieName, sess.RefreshToken, "/api/v1/auth", refreshCookieMaxAge)
	platform.WriteJSON(w, http.StatusOK, sess)
}

// Refresh handles POST /api/v1/auth/refresh.
func (h *Handler) Refresh(w http.ResponseWriter, r *http.Request) {
	cookie, err := r.Cookie(RefreshCookieName)
	if err != nil || strings.TrimSpace(cookie.Value) == "" {
		platform.WriteProblem(w, r, http.StatusUnauthorized, "MISSING_TOKEN", "refresh cookie is required")
		return
	}

	sess, err := h.svc.Refresh(r.Context(), cookie.Value)
	if err != nil {
		if errors.Is(err, ErrInvalidToken) {
			h.setCookie(w, RefreshCookieName, "", "/api/v1/auth", -1)
			platform.WriteProblem(w, r, http.StatusUnauthorized, "INVALID_TOKEN", "refresh token is invalid or revoked")
			return
		}
		logStoreFailure(r.Context(), "refresh failed", err)
		platform.WriteProblem(w, r, http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE", "failed to refresh the session; try again")
		return
	}
	h.setCookie(w, RefreshCookieName, sess.RefreshToken, "/api/v1/auth", refreshCookieMaxAge)
	platform.WriteJSON(w, http.StatusOK, sess)
}

// Logout handles POST /api/v1/auth/logout.
func (h *Handler) Logout(w http.ResponseWriter, r *http.Request) {
	var rawRefresh string
	if cookie, err := r.Cookie(RefreshCookieName); err == nil {
		rawRefresh = cookie.Value
	}
	id, signedIn := rbac.IdentityFromContext(r.Context())
	if rawRefresh == "" && !signedIn {
		w.WriteHeader(http.StatusNoContent) // nobody to sign out, so no cookie changes
		return
	}
	sessionID, _ := r.Context().Value(sessionIDKey{}).(int64)
	h.finishLogout(w, r, h.svc.Logout(r.Context(), rawRefresh, id.UserID, sessionID))
}

// LogoutEverywhere handles POST /api/v1/auth/logout-all.
func (h *Handler) LogoutEverywhere(w http.ResponseWriter, r *http.Request) {
	id, ok := requireIdentity(w, r)
	if !ok {
		return
	}
	h.finishLogout(w, r, h.svc.LogoutEverywhere(r.Context(), id.UserID))
}

// finishLogout answers a sign-out; after a failure the cookie stays, so that the caller can try again.
func (h *Handler) finishLogout(w http.ResponseWriter, r *http.Request, err error) {
	if err != nil {
		logStoreFailure(r.Context(), "logout failed", err)
		platform.WriteProblem(w, r, http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE", "failed to revoke session")
		return
	}
	h.setCookie(w, RefreshCookieName, "", "/api/v1/auth", -1)
	w.WriteHeader(http.StatusNoContent)
}

// Me handles GET /api/v1/auth/me.
func (h *Handler) Me(w http.ResponseWriter, r *http.Request) {
	id, ok := requireIdentity(w, r)
	if !ok {
		return
	}
	platform.WriteJSON(w, http.StatusOK, h.svc.Profile(id))
}

func requireIdentity(w http.ResponseWriter, r *http.Request) (rbac.Identity, bool) {
	id, ok := rbac.IdentityFromContext(r.Context())
	if !ok {
		platform.WriteProblem(w, r, http.StatusUnauthorized, "MISSING_TOKEN", "authentication is required")
	}
	return id, ok
}

// Account handles GET /api/v1/auth/account.
func (h *Handler) Account(w http.ResponseWriter, r *http.Request) {
	id, ok := requireIdentity(w, r)
	if !ok {
		return
	}
	acct, err := h.svc.Account(r.Context(), id.UserID)
	if err != nil {
		writeAccountProblem(w, r, err)
		return
	}
	platform.WriteJSON(w, http.StatusOK, acct)
}

// UpdateAccount handles PATCH /api/v1/auth/account.
func (h *Handler) UpdateAccount(w http.ResponseWriter, r *http.Request) {
	id, ok := requireIdentity(w, r)
	if !ok {
		return
	}
	var req UpdateAccountRequest
	if !platform.DecodeJSONBody(w, r, &req, maxAccountBodyBytes) {
		return
	}
	acct, err := h.svc.UpdateAccount(r.Context(), id.UserID, req.Name)
	if err != nil {
		writeAccountProblem(w, r, err)
		return
	}
	platform.WriteJSON(w, http.StatusOK, acct)
}

// ChangePassword handles POST /api/v1/auth/password and answers with a fresh session like Login.
func (h *Handler) ChangePassword(w http.ResponseWriter, r *http.Request) {
	id, ok := requireIdentity(w, r)
	if !ok {
		return
	}
	var req ChangePasswordRequest
	if !platform.DecodeJSONBody(w, r, &req, maxAccountBodyBytes) {
		return
	}
	sess, err := h.svc.ChangePassword(r.Context(), id.UserID, req.CurrentPassword, req.NewPassword)
	if err != nil {
		writeAccountProblem(w, r, err)
		return
	}
	h.setCookie(w, RefreshCookieName, sess.RefreshToken, "/api/v1/auth", refreshCookieMaxAge)
	platform.WriteJSON(w, http.StatusOK, sess)
}

// writeAccountProblem maps own-account domain errors; a lost password-change race ends the session like a revoked token.
func writeAccountProblem(w http.ResponseWriter, r *http.Request, err error) {
	if invalid, ok := errors.AsType[*InvalidError](err); ok {
		platform.WriteFieldProblem(w, r, http.StatusUnprocessableEntity, invalid.Code, invalid.Error(), invalid.FieldErrors())
		return
	}
	switch {
	case errors.Is(err, ErrPasswordChangeConflict), errors.Is(err, ErrUserNotFound):
		platform.WriteProblem(w, r, http.StatusUnauthorized, "INVALID_TOKEN", "the session or password changed in the meantime; sign in again")
	default:
		logStoreFailure(r.Context(), "account request failed", err)
		platform.WriteProblem(w, r, http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE", "failed to process the account request")
	}
}

// logStoreFailure records one failed request; a caller that already left needs no line.
func logStoreFailure(ctx context.Context, msg string, err error) {
	if ctx.Err() != nil {
		return
	}
	slog.ErrorContext(ctx, msg, "request_id", platform.RequestIDFromContext(ctx), "error", err)
}

// signInFailed sends the browser back to the site with code, which the sign-in dialog explains. Both Google
// endpoints are opened by navigation, so a problem+json body would be all that the visitor sees.
func signInFailed(w http.ResponseWriter, r *http.Request, code string) {
	// #nosec G710 -- a local path with one of the fixed codes above.
	http.Redirect(w, r, "/?signin_error="+code, http.StatusFound)
}

// GoogleStart handles GET /api/v1/auth/google/start.
func (h *Handler) GoogleStart(w http.ResponseWriter, r *http.Request) {
	authURL, stateTok, err := h.svc.StartGoogleOAuth(r.URL.Query().Get("redirect_to"))
	if err != nil {
		signInFailed(w, r, "SERVICE_UNAVAILABLE")
		return
	}
	h.setCookie(w, OAuthStateCookieName, stateTok, "/api/v1/auth/google", oauthStateCookieMaxAge)
	// #nosec G710 -- authURL is constructed from server-configured Google OAuth endpoint.
	http.Redirect(w, r, authURL, http.StatusFound)
}

// GoogleCallback handles GET /api/v1/auth/google/callback.
func (h *Handler) GoogleCallback(w http.ResponseWriter, r *http.Request) {
	var stateCookieVal string
	if c, err := r.Cookie(OAuthStateCookieName); err == nil {
		stateCookieVal = c.Value
	}
	h.clearOAuthState(w)

	q := r.URL.Query()
	refreshTok, redirectTo, err := h.svc.FinishGoogleOAuth(r.Context(), stateCookieVal, q.Get("state"), q.Get("code"))
	if err != nil {
		switch {
		case errors.Is(err, ErrOAuthUnconfigured):
			signInFailed(w, r, "SERVICE_UNAVAILABLE")
		case errors.Is(err, ErrInvalidOAuthState):
			signInFailed(w, r, "VALIDATION_ERROR")
		case errors.Is(err, ErrInvalidCredentials), errors.Is(err, ErrProviderMismatch):
			signInFailed(w, r, "INVALID_CREDENTIALS")
		case errors.Is(err, ErrAccountNotInvited), errors.Is(err, ErrAccountInactive):
			signInFailed(w, r, "ACCOUNT_NOT_INVITED")
		default:
			// The visitor gets a redirect, so the request log shows 302: record the failure itself.
			slog.ErrorContext(r.Context(), "google sign-in failed", "error", err, "request_id", platform.RequestIDFromContext(r.Context()))
			signInFailed(w, r, "INTERNAL_ERROR")
		}
		return
	}

	h.setCookie(w, RefreshCookieName, refreshTok, "/api/v1/auth", refreshCookieMaxAge)
	// #nosec G710 -- redirectTo is sanitized to a local relative path by Service.FinishGoogleOAuth.
	http.Redirect(w, r, redirectTo, http.StatusFound)
}

func (h *Handler) clearOAuthState(w http.ResponseWriter) {
	h.setCookie(w, OAuthStateCookieName, "", "/api/v1/auth/google", -1)
}

func (h *Handler) setCookie(w http.ResponseWriter, name, value, path string, maxAge int) {
	// #nosec G124 -- Secure flag is configured via COOKIE_SECURE (true in prod HTTPS, false on local loopback HTTP).
	http.SetCookie(w, &http.Cookie{
		Name:     name,
		Value:    value,
		Path:     path,
		MaxAge:   maxAge,
		HttpOnly: true,
		Secure:   h.secureCookies,
		SameSite: http.SameSiteLaxMode,
	})
}
