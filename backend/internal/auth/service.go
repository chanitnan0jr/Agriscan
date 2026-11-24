package auth

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"errors"
	"strings"
	"time"

	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
)

var (
	// ErrInvalidCredentials indicates bad email/password or unverified external identity.
	ErrInvalidCredentials = errors.New("invalid credentials")
	// ErrOAuthUnconfigured indicates Google OIDC credentials are not configured.
	ErrOAuthUnconfigured = errors.New("google oidc not configured")
	// ErrInvalidOAuthState indicates a missing, expired, or mismatched OAuth state parameter.
	ErrInvalidOAuthState = errors.New("invalid oauth state")
)

// Session holds the tokens, user profile, and resolved RBAC permissions for an authenticated user.
type Session struct {
	AccessToken  string            `json:"access_token,omitempty"`
	ExpiresIn    int               `json:"expires_in,omitempty"`
	RefreshToken string            `json:"-"`
	User         User              `json:"user"`
	Permissions  []rbac.Permission `json:"permissions"`
}

// Service implements the core authentication business logic independent of HTTP transport.
type Service struct {
	store  Store
	tokens *TokenManager
	google GoogleExchanger
}

// NewService constructs an authentication Service.
func NewService(store Store, tokens *TokenManager, google GoogleExchanger) *Service {
	return &Service{store: store, tokens: tokens, google: google}
}

// AuthenticateToken returns the authenticated identity and the validated session version.
func (s *Service) AuthenticateToken(ctx context.Context, rawToken string) (rbac.Identity, int, error) {
	claims, err := s.tokens.parse(rawToken, claimKindAccess, time.Now())
	if err != nil {
		return rbac.Identity{}, 0, ErrInvalidToken
	}
	u, err := s.store.GetUserByID(ctx, claims.UserID)
	if err != nil || !u.IsActive || u.TokenVersion != claims.TokenVersion {
		return rbac.Identity{}, 0, ErrInvalidToken
	}
	return rbac.Identity{UserID: u.ID, Email: u.Email, Name: u.Name, Role: u.Role}, claims.TokenVersion, nil
}

// Login authenticates a user with email and Argon2id password and issues a new Session.
func (s *Service) Login(ctx context.Context, email, password string) (Session, error) {
	u, err := s.store.GetUserByEmail(ctx, strings.TrimSpace(email))
	if err != nil || !u.IsActive || u.PasswordHash == nil {
		VerifyPassword(password, dummyArgon2Hash)
		return Session{}, ErrInvalidCredentials
	}
	if !VerifyPassword(password, *u.PasswordHash) {
		return Session{}, ErrInvalidCredentials
	}
	return s.newSession(u), nil
}

// Refresh validates a refresh token against users.token_version and issues fresh access and refresh tokens.
func (s *Service) Refresh(ctx context.Context, rawRefreshToken string) (Session, error) {
	claims, err := s.tokens.parse(rawRefreshToken, claimKindRefresh, time.Now())
	if err != nil {
		return Session{}, ErrInvalidToken
	}
	u, err := s.store.GetUserByID(ctx, claims.UserID)
	if err != nil || !u.IsActive || u.TokenVersion != claims.TokenVersion {
		return Session{}, ErrInvalidToken
	}
	return s.newSession(u), nil
}

// Logout revokes the session generation identified by the refresh cookie or authenticated Bearer token.
func (s *Service) Logout(ctx context.Context, rawRefreshToken string, userID int64, tokenVersion int) error {
	if claims, err := s.tokens.parse(rawRefreshToken, claimKindRefresh, time.Now()); err == nil {
		userID, tokenVersion = claims.UserID, claims.TokenVersion
	}
	if userID <= 0 || tokenVersion <= 0 {
		return nil
	}
	return s.store.IncrementTokenVersion(ctx, userID, tokenVersion)
}

// Profile builds the /api/v1/auth/me response payload from an authenticated rbac.Identity.
func (s *Service) Profile(id rbac.Identity) Session {
	return Session{
		User:        User{ID: id.UserID, Email: id.Email, Name: id.Name, Role: id.Role},
		Permissions: rbac.PermissionsFor(id.Role),
	}
}

// StartGoogleOAuth generates a signed state token and Google authorization redirect URL.
func (s *Service) StartGoogleOAuth(redirectTo string) (authURL, stateToken string, err error) {
	if s.google == nil {
		return "", "", ErrOAuthUnconfigured
	}
	state := rand.Text()
	stateTok := s.tokens.issueOAuthState(state, redirectTo, time.Now())
	return s.google.AuthCodeURL(state), stateTok, nil
}

// FinishGoogleOAuth verifies the OAuth state, exchanges the authorization code, verifies invite-only
// membership in users/user_auth_providers, and returns a new refresh token and sanitized redirect target.
func (s *Service) FinishGoogleOAuth(ctx context.Context, stateCookieTok, stateParam, codeParam string) (refreshToken, redirectTo string, err error) {
	if s.google == nil {
		return "", "", ErrOAuthUnconfigured
	}
	c, err := s.tokens.parse(stateCookieTok, claimKindOAuthState, time.Now())
	if err != nil {
		return "", "", ErrInvalidOAuthState
	}
	gotState := strings.TrimSpace(stateParam)
	code := strings.TrimSpace(codeParam)
	if gotState == "" || subtle.ConstantTimeCompare([]byte(gotState), []byte(c.State)) != 1 || code == "" {
		return "", "", ErrInvalidOAuthState
	}

	gid, err := s.google.ExchangeCode(ctx, code)
	email := strings.TrimSpace(gid.Email)
	if err != nil || strings.TrimSpace(gid.Sub) == "" || email == "" || !gid.EmailVerified {
		return "", "", ErrInvalidCredentials
	}

	// Google is authoritative for verified Gmail and Google Workspace addresses.
	linkByEmail := strings.HasSuffix(strings.ToLower(email), "@gmail.com") || strings.TrimSpace(gid.HostedDomain) != ""
	u, err := s.store.ResolveGoogleUser(ctx, gid.Sub, email, linkByEmail)
	if err != nil {
		return "", "", err
	}

	return s.tokens.issueUserToken(u, claimKindRefresh, defaultRefreshTTL, time.Now()), SanitizeRedirectTo(c.RedirectTo), nil
}

func (s *Service) newSession(u User) Session {
	now := time.Now()
	return Session{
		AccessToken:  s.tokens.issueUserToken(u, claimKindAccess, defaultAccessTTL, now),
		ExpiresIn:    accessTTLSeconds,
		RefreshToken: s.tokens.issueUserToken(u, claimKindRefresh, defaultRefreshTTL, now),
		User:         u,
		Permissions:  rbac.PermissionsFor(u.Role),
	}
}
