package samples

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var (
	// ErrNotFound indicates no sample exists with the requested sample_id.
	ErrNotFound = errors.New("sample not found")
	// ErrScopeForbidden indicates the target sample belongs to another owner outside the actor's DataScope.
	ErrScopeForbidden = errors.New("sample outside actor data scope")
	// ErrValidation indicates an invalid query or path parameter.
	ErrValidation = errors.New("invalid query parameter")
)

// ListFilter defines scoped pagination, filter, and sort options for listing samples.
type ListFilter struct {
	QueryFilter
	Page     int
	PageSize int
}

// SampleSummary holds the shared sample fields returned by the list and detail endpoints.
type SampleSummary struct {
	ID                 int64     `json:"id"`
	SampleID           string    `json:"sample_id"`
	FoodFeedType       *string   `json:"food_feed_type"`
	SubType            string    `json:"sub_type"`
	Region             string    `json:"region"`
	Province           string    `json:"province"`
	District           string    `json:"district"`
	CollectionDate     *string   `json:"collection_date"`
	Purpose            *string   `json:"purpose"`
	SampleType         *string   `json:"sample_type"`
	ProcessingType     *string   `json:"processing_type"`
	Status             string    `json:"status"`
	ScreeningResult    *string   `json:"screening_result"`
	CollectedBy        *string   `json:"collected_by"`
	RecordedByID       *int64    `json:"recorded_by_id"`
	RecordedByName     *string   `json:"recorded_by_name"`
	UpdatedByID        *int64    `json:"updated_by_id"`
	ReceivedAt         time.Time `json:"received_at"`
	UpdatedAt          time.Time `json:"updated_at"`
	TestedToxinCount   int       `json:"tested_toxin_count"`
	PositiveToxinCount int       `json:"positive_toxin_count"`
}

// SampleListItem is one row of GET /api/v1/samples: its summary and the latest process state, or null when none.
type SampleListItem struct {
	SampleSummary
	ProcessState *string `json:"process_state"`
}

// MycotoxinResult represents one persisted mycotoxin result for a sample,
// keeping the exact decimal representation as a string.
type MycotoxinResult struct {
	ToxinCode  string    `json:"toxin_code"`
	Label      string    `json:"label"`
	Value      string    `json:"value"`
	IsBelowLOD bool      `json:"is_below_lod"`
	Unit       string    `json:"unit"`
	UpdatedAt  time.Time `json:"updated_at"`
}

// SampleDetail represents a single sample plus all of its mycotoxin results.
type SampleDetail struct {
	SampleSummary
	AdditionalInfo   *string           `json:"additional_info"`
	CreatedAt        time.Time         `json:"created_at"`
	MycotoxinResults []MycotoxinResult `json:"mycotoxin_results"`
	ProcessLogs      []ProcessLog      `json:"process_logs"`
}

// ListResult represents the paginated sample listing payload.
type ListResult struct {
	Data  []SampleListItem `json:"data"`
	Total int64            `json:"total"`
	// StatusCounts counts every status under the other filters; Total keeps the status filter.
	StatusCounts StatusCounts `json:"status_counts"`
	Page         int          `json:"page"`
	PageSize     int          `json:"page_size"`
}

// StatusCounts holds per-status row counts for the filtered sample set.
type StatusCounts struct {
	Pending    int64 `json:"pending"`
	InProgress int64 `json:"in_progress"`
	Completed  int64 `json:"completed"`
	Flagged    int64 `json:"flagged"`
}

// FilterOptions holds the scoped values offered by the sample list filters.
type FilterOptions struct {
	Locations []SampleLocation `json:"locations"`
	SubTypes  []string         `json:"sub_types"`
	// Toxins is the writable toxin catalog; the service fills it, the store never does.
	Toxins []Toxin `json:"toxins"`
	// Provinces is the canonical province catalog with district suggestions; the service fills it, the store never does.
	Provinces []ProvinceOption `json:"provinces"`
}

