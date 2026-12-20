package export

import (
	"cmp"
	"context"
	"fmt"
	"io"
	"slices"
	"strings"
	"time"

	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
	"github.com/agriscan-pro/agriscan/backend/internal/samples"
)

const (
	defaultMaxSampleIDs         = 1000
	defaultMaxXLSXRows          = 10000
	defaultMaxConcurrentExports = 2
	defaultAuditTimeout         = 3 * time.Second
)

// Config configures export service safety caps and clock injection.
type Config struct {
	Now                  func() time.Time
	MaxSampleIDs         int
	MaxXLSXRows          int
	MaxConcurrentExports int
	// MaxFilterValues caps repeated region/province/sub_type values per field (default samples.DefaultMaxFilterValues).
	MaxFilterValues int
}

// Service implements scoped streaming CSV/XLSX sample export business logic.
type Service struct {
	store           Store
	now             func() time.Time
	maxSampleIDs    int
	maxXLSXRows     int
	maxFilterValues int
	slots           chan struct{}
}

// NewService constructs an export Service backed by store and cfg.
func NewService(store Store, cfg Config) *Service {
	nowFn := cfg.Now
	if nowFn == nil {
		nowFn = time.Now
	}
	return &Service{
		store:           store,
		now:             nowFn,
		maxSampleIDs:    cmp.Or(max(0, cfg.MaxSampleIDs), defaultMaxSampleIDs),
		maxXLSXRows:     cmp.Or(max(0, cfg.MaxXLSXRows), defaultMaxXLSXRows),
		maxFilterValues: cfg.MaxFilterValues,
		slots:           make(chan struct{}, cmp.Or(max(0, cfg.MaxConcurrentExports), defaultMaxConcurrentExports)),
	}
}

// Export validates criteria, enforces RBAC DataScope, streams rows into the requested format
// via openSink, and writes an audit_logs entry on completion (or marks Aborted if bytes already streamed).
func (s *Service) Export(ctx context.Context, format Format, filter Filter, openSink func(filename, contentType string) io.Writer) error {
	filter, contentType, err := s.validateAndNormalize(format, filter)
	if err != nil {
		return err
	}

	select {
	case s.slots <- struct{}{}:
		defer func() { <-s.slots }()
	default:
		return ErrTooManyExports
	}

	filename := fmt.Sprintf("samples_export_%s.%s", s.now().UTC().Format("20060102T150405Z"), format)

	var (
		writer       rowWriter
		closeXLSX    func() error
		streamOpened bool
		rowCount     int
		toxins       []string
	)
	defer func() {
		if closeXLSX != nil {
			_ = closeXLSX()
		}
	}()

	open := func() io.Writer {
		streamOpened = true
		return openSink(filename, contentType)
	}

	streamErr := s.store.StreamSamples(ctx, filter,
		func(rawToxins []string) error {
			toxins = samples.OrderToxinCodes(rawToxins)
			var wErr error
			writer, closeXLSX, wErr = openRowWriter(format, toxins, open)
			return wErr
		},
		func(row Row) error {
			rowCount++
			if format == FormatXLSX && rowCount > s.maxXLSXRows {
				return fmt.Errorf("%w: xlsx export exceeds maximum of %d rows; use csv format or narrow filters", ErrValidation, s.maxXLSXRows)
			}
			return writer.WriteRow(row)
		},
	)
	if streamErr == nil {
		streamErr = writer.Close()
	}
	if streamErr != nil {
		if streamOpened && rowCount > 0 {
			_ = s.writeAudit(ctx, filter, format, len(toxins), rowCount, true)
		}
		return streamErr
	}

	if err := s.writeAudit(ctx, filter, format, len(toxins), rowCount, false); err != nil {
		return fmt.Errorf("%w: %w", ErrAuditLog, err)
	}
	return nil
}

func openRowWriter(format Format, toxins []string, open func() io.Writer) (rowWriter, func() error, error) {
	if format == FormatXLSX {
		xw := newXLSXRowWriter(toxins, open)
		return xw, xw.file.Close, nil
	}
	cw, err := newCSVRowWriter(open(), toxins)
	if err != nil {
		return nil, nil, err
	}
	return cw, nil, nil
}

func (s *Service) writeAudit(ctx context.Context, filter Filter, format Format, toxinCols, rowCount int, aborted bool) error {
	auditCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), defaultAuditTimeout)
	defer cancel()

	return s.store.WriteAuditLog(auditCtx, filter.Scope.ActorID, AuditMetadata{
		Format:       format,
		DataScope:    filter.Scope.Scope,
		RowCount:     rowCount,
		ToxinColumns: toxinCols,
		Aborted:      aborted,
		Filters:      buildAuditFilters(filter),
	})
}

func (s *Service) validateAndNormalize(format Format, f Filter) (Filter, string, error) {
	if (f.Scope.Scope != rbac.ScopeOwnSamples && f.Scope.Scope != rbac.ScopeLabAllSamples) ||
		f.Scope.ActorID <= 0 {
		return Filter{}, "", ErrScopeForbidden
	}

	var contentType string
	switch format {
	case FormatCSV:
		contentType = "text/csv; charset=utf-8"
	case FormatXLSX:
		contentType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
	default:
		return Filter{}, "", fmt.Errorf("%w: format must be csv or xlsx", ErrValidation)
	}

	if err := f.NormalizeAndValidate(); err != nil {
		return Filter{}, "", fmt.Errorf("%w: %w", ErrValidation, err)
	}
	if err := samples.ValidateFilterLimits(f.QueryFilter, s.maxFilterValues); err != nil {
		return Filter{}, "", err
	}

	if len(f.SampleIDs) > 0 {
		ids, err := normalizeSampleIDs(f.SampleIDs, s.maxSampleIDs)
		if err != nil {
			return Filter{}, "", err
		}
		f.SampleIDs = ids
	}

	return f, contentType, nil
}

func normalizeSampleIDs(raw []string, limit int) ([]string, error) {
	out := make([]string, 0, len(raw))
	for _, s := range raw {
		if id := strings.TrimSpace(s); id != "" {
			out = append(out, id)
		}
	}
	slices.Sort(out)
	out = slices.Compact(out)
	if len(out) == 0 {
		return nil, fmt.Errorf("%w: sample_ids must contain at least one ID", ErrValidation)
	}
	if len(out) > limit {
		return nil, fmt.Errorf("%w: sample_ids exceeds maximum of %d", ErrValidation, limit)
	}
	return out, nil
}

func buildAuditFilters(f Filter) AuditFilters {
	out := AuditFilters{
		QueryFilter:    f.QueryFilter,
		SampleIDsCount: len(f.SampleIDs),
	}
	if f.From != nil {
		out.From = f.From.Format(time.DateOnly)
	}
	if f.To != nil {
		out.To = f.To.Format(time.DateOnly)
	}
	return out
}
