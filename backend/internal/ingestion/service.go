package ingestion

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"io"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/agriscan-pro/agriscan/backend/internal/platform"
	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
	"github.com/agriscan-pro/agriscan/backend/internal/samples"
)

const (
	// DefaultMaxFileBytes is the 20 MiB upload limit enforced for CSV/XLSX imports.
	DefaultMaxFileBytes       int64 = 20 << 20
	defaultMaxReportCost      int64 = 208 << 20
	previewBatchSize                = 512
	defaultMaxUploads               = 2 // of DefaultMaxFileBytes each, beside what a workbook unpacks into the same /tmp
	defaultReadWait                 = 10 * time.Second
	defaultUploadReadTimeout        = 75 * time.Second
	defaultUploadWriteTimeout       = 90 * time.Second
	defaultPollEvery                = 10 * time.Second
	defaultProgressEvery            = time.Second
	defaultChunkRows                = 50
	maxTemplateIDs                  = 100
	xlsxTemplateContentType         = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
)

var (
	// ErrUnauthenticated indicates a Guest called an authenticated import endpoint.
	ErrUnauthenticated = errors.New("authentication is required")
	// ErrInsufficientPermission indicates the actor lacks permission for the requested import mode.
	ErrInsufficientPermission = errors.New("insufficient permission")
	// ErrReportTooLarge indicates the file could produce more row diagnostics than the service can retain.
	ErrReportTooLarge = errors.New("import has too many row cells to report safely; split the file")
)

// Config configures ingestion limits.
type Config struct {
	MaxFileBytes int64
	// MaxReportCost bounds the estimated memory and JSON cost of row diagnostics.
	MaxReportCost int64
	// MaxConcurrentUploads is how many files may arrive at the same time, one per account (default 2). They wait in /tmp.
	MaxConcurrentUploads int
	// ReadWait is how long a file that has arrived waits for its turn to be read (default 10s).
	ReadWait time.Duration
	// UploadReadTimeout is how long an import file may take to arrive, from the start of the upload (default 75s).
	UploadReadTimeout time.Duration
	// UploadWriteTimeout is how long the upload and its answer may take, from the start of the upload (default 90s).
	UploadWriteTimeout time.Duration
	// PreviewTTL sets how long preview_token confirmations remain valid (default 15m).
	PreviewTTL time.Duration
	// Backup, when set, is told about every import that wrote rows. Nil disables it.
	Backup BackupRequester
	// PollEvery is how often the worker looks for jobs it was not told about, such as one left by another process (default 10s).
	PollEvery time.Duration
	// ProgressEvery is how often a running job records how far it is (default 1s).
	ProgressEvery time.Duration
	// ChunkRows is how many rows a job saves in one transaction (default 50).
	ChunkRows int
}

// BackupRequester schedules a database backup after an import wrote rows.
// Request must not block and must be safe for concurrent use.
type BackupRequester interface {
	Request()
}

// PreviewResponse represents POST /api/v1/imports/preview output.
type PreviewResponse struct {
	TotalRows          int         `json:"total_rows"`
	ValidRows          int         `json:"valid_rows"`
	BlankToxinCells    int         `json:"blank_toxin_cells"`
	DuplicateSampleIDs []string    `json:"duplicate_sample_ids"`
	UnmatchedSampleIDs []string    `json:"unmatched_sample_ids"`
	IgnoredColumns     []string    `json:"ignored_columns"`
	FailedRows         []FailedRow `json:"failed_rows"`
	PreviewToken       string      `json:"preview_token,omitempty"`
}

// CommitRequest is a confirmed file passed from the HTTP handler.
type CommitRequest struct {
	Mode                  Mode
	Filename              string
	File                  io.Reader
	PreviewToken          string
	ConfirmedDuplicateIDs string // a JSON array, read only once the preview token has said how many there can be
	DuplicatePolicy       DuplicatePolicy
}

