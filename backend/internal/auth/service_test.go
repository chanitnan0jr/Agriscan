package auth

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"maps"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/agriscan-pro/agriscan/backend/internal/platform"
	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
)

type memStore struct {
	users       map[int64]User
	sessions    map[int64]memSession
	lastSession int64
	googleUsers map[string]int64
	forceErr    error
	lookupErr   error
	logoutErr   error
	changes     []PasswordChange

	recorded    []string // "userID method [reason]" of every sign-in written
	signInErr   error
	failureErr  error
	signOutErr  error
	failureCtxs []context.Context

	resets     map[string]int64 // token hash to the account of its link
	resetsIn   []PasswordReset
	resetErr   error
	released   []string // token hashes
	releaseErr error
}

type memSession struct {
	userID    int64
	expiresAt time.Time
}

func newMemStore(users ...User) *memStore {
	m := &memStore{users: make(map[int64]User, len(users)), sessions: make(map[int64]memSession), googleUsers: make(map[string]int64)}
	for _, u := range users {
		m.users[u.ID] = u
	}
	return m
}

func (m *memStore) GetUserByEmail(_ context.Context, email string) (User, error) {
	if m.lookupErr != nil {
		return User{}, m.lookupErr
	}
	for _, u := range m.users {
		if strings.EqualFold(u.Email, email) {
			return u, nil
		}
	}
	return User{}, ErrUserNotFound
}

func (m *memStore) GetUserByID(_ context.Context, id int64) (User, error) {
	u, ok := m.users[id]
	if !ok {
		return User{}, ErrUserNotFound
	}
	return u, nil
}

func (m *memStore) GetSessionUser(ctx context.Context, userID, sessionID int64) (User, error) {
	if m.lookupErr != nil {
		return User{}, m.lookupErr
	}
	if m.sessions[sessionID].userID != userID {
		return User{}, ErrUserNotFound
	}
	return m.GetUserByID(ctx, userID)
}

func (m *memStore) RenewSession(ctx context.Context, userID, sessionID int64, expiresAt time.Time) (User, error) {
	u, err := m.GetSessionUser(ctx, userID, sessionID)
	if err == nil {
		m.sessions[sessionID] = memSession{userID, expiresAt}
	}
	return u, err
}

func (m *memStore) openSession(userID int64, expiresAt time.Time) int64 {
	m.lastSession++
	m.sessions[m.lastSession] = memSession{userID, expiresAt}
	return m.lastSession
}

func (m *memStore) StartSession(_ context.Context, userID int64, method string, expiresAt time.Time) (int64, error) {
	if m.signInErr != nil {
		return 0, m.signInErr
	}
	m.recorded = append(m.recorded, fmt.Sprintf("%d %s", userID, method))
	return m.openSession(userID, expiresAt), nil
}

func (m *memStore) EndSession(_ context.Context, userID, sessionID int64) (bool, error) {
	if m.logoutErr != nil {
		return false, m.logoutErr
	}
	open := m.sessions[sessionID].userID == userID
	if open {
		delete(m.sessions, sessionID)
	}
	return open, nil
}

func (m *memStore) EndAllSessions(_ context.Context, userID int64) error {
	if m.logoutErr != nil {
		return m.logoutErr
	}
	maps.DeleteFunc(m.sessions, func(_ int64, s memSession) bool { return s.userID == userID })
	return nil
}

func (m *memStore) RecordSignOut(ctx context.Context, userID int64, everywhere bool) error {
	if ctx.Err() != nil {
		return ctx.Err()
	}
	m.recorded = append(m.recorded, fmt.Sprintf("%d sign_out everywhere=%t", userID, everywhere))
	return m.signOutErr
}

func (m *memStore) GetAccount(ctx context.Context, id int64) (Account, error) {
	u, err := m.GetUserByID(ctx, id)
	if err != nil {
		return Account{}, err
	}
	return Account{Email: u.Email, Name: u.Name, Role: u.Role, HasPassword: u.PasswordHash != nil, MustChangePassword: u.MustChangePassword}, nil
}

func (m *memStore) UpdateName(ctx context.Context, id int64, name string) (Account, error) {
	if m.forceErr != nil {
		return Account{}, m.forceErr
	}
	u, err := m.GetUserByID(ctx, id)
	if err != nil {
		return Account{}, err
	}
	u.Name = name
	m.users[id] = u
	return m.GetAccount(ctx, id)
}

// ChangePassword mirrors the conditional UPDATE of PGStore.
func (m *memStore) ChangePassword(_ context.Context, c PasswordChange) (User, int64, error) {
	if m.forceErr != nil {
		return User{}, 0, m.forceErr
	}
	u, ok := m.users[c.UserID]
	sameHash := (u.PasswordHash == nil && c.ExpectedHash == nil) || (u.PasswordHash != nil && c.ExpectedHash != nil && *u.PasswordHash == *c.ExpectedHash)
	if !ok || !u.IsActive || u.TokenVersion != c.ExpectedVersion || !sameHash {
		return User{}, 0, ErrPasswordChangeConflict
	}
	u.PasswordHash, u.TemporaryPasswordExpiresAt, u.MustChangePassword = &c.NewHash, nil, false
	u.TokenVersion++
	m.users[c.UserID] = u
	m.changes = append(m.changes, c)
	return u, m.openSession(c.UserID, c.SessionExpiresAt), nil
}

