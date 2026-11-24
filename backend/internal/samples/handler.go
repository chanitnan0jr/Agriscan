package samples

import (
	"errors"
	"net/http"
	"strconv"
	"strings"

	"github.com/agriscan-pro/agriscan/backend/internal/platform"
	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
)

// Handler is the HTTP controller layer for /api/v1/samples endpoints, delegating business logic to Service.
type Handler struct {
	svc *Service
}

// NewHandler constructs a samples HTTP Handler backed by svc.
func NewHandler(svc *Service) *Handler {
	return &Handler{svc: svc}
}

// Register wires GET /api/v1/samples and GET /api/v1/samples/{sample_id} onto mux.
func (h *Handler) Register(mux *http.ServeMux) {
	mux.Handle("GET /api/v1/samples", platform.NoStore(rbac.Require(rbac.ActionSampleViewList)(http.HandlerFunc(h.list))))
	mux.Handle("GET /api/v1/samples/{sample_id}", platform.NoStore(rbac.Require(rbac.ActionSampleViewList)(http.HandlerFunc(h.getDetail))))
}

func (h *Handler) list(w http.ResponseWriter, r *http.Request) {
	sf, _ := rbac.ScopeFilterFromContext(r.Context())

	filter, err := parseListFilter(r, sf)
	if err != nil {
		platform.WriteProblem(w, r, http.StatusBadRequest, "VALIDATION_ERROR", err.Error())
		return
	}

	res, err := h.svc.List(r.Context(), filter)
	if err != nil {
		if errors.Is(err, ErrValidation) {
			platform.WriteProblem(w, r, http.StatusBadRequest, "VALIDATION_ERROR", err.Error())
			return
		}
		platform.WriteProblem(w, r, http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE", "failed to load samples")
		return
	}
	platform.WriteJSON(w, http.StatusOK, res)
}

func (h *Handler) getDetail(w http.ResponseWriter, r *http.Request) {
	sf, _ := rbac.ScopeFilterFromContext(r.Context())

	detail, err := h.svc.GetBySampleID(r.Context(), sf, r.PathValue("sample_id"))
	if err != nil {
		switch {
		case errors.Is(err, ErrValidation):
			platform.WriteProblem(w, r, http.StatusBadRequest, "VALIDATION_ERROR", err.Error())
		case errors.Is(err, ErrScopeForbidden):
			platform.WriteProblem(w, r, http.StatusForbidden, "SCOPE_FORBIDDEN", "sample is outside your data scope")
		case errors.Is(err, ErrNotFound):
			platform.WriteProblem(w, r, http.StatusNotFound, "RESOURCE_NOT_FOUND", "sample not found")
		default:
			platform.WriteProblem(w, r, http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE", "failed to load sample")
		}
		return
	}
	platform.WriteJSON(w, http.StatusOK, detail)
}

func parseListFilter(r *http.Request, sf rbac.ScopeFilter) (ListFilter, error) {
	q := r.URL.Query()
	qf, err := ParseQueryFilter(q, sf)
	if err != nil {
		return ListFilter{}, err
	}
	f := ListFilter{QueryFilter: qf}

	for _, p := range []struct {
		key string
		dst *int
	}{{"page", &f.Page}, {"page_size", &f.PageSize}} {
		if raw := strings.TrimSpace(q.Get(p.key)); raw != "" {
			v, err := strconv.Atoi(raw)
			if err != nil || v < 1 {
				return ListFilter{}, errors.New(p.key + " must be a positive integer")
			}
			*p.dst = v
		}
	}
	return f, nil
}
