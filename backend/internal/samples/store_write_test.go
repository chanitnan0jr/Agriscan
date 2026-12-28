package samples

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
	"github.com/agriscan-pro/agriscan/backend/internal/testdb"
)

type auditRow struct {
	Actor    int64
	Action   string
	Metadata map[string]any
}

func TestPGStoreWrites(t *testing.T) {
	pool, dsn := testdb.New(t)
	ctx, cancel := context.WithTimeout(t.Context(), 30*time.Second)
	defer cancel()

	ns := fmt.Sprintf("IT-SMW-%d", time.Now().UnixNano())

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
		CREATE FUNCTION smw_audit_fn() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN IF NEW.resource_id LIKE '%[1]s-AF%%' THEN RAISE EXCEPTION 'simulated audit failure'; END IF; RETURN NEW; END $$;
		CREATE FUNCTION smw_commit_fn() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN IF NEW.resource_id LIKE '%[1]s-CF%%' THEN RAISE EXCEPTION 'simulated commit failure'; END IF; RETURN NULL; END $$;
		CREATE FUNCTION smw_reload_fn() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN IF NEW.resource_id LIKE '%[1]s-RL%%' THEN DELETE FROM samples WHERE sample_id = NEW.resource_id; END IF; RETURN NULL; END $$;
		CREATE FUNCTION smw_delete_fn() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN IF OLD.sample_id LIKE '%[1]s-DF%%' THEN RAISE EXCEPTION 'simulated delete failure'; END IF; RETURN OLD; END $$;
	`, ns))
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

	t.Run("generated IDs skip numbers of deleted samples and never reuse them", func(t *testing.T) {
		gen := func(prefix string) string {
			t.Helper()
			d, err := create("", CreateInput{IDPrefix: prefix})
			if err != nil {
				t.Fatalf("generated create %s: %v", prefix, err)
			}
			return d.SampleID
		}
		wantID := func(prefix, suffix string) {
			t.Helper()
			if got := gen(prefix); got != prefix+suffix {
				t.Fatalf("generated ID = %q, want %s", got, prefix+suffix)
			}
		}

		newest := ns + "-SKIP1-2026-"
		wantID(newest, "001")
		wantID(newest, "002")
		wantID(newest, "003")
		if err := store.DeleteSample(ctx, newest+"003", scopeAdmin); err != nil {
			t.Fatalf("DeleteSample newest: %v", err)
		}
		wantID(newest, "004")

		bulk := ns + "-SKIP2-2026-"
		wantID(bulk, "001")
		wantID(bulk, "002")
		wantID(bulk, "003")
		if err := store.DeleteSamples(ctx, []string{bulk + "002", bulk + "003"}, scopeAdmin); err != nil {
			t.Fatalf("DeleteSamples: %v", err)
		}
		wantID(bulk, "004")

		trap := ns + "-SKIP3-2026-"
		wantID(trap, "001")
		if _, err := create(trap+"9999", CreateInput{}); err != nil {
			t.Fatalf("typed 9999: %v", err)
		}
		if err := store.DeleteSample(ctx, trap+"9999", scopeAdmin); err != nil {
			t.Fatalf("DeleteSample 9999: %v", err)
		}
		wantID(trap, "002")

		reach := ns + "-SKIP4-2026-"
		wantID(reach, "001")
		if _, err := create(reach+"003", CreateInput{}); err != nil {
			t.Fatalf("typed 003: %v", err)
		}
		if err := store.DeleteSample(ctx, reach+"003", scopeAdmin); err != nil {
			t.Fatalf("DeleteSample 003: %v", err)
		}
		wantID(reach, "002")
		wantID(reach, "004")

		zeros := ns + "-SKIP5-2026-"
		wantID(zeros, "001")
		wantID(zeros, "002")
		if _, err := create(zeros+"3", CreateInput{}); err != nil {
			t.Fatalf("typed 3: %v", err)
		}
		if err := store.DeleteSample(ctx, zeros+"3", scopeAdmin); err != nil {
			t.Fatalf("DeleteSample 3: %v", err)
		}
		wantID(zeros, "004")

		padded := ns + "-SKIP6-2026-"
		wantID(padded, "001")
		wantID(padded, "002")
		if _, err := create(padded+"0003", CreateInput{}); err != nil {
			t.Fatalf("typed 0003: %v", err)
		}
		if err := store.DeleteSample(ctx, padded+"0003", scopeAdmin); err != nil {
			t.Fatalf("DeleteSample 0003: %v", err)
		}
		wantID(padded, "004")

		odd := ns + "-SKIP7-2026-"
		wantID(odd, "001")
		if _, err := create(odd+"0000000002", CreateInput{}); err != nil {
			t.Fatalf("typed ten digits: %v", err)
		}
		if err := store.DeleteSample(ctx, odd+"0000000002", scopeAdmin); err != nil {
			t.Fatalf("DeleteSample ten digits: %v", err)
		}
		wantID(odd, "002")
		if _, err := create(odd+"ABC", CreateInput{}); err != nil {
			t.Fatalf("typed other text: %v", err)
		}
		if err := store.DeleteSample(ctx, odd+"ABC", scopeAdmin); err != nil {
			t.Fatalf("DeleteSample other text: %v", err)
		}
		wantID(odd, "003")

		other := ns + "-SKIP8-2026-"
		foreign := ns + "-OTHER-2026-"
		wantID(other, "001")
		if _, err := create(foreign+"002", CreateInput{}); err != nil {
			t.Fatalf("typed other prefix: %v", err)
		}
		if err := store.DeleteSample(ctx, foreign+"002", scopeAdmin); err != nil {
			t.Fatalf("DeleteSample other prefix: %v", err)
		}
		wantID(other, "002")

		logs := ns + "-SKIP9-2026-"
		wantID(logs, "001")
		mustExec(fmt.Sprintf(`INSERT INTO audit_logs (action, resource_type, resource_id) VALUES ('sample.update', 'sample', '%s002')`, logs))
		mustExec(fmt.Sprintf(`INSERT INTO audit_logs (action, resource_type, resource_id) VALUES ('sample.delete', 'user', '%s002')`, logs))
		wantID(logs, "002")

		typed := ns + "-SKIPA-2026-"
		wantID(typed, "001")
		if err := store.DeleteSample(ctx, typed+"001", scopeAdmin); err != nil {
			t.Fatalf("DeleteSample typed reuse: %v", err)
		}
		reused, err := create(typed+"001", CreateInput{})
		if err != nil || reused.SampleID != typed+"001" {
			t.Fatalf("typed reuse of deleted ID = %+v err=%v", reused.SampleSummary, err)
		}

		mustExec(`ALTER TABLE audit_logs RENAME TO audit_logs_hidden`)
		_, failErr := create("", CreateInput{IDPrefix: ns + "-SKIPB-2026-"})
		mustExec(`ALTER TABLE audit_logs_hidden RENAME TO audit_logs`)
		if failErr == nil || !strings.Contains(failErr.Error(), "read deleted sample sequence") {
			t.Errorf("deleted seq err = %v", failErr)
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

func TestPGStoreDeleteSamples(t *testing.T) {
	pool, dsn := testdb.New(t)
	ctx, cancel := context.WithTimeout(t.Context(), 30*time.Second)
	defer cancel()
	ns := fmt.Sprintf("IT-SMD-%d", time.Now().UnixNano())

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
	seedUser := func(suffix, name, role string) int64 {
		return mustID(`INSERT INTO users (email, name, role) VALUES ($1, $2, $3) RETURNING id`, strings.ToLower(ns+suffix)+"@lab.th", name, role)
	}
	ownerA := seedUser("-a", "Owner A", "researcher")
	ownerB := seedUser("-b", "Owner B", "researcher")
	adminID := seedUser("-admin", "Admin", "administrator")
	scopeAdmin := rbac.ScopeFilter{ActorID: adminID, Scope: rbac.ScopeLabAllSamples}
	scopeB := rbac.ScopeFilter{ActorID: ownerB, Scope: rbac.ScopeOwnSamples}

	seed := func(sampleID string, owner int64) int64 {
		return mustID(`INSERT INTO samples (sample_id, sub_type, region, province, recorded_by_id, updated_by_id) VALUES ($1, 'Rice', 'Central', 'Bangkok', $2, $2) RETURNING id`, sampleID, owner)
	}
	exists := func(sampleID string) bool {
		var n int
		if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM samples WHERE sample_id = $1`, sampleID).Scan(&n); err != nil {
			t.Fatalf("exists: %v", err)
		}
		return n == 1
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

	// Failure injection keyed by sample_id prefix.
	mustExec(fmt.Sprintf(`
		CREATE FUNCTION smd_audit_fn() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN IF NEW.resource_id LIKE '%[1]s-AF%%' THEN RAISE EXCEPTION 'simulated audit failure'; END IF; RETURN NEW; END $$;
		CREATE FUNCTION smd_commit_fn() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN IF NEW.resource_id LIKE '%[1]s-CF%%' THEN RAISE EXCEPTION 'simulated commit failure'; END IF; RETURN NULL; END $$;
		CREATE FUNCTION smd_delete_fn() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN IF OLD.sample_id LIKE '%[1]s-DF%%' THEN RAISE EXCEPTION 'simulated delete failure'; END IF; RETURN OLD; END $$;
	`, ns))
	for _, q := range []string{
		`CREATE TRIGGER trg_smd_audit BEFORE INSERT ON audit_logs FOR EACH ROW EXECUTE FUNCTION smd_audit_fn()`,
		`CREATE CONSTRAINT TRIGGER trg_smd_commit AFTER INSERT ON audit_logs DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION smd_commit_fn()`,
		`CREATE TRIGGER trg_smd_delete BEFORE DELETE ON samples FOR EACH ROW EXECUTE FUNCTION smd_delete_fn()`,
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
	fields := SampleFields{
		FoodFeedType: strp("food"), SubType: "Rice", Region: "Central", Province: "Bangkok", District: "Chatuchak", CollectionDate: &collected,
		Purpose: strp("research"), CollectedBy: strp("Collector"), ScreeningResult: strp("positive"), AdditionalInfo: strp("note"), Status: "completed",
	}

	t.Run("deletes every named sample with full audit copies, leaves others and cascades results", func(t *testing.T) {
		a, err := store.CreateSample(ctx, CreateInput{SampleID: ns + "-BULK-A", Fields: fields, Results: []ToxinResultInput{
			{Code: "AFB1", Value: "0.00001"}, {Code: "DON", Value: "0", IsBelowLOD: true},
		}}, ownerA)
		if err != nil {
			t.Fatalf("create A: %v", err)
		}
		b, err := store.CreateSample(ctx, CreateInput{SampleID: ns + "-BULK-B", Fields: fields, Results: []ToxinResultInput{{Code: "OTA", Value: "3"}}}, ownerB)
		if err != nil {
			t.Fatalf("create B: %v", err)
		}
		if _, err := store.CreateSample(ctx, CreateInput{SampleID: ns + "-BULK-KEEP", Fields: fields, Results: []ToxinResultInput{{Code: "FB1", Value: "2"}}}, ownerA); err != nil {
			t.Fatalf("create keep: %v", err)
		}
		mustExec(fmt.Sprintf(`UPDATE mycotoxin_results SET unit = 'ng_g', notes = 'second run' WHERE sample_id = %d AND toxin_code = 'AFB1'`, a.ID))
		mustExec(fmt.Sprintf(`INSERT INTO sample_process_logs (sample_id, state, test_id, notes, performed_by) VALUES (%d, 'preparing', 'T-9', 'note', 'Nok')`, b.ID))

		ids := []string{ns + "-BULK-B", ns + "-BULK-A", ns + "-BULK-B"}
		if err := store.DeleteSamples(ctx, ids, scopeAdmin); err != nil {
			t.Fatalf("DeleteSamples: %v", err)
		}
		for _, id := range []string{ns + "-BULK-A", ns + "-BULK-B"} {
			if exists(id) {
				t.Errorf("%s still exists", id)
			}
			a := audits(id)
			if len(a) != 2 || a[1].Actor != adminID || a[1].Action != "sample.delete" {
				t.Fatalf("%s audit = %+v", id, a)
			}
			meta := a[1].Metadata
			if meta["fields"].(map[string]any)["province"].(map[string]any)["from"] != "Bangkok" || meta["results_deleted"] == nil {
				t.Fatalf("%s delete metadata = %s", id, mustJSON(meta))
			}
		}
		metaA := audits(ns + "-BULK-A")[1].Metadata
		if !reflect.DeepEqual(metaA["results_deleted"], map[string]any{"AFB1": "0.00001", "DON": "<LOD"}) ||
			!reflect.DeepEqual(metaA["result_units"], map[string]any{"AFB1": "ng_g"}) || !reflect.DeepEqual(metaA["result_notes"], map[string]any{"AFB1": "second run"}) {
			t.Fatalf("A results metadata = %s", mustJSON(metaA))
		}
		logs, _ := audits(ns + "-BULK-B")[1].Metadata["process_logs"].([]any)
		if len(logs) != 3 {
			t.Fatalf("B process_logs = %s", mustJSON(audits(ns + "-BULK-B")[1].Metadata["process_logs"]))
		}
		var orphans int
		if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM (SELECT sample_id FROM mycotoxin_results UNION ALL SELECT sample_id FROM sample_process_logs) r WHERE NOT EXISTS (SELECT 1 FROM samples s WHERE s.id = r.sample_id)`).Scan(&orphans); err != nil || orphans != 0 {
			t.Fatalf("cascade orphans = %d err=%v", orphans, err)
		}
		if !exists(ns+"-BULK-KEEP") || len(audits(ns+"-BULK-KEEP")) != 1 {
			t.Fatalf("untouched sample changed or lost its create audit")
		}
	})

	t.Run("a missing ID cancels the whole delete and reports every missing ID in request order", func(t *testing.T) {
		e1, e2 := ns+"-MISS-E1", ns+"-MISS-E2"
		m1, m2 := ns+"-MISS-1", ns+"-MISS-2"
		seed(e1, ownerA)
		seed(e2, ownerA)
		err := store.DeleteSamples(ctx, []string{m2, e1, m1, e2}, scopeAdmin)
		var missing *MissingSamplesError
		if !errors.As(err, &missing) || !errors.Is(err, ErrNotFound) || !slices.Equal(missing.IDs, []string{m2, m1}) || !strings.Contains(err.Error(), m2) || !strings.Contains(err.Error(), m1) {
			t.Fatalf("missing err = %v (%+v)", err, missing)
		}
		if !exists(e1) || !exists(e2) || len(audits(e1)) != 0 || len(audits(e2)) != 0 {
			t.Fatalf("missing ID must delete nothing or log nothing: e1=%v e2=%v audits=%v/%v", exists(e1), exists(e2), audits(e1), audits(e2))
		}
	})

	t.Run("checks scope under lock and reports query, context and begin failures", func(t *testing.T) {
		id := ns + "-SCOPE"
		seed(id, ownerA)
		if err := store.DeleteSamples(ctx, []string{id}, scopeB); !errors.Is(err, ErrScopeForbidden) || !exists(id) || len(audits(id)) != 0 {
			t.Fatalf("foreign scope err = %v exists=%v audits=%v", err, exists(id), audits(id))
		}
		if err := store.DeleteSamples(ctx, []string{"bad\x00id"}, scopeAdmin); err == nil || !strings.Contains(err.Error(), "lock samples") || !exists(id) {
			t.Fatalf("NUL ID err = %v", err)
		}
		canceled, stop := context.WithCancel(ctx)
		stop()
		if err := store.DeleteSamples(canceled, []string{id}, scopeAdmin); !errors.Is(err, context.Canceled) || !exists(id) {
			t.Fatalf("canceled err = %v exists=%v", err, exists(id))
		}
		if err := closed.DeleteSamples(ctx, []string{id}, scopeAdmin); err == nil || !strings.Contains(err.Error(), "begin delete samples tx") {
			t.Fatalf("closed pool err = %v", err)
		}
	})

	t.Run("locks the lowest id first, whatever the request says, and reports a sample that vanished before its lock", func(t *testing.T) {
		// The first sample has the lower id, but comes last by name and, once updated, in the table: only ORDER BY id puts it first.
		first, second := ns+"-VAN-Z", ns+"-VAN-A"
		seed(first, ownerA)
		seed(second, ownerA)
		mustExec(fmt.Sprintf(`UPDATE samples SET district = 'moved' WHERE sample_id = '%s'`, first))
		cfg, err := pgxpool.ParseConfig(dsn)
		if err != nil {
			t.Fatalf("race config: %v", err)
		}
		cfg.MaxConns = 1
		cfg.ConnConfig.RuntimeParams["application_name"] = ns + "-VAN"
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
		if _, err := hold.Exec(ctx, `SELECT 1 FROM samples WHERE sample_id = $1 FOR UPDATE`, first); err != nil {
			t.Fatalf("hold row: %v", err)
		}
		done := make(chan error, 1)
		go func() { done <- NewPGStore(racePool).DeleteSamples(ctx, []string{second, first}, scopeAdmin) }()
		for waiting := 0; waiting == 0; time.Sleep(5 * time.Millisecond) {
			if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM pg_stat_activity WHERE application_name = $1 AND wait_event_type = 'Lock'`, ns+"-VAN").Scan(&waiting); err != nil {
				t.Fatalf("waiting delete: %v", err)
			}
		}
		if _, err := pool.Exec(ctx, `SELECT 1 FROM samples WHERE sample_id = $1 FOR UPDATE NOWAIT`, second); err != nil {
			t.Fatalf("the higher id was locked before the lower one, so two requests can deadlock: %v", err)
		}
		if _, err := hold.Exec(ctx, `DELETE FROM samples WHERE sample_id = $1`, first); err != nil {
			t.Fatalf("delete held row: %v", err)
		}
		if err := hold.Commit(ctx); err != nil {
			t.Fatalf("release row: %v", err)
		}
		err = <-done
		var missing *MissingSamplesError
		if !errors.As(err, &missing) || !slices.Equal(missing.IDs, []string{first}) || !exists(second) || len(audits(second)) != 0 {
			t.Fatalf("vanished row err = %v (missing=%+v) second exists=%v audits=%v", err, missing, exists(second), audits(second))
		}
	})

	t.Run("delete, audit and commit failures roll every sample back", func(t *testing.T) {
		for _, tc := range []struct {
			name string
			ids  []string
			want string
		}{
			{"delete failure", []string{ns + "-FAIL-DEL-OK", ns + "-DF"}, "delete sample"},
			{"audit failure", []string{ns + "-FAIL-AUD-OK", ns + "-AF"}, "insert audit log"},
			{"commit failure", []string{ns + "-FAIL-COM-OK", ns + "-CF"}, "commit delete samples tx"},
		} {
			for _, id := range tc.ids {
				seed(id, ownerA)
			}
			err := store.DeleteSamples(ctx, tc.ids, scopeAdmin)
			if err == nil || !strings.Contains(err.Error(), tc.want) {
				t.Errorf("%s err = %v, want %q", tc.name, err, tc.want)
			}
			for _, id := range tc.ids {
				if !exists(id) {
					t.Errorf("%s: %s was deleted (rollback failed)", tc.name, id)
				}
				if len(audits(id)) != 0 {
					t.Errorf("%s: %s kept an audit row: %+v", tc.name, id, audits(id))
				}
			}
		}
	})
}