// Service implements import templates, previews, and the jobs that save the rows of a file.
type Service struct {
	store              Store
	signer             *platform.HMACSigner
	previewTTL         time.Duration
	maxFileBytes       int64
	maxReportCost      int64
	maxUploads         int
	uploadsMu          sync.Mutex
	uploads            map[int64]struct{} // accounts whose file is on its way or being answered
	reading            chan struct{}      // held while a file and its report are in memory
	readWait           time.Duration
	uploadReadTimeout  time.Duration
	uploadWriteTimeout time.Duration
	backup             BackupRequester
	pollEvery          time.Duration
	progressEvery      time.Duration
	chunkRows          int
	wake               chan struct{} // tells the worker that a job was queued
}

// NewService constructs an ingestion Service.
func NewService(store Store, signer *platform.HMACSigner, cfg Config) *Service {
	return &Service{
		store:              store,
		signer:             signer,
		previewTTL:         cmp.Or(max(0, cfg.PreviewTTL), defaultPreviewTTL),
		maxFileBytes:       cmp.Or(max(0, cfg.MaxFileBytes), DefaultMaxFileBytes),
		maxReportCost:      cmp.Or(max(0, cfg.MaxReportCost), defaultMaxReportCost),
		maxUploads:         cmp.Or(max(0, cfg.MaxConcurrentUploads), defaultMaxUploads),
		uploads:            make(map[int64]struct{}),
		reading:            make(chan struct{}, 1),
		readWait:           cmp.Or(max(0, cfg.ReadWait), defaultReadWait),
		uploadReadTimeout:  cmp.Or(max(0, cfg.UploadReadTimeout), defaultUploadReadTimeout),
		uploadWriteTimeout: cmp.Or(max(0, cfg.UploadWriteTimeout), defaultUploadWriteTimeout),
		backup:             cfg.Backup,
		pollEvery:          cmp.Or(max(0, cfg.PollEvery), defaultPollEvery),
		progressEvery:      cmp.Or(max(0, cfg.ProgressEvery), defaultProgressEvery),
		chunkRows:          cmp.Or(max(0, cfg.ChunkRows), defaultChunkRows),
		wake:               make(chan struct{}, 1),
	}
}

// MaxFileBytes returns the maximum allowed upload file size in bytes.
func (s *Service) MaxFileBytes() int64 {
	return s.maxFileBytes
}

// tryStartUpload admits a file before any of it arrives, so that a slow connection holds up nobody else.
func (s *Service) tryStartUpload(userID int64) (release func(), ok bool) {
	s.uploadsMu.Lock()
	defer s.uploadsMu.Unlock()
	if _, busy := s.uploads[userID]; busy || len(s.uploads) >= s.maxUploads {
		return nil, false
	}
	s.uploads[userID] = struct{}{}
	return func() {
		s.uploadsMu.Lock()
		defer s.uploadsMu.Unlock()
		delete(s.uploads, userID)
	}, true
}

// waitToRead waits for the turn of a file that has arrived. One at a time: a file and its report can fill most of the memory.
func (s *Service) waitToRead(ctx context.Context) (release func(), ok bool) {
	ctx, cancel := context.WithTimeout(ctx, s.readWait)
	defer cancel()
	select {
	case s.reading <- struct{}{}:
		return func() { <-s.reading }, true
	case <-ctx.Done():
		return nil, false
	}
}

// BuildTemplate validates permissions and generates a canonical CSV or XLSX template.
func (s *Service) BuildTemplate(actor rbac.Identity, authenticated bool, mode Mode, format TemplateFormat, w io.Writer) (filename, contentType string, err error) {
	if _, err := s.requireModeScope(actor, authenticated, mode); err != nil {
		return "", "", err
	}
	if err := writeTemplate(w, mode, format); err != nil {
		return "", "", err
	}
	if format == FormatXLSX {
		return fmt.Sprintf("agriscan-%s-template.xlsx", mode), xlsxTemplateContentType, nil
	}
	return fmt.Sprintf("agriscan-%s-template.csv", mode), "text/csv; charset=utf-8", nil
}

// UpdateTemplateColumns shares the parser's canonical columns with the template picker.
func (s *Service) UpdateTemplateColumns(actor rbac.Identity, authenticated bool) ([]string, error) {
	if _, err := s.requireModeScope(actor, authenticated, ModeUpdate); err != nil {
		return nil, err
	}
	return slices.Concat(updateMetadataColumns[1:], samples.TemplateToxinCodes()), nil
}

