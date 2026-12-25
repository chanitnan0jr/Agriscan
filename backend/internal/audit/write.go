package audit

import (
	"context"
	"encoding/json"
	"fmt"
	"strconv"

	"github.com/jackc/pgx/v5/pgconn"
)

// Execer is what a row is written through: the caller's transaction, so that the row and the change it describes
// commit together, or the pool when there is no change.
type Execer interface {
	Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error)
}

// Entry is one row to write. Metadata must never contain a password or a hash.
type Entry struct {
	// ActorID is nil when no signed-in person acts.
	ActorID      *int64
	Action       Action
	ResourceType string
	ResourceID   string
	Metadata     any
}

// insert is the one way to the table: an action the catalog does not know is refused before any SQL.
func insert(ctx context.Context, db Execer, actions []Action, sql string, args ...any) error {
	for _, action := range actions {
		if _, ok := catalog[action]; !ok {
			return fmt.Errorf("action %q is not in the catalog", action)
		}
	}
	_, err := db.Exec(ctx, sql, args...)
	return err
}

// Write appends one audit_logs row.
func Write(ctx context.Context, db Execer, e Entry) error {
	meta, _ := json.Marshal(e.Metadata) // a value that cannot be encoded leaves NULL, which the column refuses
	const q = `
		INSERT INTO audit_logs (actor_id, action, resource_type, resource_id, metadata)
		VALUES ($1, $2, $3, $4, $5::jsonb)
	`
	if err := insert(ctx, db, []Action{e.Action}, q, e.ActorID, e.Action, e.ResourceType, e.ResourceID, meta); err != nil {
		return fmt.Errorf("insert audit log: %w", err)
	}
	return nil
}

// WriteAll appends several audit_logs rows, in order, with one statement: all of them or none.
func WriteAll(ctx context.Context, db Execer, entries []Entry) error {
	actors, actions := make([]*int64, len(entries)), make([]Action, len(entries))
	types, ids, metas := make([]string, len(entries)), make([]string, len(entries)), make([][]byte, len(entries))
	for i, e := range entries {
		actors[i], actions[i], types[i], ids[i] = e.ActorID, e.Action, e.ResourceType, e.ResourceID
		metas[i], _ = json.Marshal(e.Metadata) // as in Write: NULL when it cannot be encoded
	}
	const q = `
		INSERT INTO audit_logs (actor_id, action, resource_type, resource_id, metadata)
		SELECT * FROM unnest($1::bigint[], $2::varchar[], $3::varchar[], $4::varchar[], $5::jsonb[])
	`
	if err := insert(ctx, db, actions, q, actors, actions, types, ids, metas); err != nil {
		return fmt.Errorf("insert audit log: %w", err)
	}
	return nil
}

// WriteUser appends a row about one account.
func WriteUser(ctx context.Context, db Execer, actorID *int64, action Action, userID int64, metadata any) error {
	return Write(ctx, db, Entry{ActorID: actorID, Action: action, ResourceType: ResourceUser, ResourceID: strconv.FormatInt(userID, 10), Metadata: metadata})
}

// WriteSignInFailure records a refused sign-in in one statement, so that known and unknown accounts cost the same
// round trip: a userID that matches no account writes nothing. The unique index of migration 00005 keeps one row
// per account and minute. The commit does not wait for the disk (the set_config is local to this statement), which
// keeps the answer's timing apart from whether a row was written; losing the last moments in a crash is acceptable.
func WriteSignInFailure(ctx context.Context, db Execer, userID int64, method, reason string) error {
	meta, _ := json.Marshal(map[string]string{"method": method, "reason": reason})
	const q = `
		WITH relaxed AS (SELECT set_config('synchronous_commit', 'off', true))
		INSERT INTO audit_logs (actor_id, action, resource_type, resource_id, metadata)
		SELECT NULL, $2, $3, u.id::text, $4::jsonb FROM relaxed, users u WHERE u.id = $1
		ON CONFLICT DO NOTHING
	`
	if err := insert(ctx, db, []Action{SignInFailed}, q, userID, SignInFailed, ResourceUser, meta); err != nil {
		return fmt.Errorf("insert sign-in failure: %w", err)
	}
	return nil
}