func (m *memStore) SignInWithGoogle(ctx context.Context, sub, email string, linkByEmail bool, expiresAt time.Time) (User, int64, error) {
	if m.forceErr != nil {
		return User{}, 0, m.forceErr
	}
	id, linked := m.googleUsers[sub]
	var u User
	var err error
	switch {
	case linked:
		u, err = m.GetUserByID(ctx, id)
	case linkByEmail:
		u, err = m.GetUserByEmail(ctx, email)
	default:
		return User{}, 0, ErrAccountNotInvited
	}
	if err != nil {
		return User{}, 0, ErrAccountNotInvited
	}
	if !u.IsActive {
		return User{ID: u.ID}, 0, ErrAccountInactive
	}
	m.googleUsers[sub] = u.ID
	return u, m.openSession(u.ID, expiresAt), nil
}

func (m *memStore) RecordSignInFailure(ctx context.Context, userID int64, method, reason string) error {
	m.failureCtxs = append(m.failureCtxs, context.WithoutCancel(ctx))
	if ctx.Err() != nil {
		return ctx.Err()
	}
	m.recorded = append(m.recorded, fmt.Sprintf("%d %s %s", userID, method, reason))
	return m.failureErr
}

func (m *memStore) CreatePasswordReset(ctx context.Context, in PasswordReset) (User, error) {
	m.resetsIn = append(m.resetsIn, in)
	if m.resetErr != nil {
		return User{}, m.resetErr
	}
	u, err := m.GetUserByEmail(ctx, in.Email)
	if err != nil {
		return User{}, err
	}
	m.resets = map[string]int64{string(in.TokenHash): u.ID}
	return u, nil
}

func (m *memStore) ReleasePasswordReset(ctx context.Context, tokenHash []byte) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	m.released = append(m.released, string(tokenHash))
	return m.releaseErr
}

func (m *memStore) GetPasswordResetUser(ctx context.Context, tokenHash []byte) (User, error) {
	if m.lookupErr != nil {
		return User{}, m.lookupErr
	}
	id, ok := m.resets[string(tokenHash)]
	if !ok {
		return User{}, ErrResetLinkInvalid
	}
	return m.GetUserByID(ctx, id)
}

func (m *memStore) ResetPassword(ctx context.Context, tokenHash []byte, newHash string) error {
	u, err := m.GetPasswordResetUser(ctx, tokenHash)
	if err != nil {
		return err
	}
	u.PasswordHash = &newHash
	m.users[u.ID] = u
	delete(m.resets, string(tokenHash))
	return nil
}

type stubGoogle struct {
	id  GoogleIdentity
	err error
}

func (s stubGoogle) AuthCodeURL(state string) string {
	return "https://accounts.google.com/o/oauth2/v2/auth?state=" + state
}

func (s stubGoogle) ExchangeCode(context.Context, string) (GoogleIdentity, error) {
	return s.id, s.err
}

