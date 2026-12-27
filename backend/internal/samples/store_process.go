package samples

import (
	"context"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/agriscan-pro/agriscan/backend/internal/audit"
	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
)

const (
	auditProcessStep     = audit.SampleProcessStep
	auditProcessStepBack = audit.SampleProcessStepBack
)

// AdvanceProcess locks the sample, enforces scope, optimistic concurrency and step order, then in one
// transaction appends the log, applies the mapped status (flagged stays) and writes the audit row.
func (s *PGStore) AdvanceProcess(ctx context.Context, sampleID string, scope rbac.ScopeFilter, in ProcessStepInput) (SampleDetail, error) {
	return s.inTx(ctx, "advance process", func(tx pgx.Tx) (string, error) {
		cur, err := LockSample(ctx, tx, sampleID, scope)
		if err != nil {
			return "", err
		}
		if !cur.versionMatches(in.ExpectedUpdatedAt) {
			return "", ErrVersionConflict
		}
		if err := checkAdvance(cur.LatestState, in.State); err != nil {
			return "", err
		}
		next := cur.Fields
		if next.Status != statusFlagged {
			next.Status = StatusForState(in.State)
		}
		const updateQ = `UPDATE samples SET status = $2, updated_by_id = $3, updated_at = NOW() WHERE id = $1`
		if _, err := tx.Exec(ctx, updateQ, cur.ID, next.Status, scope.ActorID); err != nil {
			return "", fmt.Errorf("update sample status: %w", err)
		}
		if err := insertProcessLog(ctx, tx, cur.ID, in, scope.ActorID); err != nil {
			return "", err
		}
		var from any
		if cur.LatestState != "" {
			from = cur.LatestState
		}
		changes := map[string]any{
			"process":      map[string]any{"from": from, "to": in.State},
			"test_id":      truncateAudit(in.TestID),
			"notes":        truncateAudit(in.Notes),
			"performed_by": truncateAudit(in.PerformedBy),
			"fields":       diffMaps(fieldMap(cur.Fields), fieldMap(next)),
		}
		return sampleID, writeAudit(ctx, tx, scope.ActorID, auditProcessStep, sampleID, changes)
	})
}

// ReverseProcess locks the sample, checks version and that in.State is still the latest step, then in one
// transaction deletes that row, sets status from the step that remains (flagged stays) and writes the audit row.
func (s *PGStore) ReverseProcess(ctx context.Context, sampleID string, scope rbac.ScopeFilter, in ProcessStepReversalInput) (SampleDetail, error) {
	return s.inTx(ctx, "reverse process", func(tx pgx.Tx) (string, error) {
		cur, err := LockSample(ctx, tx, sampleID, scope)
		if err != nil {
			return "", err
		}
		if !cur.versionMatches(in.ExpectedUpdatedAt) {
			return "", ErrVersionConflict
		}
		if err := checkReverse(cur.LatestState, in.State); err != nil {
			return "", err
		}
		removed, err := deleteLatestProcessLog(ctx, tx, cur.ID)
		if err != nil {
			return "", err
		}
		remaining, err := latestProcessState(ctx, tx, cur.ID)
		if err != nil {
			return "", err
		}
		if remaining == "" { // the only step of an older sample: without it the sample would have no process at all
			return "", ErrProcessAtStart
		}
		next := cur.Fields
		if next.Status != statusFlagged {
			next.Status = StatusForState(remaining)
		}
		const updateQ = `UPDATE samples SET status = $2, updated_by_id = $3, updated_at = NOW() WHERE id = $1`
		if _, err := tx.Exec(ctx, updateQ, cur.ID, next.Status, scope.ActorID); err != nil {
			return "", fmt.Errorf("update sample status: %w", err)
		}
		changes := map[string]any{
			"process": map[string]any{"from": removed.State, "to": remaining},
			"removed": removed.audit(),
			"reason":  in.Reason,
			"fields":  diffMaps(fieldMap(cur.Fields), fieldMap(next)),
		}
		return sampleID, writeAudit(ctx, tx, scope.ActorID, auditProcessStepBack, sampleID, changes)
	})
}

