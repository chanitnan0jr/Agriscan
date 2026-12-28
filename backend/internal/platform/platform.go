// Package platform provides HTTP problem responses (RFC 9457), correlation IDs,
// origin verification, security headers, structured logging, panic recovery,
// IP rate limiting, and HMAC-SHA256 payload signing.
package platform

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"maps"
	"math"
	"net"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"golang.org/x/time/rate"
)

const (
	// ProblemContentType is the RFC 9457 media type mandated by APIContract/README.md.
	ProblemContentType = "application/problem+json"
	// HeaderRequestID propagates correlation IDs across requests and responses.
	HeaderRequestID = "X-Request-ID"
	// HeaderOriginVerify carries the shared secret attached by CloudFront.
	HeaderOriginVerify = "X-Origin-Verify"
)

// Bangkok is the zone calendar days are read in. Thailand has no daylight saving, so no zone database is needed.
var Bangkok = time.FixedZone("Asia/Bangkok", 7*60*60)

// Today is the current day in Thailand as a UTC midnight, matching the local days calendar rules are read in.
func Today(now time.Time) time.Time {
	y, m, d := now.In(Bangkok).Date()
	return time.Date(y, m, d, 0, 0, 0, 0, time.UTC)
}

// ParseCalendarDate parses a calendar date with a year of at least 1 in the given default location.
func ParseCalendarDate(layout, value string, loc *time.Location) (time.Time, error) {
	date, err := time.ParseInLocation(layout, value, loc)
	if err != nil {
		return time.Time{}, err
	}
	if date.Year() < 1 {
		return time.Time{}, errors.New("year must be at least 1")
	}
	return date, nil
}

// Problem represents an RFC 9457 error payload in snake_case.
type Problem struct {
	Type      string `json:"type"`
	Title     string `json:"title"`
	Status    int    `json:"status"`
	Code      string `json:"code"`
	Detail    string `json:"detail"`
	RequestID string `json:"request_id,omitempty"`
	// Errors lists per-field validation problems for 422 responses.
	Errors []FieldError `json:"errors,omitempty"`
	// MissingColumns names the import columns a file lacks, in the words of the file contract.
	MissingColumns []string `json:"missing_columns,omitempty"`
}

// FieldError describes one invalid request field inside a Problem.
type FieldError struct {
	Field   string `json:"field"`
	Code    string `json:"code"`
	Message string `json:"message"`
}

// WriteProblem writes an RFC 9457 application/problem+json response.
func WriteProblem(w http.ResponseWriter, r *http.Request, status int, code, detail string) {
	WriteFieldProblem(w, r, status, code, detail, nil)
}

// WriteFieldProblem writes an RFC 9457 problem that also lists per-field errors.
func WriteFieldProblem(w http.ResponseWriter, r *http.Request, status int, code, detail string, fields []FieldError) {
	w.Header().Set("Content-Type", ProblemContentType)
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(Problem{
		Type:      "about:blank",
		Title:     http.StatusText(status),
		Status:    status,
		Code:      code,
		Detail:    detail,
		RequestID: RequestIDFromContext(r.Context()),
		Errors:    fields,
	})
}

// WriteMissingColumnsProblem writes an RFC 9457 problem that names the import columns a file lacks.
func WriteMissingColumnsProblem(w http.ResponseWriter, r *http.Request, status int, code, detail string, columns []string) {
	w.Header().Set("Content-Type", ProblemContentType)
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(Problem{
		Type:           "about:blank",
		Title:          http.StatusText(status),
		Status:         status,
		Code:           code,
		Detail:         detail,
		RequestID:      RequestIDFromContext(r.Context()),
		MissingColumns: columns,
	})
}

// JSONStream writes an already framed JSON response without buffering the entire value.
type JSONStream func(io.Writer) error

// WriteJSON encodes v as application/json with the given HTTP status code.
func WriteJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	if stream, ok := v.(JSONStream); ok {
		_ = stream(w)
		return
	}
	_ = json.NewEncoder(w).Encode(v)
}

// DecodeJSONBody strictly decodes exactly one JSON object of at most maxBytes into dst.
// Any failure answers 400 VALIDATION_ERROR and returns false.
func DecodeJSONBody(w http.ResponseWriter, r *http.Request, dst any, maxBytes int64) bool {
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxBytes))
	if err != nil {
		WriteProblem(w, r, http.StatusBadRequest, "VALIDATION_ERROR", "request body is too large or could not be read")
		return false
	}
	dec := json.NewDecoder(bytes.NewReader(body))
	dec.DisallowUnknownFields()
	if err := dec.Decode(dst); err != nil {
		WriteProblem(w, r, http.StatusBadRequest, "VALIDATION_ERROR", decodeDetail(body, dst))
		return false
	}
	if _, err := dec.Token(); !errors.Is(err, io.EOF) {
		WriteProblem(w, r, http.StatusBadRequest, "VALIDATION_ERROR", "request body must contain exactly one JSON object")
		return false
	}
	return true
}

