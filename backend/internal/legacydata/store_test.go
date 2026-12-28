package legacydata

import (
	"context"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
	"github.com/agriscan-pro/agriscan/backend/internal/samples"
	"github.com/agriscan-pro/agriscan/backend/internal/testdb"
)

func TestStoreMovesASampleAndKeepsEveryField(t *testing.T) {
	ours, ourDSN := testdb.New(t)
	legacy, legacyDSN := openLegacy(t)
	ctx := t.Context()
	seedLegacy(t, legacy)
	seedOwner(t, ours)

	store := NewPGStore(legacy, ours)
	svc := NewService(store)

	trial, err := svc.Run(ctx, false)
	if err != nil {
		t.Fatalf("trial: %v", err)
	}
	if n := count(t, ours, `SELECT count(*) FROM samples`); n != 0 {
		t.Fatalf("trial wrote samples: %d", n)
	}
	if !strings.Contains(trial, `Held back sample "S-UNK"`) {
		t.Fatalf("trial report:\n%s", trial)
	}

	written, err := svc.Run(ctx, true)
	if err != nil {
		t.Fatalf("write: %v\ntrial:\n%s", err, trial)
	}
	if trimHeader(trial) != trimHeader(written) {
		t.Fatalf("trial and write reports differ:\n%s\n%s", trial, written)
	}
	if n := count(t, ours, `SELECT count(*) FROM samples s
		WHERE s.status <> 'flagged' AND (s.status = 'completed') IS DISTINCT FROM
			(SELECT state = 'completed' FROM sample_process_logs WHERE sample_id = s.id ORDER BY id DESC LIMIT 1)`); n != 0 {
		t.Errorf("%d moved samples disagree with their last step", n)
	}
	if n := count(t, ours, `SELECT count(*) FROM samples WHERE sample_id = 'S-TH' AND status = 'completed'`); n != 1 {
		t.Errorf("expected one completed S-TH, got %d", n)
	}
	if !strings.Contains(written, "Changed sample statuses: 1\n") || !strings.Contains(written, "Status change pending -> completed: 1\n") {
		t.Errorf("expected one status change for S-TH:\n%s", written)
	}

	detail, err := samples.NewPGStore(ours).GetBySampleID(ctx, "S-OK")
	if err != nil {
		t.Fatalf("read moved sample: %v", err)
	}
	if detail.SampleID != "S-OK" || detail.SubType != "Rice" || detail.Province != "Chiang Mai" || detail.Region != "Northern" {
		t.Fatalf("identity fields: %+v", detail.SampleSummary)
	}
	if detail.FoodFeedType == nil || *detail.FoodFeedType != "food" || detail.District != "Mueang" {
		t.Fatalf("choice fields: %+v", detail.SampleSummary)
	}
	if detail.CollectionDate == nil || *detail.CollectionDate != "2024-01-01" {
		t.Fatalf("collection_date = %v", detail.CollectionDate)
	}
	if detail.Purpose == nil || *detail.Purpose != "research" || detail.SampleType == nil || *detail.SampleType != "field" {
		t.Fatalf("purpose/type: %+v", detail.SampleSummary)
	}
	if detail.ProcessingType == nil || *detail.ProcessingType != "raw" || detail.Status != "completed" {
		t.Fatalf("processing/status: %+v", detail.SampleSummary)
	}
	if detail.ScreeningResult == nil || *detail.ScreeningResult != "positive" {
		t.Fatalf("screening = %v", detail.ScreeningResult)
	}
	if detail.CollectedBy == nil || *detail.CollectedBy != "Ann" {
		t.Fatalf("collected_by = %v", detail.CollectedBy)
	}
	if detail.AdditionalInfo == nil || *detail.AdditionalInfo != "say \"hi\"\nand a line" {
		t.Fatalf("additional_info = %v", detail.AdditionalInfo)
	}
	if detail.RecordedByID == nil {
		t.Fatal("recorded_by_id must match the existing account")
	}
	if !detail.ReceivedAt.Equal(time.Date(2024, 1, 2, 3, 4, 5, 0, time.UTC)) {
		t.Fatalf("received_at = %s", detail.ReceivedAt)
	}
	if !detail.CreatedAt.Equal(time.Date(2024, 1, 2, 3, 4, 5, 0, time.UTC)) || !detail.UpdatedAt.Equal(time.Date(2024, 1, 3, 3, 4, 5, 0, time.UTC)) {
		t.Fatalf("created/updated = %s %s", detail.CreatedAt, detail.UpdatedAt)
	}

	got := map[string]samples.MycotoxinResult{}
	for _, r := range detail.MycotoxinResults {
		got[r.ToxinCode] = r
	}
	if got["AFB1"].Value != "0.00001" || got["AFB1"].IsBelowLOD {
		t.Fatalf("AFB1 = %+v", got["AFB1"])
	}
	if got["AFB2"].Value != "0" || got["AFB2"].IsBelowLOD {
		t.Fatalf("AFB2 = %+v", got["AFB2"])
	}
	if got["DON"].Value != "0" || !got["DON"].IsBelowLOD {
		t.Fatalf("DON = %+v", got["DON"])
	}
	if got["ZEA"].Value != "0.1" || got["DON"].Unit != "ppb" || got["AFB2"].Unit != "ng_g" {
		t.Fatalf("ZEA/DON/AFB2 = %+v %+v %+v", got["ZEA"], got["DON"], got["AFB2"])
	}
	if _, ok := got["OTA"]; ok {
		t.Fatal("NULL result must not be stored")
	}

	if len(detail.ProcessLogs) < 2 || detail.ProcessLogs[0].State != "registered" || detail.ProcessLogs[0].PerformedBy != "System" {
		t.Fatalf("steps = %+v", detail.ProcessLogs)
	}
	if detail.ProcessLogs[len(detail.ProcessLogs)-1].State != "completed" {
		t.Fatalf("last step = %+v", detail.ProcessLogs)
	}

	svcDetail, err := samples.NewService(samples.NewPGStore(ours), samples.Config{}).GetBySampleID(ctx, rbac.ScopeFilter{Scope: rbac.ScopeLabAllSamples}, "S-OK")
	if err != nil || svcDetail.SampleID != "S-OK" || len(svcDetail.MycotoxinResults) != len(detail.MycotoxinResults) {
		t.Fatalf("service read: %+v %v", svcDetail, err)
	}

	second, err := svc.Run(ctx, true)
	if err != nil {
		t.Fatalf("second write: %v", err)
	}
	if n := count(t, ours, `SELECT count(*) FROM samples WHERE sample_id = 'S-OK'`); n != 1 {
		t.Fatalf("second run duplicated S-OK: %d", n)
	}
	if !strings.Contains(second, "Skipped samples already in the destination:") {
		t.Fatalf("second report:\n%s", second)
	}
	if !strings.Contains(second, "Changed sample statuses: 0\n") || strings.Contains(second, "Status change ") {
		t.Fatalf("skipped samples must not count as status changes:\n%s", second)
	}

	_ = ourDSN
	_ = legacyDSN
}

