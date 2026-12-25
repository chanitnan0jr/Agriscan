package ingestion

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/agriscan-pro/agriscan/backend/internal/audit"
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
	JobStore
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
	return s.withSampleTx(ctx, "create sample", audit.ImportCreate, actorID, row, func(tx pgx.Tx) (map[string]any, error) {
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
				return nil, ErrDuplicateRace
			}
			return nil, fmt.Errorf("insert sample: %w", err)
		}
		if _, err := samples.UpsertResults(ctx, tx, sampleDBID, resultInputs(row)); err != nil {
			return nil, err
		}
		// A new sample has no previous values, and what it holds is in the sample itself: the audit row keeps only the counts.
		return map[string]any{}, samples.RegisterProcess(ctx, tx, sampleDBID, actorID, status)
	})
}

// OverwriteSampleRow replaces the metadata and the listed results of an existing sample inside the actor's scope,
// keeping recorded_by_id and received_at, and logs the old and new values.
func (s *PGStore) OverwriteSampleRow(ctx context.Context, row ParsedRow, actorID int64, scope rbac.ScopeFilter) error {
	return s.changeSampleRow(ctx, "overwrite sample", audit.ImportOverwrite, ErrDuplicateRace, row, actorID, scope, func(samples.SampleFields) samples.SampleFields {
		return samples.SampleFields{
			FoodFeedType: row.FoodFeedType, SubType: row.SubType, Region: row.Region, Province: row.Province, District: row.District,
			CollectionDate: row.CollectionDate, Purpose: row.Purpose, SampleType: row.SampleType, ProcessingType: row.ProcessingType,
			ScreeningResult: row.ScreeningResult, CollectedBy: row.CollectedBy, AdditionalInfo: row.AdditionalInfo,
		}
	})
}

// UpdateResultsRow writes only the toxin columns present in row, and the screening result when row has one,
// to an existing sample inside the actor's scope, and logs the old and new values.
func (s *PGStore) UpdateResultsRow(ctx context.Context, row ParsedRow, actorID int64, scope rbac.ScopeFilter) error {
	return s.changeSampleRow(ctx, "update results", audit.ImportResults, ErrSampleNotFound, row, actorID, scope, func(next samples.SampleFields) samples.SampleFields {
		if row.ScreeningResult != nil {
			next.ScreeningResult = row.ScreeningResult
		}
		return next
	})
}

// changeSampleRow locks the sample, applies change to its fields (the status is derived here: flagged stays) and writes row's results.
func (s *PGStore) changeSampleRow(
	ctx context.Context, op string, action audit.Action, notFoundErr error, row ParsedRow, actorID int64, scope rbac.ScopeFilter,
	change func(samples.SampleFields) samples.SampleFields,
) error {
	return s.withSampleTx(ctx, op, action, actorID, row, func(tx pgx.Tx) (map[string]any, error) {
		cur, err := lockSampleForMutation(ctx, tx, row.SampleID, notFoundErr, scope)
		if err != nil {
			return nil, err
		}
		next := change(cur.Fields)
		next.Status = computeStatus(cur.Fields.Status, row)
		changes, err := samples.SaveChanges(ctx, tx, cur, samples.SampleChange{Fields: next, Results: resultInputs(row)}, actorID)
		if err != nil {
			return nil, err
		}
		return changes, samples.SyncProcessLog(ctx, tx, cur.ID, actorID, hasOutcome(row))
	})
}

// withSampleTx commits what write did together with its audit row: the changes write returns plus the row's own numbers.
// A restarted worker reads import_id and row_number back to know that this row is saved.
func (s *PGStore) withSampleTx(ctx context.Context, op string, action audit.Action, actorID int64, row ParsedRow, write func(pgx.Tx) (map[string]any, error)) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin %s tx: %w", op, err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	metadata, err := write(tx)
	if err != nil {
		return err
	}
	metadata["toxins_count"], metadata["import_id"], metadata["row_number"] = len(row.Results), row.ImportID, row.RowNumber
	if err := audit.Write(ctx, tx, audit.Entry{
		ActorID: &actorID, Action: action, ResourceType: audit.ResourceSample, ResourceID: row.SampleID, Metadata: metadata,
	}); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit %s tx: %w", op, err)
	}
	return nil
}

func lockSampleForMutation(ctx context.Context, tx pgx.Tx, sampleID string, notFoundErr error, scope rbac.ScopeFilter) (samples.LockedSample, error) {
	locked, err := samples.LockSample(ctx, tx, sampleID, scope)
	switch {
	case errors.Is(err, samples.ErrNotFound):
		return locked, notFoundErr
	case errors.Is(err, samples.ErrScopeForbidden):
		return locked, ErrScopeForbidden
	}
	return locked, err
}

func resultInputs(row ParsedRow) []samples.ToxinResultInput {
	out := make([]samples.ToxinResultInput, len(row.Results))
	for i, r := range row.Results {
		out[i] = samples.ToxinResultInput(r)
	}
	return out
}

func computeStatus(current string, row ParsedRow) string {
	return samples.DeriveStatus(current, hasOutcome(row))
}

// hasOutcome reports whether the row records a screening or toxin result.
func hasOutcome(row ParsedRow) bool {
	return len(row.Results) > 0 || row.ScreeningResult != nil
}
