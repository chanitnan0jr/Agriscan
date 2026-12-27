package samples

import (
	"context"
	"errors"
	"fmt"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/agriscan-pro/agriscan/backend/internal/audit"
	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
	"github.com/agriscan-pro/agriscan/backend/internal/testdb"
)

func TestPGStoreProcess(t *testing.T) {
	pool, dsn := testdb.New(t)
	ctx, cancel := context.WithTimeout(t.Context(), 30*time.Second)
	defer cancel()

	ns := fmt.Sprintf("IT-SPL-%d", time.Now().UnixNano())

	mustID := func(q string, args ...any) int64 {
		var id int64
		if err := pool.QueryRow(ctx, q, args...).Scan(&id); err != nil {
			t.Fatalf("seed (%s): %v", q, err)
		}
		return id
	}
	// Failure injection keyed by sample_id: "-LF-<state>" fails that state's log insert, "-UPF" fails any sample update,
	// "-AF" fails the audit insert, "-CF" fails at commit, "-RL" removes the row before the reload.
	if _, err := pool.Exec(ctx, fmt.Sprintf(`
		CREATE FUNCTION spl_log_fn() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN IF EXISTS (SELECT 1 FROM samples WHERE id = NEW.sample_id AND sample_id LIKE '%[1]s-LF-' || NEW.state || '%%') THEN RAISE EXCEPTION 'simulated log failure'; END IF; RETURN NEW; END $$;
		CREATE FUNCTION spl_upd_fn() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN IF NEW.sample_id LIKE '%[1]s-UPF%%' THEN RAISE EXCEPTION 'simulated update failure'; END IF; RETURN NEW; END $$;
		CREATE FUNCTION spl_audit_fn() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN IF NEW.resource_id LIKE '%[1]s-AF%%' THEN RAISE EXCEPTION 'simulated audit failure'; END IF; RETURN NEW; END $$;
		CREATE FUNCTION spl_commit_fn() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN IF NEW.resource_id LIKE '%[1]s-CF%%' THEN RAISE EXCEPTION 'simulated commit failure'; END IF; RETURN NULL; END $$;
		CREATE FUNCTION spl_reload_fn() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN IF NEW.resource_id LIKE '%[1]s-RL%%' THEN DELETE FROM samples WHERE sample_id = NEW.resource_id; END IF; RETURN NULL; END $$;
	`, ns)); err != nil {
		t.Fatalf("failure injection: %v", err)
	}
	for _, q := range []string{
		`CREATE TRIGGER trg_spl_log BEFORE INSERT ON sample_process_logs FOR EACH ROW EXECUTE FUNCTION spl_log_fn()`,
		`CREATE TRIGGER trg_spl_upd BEFORE UPDATE ON samples FOR EACH ROW EXECUTE FUNCTION spl_upd_fn()`,
		`CREATE TRIGGER trg_spl_audit BEFORE INSERT ON audit_logs FOR EACH ROW EXECUTE FUNCTION spl_audit_fn()`,
		`CREATE CONSTRAINT TRIGGER trg_spl_commit AFTER INSERT ON audit_logs DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION spl_commit_fn()`,
		`CREATE TRIGGER trg_spl_reload AFTER INSERT ON audit_logs FOR EACH ROW EXECUTE FUNCTION spl_reload_fn()`,
	} {
		if _, err := pool.Exec(ctx, q); err != nil {
			t.Fatalf("failure trigger (%s): %v", q, err)
		}
	}

	lower := strings.ToLower(ns)
	ownerA := mustID(`INSERT INTO users (email, name, role) VALUES ($1, 'Owner A', 'researcher') RETURNING id`, lower+"-a@lab.th")
	ownerB := mustID(`INSERT INTO users (email, name, role) VALUES ($1, 'Owner B', 'researcher') RETURNING id`, lower+"-b@lab.th")
	adminID := mustID(`INSERT INTO users (email, name, role) VALUES ($1, 'Admin P', 'administrator') RETURNING id`, lower+"-c@lab.th")
	nameless := mustID(`INSERT INTO users (email, name, role) VALUES ($1, '', 'administrator') RETURNING id`, lower+"-d@lab.th")
	scopeB := rbac.ScopeFilter{ActorID: ownerB, Scope: rbac.ScopeOwnSamples}
	scopeAdmin := rbac.ScopeFilter{ActorID: adminID, Scope: rbac.ScopeLabAllSamples}

	store := NewPGStore(pool)
	closedPool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatalf("closed pool: %v", err)
	}
	closedPool.Close()
	closed := NewPGStore(closedPool)

	create := func(id, status string) SampleDetail {
		t.Helper()
		d, err := store.CreateSample(ctx, CreateInput{SampleID: id, Fields: SampleFields{SubType: "Rice", Region: "C", Province: "P", Status: status}}, ownerA)
		if err != nil {
			t.Fatalf("create %s: %v", id, err)
		}
		return d
	}
	// seedRegistered inserts a registered sample directly so audit failure triggers do not fire on the seed.
	seedRegistered := func(id string) SampleDetail {
		t.Helper()
		dbID := mustID(`INSERT INTO samples (sample_id, sub_type, region, province, recorded_by_id) VALUES ($1, 'Rice', 'C', 'P', $2) RETURNING id`, id, ownerA)
		mustID(`INSERT INTO sample_process_logs (sample_id, state) VALUES ($1, 'registered') RETURNING id`, dbID)
		d, err := store.GetBySampleID(ctx, id)
		if err != nil {
			t.Fatalf("seed %s: %v", id, err)
		}
		return d
	}
	states := func(d SampleDetail) []string {
		out := make([]string, len(d.ProcessLogs))
		for i, l := range d.ProcessLogs {
			out[i] = l.State
		}
		return out
	}
	logCount := func(id string) int {
		var n int
		q := `SELECT COUNT(*) FROM sample_process_logs l JOIN samples s ON s.id = l.sample_id WHERE s.sample_id = $1`
		if err := pool.QueryRow(ctx, q, id).Scan(&n); err != nil {
			t.Fatalf("log count: %v", err)
		}
		return n
	}
	exists := func(id string) bool {
		var n int
		if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM samples WHERE sample_id = $1`, id).Scan(&n); err != nil {
			t.Fatalf("exists: %v", err)
		}
		return n == 1
	}
	step := func(d SampleDetail, state string) ProcessStepInput {
		return ProcessStepInput{State: state, ExpectedUpdatedAt: d.UpdatedAt}
	}

	t.Run("create registers the sample by the actor and a completed create also gets a completed step", func(t *testing.T) {
		pending := create(ns+"-C1", "pending")
		if got := states(pending); len(got) != 1 || got[0] != "registered" || pending.ProcessLogs[0].ConductedBy == nil || *pending.ProcessLogs[0].ConductedBy != "Owner A" ||
			pending.ProcessLogs[0].Notes != "" || pending.ProcessLogs[0].PerformedBy != "" || pending.ProcessLogs[0].CreatedAt.IsZero() {
			t.Fatalf("pending logs = %+v", pending.ProcessLogs)
		}
		done := create(ns+"-C2", "completed")
		if got := states(done); len(got) != 2 || got[0] != "registered" || got[1] != "completed" || done.ProcessLogs[1].Notes != autoCompletedNote {
			t.Fatalf("completed logs = %+v", done.ProcessLogs)
		}
	})

	t.Run("only one of several simultaneous approvals of the same step wins", func(t *testing.T) {
		id := ns + "-RACE"
		d := create(id, "pending")
		const callers = 4
		// Hold the row until every caller waits on it, so that they really overlap; the pool's name is the sample id.
		cfg, err := pgxpool.ParseConfig(dsn)
		if err != nil {
			t.Fatalf("race config: %v", err)
		}
		cfg.MaxConns = callers
		cfg.ConnConfig.RuntimeParams["application_name"] = id
		racePool, err := pgxpool.NewWithConfig(ctx, cfg)
		if err != nil {
			t.Fatalf("race pool: %v", err)
		}
		defer racePool.Close()
		hold, err := pool.Begin(ctx)
		if err != nil {
			t.Fatalf("hold: %v", err)
		}
		defer func() { _ = hold.Rollback(context.Background()) }()
		if _, err := hold.Exec(ctx, `SELECT 1 FROM samples WHERE sample_id = $1 FOR UPDATE`, id); err != nil {
			t.Fatalf("hold row: %v", err)
		}
		errs := make([]error, callers)
		var wg sync.WaitGroup
		for i := range callers {
			wg.Go(func() { _, errs[i] = NewPGStore(racePool).AdvanceProcess(ctx, id, scopeAdmin, step(d, "preparing")) })
		}
		for waiting := 0; waiting < callers; time.Sleep(5 * time.Millisecond) {
			if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM pg_stat_activity WHERE application_name = $1 AND wait_event_type = 'Lock'`, id).Scan(&waiting); err != nil {
				t.Fatalf("waiting callers: %v", err)
			}
		}
		if err := hold.Rollback(ctx); err != nil {
			t.Fatalf("release row: %v", err)
		}
		wg.Wait()
		won := 0
		for _, err := range errs {
			if err == nil {
				won++
			} else if !errors.Is(err, ErrVersionConflict) {
				t.Fatalf("loser error = %v, want ErrVersionConflict", err)
			}
		}
		if won != 1 || logCount(id) != 2 {
			t.Fatalf("winners = %d, logs = %d; want 1 and 2", won, logCount(id))
		}
	})

	t.Run("advance walks the six steps, maps status, records the actor and audits each step", func(t *testing.T) {
		id := ns + "-A1"
		d := create(id, "pending")
		wantStatus := map[string]string{"preparing": "in_progress", "prepared": "in_progress", "analyzing": "in_progress", "recorded": "in_progress", "completed": "completed"}
		for _, state := range []string{"preparing", "prepared", "analyzing", "recorded", "completed"} {
			in := step(d, state)
			in.TestID, in.Notes, in.PerformedBy = "T-"+state, "note "+state, "Tech "+state
			next, err := store.AdvanceProcess(ctx, id, scopeAdmin, in)
			if err != nil {
				t.Fatalf("advance %s: %v", state, err)
			}
			if next.Status != wantStatus[state] || *next.UpdatedByID != adminID || !next.UpdatedAt.After(d.UpdatedAt) || *next.RecordedByID != ownerA {
				t.Fatalf("after %s: %+v", state, next.SampleSummary)
			}
			last := next.ProcessLogs[len(next.ProcessLogs)-1]
			if last.State != state || last.TestID != "T-"+state || last.Notes != "note "+state || last.PerformedBy != "Tech "+state || *last.ConductedBy != "Admin P" {
				t.Fatalf("last log after %s = %+v", state, last)
			}
			d = next
		}
		if got := states(d); strings.Join(got, ",") != "registered,preparing,prepared,analyzing,recorded,completed" {
			t.Fatalf("timeline = %v", got)
		}
		var n int
		var meta map[string]any
		err := pool.QueryRow(ctx, `SELECT COUNT(*) FILTER (WHERE action = 'sample.process_step'), (array_agg(metadata ORDER BY id DESC))[1] FROM audit_logs WHERE resource_id = $1`, id).Scan(&n, &meta)
		process := meta["process"].(map[string]any)
		if err != nil || n != 5 || process["from"] != "recorded" || process["to"] != "completed" || meta["test_id"] != "T-completed" || meta["performed_by"] != "Tech completed" ||
			meta["fields"].(map[string]any)["status"].(map[string]any)["to"] != "completed" {
			t.Fatalf("audit n=%d meta=%v err=%v", n, meta, err)
		}
	})

	t.Run("advance rejects wrong order, a finished process, stale versions, missing and foreign samples", func(t *testing.T) {
		id := ns + "-A2"
		d := create(id, "pending")
		for _, state := range []string{"prepared", "registered", "completed"} {
			if _, err := store.AdvanceProcess(ctx, id, scopeAdmin, step(d, state)); !errors.Is(err, ErrProcessOutOfOrder) {
				t.Errorf("%s err = %v, want ErrProcessOutOfOrder", state, err)
			}
		}
		stale := step(d, "preparing")
		next, err := store.AdvanceProcess(ctx, id, scopeAdmin, stale)
		if err != nil {
			t.Fatalf("advance: %v", err)
		}
		if _, err := store.AdvanceProcess(ctx, id, scopeAdmin, stale); !errors.Is(err, ErrVersionConflict) {
			t.Errorf("stale err = %v, want ErrVersionConflict (checked before order)", err)
		}
		if _, err := store.AdvanceProcess(ctx, id, scopeAdmin, step(next, "preparing")); !errors.Is(err, ErrProcessOutOfOrder) {
			t.Errorf("repeat err = %v, want ErrProcessOutOfOrder", err)
		}
		done := create(ns+"-A2D", "completed")
		if _, err := store.AdvanceProcess(ctx, ns+"-A2D", scopeAdmin, step(done, "completed")); !errors.Is(err, ErrProcessComplete) {
			t.Errorf("after completed err = %v, want ErrProcessComplete", err)
		}
		if _, err := store.AdvanceProcess(ctx, ns+"-NOPE", scopeAdmin, step(d, "preparing")); !errors.Is(err, ErrNotFound) {
			t.Errorf("missing err = %v", err)
		}
		if _, err := store.AdvanceProcess(ctx, id, scopeB, step(next, "prepared")); !errors.Is(err, ErrScopeForbidden) {
			t.Errorf("foreign owner err = %v", err)
		}
		if _, err := store.AdvanceProcess(ctx, "bad\xff", scopeAdmin, step(d, "preparing")); err == nil || !strings.Contains(err.Error(), "lock sample") {
			t.Errorf("invalid UTF-8 id err = %v", err)
		}
		if logCount(id) != 2 {
			t.Errorf("rejected steps must not write logs, count = %d", logCount(id))
		}
	})

	t.Run("a sample without any step starts at registered", func(t *testing.T) {
		id := ns + "-A3"
		mustID(`INSERT INTO samples (sample_id, sub_type, region, province, recorded_by_id) VALUES ($1, 'Rice', 'C', 'P', $2) RETURNING id`, id, ownerA)
		d, err := store.GetBySampleID(ctx, id)
		if err != nil || len(d.ProcessLogs) != 0 {
			t.Fatalf("detail = %+v err=%v", d.ProcessLogs, err)
		}
		if _, err := store.AdvanceProcess(ctx, id, scopeAdmin, step(d, "preparing")); !errors.Is(err, ErrProcessOutOfOrder) {
			t.Errorf("skip err = %v", err)
		}
		got, err := store.AdvanceProcess(ctx, id, scopeAdmin, step(d, "registered"))
		if err != nil || got.Status != "pending" || len(got.ProcessLogs) != 1 {
			t.Fatalf("registered: %+v err=%v", got, err)
		}
	})

	t.Run("flagged survives step approval and unflagging restores the status of the latest step", func(t *testing.T) {
		id := ns + "-F1"
		d := create(id, "pending")
		flagOn, flagOff := true, false
		d, err := store.UpdateSample(ctx, id, scopeAdmin, SamplePatch{ExpectedUpdatedAt: d.UpdatedAt, Flagged: &flagOn})
		if err != nil || d.Status != "flagged" {
			t.Fatalf("flag: %+v err=%v", d.SampleSummary, err)
		}
		d, err = store.AdvanceProcess(ctx, id, scopeAdmin, step(d, "preparing"))
		if err != nil || d.Status != "flagged" || len(d.ProcessLogs) != 2 {
			t.Fatalf("advance while flagged: %+v err=%v", d.SampleSummary, err)
		}
		d, err = store.UpdateSample(ctx, id, scopeAdmin, SamplePatch{ExpectedUpdatedAt: d.UpdatedAt, Flagged: &flagOff})
		if err != nil || d.Status != "in_progress" {
			t.Fatalf("unflag: %+v err=%v", d.SampleSummary, err)
		}
	})

	t.Run("a write that completes the sample appends one completed step and never lags status", func(t *testing.T) {
		id := ns + "-S1"
		d := create(id, "pending")
		results := []ToxinResultInput{{Code: "AFB1", Value: "1.5"}}
		d, err := store.UpdateSample(ctx, id, scopeAdmin, SamplePatch{ExpectedUpdatedAt: d.UpdatedAt, Results: results})
		if err != nil || d.Status != "completed" || strings.Join(states(d), ",") != "registered,completed" || d.ProcessLogs[1].Notes != autoCompletedNote || *d.ProcessLogs[1].ConductedBy != "Admin P" {
			t.Fatalf("complete by results: %+v logs=%+v err=%v", d.SampleSummary, d.ProcessLogs, err)
		}
		d, err = store.UpdateSample(ctx, id, scopeAdmin, SamplePatch{ExpectedUpdatedAt: d.UpdatedAt, Results: results})
		if err != nil || len(d.ProcessLogs) != 2 {
			t.Fatalf("second write must not append: logs=%+v err=%v", d.ProcessLogs, err)
		}

		fid := ns + "-S2"
		f := create(fid, "pending")
		flagOn := true
		f, _ = store.UpdateSample(ctx, fid, scopeAdmin, SamplePatch{ExpectedUpdatedAt: f.UpdatedAt, Flagged: &flagOn})
		f, err = store.UpdateSample(ctx, fid, scopeAdmin, SamplePatch{ExpectedUpdatedAt: f.UpdatedAt, Results: results})
		if err != nil || f.Status != "flagged" || strings.Join(states(f), ",") != "registered,completed" {
			t.Fatalf("flagged write: %+v logs=%+v err=%v", f.SampleSummary, f.ProcessLogs, err)
		}
		flagOff := false
		f, err = store.UpdateSample(ctx, fid, scopeAdmin, SamplePatch{ExpectedUpdatedAt: f.UpdatedAt, Flagged: &flagOff})
		if err != nil || f.Status != "completed" || len(f.ProcessLogs) != 2 {
			t.Fatalf("unflag with results must restore completed: %+v logs=%+v err=%v", f.SampleSummary, f.ProcessLogs, err)
		}
	})

	t.Run("conducted_by falls back to the email, becomes null with the user, and logs cascade with the sample", func(t *testing.T) {
		id := ns + "-U1"
		d := create(id, "pending")
		d, err := store.AdvanceProcess(ctx, id, rbac.ScopeFilter{ActorID: nameless, Scope: rbac.ScopeLabAllSamples}, step(d, "preparing"))
		if err != nil || *d.ProcessLogs[1].ConductedBy != lower+"-d@lab.th" {
			t.Fatalf("email fallback: %+v err=%v", d.ProcessLogs, err)
		}
		if _, err := pool.Exec(ctx, `DELETE FROM users WHERE id = $1`, nameless); err != nil {
			t.Fatalf("delete user: %v", err)
		}
		d, err = store.GetBySampleID(ctx, id)
		if err != nil || d.ProcessLogs[1].ConductedBy != nil || d.ProcessLogs[1].State != "preparing" {
			t.Fatalf("deleted actor: %+v err=%v", d.ProcessLogs, err)
		}
		if _, err := pool.Exec(ctx, `DELETE FROM samples WHERE sample_id = $1`, id); err != nil || logCount(id) != 0 {
			t.Fatalf("cascade: count=%d err=%v", logCount(id), err)
		}
	})

	t.Run("migration 00003 backfills a timeline that matches each existing status", func(t *testing.T) {
		// The real migration files run in a throwaway schema inside a transaction that is always rolled back.
		tx, err := pool.Begin(ctx)
		if err != nil {
			t.Fatalf("begin: %v", err)
		}
		defer func() { _ = tx.Rollback(context.Background()) }()
		run := func(sql string) {
			t.Helper()
			if _, err := tx.Exec(ctx, sql); err != nil {
				t.Fatalf("exec: %v\n%s", err, sql)
			}
		}
		migration := func(name string) (up, down string) {
			t.Helper()
			raw, err := os.ReadFile("../../db/migrations/" + name)
			if err != nil {
				t.Fatalf("read migration: %v", err)
			}
			up, down, ok := strings.Cut(string(raw), "-- +goose Down")
			if !ok {
				t.Fatalf("%s has no Down section", name)
			}
			return up, down
		}
		run(`CREATE SCHEMA "` + ns + `"; SET LOCAL search_path TO "` + ns + `"`)
		initial, _ := migration("00001_initial_schema.sql")
		run(initial)
		run(`
			INSERT INTO users (id, email, name, role) VALUES (1, 'o@lab.th', 'Owner', 'researcher'), (2, 'e@lab.th', 'Editor', 'administrator');
			INSERT INTO samples (sample_id, sub_type, region, province, status, screening_result, recorded_by_id, updated_by_id, received_at, updated_at)
			SELECT v.id, 'Rice', 'C', 'P', v.status, v.screening, 1, 2, '2026-01-01T00:00:00Z', '2026-02-01T00:00:00Z'
			FROM (VALUES ('pending', 'pending', NULL), ('progress', 'in_progress', NULL), ('done', 'completed', NULL),
				('flag', 'flagged', NULL), ('flag-screened', 'flagged', 'negative'), ('flag-result', 'flagged', NULL)) AS v(id, status, screening);
			INSERT INTO mycotoxin_results (sample_id, toxin_code, value) SELECT id, 'AFB1', 1 FROM samples WHERE sample_id = 'flag-result'`)
		up, down := migration("00003_sample_process_logs.sql")
		run(up)

		want := map[string]string{
			"pending": "registered:1:2026-01-01", "progress": "registered:1:2026-01-01,preparing:2:2026-02-01", "done": "registered:1:2026-01-01,completed:2:2026-02-01",
			"flag": "registered:1:2026-01-01", "flag-screened": "registered:1:2026-01-01,completed:2:2026-02-01", "flag-result": "registered:1:2026-01-01,completed:2:2026-02-01",
		}
		for id, timeline := range want {
			var got string
			err := tx.QueryRow(ctx, `SELECT string_agg(l.state || ':' || l.conducted_by_id || ':' || to_char(l.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD'), ',' ORDER BY l.id)
				FROM sample_process_logs l JOIN samples s ON s.id = l.sample_id WHERE s.sample_id = $1`, id).Scan(&got)
			if err != nil || got != timeline {
				t.Errorf("%s timeline = %q err=%v, want %q", id, got, err, timeline)
			}
		}

		run(down)
		var left bool
		if err := tx.QueryRow(ctx, `SELECT to_regclass('sample_process_logs') IS NOT NULL`).Scan(&left); err != nil || left {
			t.Errorf("down must drop the table: left=%v err=%v", left, err)
		}
	})

	t.Run("failures roll back the whole write", func(t *testing.T) {
		for suffix, wantErr := range map[string]string{"-LF-registered": "insert process log", "-LF-completed": "sync process log"} {
			id := ns + suffix
			if _, err := store.CreateSample(ctx, CreateInput{SampleID: id, Fields: SampleFields{SubType: "Rice", Region: "C", Province: "P", Status: "completed"}}, ownerA); err == nil || !strings.Contains(err.Error(), wantErr) || exists(id) {
				t.Errorf("create %s err = %v (sample must roll back)", suffix, err)
			}
		}

		sid := ns + "-LF-completed-U"
		d := create(sid, "pending")
		patch := SamplePatch{ExpectedUpdatedAt: d.UpdatedAt, Region: Field[string]{Set: true, Value: strp("Changed")}, Results: []ToxinResultInput{{Code: "AFB1", Value: "1"}}}
		if _, err := store.UpdateSample(ctx, sid, scopeAdmin, patch); err == nil || !strings.Contains(err.Error(), "sync process log") {
			t.Errorf("update sync err = %v", err)
		}
		if got, _ := store.GetBySampleID(ctx, sid); got.Region != "C" || got.Status != "pending" || len(got.ProcessLogs) != 1 {
			t.Errorf("update must roll back: %+v", got.SampleSummary)
		}

		for suffix, wantErr := range map[string]string{
			"-LF-preparing": "insert process log", "-UPF": "update sample status", "-AF-P": "insert audit log",
			"-CF-P": "commit advance process tx", "-RL-P": "reload advance process",
		} {
			id := ns + suffix
			d := seedRegistered(id)
			if _, err := store.AdvanceProcess(ctx, id, scopeAdmin, step(d, "preparing")); err == nil || !strings.Contains(err.Error(), wantErr) {
				t.Errorf("%s err = %v, want %q", suffix, err, wantErr)
			}
		}
		if got, err := store.GetBySampleID(ctx, ns+"-AF-P"); err != nil || got.Status != "pending" || len(got.ProcessLogs) != 1 {
			t.Errorf("audit failure must roll back: %+v err=%v", got.SampleSummary, err)
		}
		if _, err := closed.AdvanceProcess(ctx, "X", scopeAdmin, ProcessStepInput{State: "preparing"}); err == nil || !strings.Contains(err.Error(), "begin advance process tx") {
			t.Errorf("begin err = %v", err)
		}
	})
}

