package users

import (
	"cmp"
	"errors"
	"fmt"
	"net/http"
	"strconv"

	"github.com/agriscan-pro/agriscan/backend/internal/auth"
	"github.com/agriscan-pro/agriscan/backend/internal/platform"
	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
)

// maxWriteBodyBytes caps JSON bodies of account writes.
const maxWriteBodyBytes = 16 << 10

// Handler is the HTTP controller layer for /api/v1/users endpoints, delegating business logic to Service.
type Handler struct {
	svc *Service
}

// NewHandler constructs a users HTTP Handler backed by svc.
func NewHandler(svc *Service) *Handler {
	return &Handler{svc: svc}
}

// Register mounts the administrator-only account management routes.
func (h *Handler) Register(mux *http.ServeMux) {
	guard := func(fn http.HandlerFunc) http.Handler {
		return platform.NoStore(rbac.Require(rbac.ActionUserManage)(fn))
	}
	mux.Handle("GET /api/v1/users", guard(h.list))
	mux.Handle("POST /api/v1/users", guard(h.create))
	mux.Handle("GET /api/v1/users/{id}", guard(h.get))
	mux.Handle("PATCH /api/v1/users/{id}", guard(h.update))
	mux.Handle("POST /api/v1/users/{id}/reset-password", guard(h.resetPassword))
	mux.Handle("DELETE /api/v1/users/{id}", guard(h.delete))
}

func (h *Handler) list(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	page, pageErr := platform.ParsePositiveInt(q.Get("page"), "page")
	pageSize, sizeErr := platform.ParsePositiveInt(q.Get("page_size"), "page_size")
	if err := cmp.Or(pageErr, sizeErr); err != nil {
		writeProblem(w, r, fmt.Errorf("%w: %w", ErrValidation, err))
		return
	}
	res, err := h.svc.List(r.Context(), ListFilter{
		Search: q.Get("search"), Role: q.Get("role"), Status: q.Get("status"), Page: page, PageSize: pageSize,
	})
	if err != nil {
		writeProblem(w, r, err)
		return
	}
	platform.WriteJSON(w, http.StatusOK, res)
}

func (h *Handler) get(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(w, r)
	if !ok {
		return
	}
	u, err := h.svc.Get(r.Context(), id)
	writeUser(w, r, u, err)
}

func (h *Handler) create(w http.ResponseWriter, r *http.Request) {
	var req CreateRequest
	if !platform.DecodeJSONBody(w, r, &req, maxWriteBodyBytes) {
		return
	}
	sf, _ := rbac.ScopeFilterFromContext(r.Context())
	issued, err := h.svc.Create(r.Context(), sf.ActorID, req)
	if err != nil {
		writeProblem(w, r, err)
		return
	}
	platform.WriteJSON(w, http.StatusCreated, issued)
}

func (h *Handler) update(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(w, r)
	if !ok {
		return
	}
	var req PatchRequest
	if !platform.DecodeJSONBody(w, r, &req, maxWriteBodyBytes) {
		return
	}
	sf, _ := rbac.ScopeFilterFromContext(r.Context())
	u, err := h.svc.Update(r.Context(), sf.ActorID, id, req)
	writeUser(w, r, u, err)
}

// UserResponse wraps one account.
type UserResponse struct {
	User User `json:"user"`
}

// writeUser answers { user } or the problem for err.
func writeUser(w http.ResponseWriter, r *http.Request, u User, err error) {
	if err != nil {
		writeProblem(w, r, err)
		return
	}
	platform.WriteJSON(w, http.StatusOK, UserResponse{User: u})
}

func (h *Handler) resetPassword(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(w, r)
	if !ok {
		return
	}
	sf, _ := rbac.ScopeFilterFromContext(r.Context())
	issued, err := h.svc.ResetPassword(r.Context(), sf.ActorID, id)
	if err != nil {
		writeProblem(w, r, err)
		return
	}
	platform.WriteJSON(w, http.StatusOK, issued)
}

func (h *Handler) delete(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(w, r)
	if !ok {
		return
	}
	sf, _ := rbac.ScopeFilterFromContext(r.Context())
	if err := h.svc.Delete(r.Context(), sf.ActorID, id); err != nil {
		writeProblem(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func pathID(w http.ResponseWriter, r *http.Request) (int64, bool) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id < 1 {
		platform.WriteProblem(w, r, http.StatusBadRequest, "VALIDATION_ERROR", "id must be a positive integer")
		return 0, false
	}
	return id, true
}

func writeProblem(w http.ResponseWriter, r *http.Request, err error) {
	if invalid, ok := errors.AsType[*auth.InvalidError](err); ok {
		platform.WriteFieldProblem(w, r, http.StatusUnprocessableEntity, invalid.Code, invalid.Error(), invalid.FieldErrors())
		return
	}
	switch {
	case errors.Is(err, ErrValidation), errors.Is(err, ErrVersionRequired):
		platform.WriteProblem(w, r, http.StatusBadRequest, "VALIDATION_ERROR", err.Error())
	case errors.Is(err, ErrActorRevoked):
		platform.WriteProblem(w, r, http.StatusUnauthorized, "INVALID_TOKEN", "your session no longer allows this; sign in again")
	case errors.Is(err, ErrNotFound):
		platform.WriteProblem(w, r, http.StatusNotFound, "USER_NOT_FOUND", "user not found")
	case errors.Is(err, ErrVersionConflict):
		platform.WriteProblem(w, r, http.StatusConflict, "VERSION_CONFLICT", "user was modified since you loaded it; reload and retry")
	case errors.Is(err, ErrSelfChange):
		platform.WriteProblem(w, r, http.StatusConflict, "SELF_CHANGE_FORBIDDEN", "you cannot change your own role, email, active state or password here, or delete yourself")
	case errors.Is(err, ErrUserHasActivity):
		platform.WriteProblem(w, r, http.StatusConflict, "USER_HAS_ACTIVITY", "this account has activity and cannot be deleted; deactivate it instead")
	default:
		platform.WriteProblem(w, r, http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE", "failed to process the request")
	}
}