// decodeDetail says which member of a refused body does not fit dst, whose content no longer matters.
// The decoder's own error names Go types, and for optional-field wrappers no field at all, so each
// member is tried on its own.
func decodeDetail(body []byte, dst any) string {
	var members map[string]json.RawMessage
	if err := json.Unmarshal(body, &members); err != nil {
		return "request body must be a valid JSON object"
	}
	for _, name := range slices.Sorted(maps.Keys(members)) {
		one, _ := json.Marshal(map[string]json.RawMessage{name: members[name]}) // already parsed once
		if json.Unmarshal(one, dst) != nil {
			return fmt.Sprintf("the value of %q has the wrong type or format", name)
		}
		dec := json.NewDecoder(bytes.NewReader(one))
		dec.DisallowUnknownFields()
		if dec.Decode(dst) != nil {
			return fmt.Sprintf("unknown field %q", name)
		}
	}
	return "request body has a field of the wrong type" // a repeated member hides the bad value
}

type requestIDKey struct{}

// RequestIDFromContext returns the correlation ID from ctx, or empty string if absent.
func RequestIDFromContext(ctx context.Context) string {
	v, _ := ctx.Value(requestIDKey{}).(string)
	return v
}

// RequestID ensures every request has an X-Request-ID header and stores it in context.
func RequestID(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		reqID := strings.TrimSpace(r.Header.Get(HeaderRequestID))
		if reqID == "" || len(reqID) > 128 {
			reqID = rand.Text()
		}
		w.Header().Set(HeaderRequestID, reqID)
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), requestIDKey{}, reqID)))
	})
}

// OriginVerify enforces CloudFront's X-Origin-Verify header when secret is non-empty.
func OriginVerify(secret string) func(http.Handler) http.Handler {
	expected := []byte(secret)
	return func(next http.Handler) http.Handler {
		if len(expected) == 0 {
			return next
		}
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if subtle.ConstantTimeCompare([]byte(r.Header.Get(HeaderOriginVerify)), expected) != 1 {
				WriteProblem(w, r, http.StatusForbidden, "ORIGIN_VERIFY_FAILED", "missing or invalid origin verification header")
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

// StrictURL rejects a malformed query, and text in the path or the query that PostgreSQL cannot take, before routing the
// request.
func StrictURL(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if _, err := url.ParseQuery(r.URL.RawQuery); err != nil {
			WriteProblem(w, r, http.StatusBadRequest, "VALIDATION_ERROR", err.Error())
			return
		}
		query, _ := url.QueryUnescape(r.URL.RawQuery) // every escape was read just now
		for _, text := range []string{r.URL.Path, query} {
			if !utf8.ValidString(text) || strings.ContainsRune(text, 0) {
				WriteProblem(w, r, http.StatusBadRequest, "VALIDATION_ERROR", "the URL must be UTF-8 text without NUL")
				return
			}
		}
		next.ServeHTTP(w, r)
	})
}

// NoStore sets Cache-Control: no-store on responses.
func NoStore(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		next.ServeHTTP(w, r)
	})
}

// SecurityHeaders attaches baseline HTTP hardening headers to every response.
func SecurityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("X-Frame-Options", "DENY")
		h.Set("Referrer-Policy", "no-referrer")
		next.ServeHTTP(w, r)
	})
}

// Recover catches downstream panics and responds with an RFC 9457 500 problem.
func Recover(logger *slog.Logger) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			defer func() {
				rec := recover()
				if rec == nil {
					return
				}
				if err, ok := rec.(error); ok && errors.Is(err, http.ErrAbortHandler) {
					panic(rec)
				}
				if logger != nil {
					logger.Error("http_panic_recovered",
						slog.String("request_id", RequestIDFromContext(r.Context())),
						slog.String("method", r.Method),
						slog.String("path", r.URL.Path),
						slog.Any("panic", rec),
					)
				}
				WriteProblem(w, r, http.StatusInternalServerError, "INTERNAL_ERROR", "an unexpected server error occurred")
			}()
			next.ServeHTTP(w, r)
		})
	}
}

type statusRecorder struct {
	http.ResponseWriter
	status int
}