func TestStoreReadOnlyLegacyAndWriteGuards(t *testing.T) {
	ours, _ := testdb.New(t)
	legacy, _ := openLegacy(t)
	ctx := t.Context()
	seedLegacy(t, legacy)
	store := NewPGStore(legacy, ours)

	snap, err := store.ReadLegacy(ctx)
	if err != nil {
		t.Fatalf("read: %v", err)
	}
	var afb1 string
	for _, r := range snap.Results {
		if r.Toxin == "AFB1" && r.SampleDBID == 1 && r.Value != nil {
			afb1 = *r.Value
		}
	}
	if afb1 != "0.00001" {
		t.Fatalf("legacy AFB1 must already be plain numeric text, got %q", afb1)
	}
	if _, err := legacy.Exec(ctx, `INSERT INTO accounts_user (id, password, is_superuser, username, first_name, last_name, is_staff, is_active, date_joined, name, email, role)
		VALUES (99, 'x', false, 'x', '', '', false, true, NOW(), 'x', 'x@x.th', 'user')`); err != nil {
		t.Fatalf("legacy must stay writable outside the read transaction: %v", err)
	}

	closed, err := pgxpool.New(ctx, "postgres://agriscan:agriscan@127.0.0.1:1/none?sslmode=disable")
	if err != nil {
		t.Fatal(err)
	}
	closed.Close()
	bad := NewPGStore(closed, closed)
	if _, err := bad.ReadLegacy(ctx); err == nil {
		t.Fatal("closed pool read")
	}
	if _, err := bad.ExistingSampleIDs(ctx); err == nil {
		t.Fatal("closed pool ids")
	}
	if _, err := bad.AccountsByEmail(ctx); err == nil {
		t.Fatal("closed pool accounts")
	}
	if _, err := bad.CountOurs(ctx); err == nil {
		t.Fatal("closed pool count")
	}
	if err := bad.Write(ctx, Plan{}); err == nil {
		t.Fatal("closed pool write")
	}

	if _, err := ours.Exec(ctx, `
		CREATE FUNCTION boom() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'simulated commit failure'; END $$;
		CREATE CONSTRAINT TRIGGER samples_cf AFTER INSERT ON samples DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION boom();
	`); err != nil {
		t.Fatalf("commit trigger: %v", err)
	}
	if err := store.Write(ctx, Plan{Samples: []OutSample{{
		SampleID: "S-CF", SubType: "Rice", Region: "Northern", Province: "Chiang Mai", District: "",
		Status: "pending", ReceivedAt: time.Now(), CreatedAt: time.Now(), UpdatedAt: time.Now(),
	}}}); err == nil {
		t.Fatal("expected commit failure")
	}
	if n := count(t, ours, `SELECT count(*) FROM samples WHERE sample_id = 'S-CF'`); n != 0 {
		t.Fatal("commit failure left a row")
	}
}

