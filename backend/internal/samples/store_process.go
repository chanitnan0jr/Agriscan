package samples

import (
	"context"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/agriscan-pro/agriscan/backend/internal/audit"
	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
)

const auditProcessStep = audit.SampleProcessStep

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