// ProvinceOption is one selectable province of the canonical catalog.
type ProvinceOption struct {
	Province   string   `json:"province"`
	ProvinceTH string   `json:"province_th"`
	Region     string   `json:"region"`
	Districts  []string `json:"districts"`
}

// SampleLocation holds filterable geographic values from a scoped sample.
type SampleLocation struct {
	Region   string `json:"region"`
	Province string `json:"province"`
}

// Store defines the persistence operations required by the samples service.
type Store interface {
	List(ctx context.Context, f ListFilter) ([]SampleListItem, int64, StatusCounts, error)
	ListFilterOptions(ctx context.Context, scope rbac.ScopeFilter) (FilterOptions, error)
	GetBySampleID(ctx context.Context, sampleID string) (SampleDetail, error)
	CreateSample(ctx context.Context, in CreateInput, actorID int64) (SampleDetail, error)
	UpdateSample(ctx context.Context, sampleID string, scope rbac.ScopeFilter, patch SamplePatch) (SampleDetail, error)
	DeleteSample(ctx context.Context, sampleID string, scope rbac.ScopeFilter) error
	DeleteSamples(ctx context.Context, sampleIDs []string, scope rbac.ScopeFilter) error
	AdvanceProcess(ctx context.Context, sampleID string, scope rbac.ScopeFilter, in ProcessStepInput) (SampleDetail, error)
	ReverseProcess(ctx context.Context, sampleID string, scope rbac.ScopeFilter, in ProcessStepReversalInput) (SampleDetail, error)
}

// PGStore implements Store backed by PostgreSQL 16.
type PGStore struct {
	pool *pgxpool.Pool
}

// NewPGStore creates a PGStore backed by pool.
func NewPGStore(pool *pgxpool.Pool) *PGStore {
	return &PGStore{pool: pool}
}

// ListFilterOptions returns the distinct locations and sub types in scope without pagination.
func (s *PGStore) ListFilterOptions(ctx context.Context, scope rbac.ScopeFilter) (FilterOptions, error) {
	where, args, ok := BuildWhere(QueryFilter{Scope: scope}, nil)
	if !ok {
		return FilterOptions{}, ErrScopeForbidden
	}

	// #nosec G202 -- BuildWhere supplies static predicates with positional parameters.
	query := `
		WITH locations AS (
			SELECT DISTINCT
				CASE WHEN s.region !~ '^[[:space:]]|[[:space:]]$' THEN s.region ELSE '' END AS region,
				CASE WHEN s.province !~ '^[[:space:]]|[[:space:]]$' THEN s.province ELSE '' END AS province
			FROM samples s WHERE ` + where + `
		),
		sub_types AS (
			SELECT DISTINCT BTRIM(s.sub_type) AS sub_type
			FROM samples s WHERE ` + where + `
		)
		SELECT json_build_object(
			'locations', COALESCE((SELECT json_agg(locations ORDER BY region, province) FROM locations WHERE region <> '' OR province <> ''), '[]'::json),
			'sub_types', COALESCE((SELECT json_agg(sub_type ORDER BY LOWER(sub_type) COLLATE "C", sub_type COLLATE "C") FROM sub_types WHERE sub_type <> ''), '[]'::json)
		)`
	var options FilterOptions
	if err := s.pool.QueryRow(ctx, query, args...).Scan(&options); err != nil {
		return FilterOptions{}, fmt.Errorf("list sample filter options: %w", err)
	}
	return options, nil
}

