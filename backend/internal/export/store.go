package export

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/agriscan-pro/agriscan/backend/internal/audit"
	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
	"github.com/agriscan-pro/agriscan/backend/internal/samples"
)

var (
	// ErrValidation indicates an invalid export query or filter parameter.
	ErrValidation = errors.New("invalid export parameter")
	// ErrScopeForbidden indicates the actor lacks access to the requested sample_ids or DataScope.
	ErrScopeForbidden = errors.New("requested sample is outside actor data scope")
	// ErrNoRecordsToExport indicates zero samples match the export scope and filters.
	ErrNoRecordsToExport = errors.New("no records match export criteria")
	// ErrTooManyExports indicates the server concurrency semaphore for exports is saturated.
	ErrTooManyExports = errors.New("too many concurrent exports")
	// ErrAuditLog indicates persisting the export audit trail failed after streaming.
	ErrAuditLog = errors.New("failed to write export audit log")
)

// Filter holds the scoped criteria used to select and sort samples for export.
type Filter struct {
	samples.QueryFilter
	SampleIDs []string
	// MaxRows refuses an export of more samples before the first one is read; 0 means no limit.
	MaxRows int
}

// AuditFilters records the user-supplied filter parameters captured in audit_logs.
type AuditFilters struct {
	samples.QueryFilter
	SampleIDsCount int    `json:"sample_ids_count,omitempty"`
	From           string `json:"from,omitempty"`
	To             string `json:"to,omitempty"`
}

// AuditMetadata describes the structured JSONB metadata written to audit_logs for an export.
type AuditMetadata struct {
	Format       Format         `json:"format"`
	DataScope    rbac.DataScope `json:"data_scope"`
	RowCount     int            `json:"row_count"`
	ToxinColumns int            `json:"toxin_columns"`
	Aborted      bool           `json:"aborted,omitempty"`
	Filters      AuditFilters   `json:"filters"`
}

// Store defines the persistence operations required by the export service.
type Store interface {
	StreamSamples(ctx context.Context, f Filter, onToxins func([]string) error, emit func(Row) error) error
	WriteAuditLog(ctx context.Context, actorID int64, meta AuditMetadata) error
}

// PGStore implements Store backed by PostgreSQL 16.
type PGStore struct {
	pool *pgxpool.Pool
}

// NewPGStore constructs an export PGStore backed by pool.
func NewPGStore(pool *pgxpool.Pool) *PGStore {
	return &PGStore{pool: pool}
}

