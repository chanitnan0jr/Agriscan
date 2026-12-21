package ingestion

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
	"github.com/agriscan-pro/agriscan/backend/internal/samples"
)

var (
	// ErrDuplicateRace indicates a sample_id changed existence concurrently between preview and commit.
	ErrDuplicateRace = errors.New("sample_id state changed concurrently since preview")
	// ErrSampleNotFound indicates no sample exists matching the requested sample_id in update mode.
	ErrSampleNotFound = errors.New("sample not found")
	// ErrScopeForbidden indicates the sample is owned by another user outside the actor's DataScope.
	ErrScopeForbidden = errors.New("sample outside actor data scope")
)

// ExistingSample captures ownership and status for existing sample_ids detected during preview.
type ExistingSample struct {
	ID           int64
	SampleID     string
	RecordedByID *int64
	Status       string
}

// Store defines the persistence operations required by the ingestion service.
type Store interface {
	FindExistingBySampleIDs(ctx context.Context, sampleIDs []string) (map[string]ExistingSample, error)
	CreateSampleRow(ctx context.Context, row ParsedRow, actorID int64) error
	OverwriteSampleRow(ctx context.Context, row ParsedRow, actorID int64, scope rbac.ScopeFilter) error
	UpdateResultsRow(ctx context.Context, row ParsedRow, actorID int64, scope rbac.ScopeFilter) error
}

// PGStore implements Store backed by PostgreSQL 16.
type PGStore struct {
	pool *pgxpool.Pool
}

// NewPGStore constructs an ingestion PGStore backed by pool.
func NewPGStore(pool *pgxpool.Pool) *PGStore {
	return &PGStore{pool: pool}
}

// FindExistingBySampleIDs returns existing sample metadata keyed by sample_id.
func (s *PGStore) FindExistingBySampleIDs(ctx context.Context, sampleIDs []string) (map[string]ExistingSample, error) {
	if len(sampleIDs) == 0 {
		return map[string]ExistingSample{}, nil
	}
	const q = `
		SELECT id, sample_id, recorded_by_id, status
		FROM samples
		WHERE sample_id = ANY($1)
	`
	rows, err := s.pool.Query(ctx, q, sampleIDs)
	if err != nil {
		return nil, fmt.Errorf("find existing samples: %w", err)
	}
	items, err := pgx.CollectRows(rows, pgx.RowToStructByPos[ExistingSample])
	if err != nil {
		return nil, fmt.Errorf("find existing samples: %w", err)
	}
	out := make(map[string]ExistingSample, len(items))
	for _, item := range items {
		out[item.SampleID] = item
	}
	return out, nil
}

// CreateSampleRow atomically inserts a new sample, its mycotoxin results, and an audit log entry.
func (s *PGStore) CreateSampleRow(ctx context.Context, row ParsedRow, actorID int64) error {
	return s.withSampleTx(ctx, "create sample", "sample.import_create", actorID, row, func(tx pgx.Tx) (int64, error) {
		const insertQ = `
			INSERT INTO samples (
				sample_id, food_feed_type, sub_type, region, province, district,
				collection_date, purpose, sample_type, processing_type, status,
				screening_result, collected_by, additional_info, recorded_by_id, updated_by_id
			)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $15)
			RETURNING id
		`
		var sampleDBID int64
		status := computeStatus("pending", row)
		err := tx.QueryRow(ctx, insertQ,
			row.SampleID, row.FoodFeedType, row.SubType, row.Region, row.Province, row.District,
			row.CollectionDate, row.Purpose, row.SampleType, row.ProcessingType, status,
			row.ScreeningResult, row.CollectedBy, row.AdditionalInfo, actorID,
		).Scan(&sampleDBID)
		if err != nil {
			if pgErr, ok := errors.AsType[*pgconn.PgError](err); ok && pgErr.Code == "23505" {
				return 0, ErrDuplicateRace
			}
			return 0, fmt.Errorf("insert sample: %w", err)
		}
		return sampleDBID, samples.RegisterProcess(ctx, tx, sampleDBID, actorID, status)
	})
}

// OverwriteSampleRow locks an existing sample FOR UPDATE, verifies ownership scope,
// preserves recorded_by_id and received_at, updates metadata and results, and logs an audit row.
func (s *PGStore) OverwriteSampleRow(ctx context.Context, row ParsedRow, actorID int64, scope rbac.ScopeFilter) error {
	return s.withSampleTx(ctx, "overwrite sample", "sample.import_overwrite", actorID, row, func(tx pgx.Tx) (int64, error) {
		existing, err := lockSampleForMutation(ctx, tx, row.SampleID, ErrDuplicateRace, scope)
		if err != nil {
			return 0, err
		}
		const updateQ = `
			UPDATE samples
			SET food_feed_type = $2,
			    sub_type = $3,
			    region = $4,
			    province = $5,
			    district = $6,
			    collection_date = $7,
			    purpose = $8,
			    sample_type = $9,
			    processing_type = $10,
			    status = $11,
			    screening_result = $12,
			    collected_by = $13,
			    additional_info = $14,
			    updated_by_id = $15,
			    updated_at = NOW()
			WHERE id = $1
		`
		if _, err := tx.Exec(ctx, updateQ,
			existing.ID, row.FoodFeedType, row.SubType, row.Region, row.Province, row.District,
			row.CollectionDate, row.Purpose, row.SampleType, row.ProcessingType, computeStatus(existing.Status, row),
			row.ScreeningResult, row.CollectedBy, row.AdditionalInfo, actorID,
		); err != nil {
			return 0, fmt.Errorf("overwrite sample: %w", err)
		}
		return existing.ID, samples.SyncProcessLog(ctx, tx, existing.ID, actorID, hasOutcome(row))
	})
}

