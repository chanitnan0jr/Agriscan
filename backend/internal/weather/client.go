// Package weather provides NASA POWER hourly environmental correlation fetching and DB caching.
package weather

import (
	"cmp"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

const (
	// DefaultEndpoint is the production NASA POWER hourly point API URL.
	DefaultEndpoint = "https://power.larc.nasa.gov/api/temporal/hourly/point"
	defaultTimeout  = 8 * time.Second
	maxResponseSize = 4 << 20 // 4 MiB
)

// Client is the consumer-defined interface for fetching hourly NASA POWER series.
type Client interface {
	FetchHourly(ctx context.Context, lat, lon float64, startYYYYMMDD, endYYYYMMDD string) (HourlyParameters, error)
}

// HTTPClient queries the NASA POWER hourly point endpoint over HTTP.
type HTTPClient struct {
	endpoint   string
	httpClient *http.Client
}

// NewHTTPClient creates a NASA POWER HTTPClient with bounded timeout.
func NewHTTPClient(endpoint string, timeout time.Duration) *HTTPClient {
	if timeout <= 0 {
		timeout = defaultTimeout
	}
	return &HTTPClient{
		endpoint:   cmp.Or(strings.TrimSpace(endpoint), DefaultEndpoint),
		httpClient: &http.Client{Timeout: timeout},
	}
}

// FetchHourly fetches T2M, RH2M, PRECTOTCORR, and TS hourly measurements for [startYYYYMMDD, endYYYYMMDD].
func (c *HTTPClient) FetchHourly(ctx context.Context, lat, lon float64, startYYYYMMDD, endYYYYMMDD string) (HourlyParameters, error) {
	q := url.Values{}
	q.Set("parameters", "T2M,RH2M,PRECTOTCORR,TS")
	q.Set("community", "AG")
	q.Set("latitude", fmt.Sprintf("%.4f", lat))
	q.Set("longitude", fmt.Sprintf("%.4f", lon))
	q.Set("start", startYYYYMMDD)
	q.Set("end", endYYYYMMDD)
	q.Set("format", "JSON")

	// #nosec G704 -- NASA POWER endpoint is operator-configured and not user-controlled.
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.endpoint+"?"+q.Encode(), nil)
	if err != nil {
		return HourlyParameters{}, err
	}

	// #nosec G704 -- NASA POWER endpoint is operator-configured and not user-controlled.
	resp, err := c.httpClient.Do(req)
	if err != nil {
		return HourlyParameters{}, err
	}
	defer func() {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
		_ = resp.Body.Close()
	}()

	if resp.StatusCode != http.StatusOK {
		return HourlyParameters{}, fmt.Errorf("nasa power status %d", resp.StatusCode)
	}

	var env struct {
		Properties struct {
			Parameter HourlyParameters `json:"parameter"`
		} `json:"properties"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, maxResponseSize)).Decode(&env); err != nil {
		return HourlyParameters{}, err
	}
	return env.Properties.Parameter, nil
}
