package export

import (
	"errors"
	"io"
	"log/slog"
	"net/http"
	"slices"
	"strings"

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
	case errors.Is(err, ErrValidation):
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
	q := r.URL.Query()
	qf, err := samples.ParseQueryFilter(q, sf)
	if err != nil {
		return "", Filter{}, err
	}
	f := Filter{QueryFilter: qf}
	for _, raw := range q["sample_ids"] {
		f.SampleIDs = slices.AppendSeq(f.SampleIDs, strings.SplitSeq(raw, ","))
	}
	return Format(strings.ToLower(strings.TrimSpace(q.Get("format")))), f, nil
}