// List returns scoped, filtered, sorted sample summaries and the total matching row count. The per-status
// breakdown ignores the status filter, so choosing one status does not turn the others into zero.
func (s *PGStore) List(ctx context.Context, f ListFilter) ([]SampleListItem, int64, StatusCounts, error) {
	anyStatus := f.QueryFilter
	anyStatus.Status = ""
	where, args, ok := BuildWhere(anyStatus, nil)
	if !ok {
		return []SampleListItem{}, 0, StatusCounts{}, nil
	}
	statusWhere := cmp.Or(statusClause(f.Status, &args), "TRUE")

	limitPos := len(args) + 1
	offsetPos := len(args) + 2
	offset := max(0, (f.Page-1)*f.PageSize)
	orderExpr := OrderBySQL(f.Sort)
	args = append(args, f.PageSize, offset)

	// A text search costs much per row, so its matches are computed once. Without one, matched stays inline: each reader
	// of it can then use an index of samples instead of a copy of every matching row.
	materialize := "NOT MATERIALIZED"
	if strings.TrimSpace(f.Search) != "" {
		materialize = "MATERIALIZED"
	}
	// matched holds only what is counted and sorted, and the page is cut by id alone: a ROW_NUMBER beside the LIMIT would
	// sort every match in full, and whole rows are more to copy and to sort.
	// #nosec G201 -- WHERE clauses and ORDER BY use static SQL fragments with parameterized $N arguments.
	query := fmt.Sprintf(`
		WITH matched AS %s (
			SELECT s.id, s.sample_id, s.status, s.received_at, s.collection_date, s.region, s.province, s.district, s.food_feed_type
			FROM samples s WHERE %s
		),
		page AS (
			SELECT s.id FROM matched s WHERE %s ORDER BY %s LIMIT $%d OFFSET $%d
		),
		paged AS (
			SELECT ROW_NUMBER() OVER (ORDER BY %s) AS ord, s.* FROM page JOIN samples s USING (id)
		)
		SELECT
			c.total, c.pending, c.in_progress, c.completed, c.flagged,
			COALESCE(
				(SELECT json_agg(row_to_json(r) ORDER BY r.ord ASC)
				 FROM (
					SELECT
						p.ord,
						p.id,
						p.sample_id,
						p.food_feed_type,
						p.sub_type,
						p.region,
						p.province,
						p.district,
						TO_CHAR(p.collection_date, 'YYYY-MM-DD') AS collection_date,
						p.purpose,
						p.sample_type,
						p.processing_type,
						p.status,
						p.screening_result,
						p.collected_by,
						p.recorded_by_id,
						u.name AS recorded_by_name,
						p.updated_by_id,
						TO_CHAR(p.received_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS received_at,
						TO_CHAR(p.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS updated_at,
						agg.tested_toxin_count,
						agg.positive_toxin_count,
						pstep.state AS process_state
					FROM paged p
					LEFT JOIN users u ON u.id = p.recorded_by_id
					LEFT JOIN LATERAL (
						SELECT pl.state
						FROM sample_process_logs pl
						WHERE pl.sample_id = p.id
						ORDER BY pl.id DESC
						LIMIT 1
					) pstep ON TRUE
					LEFT JOIN LATERAL (
						SELECT
							COUNT(*) AS tested_toxin_count,
							COUNT(*) FILTER (WHERE mr.value > 0 AND NOT mr.is_below_lod) AS positive_toxin_count
						FROM mycotoxin_results mr
						WHERE mr.sample_id = p.id
					) agg ON TRUE
				 ) r),
				'[]'::json
			)
		FROM (
			SELECT
				COUNT(*) FILTER (WHERE %s) AS total,
				COUNT(*) FILTER (WHERE status = 'pending') AS pending,
				COUNT(*) FILTER (WHERE status = 'in_progress') AS in_progress,
				COUNT(*) FILTER (WHERE status = 'completed') AS completed,
				COUNT(*) FILTER (WHERE status = 'flagged') AS flagged
			FROM matched s
		) c
	`, materialize, where, statusWhere, orderExpr, limitPos, offsetPos, orderExpr, statusWhere)

	var (
		total  int64
		counts StatusCounts
		items  []SampleListItem
	)
	if err := s.pool.QueryRow(ctx, query, args...).Scan(&total, &counts.Pending, &counts.InProgress, &counts.Completed, &counts.Flagged, &items); err != nil {
		return nil, 0, StatusCounts{}, fmt.Errorf("list samples: %w", err)
	}
	return items, total, counts, nil
}

