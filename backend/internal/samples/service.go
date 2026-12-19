package samples

import (
	"context"
	"fmt"
	"math"
	"strings"

	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
)

// Service implements scoped sample listing and detail business logic.
type Service struct {
	store           Store
	maxFilterValues int
}

// NewService constructs a samples Service backed by store, capping repeated filter values per field at maxFilterValues.
func NewService(store Store, maxFilterValues int) *Service {
	return &Service{store: store, maxFilterValues: maxFilterValues}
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
		rows = []SampleSummary{}
	}
	return ListResult{
		Data:         rows,
		Total:        total,
		StatusCounts: counts,
		Page:         f.Page,
		PageSize:     f.PageSize,
	}, nil
}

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

	if detail.MycotoxinResults == nil {
		detail.MycotoxinResults = []MycotoxinResult{}
	}
	for i := range detail.MycotoxinResults {
		detail.MycotoxinResults[i].Label = ToxinLabel(detail.MycotoxinResults[i].ToxinCode)
	}
	return detail, nil
}