// UpdateResultsRow locks an existing sample FOR UPDATE, verifies ownership scope,
// updates screening/status/updated_by_id (preserving recorded_by_id, received_at, and flagged status),
// upserts only the mycotoxin columns present in row, and writes an audit log.
func (s *PGStore) UpdateResultsRow(ctx context.Context, row ParsedRow, actorID int64, scope rbac.ScopeFilter) error {
	return s.withSampleTx(ctx, "update results", "sample.import_results", actorID, row, func(tx pgx.Tx) (int64, error) {
		existing, err := lockSampleForMutation(ctx, tx, row.SampleID, ErrSampleNotFound, scope)
		if err != nil {
			return 0, err
		}
		const updateQ = `
			UPDATE samples
			SET status = $2,
			    screening_result = COALESCE($3, screening_result),
			    updated_by_id = $4,
			    updated_at = NOW()
			WHERE id = $1
		`
		if _, err := tx.Exec(ctx, updateQ, existing.ID, computeStatus(existing.Status, row), row.ScreeningResult, actorID); err != nil {
			return 0, fmt.Errorf("update sample status: %w", err)
		}
		return existing.ID, samples.SyncProcessLog(ctx, tx, existing.ID, actorID, hasOutcome(row))
	})
}

func (s *PGStore) withSampleTx(ctx context.Context, op, action string, actorID int64, row ParsedRow, writeSample func(pgx.Tx) (int64, error)) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin %s tx: %w", op, err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	sampleDBID, err := writeSample(tx)
	if err != nil {
		return err
	}
	if err := upsertResultsAndAudit(ctx, tx, sampleDBID, actorID, action, row); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit %s tx: %w", op, err)
	}
	return nil
}

func lockSampleForMutation(ctx context.Context, tx pgx.Tx, sampleID string, notFoundErr error, scope rbac.ScopeFilter) (ExistingSample, error) {
	var existing ExistingSample
	err := tx.QueryRow(ctx,
		`SELECT id, recorded_by_id, status FROM samples WHERE sample_id = $1 FOR UPDATE`,
		sampleID,
	).Scan(&existing.ID, &existing.RecordedByID, &existing.Status)
	if errors.Is(err, pgx.ErrNoRows) {
		return ExistingSample{}, notFoundErr
	}
	if err != nil {
		return ExistingSample{}, fmt.Errorf("lock sample for update: %w", err)
	}
	if !scope.CanAccessOwner(existing.RecordedByID) {
		return ExistingSample{}, ErrScopeForbidden
	}
	return existing, nil
}

func upsertResultsAndAudit(ctx context.Context, tx pgx.Tx, sampleDBID, actorID int64, action string, row ParsedRow) error {
	if len(row.Results) > 0 {
		codes := make([]string, len(row.Results))
		vals := make([]string, len(row.Results))
		lods := make([]bool, len(row.Results))
		for i, r := range row.Results {
			codes[i] = r.Code
			vals[i] = r.Value
			lods[i] = r.IsBelowLOD
		}
		const upsertQ = `
			INSERT INTO mycotoxin_results (sample_id, toxin_code, value, is_below_lod, unit)
			SELECT $1, t.code, t.val, t.below, 'ug_kg'
			FROM unnest($2::varchar[], $3::numeric[], $4::boolean[]) AS t(code, val, below)
			ON CONFLICT (sample_id, toxin_code)
			DO UPDATE SET value = EXCLUDED.value,
			              is_below_lod = EXCLUDED.is_below_lod,
			              updated_at = NOW()
		`
		if _, err := tx.Exec(ctx, upsertQ, sampleDBID, codes, vals, lods); err != nil {
			return fmt.Errorf("upsert mycotoxin results: %w", err)
		}
	}

	const auditQ = `
		INSERT INTO audit_logs (actor_id, action, resource_type, resource_id, metadata)
		VALUES ($1, $2, 'sample', $3, jsonb_build_object('toxins_count', $4::int, 'row_number', $5::int))
	`
	if _, err := tx.Exec(ctx, auditQ, actorID, action, row.SampleID, len(row.Results), row.RowNumber); err != nil {
		return fmt.Errorf("insert audit log: %w", err)
	}
	return nil
}

func computeStatus(current string, row ParsedRow) string {
	return samples.DeriveStatus(current, hasOutcome(row))
}

// hasOutcome reports whether the row records a screening or toxin result.
func hasOutcome(row ParsedRow) bool {
	return len(row.Results) > 0 || row.ScreeningResult != nil
}
