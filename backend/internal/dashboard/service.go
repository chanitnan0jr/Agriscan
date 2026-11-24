package dashboard

import (
	"context"

	"github.com/agriscan-pro/agriscan/backend/internal/samples"
)

// Service orchestrates RBAC scope validation, filter option loading, and analytical aggregation.
type Service struct {
	store Store
}

// NewService constructs a dashboard Service backed by store.
func NewService(store Store) *Service {
	return &Service{store: store}
}

// GetDashboard validates f, queries scoped filter options and matching sample rows, and builds the v2 payload.
func (s *Service) GetDashboard(ctx context.Context, f samples.QueryFilter) (Response, error) {
	if err := f.NormalizeAndValidate(); err != nil {
		return Response{}, err
	}

	filterOpts, err := s.store.LoadFilterOptions(ctx, f.Scope)
	if err != nil {
		return Response{}, err
	}

	rows, err := s.store.LoadSamples(ctx, f)
	if err != nil {
		return Response{}, err
	}

	return Response{
		SchemaVersion: SchemaVersion,
		DataScope:     string(f.Scope.Scope),
		Sections:      BuildSections(rows, filterOpts),
	}, nil
}
