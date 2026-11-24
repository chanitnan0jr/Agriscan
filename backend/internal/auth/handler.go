package auth

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/agriscan-pro/agriscan/backend/internal/platform"
	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
)

const (
	refreshCookieMaxAge    = int(defaultRefreshTTL / time.Second)
	oauthStateCookieMaxAge = int(defaultOAuthStateTTL / time.Second)
)

type accessTokenVersionKey struct{}

// Handler is the HTTP controller layer for /api/v1/auth/* endpoints, delegating business logic to Service.
type Handler struct {
	svc           *Service
	secureCookies bool
}

// NewHandler constructs an auth HTTP Handler backed by svc and cookie security setting.
func NewHandler(svc *Service, secureCookies bool) *Handler {
	return &Handler{svc: svc, secureCookies: secureCookies}
}

// Register wires the 6 auth endpoints onto mux.
func (h *Handler) Register(mux *http.ServeMux, loginLimiter, authLimiter *platform.IPRateLimiter) {
	mux.Handle("POST /api/v1/auth/login", platform.NoStore(loginLimiter.Wrap(http.HandlerFunc(h.Login))))
	mux.Handle("POST /api/v1/auth/refresh", platform.NoStore(authLimiter.Wrap(http.HandlerFunc(h.Refresh))))
	mux.Handle("POST /api/v1/auth/logout", platform.NoStore(authLimiter.Wrap(http.HandlerFunc(h.Logout))))
	mux.Handle("GET /api/v1/auth/me", platform.NoStore(http.HandlerFunc(h.Me)))
	mux.Handle("GET /api/v1/auth/google/start", platform.NoStore(authLimiter.Wrap(http.HandlerFunc(h.GoogleStart))))
	mux.Handle("GET /api/v1/auth/google/callback", platform.NoStore(authLimiter.Wrap(http.HandlerFunc(h.GoogleCallback))))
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
		id, version, err := h.svc.AuthenticateToken(r.Context(), tokenStr)
		if err != nil {
			platform.WriteProblem(w, r, http.StatusUnauthorized, "INVALID_TOKEN", "access token is invalid or expired")
			return
		}
		ctx := rbac.WithIdentity(r.Context(), id)
		next.ServeHTTP(w, r.WithContext(context.WithValue(ctx, accessTokenVersionKey{}, version)))
	})
}

type loginRequest struct {
	Email    string `json:"email"`
	Password string `json:"password"`
}

// Login handles POST /api/v1/auth/login.
func (h *Handler) Login(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, 16<<10)
	var req loginRequest
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	if err := dec.Decode(&req); err != nil || strings.TrimSpace(req.Email) == "" || req.Password == "" {
		platform.WriteProblem(w, r, http.StatusBadRequest, "VALIDATION_ERROR", "valid email and password are required")
		return
	}

	sess, err := h.svc.Login(r.Context(), req.Email, req.Password)
	if err != nil {
		platform.WriteProblem(w, r, http.StatusUnauthorized, "INVALID_CREDENTIALS", "invalid email or password")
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
		h.setCookie(w, RefreshCookieName, "", "/api/v1/auth", -1)
		platform.WriteProblem(w, r, http.StatusUnauthorized, "INVALID_TOKEN", "refresh token is invalid or revoked")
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
	id, _ := rbac.IdentityFromContext(r.Context())
	version, _ := r.Context().Value(accessTokenVersionKey{}).(int)
	if err := h.svc.Logout(r.Context(), rawRefresh, id.UserID, version); err != nil {
		platform.WriteProblem(w, r, http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE", "failed to revoke session")
		return
	}
	h.setCookie(w, RefreshCookieName, "", "/api/v1/auth", -1)
	w.WriteHeader(http.StatusNoContent)
}

// Me handles GET /api/v1/auth/me.
func (h *Handler) Me(w http.ResponseWriter, r *http.Request) {
	id, ok := rbac.IdentityFromContext(r.Context())
	if !ok {
		platform.WriteProblem(w, r, http.StatusUnauthorized, "MISSING_TOKEN", "authentication is required")
		return
	}
	platform.WriteJSON(w, http.StatusOK, h.svc.Profile(id))
}

// GoogleStart handles GET /api/v1/auth/google/start.
func (h *Handler) GoogleStart(w http.ResponseWriter, r *http.Request) {
	authURL, stateTok, err := h.svc.StartGoogleOAuth(r.URL.Query().Get("redirect_to"))
	if err != nil {
		platform.WriteProblem(w, r, http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE", "Google OIDC is not configured")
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
	h.setCookie(w, OAuthStateCookieName, "", "/api/v1/auth/google", -1)

	q := r.URL.Query()
	refreshTok, redirectTo, err := h.svc.FinishGoogleOAuth(r.Context(), stateCookieVal, q.Get("state"), q.Get("code"))
	if err != nil {
		switch {
		case errors.Is(err, ErrOAuthUnconfigured):
			platform.WriteProblem(w, r, http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE", "Google OIDC is not configured")
		case errors.Is(err, ErrInvalidOAuthState):
			platform.WriteProblem(w, r, http.StatusBadRequest, "VALIDATION_ERROR", "invalid or expired oauth state")
		case errors.Is(err, ErrInvalidCredentials), errors.Is(err, ErrProviderMismatch):
			platform.WriteProblem(w, r, http.StatusUnauthorized, "INVALID_CREDENTIALS", "failed to verify Google identity")
		case errors.Is(err, ErrAccountNotInvited), errors.Is(err, ErrAccountInactive):
			platform.WriteProblem(w, r, http.StatusForbidden, "ACCOUNT_NOT_INVITED", "account is not invited or is inactive")
		default:
			platform.WriteProblem(w, r, http.StatusInternalServerError, "INTERNAL_ERROR", "failed to resolve Google account")
		}
		return
	}

	h.setCookie(w, RefreshCookieName, refreshTok, "/api/v1/auth", refreshCookieMaxAge)
	// #nosec G710 -- redirectTo is sanitized to a local relative path by Service.FinishGoogleOAuth.
	http.Redirect(w, r, redirectTo, http.StatusFound)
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
