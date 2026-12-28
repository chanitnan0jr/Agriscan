package legacydata

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

// importLockKey names the lock by the table that is filled, so it is one per database schema.
const importLockKey = `'samples'::regclass::oid::bigint`

// PGStore reads a copy of the old database and writes the destination.
type PGStore struct {
	legacy *pgxpool.Pool
	ours   *pgxpool.Pool
}

// NewPGStore uses legacy for the old copy and ours for the current database.
func NewPGStore(legacy, ours *pgxpool.Pool) *PGStore {
	return &PGStore{legacy: legacy, ours: ours}
}

// ReadLegacy loads the old tables in one REPEATABLE READ, READ ONLY transaction.
func (s *PGStore) ReadLegacy(ctx context.Context) (Snapshot, error) {
	tx, err := s.legacy.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly})
	if err != nil {
		return Snapshot{}, fmt.Errorf("begin legacy read: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	return readSnapshot(ctx, tx)
}

func readSnapshot(ctx context.Context, tx pgx.Tx) (Snapshot, error) {
	var snap Snapshot
	rows, err := tx.Query(ctx, `SELECT id, email FROM accounts_user ORDER BY id`)
	if err != nil {
		return Snapshot{}, fmt.Errorf("read accounts_user: %w", err)
	}
	snap.Users, err = pgx.CollectRows(rows, func(row pgx.CollectableRow) (LegacyUser, error) {
		var u LegacyUser
		err := row.Scan(&u.ID, &u.Email)
		return u, err
	})
	if err != nil {
		return Snapshot{}, fmt.Errorf("read accounts_user: %w", err)
	}

	rows, err = tx.Query(ctx, `
		SELECT id, sample_id, region, province, district, vegetation_variety, collection_date, status,
		       purpose, sample_type, processing_type, collected_by, additional_info, created_at, updated_at,
		       updated_by_id, food_feed_type, sub_type, received_at, recorded_by_id, screening_result
		FROM samples_sample ORDER BY id`)
	if err != nil {
		return Snapshot{}, fmt.Errorf("read samples_sample: %w", err)
	}
	snap.Samples, err = pgx.CollectRows(rows, func(row pgx.CollectableRow) (LegacySample, error) {
		var s LegacySample
		err := row.Scan(&s.ID, &s.SampleID, &s.Region, &s.Province, &s.District, &s.VegetationVariety, &s.CollectionDate,
			&s.Status, &s.Purpose, &s.SampleType, &s.ProcessingType, &s.CollectedBy, &s.AdditionalInfo, &s.CreatedAt,
			&s.UpdatedAt, &s.UpdatedByID, &s.FoodFeedType, &s.SubType, &s.ReceivedAt, &s.RecordedByID, &s.ScreeningResult)
		return s, err
	})
	if err != nil {
		return Snapshot{}, fmt.Errorf("read samples_sample: %w", err)
	}

	// value::text is the shortest float8 form; ::numeric::text writes a plain decimal without an exponent
	// (1e-05 becomes 0.00001). value::numeric alone would round to 15 digits. NaN, Infinity and -Infinity stay as those words.
	rows, err = tx.Query(ctx, `
		SELECT id, sample_id, toxin_type, unit, value::text::numeric::text, notes, is_below_lod, "timestamp"
		FROM samples_mycotoxinresult ORDER BY sample_id, id`)
	if err != nil {
		return Snapshot{}, fmt.Errorf("read samples_mycotoxinresult: %w", err)
	}
	snap.Results, err = pgx.CollectRows(rows, func(row pgx.CollectableRow) (LegacyResult, error) {
		var r LegacyResult
		err := row.Scan(&r.ID, &r.SampleDBID, &r.Toxin, &r.Unit, &r.Value, &r.Notes, &r.BelowLOD, &r.Timestamp)
		return r, err
	})
	if err != nil {
		return Snapshot{}, fmt.Errorf("read samples_mycotoxinresult: %w", err)
	}

	rows, err = tx.Query(ctx, `
		SELECT id, sample_id, "timestamp", state, test_id, notes, conducted_by
		FROM samples_processlog ORDER BY sample_id, "timestamp", id`)
	if err != nil {
		return Snapshot{}, fmt.Errorf("read samples_processlog: %w", err)
	}
	snap.Steps, err = pgx.CollectRows(rows, func(row pgx.CollectableRow) (LegacyStep, error) {
		var s LegacyStep
		err := row.Scan(&s.ID, &s.SampleDBID, &s.Timestamp, &s.State, &s.TestID, &s.Notes, &s.ConductedBy)
		return s, err
	})
	if err != nil {
		return Snapshot{}, fmt.Errorf("read samples_processlog: %w", err)
	}
	return snap, nil
}

// ExistingSampleIDs returns every sample_id already stored in the destination.
func (s *PGStore) ExistingSampleIDs(ctx context.Context) (map[string]bool, error) {
	rows, err := s.ours.Query(ctx, `SELECT sample_id FROM samples`)
	if err != nil {
		return nil, fmt.Errorf("list destination samples: %w", err)
	}
	ids, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (string, error) {
		var id string
		err := row.Scan(&id)
		return id, err
	})
	if err != nil {
		return nil, fmt.Errorf("list destination samples: %w", err)
	}
	out := make(map[string]bool, len(ids))
	for _, id := range ids {
		out[id] = true
	}
	return out, nil
}

