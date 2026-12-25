package samples

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
)

type auditRow struct {
	Actor    int64
	Action   string
	Metadata map[string]any
}

func TestPGStoreWrites(t *testing.T) {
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

	ns := fmt.Sprintf("IT-SMW-%d", time.Now().UnixNano())
	t.Cleanup(func() {
		bg := context.Background()
		for _, on := range []string{"trg_smw_audit ON audit_logs", "trg_smw_commit ON audit_logs", "trg_smw_reload ON audit_logs", "trg_smw_delete ON samples"} {
			_, _ = pool.Exec(bg, "DROP TRIGGER IF EXISTS "+on)
		}
		_, _ = pool.Exec(bg, `DROP FUNCTION IF EXISTS smw_audit_fn(), smw_commit_fn(), smw_reload_fn(), smw_delete_fn()`)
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
	mustExec := func(q string) {
		if _, err := pool.Exec(ctx, q); err != nil {
			t.Fatalf("exec (%s): %v", q, err)
		}
	}
	seed := func(sampleID string, owner int64) int64 {
		return mustID(`INSERT INTO samples (sample_id, sub_type, region, province, recorded_by_id, updated_by_id) VALUES ($1, 'Rice', 'Central', 'Bangkok', $2, $2) RETURNING id`, sampleID, owner)
	}
	audits := func(sampleID string) []auditRow {
		rows, err := pool.Query(ctx, `SELECT COALESCE(actor_id, 0), action, metadata FROM audit_logs WHERE resource_id = $1 ORDER BY id`, sampleID)
		if err != nil {
			t.Fatalf("audit query: %v", err)
		}
		defer rows.Close()
		var out []auditRow
		for rows.Next() {
			var a auditRow
			if err := rows.Scan(&a.Actor, &a.Action, &a.Metadata); err != nil {
				t.Fatalf("audit scan: %v", err)
			}
			out = append(out, a)
		}
		return out
	}
	exists := func(sampleID string) bool {
		var n int
		if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM samples WHERE sample_id = $1`, sampleID).Scan(&n); err != nil {
			t.Fatalf("exists: %v", err)
		}
		return n == 1
	}

	ownerA := mustID(`INSERT INTO users (email, name, role) VALUES ($1, 'Writer A', 'researcher') RETURNING id`, strings.ToLower(ns)+"-a@lab.th")
	ownerB := mustID(`INSERT INTO users (email, name, role) VALUES ($1, 'Writer B', 'researcher') RETURNING id`, strings.ToLower(ns)+"-b@lab.th")
	adminID := mustID(`INSERT INTO users (email, name, role) VALUES ($1, 'Admin W', 'administrator') RETURNING id`, strings.ToLower(ns)+"-c@lab.th")
	scopeA := rbac.ScopeFilter{ActorID: ownerA, Scope: rbac.ScopeOwnSamples}
	scopeB := rbac.ScopeFilter{ActorID: ownerB, Scope: rbac.ScopeOwnSamples}
	scopeAdmin := rbac.ScopeFilter{ActorID: adminID, Scope: rbac.ScopeLabAllSamples}

	// Failure injection keyed by sample_id prefix: -AF audit insert fails, -CF commit fails, -RL row vanishes before reload, -DF delete fails.
	mustExec(fmt.Sprintf(`
		CREATE OR REPLACE FUNCTION smw_audit_fn() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN IF NEW.resource_id LIKE '%[1]s-AF%%' THEN RAISE EXCEPTION 'simulated audit failure'; END IF; RETURN NEW; END $$;
		CREATE OR REPLACE FUNCTION smw_commit_fn() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN IF NEW.resource_id LIKE '%[1]s-CF%%' THEN RAISE EXCEPTION 'simulated commit failure'; END IF; RETURN NULL; END $$;
		CREATE OR REPLACE FUNCTION smw_reload_fn() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN IF NEW.resource_id LIKE '%[1]s-RL%%' THEN DELETE FROM samples WHERE sample_id = NEW.resource_id; END IF; RETURN NULL; END $$;
		CREATE OR REPLACE FUNCTION smw_delete_fn() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN IF OLD.sample_id LIKE '%[1]s-DF%%' THEN RAISE EXCEPTION 'simulated delete failure'; END IF; RETURN OLD; END $$;
	`, ns))
	// One statement per call: a transaction that locks two tables here can deadlock with packages testing in parallel.
	for _, q := range []string{
		`CREATE TRIGGER trg_smw_audit BEFORE INSERT ON audit_logs FOR EACH ROW EXECUTE FUNCTION smw_audit_fn()`,
		`CREATE CONSTRAINT TRIGGER trg_smw_commit AFTER INSERT ON audit_logs DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION smw_commit_fn()`,
		`CREATE TRIGGER trg_smw_reload AFTER INSERT ON audit_logs FOR EACH ROW EXECUTE FUNCTION smw_reload_fn()`,
		`CREATE TRIGGER trg_smw_delete BEFORE DELETE ON samples FOR EACH ROW EXECUTE FUNCTION smw_delete_fn()`,
	} {
		mustExec(q)
	}

	store := NewPGStore(pool)
	closedPool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatalf("closed pool: %v", err)
	}
	closedPool.Close()
	closed := NewPGStore(closedPool)

	collected := time.Date(2026, 3, 4, 0, 0, 0, 0, time.UTC)
	baseFields := SampleFields{
		FoodFeedType: strp("food"), SubType: "Rice", Region: "Central", Province: "Bangkok", District: "Chatuchak", CollectionDate: &collected,
		Purpose: strp("research"), CollectedBy: strp("Collector"), ScreeningResult: strp("positive"), Status: "completed",
	}
	create := func(id string, in CreateInput) (SampleDetail, error) {
		in.SampleID = id
		in.Fields = baseFields
		return store.CreateSample(ctx, in, ownerA)
	}

	t.Run("create persists exact decimals, owner, audit, and never invents collection_date", func(t *testing.T) {
		id := ns + "-C1"
		d, err := create(id, CreateInput{Results: []ToxinResultInput{{Code: "AFB1", Value: "0.00001"}, {Code: "DON", Value: "0", IsBelowLOD: true}, {Code: "OTA", Value: "0"}}})
		if err != nil {
			t.Fatalf("CreateSample: %v", err)
		}
		if d.SampleID != id || *d.RecordedByID != ownerA || *d.UpdatedByID != ownerA || *d.CollectionDate != "2026-03-04" || d.Status != "completed" || d.TestedToxinCount != 3 || d.PositiveToxinCount != 1 {
			t.Fatalf("detail = %+v", d.SampleSummary)
		}
		vals := map[string]MycotoxinResult{}
		for _, r := range d.MycotoxinResults {
			vals[r.ToxinCode] = r
		}
		if vals["AFB1"].Value != "0.00001" || vals["DON"].Value != "0" || !vals["DON"].IsBelowLOD || vals["OTA"].IsBelowLOD {
			t.Fatalf("results = %+v", vals)
		}
		a := audits(id)
		if len(a) != 1 || a[0].Actor != ownerA || a[0].Action != "sample.create" {
			t.Fatalf("audit = %+v", a)
		}
		fields := a[0].Metadata["fields"].(map[string]any)
		if fields["sub_type"].(map[string]any)["to"] != "Rice" || a[0].Metadata["results"].(map[string]any)["DON"].(map[string]any)["to"] != "<LOD" {
			t.Fatalf("audit metadata = %v", a[0].Metadata)
		}

		bare, err := store.CreateSample(ctx, CreateInput{SampleID: ns + "-C2", Fields: SampleFields{SubType: "Corn", Region: "N", Province: "P", Status: "pending"}}, ownerB)
		if err != nil || bare.CollectionDate != nil || bare.MycotoxinResults == nil && len(bare.MycotoxinResults) != 0 {
			t.Fatalf("bare create: %+v err=%v", bare, err)
		}
	})

	t.Run("generated IDs increment per prefix and ignore other prefixes", func(t *testing.T) {
		prefix := ns + "-GEN-2026-"
		mustExec(fmt.Sprintf(`INSERT INTO samples (sample_id, sub_type, region, province) VALUES ('%[1]s009', 'x', 'x', 'x'), ('%[1]s0100', 'x', 'x', 'x'), ('%[1]sABC', 'x', 'x', 'x'), ('%[1]sx-5', 'x', 'x', 'x')`, prefix))
		var ids []string
		for range 2 {
			d, err := create("", CreateInput{IDPrefix: prefix})
			if err != nil {
				t.Fatalf("generated create: %v", err)
			}
			ids = append(ids, d.SampleID)
		}
		if ids[0] != prefix+"101" || ids[1] != prefix+"102" {
			t.Fatalf("generated IDs = %v, want %s101,%s102", ids, prefix, prefix)
		}
		fresh, err := create("", CreateInput{IDPrefix: ns + "-FRESH-2026-"})
		if err != nil || fresh.SampleID != ns+"-FRESH-2026-001" {
			t.Fatalf("fresh namespace = %q err=%v", fresh.SampleID, err)
		}
	})

	t.Run("create failures roll back and map to domain errors", func(t *testing.T) {
		if _, err := create(ns+"-C1", CreateInput{}); !errors.Is(err, ErrDuplicateSampleID) {
			t.Errorf("duplicate err = %v", err)
		}
		if _, err := create(ns+"-BADUTF\xff", CreateInput{}); err == nil || !strings.Contains(err.Error(), "insert sample") {
			t.Errorf("invalid UTF-8 err = %v", err)
		}
		badVal := ns + "-BADVAL"
		if _, err := create(badVal, CreateInput{Results: []ToxinResultInput{{Code: "AFB1", Value: "abc"}}}); err == nil || !strings.Contains(err.Error(), "upsert mycotoxin results") || exists(badVal) {
			t.Errorf("bad value err = %v (sample must roll back)", err)
		}
		if _, err := create("", CreateInput{IDPrefix: "bad\xff"}); err == nil || !strings.Contains(err.Error(), "lock sample id prefix") {
			t.Errorf("lock err = %v", err)
		}
		if _, err := create("", CreateInput{IDPrefix: "("}); err == nil || !strings.Contains(err.Error(), "read max sample sequence") {
			t.Errorf("max seq err = %v", err)
		}
		af := ns + "-AF-CREATE"
		if _, err := create(af, CreateInput{}); err == nil || !strings.Contains(err.Error(), "insert audit log") || exists(af) {
			t.Errorf("audit failure err = %v (sample must roll back)", err)
		}
		cf := ns + "-CF-CREATE"
		if _, err := create(cf, CreateInput{}); err == nil || !strings.Contains(err.Error(), "commit create sample tx") || exists(cf) {
			t.Errorf("commit failure err = %v", err)
		}
		rl := ns + "-RL-CREATE"
		if _, err := create(rl, CreateInput{}); err == nil || !strings.Contains(err.Error(), "reload create sample") {
			t.Errorf("reload err = %v", err)
		}
		if _, err := closed.CreateSample(ctx, CreateInput{SampleID: "X", Fields: baseFields}, ownerA); err == nil || !strings.Contains(err.Error(), "begin create sample tx") {
			t.Errorf("begin err = %v", err)
		}
	})

	t.Run("update applies a partial patch, preserves owner, audits the diff and rejects stale versions", func(t *testing.T) {
		id := ns + "-U1"
		first, err := create(id, CreateInput{Results: []ToxinResultInput{{Code: "AFB1", Value: "1.5"}, {Code: "DON", Value: "0.00001"}}})
		if err != nil {
			t.Fatalf("seed: %v", err)
		}
		patch := SamplePatch{
			ExpectedUpdatedAt: first.UpdatedAt,
			Region:            Field[string]{Set: true, Value: strp("North")},
			Purpose:           Field[string]{Set: true},
			CollectionDate:    Field[time.Time]{Set: true},
			Results:           []ToxinResultInput{{Code: "AFB1", Value: "0", IsBelowLOD: true}, {Code: "DON", Value: "0.00001"}, {Code: "FB1", Value: "2.25"}},
		}
		got, err := store.UpdateSample(ctx, id, scopeA, patch)
		if err != nil {
			t.Fatalf("UpdateSample: %v", err)
		}
		if got.Region != "North" || got.Purpose != nil || got.CollectionDate != nil || got.Province != "Bangkok" || *got.RecordedByID != ownerA ||
			*got.UpdatedByID != ownerA || !got.UpdatedAt.After(first.UpdatedAt) || !got.ReceivedAt.Equal(first.ReceivedAt) || got.Status != "completed" {
			t.Fatalf("updated = %+v", got.SampleSummary)
		}
		res := map[string]MycotoxinResult{}
		for _, r := range got.MycotoxinResults {
			res[r.ToxinCode] = r
		}
		if len(res) != 3 || !res["AFB1"].IsBelowLOD || res["DON"].Value != "0.00001" || res["FB1"].Value != "2.25" {
			t.Fatalf("results = %+v", res)
		}
		a := audits(id)
		if len(a) != 2 || a[1].Action != "sample.update" {
			t.Fatalf("audit = %+v", a)
		}
		fields := a[1].Metadata["fields"].(map[string]any)
		results := a[1].Metadata["results"].(map[string]any)
		if len(fields) != 3 || len(results) != 2 || fields["region"].(map[string]any)["from"] != "Central" || fields["collection_date"].(map[string]any)["to"] != nil ||
			results["AFB1"].(map[string]any)["from"] != "1.5" || results["AFB1"].(map[string]any)["to"] != "<LOD" || results["FB1"].(map[string]any)["from"] != nil {
			t.Fatalf("audit diff = %s (the unchanged DON must be omitted)", mustJSON(a[1].Metadata))
		}

		if _, err := store.UpdateSample(ctx, id, scopeA, patch); !errors.Is(err, ErrVersionConflict) {
			t.Errorf("stale update err = %v, want ErrVersionConflict", err)
		}
		flagged := true
		admin, err := store.UpdateSample(ctx, id, scopeAdmin, SamplePatch{ExpectedUpdatedAt: got.UpdatedAt, Flagged: &flagged})
		if err != nil || admin.Status != "flagged" || *admin.UpdatedByID != adminID || *admin.RecordedByID != ownerA {
			t.Fatalf("admin update: %+v err=%v", admin.SampleSummary, err)
		}
	})

	t.Run("update removes named results, keeps the rest and the status, and audits what was removed", func(t *testing.T) {
		id := ns + "-R1"
		first, err := create(id, CreateInput{Results: []ToxinResultInput{{Code: "AFB1", Value: "0.00001"}, {Code: "DON", Value: "0", IsBelowLOD: true}, {Code: "OTA", Value: "3"}}})
		if err != nil {
			t.Fatalf("seed: %v", err)
		}
		mustExec(fmt.Sprintf(`UPDATE mycotoxin_results SET unit = 'ppb', notes = 'old run' WHERE sample_id = %d AND toxin_code = 'AFB1'`, first.ID))
		got, err := store.UpdateSample(ctx, id, scopeA, SamplePatch{
			ExpectedUpdatedAt: first.UpdatedAt, Results: []ToxinResultInput{{Code: "OTA", Value: "4"}}, Removed: []string{"AFB1", "DON", "FB1"},
		})
		if err != nil {
			t.Fatalf("UpdateSample: %v", err)
		}
		if len(got.MycotoxinResults) != 1 || got.MycotoxinResults[0].ToxinCode != "OTA" || got.MycotoxinResults[0].Value != "4" || got.Status != "completed" || !got.UpdatedAt.After(first.UpdatedAt) {
			t.Fatalf("after removal = %+v results=%+v", got.SampleSummary, got.MycotoxinResults)
		}
		want := map[string]any{
			"fields": map[string]any{},
			"results": map[string]any{
				"AFB1": map[string]any{"from": "0.00001", "to": nil}, "DON": map[string]any{"from": "<LOD", "to": nil}, "OTA": map[string]any{"from": "3", "to": "4"},
			},
			"result_units": map[string]any{"AFB1": "ppb"}, "result_notes": map[string]any{"AFB1": "old run"},
		}
		if a := audits(id); len(a) != 2 || a[1].Action != "sample.update" || !reflect.DeepEqual(a[1].Metadata, want) {
			t.Fatalf("audit = %s (FB1 was never stored and must be left out)", mustJSON(a))
		}

		last, err := store.UpdateSample(ctx, id, scopeA, SamplePatch{ExpectedUpdatedAt: got.UpdatedAt, Removed: []string{"OTA"}})
		if err != nil || len(last.MycotoxinResults) != 0 || last.TestedToxinCount != 0 || last.Status != "completed" || len(last.ProcessLogs) != len(first.ProcessLogs) {
			t.Fatalf("after the last result went = %+v logs=%d err=%v", last.SampleSummary, len(last.ProcessLogs), err)
		}
		if meta := audits(id)[2].Metadata; len(meta) != 2 {
			t.Fatalf("audit of a default result = %s, want only fields and results", mustJSON(meta))
		}
		if _, err := store.UpdateSample(ctx, id, scopeA, SamplePatch{ExpectedUpdatedAt: got.UpdatedAt, Removed: []string{"OTA"}}); !errors.Is(err, ErrVersionConflict) {
			t.Errorf("stale removal err = %v, want ErrVersionConflict", err)
		}
	})

	t.Run("a removal does not happen without its audit row", func(t *testing.T) {
		id := ns + "-AF-R"
		dbID := seed(id, ownerA)
		mustExec(fmt.Sprintf(`INSERT INTO mycotoxin_results (sample_id, toxin_code, value) VALUES (%d, 'AFB1', 1)`, dbID))
		before, err := store.GetBySampleID(ctx, id)
		if err != nil {
			t.Fatalf("seed: %v", err)
		}
		patch := SamplePatch{ExpectedUpdatedAt: before.UpdatedAt, Removed: []string{"AFB1"}}
		if _, err := store.UpdateSample(ctx, id, scopeA, patch); err == nil || !strings.Contains(err.Error(), "insert audit log") {
			t.Errorf("audit failure err = %v", err)
		}
		patch.Removed = []string{"bad\xff"}
		if _, err := store.UpdateSample(ctx, id, scopeA, patch); err == nil || !strings.Contains(err.Error(), "remove mycotoxin results") {
			t.Errorf("invalid UTF-8 code err = %v", err)
		}
		if after, err := store.GetBySampleID(ctx, id); err != nil || len(after.MycotoxinResults) != 1 {
			t.Errorf("results after a rolled back removal = %+v err=%v", after.MycotoxinResults, err)
		}
	})

	t.Run("update enforces existence and DataScope under lock", func(t *testing.T) {
		id := ns + "-U2"
		seed(id, ownerA)
		stamp := time.Now()
		if _, err := store.UpdateSample(ctx, ns+"-NOPE", scopeA, SamplePatch{ExpectedUpdatedAt: stamp}); !errors.Is(err, ErrNotFound) {
			t.Errorf("missing err = %v", err)
		}
		if _, err := store.UpdateSample(ctx, id, scopeB, SamplePatch{ExpectedUpdatedAt: stamp}); !errors.Is(err, ErrScopeForbidden) {
			t.Errorf("foreign owner err = %v", err)
		}
		if _, err := store.UpdateSample(ctx, "bad\xff", scopeA, SamplePatch{}); err == nil || !strings.Contains(err.Error(), "lock sample") {
			t.Errorf("invalid UTF-8 id err = %v", err)
		}
		if _, err := closed.UpdateSample(ctx, id, scopeA, SamplePatch{}); err == nil || !strings.Contains(err.Error(), "begin update sample tx") {
			t.Errorf("begin err = %v", err)
		}
	})

	t.Run("update failures roll back", func(t *testing.T) {
		var dbUpdated time.Time
		fresh := func(suffix string) (string, SamplePatch) {
			id := ns + suffix
			seed(id, ownerA)
			if err := pool.QueryRow(ctx, `SELECT updated_at FROM samples WHERE sample_id = $1`, id).Scan(&dbUpdated); err != nil {
				t.Fatalf("read updated_at: %v", err)
			}
			return id, SamplePatch{ExpectedUpdatedAt: dbUpdated, Region: Field[string]{Set: true, Value: strp("Changed")}}
		}
		unchanged := func(id string) {
			t.Helper()
			var region string
			if err := pool.QueryRow(ctx, `SELECT region FROM samples WHERE sample_id = $1`, id).Scan(&region); err != nil || region != "Central" {
				t.Errorf("%s region = %q err=%v, want rolled back", id, region, err)
			}
		}

		id, p := fresh("-U3")
		p.Region.Value = strp(strings.Repeat("r", 101))
		if _, err := store.UpdateSample(ctx, id, scopeA, p); err == nil || !strings.Contains(err.Error(), "update sample") {
			t.Errorf("too-long region err = %v", err)
		}
		unchanged(id)

		id, p = fresh("-U4")
		p.Results = []ToxinResultInput{{Code: "AFB1", Value: "abc"}}
		if _, err := store.UpdateSample(ctx, id, scopeA, p); err == nil || !strings.Contains(err.Error(), "upsert mycotoxin results") {
			t.Errorf("bad toxin value err = %v", err)
		}
		unchanged(id)

		id, p = fresh("-U5")
		p.Results = []ToxinResultInput{{Code: "bad\xff", Value: "1"}}
		if _, err := store.UpdateSample(ctx, id, scopeA, p); err == nil || !strings.Contains(err.Error(), "upsert mycotoxin results") {
			t.Errorf("invalid toxin code err = %v", err)
		}

		for suffix, wantErr := range map[string]string{"-AF-U": "insert audit log", "-CF-U": "commit update sample tx", "-RL-U": "reload update sample"} {
			id, p = fresh(suffix)
			if _, err := store.UpdateSample(ctx, id, scopeA, p); err == nil || !strings.Contains(err.Error(), wantErr) {
				t.Errorf("%s err = %v, want %q", suffix, err, wantErr)
			}
		}
		id = ns + "-AF-U"
		unchanged(id)
	})

	t.Run("delete cascades results, audits the last values, and enforces scope", func(t *testing.T) {
		id := ns + "-D1"
		if _, err := create(id, CreateInput{Results: []ToxinResultInput{{Code: "AFB1", Value: "1"}, {Code: "DON", Value: "2"}, {Code: "OTA", IsBelowLOD: true, Value: "0"}}}); err != nil {
			t.Fatalf("seed: %v", err)
		}
		if err := store.DeleteSample(ctx, id, scopeB); !errors.Is(err, ErrScopeForbidden) || !exists(id) {
			t.Fatalf("foreign delete err = %v", err)
		}
		if err := store.DeleteSample(ctx, id, scopeAdmin); err != nil {
			t.Fatalf("DeleteSample: %v", err)
		}
		var orphans int
		if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM mycotoxin_results r WHERE NOT EXISTS (SELECT 1 FROM samples s WHERE s.id = r.sample_id)`).Scan(&orphans); err != nil || orphans != 0 || exists(id) {
			t.Fatalf("cascade: exists=%v orphans=%d err=%v", exists(id), orphans, err)
		}
		a := audits(id)
		if len(a) != 2 || a[1].Action != "sample.delete" || a[1].Actor != adminID || !reflect.DeepEqual(a[1].Metadata["results_deleted"], map[string]any{"AFB1": "1", "DON": "2", "OTA": "<LOD"}) ||
			a[1].Metadata["fields"].(map[string]any)["province"].(map[string]any)["from"] != "Bangkok" {
			t.Fatalf("audit = %+v", a)
		}
		if err := store.DeleteSample(ctx, id, scopeAdmin); !errors.Is(err, ErrNotFound) {
			t.Errorf("second delete err = %v", err)
		}
	})

	t.Run("the delete audit row is a full copy of the sample", func(t *testing.T) {
		id := ns + "-D2"
		long := strings.Repeat("ก", 4096)
		fields := baseFields
		fields.AdditionalInfo = &long
		created, err := store.CreateSample(ctx, CreateInput{SampleID: id, Fields: fields, Results: []ToxinResultInput{{Code: "AFB1", Value: "0.00001"}, {Code: "DON", IsBelowLOD: true, Value: "0"}}}, ownerA)
		if err != nil {
			t.Fatalf("seed: %v", err)
		}
		mustExec(fmt.Sprintf(`UPDATE mycotoxin_results SET unit = 'ng_g', notes = 'second run' WHERE sample_id = %d AND toxin_code = 'AFB1'`, created.ID))
		mustExec(fmt.Sprintf(`INSERT INTO sample_process_logs (sample_id, state, test_id, notes, performed_by) VALUES (%d, 'completed', 'T-9', 'no account', 'Nok')`, created.ID))
		if err := store.DeleteSample(ctx, id, scopeAdmin); err != nil {
			t.Fatalf("DeleteSample: %v", err)
		}

		meta := audits(id)[1].Metadata
		from := func(field string) any {
			entry, _ := meta["fields"].(map[string]any)[field].(map[string]any)
			return entry["from"]
		}
		if from("additional_info") != long || from("recorded_by_id") != float64(ownerA) ||
			from("received_at") != created.ReceivedAt.UTC().Format(time.RFC3339Nano) || from("created_at") != created.CreatedAt.UTC().Format(time.RFC3339Nano) {
			t.Fatalf("fields = %s", mustJSON(meta["fields"]))
		}
		if _, set := meta["fields"].(map[string]any)["sample_type"]; set {
			t.Fatalf("unset fields must be left out: %s", mustJSON(meta["fields"]))
		}
		if !reflect.DeepEqual(meta["results_deleted"], map[string]any{"AFB1": "0.00001", "DON": "<LOD"}) ||
			!reflect.DeepEqual(meta["result_units"], map[string]any{"AFB1": "ng_g"}) || !reflect.DeepEqual(meta["result_notes"], map[string]any{"AFB1": "second run"}) {
			t.Fatalf("results = %s", mustJSON(meta))
		}
		logs, _ := meta["process_logs"].([]any)
		if len(logs) != 3 {
			t.Fatalf("process_logs = %s, want registered, completed and the inserted step", mustJSON(meta["process_logs"]))
		}
		first, last := logs[0].(map[string]any), logs[2].(map[string]any)
		at, err := time.Parse(time.RFC3339, first["created_at"].(string))
		if err != nil || !at.Equal(created.ProcessLogs[0].CreatedAt) || first["state"] != "registered" || first["conducted_by_id"] != float64(ownerA) {
			t.Fatalf("first step = %s err=%v", mustJSON(first), err)
		}
		if _, set := last["conducted_by_id"]; set || last["test_id"] != "T-9" || last["notes"] != "no account" || last["performed_by"] != "Nok" {
			t.Fatalf("last step = %s", mustJSON(last))
		}
	})

	t.Run("a deleted sample without results or steps leaves no empty lists", func(t *testing.T) {
		id := ns + "-D3"
		seed(id, ownerA)
		if err := store.DeleteSample(ctx, id, scopeA); err != nil {
			t.Fatalf("DeleteSample: %v", err)
		}
		meta := audits(id)[0].Metadata
		if len(meta) != 2 || meta["fields"] == nil || !reflect.DeepEqual(meta["results_deleted"], map[string]any{}) {
			t.Fatalf("metadata = %s", mustJSON(meta))
		}
	})

	t.Run("delete failures roll back", func(t *testing.T) {
		for suffix, wantErr := range map[string]string{"-DF": "delete sample", "-AF-D": "insert audit log", "-CF-D": "commit delete sample tx"} {
			id := ns + suffix
			seed(id, ownerA)
			if err := store.DeleteSample(ctx, id, scopeAdmin); err == nil || !strings.Contains(err.Error(), wantErr) || !exists(id) {
				t.Errorf("%s err = %v (sample must remain)", suffix, err)
			}
		}
		if err := closed.DeleteSample(ctx, "X", scopeAdmin); err == nil || !strings.Contains(err.Error(), "begin delete sample tx") {
			t.Errorf("begin err = %v", err)
		}
	})
}

func mustJSON(v any) string {
	b, _ := json.Marshal(v)
	return string(b)
}
