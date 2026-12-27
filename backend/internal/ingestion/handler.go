package ingestion

import (
	"bufio"
	"bytes"
	"cmp"
	"encoding/json"
	"errors"
	"io"
	"mime/multipart"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"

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

// Register wires the template, preview and import job routes onto mux.
func (h *Handler) Register(mux *http.ServeMux, importLimiter *platform.IPRateLimiter) {
	// Imports with a mode resolve their actual write scope in the service once the mode is known.
	requireImport := rbac.Require(rbac.ActionSampleImportCreate, rbac.ActionSampleImportResults)
	requireResults := rbac.Require(rbac.ActionSampleImportResults)
	mux.Handle("GET /api/v1/import-templates", platform.NoStore(requireImport(http.HandlerFunc(h.DownloadTemplate))))
	mux.Handle("POST /api/v1/import-templates", platform.NoStore(importLimiter.Wrap(requireResults(http.HandlerFunc(h.downloadPrefilledTemplate)))))
	mux.Handle("POST /api/v1/imports/preview", platform.NoStore(importLimiter.Wrap(requireImport(http.HandlerFunc(h.Preview)))))
	mux.Handle("POST /api/v1/imports", platform.NoStore(importLimiter.Wrap(requireImport(http.HandlerFunc(h.Start)))))
	mux.Handle("GET /api/v1/imports", platform.NoStore(requireResults(http.HandlerFunc(h.Jobs))))
	mux.Handle("GET /api/v1/imports/{id}", platform.NoStore(requireResults(http.HandlerFunc(h.Job))))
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

// Start handles POST /api/v1/imports: it queues the confirmed file and answers before any row is saved.
func (h *Handler) Start(w http.ResponseWriter, r *http.Request) {
	upload, ok := h.parseMultipartUpload(w, r)
	if !ok {
		return
	}
	defer upload.close()

	job, err := h.svc.Start(r.Context(), upload.actor, true, CommitRequest{
		Mode:                  upload.mode,
		Filename:              upload.filename,
		File:                  upload.file,
		PreviewToken:          strings.TrimSpace(r.FormValue("preview_token")),
		ConfirmedDuplicateIDs: r.FormValue("confirmed_duplicate_ids"),
		DuplicatePolicy:       DuplicatePolicy(strings.TrimSpace(r.FormValue("duplicate_policy"))),
	})
	if err != nil {
		writeIngestionError(w, r, err)
		return
	}
	w.Header().Set("Location", "/api/v1/imports/"+strconv.FormatInt(job.ID, 10))
	platform.WriteJSON(w, http.StatusAccepted, job)
}

// Jobs handles GET /api/v1/imports.
func (h *Handler) Jobs(w http.ResponseWriter, r *http.Request) {
	actor, authenticated := rbac.IdentityFromContext(r.Context())
	q := r.URL.Query()
	before, beforeErr := platform.ParsePositiveInt(q.Get("before"), "before")
	limit, limitErr := platform.ParsePositiveInt(q.Get("limit"), "limit")
	if err := cmp.Or(beforeErr, limitErr); err != nil {
		platform.WriteProblem(w, r, http.StatusBadRequest, "VALIDATION_ERROR", err.Error())
		return
	}
	page, err := h.svc.Jobs(r.Context(), actor, authenticated, int64(before), limit)
	if err != nil {
		writeIngestionError(w, r, err)
		return
	}
	platform.WriteJSON(w, http.StatusOK, page)
}

// Job handles GET /api/v1/imports/{id}: how far the job is, and its report once it has ended.
func (h *Handler) Job(w http.ResponseWriter, r *http.Request) {
	actor, authenticated := rbac.IdentityFromContext(r.Context())
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id < 1 {
		platform.WriteProblem(w, r, http.StatusBadRequest, "VALIDATION_ERROR", "id must be a positive integer")
		return
	}
	job, report, err := h.svc.Job(r.Context(), actor, authenticated, id)
	if err != nil {
		writeIngestionError(w, r, err)
		return
	}
	platform.WriteJSON(w, http.StatusOK, platform.JSONStream(func(out io.Writer) error { return writeJobDetail(out, job, report) }))
}

func writeUploadJSON(w http.ResponseWriter, meta any, failed []FailedRow) {
	fields, _ := json.Marshal(meta)
	platform.WriteJSON(w, http.StatusOK, platform.JSONStream(func(out io.Writer) error {
		buf := bufio.NewWriter(out)
		_, _ = buf.Write(fields[:len(fields)-1])
		return writeFailedRows(buf, failed)
	}))
}

// readOnce frees the temporary copy of an upload as soon as it has been read: in production it lies in memory (tmpfs), and the parser keeps its own.
type readOnce struct {
	file multipart.File
	form *multipart.Form
}

func (u *readOnce) Read(p []byte) (int, error) {
	n, err := u.file.Read(p)
	if err != nil {
		u.free()
	}
	return n, err
}

func (u *readOnce) free() {
	_ = u.file.Close()
	_ = u.form.RemoveAll()
}

type multipartUpload struct {
	actor    rbac.Identity
	mode     Mode
	filename string
	file     *readOnce
	close    func()
}

func (h *Handler) parseMultipartUpload(w http.ResponseWriter, r *http.Request) (_ multipartUpload, ok bool) {
	actor, authenticated := rbac.IdentityFromContext(r.Context())
	if !authenticated {
		writeIngestionError(w, r, ErrUnauthenticated)
		return multipartUpload{}, false
	}
	release, available := h.svc.tryStartUpload(actor.UserID)
	if !available {
		writeUploadBusy(w, r)
		return multipartUpload{}, false
	}
	defer func() {
		if !ok {
			release()
		}
	}()
	allowUploadTime(w, h.svc.uploadReadTimeout, h.svc.uploadWriteTimeout)
	body := &watchedBody{ReadCloser: http.MaxBytesReader(w, r.Body, h.maxBodyBytes)}
	r.Body = body

	// #nosec G120 -- r.Body is explicitly bounded by http.MaxBytesReader above.
	if err := r.ParseMultipartForm(4 << 20); err != nil {
		if _, isMax := errors.AsType[*http.MaxBytesError](err); isMax {
			platform.WriteProblem(w, r, http.StatusRequestEntityTooLarge, "FILE_TOO_LARGE", "uploaded request exceeds size limit")
			return multipartUpload{}, false
		}
		if body.timedOut {
			platform.WriteProblem(w, r, http.StatusRequestTimeout, "UPLOAD_TIMEOUT", "uploaded file did not arrive in time")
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
	file := &readOnce{f, r.MultipartForm}
	stopReading, turn := h.svc.waitToRead(r.Context())
	if !turn {
		file.free()
		writeUploadBusy(w, r)
		return multipartUpload{}, false
	}
	return multipartUpload{
		actor:    actor,
		mode:     mode,
		filename: fh.Filename,
		file:     file,
		close: func() {
			file.free()
			stopReading()
			release()
		},
	}, true
}

// allowUploadTime lengthens the connection deadlines for a file that is already admitted.
// A recorder that cannot set them leaves the limits of the server in place.
func allowUploadTime(w http.ResponseWriter, read, write time.Duration) {
	started := time.Now()
	ctl := http.NewResponseController(w)
	_ = ctl.SetReadDeadline(started.Add(read))
	_ = ctl.SetWriteDeadline(started.Add(write))
}

// watchedBody remembers a read timeout that the multipart parser may hide behind a MIME error.
type watchedBody struct {
	io.ReadCloser
	timedOut bool
}

func (b *watchedBody) Read(p []byte) (int, error) {
	n, err := b.ReadCloser.Read(p)
	b.timedOut = b.timedOut || errors.Is(err, os.ErrDeadlineExceeded)
	return n, err
}

func writeUploadBusy(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Retry-After", "1")
	platform.WriteProblem(w, r, http.StatusTooManyRequests, "RATE_LIMIT_EXCEEDED", "another import is in progress; retry shortly")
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
	case errors.Is(err, ErrImportInProgress):
		platform.WriteProblem(w, r, http.StatusConflict, "IMPORT_IN_PROGRESS", "your previous import is still being saved; wait for it to finish")
	case errors.Is(err, ErrJobNotFound):
		platform.WriteProblem(w, r, http.StatusNotFound, "RESOURCE_NOT_FOUND", "import not found")
	case errors.Is(err, ErrPreviewInvalid):
		platform.WriteProblem(w, r, http.StatusUnprocessableEntity, "PREVIEW_INVALID", "preview confirmation is invalid, expired, or does not match file and duplicate set")
	case errors.Is(err, ErrInvalidFileFormat):
		var missing MissingColumnsError
		if errors.As(err, &missing) {
			platform.WriteMissingColumnsProblem(w, r, http.StatusUnprocessableEntity, "INVALID_FILE_FORMAT", err.Error(), missing.Columns)
			return
		}
		platform.WriteProblem(w, r, http.StatusUnprocessableEntity, "INVALID_FILE_FORMAT", err.Error())
	case errors.Is(err, ErrValidation):
		platform.WriteProblem(w, r, http.StatusBadRequest, "VALIDATION_ERROR", err.Error())
	default:
		platform.WriteProblem(w, r, http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE", "import service unavailable")
	}
}
