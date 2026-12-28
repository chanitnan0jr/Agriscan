package samples

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/agriscan-pro/agriscan/backend/internal/audit"
	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
)

const (
	auditCreate = audit.SampleCreate
	auditUpdate = audit.SampleUpdate
	auditDelete = audit.SampleDelete
)

// LockedSample is a sample row read FOR UPDATE inside a write transaction.
type LockedSample struct {
	ID           int64
	SampleID     string
	RecordedByID *int64
	ReceivedAt   time.Time
	CreatedAt    time.Time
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
		results, err := UpsertResults(ctx, tx, dbID, in.Results)
		if err != nil {
			return "", err
		}
		if err := RegisterProcess(ctx, tx, dbID, actorID, f.Status); err != nil {
			return "", err
		}
		changes := map[string]any{"fields": diffMaps(nil, fieldMap(f)), "results": results}
		return sampleID, writeAudit(ctx, tx, actorID, auditCreate, sampleID, changes)
	})
}

// UpdateSample locks the sample, enforces scope and optimistic concurrency, applies the patch,
// and records a before/after diff, all in one transaction. recorded_by_id and received_at never change.
func (s *PGStore) UpdateSample(ctx context.Context, sampleID string, scope rbac.ScopeFilter, patch SamplePatch) (SampleDetail, error) {
	return s.inTx(ctx, "update sample", func(tx pgx.Tx) (string, error) {
		cur, err := LockSample(ctx, tx, sampleID, scope)
		if err != nil {
			return "", err
		}
		if !cur.versionMatches(patch.ExpectedUpdatedAt) {
			return "", ErrVersionConflict
		}
		changes, err := SaveChanges(ctx, tx, cur, SampleChange{Fields: patch.Apply(cur.Fields, cur.LatestState), Results: patch.Results, Removed: patch.Removed}, scope.ActorID)
		if err != nil {
			return "", err
		}
		if err := SyncProcessLog(ctx, tx, cur.ID, scope.ActorID, patch.hasOutcome()); err != nil {
			return "", err
		}
		return sampleID, writeAudit(ctx, tx, scope.ActorID, auditUpdate, sampleID, changes)
	})
}

// SampleChange is what one write leaves in a stored sample: all its fields, the results to write and the codes of those to delete.
type SampleChange struct {
	Fields  SampleFields
	Results []ToxinResultInput
	Removed []string
}

// SaveChanges writes change over a locked sample and returns the old and new value of everything that
// differs, as the "fields" and "results" of its audit row. recorded_by_id and received_at never change.
func SaveChanges(ctx context.Context, tx pgx.Tx, cur LockedSample, change SampleChange, actorID int64) (map[string]any, error) {
	next := change.Fields
	const q = `
		UPDATE samples
		SET food_feed_type = $2, sub_type = $3, region = $4, province = $5, district = $6,
		    collection_date = $7, purpose = $8, sample_type = $9, processing_type = $10, status = $11,
		    screening_result = $12, collected_by = $13, additional_info = $14,
		    updated_by_id = $15, updated_at = NOW()
		WHERE id = $1
	`
	if _, err := tx.Exec(ctx, q,
		cur.ID, next.FoodFeedType, next.SubType, next.Region, next.Province, next.District,
		next.CollectionDate, next.Purpose, next.SampleType, next.ProcessingType, next.Status,
		next.ScreeningResult, next.CollectedBy, next.AdditionalInfo, actorID,
	); err != nil {
		return nil, fmt.Errorf("update sample: %w", err)
	}
	changed, err := UpsertResults(ctx, tx, cur.ID, change.Results)
	if err != nil {
		return nil, err
	}
	changes := map[string]any{"fields": diffMaps(fieldMap(cur.Fields), fieldMap(next)), "results": changed}
	if len(change.Removed) == 0 {
		return changes, nil
	}
	return changes, removeResults(ctx, tx, cur.ID, change.Removed, changed, changes)
}

