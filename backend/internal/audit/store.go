package audit

import (
	"context"
	"encoding/json"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Query is a validated page request. Zero values do not filter; Actions is nil for every action.
type Query struct {
	Actions      []string
	UserID       int64
	ResourceType string
	ResourceID   string
	From         *time.Time // inclusive
	Until        *time.Time // exclusive
	Before       int64
	Limit        int
}

// Person is an account named by a row.
type Person struct {
	ID    int64  `json:"id"`
	Name  string `json:"name"`
	Email string `json:"email"`
}

// Item is one row of the activity log.
type Item struct {
	ID           int64     `json:"id"`
	CreatedAt    time.Time `json:"created_at"`
	Action       Action    `json:"action"`
	Group        Group     `json:"group"`
	ResourceType string    `json:"resource_type"`
	ResourceID   string    `json:"resource_id"`
	Actor        *Person   `json:"actor"`
	// Target is the account a "user" row is about, while it still exists.
	Target *Person `json:"target"`
	// ResourceExists says that the sample or account the row names can still be opened.
	ResourceExists bool            `json:"resource_exists"`
	Metadata       json.RawMessage `json:"metadata"`
}

// Store reads audit rows.
type Store interface {
	List(ctx context.Context, q Query) ([]Item, error)
}

// PGStore implements Store backed by a PostgreSQL 16 pgxpool.Pool.
type PGStore struct {
	pool *pgxpool.Pool
}

// NewPGStore creates a PGStore backed by pool.
func NewPGStore(pool *pgxpool.Pool) *PGStore {
	return &PGStore{pool: pool}
}

// sqlArgs collects the parameters of one statement.
type sqlArgs []any

func (a *sqlArgs) add(v any) string {
	*a = append(*a, v)
	return "$" + strconv.Itoa(len(*a))
}

// pagePerAction reads the newest matches of each action from its own index range; "action = ANY" would have to
// sort or walk the whole log. The range form of the equality matters: with "action = x" the planner drops the
// column from the ordering and, for an action with few or no rows, walks the primary key instead.
func pagePerAction(args *sqlArgs, actions, conds []string, limit string) string {
	where := strings.Join(append(conds[:len(conds):len(conds)], "l.action >= w.action", "l.action <= w.action"), " AND ")
	return "SELECT p.id FROM unnest(" + args.add(actions) + "::text[]) AS w(action) CROSS JOIN LATERAL (" +
		"SELECT l.id FROM audit_logs l WHERE " + where + " ORDER BY l.action, l.id DESC LIMIT " + limit + ") p"
}

// buildList builds the page query. The ids of the page are found first, in the way that lets an index stop after
// Limit rows for the given filter; only those rows are then joined to what they name.
func buildList(q Query) (string, []any) {
	var args sqlArgs
	conds := []string{"TRUE"}
	if q.Before > 0 {
		conds = append(conds, "l.id < "+args.add(q.Before))
	}
	if q.From != nil {
		conds = append(conds, "l.created_at >= "+args.add(*q.From))
	}
	if q.Until != nil {
		conds = append(conds, "l.created_at < "+args.add(*q.Until))
	}
	if q.ResourceType != "" {
		conds = append(conds, "l.resource_type = "+args.add(q.ResourceType), "l.resource_id = "+args.add(q.ResourceID))
	}
	limit := args.add(q.Limit)
	page := func(extra ...string) string {
		where := strings.Join(append(conds[:len(conds):len(conds)], extra...), " AND ")
		return "SELECT l.id FROM audit_logs l WHERE " + where + " ORDER BY l.id DESC LIMIT " + limit
	}
	var ids string
	switch {
	case q.UserID > 0:
		// What the person did, and what was done to their account: one index each.
		did := []string{"l.actor_id = " + args.add(q.UserID)}
		received := []string{"l.resource_type = '" + ResourceUser + "'", "l.resource_id = " + args.add(strconv.FormatInt(q.UserID, 10))}
		if q.Actions != nil {
			only := "l.action = ANY(" + args.add(q.Actions) + ")"
			did, received = append(did, only), append(received, only)
		}
		ids = "(" + page(did...) + ") UNION (" + page(received...) + ")"
	case q.Actions != nil && q.ResourceType == "":
		ids = pagePerAction(&args, q.Actions, conds, limit)
	case q.Actions != nil:
		ids = page("l.action = ANY(" + args.add(q.Actions) + ")")
	default:
		ids = page()
	}
	return `
		SELECT a.id, a.created_at, a.action, a.resource_type, a.resource_id, a.metadata,
		       u.id, u.name, u.email, t.id, t.name, t.email,
		       t.id IS NOT NULL OR (a.resource_type = '` + ResourceSample + `'
		           AND EXISTS (SELECT 1 FROM samples s WHERE s.sample_id = a.resource_id))
		FROM (SELECT id FROM (` + ids + `) c ORDER BY id DESC LIMIT ` + limit + `) page
		JOIN audit_logs a ON a.id = page.id
		LEFT JOIN users u ON u.id = a.actor_id
		LEFT JOIN users t ON t.id = CASE WHEN a.resource_type = '` + ResourceUser + `' AND a.resource_id ~ '^[0-9]{1,18}$' THEN a.resource_id::bigint END
		ORDER BY a.id DESC`, args
}

// person returns nil when the outer join matched no account.
func person(id *int64, name, email *string) *Person {
	if id == nil {
		return nil
	}
	return &Person{ID: *id, Name: *name, Email: *email}
}

func scanItem(row pgx.CollectableRow) (Item, error) {
	var (
		it                      Item
		actorID, targetID       *int64
		actorName, actorEmail   *string
		targetName, targetEmail *string
	)
	err := row.Scan(&it.ID, &it.CreatedAt, &it.Action, &it.ResourceType, &it.ResourceID, &it.Metadata,
		&actorID, &actorName, &actorEmail, &targetID, &targetName, &targetEmail, &it.ResourceExists)
	it.Group = groupOf(it.Action)
	it.Actor = person(actorID, actorName, actorEmail)
	it.Target = person(targetID, targetName, targetEmail)
	return it, err
}

// List returns at most q.Limit rows, newest first.
func (s *PGStore) List(ctx context.Context, q Query) ([]Item, error) {
	sql, args := buildList(q)
	rows, _ := s.pool.Query(ctx, sql, args...) // a failed query surfaces from CollectRows
	items, err := pgx.CollectRows(rows, scanItem)
	if err != nil {
		return nil, fmt.Errorf("list audit logs: %w", err)
	}
	return items, nil
}
