package auth

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/agriscan-pro/agriscan/backend/internal/platform"
	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
)

var (
	// ErrInvalidCredentials indicates bad email/password or unverified external identity.
	ErrInvalidCredentials = errors.New("invalid credentials")
	// ErrOAuthUnconfigured indicates Google OIDC credentials are not configured.
	ErrOAuthUnconfigured = errors.New("google oidc not configured")
	// ErrInvalidOAuthState indicates a missing, expired, or mismatched OAuth state parameter.
	ErrInvalidOAuthState = errors.New("invalid oauth state")
	// ErrTemporaryPasswordExpired indicates the correct administrator-issued password is past its expiry.
	ErrTemporaryPasswordExpired = errors.New("temporary password expired")
)

// Sign-in methods and the reasons a sign-in is refused, as stored in the audit log.
const (
	MethodPassword = "password"
	MethodGoogle   = "google"

	reasonWrongPassword = "wrong_password"
	reasonInactive      = "inactive"
	reasonExpired       = "temporary_password_expired"
	reasonNoPassword    = "no_password"

	// auditWriteTimeout bounds the audit write of a refused sign-in or a sign-out.
	auditWriteTimeout = 2 * time.Second
)

const (
	codePasswordInvalid = "PASSWORD_INVALID"
	codeAccountInvalid  = "ACCOUNT_INVALID"
)

// Session holds the tokens, user profile, and resolved RBAC permissions for an authenticated user.
type Session struct {
	AccessToken  string            `json:"access_token"`
	ExpiresIn    int               `json:"expires_in"`
	RefreshToken string            `json:"-"`
	User         User              `json:"user"`
	Permissions  []rbac.Permission `json:"permissions"`
}

// Profile is the signed-in user with their permissions; unlike a Session it carries no token.
type Profile struct {
	User        User              `json:"user"`
	Permissions []rbac.Permission `json:"permissions"`
}

// Service implements the core authentication business logic independent of HTTP transport.
type Service struct {
	store  Store
	tokens *TokenManager
	google GoogleExchanger
	cfg    Config
	resets chan resetRequest
	now    func() time.Time
}

// NewService constructs an authentication Service.
func NewService(store Store, tokens *TokenManager, google GoogleExchanger, cfg Config) *Service {
	return &Service{store: store, tokens: tokens, google: google, cfg: cfg, resets: make(chan resetRequest, resetQueueSize), now: time.Now}
}

// AuthenticateToken returns the authenticated identity and the id of its session.
func (s *Service) AuthenticateToken(ctx context.Context, rawToken string) (rbac.Identity, int64, error) {
	claims, err := s.tokens.parse(rawToken, claimKindAccess, s.now())
	if err != nil {
		return rbac.Identity{}, 0, ErrInvalidToken
	}
	u, err := s.store.GetSessionUser(ctx, claims.UserID, claims.SessionID)
	if errors.Is(err, ErrUserNotFound) {
		return rbac.Identity{}, 0, ErrInvalidToken
	}
	if err != nil {
		return rbac.Identity{}, 0, fmt.Errorf("get session user: %w", err)
	}
	if !u.IsActive || u.TokenVersion != claims.TokenVersion {
		return rbac.Identity{}, 0, ErrInvalidToken
	}
	return rbac.Identity{UserID: u.ID, Email: u.Email, Name: u.Name, Role: u.Role, MustChangePassword: u.MustChangePassword}, claims.SessionID, nil
}

// Login authenticates a user with email and Argon2id password and issues a new Session. Every refusal is
// recorded; a sign-in that cannot be recorded fails.
func (s *Service) Login(ctx context.Context, email, password string) (Session, error) {
	u, err := s.store.GetUserByEmail(ctx, strings.TrimSpace(email))
	if err != nil && !errors.Is(err, ErrUserNotFound) {
		return Session{}, fmt.Errorf("lookup user: %w", err)
	}
	if reason := refusal(u, err, password, s.now()); reason != "" {
		if errors.Is(err, ErrUserNotFound) {
			slog.WarnContext(ctx, "sign-in failed for an unknown email", "request_id", platform.RequestIDFromContext(ctx))
		}
		s.recordFailure(ctx, u.ID, MethodPassword, reason)
		// Only a verified password may learn that it expired; a wrong one is always invalid credentials.
		if reason == reasonExpired {
			return Session{}, ErrTemporaryPasswordExpired
		}
		return Session{}, ErrInvalidCredentials
	}
	now := s.now()
	sessionID, err := s.store.StartSession(ctx, u.ID, MethodPassword, now.Add(defaultRefreshTTL))
	if err != nil {
		return Session{}, fmt.Errorf("start session: %w", err)
	}
	return s.newSession(u, sessionID, now), nil
}