func TestServiceAuthLifecycle(t *testing.T) {
	t.Parallel()
	ctx := t.Context()

	signer, err := platform.NewHMACSigner("test-jwt-secret-at-least-32-chars!!")
	if err != nil {
		t.Fatalf("NewHMACSigner: %v", err)
	}
	tm := NewTokenManager(signer)
	hash := testHashPassword(t, "pass123")
	store := newMemStore(
		User{ID: 1, Email: "a@lab.th", Name: "Researcher A", Role: rbac.RoleResearcher, PasswordHash: &hash, TokenVersion: 1, IsActive: true},
		User{ID: 2, Email: "inactive@lab.th", Name: "Inactive", Role: rbac.RoleResearcher, PasswordHash: &hash, TokenVersion: 1, IsActive: false},
		User{ID: 3, Email: "googleonly@lab.th", Name: "Google Only", Role: rbac.RoleResearcher, PasswordHash: nil, TokenVersion: 1, IsActive: true},
	)
	gStub := &stubGoogle{id: GoogleIdentity{Sub: "sub-3", Email: "googleonly@lab.th", EmailVerified: true, HostedDomain: "lab.th"}}
	svc := NewService(store, tm, gStub, Config{})

	// Login success & failure cases.
	sess, err := svc.Login(ctx, " A@lab.th ", "pass123")
	if err != nil || sess.AccessToken == "" || sess.RefreshToken == "" || sess.ExpiresIn != 900 ||
		sess.User.ID != 1 || !slices.Equal(sess.Permissions, rbac.PermissionsFor(rbac.RoleResearcher)) {
		t.Fatalf("Login: %+v err=%v", sess, err)
	}
	for _, bad := range []struct {
		email, pass string
	}{
		{"a@lab.th", "wrong"},
		{"nobody@lab.th", "pass123"},
		{"inactive@lab.th", "pass123"},
		{"googleonly@lab.th", "pass123"},
	} {
		if _, err := svc.Login(ctx, bad.email, bad.pass); !errors.Is(err, ErrInvalidCredentials) {
			t.Errorf("Login(%q) expected ErrInvalidCredentials, got %v", bad.email, err)
		}
	}

	// AuthenticateToken & Profile.
	id, sessionID, err := svc.AuthenticateToken(ctx, sess.AccessToken)
	if err != nil || id.UserID != 1 || id.Email != "a@lab.th" || id.Name != "Researcher A" || id.Role != rbac.RoleResearcher || store.sessions[sessionID].userID != 1 {
		t.Fatalf("AuthenticateToken: %+v session=%d err=%v", id, sessionID, err)
	}
	if _, _, err := svc.AuthenticateToken(ctx, "bad.token"); !errors.Is(err, ErrInvalidToken) {
		t.Fatalf("expected ErrInvalidToken for bad token, got %v", err)
	}
	prof := svc.Profile(id)
	if prof.User.ID != 1 || prof.User.Email != "a@lab.th" || prof.User.Name != "Researcher A" ||
		prof.User.Role != rbac.RoleResearcher || !slices.Equal(prof.Permissions, rbac.PermissionsFor(rbac.RoleResearcher)) {
		t.Fatalf("Profile mismatch: %+v", prof)
	}

	// Refresh and logout with a validated Bearer token as fallback.
	refSess, err := svc.Refresh(ctx, sess.RefreshToken)
	if err != nil || refSess.AccessToken == "" || refSess.RefreshToken == "" || refSess.ExpiresIn != 900 ||
		refSess.User.ID != 1 || !slices.Equal(refSess.Permissions, rbac.PermissionsFor(rbac.RoleResearcher)) {
		t.Fatalf("Refresh: %+v err=%v", refSess, err)
	}
	if _, err := svc.Refresh(ctx, "bad.refresh"); !errors.Is(err, ErrInvalidToken) {
		t.Fatalf("expected ErrInvalidToken on bad refresh")
	}

	if err := svc.Logout(ctx, "", 0, 0); err != nil {
		t.Fatalf("empty Logout: %v", err)
	}
	if _, _, err := svc.AuthenticateToken(ctx, sess.AccessToken); err != nil {
		t.Fatalf("expected no-op Logout not to revoke active token: %v", err)
	}

	if err := svc.Logout(ctx, "", id.UserID, sessionID); err != nil {
		t.Fatalf("bearer Logout: %v", err)
	}
	if _, err := svc.Refresh(ctx, sess.RefreshToken); !errors.Is(err, ErrInvalidToken) {
		t.Fatalf("expected ErrInvalidToken after bearer logout, got %v", err)
	}
	if _, _, err := svc.AuthenticateToken(ctx, sess.AccessToken); !errors.Is(err, ErrInvalidToken) {
		t.Fatalf("expected access token revoked after logout, got %v", err)
	}

	fresh, err := svc.Login(ctx, "a@lab.th", "pass123")
	if err != nil {
		t.Fatalf("second Login: %v", err)
	}
	if err := svc.Logout(ctx, sess.RefreshToken, 0, 0); err != nil {
		t.Fatalf("stale-cookie Logout: %v", err)
	}
	if _, _, err := svc.AuthenticateToken(ctx, fresh.AccessToken); err != nil {
		t.Fatalf("expected current session to survive stale-cookie logout, got %v", err)
	}

	// Inactive user rejected even with validly signed token.
	now := time.Now()
	inactive := store.openSession(2, now.Add(time.Hour))
	inactTok := tm.issueUserToken(store.users[2], inactive, claimKindAccess, defaultAccessTTL, now)
	inactRef := tm.issueUserToken(store.users[2], inactive, claimKindRefresh, defaultRefreshTTL, now)
	if _, _, err := svc.AuthenticateToken(ctx, inactTok); !errors.Is(err, ErrInvalidToken) {
		t.Fatalf("expected inactive access token rejected, got %v", err)
	}
	if _, err := svc.Refresh(ctx, inactRef); !errors.Is(err, ErrInvalidToken) {
		t.Fatalf("expected inactive refresh token rejected, got %v", err)
	}

	// Google OAuth service unit tests.
	svcNoGoogle := NewService(store, tm, nil, Config{})
	if _, _, err := svcNoGoogle.StartGoogleOAuth("/samples"); !errors.Is(err, ErrOAuthUnconfigured) {
		t.Fatalf("expected ErrOAuthUnconfigured on Start")
	}
	if _, _, err := svcNoGoogle.FinishGoogleOAuth(ctx, "s", "s", "c"); !errors.Is(err, ErrOAuthUnconfigured) {
		t.Fatalf("expected ErrOAuthUnconfigured on Finish")
	}

	authURL, stateTok, err := svc.StartGoogleOAuth("/samples?page=2")
	if err != nil || stateTok == "" || !strings.Contains(authURL, "https://accounts.google.com/o/oauth2/v2/auth?state=") {
		t.Fatalf("StartGoogleOAuth: url=%q tok=%q err=%v", authURL, stateTok, err)
	}
	stateVal := strings.TrimPrefix(authURL, "https://accounts.google.com/o/oauth2/v2/auth?state=")

	refTok, redir, err := svc.FinishGoogleOAuth(ctx, stateTok, stateVal, "auth-code")
	if err != nil || refTok == "" || redir != "/samples?page=2" {
		t.Fatalf("FinishGoogleOAuth: ref=%q redir=%q err=%v", refTok, redir, err)
	}

	for _, tc := range []struct {
		name     string
		cookie   string
		state    string
		code     string
		gid      GoogleIdentity
		exErr    error
		storeErr error
		wantErr  error
	}{
		{"invalid cookie", "bad", stateVal, "c", gStub.id, nil, nil, ErrInvalidOAuthState},
		{"empty state param", stateTok, "", "c", gStub.id, nil, nil, ErrInvalidOAuthState},
		{"mismatched state param", stateTok, "wrong", "c", gStub.id, nil, nil, ErrInvalidOAuthState},
		{"empty code param", stateTok, stateVal, " ", gStub.id, nil, nil, ErrInvalidOAuthState},
		{"exchange err", stateTok, stateVal, "c", gStub.id, errors.New("boom"), nil, ErrInvalidCredentials},
		{"unverified email", stateTok, stateVal, "c", GoogleIdentity{Sub: "s", Email: "a@lab.th", EmailVerified: false}, nil, nil, ErrInvalidCredentials},
		{"empty sub", stateTok, stateVal, "c", GoogleIdentity{Sub: "", Email: "a@lab.th", EmailVerified: true}, nil, nil, ErrInvalidCredentials},
		{"empty email", stateTok, stateVal, "c", GoogleIdentity{Sub: "s", Email: "", EmailVerified: true}, nil, nil, ErrInvalidCredentials},
		{"uninvited user", stateTok, stateVal, "c", GoogleIdentity{Sub: "s", Email: "stranger@gmail.com", EmailVerified: true}, nil, nil, ErrAccountNotInvited},
		{"inactive user", stateTok, stateVal, "c", GoogleIdentity{Sub: "s", Email: "inactive@lab.th", EmailVerified: true, HostedDomain: "lab.th"}, nil, nil, ErrAccountInactive},
		{"provider mismatch", stateTok, stateVal, "c", gStub.id, nil, ErrProviderMismatch, ErrProviderMismatch},
		{"store db error", stateTok, stateVal, "c", gStub.id, nil, errors.New("db fail"), nil},
	} {
		gStub.id = tc.gid
		gStub.err = tc.exErr
		store.forceErr = tc.storeErr
		_, _, err := svc.FinishGoogleOAuth(ctx, tc.cookie, tc.state, tc.code)
		if tc.wantErr != nil && !errors.Is(err, tc.wantErr) {
			t.Errorf("%s: got %v, want %v", tc.name, err, tc.wantErr)
		} else if tc.wantErr == nil && err == nil {
			t.Errorf("%s: expected error, got nil", tc.name)
		}
	}
}

