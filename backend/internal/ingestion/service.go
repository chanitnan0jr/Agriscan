package ingestion

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"io"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/agriscan-pro/agriscan/backend/internal/platform"
	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
	"github.com/agriscan-pro/agriscan/backend/internal/samples"
)

const (
	// DefaultMaxFileBytes is the 20 MiB upload limit enforced for CSV/XLSX imports.
	DefaultMaxFileBytes     int64 = 20 << 20
	defaultMaxReportCost    int64 = 208 << 20
	previewBatchSize              = 512
	maxTemplateIDs                = 100
	xlsxTemplateContentType       = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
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
	// MaxConcurrentUploads controls uploads admitted concurrently by the HTTP handler.
	MaxConcurrentUploads int
	// PreviewTTL sets how long preview_token confirmations remain valid (default 15m).
	PreviewTTL time.Duration
	// Backup, when set, is told about every import that wrote rows. Nil disables it.
	Backup BackupRequester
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

// CommitRequest contains validated commit inputs passed from the HTTP handler.
type CommitRequest struct {
	Mode                  Mode
	Filename              string
	File                  io.Reader
	PreviewToken          string
	ConfirmedDuplicateIDs []string
	DuplicatePolicy       DuplicatePolicy
}

// CommitResponse represents POST /api/v1/imports output.
type CommitResponse struct {
	CreatedCount       int         `json:"created_count"`
	OverwrittenCount   int         `json:"overwritten_count"`
	UpdatedCount       int         `json:"updated_count"`
	SkippedCount       int         `json:"skipped_count"`
	UnmatchedSampleIDs []string    `json:"unmatched_sample_ids"`
	FailedRows         []FailedRow `json:"failed_rows"`
}

// Service implements import template, preview, and atomic row commit business logic.
type Service struct {
	store         Store
	signer        *platform.HMACSigner
	previewTTL    time.Duration
	maxFileBytes  int64
	maxReportCost int64
	uploads       chan struct{}
	backup        BackupRequester
}

// NewService constructs an ingestion Service.
func NewService(store Store, signer *platform.HMACSigner, cfg Config) *Service {
	return &Service{
		store:         store,
		signer:        signer,
		previewTTL:    cmp.Or(max(0, cfg.PreviewTTL), defaultPreviewTTL),
		maxFileBytes:  cmp.Or(max(0, cfg.MaxFileBytes), DefaultMaxFileBytes),
		maxReportCost: cmp.Or(max(0, cfg.MaxReportCost), defaultMaxReportCost),
		uploads:       make(chan struct{}, max(1, cfg.MaxConcurrentUploads)),
		backup:        cfg.Backup,
	}
}

// MaxFileBytes returns the maximum allowed upload file size in bytes.
func (s *Service) MaxFileBytes() int64 {
	return s.maxFileBytes
}

func (s *Service) tryStartUpload() (func(), bool) {
	select {
	case s.uploads <- struct{}{}:
		return func() { <-s.uploads }, true
	default:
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
	batch := make([]ParsedRow, 0, previewBatchSize)
	flush := func() error {
		if len(batch) == 0 {
			return nil
		}
		err := s.previewBatch(ctx, mode, scope, batch, &resp, &scopeFailures)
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
		resp.PreviewToken = issuePreviewToken(s.signer, s.previewTTL, actor.UserID, mode, upload.sha256, resp.DuplicateSampleIDs, time.Now())
	}
	return resp, nil
}

func (s *Service) previewBatch(ctx context.Context, mode Mode, scope rbac.ScopeFilter, rows []ParsedRow, resp *PreviewResponse, scopeFailures *[]FailedRow) error {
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
				resp.DuplicateSampleIDs = append(resp.DuplicateSampleIDs, strings.Clone(row.SampleID))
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
// Commit checks this limit before it starts writing so it can still return all per-row failures.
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
			remaining -= reportStringCost(failure.ImportError)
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

// Commit validates confirmation proof (for create) and applies row-by-row atomic writes.
func (s *Service) Commit(ctx context.Context, actor rbac.Identity, authenticated bool, req CommitRequest) (CommitResponse, error) {
	resp, err := s.commitRows(ctx, actor, authenticated, req)
	// Rows written before a late error still need a recovery point.
	if s.backup != nil && resp.CreatedCount+resp.OverwrittenCount+resp.UpdatedCount > 0 {
		s.backup.Request()
	}
	return resp, err
}

func (s *Service) commitRows(ctx context.Context, actor rbac.Identity, authenticated bool, req CommitRequest) (CommitResponse, error) {
	scope, err := s.requireModeScope(actor, authenticated, req.Mode)
	if err != nil {
		return CommitResponse{}, err
	}

	if req.Mode == ModeCreate && req.DuplicatePolicy != PolicySkip && req.DuplicatePolicy != PolicyOverwrite {
		return CommitResponse{}, fmt.Errorf("%w: duplicate_policy must be skip or overwrite", ErrValidation)
	}

	upload, err := loadImportFile(req.Filename, req.File, req.Mode, s.maxFileBytes)
	if err != nil {
		return CommitResponse{}, err
	}

	resp := CommitResponse{
		UnmatchedSampleIDs: []string{},
		FailedRows:         []FailedRow{},
	}
	// Preflight checks the whole file before the first write. A second pass processes one row at a time.
	if _, _, err := s.scanValidated(ctx, upload, req.Mode, func(_ ParsedRow, failure *FailedRow) error {
		if failure != nil {
			resp.FailedRows = append(resp.FailedRows, *failure)
		}
		return nil
	}); err != nil {
		return CommitResponse{}, err
	}

	if req.Mode == ModeCreate {
		if err := s.commitCreate(ctx, actor, req, upload, &resp); err != nil {
			return CommitResponse{}, err
		}
		return resp, nil
	}
	_, err = upload.scan(req.Mode, func(row ParsedRow, failure *FailedRow) error {
		if err := ctx.Err(); err != nil || failure != nil {
			return err
		}
		s.updateRow(ctx, actor.UserID, scope, row, &resp)
		return nil
	})
	return resp, err
}

type createCommitter struct {
	store          Store
	actorID        int64
	policy         DuplicatePolicy
	overwriteScope rbac.ScopeFilter
	confirmedIDs   []string
	existingToSkip map[string]ExistingSample
	skipLookupErr  error
}

func (s *Service) commitCreate(ctx context.Context, actor rbac.Identity, req CommitRequest, upload importFile, resp *CommitResponse) error {
	if err := verifyPreviewToken(s.signer, req.PreviewToken, actor.UserID, ModeCreate, upload.sha256, req.ConfirmedDuplicateIDs, time.Now()); err != nil {
		return ErrPreviewInvalid
	}

	committer := createCommitter{
		store:        s.store,
		actorID:      actor.UserID,
		policy:       req.DuplicatePolicy,
		confirmedIDs: normalizeIDSet(req.ConfirmedDuplicateIDs),
	}
	if req.DuplicatePolicy == PolicyOverwrite {
		resolved, _ := rbac.Resolve(actor.Role, rbac.ActionSampleImportResults)
		committer.overwriteScope = rbac.ScopeFilter{ActorID: actor.UserID, Scope: resolved}
	} else if len(committer.confirmedIDs) > 0 {
		committer.existingToSkip, committer.skipLookupErr = s.store.FindExistingBySampleIDs(ctx, committer.confirmedIDs)
	}

	_, err := upload.scan(ModeCreate, func(row ParsedRow, failure *FailedRow) error {
		if err := ctx.Err(); err != nil || failure != nil {
			return err
		}
		committer.applyRow(ctx, row, resp)
		return nil
	})
	return err
}

func (c *createCommitter) applyRow(ctx context.Context, row ParsedRow, resp *CommitResponse) {
	if _, confirmed := slices.BinarySearch(c.confirmedIDs, row.SampleID); !confirmed {
		c.createNewRow(ctx, row, resp)
		return
	}
	if c.policy == PolicySkip {
		c.skipConfirmedRow(row, resp)
		return
	}
	c.overwriteConfirmedRow(ctx, row, resp)
}

func (c *createCommitter) createNewRow(ctx context.Context, row ParsedRow, resp *CommitResponse) {
	switch err := c.store.CreateSampleRow(ctx, row, c.actorID); {
	case err == nil:
		resp.CreatedCount++
	case errors.Is(err, ErrDuplicateRace):
		appendFailure(&resp.FailedRows, row, "DUPLICATE_REQUIRES_CONFIRMATION", "sample_id already exists; preview again to confirm overwrite or skip")
	default:
		appendFailure(&resp.FailedRows, row, "INTERNAL_ERROR", "failed to save sample row")
	}
}

func (c *createCommitter) skipConfirmedRow(row ParsedRow, resp *CommitResponse) {
	switch _, exists := c.existingToSkip[row.SampleID]; {
	case c.skipLookupErr != nil:
		appendFailure(&resp.FailedRows, row, "INTERNAL_ERROR", "failed to verify confirmed sample still exists")
	case !exists:
		appendFailure(&resp.FailedRows, row, "DUPLICATE_REQUIRES_CONFIRMATION", "confirmed sample no longer exists; preview again")
	default:
		resp.SkippedCount++
	}
}

func (c *createCommitter) overwriteConfirmedRow(ctx context.Context, row ParsedRow, resp *CommitResponse) {
	// ponytail: all MVP roles holding sample:import_create also hold sample:import_results.
	switch err := c.store.OverwriteSampleRow(ctx, row, c.actorID, c.overwriteScope); {
	case err == nil:
		resp.OverwrittenCount++
	case errors.Is(err, ErrScopeForbidden):
		appendFailure(&resp.FailedRows, row, "SCOPE_FORBIDDEN", "sample is outside your data scope")
	case errors.Is(err, ErrDuplicateRace):
		appendFailure(&resp.FailedRows, row, "DUPLICATE_REQUIRES_CONFIRMATION", "confirmed sample no longer exists; preview again")
	default:
		appendFailure(&resp.FailedRows, row, "INTERNAL_ERROR", "failed to overwrite sample row")
	}
}

func (s *Service) updateRow(ctx context.Context, actorID int64, scope rbac.ScopeFilter, row ParsedRow, resp *CommitResponse) {
	switch err := s.store.UpdateResultsRow(ctx, row, actorID, scope); {
	case err == nil:
		resp.UpdatedCount++
	case errors.Is(err, ErrSampleNotFound):
		resp.UnmatchedSampleIDs = append(resp.UnmatchedSampleIDs, strings.Clone(row.SampleID))
	case errors.Is(err, ErrScopeForbidden):
		appendFailure(&resp.FailedRows, row, "SCOPE_FORBIDDEN", "sample is outside your data scope")
	default:
		appendFailure(&resp.FailedRows, row, "INTERNAL_ERROR", "failed to update sample results")
	}
}

func appendFailure(dst *[]FailedRow, row ParsedRow, code, msg string) {
	*dst = append(*dst, FailedRow{
		RowNumber:   row.RowNumber,
		SampleID:    row.SampleID,
		Code:        code,
		ImportError: msg,
		RawRow:      row.RawRow,
	})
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
