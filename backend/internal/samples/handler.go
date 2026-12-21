package samples

import (
	"encoding/json"
	"errors"
	"io"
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

// maxWriteBodyBytes caps JSON bodies of single-sample create and edit requests.
const maxWriteBodyBytes = 64 << 10

// Register mounts sample listing, filter options, both detail URL formats, and single-sample writes.
func (h *Handler) Register(mux *http.ServeMux) {
	requireView := rbac.Require(rbac.ActionSampleViewList)
	mux.Handle("POST /api/v1/samples", platform.NoStore(rbac.Require(rbac.ActionSampleCreate)(http.HandlerFunc(h.create))))
	mux.Handle("PATCH /api/v1/samples/{sample_id}", platform.NoStore(rbac.Require(rbac.ActionSampleEdit)(http.HandlerFunc(h.update))))
	mux.Handle("POST /api/v1/samples/{sample_id}/process-steps", platform.NoStore(rbac.Require(rbac.ActionSampleAdvanceProcess)(http.HandlerFunc(h.advanceProcess))))
	mux.Handle("DELETE /api/v1/samples/{sample_id}", platform.NoStore(rbac.Require(rbac.ActionSampleDelete)(http.HandlerFunc(h.delete))))
	mux.Handle("GET /api/v1/samples", platform.NoStore(requireView(http.HandlerFunc(h.list))))
	mux.Handle("GET /api/v1/samples/{sample_id}", platform.NoStore(requireView(http.HandlerFunc(h.getDetailByPath))))
	mux.Handle("GET /api/v1/sample-details", platform.NoStore(requireView(http.HandlerFunc(h.getDetailByQuery))))
	mux.Handle("GET /api/v1/sample-filter-options", platform.NoStore(requireView(http.HandlerFunc(h.listFilterOptions))))
}

func (h *Handler) listFilterOptions(w http.ResponseWriter, r *http.Request) {
	scope, _ := rbac.ScopeFilterFromContext(r.Context())
	options, err := h.svc.ListFilterOptions(r.Context(), scope)
	switch {
	case errors.Is(err, ErrScopeForbidden):
		platform.WriteProblem(w, r, http.StatusForbidden, "SCOPE_FORBIDDEN", "sample locations are outside your data scope")
	case err != nil:
		platform.WriteProblem(w, r, http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE", "failed to load sample filter options")
	default:
		platform.WriteJSON(w, http.StatusOK, options)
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

func (h *Handler) create(w http.ResponseWriter, r *http.Request) {
	var req CreateRequest
	if !decodeBody(w, r, &req) {
		return
	}
	sf, _ := rbac.ScopeFilterFromContext(r.Context())
	detail, err := h.svc.Create(r.Context(), sf, req)
	if err != nil {
		writeMutationProblem(w, r, err)
		return
	}
	w.Header().Set("Location", "/api/v1/sample-details?sample_id="+url.QueryEscape(detail.SampleID))
	platform.WriteJSON(w, http.StatusCreated, detail)
}

func (h *Handler) update(w http.ResponseWriter, r *http.Request) {
	var req PatchRequest
	if !decodeBody(w, r, &req) {
		return
	}
	sf, _ := rbac.ScopeFilterFromContext(r.Context())
	detail, err := h.svc.Update(r.Context(), sf, r.PathValue("sample_id"), req)
	if err != nil {
		writeMutationProblem(w, r, err)
		return
	}
	platform.WriteJSON(w, http.StatusOK, detail)
}

func (h *Handler) advanceProcess(w http.ResponseWriter, r *http.Request) {
	var req ProcessStepRequest
	if !decodeBody(w, r, &req) {
		return
	}
	sf, _ := rbac.ScopeFilterFromContext(r.Context())
	detail, err := h.svc.AdvanceProcess(r.Context(), sf, r.PathValue("sample_id"), req)
	if err != nil {
		writeMutationProblem(w, r, err)
		return
	}
	platform.WriteJSON(w, http.StatusOK, detail)
}

func (h *Handler) delete(w http.ResponseWriter, r *http.Request) {
	sf, _ := rbac.ScopeFilterFromContext(r.Context())
	if err := h.svc.Delete(r.Context(), sf, r.PathValue("sample_id")); err != nil {
		writeMutationProblem(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// decodeBody strictly decodes one JSON object into dst, answering 400 VALIDATION_ERROR on any failure.
func decodeBody(w http.ResponseWriter, r *http.Request, dst any) bool {
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxWriteBodyBytes))
	dec.DisallowUnknownFields()
	if err := dec.Decode(dst); err != nil {
		platform.WriteProblem(w, r, http.StatusBadRequest, "VALIDATION_ERROR", "request body must be a valid JSON object with known fields: "+err.Error())
		return false
	}
	if _, err := dec.Token(); !errors.Is(err, io.EOF) {
		platform.WriteProblem(w, r, http.StatusBadRequest, "VALIDATION_ERROR", "request body must contain exactly one JSON object")
		return false
	}
	return true
}

func writeMutationProblem(w http.ResponseWriter, r *http.Request, err error) {
	if invalid, ok := errors.AsType[*InvalidError](err); ok {
		fields := make([]platform.FieldError, len(invalid.Issues))
		for i, is := range invalid.Issues {
			fields[i] = platform.FieldError{Field: is.Field, Code: is.Code, Message: is.Message}
		}
		platform.WriteFieldProblem(w, r, http.StatusUnprocessableEntity, "SAMPLE_INVALID", invalid.Error(), fields)
		return
	}
	switch {
	case errors.Is(err, ErrValidation), errors.Is(err, ErrVersionRequired):
		platform.WriteProblem(w, r, http.StatusBadRequest, "VALIDATION_ERROR", err.Error())
	case errors.Is(err, ErrScopeForbidden):
		platform.WriteProblem(w, r, http.StatusForbidden, "SCOPE_FORBIDDEN", "sample is outside your data scope")
	case errors.Is(err, ErrNotFound):
		platform.WriteProblem(w, r, http.StatusNotFound, "RESOURCE_NOT_FOUND", "sample not found")
	case errors.Is(err, ErrDuplicateSampleID):
		platform.WriteProblem(w, r, http.StatusConflict, "DUPLICATE_SAMPLE_ID", "sample_id already exists")
	case errors.Is(err, ErrVersionConflict):
		platform.WriteProblem(w, r, http.StatusConflict, "VERSION_CONFLICT", "sample was modified since you loaded it; reload and retry")
	case errors.Is(err, ErrProcessOutOfOrder):
		platform.WriteProblem(w, r, http.StatusConflict, "PROCESS_STEP_OUT_OF_ORDER", "only the next process step can be approved; reload to see the current step")
	case errors.Is(err, ErrProcessComplete):
		platform.WriteProblem(w, r, http.StatusConflict, "PROCESS_COMPLETE", "all process steps are already completed")
	default:
		platform.WriteProblem(w, r, http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE", "failed to save sample")
	}
}