// refusal returns why a password sign-in is refused, or "". Every path verifies exactly one Argon2id hash.
func refusal(u User, lookupErr error, password string, now time.Time) string {
	if lookupErr != nil || !u.IsActive || u.PasswordHash == nil {
		VerifyPassword(password, dummyArgon2Hash)
		if lookupErr == nil && !u.IsActive {
			return reasonInactive
		}
		return reasonNoPassword
	}
	if !VerifyPassword(password, *u.PasswordHash) {
		return reasonWrongPassword
	}
	if u.temporaryPasswordExpired(now) {
		return reasonExpired
	}
	return ""
}

// recordFailure writes the refusal; userID 0 runs the same statement and writes nothing. It outlives a client that
// hangs up, and a failure is only logged: the answer to the caller never changes.
func (s *Service) recordFailure(ctx context.Context, userID int64, method, reason string) {
	writeCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), auditWriteTimeout)
	defer cancel()
	if err := s.store.RecordSignInFailure(writeCtx, userID, method, reason); err != nil {
		slog.ErrorContext(ctx, "sign-in failure was not recorded", "request_id", platform.RequestIDFromContext(ctx), "error", err)
	}
}

// Refresh validates a refresh token against its session and users.token_version, keeps that session open for another
// defaultRefreshTTL and issues fresh access and refresh tokens for it.
func (s *Service) Refresh(ctx context.Context, rawRefreshToken string) (Session, error) {
	now := s.now()
	claims, err := s.tokens.parse(rawRefreshToken, claimKindRefresh, now)
	if err != nil {
		return Session{}, ErrInvalidToken
	}
	u, err := s.store.RenewSession(ctx, claims.UserID, claims.SessionID, now.Add(defaultRefreshTTL))
	if errors.Is(err, ErrUserNotFound) {
		return Session{}, ErrInvalidToken
	}
	if err != nil {
		return Session{}, fmt.Errorf("renew session: %w", err)
	}
	// A session opened with a temporary password cannot be renewed past that password's expiry.
	if !u.IsActive || u.TokenVersion != claims.TokenVersion || u.temporaryPasswordExpired(now) {
		return Session{}, ErrInvalidToken
	}
	return s.newSession(u, claims.SessionID, now), nil
}

// Logout ends the session of the refresh cookie, or else of the authenticated Bearer token. Other devices stay signed in.
func (s *Service) Logout(ctx context.Context, rawRefreshToken string, userID, sessionID int64) error {
	if claims, err := s.tokens.parse(rawRefreshToken, claimKindRefresh, s.now()); err == nil {
		userID, sessionID = claims.UserID, claims.SessionID
	}
	if sessionID == 0 {
		return nil // a guest
	}
	ended, err := s.store.EndSession(ctx, userID, sessionID)
	if err != nil || !ended {
		return err
	}
	s.recordSignOut(ctx, userID, false)
	return nil
}

// LogoutEverywhere ends every session of the account.
func (s *Service) LogoutEverywhere(ctx context.Context, userID int64) error {
	if err := s.store.EndAllSessions(ctx, userID); err != nil {
		return err
	}
	s.recordSignOut(ctx, userID, true)
	return nil
}

// recordSignOut writes the sign-out. The session is gone whatever happens to its row, so a failed write is only logged.
func (s *Service) recordSignOut(ctx context.Context, userID int64, everywhere bool) {
	rowCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), auditWriteTimeout)
	defer cancel()
	if err := s.store.RecordSignOut(rowCtx, userID, everywhere); err != nil {
		slog.ErrorContext(ctx, "failed to record sign-out", "error", err, "user_id", userID, "request_id", platform.RequestIDFromContext(ctx))
	}
}

// Profile builds the /api/v1/auth/me response payload from an authenticated rbac.Identity.
func (s *Service) Profile(id rbac.Identity) Profile {
	return Profile{
		User:        User{ID: id.UserID, Email: id.Email, Name: id.Name, Role: id.Role, MustChangePassword: id.MustChangePassword},
		Permissions: rbac.PermissionsFor(id.Role),
	}
}