// AccountsByEmail maps lower(email) of destination accounts to their ids.
func (s *PGStore) AccountsByEmail(ctx context.Context) (map[string]int64, error) {
	rows, err := s.ours.Query(ctx, `SELECT id, email FROM users`)
	if err != nil {
		return nil, fmt.Errorf("list destination accounts: %w", err)
	}
	type account struct {
		ID    int64
		Email string
	}
	list, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (account, error) {
		var a account
		err := row.Scan(&a.ID, &a.Email)
		return a, err
	})
	if err != nil {
		return nil, fmt.Errorf("list destination accounts: %w", err)
	}
	out := make(map[string]int64, len(list))
	for _, a := range list {
		out[strings.ToLower(a.Email)] = a.ID
	}
	return out, nil
}

// CountOurs counts destination samples, results, steps and samples with a found toxin.
func (s *PGStore) CountOurs(ctx context.Context) (Counts, error) {
	return countOurs(ctx, s.ours)
}

type queryRower interface {
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

func countOurs(ctx context.Context, q queryRower) (Counts, error) {
	var c Counts
	err := q.QueryRow(ctx, `
		SELECT
			(SELECT count(*) FROM samples),
			(SELECT count(*) FROM mycotoxin_results),
			(SELECT count(*) FROM sample_process_logs),
			(SELECT count(*) FROM samples s WHERE EXISTS (
				SELECT 1 FROM mycotoxin_results r
				WHERE r.sample_id = s.id AND r.value > 0 AND NOT r.is_below_lod
			))
	`).Scan(&c.Samples, &c.Results, &c.Steps, &c.Found)
	if err != nil {
		return Counts{}, fmt.Errorf("count destination: %w", err)
	}
	return c, nil
}

// Write stores the plan in one transaction under an advisory lock, then recounts the rows it wrote.
func (s *PGStore) Write(ctx context.Context, plan Plan) error {
	tx, err := s.ours.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin write: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var locked bool
	if err := tx.QueryRow(ctx, `SELECT pg_try_advisory_xact_lock(`+importLockKey+`)`).Scan(&locked); err != nil {
		return fmt.Errorf("lock write: %w", err)
	}
	if !locked {
		return errors.New("another import-legacy run holds the lock; nothing was written")
	}
	if err := copyPlan(ctx, tx, plan); err != nil {
		return writeConflict(err)
	}
	if err := recountWritten(ctx, tx, plan); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit write: %w", err)
	}
	return nil
}

func writeConflict(err error) error {
	if pgErr, ok := errors.AsType[*pgconn.PgError](err); ok && pgErr.Code == "23505" {
		return errors.New("nothing was written; a sample id is already in the destination and the command can be run again")
	}
	return err
}