func TestPGStoreUpsertResultsLeavesUnchangedRows(t *testing.T) {
	pool, _ := testdb.New(t)
	ctx, cancel := context.WithTimeout(t.Context(), 30*time.Second)
	defer cancel()

	var owner, dbID int64
	if err := pool.QueryRow(ctx, `INSERT INTO users (email, name, role) VALUES ('upsert-unchanged@lab.th', 'Upsert', 'researcher') RETURNING id`).Scan(&owner); err != nil {
		t.Fatalf("seed user: %v", err)
	}
	if err := pool.QueryRow(ctx, `INSERT INTO samples (sample_id, sub_type, region, province, recorded_by_id, updated_by_id) VALUES ('IT-UNCHANGED-1', 'Rice', 'Central', 'Bangkok', $1, $1) RETURNING id`, owner).Scan(&dbID); err != nil {
		t.Fatalf("seed sample: %v", err)
	}

	type rowStamp struct {
		UpdatedAt time.Time
		Xmin      string
		Text      string
	}
	readRows := func() map[string]rowStamp {
		t.Helper()
		rows, err := pool.Query(ctx, `
			SELECT toxin_code, updated_at, xmin::text,
			       CASE WHEN is_below_lod THEN '<LOD' ELSE value::text END
			FROM mycotoxin_results WHERE sample_id = $1`, dbID)
		if err != nil {
			t.Fatalf("read results: %v", err)
		}
		defer rows.Close()
		out := map[string]rowStamp{}
		for rows.Next() {
			var code string
			var stamp rowStamp
			if err := rows.Scan(&code, &stamp.UpdatedAt, &stamp.Xmin, &stamp.Text); err != nil {
				t.Fatalf("scan result: %v", err)
			}
			out[code] = stamp
		}
		if err := rows.Err(); err != nil {
			t.Fatalf("result rows: %v", err)
		}
		return out
	}
	var writtenAt time.Time
	upsert := func(results []ToxinResultInput) map[string]ResultChange {
		t.Helper()
		tx, err := pool.Begin(ctx)
		if err != nil {
			t.Fatalf("begin: %v", err)
		}
		defer func() { _ = tx.Rollback(ctx) }()
		if err := tx.QueryRow(ctx, `SELECT NOW()`).Scan(&writtenAt); err != nil {
			t.Fatalf("read time of the transaction: %v", err)
		}
		changed, err := UpsertResults(ctx, tx, dbID, results)
		if err != nil {
			t.Fatalf("UpsertResults: %v", err)
		}
		if err := tx.Commit(ctx); err != nil {
			t.Fatalf("commit: %v", err)
		}
		return changed
	}

	stored := []ToxinResultInput{
		{Code: "AFB1", Value: "1.5"},
		{Code: "DON", Value: "0.00001"},
		{Code: "OTA", Value: "0"},
		{Code: "FB1", Value: "2.25"},
		{Code: "ZEA", Value: "0", IsBelowLOD: true},
	}
	if first := upsert(stored); len(first) != 5 {
		t.Fatalf("first write map = %s, want every new result", mustJSON(first))
	}
	before := readRows()
	time.Sleep(2 * time.Millisecond)

	changed := upsert([]ToxinResultInput{
		{Code: "AFB1", Value: "1.50"},
		{Code: "DON", Value: "0.00001"},
		{Code: "OTA", Value: "0", IsBelowLOD: true},
		{Code: "FB1", Value: "2.25"},
		{Code: "ZEA", Value: "0", IsBelowLOD: true},
		{Code: "FB2", Value: "3"},
	})
	want := map[string]ResultChange{
		"AFB1": {From: strp("1.5"), To: strp("1.50")},
		"OTA":  {From: strp("0"), To: strp("<LOD")},
		"FB2":  {To: strp("3")},
	}
	if !reflect.DeepEqual(changed, want) {
		t.Fatalf("returned map = %s, want exactly the changed, new and 0-to-<LOD results", mustJSON(changed))
	}

	after := readRows()
	for _, code := range []string{"DON", "FB1", "ZEA"} {
		if !after[code].UpdatedAt.Equal(before[code].UpdatedAt) || after[code].Xmin != before[code].Xmin || after[code].Text != before[code].Text {
			t.Errorf("unchanged %s moved: before=%+v after=%+v", code, before[code], after[code])
		}
	}
	for _, code := range []string{"AFB1", "OTA"} {
		if !after[code].UpdatedAt.Equal(writtenAt) || after[code].Xmin == before[code].Xmin {
			t.Errorf("changed %s: before=%+v after=%+v, want updated_at %s", code, before[code], after[code], writtenAt)
		}
	}
	if after["AFB1"].Text != "1.50" || after["OTA"].Text != "<LOD" || after["FB2"].Text != "3" || !after["FB2"].UpdatedAt.Equal(writtenAt) {
		t.Fatalf("stored after upsert = %+v", after)
	}

	time.Sleep(2 * time.Millisecond)
	same := upsert([]ToxinResultInput{
		{Code: "AFB1", Value: "1.50"},
		{Code: "DON", Value: "0.00001"},
		{Code: "OTA", Value: "0", IsBelowLOD: true},
		{Code: "FB1", Value: "2.25"},
		{Code: "ZEA", Value: "0", IsBelowLOD: true},
		{Code: "FB2", Value: "3"},
	})
	if len(same) != 0 {
		t.Fatalf("identical rewrite map = %s, want empty", mustJSON(same))
	}
	again := readRows()
	for code, stamp := range after {
		if !again[code].UpdatedAt.Equal(stamp.UpdatedAt) || again[code].Xmin != stamp.Xmin {
			t.Errorf("identical rewrite moved %s: before=%+v after=%+v", code, stamp, again[code])
		}
	}

	store := NewPGStore(pool)
	scope := rbac.ScopeFilter{ActorID: owner, Scope: rbac.ScopeOwnSamples}
	detail, err := store.GetBySampleID(ctx, "IT-UNCHANGED-1")
	if err != nil {
		t.Fatalf("detail: %v", err)
	}
	got, err := store.UpdateSample(ctx, "IT-UNCHANGED-1", scope, SamplePatch{
		ExpectedUpdatedAt: detail.UpdatedAt,
		Results:           []ToxinResultInput{{Code: "DON", Value: "0.00001"}},
	})
	if err != nil || !got.UpdatedAt.After(detail.UpdatedAt) {
		t.Fatalf("sample updated_at after an unchanged result: %+v err=%v", got.SampleSummary, err)
	}
	kept := readRows()
	if !kept["DON"].UpdatedAt.Equal(again["DON"].UpdatedAt) || kept["DON"].Xmin != again["DON"].Xmin {
		t.Errorf("unchanged DON moved on sample update: before=%+v after=%+v", again["DON"], kept["DON"])
	}
	if _, err := store.UpdateSample(ctx, "IT-UNCHANGED-1", scope, SamplePatch{ExpectedUpdatedAt: detail.UpdatedAt, Results: []ToxinResultInput{{Code: "DON", Value: "0.00001"}}}); !errors.Is(err, ErrVersionConflict) {
		t.Errorf("stale update err = %v, want ErrVersionConflict", err)
	}
}
