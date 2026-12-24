package ingestion

import (
	"bufio"
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"mime/multipart"
	"net/http"
	"strings"

	"github.com/agriscan-pro/agriscan/backend/internal/platform"
	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
)

// Handler is the HTTP controller layer for /api/v1/import-templates and /api/v1/imports*.
type Handler struct {
	svc          *Service
	maxBodyBytes int64
}

// NewHandler constructs an ingestion HTTP Handler backed by svc.
func NewHandler(svc *Service) *Handler {
	return &Handler{
		svc:          svc,
		maxBodyBytes: svc.MaxFileBytes() + (2 << 20),
	}
}

// Register wires the template, preview and commit routes onto mux.
func (h *Handler) Register(mux *http.ServeMux, importLimiter *platform.IPRateLimiter) {
	mux.Handle("GET /api/v1/import-templates", platform.NoStore(http.HandlerFunc(h.DownloadTemplate)))
	mux.Handle("POST /api/v1/import-templates", platform.NoStore(importLimiter.Wrap(http.HandlerFunc(h.downloadPrefilledTemplate))))
	mux.Handle("POST /api/v1/imports/preview", platform.NoStore(importLimiter.Wrap(http.HandlerFunc(h.Preview))))
	mux.Handle("POST /api/v1/imports", platform.NoStore(importLimiter.Wrap(http.HandlerFunc(h.Commit))))
}

// DownloadTemplate handles GET /api/v1/import-templates.
func (h *Handler) DownloadTemplate(w http.ResponseWriter, r *http.Request) {
	actor, authenticated := rbac.IdentityFromContext(r.Context())
	q := r.URL.Query()
	mode := Mode(strings.TrimSpace(q.Get("mode")))
	format := TemplateFormat(strings.TrimSpace(q.Get("format")))
	if mode == ModeUpdate && format == "columns" {
		columns, err := h.svc.UpdateTemplateColumns(actor, authenticated)
		if err != nil {
			writeIngestionError(w, r, err)
			return
		}
		platform.WriteJSON(w, http.StatusOK, map[string][]string{"columns": columns})
		return
	}

	var buf bytes.Buffer
	filename, contentType, err := h.svc.BuildTemplate(actor, authenticated, mode, format, &buf)
	if err != nil {
		writeIngestionError(w, r, err)
		return
	}
	writeTemplateDownload(w, &buf, filename, contentType)
}

// PrefillRequest is the body of POST /api/v1/import-templates.
type PrefillRequest struct {
	SampleIDs []string `json:"sample_ids"`
	Columns   []string `json:"columns"`
}

func (h *Handler) downloadPrefilledTemplate(w http.ResponseWriter, r *http.Request) {
	actor, authenticated := rbac.IdentityFromContext(r.Context())
	if !authenticated {
		writeIngestionError(w, r, ErrUnauthenticated)
		return
	}
	var req PrefillRequest
	// #nosec G120 -- the request is limited to 64 KiB.
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 64<<10))
	dec.DisallowUnknownFields()
	if dec.Decode(&req) != nil || dec.Decode(new(any)) != io.EOF {
		platform.WriteProblem(w, r, http.StatusBadRequest, "VALIDATION_ERROR", "expected sample_ids and columns")
		return
	}
	var buf bytes.Buffer
	if err := h.svc.BuildPrefilledTemplate(r.Context(), actor, true, req.SampleIDs, req.Columns, &buf); err != nil {
		writeIngestionError(w, r, err)
		return
	}
	writeTemplateDownload(w, &buf, "agriscan-update-samples.xlsx", xlsxTemplateContentType)
}

func writeTemplateDownload(w http.ResponseWriter, buf *bytes.Buffer, filename, contentType string) {
	w.Header().Set("Content-Type", contentType)
	w.Header().Set("Content-Disposition", `attachment; filename="`+filename+`"`)
	_, _ = w.Write(buf.Bytes())
}

// Preview handles POST /api/v1/imports/preview.
func (h *Handler) Preview(w http.ResponseWriter, r *http.Request) {
	upload, ok := h.parseMultipartUpload(w, r)
	if !ok {
		return
	}
	defer upload.close()

	resp, err := h.svc.Preview(r.Context(), upload.actor, true, upload.mode, upload.filename, upload.file)
	if err != nil {
		writeIngestionError(w, r, err)
		return
	}
	meta := struct {
		PreviewResponse
		FailedRows []FailedRow `json:"failed_rows,omitempty"`
	}{PreviewResponse: resp}
	writeUploadJSON(w, meta, resp.FailedRows)
}

