package samples

import (
	"cmp"
	"context"
	"fmt"
	"math"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/agriscan-pro/agriscan/backend/internal/locations"
	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
)

// DefaultMaxDelete is the default cap on distinct sample IDs in one bulk delete request.
const DefaultMaxDelete = 100

// Config configures the samples service limits.
type Config struct {
	// MaxFilterValues caps repeated region/province/sub_type values per field (default DefaultMaxFilterValues).
	MaxFilterValues int
	// MaxDelete caps distinct sample IDs deleted in one request (default DefaultMaxDelete).
	MaxDelete int
}

// Service implements scoped sample listing and detail business logic.
type Service struct {
	store           Store
	maxFilterValues int
	maxDelete       int
	now             func() time.Time
}

// NewService constructs a samples Service backed by store with the limits in cfg.
func NewService(store Store, cfg Config) *Service {
	return &Service{
		store:           store,
		maxFilterValues: cfg.MaxFilterValues,
		maxDelete:       cmp.Or(max(0, cfg.MaxDelete), DefaultMaxDelete),
		now:             time.Now,
	}
}

// List normalizes pagination, validates query filters, and fetches scoped samples.
func (s *Service) List(ctx context.Context, f ListFilter) (ListResult, error) {
	f.Page = max(f.Page, 1)
	if f.PageSize <= 0 {
		f.PageSize = 25
	}
	f.PageSize = min(f.PageSize, 100)
	if f.Page-1 > math.MaxInt/f.PageSize {
		return ListResult{}, fmt.Errorf("%w: page offset is too large", ErrValidation)
	}

	if err := f.NormalizeAndValidate(); err != nil {
		return ListResult{}, err
	}
	if err := ValidateFilterLimits(f.QueryFilter, s.maxFilterValues); err != nil {
		return ListResult{}, err
	}

	rows, total, counts, err := s.store.List(ctx, f)
	if err != nil {
		return ListResult{}, err
	}
	if rows == nil {
		rows = []SampleListItem{}
	}
	return ListResult{
		Data:         rows,
		Total:        total,
		StatusCounts: counts,
		Page:         f.Page,
		PageSize:     f.PageSize,
	}, nil
}

// provinceOptions is the static province catalog served with the filter options, in region order then by name; built once.
var provinceOptions = func() []ProvinceOption {
	all := locations.All()
	out := make([]ProvinceOption, 0, len(all))
	for _, region := range locations.Regions() {
		for _, p := range all {
			if p.Region == region {
				out = append(out, ProvinceOption{Province: p.Name, ProvinceTH: p.NameTH, Region: region, Districts: append([]string{}, p.Districts...)})
			}
		}
	}
	return out
}()

// ListFilterOptions retrieves the filterable locations and sub types for the actor's sample scope.
func (s *Service) ListFilterOptions(ctx context.Context, scope rbac.ScopeFilter) (FilterOptions, error) {
	options, err := s.store.ListFilterOptions(ctx, scope)
	if err != nil {
		return FilterOptions{}, err
	}
	if options.Locations == nil {
		options.Locations = []SampleLocation{}
	}
	if options.SubTypes == nil {
		options.SubTypes = []string{}
	}
	options.Toxins = WritableToxins()
	options.Provinces = provinceOptions
	return options, nil
}

// GetBySampleID fetches sample detail, enforces DataScope ownership, and enriches toxin labels.
func (s *Service) GetBySampleID(ctx context.Context, scope rbac.ScopeFilter, sampleID string) (SampleDetail, error) {
	id := strings.TrimSpace(sampleID)
	if id == "" {
		return SampleDetail{}, fmt.Errorf("%w: sample_id is required", ErrValidation)
	}

	detail, err := s.store.GetBySampleID(ctx, id)
	if err != nil {
		return SampleDetail{}, err
	}
	if !scope.CanAccessOwner(detail.RecordedByID) {
		return SampleDetail{}, ErrScopeForbidden
	}

	return withToxinLabels(detail), nil
}

func withToxinLabels(detail SampleDetail) SampleDetail {
	if detail.MycotoxinResults == nil {
		detail.MycotoxinResults = []MycotoxinResult{}
	}
	if detail.ProcessLogs == nil {
		detail.ProcessLogs = []ProcessLog{}
	}
	for i := range detail.MycotoxinResults {
		detail.MycotoxinResults[i].Label = ToxinLabel(detail.MycotoxinResults[i].ToxinCode)
	}
	return detail
}