func TestGoogleSignInUsesAuthoritativeEmailForFirstLink(t *testing.T) {
	t.Parallel()
	signer, err := platform.NewHMACSigner(strings.Repeat("k", 32))
	if err != nil {
		t.Fatal(err)
	}
	tm := NewTokenManager(signer)

	for _, tc := range []struct {
		name     string
		identity GoogleIdentity
		linked   bool
		wantErr  error
	}{
		{"verified Gmail", GoogleIdentity{Sub: "google-sub", Email: " INVITED@GMAIL.COM ", EmailVerified: true}, false, nil},
		{"verified Workspace", GoogleIdentity{Sub: "google-sub", Email: "invited@lab.th", EmailVerified: true, HostedDomain: "lab.th"}, false, nil},
		{"unverified Workspace", GoogleIdentity{Sub: "google-sub", Email: "invited@lab.th", HostedDomain: "lab.th"}, false, ErrInvalidCredentials},
		{"verified third-party email", GoogleIdentity{Sub: "google-sub", Email: "invited@lab.th", EmailVerified: true}, false, ErrAccountNotInvited},
		{"linked third-party subject", GoogleIdentity{Sub: "google-sub", Email: "changed@lab.th", EmailVerified: true}, true, nil},
	} {
		t.Run(tc.name, func(t *testing.T) {
			invite := User{ID: 1, Email: strings.TrimSpace(tc.identity.Email), TokenVersion: 1, IsActive: true}
			if tc.linked {
				invite.Email = "invited@lab.th"
			}
			store := newMemStore(invite)
			if tc.linked {
				store.googleUsers[tc.identity.Sub] = invite.ID
			}
			svc := NewService(store, tm, stubGoogle{id: tc.identity}, Config{})
			stateToken := tm.issueOAuthState("state", "/samples", time.Now())
			token, redirect, err := svc.FinishGoogleOAuth(t.Context(), stateToken, "state", "code")
			if !errors.Is(err, tc.wantErr) {
				t.Fatalf("FinishGoogleOAuth error = %v, want %v", err, tc.wantErr)
			}
			if tc.wantErr != nil {
				if token != "" || redirect != "" || len(store.googleUsers) != 0 {
					t.Fatal("rejected Google sign-in created a session or linked the account")
				}
				return
			}
			claims, err := tm.parse(token, claimKindRefresh, time.Now())
			if err != nil || claims.UserID != invite.ID || redirect != "/samples" || store.googleUsers[tc.identity.Sub] != invite.ID {
				t.Fatalf("Google sign-in did not resolve the invite: claims=%+v redirect=%q err=%v", claims, redirect, err)
			}
		})
	}
}

func newTestService(t *testing.T, store Store) (*Service, *TokenManager) {
	t.Helper()
	signer, err := platform.NewHMACSigner("test-jwt-secret-at-least-32-chars!!")
	if err != nil {
		t.Fatalf("NewHMACSigner: %v", err)
	}
	tm := NewTokenManager(signer)
	return NewService(store, tm, nil, Config{}), tm
}

// failWithoutHash runs fn while both Argon2 slots are taken; it fails if fn verifies a password first.
func failWithoutHash(t *testing.T, fn func() error) error {
	t.Helper()
	argonSem <- struct{}{}
	argonSem <- struct{}{}
	done := make(chan error, 1)
	go func() { done <- fn() }()
	select {
	case err := <-done:
		<-argonSem
		<-argonSem
		return err
	case <-time.After(5 * time.Second):
		<-argonSem
		<-argonSem
		t.Fatal("the request verified a password before failing for the store error")
		return nil
	}
}

// A store outage is not a sign-out: token checks and sign-in return the store error.
func TestServiceStoreOutages(t *testing.T) {
	ctx := t.Context()
	hash := testHashPassword(t, "right-password")
	store := newMemStore(User{ID: 1, Email: "ok@lab.th", PasswordHash: &hash, TokenVersion: 1, IsActive: true})
	svc, _ := newTestService(t, store)
	dbErr := errors.New("database is down")

	store.lookupErr = dbErr
	err := failWithoutHash(t, func() error {
		_, err := svc.Login(ctx, "ok@lab.th", "right-password")
		return err
	})
	if !errors.Is(err, dbErr) || errors.Is(err, ErrInvalidCredentials) || len(store.recorded) != 0 {
		t.Fatalf("login during outage: err=%v recorded=%q", err, store.recorded)
	}

	store.lookupErr = nil
	sess, err := svc.Login(ctx, "ok@lab.th", "right-password")
	if err != nil {
		t.Fatalf("healthy login: %v", err)
	}
	store.lookupErr = dbErr
	if _, _, err := svc.AuthenticateToken(ctx, sess.AccessToken); !errors.Is(err, dbErr) || errors.Is(err, ErrInvalidToken) {
		t.Fatalf("AuthenticateToken during outage: %v", err)
	}
	if _, err := svc.Refresh(ctx, sess.RefreshToken); !errors.Is(err, dbErr) || errors.Is(err, ErrInvalidToken) {
		t.Fatalf("Refresh during outage: %v", err)
	}
}