// Commit handles POST /api/v1/imports.
func (h *Handler) Commit(w http.ResponseWriter, r *http.Request) {
	upload, ok := h.parseMultipartUpload(w, r)
	if !ok {
		return
	}
	defer upload.close()

	var confirmedIDs []string
	if rawIDs := strings.TrimSpace(r.FormValue("confirmed_duplicate_ids")); rawIDs != "" {
		if err := json.Unmarshal([]byte(rawIDs), &confirmedIDs); err != nil {
			platform.WriteProblem(w, r, http.StatusBadRequest, "VALIDATION_ERROR", "confirmed_duplicate_ids must be a JSON string array")
			return
		}
	}

	resp, err := h.svc.Commit(r.Context(), upload.actor, true, CommitRequest{
		Mode:                  upload.mode,
		Filename:              upload.filename,
		File:                  upload.file,
		PreviewToken:          strings.TrimSpace(r.FormValue("preview_token")),
		ConfirmedDuplicateIDs: confirmedIDs,
		DuplicatePolicy:       DuplicatePolicy(strings.TrimSpace(r.FormValue("duplicate_policy"))),
	})
	if err != nil {
		writeIngestionError(w, r, err)
		return
	}
	meta := struct {
		CommitResponse
		FailedRows []FailedRow `json:"failed_rows,omitempty"`
	}{CommitResponse: resp}
	writeUploadJSON(w, meta, resp.FailedRows)
}

func writeUploadJSON(w http.ResponseWriter, meta any, failed []FailedRow) {
	fields, _ := json.Marshal(meta)
	platform.WriteJSON(w, http.StatusOK, platform.JSONStream(func(out io.Writer) error {
		buf := bufio.NewWriter(out)
		enc := json.NewEncoder(buf)
		_, _ = buf.Write(fields[:len(fields)-1])
		_, _ = buf.WriteString(`,"failed_rows":[`)
		for i := range failed {
			if i != 0 {
				_ = buf.WriteByte(',')
			}
			if err := enc.Encode(&failed[i]); err != nil {
				return err
			}
		}
		_, _ = buf.WriteString("]}\n")
		return buf.Flush()
	}))
}

type multipartUpload struct {
	actor    rbac.Identity
	mode     Mode
	filename string
	file     multipart.File
	close    func()
}

func (h *Handler) parseMultipartUpload(w http.ResponseWriter, r *http.Request) (_ multipartUpload, ok bool) {
	actor, authenticated := rbac.IdentityFromContext(r.Context())
	if !authenticated {
		writeIngestionError(w, r, ErrUnauthenticated)
		return multipartUpload{}, false
	}
	release, available := h.svc.tryStartUpload()
	if !available {
		w.Header().Set("Retry-After", "1")
		platform.WriteProblem(w, r, http.StatusTooManyRequests, "RATE_LIMIT_EXCEEDED", "another import is in progress; retry shortly")
		return multipartUpload{}, false
	}
	defer func() {
		if !ok {
			release()
		}
	}()
	r.Body = http.MaxBytesReader(w, r.Body, h.maxBodyBytes)

	// #nosec G120 -- r.Body is explicitly bounded by http.MaxBytesReader above.
	if err := r.ParseMultipartForm(4 << 20); err != nil {
		if _, isMax := errors.AsType[*http.MaxBytesError](err); isMax {
			platform.WriteProblem(w, r, http.StatusRequestEntityTooLarge, "FILE_TOO_LARGE", "uploaded request exceeds size limit")
			return multipartUpload{}, false
		}
		platform.WriteProblem(w, r, http.StatusBadRequest, "VALIDATION_ERROR", "invalid multipart/form-data payload")
		return multipartUpload{}, false
	}

	mode := Mode(strings.TrimSpace(r.FormValue("mode")))
	f, fh, err := r.FormFile("file")
	if err != nil {
		_ = r.MultipartForm.RemoveAll()
		platform.WriteProblem(w, r, http.StatusBadRequest, "VALIDATION_ERROR", "multipart field file is required")
		return multipartUpload{}, false
	}
	return multipartUpload{
		actor:    actor,
		mode:     mode,
		filename: fh.Filename,
		file:     f,
		close: func() {
			_ = f.Close()
			_ = r.MultipartForm.RemoveAll()
			release()
		},
	}, true
}

func writeIngestionError(w http.ResponseWriter, r *http.Request, err error) {
	switch {
	case errors.Is(err, ErrUnauthenticated):
		platform.WriteProblem(w, r, http.StatusUnauthorized, "MISSING_TOKEN", "authentication is required")
	case errors.Is(err, ErrInsufficientPermission):
		platform.WriteProblem(w, r, http.StatusForbidden, "INSUFFICIENT_PERMISSION", "your account does not have permission for this import mode")
	case errors.Is(err, ErrFileTooLarge):
		platform.WriteProblem(w, r, http.StatusRequestEntityTooLarge, "FILE_TOO_LARGE", "uploaded file exceeds maximum allowed size")
	case errors.Is(err, ErrReportTooLarge):
		platform.WriteProblem(w, r, http.StatusRequestEntityTooLarge, "FILE_TOO_LARGE", err.Error())
	case errors.Is(err, ErrPreviewInvalid):
		platform.WriteProblem(w, r, http.StatusUnprocessableEntity, "PREVIEW_INVALID", "preview confirmation is invalid, expired, or does not match file and duplicate set")
	case errors.Is(err, ErrInvalidFileFormat):
		platform.WriteProblem(w, r, http.StatusUnprocessableEntity, "INVALID_FILE_FORMAT", err.Error())
	case errors.Is(err, ErrValidation):
		platform.WriteProblem(w, r, http.StatusBadRequest, "VALIDATION_ERROR", err.Error())
	default:
		platform.WriteProblem(w, r, http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE", "import service unavailable")
	}
}
