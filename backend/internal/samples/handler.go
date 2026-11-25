package samples

import (
	"errors"
	"net/http"
	"net/url"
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

// Register mounts sample listing, filter options, and both detail URL formats.
func (h *Handler) Register(mux *http.ServeMux) {
	requireView := rbac.Require(rbac.ActionSampleViewList)
	mux.Handle("GET /api/v1/samples", platform.NoStore(requireView(http.HandlerFunc(h.list))))
	mux.Handle("GET /api/v1/samples/{sample_id}", platform.NoStore(requireView(http.HandlerFunc(h.getDetailByPath))))
	mux.Handle("GET /api/v1/sample-details", platform.NoStore(requireView(http.HandlerFunc(h.getDetailByQuery))))
	mux.Handle("GET /api/v1/sample-filter-options", platform.NoStore(requireView(http.HandlerFunc(h.listLocations))))
}

func (h *Handler) listLocations(w http.ResponseWriter, r *http.Request) {
	scope, _ := rbac.ScopeFilterFromContext(r.Context())
	locations, err := h.svc.ListLocations(r.Context(), scope)
	switch {
	case errors.Is(err, ErrScopeForbidden):
		platform.WriteProblem(w, r, http.StatusForbidden, "SCOPE_FORBIDDEN", "sample locations are outside your data scope")
	case err != nil:
		platform.WriteProblem(w, r, http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE", "failed to load sample filter options")
	default:
		platform.WriteJSON(w, http.StatusOK, struct {
			Locations []SampleLocation `json:"locations"`
		}{Locations: locations})
	}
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

func (h *Handler) getDetailByPath(w http.ResponseWriter, r *http.Request) {
	h.getDetail(w, r, r.PathValue("sample_id"))
}

func (h *Handler) getDetailByQuery(w http.ResponseWriter, r *http.Request) {
	query, err := url.ParseQuery(r.URL.RawQuery)
	ids := query["sample_id"]
	if err != nil || len(ids) != 1 {
		platform.WriteProblem(w, r, http.StatusBadRequest, "VALIDATION_ERROR", "send one sample_id query parameter")
		return
	}
	h.getDetail(w, r, ids[0])
}

func (h *Handler) getDetail(w http.ResponseWriter, r *http.Request, sampleID string) {
	sf, _ := rbac.ScopeFilterFromContext(r.Context())

	detail, err := h.svc.GetBySampleID(r.Context(), sf, sampleID)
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
	page, err := parsePositiveIntParam(q, "page")
	if err != nil {
		return ListFilter{}, err
	}
	pageSize, err := parsePositiveIntParam(q, "page_size")
	if err != nil {
		return ListFilter{}, err
	}
	return ListFilter{QueryFilter: qf, Page: page, PageSize: pageSize}, nil
}

func parsePositiveIntParam(q url.Values, key string) (int, error) {
	raw := strings.TrimSpace(q.Get(key))
	if raw == "" {
		return 0, nil
	}
	v, err := strconv.Atoi(raw)
	if err != nil || v < 1 {
		return 0, errors.New(key + " must be a positive integer")
	}
	return v, nil
}