func TestServiceTemporaryPassword(t *testing.T) {
	t.Parallel()
	ctx := t.Context()
	hash := testHashPassword(t, "Temp-PASS-2345")
	now := time.Date(2026, 12, 22, 10, 0, 0, 0, time.UTC)
	future, past := now.Add(time.Hour), now.Add(-time.Hour)
	store := newMemStore(
		User{ID: 1, Email: "fresh@lab.th", Name: "Fresh", Role: rbac.RoleResearcher, PasswordHash: &hash, TokenVersion: 1, IsActive: true, MustChangePassword: true, TemporaryPasswordExpiresAt: &future},
		User{ID: 2, Email: "stale@lab.th", Name: "Stale", Role: rbac.RoleResearcher, PasswordHash: &hash, TokenVersion: 1, IsActive: true, MustChangePassword: true, TemporaryPasswordExpiresAt: &past},
	)
	svc, tm := newTestService(t, store)
	svc.now = func() time.Time { return now }

	sess, err := svc.Login(ctx, "fresh@lab.th", "Temp-PASS-2345")
	if err != nil || !sess.User.MustChangePassword {
		t.Fatalf("temporary password sign-in: %+v err=%v", sess, err)
	}
	raw, _ := json.Marshal(sess)
	if !strings.Contains(string(raw), `"must_change_password":true`) || strings.Contains(string(raw), "temporary_password_expires_at") {
		t.Fatalf("session JSON = %s", raw)
	}
	if _, err := svc.Login(ctx, "stale@lab.th", "Temp-PASS-2345"); !errors.Is(err, ErrTemporaryPasswordExpired) {
		t.Fatalf("expired temporary password with the right password: %v", err)
	}
	// A wrong password never reveals that the temporary password expired.
	if _, err := svc.Login(ctx, "stale@lab.th", "wrong-password"); !errors.Is(err, ErrInvalidCredentials) {
		t.Fatalf("expired temporary password with a wrong password: %v", err)
	}

	id, _, err := svc.AuthenticateToken(ctx, sess.AccessToken)
	if err != nil || !id.MustChangePassword || !svc.Profile(id).User.MustChangePassword {
		t.Fatalf("identity must carry must_change_password: %+v err=%v", id, err)
	}
	if _, err := svc.Refresh(ctx, sess.RefreshToken); err != nil {
		t.Fatalf("refresh before expiry: %v", err)
	}
	staleRefresh := tm.issueUserToken(store.users[2], store.openSession(2, future), claimKindRefresh, defaultRefreshTTL, now)
	if _, err := svc.Refresh(ctx, staleRefresh); !errors.Is(err, ErrInvalidToken) {
		t.Fatalf("a session cannot be renewed past the temporary password expiry: %v", err)
	}
	// The boundary instant is already expired.
	svc.now = func() time.Time { return future }
	if _, err := svc.Login(ctx, "fresh@lab.th", "Temp-PASS-2345"); !errors.Is(err, ErrTemporaryPasswordExpired) {
		t.Fatalf("expiry boundary: %v", err)
	}
	// The access token outlives the temporary password, so that whoever is choosing a new one can finish.
	openID := store.openSession(2, future.Add(time.Hour))
	liveAccess := tm.issueUserToken(store.users[2], openID, claimKindAccess, defaultAccessTTL, future.Add(-time.Minute))
	if id, _, err := svc.AuthenticateToken(ctx, liveAccess); err != nil || !id.MustChangePassword {
		t.Fatalf("access token after the temporary password expired: %+v, %v", id, err)
	}
}

func TestServiceAccount(t *testing.T) {
	t.Parallel()
	ctx := t.Context()
	hash := testHashPassword(t, "current-Password-1")
	store := newMemStore(
		User{ID: 1, Email: "somchai@lab.th", Name: "Somchai Jaidee", Role: rbac.RoleResearcher, PasswordHash: &hash, TokenVersion: 1, IsActive: true},
		User{ID: 2, Email: "google@lab.th", Name: "Google User", Role: rbac.RoleResearcher, TokenVersion: 3, IsActive: true},
	)
	svc, _ := newTestService(t, store)

	acct, err := svc.Account(ctx, 1)
	if err != nil || acct.Email != "somchai@lab.th" || !acct.HasPassword {
		t.Fatalf("Account: %+v err=%v", acct, err)
	}
	if _, err := svc.Account(ctx, 99); !errors.Is(err, ErrUserNotFound) {
		t.Fatalf("Account of an unknown user: %v", err)
	}

	acct, err = svc.UpdateAccount(ctx, 1, "  Somchai J.  ")
	if err != nil || acct.Name != "Somchai J." || store.users[1].Name != "Somchai J." {
		t.Fatalf("UpdateAccount: %+v err=%v", acct, err)
	}
	for raw, code := range map[string]string{"   ": CodeMissingRequired, strings.Repeat("ก", 256): CodeValidation, "bad\x07name": CodeValidation} {
		_, err := svc.UpdateAccount(ctx, 1, raw)
		invalid, ok := errors.AsType[*InvalidError](err)
		if !ok || invalid.Code != "ACCOUNT_INVALID" || len(invalid.Issues) != 1 || invalid.Issues[0].Field != "name" || invalid.Issues[0].Code != code {
			t.Errorf("UpdateAccount(%q) = %v", raw, err)
		}
	}
	if store.users[1].Name != "Somchai J." {
		t.Fatal("an invalid name was stored")
	}
}