func TestStoreRecountMismatchRollsBack(t *testing.T) {
	ours, _ := testdb.New(t)
	legacy, _ := openLegacy(t)
	store := NewPGStore(legacy, ours)
	ctx := t.Context()
	if _, err := ours.Exec(ctx, `
		CREATE FUNCTION drop_sample() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN DELETE FROM samples WHERE id = NEW.id; RETURN NEW; END $$;
		CREATE TRIGGER samples_drop AFTER INSERT ON samples FOR EACH ROW EXECUTE FUNCTION drop_sample();
	`); err != nil {
		t.Fatal(err)
	}
	err := store.Write(ctx, Plan{Samples: []OutSample{{
		SampleID: "S-DROP", SubType: "Rice", Region: "Northern", Province: "Chiang Mai",
		Status: "pending", ReceivedAt: time.Now(), CreatedAt: time.Now(), UpdatedAt: time.Now(),
	}}})
	if err == nil || !strings.Contains(err.Error(), "count") {
		t.Fatalf("recount mismatch: %v", err)
	}
	if n := count(t, ours, `SELECT count(*) FROM samples`); n != 0 {
		t.Fatal("mismatch left rows")
	}
}

func TestStoreParallelWrites(t *testing.T) {
	ours, ourDSN := testdb.New(t)
	legacy, legacyDSN := openLegacy(t)
	seedLegacy(t, legacy)
	ctx := t.Context()

	start := make(chan struct{})
	errc := make(chan error, 2)
	for i := 0; i < 2; i++ {
		go func() {
			<-start
			lp, err := pgxpool.New(ctx, legacyDSN)
			if err != nil {
				errc <- err
				return
			}
			defer lp.Close()
			op, err := pgxpool.New(ctx, ourDSN)
			if err != nil {
				errc <- err
				return
			}
			defer op.Close()
			_, err = NewService(NewPGStore(lp, op)).Run(ctx, true)
			errc <- err
		}()
	}
	close(start)
	var fails int
	var firstErr error
	for i := 0; i < 2; i++ {
		if err := <-errc; err != nil {
			fails++
			if firstErr == nil {
				firstErr = err
			}
		}
	}
	if n := count(t, ours, `SELECT count(*) FROM samples WHERE sample_id = 'S-OK'`); n != 1 {
		t.Fatalf("parallel writes stored S-OK %d times, fails=%d first=%v", n, fails, firstErr)
	}
}

