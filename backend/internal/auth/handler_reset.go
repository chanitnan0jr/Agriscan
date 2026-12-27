package auth

import (
	"errors"
	"net/http"
	"strings"

	"github.com/agriscan-pro/agriscan/backend/internal/platform"
)

// PasswordResetStatus is the body of GET /api/v1/auth/password-reset.
type PasswordResetStatus struct {
	Enabled bool `json:"enabled"`
}

// PasswordResetRequest is the body of POST /api/v1/auth/password-reset.
type PasswordResetRequest struct {
	Email string `json:"email"`
}

// PasswordResetConfirmRequest is the body of POST /api/v1/auth/password-reset/confirm.
type PasswordResetConfirmRequest struct {
	Token       string `json:"token"`
	NewPassword string `json:"new_password"`
}

// PasswordResetStatus handles GET /api/v1/auth/password-reset: whether the sign-in dialog may offer a link by email.
func (h *Handler) PasswordResetStatus(w http.ResponseWriter, _ *http.Request) {
	platform.WriteJSON(w, http.StatusOK, PasswordResetStatus{Enabled: h.svc.PasswordResetEnabled()})
}

// RequestPasswordReset handles POST /api/v1/auth/password-reset. The answer is the same for every email address.
func (h *Handler) RequestPasswordReset(w http.ResponseWriter, r *http.Request) {
	var req PasswordResetRequest
	if !requireJSON(w, r) || !platform.DecodeJSONBody(w, r, &req, maxAccountBodyBytes) {
		return
	}
	if strings.TrimSpace(req.Email) == "" {
		platform.WriteProblem(w, r, http.StatusBadRequest, "VALIDATION_ERROR", "email is required")
		return
	}
	if err := h.svc.RequestPasswordReset(r.Context(), req.Email); err != nil {
		platform.WriteProblem(w, r, http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE", "password reset by email is not available right now")
		return
	}
	w.WriteHeader(http.StatusAccepted)
}

// ConfirmPasswordReset handles POST /api/v1/auth/password-reset/confirm. It opens no session: the person signs in with
// the new password.
func (h *Handler) ConfirmPasswordReset(w http.ResponseWriter, r *http.Request) {
	var req PasswordResetConfirmRequest
	if !requireJSON(w, r) || !platform.DecodeJSONBody(w, r, &req, maxAccountBodyBytes) {
		return
	}
	err := h.svc.ResetPassword(r.Context(), req.Token, req.NewPassword)
	if errors.Is(err, ErrResetLinkInvalid) {
		platform.WriteProblem(w, r, http.StatusBadRequest, "RESET_LINK_INVALID", "the link was used, replaced by a newer one, or is too old; ask for a new one")
		return
	}
	if err != nil {
		writeAccountProblem(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
