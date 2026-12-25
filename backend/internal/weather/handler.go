package weather

import (
	"errors"
	"log/slog"
	"net/http"

	"github.com/agriscan-pro/agriscan/backend/internal/platform"
	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
	"github.com/agriscan-pro/agriscan/backend/internal/samples"
)

// Handler is the HTTP transport layer for GET /api/v1/dashboard/weather.
type Handler struct {
	svc *Service
}

// NewHandler constructs a weather HTTP Handler backed solely by Service.
func NewHandler(svc *Service) *Handler {
	return &Handler{svc: svc}
}

// Register mounts GET /api/v1/dashboard/weather behind NoStore, rate limiting, and RBAC.
func (h *Handler) Register(mux *http.ServeMux, limiter *platform.IPRateLimiter) {
	mux.Handle(
		"GET /api/v1/dashboard/weather",
		platform.NoStore(limiter.Wrap(rbac.Require(rbac.ActionDashboardInternal)(http.HandlerFunc(h.getWeather)))),
	)
}

func (h *Handler) getWeather(w http.ResponseWriter, r *http.Request) {
	sf, _ := rbac.ScopeFilterFromContext(r.Context())

	qf, err := samples.ParseQueryFilter(r.URL.Query(), sf)
	if err != nil {
		platform.WriteProblem(w, r, http.StatusBadRequest, "VALIDATION_ERROR", err.Error())
		return
	}

	resp, err := h.svc.GetWeather(r.Context(), qf)
	if err != nil {
		switch {
		case errors.Is(err, samples.ErrValidation):
			platform.WriteProblem(w, r, http.StatusBadRequest, "VALIDATION_ERROR", err.Error())
		case errors.Is(err, samples.ErrScopeForbidden):
			platform.WriteProblem(w, r, http.StatusForbidden, "SCOPE_FORBIDDEN", "insufficient permissions for data scope")
		default:
			slog.ErrorContext(r.Context(), "weather load failed", "request_id", platform.RequestIDFromContext(r.Context()), "error", err)
			platform.WriteProblem(w, r, http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE", "failed to load weather data")
		}
		return
	}

	platform.WriteJSON(w, http.StatusOK, resp)
}