// MissingSamplesError reports every requested sample ID that does not exist (404 RESOURCE_NOT_FOUND).
type MissingSamplesError struct {
	IDs []string
}

func (e *MissingSamplesError) Error() string {
	return "samples not found: " + strings.Join(e.IDs, ", ")
}

func (e *MissingSamplesError) Unwrap() error { return ErrNotFound }

// DeleteSamples removes every named sample in one transaction, locking all rows in id order before the
// first delete. A missing or out-of-scope row deletes nothing and writes no audit log.
func (s *PGStore) DeleteSamples(ctx context.Context, sampleIDs []string, scope rbac.ScopeFilter) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin delete samples tx: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	ordered, err := LockSamples(ctx, tx, sampleIDs)
	if err != nil {
		return err
	}
	locked := make([]LockedSample, 0, len(ordered))
	for _, id := range ordered {
		cur, err := LockSample(ctx, tx, id, scope)
		if err != nil {
			return err
		}
		locked = append(locked, cur)
	}
	if missing := missingSampleIDs(sampleIDs, locked); len(missing) > 0 {
		return &MissingSamplesError{IDs: missing}
	}
	for _, cur := range locked {
		changes, err := deleteWithCopy(ctx, tx, cur)
		if err != nil {
			return err
		}
		if err := writeAudit(ctx, tx, scope.ActorID, auditDelete, cur.SampleID, changes); err != nil {
			return err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit delete samples tx: %w", err)
	}
	return nil
}

func missingSampleIDs(requested []string, found []LockedSample) []string {
	present := make(map[string]struct{}, len(found))
	for _, cur := range found {
		present[cur.SampleID] = struct{}{}
	}
	var missing []string
	for _, id := range requested {
		if _, ok := present[id]; !ok {
			missing = append(missing, id)
		}
	}
	return missing
}

// DeleteSample removes a sample (toxin results and process steps cascade through the FKs) and logs a full copy of all three.
func (s *PGStore) DeleteSample(ctx context.Context, sampleID string, scope rbac.ScopeFilter) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin delete sample tx: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	cur, err := LockSample(ctx, tx, sampleID, scope)
	if err != nil {
		return err
	}
	changes, err := deleteWithCopy(ctx, tx, cur)
	if err != nil {
		return err
	}
	if err := writeAudit(ctx, tx, scope.ActorID, auditDelete, sampleID, changes); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit delete sample tx: %w", err)
	}
	return nil
}

// lostResults reads what deleting rows of the relation named after it loses: the values, and any unit or note that differs from the default.
const lostResults = `
	SELECT COALESCE(jsonb_object_agg(toxin_code, CASE WHEN is_below_lod THEN '<LOD' ELSE value::text END), '{}'::jsonb) AS vals,
	       jsonb_object_agg(toxin_code, unit) FILTER (WHERE unit <> 'ug_kg') AS units,
	       jsonb_object_agg(toxin_code, notes) FILTER (WHERE notes <> '') AS notes
	FROM `

// removeResults deletes the named results and adds each one that existed to changed (To stays nil), and lost units and notes to changes.
func removeResults(ctx context.Context, tx pgx.Tx, dbID int64, codes []string, changed map[string]ResultChange, changes map[string]any) error {
	const q = `
		WITH gone AS (DELETE FROM mycotoxin_results WHERE sample_id = $1 AND toxin_code = ANY($2::varchar[]) RETURNING *)
	` + lostResults + `gone`
	var vals, units, notes map[string]string
	if err := tx.QueryRow(ctx, q, dbID, codes).Scan(&vals, &units, &notes); err != nil {
		return fmt.Errorf("remove mycotoxin results: %w", err)
	}
	for code, text := range vals {
		changed[code] = ResultChange{From: &text}
	}
	if len(units) > 0 {
		changes["result_units"] = units
	}
	if len(notes) > 0 {
		changes["result_notes"] = notes
	}
	return nil
}