// Create validates req with the import rules and registers one sample owned by the actor.
// An empty sample_id is allocated by the store as "<SUB>-<YEAR>-NNN".
func (s *Service) Create(ctx context.Context, scope rbac.ScopeFilter, req CreateRequest) (SampleDetail, error) {
	in, err := req.Normalize(s.now())
	if err != nil {
		return SampleDetail{}, err
	}
	detail, err := s.store.CreateSample(ctx, in, scope.ActorID)
	if err != nil {
		return SampleDetail{}, err
	}
	return withToxinLabels(detail), nil
}

// Update applies a validated partial update guarded by the client's updated_at; DataScope is enforced by the store under lock.
func (s *Service) Update(ctx context.Context, scope rbac.ScopeFilter, sampleID string, req PatchRequest) (SampleDetail, error) {
	id := strings.TrimSpace(sampleID)
	switch {
	case id == "":
		return SampleDetail{}, fmt.Errorf("%w: sample_id is required", ErrValidation)
	case req.UpdatedAt.IsZero():
		return SampleDetail{}, ErrVersionRequired
	}
	patch, err := req.Normalize()
	if err != nil {
		return SampleDetail{}, err
	}
	detail, err := s.store.UpdateSample(ctx, id, scope, patch)
	if err != nil {
		return SampleDetail{}, err
	}
	return withToxinLabels(detail), nil
}

// Delete removes one sample and its results; DataScope is enforced by the store under lock.
func (s *Service) Delete(ctx context.Context, scope rbac.ScopeFilter, sampleID string) error {
	id := strings.TrimSpace(sampleID)
	if id == "" {
		return fmt.Errorf("%w: sample_id is required", ErrValidation)
	}
	return s.store.DeleteSample(ctx, id, scope)
}

// DeleteSamples removes several samples in one all-or-nothing transaction after trimming and deduplicating their IDs.
// DataScope is enforced by the store under lock.
func (s *Service) DeleteSamples(ctx context.Context, scope rbac.ScopeFilter, req DeleteSamplesRequest) error {
	ids, err := normalizeDeleteIDs(req.SampleIDs, s.maxDelete)
	if err != nil {
		return err
	}
	return s.store.DeleteSamples(ctx, ids, scope)
}

func normalizeDeleteIDs(raw []string, maxIDs int) ([]string, error) {
	if len(raw) == 0 {
		return nil, fmt.Errorf("%w: sample_ids must contain at least one sample_id", ErrValidation)
	}
	ids := make([]string, 0, len(raw))
	seen := make(map[string]struct{}, len(raw))
	for _, rawID := range raw {
		id := strings.TrimSpace(rawID)
		switch {
		case id == "":
			return nil, fmt.Errorf("%w: sample_ids must not contain an empty sample_id", ErrValidation)
		case !utf8.ValidString(id) || strings.ContainsRune(id, 0):
			return nil, fmt.Errorf("%w: sample_ids must be valid UTF-8 without NUL", ErrValidation)
		}
		if _, dup := seen[id]; dup {
			continue
		}
		seen[id] = struct{}{}
		ids = append(ids, id)
	}
	if len(ids) > maxIDs {
		return nil, fmt.Errorf("%w: sample_ids accepts at most %d values", ErrValidation, maxIDs)
	}
	return ids, nil
}

// AdvanceProcess approves the next process step of one sample; order, version and DataScope are enforced by the store under lock.
func (s *Service) AdvanceProcess(ctx context.Context, scope rbac.ScopeFilter, sampleID string, req ProcessStepRequest) (SampleDetail, error) {
	id := strings.TrimSpace(sampleID)
	switch {
	case id == "":
		return SampleDetail{}, fmt.Errorf("%w: sample_id is required", ErrValidation)
	case req.UpdatedAt.IsZero():
		return SampleDetail{}, ErrVersionRequired
	}
	in, err := req.Normalize()
	if err != nil {
		return SampleDetail{}, err
	}
	detail, err := s.store.AdvanceProcess(ctx, id, scope, in)
	if err != nil {
		return SampleDetail{}, err
	}
	return withToxinLabels(detail), nil
}

// ReverseProcess takes back the latest process step of one sample; version, latest state and DataScope are enforced by the store under lock.
func (s *Service) ReverseProcess(ctx context.Context, scope rbac.ScopeFilter, sampleID string, req ProcessStepReversalRequest) (SampleDetail, error) {
	id := strings.TrimSpace(sampleID)
	switch {
	case id == "":
		return SampleDetail{}, fmt.Errorf("%w: sample_id is required", ErrValidation)
	case req.UpdatedAt.IsZero():
		return SampleDetail{}, ErrVersionRequired
	}
	in, err := req.Normalize()
	if err != nil {
		return SampleDetail{}, err
	}
	detail, err := s.store.ReverseProcess(ctx, id, scope, in)
	if err != nil {
		return SampleDetail{}, err
	}
	return withToxinLabels(detail), nil
}