func TestServiceChangePassword(t *testing.T) {
	t.Parallel()
	ctx := t.Context()
	hash := testHashPassword(t, "current-Password-1")
	expires := time.Now().Add(time.Hour)
	newStore := func() *memStore {
		return newMemStore(
			User{ID: 1, Email: "somchai@lab.th", Name: "Somchai Jaidee", Role: rbac.RoleResearcher, PasswordHash: &hash, TokenVersion: 1, IsActive: true},
			User{ID: 2, Email: "google@lab.th", Name: "Google User", Role: rbac.RoleResearcher, TokenVersion: 3, IsActive: true},
			User{ID: 3, Email: "temp@lab.th", Name: "Temp User", Role: rbac.RoleResearcher, PasswordHash: &hash, TokenVersion: 1, IsActive: true, MustChangePassword: true, TemporaryPasswordExpiresAt: &expires},
		)
	}

	for _, tc := range []struct {
		name          string
		userID        int64
		current, next string
		wantIssues    []string // "field:code"
	}{
		{"missing both", 1, "", "", []string{"current_password:MISSING_REQUIRED_FIELD", "new_password:MISSING_REQUIRED_FIELD"}},
		{"incorrect current", 1, "not-the-password", "a-brand-new-passphrase", []string{"current_password:INCORRECT_PASSWORD"}},
		{"too short 11", 1, "current-Password-1", "elevenchars", []string{"new_password:PASSWORD_TOO_SHORT"}},
		{"too long", 1, "current-Password-1", strings.Repeat("x", 129), []string{"new_password:PASSWORD_TOO_LONG"}},
		{"contains email local part", 1, "current-Password-1", "my-SOMCHAI-secret", []string{"new_password:PASSWORD_TOO_SIMILAR"}},
		{"contains the name", 1, "current-Password-1", "xx-somchai jaidee-xx", []string{"new_password:PASSWORD_TOO_SIMILAR"}},
		{"equals current", 1, "current-Password-1", "current-Password-1", []string{"new_password:PASSWORD_TOO_SIMILAR"}},
		{"wrong current and weak new", 1, "nope", "short", []string{"current_password:INCORRECT_PASSWORD", "new_password:PASSWORD_TOO_SHORT"}},
		{"no password yet needs no current", 2, "", "a-brand-new-passphrase", nil},
		{"unknown user", 99, "", "a-brand-new-passphrase", []string{"unknown"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			store := newStore()
			svc, _ := newTestService(t, store)
			before := store.users[tc.userID].TokenVersion
			sess, err := svc.ChangePassword(ctx, tc.userID, tc.current, tc.next)
			switch {
			case len(tc.wantIssues) == 0:
				if err != nil || sess.AccessToken == "" || sess.RefreshToken == "" || sess.User.MustChangePassword {
					t.Fatalf("want a fresh session, got %+v err=%v", sess, err)
				}
				u := store.users[tc.userID]
				if u.TokenVersion != before+1 || !VerifyPassword(tc.next, *u.PasswordHash) {
					t.Fatalf("stored user = %+v", u)
				}
			case tc.wantIssues[0] == "unknown":
				if !errors.Is(err, ErrUserNotFound) {
					t.Fatalf("err = %v", err)
				}
			default:
				invalid, ok := errors.AsType[*InvalidError](err)
				if !ok || invalid.Code != "PASSWORD_INVALID" || len(store.changes) != 0 {
					t.Fatalf("err = %v changes=%d", err, len(store.changes))
				}
				var got []string
				for _, is := range invalid.Issues {
					got = append(got, is.Field+":"+is.Code)
				}
				if !slices.Equal(got, tc.wantIssues) {
					t.Fatalf("issues = %v, want %v", got, tc.wantIssues)
				}
			}
		})
	}

	t.Run("a temporary password is replaced and recorded as such", func(t *testing.T) {
		t.Parallel()
		store := newStore()
		svc, _ := newTestService(t, store)
		if _, err := svc.ChangePassword(ctx, 3, "current-Password-1", "my-own-passphrase-9"); err != nil {
			t.Fatal(err)
		}
		if c := store.changes[0]; !c.WasTemporary || c.ExpectedVersion != 1 || *c.ExpectedHash != hash || strings.Contains(c.NewHash, "my-own") {
			t.Fatalf("change = %+v", c)
		}
	})

	t.Run("a lost race surfaces the conflict and a store error passes through", func(t *testing.T) {
		t.Parallel()
		store := newStore()
		svc, _ := newTestService(t, store)
		racing := &racingStore{memStore: store}
		svc.store = racing
		if _, err := svc.ChangePassword(ctx, 1, "current-Password-1", "a-brand-new-passphrase"); !errors.Is(err, ErrPasswordChangeConflict) {
			t.Fatalf("err = %v", err)
		}
		store.forceErr = errors.New("db down")
		svc.store = store
		if _, err := svc.ChangePassword(ctx, 2, "", "a-brand-new-passphrase"); !errors.Is(err, store.forceErr) {
			t.Fatalf("err = %v", err)
		}
	})
}

// racingStore lets a competing change win between the service's read and its write.
type racingStore struct{ *memStore }

func (r *racingStore) ChangePassword(ctx context.Context, c PasswordChange) (User, int64, error) {
	u := r.users[c.UserID]
	u.TokenVersion++
	r.users[c.UserID] = u
	return r.memStore.ChangePassword(ctx, c)
}