func copyPlan(ctx context.Context, tx pgx.Tx, plan Plan) error {
	if err := copySamples(ctx, tx, plan); err != nil {
		return err
	}
	ids, err := storedIDs(ctx, tx, plan)
	if err != nil {
		return err
	}
	results := make([][]any, len(plan.Results))
	for i, r := range plan.Results {
		results[i] = []any{ids[r.SampleID], r.Toxin, r.Value, r.BelowLOD, r.Unit, r.Notes, r.UpdatedAt}
	}
	if _, err := tx.CopyFrom(ctx, pgx.Identifier{"mycotoxin_results"}, []string{
		"sample_id", "toxin_code", "value", "is_below_lod", "unit", "notes", "updated_at",
	}, pgx.CopyFromRows(results)); err != nil {
		return fmt.Errorf("copy results: %w", err)
	}
	steps := make([][]any, len(plan.Steps))
	for i, st := range plan.Steps {
		steps[i] = []any{ids[st.SampleID], st.State, st.TestID, st.Notes, st.PerformedBy, st.CreatedAt}
	}
	if _, err := tx.CopyFrom(ctx, pgx.Identifier{"sample_process_logs"}, []string{
		"sample_id", "state", "test_id", "notes", "performed_by", "created_at",
	}, pgx.CopyFromRows(steps)); err != nil {
		return fmt.Errorf("copy steps: %w", err)
	}
	return nil
}

func copySamples(ctx context.Context, tx pgx.Tx, plan Plan) error {
	rows := make([][]any, len(plan.Samples))
	for i, s := range plan.Samples {
		rows[i] = []any{s.SampleID, s.FoodFeedType, s.SubType, s.Region, s.Province, s.District, s.CollectionDate,
			s.Purpose, s.SampleType, s.ProcessingType, s.Status, s.ScreeningResult, s.CollectedBy, s.AdditionalInfo,
			s.RecordedByID, s.UpdatedByID, s.ReceivedAt, s.CreatedAt, s.UpdatedAt}
	}
	if _, err := tx.CopyFrom(ctx, pgx.Identifier{"samples"}, []string{
		"sample_id", "food_feed_type", "sub_type", "region", "province", "district", "collection_date",
		"purpose", "sample_type", "processing_type", "status", "screening_result", "collected_by", "additional_info",
		"recorded_by_id", "updated_by_id", "received_at", "created_at", "updated_at",
	}, pgx.CopyFromRows(rows)); err != nil {
		return fmt.Errorf("copy samples: %w", err)
	}
	return nil
}

// storedIDs maps the sample_id of every sample of the plan to the id that the destination gave it.
func storedIDs(ctx context.Context, tx pgx.Tx, plan Plan) (map[string]int64, error) {
	ids := make(map[string]int64, len(plan.Samples))
	var id int64
	var name string
	rows, _ := tx.Query(ctx, `SELECT id, sample_id FROM samples WHERE sample_id = ANY($1)`, sampleIDs(plan)) // ForEachRow reports its error
	if _, err := pgx.ForEachRow(rows, []any{&id, &name}, func() error {
		ids[name] = id
		return nil
	}); err != nil {
		return nil, fmt.Errorf("map sample ids: %w", err)
	}
	return ids, nil
}

func sampleIDs(plan Plan) []string {
	names := make([]string, len(plan.Samples))
	for i, s := range plan.Samples {
		names[i] = s.SampleID
	}
	return names
}

func recountWritten(ctx context.Context, tx pgx.Tx, plan Plan) error {
	var samples, results, steps, found int
	err := tx.QueryRow(ctx, `
		SELECT
			(SELECT count(*) FROM samples WHERE sample_id = ANY($1)),
			(SELECT count(*) FROM mycotoxin_results r JOIN samples s ON s.id = r.sample_id WHERE s.sample_id = ANY($1)),
			(SELECT count(*) FROM sample_process_logs l JOIN samples s ON s.id = l.sample_id WHERE s.sample_id = ANY($1)),
			(SELECT count(*) FROM samples s WHERE s.sample_id = ANY($1) AND EXISTS (
				SELECT 1 FROM mycotoxin_results r WHERE r.sample_id = s.id AND r.value > 0 AND NOT r.is_below_lod
			))
	`, sampleIDs(plan)).Scan(&samples, &results, &steps, &found)
	if err != nil {
		return fmt.Errorf("recount written rows: %w", err)
	}
	if samples != len(plan.Samples) || results != len(plan.Results) || steps != len(plan.Steps) || found != plan.Moved.Found {
		return fmt.Errorf("recount written rows: samples %d/%d results %d/%d steps %d/%d found %d/%d",
			samples, len(plan.Samples), results, len(plan.Results), steps, len(plan.Steps), found, plan.Moved.Found)
	}
	return nil
}