// BuildPrefilledTemplate includes only IDs the actor can both view and update.
func (s *Service) BuildPrefilledTemplate(ctx context.Context, actor rbac.Identity, authenticated bool, ids, columns []string, w io.Writer) error {
	updateScope, err := s.requireModeScope(actor, authenticated, ModeUpdate)
	if err != nil {
		return err
	}
	viewScope, _ := rbac.Resolve(actor.Role, rbac.ActionSampleViewList)
	headers, err := prefilledHeaders(columns)
	if err != nil {
		return err
	}
	if len(ids) == 0 || len(ids) > maxTemplateIDs || len(normalizeIDSet(ids)) != len(ids) {
		return fmt.Errorf("%w: expected 1 to %d distinct Sample IDs", ErrValidation, maxTemplateIDs)
	}
	if slices.ContainsFunc(ids, func(id string) bool { return !validCellText(id) }) {
		return fmt.Errorf("%w: Sample IDs must be valid UTF-8 text without NUL bytes", ErrValidation)
	}
	records, err := s.store.FindExistingBySampleIDs(ctx, ids)
	if err != nil {
		return err
	}
	view := rbac.ScopeFilter{ActorID: actor.UserID, Scope: viewScope}
	for _, id := range ids {
		record, exists := records[id]
		if !exists || !view.CanAccessOwner(record.RecordedByID) || !updateScope.CanAccessOwner(record.RecordedByID) {
			return ErrInsufficientPermission
		}
	}
	return writeXLSXTemplate(w, headers, ids)
}

func prefilledHeaders(columns []string) ([]string, error) {
	allowed := slices.Concat(updateMetadataColumns[1:], samples.TemplateToxinCodes())
	if len(columns) == 0 || len(columns) > len(allowed) {
		return nil, fmt.Errorf("%w: choose at least one result column", ErrValidation)
	}
	headers := make([]string, 1, len(columns)+1)
	headers[0] = "sample_id"
	for _, col := range columns {
		if !slices.Contains(allowed, col) || slices.Contains(headers, col) {
			return nil, fmt.Errorf("%w: unknown or duplicate result column", ErrValidation)
		}
		headers = append(headers, col)
	}
	return headers, nil
}

// Preview parses and validates the uploaded file and detects duplicate/unmatched sample_ids.
func (s *Service) Preview(ctx context.Context, actor rbac.Identity, authenticated bool, mode Mode, filename string, file io.Reader) (PreviewResponse, error) {
	scope, err := s.requireModeScope(actor, authenticated, mode)
	if err != nil {
		return PreviewResponse{}, err
	}

	upload, err := loadImportFile(filename, file, mode, s.maxFileBytes)
	if err != nil {
		return PreviewResponse{}, err
	}

	resp := PreviewResponse{
		DuplicateSampleIDs: []string{},
		UnmatchedSampleIDs: []string{},
		FailedRows:         []FailedRow{},
	}
	var scopeFailures []FailedRow
	var duplicates []ExistingSample
	batch := make([]ParsedRow, 0, previewBatchSize)
	flush := func() error {
		if len(batch) == 0 {
			return nil
		}
		err := s.previewBatch(ctx, mode, scope, batch, &resp, &scopeFailures, &duplicates)
		clear(batch)
		batch = batch[:0]
		return err
	}
	resp.TotalRows, resp.IgnoredColumns, err = s.scanValidated(ctx, upload, mode, func(row ParsedRow, failure *FailedRow) error {
		if failure != nil {
			resp.FailedRows = append(resp.FailedRows, *failure)
			return nil
		}
		batch = append(batch, row)
		if len(batch) == cap(batch) {
			return flush()
		}
		return nil
	})
	if err != nil {
		return PreviewResponse{}, err
	}
	if err := flush(); err != nil {
		return PreviewResponse{}, err
	}
	resp.FailedRows = append(resp.FailedRows, scopeFailures...)
	if mode == ModeCreate {
		resp.PreviewToken = issuePreviewToken(s.signer, s.previewTTL, actor.UserID, mode, upload, duplicates, resp.TotalRows, time.Now())
	}
	return resp, nil
}