// Every password attempt leaves one record naming the account and why it was refused; the caller cannot tell the
// refusals apart. It is not parallel: it captures the default logger.
func TestServiceRecordsSignIns(t *testing.T) {
	var logs strings.Builder
	old := slog.Default()
	slog.SetDefault(slog.New(slog.NewJSONHandler(&logs, nil)))
	t.Cleanup(func() { slog.SetDefault(old) })

	hash := testHashPassword(t, "right-password")
	past := time.Now().Add(-time.Hour)
	user := func(id int64, email string, hash *string, active bool, expires *time.Time) User {
		return User{ID: id, Email: email, Role: rbac.RoleResearcher, PasswordHash: hash, TokenVersion: 1, IsActive: active, TemporaryPasswordExpiresAt: expires}
	}
	store := newMemStore(
		user(1, "ok@lab.th", &hash, true, nil),
		user(2, "off@lab.th", &hash, false, nil),
		user(3, "google@lab.th", nil, true, nil),
		user(4, "stale@lab.th", &hash, true, &past),
	)
	svc, _ := newTestService(t, store)
	const typed = "Sup3r-secret-typed-into-email-field"
	for _, tc := range []struct {
		email, password, record string
		want                    error
	}{
		{"ok@lab.th", "right-password", "1 password", nil},
		{"ok@lab.th", "wrong", "1 password wrong_password", ErrInvalidCredentials},
		{"off@lab.th", "right-password", "2 password inactive", ErrInvalidCredentials},
		{"google@lab.th", "right-password", "3 password no_password", ErrInvalidCredentials},
		{"stale@lab.th", "right-password", "4 password temporary_password_expired", ErrTemporaryPasswordExpired},
		{"stale@lab.th", "wrong", "4 password wrong_password", ErrInvalidCredentials},
		{typed, "right-password", "0 password no_password", ErrInvalidCredentials},
	} {
		store.recorded = nil
		sess, err := svc.Login(t.Context(), tc.email, tc.password)
		if !errors.Is(err, tc.want) || (err == nil) != (sess.AccessToken != "") {
			t.Errorf("%s: err = %v, want %v", tc.email, err, tc.want)
		}
		if !slices.Equal(store.recorded, []string{tc.record}) {
			t.Errorf("%s: recorded %q, want %q", tc.email, store.recorded, tc.record)
		}
	}
	if !strings.Contains(logs.String(), "unknown email") || strings.Contains(logs.String(), typed) || strings.Count(logs.String(), "unknown email") != 1 {
		t.Errorf("unknown email log = %s", logs.String())
	}

	// A broken audit write is logged and leaves the answer as it was.
	logs.Reset()
	store.failureErr = errors.New("audit table is gone")
	if _, err := svc.Login(t.Context(), "ok@lab.th", "wrong"); !errors.Is(err, ErrInvalidCredentials) {
		t.Errorf("broken failure write = %v", err)
	}
	if _, err := svc.Login(t.Context(), "stale@lab.th", "right-password"); !errors.Is(err, ErrTemporaryPasswordExpired) {
		t.Errorf("broken failure write = %v", err)
	}
	if !strings.Contains(logs.String(), "audit table is gone") {
		t.Errorf("log = %s", logs.String())
	}

	// A client that hangs up cannot keep its failed attempt out of the log.
	store.failureErr, store.recorded = nil, nil
	gone, cancel := context.WithCancel(t.Context())
	cancel()
	_, _ = svc.Login(gone, "ok@lab.th", "wrong")
	if !slices.Equal(store.recorded, []string{"1 password wrong_password"}) {
		t.Errorf("cancelled request recorded %q", store.recorded)
	}

	// A correct sign-in that cannot be written fails.
	store.signInErr = errors.New("disk full")
	if sess, err := svc.Login(t.Context(), "ok@lab.th", "right-password"); !errors.Is(err, store.signInErr) || errors.Is(err, ErrInvalidCredentials) ||
		!strings.Contains(err.Error(), "start session") || sess.AccessToken != "" {
		t.Errorf("unrecorded sign-in = %v", err)
	}
}

func TestServiceRecordsInactiveGoogleSignIn(t *testing.T) {
	t.Parallel()
	store := newMemStore(User{ID: 2, Email: "off@gmail.com", TokenVersion: 1})
	svc, tm := newTestService(t, store)
	svc.google = stubGoogle{id: GoogleIdentity{Sub: "s", Email: "off@gmail.com", EmailVerified: true}}
	_, _, err := svc.FinishGoogleOAuth(t.Context(), tm.issueOAuthState("state", "/", time.Now()), "state", "code")
	if !errors.Is(err, ErrAccountInactive) || !slices.Equal(store.recorded, []string{"2 google inactive"}) {
		t.Fatalf("err = %v recorded = %q", err, store.recorded)
	}
}