// GetBySampleID fetches a single sample and its exact-decimal mycotoxin results.
func (s *PGStore) GetBySampleID(ctx context.Context, sampleID string) (SampleDetail, error) {
	return getDetail(ctx, s.pool, sampleID)
}

// rowQuerier is satisfied by *pgxpool.Pool and pgx.Tx so detail reads work inside write transactions.
type rowQuerier interface {
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

func getDetail(ctx context.Context, q rowQuerier, sampleID string) (SampleDetail, error) {
	const query = `
		SELECT
			s.id,
			s.sample_id,
			s.food_feed_type,
			s.sub_type,
			s.region,
			s.province,
			s.district,
			TO_CHAR(s.collection_date, 'YYYY-MM-DD'),
			s.purpose,
			s.sample_type,
			s.processing_type,
			s.status,
			s.screening_result,
			s.collected_by,
			s.additional_info,
			s.recorded_by_id,
			u.name,
			s.updated_by_id,
			s.received_at,
			s.created_at,
			s.updated_at,
			agg.tested_count,
			agg.positive_count,
			agg.results,
			plog.logs
		FROM samples s
		LEFT JOIN users u ON u.id = s.recorded_by_id
		LEFT JOIN LATERAL (
			SELECT
				COUNT(*) AS tested_count,
				COUNT(*) FILTER (WHERE mr.value > 0 AND NOT mr.is_below_lod) AS positive_count,
				COALESCE(
					json_agg(
						json_build_object(
							'toxin_code', mr.toxin_code,
							'value', mr.value::text,
							'is_below_lod', mr.is_below_lod,
							'unit', mr.unit,
							'updated_at', TO_CHAR(mr.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
						) ORDER BY mr.toxin_code ASC
					),
					'[]'::json
				) AS results
			FROM mycotoxin_results mr
			WHERE mr.sample_id = s.id
		) agg ON TRUE
		LEFT JOIN LATERAL (
			SELECT COALESCE(
				json_agg(
					json_build_object(
						'state', pl.state,
						'test_id', pl.test_id,
						'notes', pl.notes,
						'conducted_by', COALESCE(NULLIF(cu.name, ''), cu.email),
						'performed_by', pl.performed_by,
						'created_at', TO_CHAR(pl.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
					) ORDER BY pl.id ASC
				),
				'[]'::json
			) AS logs
			FROM sample_process_logs pl
			LEFT JOIN users cu ON cu.id = pl.conducted_by_id
			WHERE pl.sample_id = s.id
		) plog ON TRUE
		WHERE s.sample_id = $1
	`
	var d SampleDetail
	err := q.QueryRow(ctx, query, sampleID).Scan(
		&d.ID,
		&d.SampleID,
		&d.FoodFeedType,
		&d.SubType,
		&d.Region,
		&d.Province,
		&d.District,
		&d.CollectionDate,
		&d.Purpose,
		&d.SampleType,
		&d.ProcessingType,
		&d.Status,
		&d.ScreeningResult,
		&d.CollectedBy,
		&d.AdditionalInfo,
		&d.RecordedByID,
		&d.RecordedByName,
		&d.UpdatedByID,
		&d.ReceivedAt,
		&d.CreatedAt,
		&d.UpdatedAt,
		&d.TestedToxinCount,
		&d.PositiveToxinCount,
		&d.MycotoxinResults,
		&d.ProcessLogs,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return SampleDetail{}, ErrNotFound
	}
	if err != nil {
		return SampleDetail{}, fmt.Errorf("get sample by id: %w", err)
	}
	return d, nil
}
