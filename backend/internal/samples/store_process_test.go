package samples

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
)

func TestPGStoreProcess(t *testing.T) {
	dsn := cmp.Or(strings.TrimSpace(os.Getenv("DATABASE_URL")), "postgres://agriscan:agriscan@127.0.0.1:5436/agriscan?sslmode=disable")
	ctx, cancel := context.WithTimeout(t.Context(), 30*time.Second)
	defer cancel()

	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Skipf("skipping PG integration test (pool create): %v", err)
	}
	t.Cleanup(pool.Close)
	if err := pool.Ping(ctx); err != nil {
		t.Skipf("skipping PG integration test (db unreachable): %v", err)
	}

	ns := fmt.Sprintf("IT-SPL-%d", time.Now().UnixNano())
	t.Cleanup(func() {
		bg := context.Background()
		for _, on := range []string{"trg_spl_log ON sample_process_logs", "trg_spl_upd ON samples", "trg_spl_audit ON audit_logs", "trg_spl_commit ON audit_logs", "trg_spl_reload ON audit_logs"} {
			_, _ = pool.Exec(bg, "DROP TRIGGER IF EXISTS "+on)
		}
		_, _ = pool.Exec(bg, `DROP FUNCTION IF EXISTS spl_log_fn(), spl_upd_fn(), spl_audit_fn(), spl_commit_fn(), spl_reload_fn()`)
		_, _ = pool.Exec(bg, `DELETE FROM samples WHERE sample_id LIKE $1`, ns+"%")
		_, _ = pool.Exec(bg, `DELETE FROM audit_logs WHERE resource_id LIKE $1`, ns+"%")
		_, _ = pool.Exec(bg, `DELETE FROM users WHERE email LIKE $1`, strings.ToLower(ns)+"%")
	})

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
		CREATE OR REPLACE FUNCTION spl_log_fn() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN IF EXISTS (SELECT 1 FROM samples WHERE id = NEW.sample_id AND sample_id LIKE '%[1]s-LF-' || NEW.state || '%%') THEN RAISE EXCEPTION 'simulated log failure'; END IF; RETURN NEW; END $$;
		CREATE OR REPLACE FUNCTION spl_upd_fn() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN IF NEW.sample_id LIKE '%[1]s-UPF%%' THEN RAISE EXCEPTION 'simulated update failure'; END IF; RETURN NEW; END $$;
		CREATE OR REPLACE FUNCTION spl_audit_fn() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN IF NEW.resource_id LIKE '%[1]s-AF%%' THEN RAISE EXCEPTION 'simulated audit failure'; END IF; RETURN NEW; END $$;
		CREATE OR REPLACE FUNCTION spl_commit_fn() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN IF NEW.resource_id LIKE '%[1]s-CF%%' THEN RAISE EXCEPTION 'simulated commit failure'; END IF; RETURN NULL; END $$;
		CREATE OR REPLACE FUNCTION spl_reload_fn() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN IF NEW.resource_id LIKE '%[1]s-RL%%' THEN DELETE FROM samples WHERE sample_id = NEW.resource_id; END IF; RETURN NULL; END $$;
	`, ns)); err != nil {
		t.Fatalf("failure injection: %v", err)
	}
	// One statement per call: a transaction that locks two tables here can deadlock with packages testing in parallel.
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
		// Hold the row until every caller waits on it, so that they really overlap; the pool's name tells them apart from other tests.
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