// A session belongs to one device: signing out ends that one, and only a new password or "everywhere" ends the others.
func TestServiceSessionsArePerDevice(t *testing.T) {
	t.Parallel()
	ctx := t.Context()
	hash := testHashPassword(t, "right-password")
	now := time.Date(2026, 12, 25, 9, 0, 0, 0, time.UTC)
	store := newMemStore(
		User{ID: 1, Email: "me@lab.th", PasswordHash: &hash, TokenVersion: 1, IsActive: true},
		User{ID: 2, Email: "other@lab.th", PasswordHash: &hash, TokenVersion: 1, IsActive: true},
	)
	svc, tm := newTestService(t, store)
	svc.now = func() time.Time { return now }
	signIn := func(email string) Session {
		t.Helper()
		sess, err := svc.Login(ctx, email, "right-password")
		if err != nil {
			t.Fatalf("sign in %s: %v", email, err)
		}
		return sess
	}
	check := func(when string, sess Session, open bool) {
		t.Helper()
		if _, _, err := svc.AuthenticateToken(ctx, sess.AccessToken); (err == nil) != open {
			t.Errorf("%s: access token err = %v, want open=%t", when, err, open)
		}
		if _, err := svc.Refresh(ctx, sess.RefreshToken); (err == nil) != open {
			t.Errorf("%s: refresh token err = %v, want open=%t", when, err, open)
		}
	}
	phone, laptop, other := signIn("me@lab.th"), signIn("me@lab.th"), signIn("other@lab.th")
	if err := svc.Logout(ctx, phone.RefreshToken, 0, 0); err != nil {
		t.Fatalf("sign out: %v", err)
	}
	check("the phone after it signed out", phone, false)
	check("the laptop after the phone signed out", laptop, true)

	// A refresh keeps the session and moves its end.
	now = now.Add(3 * 24 * time.Hour)
	renewed, err := svc.Refresh(ctx, laptop.RefreshToken)
	if err != nil {
		t.Fatalf("refresh: %v", err)
	}
	if other, err = svc.Refresh(ctx, other.RefreshToken); err != nil {
		t.Fatalf("refresh of another account: %v", err)
	}
	before, _ := tm.parse(laptop.RefreshToken, claimKindRefresh, now)
	after, _ := tm.parse(renewed.RefreshToken, claimKindRefresh, now)
	if after.SessionID != before.SessionID || !store.sessions[after.SessionID].expiresAt.Equal(now.Add(defaultRefreshTTL)) {
		t.Errorf("refreshed session = %+v (%+v), want session %d until %v", after, store.sessions[after.SessionID], before.SessionID, now.Add(defaultRefreshTTL))
	}

	phone = signIn("me@lab.th")
	fresh, err := svc.ChangePassword(ctx, 1, "right-password", "a-brand-new-passphrase")
	if err != nil {
		t.Fatalf("change password: %v", err)
	}
	check("the phone after a new password", phone, false)
	check("the laptop's old tokens after a new password", renewed, false)
	check("the session the change returned", fresh, true)
	if got := store.changes[0].SessionExpiresAt; !got.Equal(now.Add(defaultRefreshTTL)) {
		t.Errorf("session after a new password ends at %v", got)
	}

	// A token names both the session and its owner: one of the two is not enough.
	foreign := tm.issueUserToken(store.users[1], store.lastSession-2, claimKindRefresh, defaultRefreshTTL, now)
	if _, err := svc.Refresh(ctx, tm.issueUserToken(store.users[2], store.lastSession, claimKindRefresh, defaultRefreshTTL, now)); !errors.Is(err, ErrInvalidToken) {
		t.Errorf("a session of someone else = %v", err)
	}
	if err := svc.Logout(ctx, foreign, 0, 0); err != nil {
		t.Errorf("signing out of an ended session = %v", err)
	}
	check("another account", other, true)

	if err := svc.LogoutEverywhere(ctx, 1); err != nil {
		t.Fatalf("sign out everywhere: %v", err)
	}
	check("after signing out everywhere", fresh, false)
	check("another account after signing out everywhere", other, true)
}

// Signing out ends the session first: the row is written only for a session that really ended, and losing it changes nothing.
// It is not parallel: it captures the default logger.
func TestServiceRecordsSignOut(t *testing.T) {
	var logs strings.Builder
	old := slog.Default()
	slog.SetDefault(slog.New(slog.NewJSONHandler(&logs, nil)))
	t.Cleanup(func() { slog.SetDefault(old) })

	store := newMemStore(User{ID: 1, TokenVersion: 1, IsActive: true})
	svc, _ := newTestService(t, store)
	open := func() int64 { return store.openSession(1, time.Now().Add(time.Hour)) }
	first := open()
	for range 2 {
		if err := svc.Logout(t.Context(), "", 1, first); err != nil {
			t.Fatalf("logout: %v", err)
		}
	}
	if !slices.Equal(store.recorded, []string{"1 sign_out everywhere=false"}) || logs.Len() != 0 {
		t.Fatalf("recorded %q logs %s", store.recorded, logs.String())
	}

	// A client that hangs up after the session ended still gets its row.
	gone, cancel := context.WithCancel(t.Context())
	cancel()
	store.recorded = nil
	if err := svc.Logout(gone, "", 1, open()); err != nil || !slices.Equal(store.recorded, []string{"1 sign_out everywhere=false"}) {
		t.Fatalf("cancelled: err=%v recorded=%q", err, store.recorded)
	}
	store.recorded = nil
	if err := svc.LogoutEverywhere(gone, 1); err != nil || !slices.Equal(store.recorded, []string{"1 sign_out everywhere=true"}) {
		t.Fatalf("everywhere: err=%v recorded=%q", err, store.recorded)
	}

	store.signOutErr = errors.New("audit table is gone")
	if err := svc.Logout(t.Context(), "", 1, open()); err != nil || len(store.sessions) != 0 {
		t.Fatalf("broken write: err=%v sessions=%v", err, store.sessions)
	}
	if !strings.Contains(logs.String(), "audit table is gone") {
		t.Errorf("log = %s", logs.String())
	}

	// Without the database nothing ended, and nothing is recorded.
	store.recorded, store.logoutErr = nil, errors.New("db down")
	if err := svc.LogoutEverywhere(t.Context(), 1); !errors.Is(err, store.logoutErr) || store.recorded != nil {
		t.Errorf("db down: err=%v recorded=%q", err, store.recorded)
	}
	// A guest has no session to end, so signing out needs no database.
	if err := svc.Logout(t.Context(), "", 0, 0); err != nil || store.recorded != nil {
		t.Errorf("guest: err=%v recorded=%q", err, store.recorded)
	}
}