// StartGoogleOAuth generates a signed state token and Google authorization redirect URL.
func (s *Service) StartGoogleOAuth(redirectTo string) (authURL, stateToken string, err error) {
	if s.google == nil {
		return "", "", ErrOAuthUnconfigured
	}
	state := rand.Text()
	stateTok := s.tokens.issueOAuthState(state, redirectTo, s.now())
	return s.google.AuthCodeURL(state), stateTok, nil
}

// FinishGoogleOAuth verifies the OAuth state, exchanges the authorization code, verifies invite-only
// membership in users/user_auth_providers, and returns a new refresh token and sanitized redirect target.
func (s *Service) FinishGoogleOAuth(ctx context.Context, stateCookieTok, stateParam, codeParam string) (refreshToken, redirectTo string, err error) {
	if s.google == nil {
		return "", "", ErrOAuthUnconfigured
	}
	c, err := s.tokens.parse(stateCookieTok, claimKindOAuthState, s.now())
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
	now := s.now()
	u, sessionID, err := s.store.SignInWithGoogle(ctx, gid.Sub, email, linkByEmail, now.Add(defaultRefreshTTL))
	if errors.Is(err, ErrAccountInactive) {
		s.recordFailure(ctx, u.ID, MethodGoogle, reasonInactive)
	}
	if err != nil {
		return "", "", err
	}

	return s.tokens.issueUserToken(u, sessionID, claimKindRefresh, defaultRefreshTTL, now), SanitizeRedirectTo(c.RedirectTo), nil
}

func (s *Service) newSession(u User, sessionID int64, now time.Time) Session {
	return Session{
		AccessToken:  s.tokens.issueUserToken(u, sessionID, claimKindAccess, defaultAccessTTL, now),
		ExpiresIn:    accessTTLSeconds,
		RefreshToken: s.tokens.issueUserToken(u, sessionID, claimKindRefresh, defaultRefreshTTL, now),
		User:         u,
		Permissions:  rbac.PermissionsFor(u.Role),
	}
}

// Account returns the signed-in user's own account page payload.
func (s *Service) Account(ctx context.Context, userID int64) (Account, error) {
	return s.store.GetAccount(ctx, userID)
}

// UpdateAccount changes the signed-in user's display name.
func (s *Service) UpdateAccount(ctx context.Context, userID int64, rawName string) (Account, error) {
	name, issue := ValidateName(rawName)
	if issue != nil {
		return Account{}, &InvalidError{Code: codeAccountInvalid, Issues: []FieldIssue{*issue}}
	}
	return s.store.UpdateName(ctx, userID, name)
}

// ChangePassword replaces the signed-in user's password and returns a fresh session; every other session ends.
// currentPassword is required, and verified, only when the account has a password. All Argon2id work
// happens here, before the store takes any row lock.
func (s *Service) ChangePassword(ctx context.Context, userID int64, currentPassword, newPassword string) (Session, error) {
	u, err := s.store.GetUserByID(ctx, userID)
	if err != nil {
		return Session{}, err
	}
	if issues := passwordIssues(u, currentPassword, newPassword); len(issues) > 0 {
		return Session{}, &InvalidError{Code: codePasswordInvalid, Issues: issues}
	}
	newHash, now := HashPassword(newPassword), s.now()
	updated, sessionID, err := s.store.ChangePassword(ctx, PasswordChange{
		UserID:           u.ID,
		ExpectedVersion:  u.TokenVersion,
		ExpectedHash:     u.PasswordHash,
		NewHash:          newHash,
		WasTemporary:     u.MustChangePassword,
		SessionExpiresAt: now.Add(defaultRefreshTTL),
	})
	if err != nil {
		return Session{}, err
	}
	return s.newSession(updated, sessionID, now), nil
}

func passwordIssues(u User, currentPassword, newPassword string) []FieldIssue {
	var issues []FieldIssue
	compareTo := ""
	if u.PasswordHash != nil {
		compareTo = currentPassword
		switch {
		case currentPassword == "":
			issues = append(issues, FieldIssue{Field: "current_password", Code: CodeMissingRequired, Message: "current_password is required"})
		case !VerifyPassword(currentPassword, *u.PasswordHash):
			issues = append(issues, FieldIssue{Field: "current_password", Code: CodeIncorrectPassword, Message: "current_password is incorrect"})
		}
	}
	if issue := CheckPassword(newPassword, compareTo, u.Email, u.Name); issue != nil {
		issues = append(issues, *issue)
	}
	return issues
}

func (u User) temporaryPasswordExpired(now time.Time) bool {
	return u.TemporaryPasswordExpiresAt != nil && !now.Before(*u.TemporaryPasswordExpiresAt)
}