type removedProcessLog struct {
	State         string
	TestID        string
	Notes         string
	PerformedBy   string
	ConductedByID *int64
	CreatedAt     time.Time
}

func (r removedProcessLog) audit() map[string]any {
	out := map[string]any{
		"state": r.State, "test_id": r.TestID, "notes": r.Notes,
		"performed_by": r.PerformedBy, "created_at": r.CreatedAt.UTC().Format(time.RFC3339Nano),
	}
	if r.ConductedByID != nil {
		out["conducted_by_id"] = *r.ConductedByID
	}
	return out
}

func deleteLatestProcessLog(ctx context.Context, tx pgx.Tx, sampleDBID int64) (removedProcessLog, error) {
	const q = `
		DELETE FROM sample_process_logs
		WHERE id = (SELECT id FROM sample_process_logs WHERE sample_id = $1 ORDER BY id DESC LIMIT 1)
		RETURNING state, test_id, notes, performed_by, conducted_by_id, created_at
	`
	var r removedProcessLog
	if err := tx.QueryRow(ctx, q, sampleDBID).Scan(&r.State, &r.TestID, &r.Notes, &r.PerformedBy, &r.ConductedByID, &r.CreatedAt); err != nil {
		return removedProcessLog{}, fmt.Errorf("delete process log: %w", err)
	}
	return r, nil
}

func latestProcessState(ctx context.Context, tx pgx.Tx, sampleDBID int64) (string, error) {
	var state string
	err := tx.QueryRow(ctx, `SELECT COALESCE((SELECT state FROM sample_process_logs WHERE sample_id = $1 ORDER BY id DESC LIMIT 1), '')`, sampleDBID).Scan(&state)
	if err != nil {
		return "", fmt.Errorf("read remaining process step: %w", err)
	}
	return state, nil
}

// RegisterProcess writes the `registered` step of a new sample and, when it was created already completed, the completed step too.
func RegisterProcess(ctx context.Context, tx pgx.Tx, sampleDBID, actorID int64, status string) error {
	if err := insertProcessLog(ctx, tx, sampleDBID, ProcessStepInput{State: registeredState}, actorID); err != nil {
		return err
	}
	return SyncProcessLog(ctx, tx, sampleDBID, actorID, status == statusCompleted)
}

// SyncProcessLog keeps the timeline from lagging a write that recorded an outcome (screening or toxin results):
// a sample whose latest step is not completed gets one completed step. It also applies under a flag,
// so removing the flag later restores completed instead of an earlier step.
func SyncProcessLog(ctx context.Context, tx pgx.Tx, sampleDBID, actorID int64, hasOutcome bool) error {
	if !hasOutcome {
		return nil
	}
	const q = `
		INSERT INTO sample_process_logs (sample_id, state, notes, conducted_by_id)
		SELECT $1::bigint, $2::varchar, $3::text, $4::bigint
		WHERE COALESCE((SELECT state FROM sample_process_logs WHERE sample_id = $1 ORDER BY id DESC LIMIT 1), '') <> $2::varchar
	`
	if _, err := tx.Exec(ctx, q, sampleDBID, completedState, autoCompletedNote, actorID); err != nil {
		return fmt.Errorf("sync process log: %w", err)
	}
	return nil
}

func insertProcessLog(ctx context.Context, tx pgx.Tx, sampleDBID int64, in ProcessStepInput, actorID int64) error {
	const q = `
		INSERT INTO sample_process_logs (sample_id, state, test_id, notes, performed_by, conducted_by_id)
		VALUES ($1, $2, $3, $4, $5, $6)
	`
	if _, err := tx.Exec(ctx, q, sampleDBID, in.State, in.TestID, in.Notes, in.PerformedBy, actorID); err != nil {
		return fmt.Errorf("insert process log: %w", err)
	}
	return nil
}

// versionMatches compares the locked row version with the client's updated_at at PostgreSQL's microsecond precision.
func (l LockedSample) versionMatches(expected time.Time) bool {
	return l.UpdatedAt.Truncate(time.Microsecond).Equal(expected.Truncate(time.Microsecond))
}