func (s *Service) previewBatch(ctx context.Context, mode Mode, scope rbac.ScopeFilter, rows []ParsedRow, resp *PreviewResponse, scopeFailures *[]FailedRow, duplicates *[]ExistingSample) error {
	ids := make([]string, len(rows))
	for i, row := range rows {
		ids[i] = row.SampleID
	}
	existing, err := s.store.FindExistingBySampleIDs(ctx, ids)
	if err != nil {
		return err
	}
	for _, row := range rows {
		ex, found := existing[row.SampleID]
		if mode == ModeCreate {
			resp.ValidRows++
			resp.BlankToxinCells += row.BlankToxinCells
			if found {
				id := strings.Clone(row.SampleID)
				resp.DuplicateSampleIDs = append(resp.DuplicateSampleIDs, id)
				*duplicates = append(*duplicates, ExistingSample{ID: ex.ID, SampleID: id})
			}
			continue
		}

		if !found {
			resp.UnmatchedSampleIDs = append(resp.UnmatchedSampleIDs, strings.Clone(row.SampleID))
			continue
		}
		if !scope.CanAccessOwner(ex.RecordedByID) {
			appendFailure(scopeFailures, row, "SCOPE_FORBIDDEN", "sample is outside your data scope")
			continue
		}
		resp.ValidRows++
		resp.BlankToxinCells += row.BlankToxinCells
	}

	return nil
}

// Account for a possible diagnostic for every row, including rows that could fail only during storage.
// Start checks this limit before it queues the file, so the job can keep all per-row failures.
func (s *Service) scanValidated(ctx context.Context, upload importFile, mode Mode, visit func(ParsedRow, *FailedRow) error) (int, []string, error) {
	remaining := s.maxReportCost
	return upload.scanWithHeader(mode, func(row ParsedRow, failure *FailedRow) error {
		if err := ctx.Err(); err != nil {
			return err
		}
		raw := row.RawRow
		sampleID := row.SampleID
		if failure != nil {
			raw = failure.RawRow
			sampleID = failure.SampleID
			remaining -= reportStringCost(failure.ImportError) + reportStringCost(failure.Field) + reportStringCost(failure.Value)
			for _, item := range failure.Expected {
				remaining -= reportStringCost(item)
			}
		}
		// Account for the failure record and map overhead even in a narrow file.
		remaining -= 128 + 40*int64(max(8, len(raw))) + reportStringCost(sampleID)
		for key, value := range raw {
			remaining -= reportStringCost(key) + reportStringCost(value)
		}
		if remaining < 0 {
			return ErrReportTooLarge
		}
		return visit(row, failure)
	})
}

func reportStringCost(s string) int64 {
	cost := int64(len(s))
	for _, ch := range s {
		switch {
		case ch < ' ' || ch == '<' || ch == '>' || ch == '&' || ch == utf8.RuneError:
			cost += 5
		case ch == '\\' || ch == '"':
			cost++
		case ch == '\u2028' || ch == '\u2029':
			cost += 3
		}
	}
	return cost
}

func appendFailure(dst *[]FailedRow, row ParsedRow, code, msg string) {
	failed := FailedRow{
		RowNumber:   row.RowNumber,
		SampleID:    row.SampleID,
		Code:        code,
		ImportError: msg,
		RawRow:      row.RawRow,
	}
	if code != "INTERNAL_ERROR" {
		failed.Field, failed.Value = "sample_id", row.SampleID
	}
	*dst = append(*dst, failed)
}

func (s *Service) requireModeScope(actor rbac.Identity, authenticated bool, mode Mode) (rbac.ScopeFilter, error) {
	if !authenticated {
		return rbac.ScopeFilter{}, ErrUnauthenticated
	}
	var action rbac.Action
	switch mode {
	case ModeCreate:
		action = rbac.ActionSampleImportCreate
	case ModeUpdate:
		action = rbac.ActionSampleImportResults
	default:
		return rbac.ScopeFilter{}, fmt.Errorf("%w: mode must be create or update", ErrValidation)
	}
	scope, ok := rbac.Resolve(actor.Role, action)
	if !ok {
		return rbac.ScopeFilter{}, ErrInsufficientPermission
	}
	return rbac.ScopeFilter{ActorID: actor.UserID, Scope: scope}, nil
}