// deleteWithCopy deletes the sample and returns what is lost with it. Units, notes and steps appear only when there are any.
func deleteWithCopy(ctx context.Context, tx pgx.Tx, cur LockedSample) (map[string]any, error) {
	const q = `
		WITH res AS (` + lostResults + `mycotoxin_results WHERE sample_id = $1
		), steps AS (
			SELECT jsonb_agg(jsonb_build_object('state', state, 'test_id', test_id, 'notes', notes,
			                                    'performed_by', performed_by, 'conducted_by_id', conducted_by_id, 'created_at', created_at) ORDER BY id) AS logs
			FROM sample_process_logs WHERE sample_id = $1
		), del AS (DELETE FROM samples WHERE id = $1)
		SELECT jsonb_strip_nulls(jsonb_build_object('results_deleted', vals, 'result_units', units, 'result_notes', notes, 'process_logs', logs))
		FROM res, steps
	`
	var lost map[string]any
	if err := tx.QueryRow(ctx, q, cur.ID).Scan(&lost); err != nil {
		return nil, fmt.Errorf("delete sample: %w", err)
	}
	fields := fieldMap(cur.Fields)
	fields["received_at"], fields["created_at"] = cur.ReceivedAt.UTC().Format(time.RFC3339Nano), cur.CreatedAt.UTC().Format(time.RFC3339Nano)
	if cur.RecordedByID != nil {
		fields["recorded_by_id"] = *cur.RecordedByID
	}
	lost["fields"] = diffMaps(fields, nil)
	return lost, nil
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
// The number starts at the highest existing sequence plus one and rises while that number belongs to a deleted sample.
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
	deleted, err := deletedSampleSeqs(ctx, tx, prefix)
	if err != nil {
		return "", err
	}
	seq := maxSeq + 1
	for deleted[seq] {
		seq++
	}
	return fmt.Sprintf("%s%03d", prefix, seq), nil
}

// deletedSampleSeqs reads the numeric suffixes of sample IDs that audit_logs records as deleted under prefix.
// Suffixes are compared as numbers, so a deleted "3" or "0003" is the same sequence as "003". Ten or more digits, or other text, are ignored.
func deletedSampleSeqs(ctx context.Context, tx pgx.Tx, prefix string) (map[int]bool, error) {
	const q = `
		SELECT DISTINCT (SUBSTRING(resource_id FROM LENGTH($1::text) + 1))::int
		FROM audit_logs
		WHERE action = $2
		  AND resource_type = $3
		  AND resource_id ~ ('^' || $1::text || '[0-9]{1,9}$')
	`
	rows, _ := tx.Query(ctx, q, prefix, string(auditDelete), audit.ResourceSample)
	seqs, err := pgx.CollectRows(rows, pgx.RowTo[int])
	if err != nil {
		return nil, fmt.Errorf("read deleted sample sequence: %w", err)
	}
	deleted := make(map[int]bool, len(seqs))
	for _, n := range seqs {
		deleted[n] = true
	}
	return deleted, nil
}

// LockSamples locks every existing sample among sampleIDs FOR UPDATE, in order of id, and returns their sample_ids.
func LockSamples(ctx context.Context, tx pgx.Tx, sampleIDs []string) ([]string, error) {
	const q = `
		SELECT sample_id
		FROM samples
		WHERE sample_id = ANY($1::varchar[])
		ORDER BY id
		FOR UPDATE
	`
	rows, _ := tx.Query(ctx, q, sampleIDs)
	ids, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return nil, fmt.Errorf("lock samples: %w", err)
	}
	return ids, nil
}

