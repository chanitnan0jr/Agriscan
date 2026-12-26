package auth

import (
	"context"
	"net/http"
	"net/http/httptest"
	"net/url"
	"sync/atomic"
	"testing"
)

func TestGoogleHTTPExchanger(t *testing.T) {
	t.Parallel()

	for _, cfg := range []GoogleOAuthConfig{
		{},
		{ClientID: "c", RedirectURI: "r"},
		{ClientID: "c", ClientSecret: "s"},
		{ClientID: " \n", ClientSecret: "s", RedirectURI: "r"},
		{ClientID: "c", ClientSecret: " \n", RedirectURI: "r"},
		{ClientID: "c", ClientSecret: "s", RedirectURI: " \n"},
	} {
		if g := NewGoogleOAuth(cfg); g != nil {
			t.Fatalf("expected nil exchanger for incomplete config %+v", cfg)
		}
	}

	defaultEx := NewGoogleOAuth(GoogleOAuthConfig{ClientID: "cid", ClientSecret: "sec", RedirectURI: "http://localhost/cb"})
	if defaultEx == nil {
		t.Fatal("expected non-nil exchanger with default endpoints")
	}
	defURL, err := url.Parse(defaultEx.AuthCodeURL("st-def"))
	if err != nil || defURL.Host != "accounts.google.com" || defURL.Query().Get("state") != "st-def" || defURL.Query().Get("client_id") != "cid" {
		t.Fatalf("unexpected default AuthCodeURL: %s (%v)", defURL, err)
	}

	var mode atomic.Value
	mode.Store("ok")
	mockGoogle := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		curMode, _ := mode.Load().(string)
		switch r.URL.Path {
		case "/token":
			if r.Method != http.MethodPost || r.Header.Get("Content-Type") != "application/x-www-form-urlencoded" {
				t.Errorf("unexpected /token request method=%q ct=%q", r.Method, r.Header.Get("Content-Type"))
			}
			_ = r.ParseForm()
			if r.PostForm.Get("code") != "code-xyz" || r.PostForm.Get("client_id") != "cid" ||
				r.PostForm.Get("client_secret") != "csecret" || r.PostForm.Get("redirect_uri") != "http://localhost/cb" ||
				r.PostForm.Get("grant_type") != "authorization_code" {
				t.Errorf("unexpected /token form params: %v", r.PostForm)
			}
			switch curMode {
			case "token500":
				w.WriteHeader(http.StatusInternalServerError)
			case "empty_tok":
				_, _ = w.Write([]byte(`{"access_token":""}`))
			case "bad_tok_json":
				_, _ = w.Write([]byte(`{not-json`))
			default:
				_, _ = w.Write([]byte(`{"access_token":"goog-access-123"}`))
			}
		case "/userinfo":
			if r.Method != http.MethodGet || r.Header.Get("Authorization") != "Bearer goog-access-123" {
				t.Errorf("unexpected /userinfo method=%q auth=%q", r.Method, r.Header.Get("Authorization"))
			}
			switch curMode {
			case "info500":
				w.WriteHeader(http.StatusInternalServerError)
			case "bad_info_json":
				_, _ = w.Write([]byte(`{not-json`))
			default:
				_, _ = w.Write([]byte(`{"sub":"g-100","email":"invited@lab.th","email_verified":true,"hd":"lab.th"}`))
			}
		}
	}))
	defer mockGoogle.Close()

	ex := NewGoogleOAuth(GoogleOAuthConfig{
		ClientID:     " cid\n", // the spaces of a pasted value must not reach Google
		ClientSecret: "\tcsecret ",
		RedirectURI:  " http://localhost/cb\n",
		AuthURL:      mockGoogle.URL + "/auth",
		TokenURL:     mockGoogle.URL + "/token",
		UserInfoURL:  mockGoogle.URL + "/userinfo",
		HTTPClient:   mockGoogle.Client(),
	})

	parsedAuthURL, err := url.Parse(ex.AuthCodeURL("st-1"))
	if err != nil || parsedAuthURL.Path != "/auth" || parsedAuthURL.Query().Get("state") != "st-1" || parsedAuthURL.Query().Get("client_id") != "cid" || parsedAuthURL.Query().Get("redirect_uri") != "http://localhost/cb" {
		t.Fatalf("AuthCodeURL mismatch: %s (%v)", parsedAuthURL, err)
	}

	gid, err := ex.ExchangeCode(t.Context(), "code-xyz")
	if err != nil || gid.Sub != "g-100" || gid.Email != "invited@lab.th" || !gid.EmailVerified || gid.HostedDomain != "lab.th" {
		t.Fatalf("ExchangeCode = %+v, err = %v", gid, err)
	}

	for _, failMode := range []string{"token500", "empty_tok", "bad_tok_json", "info500", "bad_info_json"} {
		mode.Store(failMode)
		if _, err := ex.ExchangeCode(t.Context(), "code-xyz"); err == nil {
			t.Errorf("expected ExchangeCode failure in mode %q", failMode)
		}
	}

	mode.Store("ok")
	exBadTokenURL := NewGoogleOAuth(GoogleOAuthConfig{ClientID: "cid", ClientSecret: "csecret", RedirectURI: "http://localhost/cb", TokenURL: "://bad"})
	if _, err := exBadTokenURL.ExchangeCode(t.Context(), "code-xyz"); err == nil {
		t.Fatal("expected invalid TokenURL to fail")
	}
	exBadInfoURL := NewGoogleOAuth(GoogleOAuthConfig{ClientID: "cid", ClientSecret: "csecret", RedirectURI: "http://localhost/cb", TokenURL: mockGoogle.URL + "/token", UserInfoURL: "://bad", HTTPClient: mockGoogle.Client()})
	if _, err := exBadInfoURL.ExchangeCode(t.Context(), "code-xyz"); err == nil {
		t.Fatal("expected invalid UserInfoURL to fail")
	}

	cancelCtx, cancel := context.WithCancel(t.Context())
	cancel()
	if _, err := ex.ExchangeCode(cancelCtx, "code-xyz"); err == nil {
		t.Fatal("expected cancelled context to fail Do()")
	}
}
