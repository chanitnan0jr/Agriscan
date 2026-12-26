package ingestion

import (
	"context"
	"errors"
	"fmt"
	"time"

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

// RowWrite is one row and what to do with it: audit.ImportCreate, ImportOverwrite or ImportResults.
// JobCreatedAt is when the job was queued, by the clock of the database; without it no sample is overwritten.
type RowWrite struct {
	Action       audit.Action
	Row          ParsedRow
	JobCreatedAt time.Time
}

// Store defines the persistence operations required by the ingestion service.
type Store interface {
	FindExistingBySampleIDs(ctx context.Context, sampleIDs []string) (map[string]ExistingSample, error)
	// SaveRows saves rows together and returns, for each, why it was refused (nil: it is saved). An error means that none is saved.
	SaveRows(ctx context.Context, writes []RowWrite, actorID int64, scope rbac.ScopeFilter) ([]error, error)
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

// SaveRows writes many rows in one transaction, each together with its audit row, from which a restarted worker knows
// that the row is saved. Rows that change a sample must be inside scope.
func (s *PGStore) SaveRows(ctx context.Context, writes []RowWrite, actorID int64, scope rbac.ScopeFilter) ([]error, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, fmt.Errorf("begin import rows tx: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	if err := lockChangedSamples(ctx, tx, writes); err != nil {
		return nil, err
	}
	created, err := createSamples(ctx, tx, writes, actorID)
	if err != nil {
		return nil, err
	}
	refused := make([]error, len(writes))
	entries := make([]audit.Entry, 0, len(writes))
	for i, w := range writes {
		// A new sample has no previous values, and what it holds is in the sample itself: its audit row keeps only the counts.
		metadata := map[string]any{}
		switch {
		case w.Action != audit.ImportCreate:
			metadata, err = changeSample(ctx, tx, w, actorID, scope)
		case !created[w.Row.SampleID]:
			err = ErrDuplicateRace
		default:
			err = nil
		}
		if isRefusal(err) {
			refused[i] = err
			continue
		}
		if err != nil {
			return nil, err
		}
		metadata["toxins_count"], metadata["import_id"], metadata["row_number"] = len(w.Row.Results), w.Row.ImportID, w.Row.RowNumber
		entries = append(entries, audit.Entry{
			ActorID: &actorID, Action: w.Action, ResourceType: audit.ResourceSample, ResourceID: w.Row.SampleID, Metadata: metadata,
		})
	}
	if err := audit.WriteAll(ctx, tx, entries); err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, fmt.Errorf("commit import rows tx: %w", err)
	}
	return refused, nil
}

// isRefusal reports whether err is about one row and leaves the transaction usable for the others.
func isRefusal(err error) bool {
	return errors.Is(err, ErrDuplicateRace) || errors.Is(err, ErrSampleNotFound) || errors.Is(err, ErrScopeForbidden)
}

// isOutage reports whether SaveRows failed because of the database or the connection to it, so that the same rows can be
// saved later. Any other answer of PostgreSQL is about the rows, or would come again for them.
func isOutage(err error) bool {
	var answer *pgconn.PgError
	if !errors.As(err, &answer) {
		return true // no answer at all, so nobody knows whether the rows were saved
	}
	switch answer.Code[:2] {
	case "08", // connection
		"25", // transaction state, such as a server that only reads
		"40", // deadlock and other rollbacks
		"53", // out of disk, memory or connections
		"55", // a lock that was not free in time
		"57", // shutdown, restart, canceled
		"58": // system, such as an I/O error
		return true
	}
	return false
}

// lockChangedSamples locks every existing sample among the rows that change one, in order of id, before any is changed.
func lockChangedSamples(ctx context.Context, tx pgx.Tx, writes []RowWrite) error {
	ids := make([]string, 0, len(writes))
	for _, w := range writes {
		if w.Action != audit.ImportCreate {
			ids = append(ids, w.Row.SampleID)
		}
	}
	if len(ids) == 0 {
		return nil
	}
	_, err := samples.LockSamples(ctx, tx, ids)
	return err
}

// createSamples writes the new samples among writes and returns the sample_ids it wrote; the others exist already.
func createSamples(ctx context.Context, tx pgx.Tx, writes []RowWrite, actorID int64) (map[string]bool, error) {
	var items []samples.NewSample
	for _, w := range writes {
		if w.Action == audit.ImportCreate {
			fields := rowFields(w.Row)
			fields.Status = computeStatus("pending", w.Row)
			items = append(items, samples.NewSample{SampleID: w.Row.SampleID, Fields: fields, Results: resultInputs(w.Row)})
		}
	}
	if len(items) == 0 {
		return nil, nil //nolint:nilnil // reading the empty map is fine
	}
	return samples.InsertSamples(ctx, tx, items, actorID)
}

// changeSample locks an existing sample inside the actor's scope, writes w over it and returns the old and new values.
// An overwrite replaces the metadata and the listed results, an update only the results and screening result that the
// row has. recorded_by_id, received_at and a flagged status stay.
func changeSample(ctx context.Context, tx pgx.Tx, w RowWrite, actorID int64, scope rbac.ScopeFilter) (map[string]any, error) {
	notFoundErr := ErrSampleNotFound
	if w.Action == audit.ImportOverwrite {
		notFoundErr = ErrDuplicateRace
	}
	cur, err := lockSampleForMutation(ctx, tx, w.Row.SampleID, notFoundErr, scope)
	if err != nil {
		return nil, err
	}
	next := cur.Fields
	if w.Action == audit.ImportOverwrite {
		// A sample that is younger than the job is not the one that was confirmed.
		if cur.CreatedAt.After(w.JobCreatedAt) {
			return nil, ErrDuplicateRace
		}
		next = rowFields(w.Row)
	} else if w.Row.ScreeningResult != nil {
		next.ScreeningResult = w.Row.ScreeningResult
	}
	next.Status = computeStatus(cur.Fields.Status, w.Row)
	changes, err := samples.SaveChanges(ctx, tx, cur, samples.SampleChange{Fields: next, Results: resultInputs(w.Row)}, actorID)
	if err != nil {
		return nil, err
	}
	return changes, samples.SyncProcessLog(ctx, tx, cur.ID, actorID, hasOutcome(w.Row))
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

// rowFields returns the metadata of row; the status is the caller's to set.
func rowFields(row ParsedRow) samples.SampleFields {
	return samples.SampleFields{
		FoodFeedType: row.FoodFeedType, SubType: row.SubType, Region: row.Region, Province: row.Province, District: row.District,
		CollectionDate: row.CollectionDate, Purpose: row.Purpose, SampleType: row.SampleType, ProcessingType: row.ProcessingType,
		ScreeningResult: row.ScreeningResult, CollectedBy: row.CollectedBy, AdditionalInfo: row.AdditionalInfo,
	}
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
