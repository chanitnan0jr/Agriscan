package weather

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestHTTPClientFetchHourly(t *testing.T) {
	t.Parallel()

	// Default configuration branch.
	defClient := NewHTTPClient("", 0)
	if defClient.endpoint != DefaultEndpoint || defClient.httpClient.Timeout != defaultTimeout {
		t.Fatalf("unexpected defaults: endpoint=%q timeout=%v", defClient.endpoint, defClient.httpClient.Timeout)
	}

	// Invalid endpoint URL triggers NewRequestWithContext error.
	badURLClient := NewHTTPClient("://bad-url", time.Second)
	if _, err := badURLClient.FetchHourly(t.Context(), 15.87, 100.99, "20260301", "20260302"); err == nil {
		t.Fatal("expected URL parse error")
	}

	mode := "ok"
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		if q.Get("community") != "AG" || q.Get("parameters") != "T2M,RH2M,PRECTOTCORR,TS" ||
			q.Get("latitude") != "18.7883" || q.Get("longitude") != "98.9853" ||
			q.Get("start") != "20260301" || q.Get("end") != "20260302" || q.Get("format") != "JSON" {
			t.Errorf("unexpected query params: %v", q)
		}
		switch mode {
		case "502":
			w.WriteHeader(http.StatusBadGateway)
		case "bad-json":
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(`{invalid-json`))
		default:
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(`{"properties":{"parameter":{"T2M":{"2026030101":27.5},"RH2M":{"2026030101":65.0},"PRECTOTCORR":{"2026030101":0.0},"TS":{"2026030101":28.0}}}}`))
		}
	}))
	defer srv.Close()

	client := NewHTTPClient(srv.URL, 2*time.Second)

	got, err := client.FetchHourly(t.Context(), 18.7883, 98.9853, "20260301", "20260302")
	if err != nil || got.T2M["2026030101"] != 27.5 || got.RH2M["2026030101"] != 65.0 {
		t.Fatalf("FetchHourly ok: got=%+v err=%v", got, err)
	}

	mode = "502"
	if _, err := client.FetchHourly(t.Context(), 18.7883, 98.9853, "20260301", "20260302"); err == nil || !strings.Contains(err.Error(), "status 502") {
		t.Fatalf("expected status 502 error, got %v", err)
	}

	mode = "bad-json"
	if _, err := client.FetchHourly(t.Context(), 18.7883, 98.9853, "20260301", "20260302"); err == nil {
		t.Fatal("expected JSON decode error")
	}

	// Closed server triggers transport error.
	srv.Close()
	if _, err := client.FetchHourly(t.Context(), 18.7883, 98.9853, "20260301", "20260302"); err == nil {
		t.Fatal("expected transport error on closed server")
	}
}
