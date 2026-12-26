package export

import (
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"strings"
	"unicode/utf8"

	"github.com/agriscan-pro/agriscan/backend/internal/platform"
	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
	"github.com/agriscan-pro/agriscan/backend/internal/samples"
)

// Handler is the HTTP controller layer for GET /api/v1/samples/export,
// delegating export orchestration to Service.
type Handler struct {
	svc *Service
}

// NewHandler constructs an export HTTP Handler backed solely by Service.
func NewHandler(svc *Service) *Handler {
	return &Handler{svc: svc}
}

// Register wires GET /api/v1/samples/export onto mux behind NoStore, rate limiting, and RBAC.
func (h *Handler) Register(mux *http.ServeMux, exportLimiter *platform.IPRateLimiter) {
	mux.Handle(
		"GET /api/v1/samples/export",
		platform.NoStore(exportLimiter.Wrap(rbac.Require(rbac.ActionSampleExportRecords)(http.HandlerFunc(h.export)))),
	)
}

func (h *Handler) export(w http.ResponseWriter, r *http.Request) {
	sf, _ := rbac.ScopeFilterFromContext(r.Context())

	format, filter, err := parseRequest(r, sf)
	if err != nil {
		platform.WriteProblem(w, r, http.StatusBadRequest, "VALIDATION_ERROR", err.Error())
		return
	}

	started := false
	err = h.svc.Export(r.Context(), format, filter, func(filename, contentType string) io.Writer {
		started = true
		w.Header().Set("Content-Type", contentType)
		w.Header().Set("Content-Disposition", `attachment; filename="`+filename+`"`)
		w.WriteHeader(http.StatusOK)
		return w
	})
	if err == nil {
		return
	}
	if started {
		reqID := platform.RequestIDFromContext(r.Context())
		if errors.Is(err, ErrAuditLog) {
			slog.ErrorContext(r.Context(), "export audit log failed", "request_id", reqID, "error", err)
			return
		}
		slog.ErrorContext(r.Context(), "export stream aborted", "request_id", reqID, "error", err)
		panic(http.ErrAbortHandler)
	}

	switch {
	case errors.Is(err, ErrValidation), errors.Is(err, samples.ErrValidation):
		platform.WriteProblem(w, r, http.StatusBadRequest, "VALIDATION_ERROR", err.Error())
	case errors.Is(err, ErrScopeForbidden):
		platform.WriteProblem(w, r, http.StatusForbidden, "SCOPE_FORBIDDEN", "one or more requested samples are outside your data scope")
	case errors.Is(err, ErrNoRecordsToExport):
		platform.WriteProblem(w, r, http.StatusNotFound, "NO_RECORDS_TO_EXPORT", "no records match the export criteria")
	case errors.Is(err, ErrTooManyExports):
		w.Header().Set("Retry-After", "1")
		platform.WriteProblem(w, r, http.StatusTooManyRequests, "RATE_LIMIT_EXCEEDED", "too many concurrent exports; retry shortly")
	default:
		slog.ErrorContext(r.Context(), "export failed", "request_id", platform.RequestIDFromContext(r.Context()), "error", err)
		platform.WriteProblem(w, r, http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE", "failed to export samples")
	}
}

func parseRequest(r *http.Request, sf rbac.ScopeFilter) (Format, Filter, error) {
	q, err := url.ParseQuery(r.URL.RawQuery)
	if err != nil {
		return "", Filter{}, err
	}
	qf, err := samples.ParseQueryFilter(q, sf)
	if err != nil {
		return "", Filter{}, err
	}
	ids, err := parseExportIDs(q)
	if err != nil {
		return "", Filter{}, err
	}
	return Format(strings.ToLower(strings.TrimSpace(q.Get("format")))), Filter{QueryFilter: qf, SampleIDs: ids}, nil
}

func parseExportIDs(q url.Values) ([]string, error) {
	if ids, selected := q["sample_id"]; selected {
		if q.Has("sample_ids") {
			return nil, errors.New("use only one of sample_id or sample_ids")
		}
		for _, id := range ids {
			if strings.TrimSpace(id) == "" || !validIDText(id) {
				return nil, errors.New("sample_id must be non-blank UTF-8 text without NUL")
			}
		}
		return ids, nil
	}

	var ids []string
	for _, raw := range q["sample_ids"] {
		for id := range strings.SplitSeq(raw, ",") {
			if !validIDText(id) {
				return nil, errors.New("sample_ids must be UTF-8 text without NUL")
			}
			ids = append(ids, id)
		}
	}
	return ids, nil
}

// validIDText reports whether PostgreSQL can take id as text.
func validIDText(id string) bool {
	return utf8.ValidString(id) && !strings.ContainsRune(id, 0)
}
