package samples

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
)

const (
	auditCreate = "sample.create"
	auditUpdate = "sample.update"
	auditDelete = "sample.delete"
)

// lockedSample is a sample row read FOR UPDATE inside a write transaction.
type lockedSample struct {
	ID           int64
	RecordedByID *int64
	UpdatedAt    time.Time
	Fields       SampleFields
	LatestState  string // latest process step, "" when the sample has none
}

// CreateSample inserts a sample, its toxin results and an audit row in one transaction,
// allocating "<prefix>NNN" under an advisory lock when in.SampleID is empty.
func (s *PGStore) CreateSample(ctx context.Context, in CreateInput, actorID int64) (SampleDetail, error) {
	return s.inTx(ctx, "create sample", func(tx pgx.Tx) (string, error) {
		sampleID := in.SampleID
		if sampleID == "" {
			var err error
			if sampleID, err = nextSampleID(ctx, tx, in.IDPrefix); err != nil {
				return "", err
			}
		}
		const insertQ = `
			INSERT INTO samples (
				sample_id, food_feed_type, sub_type, region, province, district,
				collection_date, purpose, sample_type, processing_type, status,
				screening_result, collected_by, additional_info, recorded_by_id, updated_by_id
			)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $15)
			RETURNING id
		`
		f := in.Fields
		var dbID int64
		err := tx.QueryRow(ctx, insertQ,
			sampleID, f.FoodFeedType, f.SubType, f.Region, f.Province, f.District,
			f.CollectionDate, f.Purpose, f.SampleType, f.ProcessingType, f.Status,
			f.ScreeningResult, f.CollectedBy, f.AdditionalInfo, actorID,
		).Scan(&dbID)
		if pgErr, ok := errors.AsType[*pgconn.PgError](err); ok && pgErr.Code == pgerrUniqueViolation {
			return "", ErrDuplicateSampleID
		}
		if err != nil {
			return "", fmt.Errorf("insert sample: %w", err)
		}
		if err := upsertResults(ctx, tx, dbID, in.Results); err != nil {
			return "", err
		}
		if err := RegisterProcess(ctx, tx, dbID, actorID, f.Status); err != nil {
			return "", err
		}
		changes := map[string]any{"fields": diffMaps(nil, fieldMap(f)), "results": resultChanges(nil, in.Results)}
		return sampleID, writeAudit(ctx, tx, actorID, auditCreate, sampleID, changes)
	})
}

// UpdateSample locks the sample, enforces scope and optimistic concurrency, applies the patch,
// and records a before/after diff, all in one transaction. recorded_by_id and received_at never change.
func (s *PGStore) UpdateSample(ctx context.Context, sampleID string, scope rbac.ScopeFilter, patch SamplePatch) (SampleDetail, error) {
	return s.inTx(ctx, "update sample", func(tx pgx.Tx) (string, error) {
		cur, err := lockSample(ctx, tx, sampleID, scope)
		if err != nil {
			return "", err
		}
		if !cur.versionMatches(patch.ExpectedUpdatedAt) {
			return "", ErrVersionConflict
		}
		before, err := loadResults(ctx, tx, cur.ID, codesOf(patch.Results))
		if err != nil {
			return "", err
		}
		next := patch.Apply(cur.Fields, cur.LatestState)
		const updateQ = `
			UPDATE samples
			SET food_feed_type = $2, sub_type = $3, region = $4, province = $5, district = $6,
			    collection_date = $7, purpose = $8, sample_type = $9, processing_type = $10, status = $11,
			    screening_result = $12, collected_by = $13, additional_info = $14,
			    updated_by_id = $15, updated_at = NOW()
			WHERE id = $1
		`
		if _, err := tx.Exec(ctx, updateQ,
			cur.ID, next.FoodFeedType, next.SubType, next.Region, next.Province, next.District,
			next.CollectionDate, next.Purpose, next.SampleType, next.ProcessingType, next.Status,
			next.ScreeningResult, next.CollectedBy, next.AdditionalInfo, scope.ActorID,
		); err != nil {
			return "", fmt.Errorf("update sample: %w", err)
		}
		if err := upsertResults(ctx, tx, cur.ID, patch.Results); err != nil {
			return "", err
		}
		if err := SyncProcessLog(ctx, tx, cur.ID, scope.ActorID, patch.hasOutcome()); err != nil {
			return "", err
		}
		changes := map[string]any{"fields": diffMaps(fieldMap(cur.Fields), fieldMap(next)), "results": resultChanges(before, patch.Results)}
		return sampleID, writeAudit(ctx, tx, scope.ActorID, auditUpdate, sampleID, changes)
	})
}