func TestPGStoreProcessReversal(t *testing.T) {
	pool, dsn := testdb.New(t)
	ctx, cancel := context.WithTimeout(t.Context(), 40*time.Second)
	defer cancel()

	ns := fmt.Sprintf("IT-REV-%d", time.Now().UnixNano())
	mustID := func(q string, args ...any) int64 {
		var id int64
		if err := pool.QueryRow(ctx, q, args...).Scan(&id); err != nil {
			t.Fatalf("seed (%s): %v", q, err)
		}
		return id
	}
	if _, err := pool.Exec(ctx, fmt.Sprintf(`
		CREATE FUNCTION rev_del_fn() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN IF EXISTS (SELECT 1 FROM samples WHERE id = OLD.sample_id AND sample_id LIKE '%[1]s-DF%%') THEN RAISE EXCEPTION 'simulated delete failure'; END IF; RETURN OLD; END $$;
		CREATE FUNCTION rev_upd_fn() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN IF NEW.sample_id LIKE '%[1]s-UPF%%' THEN RAISE EXCEPTION 'simulated update failure'; END IF; RETURN NEW; END $$;
		CREATE FUNCTION rev_audit_fn() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN IF NEW.resource_id LIKE '%[1]s-AF%%' THEN RAISE EXCEPTION 'simulated audit failure'; END IF; RETURN NEW; END $$;
		CREATE FUNCTION rev_commit_fn() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN IF NEW.resource_id LIKE '%[1]s-CF%%' THEN RAISE EXCEPTION 'simulated commit failure'; END IF; RETURN NULL; END $$;
		CREATE FUNCTION rev_reload_fn() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN IF NEW.resource_id LIKE '%[1]s-RL%%' THEN DELETE FROM samples WHERE sample_id = NEW.resource_id; END IF; RETURN NULL; END $$;
		CREATE FUNCTION rev_read_fn() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN IF EXISTS (SELECT 1 FROM samples WHERE id = OLD.sample_id AND sample_id LIKE '%[1]s-RF%%') THEN ALTER TABLE sample_process_logs RENAME TO sample_process_logs_gone; END IF; RETURN OLD; END $$;
	`, ns)); err != nil {
		t.Fatalf("failure injection: %v", err)
	}
	for _, q := range []string{
		`CREATE TRIGGER trg_rev_del BEFORE DELETE ON sample_process_logs FOR EACH ROW EXECUTE FUNCTION rev_del_fn()`,
		`CREATE TRIGGER trg_rev_upd BEFORE UPDATE ON samples FOR EACH ROW EXECUTE FUNCTION rev_upd_fn()`,
		`CREATE TRIGGER trg_rev_audit BEFORE INSERT ON audit_logs FOR EACH ROW EXECUTE FUNCTION rev_audit_fn()`,
		`CREATE CONSTRAINT TRIGGER trg_rev_commit AFTER INSERT ON audit_logs DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION rev_commit_fn()`,
		`CREATE TRIGGER trg_rev_reload AFTER INSERT ON audit_logs FOR EACH ROW EXECUTE FUNCTION rev_reload_fn()`,
		`CREATE TRIGGER trg_rev_read AFTER DELETE ON sample_process_logs FOR EACH ROW EXECUTE FUNCTION rev_read_fn()`,
	} {
		if _, err := pool.Exec(ctx, q); err != nil {
			t.Fatalf("failure trigger (%s): %v", q, err)
		}
	}

	lower := strings.ToLower(ns)
	ownerA := mustID(`INSERT INTO users (email, name, role) VALUES ($1, 'Owner A', 'researcher') RETURNING id`, lower+"-a@lab.th")
	ownerB := mustID(`INSERT INTO users (email, name, role) VALUES ($1, 'Owner B', 'researcher') RETURNING id`, lower+"-b@lab.th")
	adminID := mustID(`INSERT INTO users (email, name, role) VALUES ($1, 'Admin P', 'administrator') RETURNING id`, lower+"-c@lab.th")
	scopeB := rbac.ScopeFilter{ActorID: ownerB, Scope: rbac.ScopeOwnSamples}
	scopeAdmin := rbac.ScopeFilter{ActorID: adminID, Scope: rbac.ScopeLabAllSamples}
	store := NewPGStore(pool)
	closedPool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatalf("closed pool: %v", err)
	}
	closedPool.Close()
	closed := NewPGStore(closedPool)

	create := func(id, status string) SampleDetail {
		t.Helper()
		d, err := store.CreateSample(ctx, CreateInput{SampleID: id, Fields: SampleFields{SubType: "Rice", Region: "C", Province: "P", Status: status}}, ownerA)
		if err != nil {
			t.Fatalf("create %s: %v", id, err)
		}
		return d
	}
	seedRegistered := func(id string) SampleDetail {
		t.Helper()
		dbID := mustID(`INSERT INTO samples (sample_id, sub_type, region, province, recorded_by_id) VALUES ($1, 'Rice', 'C', 'P', $2) RETURNING id`, id, ownerA)
		mustID(`INSERT INTO sample_process_logs (sample_id, state) VALUES ($1, 'registered') RETURNING id`, dbID)
		d, err := store.GetBySampleID(ctx, id)
		if err != nil {
			t.Fatalf("seed %s: %v", id, err)
		}
		return d
	}
	states := func(d SampleDetail) string {
		out := make([]string, len(d.ProcessLogs))
		for i, l := range d.ProcessLogs {
			out[i] = l.State
		}
		return strings.Join(out, ",")
	}
	logCount := func(id string) int {
		var n int
		if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM sample_process_logs l JOIN samples s ON s.id = l.sample_id WHERE s.sample_id = $1`, id).Scan(&n); err != nil {
			t.Fatalf("log count: %v", err)
		}
		return n
	}
	back := func(d SampleDetail, state, reason string) ProcessStepReversalInput {
		return ProcessStepReversalInput{State: state, Reason: reason, ExpectedUpdatedAt: d.UpdatedAt}
	}
	advance := func(d SampleDetail, state string) SampleDetail {
		t.Helper()
		next, err := store.AdvanceProcess(ctx, d.SampleID, scopeAdmin, ProcessStepInput{State: state, TestID: "T-" + state, Notes: "note " + state, PerformedBy: "Tech " + state, ExpectedUpdatedAt: d.UpdatedAt})
		if err != nil {
			t.Fatalf("advance %s: %v", state, err)
		}
		return next
	}

	t.Run("takes back the latest step, restores status from the remaining row, keeps results and writes the audit row", func(t *testing.T) {
		id := ns + "-B1"
		d := create(id, "pending")
		d = advance(d, "preparing")
		d = advance(d, "prepared")
		got, err := store.ReverseProcess(ctx, id, scopeAdmin, back(d, "prepared", "approved by mistake"))
		if err != nil || got.Status != "in_progress" || states(got) != "registered,preparing" || *got.UpdatedByID != adminID {
			t.Fatalf("reverse prepared: status=%s logs=%s err=%v", got.Status, states(got), err)
		}
		var meta map[string]any
		if err := pool.QueryRow(ctx, `SELECT metadata FROM audit_logs WHERE resource_id = $1 AND action = 'sample.process_step_back'`, id).Scan(&meta); err != nil {
			t.Fatalf("audit: %v", err)
		}
		removed := meta["removed"].(map[string]any)
		process := meta["process"].(map[string]any)
		if removed["state"] != "prepared" || removed["test_id"] != "T-prepared" || removed["notes"] != "note prepared" || removed["performed_by"] != "Tech prepared" ||
			removed["conducted_by_id"] != float64(adminID) || removed["created_at"] == nil || process["from"] != "prepared" || process["to"] != "preparing" ||
			meta["reason"] != "approved by mistake" {
			t.Fatalf("audit meta = %v", meta)
		}
		items, err := audit.NewPGStore(pool).List(ctx, audit.Query{ResourceType: "sample", ResourceID: id, Limit: 20})
		found := false
		for _, item := range items {
			if item.Action == audit.SampleProcessStepBack && item.ResourceID == id {
				found = true
			}
		}
		if err != nil || !found {
			t.Fatalf("sample ID search found=%v err=%v items=%d", found, err, len(items))
		}
	})

	t.Run("keeps the removed row and the reason whole in the audit copy", func(t *testing.T) {
		id := ns + "-LONG"
		notes := strings.Repeat("n", 4096)
		reason := strings.Repeat("r", 4096)
		testID := strings.Repeat("t", 100)
		performed := strings.Repeat("p", 255)
		d := create(id, "pending")
		d, err := store.AdvanceProcess(ctx, id, scopeAdmin, ProcessStepInput{State: "preparing", TestID: testID, Notes: notes, PerformedBy: performed, ExpectedUpdatedAt: d.UpdatedAt})
		if err != nil {
			t.Fatalf("advance: %v", err)
		}
		if _, err := store.ReverseProcess(ctx, id, scopeAdmin, back(d, "preparing", reason)); err != nil {
			t.Fatalf("reverse: %v", err)
		}
		var meta map[string]any
		if err := pool.QueryRow(ctx, `SELECT metadata FROM audit_logs WHERE resource_id = $1 AND action = 'sample.process_step_back'`, id).Scan(&meta); err != nil {
			t.Fatalf("audit: %v", err)
		}
		removed, _ := meta["removed"].(map[string]any)
		if removed["notes"] != notes || removed["test_id"] != testID || removed["performed_by"] != performed || meta["reason"] != reason {
			t.Fatalf("audit copy was shortened: notes=%d test_id=%d performed_by=%d reason=%d",
				len(fmt.Sprint(removed["notes"])), len(fmt.Sprint(removed["test_id"])), len(fmt.Sprint(removed["performed_by"])), len(fmt.Sprint(meta["reason"])))
		}
	})

	t.Run("taking back completed after a jump from registered returns to registered, not recorded", func(t *testing.T) {
		id := ns + "-J1"
		d := create(id, "pending")
		results := []ToxinResultInput{{Code: "AFB1", Value: "1.5"}}
		d, err := store.UpdateSample(ctx, id, scopeAdmin, SamplePatch{ExpectedUpdatedAt: d.UpdatedAt, Results: results, ScreeningResult: Field[string]{Set: true, Value: strp("negative")}})
		if err != nil || d.Status != "completed" || states(d) != "registered,completed" || len(d.MycotoxinResults) != 1 || d.ScreeningResult == nil {
			t.Fatalf("complete by results: %+v logs=%s err=%v", d.SampleSummary, states(d), err)
		}
		got, err := store.ReverseProcess(ctx, id, scopeAdmin, back(d, "completed", "results stay"))
		if err != nil || got.Status != "pending" || states(got) != "registered" || len(got.MycotoxinResults) != 1 || got.MycotoxinResults[0].Value != "1.5" || got.ScreeningResult == nil || *got.ScreeningResult != "negative" {
			t.Fatalf("after jump reverse: %+v logs=%s results=%+v screening=%v err=%v", got.SampleSummary, states(got), got.MycotoxinResults, got.ScreeningResult, err)
		}
	})

	t.Run("recording results again writes completed, and approving step by step also reaches completed", func(t *testing.T) {
		id := ns + "-J2"
		d := create(id, "pending")
		results := []ToxinResultInput{{Code: "AFB1", Value: "2"}}
		d, err := store.UpdateSample(ctx, id, scopeAdmin, SamplePatch{ExpectedUpdatedAt: d.UpdatedAt, Results: results})
		if err != nil {
			t.Fatalf("results: %v", err)
		}
		d, err = store.ReverseProcess(ctx, id, scopeAdmin, back(d, "completed", "take back auto"))
		if err != nil {
			t.Fatalf("reverse: %v", err)
		}
		again, err := store.UpdateSample(ctx, id, scopeAdmin, SamplePatch{ExpectedUpdatedAt: d.UpdatedAt, Results: results})
		if err != nil || again.Status != "completed" || states(again) != "registered,completed" {
			t.Fatalf("results again: status=%s logs=%s err=%v", again.Status, states(again), err)
		}

		sid := ns + "-J3"
		s := create(sid, "pending")
		s, err = store.UpdateSample(ctx, sid, scopeAdmin, SamplePatch{ExpectedUpdatedAt: s.UpdatedAt, Results: results})
		if err != nil {
			t.Fatalf("seed results: %v", err)
		}
		s, err = store.ReverseProcess(ctx, sid, scopeAdmin, back(s, "completed", "walk instead"))
		if err != nil {
			t.Fatalf("reverse walk: %v", err)
		}
		for _, state := range []string{"preparing", "prepared", "analyzing", "recorded", "completed"} {
			s = advance(s, state)
		}
		if s.Status != "completed" || states(s) != "registered,preparing,prepared,analyzing,recorded,completed" || len(s.MycotoxinResults) != 1 {
			t.Fatalf("walk after reverse: status=%s logs=%s results=%d", s.Status, states(s), len(s.MycotoxinResults))
		}
	})

	t.Run("editing fields or clearing a flag does not put a taken-back completed step back", func(t *testing.T) {
		id := ns + "-E1"
		d := create(id, "pending")
		results := []ToxinResultInput{{Code: "AFB1", Value: "1"}}
		d, err := store.UpdateSample(ctx, id, scopeAdmin, SamplePatch{ExpectedUpdatedAt: d.UpdatedAt, Results: results})
		if err != nil {
			t.Fatalf("results: %v", err)
		}
		d, err = store.ReverseProcess(ctx, id, scopeAdmin, back(d, "completed", "hold"))
		if err != nil {
			t.Fatalf("reverse: %v", err)
		}
		edited, err := store.UpdateSample(ctx, id, scopeAdmin, SamplePatch{ExpectedUpdatedAt: d.UpdatedAt, Region: Field[string]{Set: true, Value: strp("Changed")}})
		if err != nil || edited.Status != "pending" || states(edited) != "registered" || edited.Region != "Changed" || len(edited.MycotoxinResults) != 1 {
			t.Fatalf("edit without results: status=%s logs=%s region=%s err=%v", edited.Status, states(edited), edited.Region, err)
		}

		fid := ns + "-E2"
		f := create(fid, "pending")
		flagOn, flagOff := true, false
		f, err = store.UpdateSample(ctx, fid, scopeAdmin, SamplePatch{ExpectedUpdatedAt: f.UpdatedAt, Results: results, Flagged: &flagOn})
		if err != nil || f.Status != "flagged" || states(f) != "registered,completed" {
			t.Fatalf("flag with results: %+v logs=%s err=%v", f.SampleSummary, states(f), err)
		}
		f, err = store.ReverseProcess(ctx, fid, scopeAdmin, back(f, "completed", "flag stays"))
		if err != nil || f.Status != "flagged" || states(f) != "registered" {
			t.Fatalf("reverse while flagged: status=%s logs=%s err=%v", f.Status, states(f), err)
		}
		cleared, err := store.UpdateSample(ctx, fid, scopeAdmin, SamplePatch{ExpectedUpdatedAt: f.UpdatedAt, Flagged: &flagOff})
		if err != nil || cleared.Status != "pending" || states(cleared) != "registered" || len(cleared.MycotoxinResults) != 1 {
			t.Fatalf("unflag after reverse: status=%s logs=%s err=%v", cleared.Status, states(cleared), err)
		}
	})

	t.Run("flagged stays flagged when a later step is taken back", func(t *testing.T) {
		id := ns + "-F1"
		d := create(id, "pending")
		d = advance(d, "preparing")
		flagOn := true
		d, err := store.UpdateSample(ctx, id, scopeAdmin, SamplePatch{ExpectedUpdatedAt: d.UpdatedAt, Flagged: &flagOn})
		if err != nil {
			t.Fatalf("flag: %v", err)
		}
		got, err := store.ReverseProcess(ctx, id, scopeAdmin, back(d, "preparing", "still flagged"))
		if err != nil || got.Status != "flagged" || states(got) != "registered" {
			t.Fatalf("flagged reverse: status=%s logs=%s err=%v", got.Status, states(got), err)
		}
	})

	t.Run("rejects registered, a stale latest step, stale versions, missing and foreign samples", func(t *testing.T) {
		id := ns + "-R1"
		d := create(id, "pending")
		if _, err := store.ReverseProcess(ctx, id, scopeAdmin, back(d, "registered", "no")); !errors.Is(err, ErrProcessAtStart) {
			t.Errorf("registered err = %v, want ErrProcessAtStart", err)
		}
		d = advance(d, "preparing")
		if _, err := store.ReverseProcess(ctx, id, scopeAdmin, back(d, "registered", "no")); !errors.Is(err, ErrProcessOutOfOrder) {
			t.Errorf("wrong state err = %v, want ErrProcessOutOfOrder", err)
		}
		stale := back(d, "preparing", "stale")
		next, err := store.ReverseProcess(ctx, id, scopeAdmin, stale)
		if err != nil {
			t.Fatalf("reverse: %v", err)
		}
		if _, err := store.ReverseProcess(ctx, id, scopeAdmin, stale); !errors.Is(err, ErrVersionConflict) {
			t.Errorf("stale err = %v, want ErrVersionConflict", err)
		}
		if _, err := store.ReverseProcess(ctx, ns+"-NOPE", scopeAdmin, back(d, "preparing", "x")); !errors.Is(err, ErrNotFound) {
			t.Errorf("missing err = %v", err)
		}
		d2 := advance(create(ns+"-R2", "pending"), "preparing")
		if _, err := store.ReverseProcess(ctx, ns+"-R2", scopeB, back(d2, "preparing", "x")); !errors.Is(err, ErrScopeForbidden) {
			t.Errorf("foreign owner err = %v", err)
		}
		if _, err := store.ReverseProcess(ctx, "bad\xff", scopeAdmin, back(d, "preparing", "x")); err == nil || !strings.Contains(err.Error(), "lock sample") {
			t.Errorf("invalid UTF-8 id err = %v", err)
		}
		if logCount(id) != 1 || next.Status != "pending" {
			t.Errorf("rejected reverse must not write, count=%d status=%s", logCount(id), next.Status)
		}
	})

	t.Run("the only step of a sample stays although it is not registered", func(t *testing.T) {
		id := ns + "-ONE"
		d := seedRegistered(id)
		if _, err := pool.Exec(ctx, `UPDATE sample_process_logs SET state = 'analyzing' WHERE sample_id = (SELECT id FROM samples WHERE sample_id = $1)`, id); err != nil {
			t.Fatal(err)
		}
		if _, err := store.ReverseProcess(ctx, id, scopeAdmin, back(d, "analyzing", "wrong")); !errors.Is(err, ErrProcessAtStart) {
			t.Errorf("only step err = %v, want ErrProcessAtStart", err)
		}
		got, err := store.GetBySampleID(ctx, id)
		if err != nil || states(got) != "analyzing" || got.Status != d.Status || !got.UpdatedAt.Equal(d.UpdatedAt) {
			t.Errorf("refused take-back changed the sample: %s %s %v", states(got), got.Status, err)
		}
	})

	t.Run("a concurrent next-step approval wins and the reverse of the old latest step is refused", func(t *testing.T) {
		id := ns + "-RACE"
		d := create(id, "pending")
		d = advance(d, "preparing")
		cfg, err := pgxpool.ParseConfig(dsn)
		if err != nil {
			t.Fatalf("race config: %v", err)
		}
		cfg.MaxConns = 2
		cfg.ConnConfig.RuntimeParams["application_name"] = id
		racePool, err := pgxpool.NewWithConfig(ctx, cfg)
		if err != nil {
			t.Fatalf("race pool: %v", err)
		}
		defer racePool.Close()
		hold, err := pool.Begin(ctx)
		if err != nil {
			t.Fatalf("hold: %v", err)
		}
		defer func() { _ = hold.Rollback(context.Background()) }()
		if _, err := hold.Exec(ctx, `SELECT 1 FROM samples WHERE sample_id = $1 FOR UPDATE`, id); err != nil {
			t.Fatalf("hold row: %v", err)
		}
		var reverseErr, advanceErr error
		var wg sync.WaitGroup
		wg.Go(func() {
			_, reverseErr = NewPGStore(racePool).ReverseProcess(ctx, id, scopeAdmin, back(d, "preparing", "race"))
		})
		wg.Go(func() {
			_, advanceErr = NewPGStore(racePool).AdvanceProcess(ctx, id, scopeAdmin, ProcessStepInput{State: "prepared", ExpectedUpdatedAt: d.UpdatedAt})
		})
		for waiting := 0; waiting < 2; time.Sleep(5 * time.Millisecond) {
			if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM pg_stat_activity WHERE application_name = $1 AND wait_event_type = 'Lock'`, id).Scan(&waiting); err != nil {
				t.Fatalf("waiting callers: %v", err)
			}
		}
		if err := hold.Rollback(ctx); err != nil {
			t.Fatalf("release row: %v", err)
		}
		wg.Wait()
		got, err := store.GetBySampleID(ctx, id)
		if err != nil {
			t.Fatalf("reload: %v", err)
		}
		switch {
		case reverseErr == nil && advanceErr == nil:
			t.Fatal("both reverse and advance succeeded")
		case reverseErr == nil:
			if !errors.Is(advanceErr, ErrVersionConflict) && !errors.Is(advanceErr, ErrProcessOutOfOrder) {
				t.Fatalf("advance loser = %v", advanceErr)
			}
			if states(got) != "registered" {
				t.Fatalf("reverse won, logs=%s", states(got))
			}
		case advanceErr == nil:
			if !errors.Is(reverseErr, ErrVersionConflict) && !errors.Is(reverseErr, ErrProcessOutOfOrder) {
				t.Fatalf("reverse loser = %v", reverseErr)
			}
			if states(got) != "registered,preparing,prepared" {
				t.Fatalf("advance won, logs=%s", states(got))
			}
		default:
			t.Fatalf("both failed: reverse=%v advance=%v", reverseErr, advanceErr)
		}
	})

	t.Run("failures roll back the whole reverse", func(t *testing.T) {
		for suffix, wantErr := range map[string]string{
			"-DF": "delete process log", "-RF": "read remaining process step", "-UPF": "update sample status", "-AF": "insert audit log",
			"-CF": "commit reverse process tx", "-RL": "reload reverse process",
		} {
			id := ns + suffix
			seedRegistered(id)
			mustID(`INSERT INTO sample_process_logs (sample_id, state) SELECT id, 'preparing' FROM samples WHERE sample_id = $1 RETURNING id`, id)
			d, err := store.GetBySampleID(ctx, id)
			if err != nil {
				t.Fatalf("reload seed %s: %v", suffix, err)
			}
			if _, err := store.ReverseProcess(ctx, id, scopeAdmin, back(d, "preparing", "fail")); err == nil || !strings.Contains(err.Error(), wantErr) {
				t.Errorf("%s err = %v, want %q", suffix, err, wantErr)
			}
		}
		if got, err := store.GetBySampleID(ctx, ns+"-AF"); err != nil || got.Status != "pending" || logCount(ns+"-AF") != 2 || states(got) != "registered,preparing" {
			t.Errorf("audit failure must roll back: %+v logs=%s count=%d err=%v", got.SampleSummary, states(got), logCount(ns+"-AF"), err)
		}
		if _, err := closed.ReverseProcess(ctx, "X", scopeAdmin, ProcessStepReversalInput{State: "preparing", Reason: "x"}); err == nil || !strings.Contains(err.Error(), "begin reverse process tx") {
			t.Errorf("begin err = %v", err)
		}
		tx, err := pool.Begin(ctx)
		if err != nil {
			t.Fatalf("begin remaining-step tx: %v", err)
		}
		if err := tx.Rollback(ctx); err != nil {
			t.Fatalf("rollback remaining-step tx: %v", err)
		}
		if _, err := latestProcessState(ctx, tx, 1); err == nil || !strings.Contains(err.Error(), "read remaining process step") {
			t.Errorf("closed tx remaining step err = %v", err)
		}
	})
}