func TestStoreErrorPaths(t *testing.T) {
	ours, _ := testdb.New(t)
	legacy, _ := openLegacy(t)
	ctx := t.Context()
	store := NewPGStore(legacy, ours)

	if err := store.Write(ctx, Plan{}); err != nil {
		t.Fatalf("empty write: %v", err)
	}
	if err := store.Write(ctx, Plan{Results: []OutResult{{SampleID: "missing", Toxin: "AFB1", Value: "1", Unit: "ug_kg"}}}); err == nil || !strings.Contains(err.Error(), "copy results") {
		t.Fatalf("result without sample: %v", err)
	}
	if err := store.Write(ctx, Plan{Steps: []OutStep{{SampleID: "missing", State: "registered"}}}); err == nil || !strings.Contains(err.Error(), "copy steps") {
		t.Fatalf("step without sample: %v", err)
	}
	if err := store.Write(ctx, Plan{Samples: []OutSample{{
		SampleID: "S-BAD", SubType: "Rice", Region: "Northern", Province: "Chiang Mai", Status: "nope",
		ReceivedAt: time.Now(), CreatedAt: time.Now(), UpdatedAt: time.Now(),
	}}}); err == nil || !strings.Contains(err.Error(), "copy samples") {
		t.Fatalf("invalid sample copy: %v", err)
	}

	if _, err := legacy.Exec(ctx, `DROP TABLE samples_processlog`); err != nil {
		t.Fatal(err)
	}
	if _, err := store.ReadLegacy(ctx); err == nil || !strings.Contains(err.Error(), "read samples_processlog") {
		t.Fatalf("missing process table: %v", err)
	}

	legacy2, _ := openLegacy(t)
	if _, err := legacy2.Exec(ctx, `DROP TABLE samples_mycotoxinresult`); err != nil {
		t.Fatal(err)
	}
	if _, err := NewPGStore(legacy2, ours).ReadLegacy(ctx); err == nil || !strings.Contains(err.Error(), "read samples_mycotoxinresult") {
		t.Fatalf("missing result table: %v", err)
	}
	legacy3, _ := openLegacy(t)
	if _, err := legacy3.Exec(ctx, `DROP TABLE samples_sample`); err != nil {
		t.Fatal(err)
	}
	if _, err := NewPGStore(legacy3, ours).ReadLegacy(ctx); err == nil || !strings.Contains(err.Error(), "read samples_sample") {
		t.Fatalf("missing sample table: %v", err)
	}
	legacy4, _ := openLegacy(t)
	if _, err := legacy4.Exec(ctx, `ALTER TABLE accounts_user ALTER COLUMN id TYPE text USING id::text`); err != nil {
		t.Fatal(err)
	}
	if _, err := legacy4.Exec(ctx, `INSERT INTO accounts_user (id, password, is_superuser, username, first_name, last_name, is_staff, is_active, date_joined, name, email, role)
		VALUES ('x', 'p', false, 'u', '', '', false, true, NOW(), 'n', 'e@e.th', 'user')`); err != nil {
		t.Fatal(err)
	}
	if _, err := NewPGStore(legacy4, ours).ReadLegacy(ctx); err == nil || !strings.Contains(err.Error(), "read accounts_user") {
		t.Fatalf("unscannable user id: %v", err)
	}

	if _, err := ours.Exec(ctx, `ALTER TABLE samples RENAME COLUMN sample_id TO sample_code`); err != nil {
		t.Fatal(err)
	}
	if _, err := store.ExistingSampleIDs(ctx); err == nil || !strings.Contains(err.Error(), "list destination samples") {
		t.Fatalf("missing sample_id column: %v", err)
	}
	if _, err := ours.Exec(ctx, `DROP TABLE samples CASCADE`); err != nil {
		t.Fatal(err)
	}
	if _, err := store.CountOurs(ctx); err == nil || !strings.Contains(err.Error(), "count destination") {
		t.Fatalf("count without samples: %v", err)
	}

	ours2, _ := testdb.New(t)
	if _, err := ours2.Exec(ctx, `ALTER TABLE users DROP COLUMN email`); err != nil {
		t.Fatal(err)
	}
	if _, err := NewPGStore(legacy4, ours2).AccountsByEmail(ctx); err == nil || !strings.Contains(err.Error(), "list destination accounts") {
		t.Fatalf("accounts without email: %v", err)
	}

	legacy5, _ := openLegacy(t)
	if _, err := legacy5.Exec(ctx, `ALTER TABLE samples_sample ALTER COLUMN id TYPE text USING id::text`); err != nil {
		t.Fatal(err)
	}
	if _, err := legacy5.Exec(ctx, `INSERT INTO samples_sample (id, sample_id, region, province, district, vegetation_variety, status, created_at, updated_at, received_at)
		VALUES ('x', 'S', 'Northern', 'Chiang Mai', '', 'Rice', 'pending', NOW(), NOW(), NOW())`); err != nil {
		t.Fatal(err)
	}
	if _, err := NewPGStore(legacy5, ours2).ReadLegacy(ctx); err == nil || !strings.Contains(err.Error(), "read samples_sample") {
		t.Fatalf("unscannable sample id: %v", err)
	}
	legacy6, _ := openLegacy(t)
	if _, err := legacy6.Exec(ctx, `ALTER TABLE samples_mycotoxinresult ALTER COLUMN is_below_lod TYPE text USING CASE WHEN is_below_lod THEN 'y' ELSE 'n' END`); err != nil {
		t.Fatal(err)
	}
	if _, err := legacy6.Exec(ctx, `INSERT INTO samples_mycotoxinresult (id, unit, sample_id, toxin_type, value, risk_level, "timestamp", notes, is_below_lod)
		VALUES (1, 'ug_kg', 1, 'AFB1', 1, 'low', NOW(), '', 'maybe')`); err != nil {
		t.Fatal(err)
	}
	if _, err := NewPGStore(legacy6, ours2).ReadLegacy(ctx); err == nil || !strings.Contains(err.Error(), "read samples_mycotoxinresult") {
		t.Fatalf("unscannable result flag: %v", err)
	}
	legacy7, _ := openLegacy(t)
	if _, err := legacy7.Exec(ctx, `ALTER TABLE samples_processlog ALTER COLUMN id TYPE text USING id::text`); err != nil {
		t.Fatal(err)
	}
	if _, err := legacy7.Exec(ctx, `INSERT INTO samples_processlog (id, "timestamp", state, conducted_by, sample_id) VALUES ('x', NOW(), 'registered', 'Ann', 1)`); err != nil {
		t.Fatal(err)
	}
	if _, err := NewPGStore(legacy7, ours2).ReadLegacy(ctx); err == nil || !strings.Contains(err.Error(), "read samples_processlog") {
		t.Fatalf("unscannable step id: %v", err)
	}
	legacy8, _ := openLegacy(t)
	if _, err := legacy8.Exec(ctx, `DROP TABLE accounts_user`); err != nil {
		t.Fatal(err)
	}
	if _, err := NewPGStore(legacy8, ours2).ReadLegacy(ctx); err == nil || !strings.Contains(err.Error(), "read accounts_user") {
		t.Fatalf("missing accounts table: %v", err)
	}

	ours3, _ := testdb.New(t)
	okSample := OutSample{SampleID: "S-COPY", SubType: "Rice", Region: "Northern", Province: "Chiang Mai", Status: "pending", ReceivedAt: time.Now(), CreatedAt: time.Now(), UpdatedAt: time.Now()}
	if err := NewPGStore(legacy8, ours3).Write(ctx, Plan{
		Samples: []OutSample{okSample},
		Results: []OutResult{{SampleID: "S-COPY", Toxin: "AFB1", Value: "nope", Unit: "ug_kg", UpdatedAt: time.Now()}},
	}); err == nil || !strings.Contains(err.Error(), "copy results") {
		t.Fatalf("invalid result copy: %v", err)
	}
	if err := NewPGStore(legacy8, ours3).Write(ctx, Plan{
		Samples: []OutSample{okSample},
		Steps:   []OutStep{{SampleID: "S-COPY", State: "queued", CreatedAt: time.Now()}},
	}); err == nil || !strings.Contains(err.Error(), "copy steps") {
		t.Fatalf("invalid step copy: %v", err)
	}

	ours4, _ := testdb.New(t)
	if _, err := ours4.Exec(ctx, `
		CREATE FUNCTION hide_samples() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ALTER TABLE samples RENAME TO samples_hidden; RETURN NEW; END $$;
		CREATE TRIGGER samples_hide AFTER INSERT ON samples FOR EACH STATEMENT EXECUTE FUNCTION hide_samples();
	`); err != nil {
		t.Fatal(err)
	}
	if err := NewPGStore(legacy8, ours4).Write(ctx, Plan{Samples: []OutSample{okSample}}); err == nil || !strings.Contains(err.Error(), "map sample ids") {
		t.Fatalf("map ids after samples vanish: %v", err)
	}

	ours5, _ := testdb.New(t)
	if _, err := ours5.Exec(ctx, `
		CREATE FUNCTION hide_results() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ALTER TABLE mycotoxin_results RENAME TO results_hidden; RETURN NEW; END $$;
		CREATE TRIGGER results_hide AFTER INSERT ON sample_process_logs FOR EACH STATEMENT EXECUTE FUNCTION hide_results();
	`); err != nil {
		t.Fatal(err)
	}
	if err := NewPGStore(legacy8, ours5).Write(ctx, Plan{Samples: []OutSample{okSample}}); err == nil || !strings.Contains(err.Error(), "recount written rows: ERROR") {
		t.Fatalf("recount after results vanish: %v", err)
	}

	ours6, _ := testdb.New(t)
	if _, err := ours6.Exec(ctx, `
		CREATE FUNCTION bad_text() RETURNS text LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'bad text'; END $$;
		DROP TABLE samples CASCADE;
		CREATE VIEW samples AS SELECT bad_text() AS sample_id;
	`); err != nil {
		t.Fatal(err)
	}
	if _, err := NewPGStore(legacy8, ours6).ExistingSampleIDs(ctx); err == nil || !strings.Contains(err.Error(), "list destination samples") {
		t.Fatalf("sample_id scan failure: %v", err)
	}

	ours7, _ := testdb.New(t)
	if _, err := ours7.Exec(ctx, `
		CREATE FUNCTION bad_id() RETURNS bigint LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'bad id'; END $$;
		DROP TABLE users CASCADE;
		CREATE VIEW users AS SELECT bad_id() AS id, 'a@b.th'::varchar AS email;
	`); err != nil {
		t.Fatal(err)
	}
	if _, err := NewPGStore(legacy8, ours7).AccountsByEmail(ctx); err == nil || !strings.Contains(err.Error(), "list destination accounts") {
		t.Fatalf("account scan failure: %v", err)
	}

	ours8, ourDSN := testdb.New(t)
	hold, err := pgxpool.New(ctx, ourDSN)
	if err != nil {
		t.Fatal(err)
	}
	defer hold.Close()
	tx, err := hold.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(`+importLockKey+`)`); err != nil {
		t.Fatal(err)
	}
	if err := NewPGStore(legacy8, ours8).Write(ctx, Plan{}); err == nil || !strings.Contains(err.Error(), "holds the lock") {
		t.Fatalf("held lock must end the run: %v", err)
	}
	other, _ := testdb.New(t)
	if err := NewPGStore(legacy8, other).Write(ctx, Plan{}); err != nil {
		t.Fatalf("the lock of another schema must not end the run: %v", err)
	}
	_ = tx.Rollback(ctx)

	canceled, stop := context.WithCancel(ctx)
	stop()
	if _, err := NewPGStore(legacy, ours8).ReadLegacy(canceled); err == nil {
		t.Fatal("canceled legacy read")
	}

	if _, err := ours8.Exec(ctx, `INSERT INTO samples (sample_id, sub_type, region, province, district, status, received_at, created_at, updated_at)
		VALUES ('S-RACE', 'Rice', 'Northern', 'Chiang Mai', '', 'pending', NOW(), NOW(), NOW())`); err != nil {
		t.Fatal(err)
	}
	err = NewPGStore(legacy, ours8).Write(ctx, Plan{Samples: []OutSample{{
		SampleID: "S-RACE", SubType: "Rice", Region: "Northern", Province: "Chiang Mai", Status: "pending",
		ReceivedAt: time.Now(), CreatedAt: time.Now(), UpdatedAt: time.Now(),
	}}})
	if err == nil || !strings.Contains(err.Error(), "nothing was written") || !strings.Contains(err.Error(), "run again") {
		t.Fatalf("sample made between read and write: %v", err)
	}
	if n := count(t, ours8, `SELECT count(*) FROM samples WHERE sample_id = 'S-RACE'`); n != 1 {
		t.Fatalf("race must leave the existing row only: %d", n)
	}

	_, ourDSN9 := testdb.New(t)
	lockCtx, stopLock := context.WithCancel(ctx)
	cfg, err := pgxpool.ParseConfig(ourDSN9)
	if err != nil {
		t.Fatal(err)
	}
	cfg.ConnConfig.Tracer = cancelLock{stopLock}
	traced, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer traced.Close()
	if err := NewPGStore(legacy, traced).Write(lockCtx, Plan{}); err == nil || !strings.Contains(err.Error(), "lock") {
		t.Fatalf("lock query failure: %v", err)
	}

	ours10, _ := testdb.New(t)
	if _, err := ours10.Exec(ctx, `
		CREATE FUNCTION bad_map() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN
			ALTER TABLE samples RENAME TO samples_hidden;
			CREATE VIEW samples AS SELECT 'x'::text AS id, sample_id FROM samples_hidden;
			RETURN NEW;
		END $$;
		CREATE TRIGGER samples_bad_map AFTER INSERT ON samples FOR EACH STATEMENT EXECUTE FUNCTION bad_map();
	`); err != nil {
		t.Fatal(err)
	}
	if err := NewPGStore(legacy, ours10).Write(ctx, Plan{Samples: []OutSample{okSample}}); err == nil || !strings.Contains(err.Error(), "map sample ids") {
		t.Fatalf("map ids scan failure: %v", err)
	}
}

type cancelLock struct{ cancel context.CancelFunc }

func (c cancelLock) TraceQueryStart(ctx context.Context, _ *pgx.Conn, data pgx.TraceQueryStartData) context.Context {
	if strings.Contains(data.SQL, "pg_try_advisory_xact_lock") {
		c.cancel()
	}
	return ctx
}

func (c cancelLock) TraceQueryEnd(context.Context, *pgx.Conn, pgx.TraceQueryEndData) {}

func openLegacy(t *testing.T) (*pgxpool.Pool, string) {
	t.Helper()
	_, ourDSN := testdb.New(t)
	base := strings.Split(ourDSN, "&search_path=")[0]
	schema := "lg_" + strings.ToLower(strings.ReplaceAll(t.Name(), "/", "_")) + "_" + strings.ReplaceAll(time.Now().Format("150405.000000"), ".", "")
	admin, err := pgxpool.New(t.Context(), base)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(admin.Close)
	sql, err := os.ReadFile("testdata/legacy_schema.sql")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := admin.Exec(t.Context(), "CREATE SCHEMA "+schema+"; SET search_path TO "+schema+";\n"+string(sql)); err != nil {
		t.Fatalf("legacy schema: %v", err)
	}
	t.Cleanup(func() { _, _ = admin.Exec(context.Background(), "DROP SCHEMA IF EXISTS "+schema+" CASCADE") })
	sep := "?"
	if strings.Contains(base, "?") {
		sep = "&"
	}
	dsn := base + sep + "search_path=" + schema
	pool, err := pgxpool.New(t.Context(), dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	return pool, dsn
}

func seedOwner(t *testing.T, pool *pgxpool.Pool) {
	t.Helper()
	if _, err := pool.Exec(t.Context(), `INSERT INTO users (email, name, role) VALUES ('owner@lab.th', 'Owner', 'researcher')`); err != nil {
		t.Fatal(err)
	}
}

func seedLegacy(t *testing.T, pool *pgxpool.Pool) {
	t.Helper()
	ctx := t.Context()
	_, err := pool.Exec(ctx, `
		INSERT INTO accounts_user (id, password, is_superuser, username, first_name, last_name, is_staff, is_active, date_joined, name, email, role)
		VALUES
		(7, 'secret-hash-must-not-be-read', false, 'owner', '', '', false, true, '2020-01-01', 'Owner', 'Owner@Lab.th', 'researcher'),
		(8, 'secret-hash-must-not-be-read', false, 'gone', '', '', false, true, '2020-01-01', 'Gone', 'gone@old.th', 'researcher');
		INSERT INTO samples_sample (
			id, sample_id, region, province, district, vegetation_variety, collection_date, status, purpose, sample_type,
			processing_type, collected_by, additional_info, created_at, updated_at, updated_by_id, food_feed_type, sub_type,
			received_at, recorded_by_id, screening_result
		) VALUES
		(1, 'S-OK', 'Northern', 'เชียงใหม่', 'Mueang', 'Rice', '2024-01-01', 'completed', 'research', 'field',
		 'raw', 'Ann', E'say "hi"\nand a line', '2024-01-02 03:04:05+00', '2024-01-03 03:04:05+00', 7, 'food', 'Rice',
		 '2024-01-02 03:04:05+00', 7, 'positive'),
		(2, 'TEST-skip', 'Northern', 'Chiang Mai', '', 'Rice', NULL, 'pending', NULL, NULL, NULL, NULL, NULL,
		 '2024-01-02 03:04:05+00', '2024-01-02 03:04:05+00', NULL, NULL, 'Rice', '2024-01-02 03:04:05+00', NULL, NULL),
		(3, 'S-UNK', 'Northern', 'Unknown', '', 'Rice', NULL, 'pending', NULL, NULL, NULL, NULL, NULL,
		 '2024-01-02 03:04:05+00', '2024-01-02 03:04:05+00', NULL, 'food', 'Rice', '2024-01-02 03:04:05+00', 8, NULL),
		(4, 'S-TH', '', 'เชียงราย', '', 'Corn', NULL, 'pending', '', '', '', NULL, NULL,
		 '2024-01-02 03:04:05+00', '2024-01-02 03:04:05+00', NULL, '', '', '2024-01-02 03:04:05+00', 8, NULL);
		INSERT INTO samples_mycotoxinresult (id, unit, sample_id, toxin_type, value, risk_level, "timestamp", notes, is_below_lod)
		VALUES
		(1, 'ug_kg', 1, 'AFB1', 0.00001, 'low', '2024-02-01 00:00:00+00', '', false),
		(2, 'ng_g', 1, 'AFB2', 0, 'low', '2024-02-01 00:00:00+00', '', false),
		(3, 'ppb', 1, 'DON', 0, 'low', '2024-02-01 00:00:00+00', '', true),
		(4, 'ug_kg', 1, 'FB1', NULL, 'low', '2024-02-01 00:00:00+00', '', true),
		(5, 'ug_kg', 1, 'ZEA', 0.1, 'low', '2024-02-01 00:00:00+00', 'keep', false),
		(6, 'ug_kg', 1, 'OTA', NULL, 'low', '2024-02-01 00:00:00+00', '', false),
		(7, 'ug_kg', 4, 'AFB1', 0.1, 'low', '2024-02-01 00:00:00+00', '', false);
		INSERT INTO samples_processlog (id, "timestamp", state, test_id, notes, conducted_by, sample_id)
		VALUES
		(1, '2024-01-02 03:04:05+00', 'registered', NULL, NULL, 'System', 1),
		(2, '2024-01-04 00:00:00+00', 'analyzing', 'T1', 'step', 'Ann', 1);
	`)
	if err != nil {
		t.Fatalf("seed legacy: %v", err)
	}
}

func count(t *testing.T, pool *pgxpool.Pool, q string) (n int) {
	t.Helper()
	if err := pool.QueryRow(t.Context(), q).Scan(&n); err != nil {
		t.Fatalf("%s: %v", q, err)
	}
	return n
}