// StreamSamples verifies scope and streams matching samples inside a single
// REPEATABLE READ READ ONLY snapshot transaction without materializing rows via window functions.
func (s *PGStore) StreamSamples(ctx context.Context, f Filter, onToxins func([]string) error, emit func(Row) error) error {
	where, args, ok := samples.BuildWhere(f.QueryFilter, f.SampleIDs)
	if !ok {
		return ErrScopeForbidden
	}

	tx, err := s.pool.BeginTx(ctx, pgx.TxOptions{
		IsoLevel:   pgx.RepeatableRead,
		AccessMode: pgx.ReadOnly,
	})
	if err != nil {
		return fmt.Errorf("begin export tx: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	if err := checkOwnSampleScope(ctx, tx, f); err != nil {
		return err
	}
	if err := checkMaxRows(ctx, tx, where, args, f.MaxRows); err != nil {
		return err
	}
	toxinCodes, err := preflightExport(ctx, tx, where, args)
	if err != nil {
		return err
	}
	if err := onToxins(toxinCodes); err != nil {
		return err
	}
	return streamExportRows(ctx, tx, where, samples.OrderBySQL(f.Sort), args, emit)
}

func checkOwnSampleScope(ctx context.Context, tx pgx.Tx, f Filter) error {
	if f.Scope.Scope != rbac.ScopeOwnSamples || len(f.SampleIDs) == 0 {
		return nil
	}
	var forbidden int
	err := tx.QueryRow(ctx,
		`SELECT 1 FROM samples WHERE sample_id = ANY($1) AND (recorded_by_id IS NULL OR recorded_by_id <> $2) LIMIT 1`,
		f.SampleIDs, f.Scope.ActorID,
	).Scan(&forbidden)
	switch {
	case err == nil:
		return ErrScopeForbidden
	case errors.Is(err, pgx.ErrNoRows):
		return nil
	default:
		return fmt.Errorf("check export sample scope: %w", err)
	}
}

func checkMaxRows(ctx context.Context, tx pgx.Tx, where string, args []any, maxRows int) error {
	if maxRows == 0 {
		return nil
	}
	// #nosec G201 -- WHERE clauses use static SQL fragments with parameterized $N arguments.
	query := fmt.Sprintf(`SELECT EXISTS (SELECT 1 FROM samples s WHERE %s OFFSET %d)`, where, maxRows)
	var tooMany bool
	if err := tx.QueryRow(ctx, query, args...).Scan(&tooMany); err != nil {
		return fmt.Errorf("check export size: %w", err)
	}
	if tooMany {
		return fmt.Errorf("%w: xlsx export exceeds maximum of %d rows; use csv format or narrow filters", ErrValidation, maxRows)
	}
	return nil
}

func preflightExport(ctx context.Context, tx pgx.Tx, where string, args []any) ([]string, error) {
	// #nosec G201 -- WHERE clauses use static SQL fragments with parameterized $N arguments.
	preflightQ := fmt.Sprintf(`
		SELECT
			EXISTS (SELECT 1 FROM samples s WHERE %s),
			-- Grouped as stored first: UPPER and BTRIM then run once per code, not once per result.
			ARRAY(
				SELECT DISTINCT UPPER(BTRIM(toxin_code))
				FROM (
					SELECT mr.toxin_code
					FROM mycotoxin_results mr
					JOIN samples s ON s.id = mr.sample_id
					WHERE %s
					GROUP BY 1
				) stored
			)
	`, where, where)

	var (
		hasRows    bool
		toxinCodes []string
	)
	if err := tx.QueryRow(ctx, preflightQ, args...).Scan(&hasRows, &toxinCodes); err != nil {
		return nil, fmt.Errorf("preflight export: %w", err)
	}
	if !hasRows {
		return nil, ErrNoRecordsToExport
	}
	return toxinCodes, nil
}

func streamExportRows(ctx context.Context, tx pgx.Tx, where, orderExpr string, args []any, emit func(Row) error) error {
	// #nosec G201 -- WHERE clauses and ORDER BY use static SQL fragments with parameterized $N arguments.
	streamQ := fmt.Sprintf(`
		SELECT
			s.sample_id,
			COALESCE(s.food_feed_type, ''),
			s.sub_type,
			s.region,
			s.province,
			s.district,
			COALESCE(TO_CHAR(s.collection_date, 'YYYY-MM-DD'), ''),
			COALESCE(s.purpose, ''),
			COALESCE(s.sample_type, ''),
			COALESCE(s.processing_type, ''),
			COALESCE(s.collected_by, ''),
			COALESCE(s.additional_info, ''),
			COALESCE(s.screening_result, ''),
			s.status,
			COALESCE(NULLIF(BTRIM(u.name), ''), u.email, ''),
			TO_CHAR(s.received_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
			res.codes,
			res.vals
		FROM samples s
		LEFT JOIN users u ON u.id = s.recorded_by_id
		LEFT JOIN LATERAL (
			SELECT
				ARRAY_AGG(mr.toxin_code) AS codes,
				ARRAY_AGG(CASE WHEN mr.is_below_lod THEN '`+BelowLODText+`' ELSE trim_scale(mr.value)::text END) AS vals
			FROM mycotoxin_results mr
			WHERE mr.sample_id = s.id
		) res ON TRUE
		WHERE %s
		ORDER BY %s
	`, where, orderExpr)

	rows, _ := tx.Query(ctx, streamQ, args...)

	var row Row
	scans := make([]any, 0, len(metadataColumns)+2)
	for i := range row.Meta {
		scans = append(scans, &row.Meta[i])
	}
	scans = append(scans, &row.Codes, &row.Values)

	if _, err := pgx.ForEachRow(rows, scans, func() error { return emit(row) }); err != nil {
		return fmt.Errorf("stream export rows: %w", err)
	}
	return nil
}

// WriteAuditLog records an audit_logs entry for a completed or aborted sample export.
func (s *PGStore) WriteAuditLog(ctx context.Context, actorID int64, meta AuditMetadata) error {
	entry := audit.Entry{ActorID: &actorID, Action: audit.ExportRecords, ResourceType: audit.ResourceSample, Metadata: meta}
	if err := audit.Write(ctx, s.pool, entry); err != nil {
		return fmt.Errorf("insert export audit log: %w", err)
	}
	return nil
}