// DeleteSample removes a sample (toxin results cascade through the FK) and logs its last known values and toxin results.
func (s *PGStore) DeleteSample(ctx context.Context, sampleID string, scope rbac.ScopeFilter) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin delete sample tx: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	cur, err := lockSample(ctx, tx, sampleID, scope)
	if err != nil {
		return err
	}
	const deleteQ = `
		WITH res AS (
		       SELECT COALESCE(jsonb_object_agg(toxin_code, CASE WHEN is_below_lod THEN '<LOD' ELSE value::text END), '{}'::jsonb) AS r
		       FROM mycotoxin_results WHERE sample_id = $1),
		     del AS (DELETE FROM samples WHERE id = $1)
		SELECT r FROM res
	`
	var deleted map[string]string
	if err := tx.QueryRow(ctx, deleteQ, cur.ID).Scan(&deleted); err != nil {
		return fmt.Errorf("delete sample: %w", err)
	}
	changes := map[string]any{"fields": diffMaps(fieldMap(cur.Fields), nil), "results_deleted": deleted}
	if err := writeAudit(ctx, tx, scope.ActorID, auditDelete, sampleID, changes); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit delete sample tx: %w", err)
	}
	return nil
}

// inTx runs write inside a transaction, commits, and returns the stored detail of the sample it names.
func (s *PGStore) inTx(ctx context.Context, op string, write func(pgx.Tx) (string, error)) (SampleDetail, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return SampleDetail{}, fmt.Errorf("begin %s tx: %w", op, err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	sampleID, err := write(tx)
	if err != nil {
		return SampleDetail{}, err
	}
	detail, err := getDetail(ctx, tx, sampleID)
	if err != nil {
		return SampleDetail{}, fmt.Errorf("reload %s: %w", op, err)
	}
	if err := tx.Commit(ctx); err != nil {
		return SampleDetail{}, fmt.Errorf("commit %s tx: %w", op, err)
	}
	return detail, nil
}

const pgerrUniqueViolation = "23505"

// nextSampleID allocates the next "<prefix>NNN" under a per-prefix advisory transaction lock.
func nextSampleID(ctx context.Context, tx pgx.Tx, prefix string) (string, error) {
	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))`, prefix); err != nil {
		return "", fmt.Errorf("lock sample id prefix: %w", err)
	}
	const maxQ = `
		SELECT COALESCE(MAX(SUBSTRING(sample_id FROM LENGTH($1::text) + 1)::int), 0)
		FROM samples
		WHERE sample_id ~ ('^' || $1::text || '[0-9]{1,9}$')
	`
	var maxSeq int
	if err := tx.QueryRow(ctx, maxQ, prefix).Scan(&maxSeq); err != nil {
		return "", fmt.Errorf("read max sample sequence: %w", err)
	}
	return fmt.Sprintf("%s%03d", prefix, maxSeq+1), nil
}

func lockSample(ctx context.Context, tx pgx.Tx, sampleID string, scope rbac.ScopeFilter) (lockedSample, error) {
	const q = `
		SELECT id, recorded_by_id, updated_at,
		       food_feed_type, sub_type, region, province, district, collection_date,
		       purpose, sample_type, processing_type, screening_result, collected_by, additional_info, status,
		       COALESCE((SELECT state FROM sample_process_logs WHERE sample_id = samples.id ORDER BY id DESC LIMIT 1), '')
		FROM samples WHERE sample_id = $1 FOR UPDATE
	`
	var l lockedSample
	f := &l.Fields
	err := tx.QueryRow(ctx, q, sampleID).Scan(
		&l.ID, &l.RecordedByID, &l.UpdatedAt,
		&f.FoodFeedType, &f.SubType, &f.Region, &f.Province, &f.District, &f.CollectionDate,
		&f.Purpose, &f.SampleType, &f.ProcessingType, &f.ScreeningResult, &f.CollectedBy, &f.AdditionalInfo, &f.Status, &l.LatestState,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return lockedSample{}, ErrNotFound
	}
	if err != nil {
		return lockedSample{}, fmt.Errorf("lock sample: %w", err)
	}
	if !scope.CanAccessOwner(l.RecordedByID) {
		return lockedSample{}, ErrScopeForbidden
	}
	return l, nil
}

// loadResults returns the current rendered value ("<LOD" or decimal text) of the given toxin codes.
func loadResults(ctx context.Context, tx pgx.Tx, dbID int64, codes []string) (map[string]string, error) {
	const q = `
		SELECT COALESCE(jsonb_object_agg(toxin_code, CASE WHEN is_below_lod THEN '<LOD' ELSE value::text END), '{}'::jsonb)
		FROM mycotoxin_results WHERE sample_id = $1 AND toxin_code = ANY($2::varchar[])
	`
	var out map[string]string
	if err := tx.QueryRow(ctx, q, dbID, codes).Scan(&out); err != nil {
		return nil, fmt.Errorf("load sample results: %w", err)
	}
	return out, nil
}

func upsertResults(ctx context.Context, tx pgx.Tx, dbID int64, results []ToxinResultInput) error {
	if len(results) == 0 {
		return nil
	}
	codes := make([]string, len(results))
	vals := make([]string, len(results))
	lods := make([]bool, len(results))
	for i, r := range results {
		codes[i], vals[i], lods[i] = r.Code, r.Value, r.IsBelowLOD
	}
	const q = `
		INSERT INTO mycotoxin_results (sample_id, toxin_code, value, is_below_lod, unit)
		SELECT $1, t.code, t.val, t.below, 'ug_kg'
		FROM unnest($2::varchar[], $3::numeric[], $4::boolean[]) AS t(code, val, below)
		ON CONFLICT (sample_id, toxin_code)
		DO UPDATE SET value = EXCLUDED.value, is_below_lod = EXCLUDED.is_below_lod, updated_at = NOW()
	`
	if _, err := tx.Exec(ctx, q, dbID, codes, vals, lods); err != nil {
		return fmt.Errorf("upsert mycotoxin results: %w", err)
	}
	return nil
}

// resultChanges lists {code: {from, to}} for results whose rendered value differs from before.
func resultChanges(before map[string]string, after []ToxinResultInput) map[string]map[string]any {
	out := make(map[string]map[string]any, len(after))
	for _, r := range after {
		to := resultText(r.Value, r.IsBelowLOD)
		from, existed := before[r.Code]
		if existed && from == to {
			continue
		}
		var fromVal any
		if existed {
			fromVal = from
		}
		out[r.Code] = map[string]any{"from": fromVal, "to": to}
	}
	return out
}

func writeAudit(ctx context.Context, tx pgx.Tx, actorID int64, action, sampleID string, changes map[string]any) error {
	meta, _ := json.Marshal(changes) // changes holds only strings, nil and nested maps, which always encode
	const q = `
		INSERT INTO audit_logs (actor_id, action, resource_type, resource_id, metadata)
		VALUES ($1, $2, 'sample', $3, $4::jsonb)
	`
	if _, err := tx.Exec(ctx, q, actorID, action, sampleID, meta); err != nil {
		return fmt.Errorf("insert audit log: %w", err)
	}
	return nil
}
