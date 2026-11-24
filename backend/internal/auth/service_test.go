package auth

import (
	"context"
	"errors"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/agriscan-pro/agriscan/backend/internal/platform"
	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
)

type memStore struct {
	users       map[int64]User
	googleUsers map[string]int64
	forceErr    error
	logoutErr   error
}

func newMemStore(users ...User) *memStore {
	m := &memStore{users: make(map[int64]User, len(users)), googleUsers: make(map[string]int64)}
	for _, u := range users {
		m.users[u.ID] = u
	}
	return m
}

func (m *memStore) GetUserByEmail(_ context.Context, email string) (User, error) {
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

func (m *memStore) IncrementTokenVersion(_ context.Context, userID int64, expectedVersion int) error {
	if m.logoutErr != nil {
		return m.logoutErr
	}
	if u, ok := m.users[userID]; ok && u.TokenVersion == expectedVersion {
		u.TokenVersion++
		m.users[userID] = u
	}
	return nil
}

func (m *memStore) ResolveGoogleUser(ctx context.Context, sub, email string, linkByEmail bool) (User, error) {
	if m.forceErr != nil {
		return User{}, m.forceErr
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
		return User{}, ErrAccountNotInvited
	}
	if err != nil {
		return User{}, ErrAccountNotInvited
	}
	if !u.IsActive {
		return User{}, ErrAccountInactive
	}
	m.googleUsers[sub] = u.ID
	return u, nil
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
	svc := NewService(store, tm, gStub)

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
	id, version, err := svc.AuthenticateToken(ctx, sess.AccessToken)
	if err != nil || id.UserID != 1 || id.Email != "a@lab.th" || id.Name != "Researcher A" || id.Role != rbac.RoleResearcher || version != 1 {
		t.Fatalf("AuthenticateToken: %+v version=%d err=%v", id, version, err)
	}
	if _, _, err := svc.AuthenticateToken(ctx, "bad.token"); !errors.Is(err, ErrInvalidToken) {
		t.Fatalf("expected ErrInvalidToken for bad token, got %v", err)
	}
	prof := svc.Profile(id)
	if prof.AccessToken != "" || prof.User.ID != 1 || prof.User.Email != "a@lab.th" || prof.User.Name != "Researcher A" ||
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

	if err := svc.Logout(ctx, "", id.UserID, version); err != nil {
		t.Fatalf("bearer Logout: %v", err)
	}
	if _, err := svc.Refresh(ctx, sess.RefreshToken); !errors.Is(err, ErrInvalidToken) {
		t.Fatalf("expected ErrInvalidToken after bearer logout, got %v", err)
	}
	if _, _, err := svc.AuthenticateToken(ctx, sess.AccessToken); !errors.Is(err, ErrInvalidToken) {
		t.Fatalf("expected access token revoked after logout, got %v", err)
	}

	fresh := svc.newSession(store.users[id.UserID])
	if err := svc.Logout(ctx, sess.RefreshToken, 0, 0); err != nil {
		t.Fatalf("stale-cookie Logout: %v", err)
	}
	if _, _, err := svc.AuthenticateToken(ctx, fresh.AccessToken); err != nil {
		t.Fatalf("expected current session to survive stale-cookie logout, got %v", err)
	}

	// Inactive user rejected even with validly signed token.
	now := time.Now()
	inactTok := tm.issueUserToken(store.users[2], claimKindAccess, defaultAccessTTL, now)
	inactRef := tm.issueUserToken(store.users[2], claimKindRefresh, defaultRefreshTTL, now)
	if _, _, err := svc.AuthenticateToken(ctx, inactTok); !errors.Is(err, ErrInvalidToken) {
		t.Fatalf("expected inactive access token rejected, got %v", err)
	}
	if _, err := svc.Refresh(ctx, inactRef); !errors.Is(err, ErrInvalidToken) {
		t.Fatalf("expected inactive refresh token rejected, got %v", err)
	}

	// Google OAuth service unit tests.
	svcNoGoogle := NewService(store, tm, nil)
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
			svc := NewService(store, tm, stubGoogle{id: tc.identity})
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
