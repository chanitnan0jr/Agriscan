package audit

import (
	"cmp"
	"errors"
	"net/http"
	"net/url"
	"strconv"
	"strings"

	"github.com/agriscan-pro/agriscan/backend/internal/platform"
	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
)

// Handler is the HTTP controller of GET /api/v1/audit-logs.
type Handler struct {
	svc *Service
}

// NewHandler constructs an audit HTTP Handler backed by svc.
func NewHandler(svc *Service) *Handler {
	return &Handler{svc: svc}
}

// Register mounts the administrator-only activity log.
func (h *Handler) Register(mux *http.ServeMux) {
	mux.Handle("GET /api/v1/audit-logs", platform.NoStore(rbac.Require(rbac.ActionAuditView)(http.HandlerFunc(h.list))))
}

func (h *Handler) list(w http.ResponseWriter, r *http.Request) {
	f, err := parseFilter(r.URL.Query())
	var page Page
	if err == nil {
		page, err = h.svc.List(r.Context(), f)
	}
	switch {
	case errors.Is(err, ErrValidation):
		platform.WriteProblem(w, r, http.StatusBadRequest, "VALIDATION_ERROR", err.Error())
	case err != nil:
		platform.WriteProblem(w, r, http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE", "failed to load the activity log")
	default:
		platform.WriteJSON(w, http.StatusOK, page)
	}
}

func parseFilter(q url.Values) (Filter, error) {
	get := func(key string) string { return strings.TrimSpace(q.Get(key)) }
	f := Filter{ResourceType: get("resource_type"), ResourceID: get("resource_id"), DateFrom: get("date_from"), DateTo: get("date_to")}
	for _, g := range q["group"] {
		if g = strings.TrimSpace(g); g != "" {
			f.Groups = append(f.Groups, g)
		}
	}
	userID, userErr := parseID(get("user_id"), "user_id")
	before, beforeErr := parseID(get("before"), "before")
	limit, limitErr := platform.ParsePositiveInt(get("limit"), "limit")
	if err := cmp.Or(userErr, beforeErr, limitErr); err != nil {
		return Filter{}, invalid("%w", err)
	}
	f.UserID, f.Before, f.Limit = userID, before, limit
	return f, nil
}

// parseID reads an optional row id: 0 when blank.
func parseID(raw, key string) (int64, error) {
	if raw == "" {
		return 0, nil
	}
	id, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || id < 1 {
		return 0, errors.New(key + " must be a positive integer")
	}
	return id, nil
}