func (sr *statusRecorder) WriteHeader(code int) {
	sr.status = code
	sr.ResponseWriter.WriteHeader(code)
}

func (sr *statusRecorder) Unwrap() http.ResponseWriter {
	return sr.ResponseWriter
}

// Logger emits structured JSON access logs via slog.
func Logger(logger *slog.Logger) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		if logger == nil {
			return next
		}
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			start := time.Now()
			rec := &statusRecorder{ResponseWriter: w, status: http.StatusOK}
			next.ServeHTTP(rec, r)
			logger.Info("http_request",
				slog.String("request_id", RequestIDFromContext(r.Context())),
				slog.String("method", r.Method),
				slog.String("path", r.URL.Path),
				slog.Int("status", rec.status),
				slog.Duration("duration", time.Since(start)),
			)
		})
	}
}

// IPRateLimiter enforces a per-IP token bucket rate limit.
type IPRateLimiter struct {
	mu               sync.Mutex
	buckets          map[string]*rate.Limiter
	limit            rate.Limit
	burst            int
	trustedProxyHops int
}

// NewIPRateLimiter constructs an IPRateLimiter with rps tokens/sec, burst capacity, and
// trustedProxyHops rightmost X-Forwarded-For hops to trust (0 ignores X-Forwarded-For).
func NewIPRateLimiter(rps float64, burst, trustedProxyHops int) *IPRateLimiter {
	return &IPRateLimiter{
		buckets:          make(map[string]*rate.Limiter),
		limit:            rate.Limit(rps),
		burst:            burst,
		trustedProxyHops: trustedProxyHops,
	}
}

// Wrap rejects requests exceeding the per-IP rate limit with 429 RATE_LIMIT_EXCEEDED.
// If rl is nil, Wrap returns next unchanged.
func (rl *IPRateLimiter) Wrap(next http.Handler) http.Handler {
	return rl.WrapWith(next, http.HandlerFunc(rl.reject))
}

// WrapWith is Wrap for a route that answers a request over the limit in its own way.
func (rl *IPRateLimiter) WrapWith(next, limited http.Handler) http.Handler {
	if rl == nil {
		return next
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !rl.allow(clientIP(r, rl.trustedProxyHops)) {
			limited.ServeHTTP(w, r)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (rl *IPRateLimiter) reject(w http.ResponseWriter, r *http.Request) {
	retryAfter := 1
	if rl.limit > 0 {
		retryAfter = max(1, int(math.Ceil(1/float64(rl.limit))))
	}
	w.Header().Set("Retry-After", strconv.Itoa(retryAfter))
	WriteProblem(w, r, http.StatusTooManyRequests, "RATE_LIMIT_EXCEEDED", "too many requests; please retry shortly")
}

func (rl *IPRateLimiter) allow(ip string) bool {
	rl.mu.Lock()
	defer rl.mu.Unlock()

	if len(rl.buckets) > 4096 {
		clear(rl.buckets) // ponytail: bulk reset at 4096 IPs; swap to LRU if per-IP eviction needed
	}

	lim, ok := rl.buckets[ip]
	if !ok {
		lim = rate.NewLimiter(rl.limit, rl.burst)
		rl.buckets[ip] = lim
	}
	return lim.Allow()
}

func clientIP(r *http.Request, trustedProxyHops int) string {
	// A header sent as several lines means one list: the trusted hops are at the end of the last line.
	if ip := forwardedIP(strings.Join(r.Header.Values("X-Forwarded-For"), ","), trustedProxyHops); ip != "" {
		return ip
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

func forwardedIP(rawHeader string, trustedProxyHops int) string {
	raw := strings.TrimSpace(rawHeader)
	if trustedProxyHops <= 0 || raw == "" {
		return ""
	}
	parts := strings.Split(raw, ",")
	idx := len(parts) - trustedProxyHops
	if idx < 0 {
		return ""
	}
	return strings.TrimSpace(parts[idx])
}

var likeEscaper = strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)

// ContainsPattern returns the ILIKE pattern that finds s literally anywhere; use it with ESCAPE '\'.
func ContainsPattern(s string) string {
	return "%" + likeEscaper.Replace(s) + "%"
}

// ParsePositiveInt reads an optional query value: 0 when blank, an error naming key when it is not a positive integer.
func ParsePositiveInt(raw, key string) (int, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return 0, nil
	}
	v, err := strconv.Atoi(raw)
	if err != nil || v < 1 {
		return 0, errors.New(key + " must be a positive integer")
	}
	return v, nil
}
