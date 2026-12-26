package auth

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

// GoogleIdentity holds the verified subject and email returned by Google OIDC.
type GoogleIdentity struct {
	Sub           string `json:"sub"`
	Email         string `json:"email"`
	EmailVerified bool   `json:"email_verified"`
	HostedDomain  string `json:"hd"`
}

// GoogleExchanger exchanges an OAuth2 authorization code for a verified GoogleIdentity.
type GoogleExchanger interface {
	AuthCodeURL(state string) string
	ExchangeCode(ctx context.Context, code string) (GoogleIdentity, error)
}

// GoogleOAuthConfig holds Google OIDC client credentials and endpoints.
type GoogleOAuthConfig struct {
	ClientID     string
	ClientSecret string
	RedirectURI  string
	AuthURL      string
	TokenURL     string
	UserInfoURL  string
	HTTPClient   *http.Client
}

// NewGoogleOAuth constructs a production GoogleExchanger or returns nil if ClientID, ClientSecret, or RedirectURI is empty.
func NewGoogleOAuth(cfg GoogleOAuthConfig) GoogleExchanger {
	cfg.ClientID, cfg.ClientSecret, cfg.RedirectURI = strings.TrimSpace(cfg.ClientID), strings.TrimSpace(cfg.ClientSecret), strings.TrimSpace(cfg.RedirectURI)
	if cfg.ClientID == "" || cfg.ClientSecret == "" || cfg.RedirectURI == "" {
		return nil
	}
	cfg.AuthURL = cmp.Or(cfg.AuthURL, "https://accounts.google.com/o/oauth2/v2/auth")
	cfg.TokenURL = cmp.Or(cfg.TokenURL, "https://oauth2.googleapis.com/token")
	cfg.UserInfoURL = cmp.Or(cfg.UserInfoURL, "https://openidconnect.googleapis.com/v1/userinfo")
	if cfg.HTTPClient == nil {
		cfg.HTTPClient = &http.Client{Timeout: 8 * time.Second}
	}
	return &googleHTTPExchanger{cfg: cfg}
}

type googleHTTPExchanger struct {
	cfg GoogleOAuthConfig
}

func (g *googleHTTPExchanger) AuthCodeURL(state string) string {
	q := url.Values{
		"client_id":     {g.cfg.ClientID},
		"redirect_uri":  {g.cfg.RedirectURI},
		"response_type": {"code"},
		"scope":         {"openid email profile"},
		"state":         {state},
	}
	return g.cfg.AuthURL + "?" + q.Encode()
}

func (g *googleHTTPExchanger) ExchangeCode(ctx context.Context, code string) (GoogleIdentity, error) {
	form := url.Values{
		"code":          {code},
		"client_id":     {g.cfg.ClientID},
		"client_secret": {g.cfg.ClientSecret},
		"redirect_uri":  {g.cfg.RedirectURI},
		"grant_type":    {"authorization_code"},
	}
	// #nosec G704 -- TokenURL and UserInfoURL are server-configured Google OAuth endpoints.
	tokenReq, err := http.NewRequestWithContext(ctx, http.MethodPost, g.cfg.TokenURL, strings.NewReader(form.Encode()))
	if err != nil {
		return GoogleIdentity{}, fmt.Errorf("build token request: %w", err)
	}
	tokenReq.Header.Set("Content-Type", "application/x-www-form-urlencoded")

	var tokPayload struct {
		AccessToken string `json:"access_token"`
	}
	if err := g.doJSON(tokenReq, &tokPayload); err != nil {
		return GoogleIdentity{}, fmt.Errorf("exchange google token: %w", err)
	}
	if tokPayload.AccessToken == "" {
		return GoogleIdentity{}, errors.New("exchange google token: missing access_token")
	}

	// #nosec G704 -- UserInfoURL is a server-configured Google OIDC endpoint.
	infoReq, err := http.NewRequestWithContext(ctx, http.MethodGet, g.cfg.UserInfoURL, nil)
	if err != nil {
		return GoogleIdentity{}, fmt.Errorf("build userinfo request: %w", err)
	}
	infoReq.Header.Set("Authorization", "Bearer "+tokPayload.AccessToken)

	var gid GoogleIdentity
	if err := g.doJSON(infoReq, &gid); err != nil {
		return GoogleIdentity{}, fmt.Errorf("fetch google userinfo: %w", err)
	}
	return gid, nil
}

func (g *googleHTTPExchanger) doJSON(req *http.Request, dst any) error {
	// #nosec G704 -- URLs come from server-configured Google OAuth settings.
	resp, err := g.cfg.HTTPClient.Do(req)
	if err != nil {
		return err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("google oauth status %d", resp.StatusCode)
	}
	return json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(dst)
}