// LockSample reads one sample FOR UPDATE and refuses it (ErrNotFound, ErrScopeForbidden) before anything is written.
func LockSample(ctx context.Context, tx pgx.Tx, sampleID string, scope rbac.ScopeFilter) (LockedSample, error) {
	const q = `
		SELECT id, sample_id, recorded_by_id, received_at, created_at, updated_at,
		       food_feed_type, sub_type, region, province, district, collection_date,
		       purpose, sample_type, processing_type, screening_result, collected_by, additional_info, status,
		       COALESCE((SELECT state FROM sample_process_logs WHERE sample_id = samples.id ORDER BY id DESC LIMIT 1), '')
		FROM samples WHERE sample_id = $1 FOR UPDATE
	`
	var l LockedSample
	f := &l.Fields
	err := tx.QueryRow(ctx, q, sampleID).Scan(
		&l.ID, &l.SampleID, &l.RecordedByID, &l.ReceivedAt, &l.CreatedAt, &l.UpdatedAt,
		&f.FoodFeedType, &f.SubType, &f.Region, &f.Province, &f.District, &f.CollectionDate,
		&f.Purpose, &f.SampleType, &f.ProcessingType, &f.ScreeningResult, &f.CollectedBy, &f.AdditionalInfo, &f.Status, &l.LatestState,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return LockedSample{}, ErrNotFound
	}
	if err != nil {
		return LockedSample{}, fmt.Errorf("lock sample: %w", err)
	}
	if !scope.CanAccessOwner(l.RecordedByID) {
		return LockedSample{}, ErrScopeForbidden
	}
	return l, nil
}

// ResultChange is the old and new text of one toxin result ("<LOD" or the exact decimal); From is nil for a new one, To for a removed one.
type ResultChange struct {
	From *string `json:"from"`
	To   *string `json:"to"`
}

// UpsertResults writes results whose text differs from what was stored, inserts new ones, and returns those changes by toxin code.
// Every part of the statement reads the table as it was before it, so the old values need no query of their own.
func UpsertResults(ctx context.Context, tx pgx.Tx, dbID int64, results []ToxinResultInput) (map[string]ResultChange, error) {
	changed := map[string]ResultChange{}
	if len(results) == 0 {
		return changed, nil
	}
	codes := make([]string, len(results))
	vals := make([]string, len(results))
	lods := make([]bool, len(results))
	for i, r := range results {
		codes[i], vals[i], lods[i] = r.Code, r.Value, r.IsBelowLOD
	}
	const q = `
		WITH incoming AS (
			SELECT * FROM unnest($2::varchar[], $3::numeric[], $4::boolean[]) AS t(code, val, below)
		), compared AS (
			SELECT i.code, i.val, i.below,
			       CASE WHEN old.is_below_lod THEN '<LOD' ELSE old.value::text END AS was,
			       CASE WHEN i.below THEN '<LOD' ELSE i.val::text END AS now
			FROM incoming i LEFT JOIN mycotoxin_results old ON old.sample_id = $1 AND old.toxin_code = i.code
		), changed AS (
			SELECT * FROM compared WHERE was IS DISTINCT FROM now
		), written AS (
			INSERT INTO mycotoxin_results (sample_id, toxin_code, value, is_below_lod, unit)
			SELECT $1, code, val, below, 'ug_kg' FROM changed
			ON CONFLICT (sample_id, toxin_code)
			DO UPDATE SET value = EXCLUDED.value, is_below_lod = EXCLUDED.is_below_lod, updated_at = NOW()
		)
		SELECT COALESCE(jsonb_object_agg(code, jsonb_build_object('from', was, 'to', now)), '{}'::jsonb)
		FROM changed
	`
	if err := tx.QueryRow(ctx, q, dbID, codes, vals, lods).Scan(&changed); err != nil {
		return nil, fmt.Errorf("upsert mycotoxin results: %w", err)
	}
	return changed, nil
}

func writeAudit(ctx context.Context, tx pgx.Tx, actorID int64, action audit.Action, sampleID string, changes map[string]any) error {
	return audit.Write(ctx, tx, audit.Entry{ActorID: &actorID, Action: action, ResourceType: audit.ResourceSample, ResourceID: sampleID, Metadata: changes})
}
