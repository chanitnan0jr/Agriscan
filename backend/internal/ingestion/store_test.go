package ingestion

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"reflect"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/agriscan-pro/agriscan/backend/internal/audit"
	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
	"github.com/agriscan-pro/agriscan/backend/internal/samples"
	"github.com/agriscan-pro/agriscan/backend/internal/testdb"
)

func openIngestionTestPool(t *testing.T) *pgxpool.Pool {
	t.Helper()
	pool, _ := testdb.New(t)
	return pool
}

// testJobQueuedAt is later than any sample a test creates, so an overwrite with it is allowed.
var testJobQueuedAt = time.Date(2100, 1, 1, 0, 0, 0, 0, time.UTC)

// saveRow saves one row on its own and returns why it was not saved.
func saveRow(ctx context.Context, store *PGStore, action audit.Action, row ParsedRow, actorID int64, scope rbac.ScopeFilter) error {
	refused, err := store.SaveRows(ctx, []RowWrite{{Action: action, Row: row, JobCreatedAt: testJobQueuedAt}}, actorID, scope)
	if err != nil {
		return err
	}
	return refused[0]
}

func createRow(ctx context.Context, store *PGStore, row ParsedRow, actorID int64) error {
	return saveRow(ctx, store, audit.ImportCreate, row, actorID, rbac.ScopeFilter{})
}

func overwriteRow(ctx context.Context, store *PGStore, row ParsedRow, actorID int64, scope rbac.ScopeFilter) error {
	return saveRow(ctx, store, audit.ImportOverwrite, row, actorID, scope)
}

func updateRow(ctx context.Context, store *PGStore, row ParsedRow, actorID int64, scope rbac.ScopeFilter) error {
	return saveRow(ctx, store, audit.ImportResults, row, actorID, scope)
}

func TestPGStoreAcceptanceAndErrorBranches(t *testing.T) {
	pool := openIngestionTestPool(t)
	ctx := t.Context()
	ns := fmt.Sprintf("IT-ING-%d", time.Now().UnixNano())

	var resAID, adminID int64
	if err := pool.QueryRow(ctx,
		`INSERT INTO users (email, name, role, is_active) VALUES ($1, 'Researcher A', 'researcher', TRUE) RETURNING id`,
		strings.ToLower(ns+"-a@lab.th"),
	).Scan(&resAID); err != nil {
		t.Fatalf("insert researcher A: %v", err)
	}
	if err := pool.QueryRow(ctx,
		`INSERT INTO users (email, name, role, is_active) VALUES ($1, 'Lab Admin', 'administrator', TRUE) RETURNING id`,
		strings.ToLower(ns+"-admin@lab.th"),
	).Scan(&adminID); err != nil {
		t.Fatalf("insert admin: %v", err)
	}

	sidMain := ns + "-LAB-001"
	sidPending := ns + "-LAB-PEND"
	sidFlagged := ns + "-LAB-FLAG"
	sidRace := ns + "-LAB-RACE"

	store := NewPGStore(pool)
	smpStore := samples.NewPGStore(pool)

	timeline := func(sampleID string) string {
		t.Helper()
		var states string
		q := `SELECT COALESCE(string_agg(l.state || ':' || COALESCE(u.name, ''), ',' ORDER BY l.id), '') FROM sample_process_logs l JOIN samples s ON s.id = l.sample_id LEFT JOIN users u ON u.id = l.conducted_by_id WHERE s.sample_id = $1`
		if err := pool.QueryRow(ctx, q, sampleID).Scan(&states); err != nil {
			t.Fatalf("timeline %s: %v", sampleID, err)
		}
		return states
	}

	emptyMap, err := store.FindExistingBySampleIDs(ctx, nil)
	if err != nil || len(emptyMap) != 0 {
		t.Fatalf("expected empty map, got %+v err=%v", emptyMap, err)
	}

	// Acceptance Step 1: Researcher A creates sample with AFB1=0.00001, DON=500, OTA=<LOD & ScreeningResult=positive.
	posScreen := "positive"
	rowCreate := ParsedRow{
		RowNumber:       2,
		SampleID:        sidMain,
		SubType:         "Rice",
		Region:          "Central",
		Province:        "Bangkok",
		District:        "Chatuchak",
		ScreeningResult: &posScreen,
		Results: []ParsedToxin{
			{Code: "AFB1", Value: "0.00001", IsBelowLOD: false},
			{Code: "DON", Value: "500", IsBelowLOD: false},
			{Code: "OTA", Value: "0", IsBelowLOD: true},
		},
	}
	if err := createRow(ctx, store, rowCreate, resAID); err != nil {
		t.Fatalf("create: %v", err)
	}

	// Verify exact "0.00001" BEFORE overwrite, status="completed", UpdatedByID=resAID, and audit_log metadata.
	beforeUpdate, err := smpStore.GetBySampleID(ctx, sidMain)
	if err != nil || beforeUpdate.Status != "completed" || beforeUpdate.UpdatedByID == nil || *beforeUpdate.UpdatedByID != resAID ||
		len(beforeUpdate.MycotoxinResults) != 3 ||
		beforeUpdate.MycotoxinResults[0].ToxinCode != "AFB1" || beforeUpdate.MycotoxinResults[0].Value != "0.00001" ||
		beforeUpdate.MycotoxinResults[0].IsBelowLOD || beforeUpdate.MycotoxinResults[0].Unit != "ug_kg" {
		t.Fatalf("create verification failed: detail=%+v err=%v", beforeUpdate, err)
	}
	var auditActor int64
	var auditAction string
	var auditMeta string
	if err := pool.QueryRow(ctx,
		`SELECT actor_id, action, metadata::text FROM audit_logs WHERE resource_id = $1 AND action = 'sample.import_create'`,
		sidMain,
	).Scan(&auditActor, &auditAction, &auditMeta); err != nil || auditActor != resAID || !strings.Contains(auditMeta, `"toxins_count": 3`) {
		t.Fatalf("audit log verify failed: actor=%d action=%q meta=%s err=%v", auditActor, auditAction, auditMeta, err)
	}

	// Import create registers the sample by the actor, and a create that already carries results also gets the completed step.
	if got := timeline(sidMain); got != "registered:Researcher A,completed:Researcher A" {
		t.Fatalf("import create timeline = %q", got)
	}

	// Pending sample with zero toxins -> status remains "pending".
	if err := createRow(ctx, store, ParsedRow{
		RowNumber: 2, SampleID: sidPending, SubType: "Maize", Region: "North", Province: "Chiang Mai",
	}, resAID); err != nil {
		t.Fatalf("create pending: %v", err)
	}
	pendingDetail, err := smpStore.GetBySampleID(ctx, sidPending)
	if err != nil || pendingDetail.Status != "pending" || timeline(sidPending) != "registered:Researcher A" {
		t.Fatalf("expected pending status with only a registered step, got %+v timeline=%q err=%v", pendingDetail, timeline(sidPending), err)
	}

	// Duplicate insert triggers ErrDuplicateRace (PostgreSQL SQLSTATE 23505).
	if err := createRow(ctx, store, rowCreate, resAID); !errors.Is(err, ErrDuplicateRace) {
		t.Fatalf("expected ErrDuplicateRace, got %v", err)
	}

	// Verify FindExistingBySampleIDs returns full ExistingSample fields.
	foundMap, err := store.FindExistingBySampleIDs(ctx, []string{sidMain, ns + "-NOPE"})
	if err != nil || len(foundMap) != 1 || foundMap[sidMain].SampleID != sidMain ||
		foundMap[sidMain].RecordedByID == nil || *foundMap[sidMain].RecordedByID != resAID || foundMap[sidMain].Status != "completed" {
		t.Fatalf("FindExistingBySampleIDs mismatch: %+v err=%v", foundMap, err)
	}

	// Out-of-scope Researcher B cannot overwrite or update Researcher A's sample.
	scopeB := rbac.ScopeFilter{ActorID: adminID + 999, Scope: rbac.ScopeOwnSamples}
	if err := overwriteRow(ctx, store, rowCreate, adminID, scopeB); !errors.Is(err, ErrScopeForbidden) {
		t.Fatalf("expected ErrScopeForbidden on overwrite, got %v", err)
	}
	if err := updateRow(ctx, store, rowCreate, adminID, scopeB); !errors.Is(err, ErrScopeForbidden) {
		t.Fatalf("expected ErrScopeForbidden on update, got %v", err)
	}

	// Acceptance Step 2: Admin updates only AFB1=8 (omitting ScreeningResult -> COALESCE preserves "positive").
	scopeLab := rbac.ScopeFilter{ActorID: adminID, Scope: rbac.ScopeLabAllSamples}
	if err := updateRow(ctx, store, ParsedRow{
		RowNumber: 3,
		SampleID:  sidMain,
		Results:   []ParsedToxin{{Code: "AFB1", Value: "8", IsBelowLOD: false}},
	}, adminID, scopeLab); err != nil {
		t.Fatalf("Admin update: %v", err)
	}
	afterUpdate, err := smpStore.GetBySampleID(ctx, sidMain)
	if err != nil {
		t.Fatalf("GetBySampleID after update: %v", err)
	}
	if afterUpdate.RecordedByID == nil || *afterUpdate.RecordedByID != resAID ||
		!afterUpdate.ReceivedAt.Equal(beforeUpdate.ReceivedAt) ||
		afterUpdate.UpdatedByID == nil || *afterUpdate.UpdatedByID != adminID ||
		afterUpdate.ScreeningResult == nil || *afterUpdate.ScreeningResult != "positive" ||
		len(afterUpdate.MycotoxinResults) != 3 ||
		afterUpdate.MycotoxinResults[0].Value != "8" || afterUpdate.MycotoxinResults[0].IsBelowLOD ||
		afterUpdate.MycotoxinResults[1].Value != "500" || afterUpdate.MycotoxinResults[1].IsBelowLOD ||
		afterUpdate.MycotoxinResults[2].Value != "0" || !afterUpdate.MycotoxinResults[2].IsBelowLOD {
		t.Fatalf("partial update invariant mismatch: %+v", afterUpdate)
	}
	if got := timeline(sidMain); got != "registered:Researcher A,completed:Researcher A" {
		t.Fatalf("an already completed sample must not get another step, timeline = %q", got)
	}

	// Passing explicit ScreeningResult in update overwrites screening_result cleanly (COALESCE branch 2) + pending->completed without toxins.
	negScreen := "negative"
	if err := updateRow(ctx, store, ParsedRow{
		RowNumber: 2, SampleID: sidPending, ScreeningResult: &negScreen,
	}, adminID, scopeLab); err != nil {
		t.Fatalf("update screening_result: %v", err)
	}
	pendAfter, err := smpStore.GetBySampleID(ctx, sidPending)
	if err != nil || pendAfter.Status != "completed" || pendAfter.ScreeningResult == nil || *pendAfter.ScreeningResult != "negative" {
		t.Fatalf("expected pending->completed & negative screening_result, got %+v err=%v", pendAfter, err)
	}
	if got := timeline(sidPending); got != "registered:Researcher A,completed:Lab Admin" {
		t.Fatalf("import results must append one completed step by the admin, timeline = %q", got)
	}

	// Overwrite by admin preserves recorded_by_id, received_at, & flagged status, and updates SubType + UpdatedByID + explicit 0 (IsBelowLOD=false).
	if err := createRow(ctx, store, ParsedRow{RowNumber: 2, SampleID: sidFlagged, SubType: "Corn", Region: "North", Province: "Nan"}, resAID); err != nil {
		t.Fatalf("insert flagged sample: %v", err)
	}
	flaggedBefore, _ := smpStore.GetBySampleID(ctx, sidFlagged)
	if _, err := pool.Exec(ctx, `UPDATE samples SET status = 'flagged' WHERE sample_id = $1`, sidFlagged); err != nil {
		t.Fatalf("flag sample: %v", err)
	}
	if err := overwriteRow(ctx, store, ParsedRow{
		RowNumber: 4, SampleID: sidFlagged, SubType: "Maize", Region: "North", Province: "Nan",
		Results: []ParsedToxin{{Code: "DON", Value: "0", IsBelowLOD: false}},
	}, adminID, scopeLab); err != nil {
		t.Fatalf("overwrite: %v", err)
	}
	flaggedDetail, err := smpStore.GetBySampleID(ctx, sidFlagged)
	if err != nil || flaggedDetail.Status != "flagged" || flaggedDetail.SubType != "Maize" ||
		*flaggedDetail.RecordedByID != resAID || *flaggedDetail.UpdatedByID != adminID ||
		!flaggedDetail.ReceivedAt.Equal(flaggedBefore.ReceivedAt) ||
		len(flaggedDetail.MycotoxinResults) != 1 || flaggedDetail.MycotoxinResults[0].Value != "0" || flaggedDetail.MycotoxinResults[0].IsBelowLOD {
		t.Fatalf("overwrite invariants failed: %+v err=%v", flaggedDetail, err)
	}
	if got := timeline(sidFlagged); got != "registered:Researcher A,completed:Lab Admin" {
		t.Fatalf("an overwrite with results must complete the timeline under the flag, timeline = %q", got)
	}

	// Overwrite that completes a pending sample appends the completed step too.
	if err := createRow(ctx, store, ParsedRow{RowNumber: 2, SampleID: sidPending + "-OW", SubType: "Maize", Region: "North", Province: "Nan"}, resAID); err != nil {
		t.Fatalf("insert overwrite target: %v", err)
	}
	if err := overwriteRow(ctx, store, ParsedRow{
		RowNumber: 5, SampleID: sidPending + "-OW", SubType: "Maize", Region: "North", Province: "Nan",
		Results: []ParsedToxin{{Code: "DON", Value: "1"}},
	}, adminID, scopeLab); err != nil {
		t.Fatalf("overwrite completing a pending sample: %v", err)
	}
	if got := timeline(sidPending + "-OW"); got != "registered:Researcher A,completed:Lab Admin" {
		t.Fatalf("overwrite must append the completed step, timeline = %q", got)
	}

	// Missing sample on Overwrite (ErrDuplicateRace) and Update (ErrSampleNotFound).
	if err := overwriteRow(ctx, store, ParsedRow{SampleID: ns + "-GONE"}, adminID, scopeLab); !errors.Is(err, ErrDuplicateRace) {
		t.Fatalf("expected ErrDuplicateRace for missing overwrite target, got %v", err)
	}
	if err := updateRow(ctx, store, ParsedRow{SampleID: ns + "-GONE"}, adminID, scopeLab); !errors.Is(err, ErrSampleNotFound) {
		t.Fatalf("expected ErrSampleNotFound for missing update target, got %v", err)
	}

	// Concurrent create race test using Go 1.25 wg.Go: 1 succeeds, 1 receives ErrDuplicateRace.
	var wg sync.WaitGroup
	raceErrs := make([]error, 2)
	for i := range 2 {
		wg.Go(func() {
			raceErrs[i] = createRow(ctx, store, ParsedRow{
				RowNumber: 2, SampleID: sidRace, SubType: "Rice", Region: "Central", Province: "Bangkok",
			}, resAID)
		})
	}
	wg.Wait()
	okCount, raceCount := 0, 0
	for _, rErr := range raceErrs {
		switch {
		case rErr == nil:
			okCount++
		case errors.Is(rErr, ErrDuplicateRace):
			raceCount++
		}
	}
	if okCount != 1 || raceCount != 1 {
		t.Fatalf("expected 1 nil + 1 ErrDuplicateRace, got %v", raceErrs)
	}

	// Real PG error paths + transaction rollback verification.
	if _, err := store.FindExistingBySampleIDs(ctx, []string{"bad\x00id"}); err == nil {
		t.Fatal("expected FindExistingBySampleIDs PG error on NUL byte")
	}

	cancelCtx, cancelChild := context.WithCancel(ctx)
	cancelChild()
	if _, err := store.FindExistingBySampleIDs(cancelCtx, []string{sidMain}); !errors.Is(err, context.Canceled) {
		t.Fatalf("expected context.Canceled from FindExistingBySampleIDs, got %v", err)
	}
	if err := createRow(cancelCtx, store, rowCreate, resAID); !errors.Is(err, context.Canceled) {
		t.Fatalf("expected context.Canceled from create, got %v", err)
	}

	badToxinSID := ns + "-BAD-TOXIN"
	if err := createRow(ctx, store, ParsedRow{
		RowNumber: 2, SampleID: badToxinSID, SubType: "Rice", Region: "Central", Province: "Bangkok",
		Results: []ParsedToxin{{Code: "AFB1", Value: "-1"}},
	}, resAID); err == nil || !strings.Contains(err.Error(), "insert samples") {
		t.Fatalf("expected a check constraint error, got %v", err)
	}
	var rolledBackCount int
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM samples WHERE sample_id = $1`, badToxinSID).Scan(&rolledBackCount); err != nil || rolledBackCount != 0 {
		t.Fatalf("expected failed row %q rolled back cleanly, count=%d err=%v", badToxinSID, rolledBackCount, err)
	}

	if err := createRow(ctx, store, ParsedRow{SampleID: "bad\x00id", SubType: "Rice", Region: "C", Province: "B"}, resAID); err == nil {
		t.Fatal("expected NUL byte insert sample error")
	}
	if err := overwriteRow(ctx, store, ParsedRow{SampleID: "bad\x00id"}, adminID, scopeLab); err == nil {
		t.Fatal("expected lockSampleForMutation error on overwrite")
	}
	if err := overwriteRow(ctx, store, ParsedRow{SampleID: sidMain, SubType: strings.Repeat("s", 101), Region: "C", Province: "B"}, adminID, scopeLab); err == nil {
		t.Fatal("expected UPDATE sample constraint error on overwrite")
	}
	if err := updateRow(ctx, store, ParsedRow{SampleID: sidMain}, -999, scopeLab); err == nil {
		t.Fatal("expected UPDATE FK error on invalid updated_by_id")
	}

	// Trigger covering insertAuditLog failure & deferred tx.Commit failure in withSampleTx.
	if _, err := pool.Exec(ctx, `
		CREATE FUNCTION fail_ing_audit_fn() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN
			IF NEW.resource_id = '`+ns+`-TRIG-BEFORE' THEN
				RAISE EXCEPTION 'simulated audit error';
			END IF;
			RETURN NEW;
		END;
		$$;
		CREATE TRIGGER trg_fail_ing_audit BEFORE INSERT ON audit_logs FOR EACH ROW EXECUTE FUNCTION fail_ing_audit_fn();
	`); err != nil {
		t.Fatalf("create audit trigger: %v", err)
	}
	if err := createRow(ctx, store, ParsedRow{
		RowNumber: 2, SampleID: ns + "-TRIG-BEFORE", SubType: "Rice", Region: "C", Province: "B",
	}, resAID); err == nil || !strings.Contains(err.Error(), "insert audit log") {
		t.Fatalf("expected insert audit log error, got %v", err)
	}

	if _, err := pool.Exec(ctx, `
		CREATE FUNCTION fail_ing_commit_fn() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN
			IF NEW.resource_id = '`+ns+`-COMMIT-CREATE' THEN
				RAISE EXCEPTION 'simulated deferred commit failure';
			END IF;
			RETURN NEW;
		END;
		$$;
		DROP TRIGGER trg_fail_ing_audit ON audit_logs;
		CREATE CONSTRAINT TRIGGER trg_fail_ing_audit AFTER INSERT ON audit_logs DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fail_ing_commit_fn();
	`); err != nil {
		t.Fatalf("create deferred commit trigger: %v", err)
	}
	if err := createRow(ctx, store, ParsedRow{
		RowNumber: 2, SampleID: ns + "-COMMIT-CREATE", SubType: "Rice", Region: "C", Province: "B",
	}, resAID); err == nil || !strings.Contains(err.Error(), "commit import rows tx") || isOutage(err) {
		t.Fatalf("expected commit import rows tx error about the row, got %v", err)
	}
}

// An import that changes a stored sample must leave its previous values in the audit row: the table keeps only the new ones.
func TestPGStoreImportAuditKeepsBeforeAndAfter(t *testing.T) {
	pool := openIngestionTestPool(t)
	ctx := t.Context()
	ns := fmt.Sprintf("IT-INA-%d", time.Now().UnixNano())
	var actor int64
	if err := pool.QueryRow(ctx, `INSERT INTO users (email, name, role) VALUES ($1, 'Importer', 'administrator') RETURNING id`, strings.ToLower(ns+"@lab.th")).Scan(&actor); err != nil {
		t.Fatalf("insert actor: %v", err)
	}
	store := NewPGStore(pool)
	scope := rbac.ScopeFilter{ActorID: actor, Scope: rbac.ScopeLabAllSamples}
	food, positive, negative, note := "food", "positive", "negative", "from the first file"
	collected := time.Date(2026, 3, 4, 0, 0, 0, 0, time.UTC)
	original := func(sampleID string) ParsedRow {
		return ParsedRow{
			ImportID: 7, RowNumber: 2, SampleID: sampleID, FoodFeedType: &food, SubType: "Rice", Region: "Central", Province: "Bangkok", District: "Chatuchak",
			CollectionDate: &collected, ScreeningResult: &positive, AdditionalInfo: &note,
			Results: []ParsedToxin{{Code: "AFB1", Value: "0.00001"}, {Code: "DON", Value: "500"}, {Code: "OTA", Value: "0", IsBelowLOD: true}, {Code: "ZEN", Value: "7.50"}},
		}
	}
	create := func(sampleID string) {
		t.Helper()
		if err := createRow(ctx, store, original(sampleID), actor); err != nil {
			t.Fatalf("create %s: %v", sampleID, err)
		}
	}
	lastAudit := func(sampleID, action string) string {
		t.Helper()
		var meta string
		if err := pool.QueryRow(ctx, `SELECT metadata::text FROM audit_logs WHERE resource_id = $1 AND action = $2 ORDER BY id DESC LIMIT 1`, sampleID, action).Scan(&meta); err != nil {
			t.Fatalf("read %s audit of %s: %v", action, sampleID, err)
		}
		return meta
	}

	t.Run("overwrite", func(t *testing.T) {
		id := ns + "-OW"
		create(id)
		row := original(id)
		row.RowNumber, row.SubType, row.CollectionDate, row.AdditionalInfo = 9, "Maize", nil, nil
		row.Results = []ParsedToxin{{Code: "AFB1", Value: "0", IsBelowLOD: true}, {Code: "DON", Value: "500"}, {Code: "OTA", Value: "0"}, {Code: "FB1", Value: "0.00001"}}
		if err := overwriteRow(ctx, store, row, actor, scope); err != nil {
			t.Fatalf("overwrite: %v", err)
		}
		assertJSON(t, lastAudit(id, "sample.import_overwrite"), `{
			"import_id": 7, "row_number": 9, "toxins_count": 4,
			"fields": {
				"sub_type": {"from": "Rice", "to": "Maize"},
				"collection_date": {"from": "2026-03-04", "to": null},
				"additional_info": {"from": "from the first file", "to": null}
			},
			"results": {
				"AFB1": {"from": "0.00001", "to": "<LOD"},
				"OTA": {"from": "<LOD", "to": "0"},
				"FB1": {"from": null, "to": "0.00001"}
			}
		}`)
	})

	t.Run("results only", func(t *testing.T) {
		id := ns + "-RES"
		create(id)
		row := ParsedRow{ImportID: 7, RowNumber: 3, SampleID: id, ScreeningResult: &negative, Results: []ParsedToxin{{Code: "ZEN", Value: "8"}}}
		if err := updateRow(ctx, store, row, actor, scope); err != nil {
			t.Fatalf("update: %v", err)
		}
		assertJSON(t, lastAudit(id, "sample.import_results"), `{
			"import_id": 7, "row_number": 3, "toxins_count": 1,
			"fields": {"screening_result": {"from": "positive", "to": "negative"}},
			"results": {"ZEN": {"from": "7.50", "to": "8"}}
		}`)
	})

	t.Run("the same file again changes nothing", func(t *testing.T) {
		id := ns + "-SAME"
		create(id)
		if err := overwriteRow(ctx, store, original(id), actor, scope); err != nil {
			t.Fatalf("overwrite: %v", err)
		}
		assertJSON(t, lastAudit(id, "sample.import_overwrite"), `{"import_id": 7, "row_number": 2, "toxins_count": 4, "fields": {}, "results": {}}`)
	})

	t.Run("a new sample still records only the counts", func(t *testing.T) {
		id := ns + "-NEW"
		create(id)
		assertJSON(t, lastAudit(id, "sample.import_create"), `{"import_id": 7, "row_number": 2, "toxins_count": 4}`)
	})

	t.Run("the change does not happen without its audit row", func(t *testing.T) {
		id := ns + "-AF"
		create(id)
		if _, err := pool.Exec(ctx, `CREATE FUNCTION fail_ina_audit_fn() RETURNS trigger LANGUAGE plpgsql AS $$
			BEGIN IF NEW.resource_id = '`+id+`' THEN RAISE EXCEPTION 'simulated audit error'; END IF; RETURN NEW; END $$`); err != nil {
			t.Fatalf("create audit function: %v", err)
		}
		if _, err := pool.Exec(ctx, `CREATE TRIGGER trg_fail_ina_audit BEFORE INSERT ON audit_logs FOR EACH ROW EXECUTE FUNCTION fail_ina_audit_fn()`); err != nil {
			t.Fatalf("create audit trigger: %v", err)
		}
		row := original(id)
		row.SubType, row.Results = "Maize", []ParsedToxin{{Code: "DON", Value: "1"}}
		for name, write := range map[string]func(context.Context, *PGStore, ParsedRow, int64, rbac.ScopeFilter) error{"overwrite": overwriteRow, "results": updateRow} {
			if err := write(ctx, store, row, actor, scope); err == nil || !strings.Contains(err.Error(), "insert audit log") {
				t.Errorf("%s: expected an audit log error, got %v", name, err)
			}
		}
		var subType, don string
		if err := pool.QueryRow(ctx, `SELECT s.sub_type, r.value::text FROM samples s JOIN mycotoxin_results r ON r.sample_id = s.id AND r.toxin_code = 'DON' WHERE s.sample_id = $1`, id).Scan(&subType, &don); err != nil || subType != "Rice" || don != "500" {
			t.Fatalf("sample after a failed audit = %q DON %q err=%v, want the old values", subType, don, err)
		}
	})
}

// An overwrite must not reach a sample that appeared under the same sample_id after the job was queued.
func TestPGStoreOverwriteStopsAtASampleCreatedAfterTheJob(t *testing.T) {
	t.Parallel()
	pool, _ := testdb.New(t)
	store := NewPGStore(pool)
	ctx := t.Context()
	ann := addUser(t, pool, "Ann", rbac.RoleResearcher)
	scope := rbac.ScopeFilter{ActorID: ann, Scope: rbac.ScopeOwnSamples}
	row := func(importID int64, sampleID, value string) ParsedRow {
		return ParsedRow{ImportID: importID, RowNumber: 2, SampleID: sampleID, SubType: "Rice", Region: "Central", Province: "Bangkok",
			Results: []ParsedToxin{{Code: "AFB1", Value: value}}}
	}
	overwrite := func(job Job, sampleID, value string) RowWrite {
		return RowWrite{Action: audit.ImportOverwrite, Row: row(job.ID, sampleID, value), JobCreatedAt: job.CreatedAt}
	}
	saveOne := func(w RowWrite) error {
		refused, err := store.SaveRows(ctx, []RowWrite{w}, ann, scope)
		if err != nil {
			return err
		}
		return refused[0]
	}
	stored := func(sampleID string) (string, int) {
		t.Helper()
		var value string
		var audits int
		if err := pool.QueryRow(ctx, `SELECT r.value::text, (SELECT count(*) FROM audit_logs a WHERE a.resource_id = s.sample_id)
			FROM samples s JOIN mycotoxin_results r ON r.sample_id = s.id AND r.toxin_code = 'AFB1' WHERE s.sample_id = $1`, sampleID).Scan(&value, &audits); err != nil {
			t.Fatalf("read %s: %v", sampleID, err)
		}
		return value, audits
	}

	// The sample existed before the job was queued and still does: an overwrite is allowed.
	if err := createRow(ctx, store, row(0, "OLD", "1"), ann); err != nil {
		t.Fatalf("create old: %v", err)
	}
	job := mustCreateJob(t, store, newJob(ann, "old.csv"))
	if err := saveOne(overwrite(job, "OLD", "2")); err != nil {
		t.Fatalf("overwrite sample older than the job: %v", err)
	}
	if value, audits := stored("OLD"); value != "2" || audits != 2 {
		t.Fatalf("OLD = value %q audits %d, want the overwrite and its audit", value, audits)
	}

	// A sample created at the very time of the job is allowed too.
	if err := createRow(ctx, store, row(0, "SAME", "1"), ann); err != nil {
		t.Fatalf("create same: %v", err)
	}
	jobExec(t, pool, `UPDATE samples SET created_at = $1 WHERE sample_id = 'SAME'`, job.CreatedAt)
	if err := saveOne(overwrite(job, "SAME", "2")); err != nil {
		t.Fatalf("overwrite sample created at the job time: %v", err)
	}
	if value, audits := stored("SAME"); value != "2" || audits != 2 {
		t.Fatalf("SAME = value %q audits %d, want the overwrite and its audit", value, audits)
	}

	// A write without the job time is refused rather than allowed.
	refused, err := store.SaveRows(ctx, []RowWrite{{Action: audit.ImportOverwrite, Row: row(job.ID, "OLD", "9")}}, ann, scope)
	if err != nil || len(refused) != 1 || !errors.Is(refused[0], ErrDuplicateRace) {
		t.Fatalf("overwrite without job time = %v, %v, want ErrDuplicateRace", refused, err)
	}
	if value, audits := stored("OLD"); value != "2" || audits != 2 {
		t.Fatalf("OLD after a refused write = value %q audits %d", value, audits)
	}

	// A sample deleted and created again with the same ID after the job was queued is refused alone.
	if err := createRow(ctx, store, row(0, "RECYCLED", "1"), ann); err != nil {
		t.Fatalf("create original: %v", err)
	}
	jobExec(t, pool, `DELETE FROM samples WHERE sample_id = 'RECYCLED'`)
	if err := createRow(ctx, store, row(job.ID, "RECYCLED", "2"), ann); err != nil {
		t.Fatalf("create recycled: %v", err)
	}
	jobExec(t, pool, `UPDATE samples SET created_at = $1 WHERE sample_id = 'RECYCLED'`, job.CreatedAt.Add(time.Second))
	beforeRecycled, beforeAudits := stored("RECYCLED")
	if err := saveOne(overwrite(job, "RECYCLED", "9")); !errors.Is(err, ErrDuplicateRace) {
		t.Fatalf("overwrite of recycled sample: %v, want ErrDuplicateRace", err)
	}
	if value, audits := stored("RECYCLED"); value != beforeRecycled || audits != beforeAudits {
		t.Fatalf("recycled sample changed to value %q audits %d", value, audits)
	}

	// One refused row leaves the transaction usable for the rows around it.
	refused, err = store.SaveRows(ctx, []RowWrite{
		overwrite(job, "OLD", "3"),
		overwrite(job, "RECYCLED", "9"),
		{Action: audit.ImportCreate, Row: row(job.ID, "NEW", "4"), JobCreatedAt: job.CreatedAt},
	}, ann, scope)
	if err != nil || len(refused) != 3 || refused[0] != nil || !errors.Is(refused[1], ErrDuplicateRace) || refused[2] != nil {
		t.Fatalf("SaveRows = %v, %v, want only the recycled overwrite refused", refused, err)
	}
	if value, audits := stored("OLD"); value != "3" || audits != 3 {
		t.Fatalf("OLD after mixed chunk = value %q audits %d", value, audits)
	}
	if value, audits := stored("NEW"); value != "4" || audits != 1 {
		t.Fatalf("NEW after mixed chunk = value %q audits %d", value, audits)
	}

	// Mode update may write results to a sample created after the job was queued.
	if err := store.FinishJob(ctx, job.ID, JobOutcome{Report: []byte("packed")}); err != nil {
		t.Fatalf("finish first job: %v", err)
	}
	younger := mustCreateJob(t, store, newJob(ann, "results.csv"))
	if err := createRow(ctx, store, row(0, "YOUNG", "1"), ann); err != nil {
		t.Fatalf("create young: %v", err)
	}
	jobExec(t, pool, `UPDATE samples SET created_at = $1 WHERE sample_id = 'YOUNG'`, younger.CreatedAt.Add(time.Second))
	if err := saveOne(RowWrite{Action: audit.ImportResults, Row: row(younger.ID, "YOUNG", "5"), JobCreatedAt: younger.CreatedAt}); err != nil {
		t.Fatalf("update sample created after job: %v", err)
	}
	if value, audits := stored("YOUNG"); value != "5" || audits != 2 {
		t.Fatalf("YOUNG = value %q audits %d, want the update", value, audits)
	}
}

func assertJSON(t *testing.T, got, want string) {
	t.Helper()
	var g, w any
	if err := json.Unmarshal([]byte(got), &g); err != nil {
		t.Fatalf("decode %s: %v", got, err)
	}
	if err := json.Unmarshal([]byte(want), &w); err != nil {
		t.Fatalf("decode %s: %v", want, err)
	}
	if !reflect.DeepEqual(g, w) {
		t.Fatalf("metadata = %s\nwant %s", got, want)
	}
}

// An import locks every sample it will change in id order before changing the first one, as a bulk delete does.
func TestPGStoreSaveRowsLocksSamplesInIDOrder(t *testing.T) {
	t.Parallel()
	for _, action := range []audit.Action{audit.ImportResults, audit.ImportOverwrite} {
		t.Run(string(action), func(t *testing.T) {
			t.Parallel()
			testSaveRowsLockOrder(t, action)
		})
	}
}

func testSaveRowsLockOrder(t *testing.T, action audit.Action) {
	t.Helper()
	pool, dsn := testdb.New(t)
	ctx, cancel := context.WithTimeout(t.Context(), 30*time.Second)
	defer cancel()
	ns := fmt.Sprintf("IT-LOCK-%d", time.Now().UnixNano())
	ann := addUser(t, pool, "Ann", rbac.RoleResearcher)
	row := func(number int, sampleID, value string) ParsedRow {
		return ParsedRow{
			RowNumber: number, SampleID: sampleID, SubType: "Rice", Region: "Central", Province: "Bangkok",
			Results: []ParsedToxin{{Code: "AFB1", Value: value}},
		}
	}
	lower, higher := ns+"-LOW", ns+"-HIGH"
	for _, id := range []string{lower, higher} {
		if err := createRow(ctx, NewPGStore(pool), row(2, id, "1"), ann); err != nil {
			t.Fatalf("create %s: %v", id, err)
		}
	}
	// A changed row moves behind the others in the table: without ORDER BY the higher id would now be read first.
	if _, err := pool.Exec(ctx, `UPDATE samples SET additional_info = 'moved' WHERE sample_id = $1`, lower); err != nil {
		t.Fatalf("move lower: %v", err)
	}

	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		t.Fatalf("parse dsn: %v", err)
	}
	cfg.MaxConns = 1
	cfg.ConnConfig.RuntimeParams["application_name"] = ns
	savePool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatalf("save pool: %v", err)
	}
	defer savePool.Close()

	hold, err := pool.Begin(ctx)
	if err != nil {
		t.Fatalf("hold: %v", err)
	}
	defer func() { _ = hold.Rollback(context.Background()) }()
	if _, err := hold.Exec(ctx, `SELECT 1 FROM samples WHERE sample_id = $1 FOR UPDATE`, lower); err != nil {
		t.Fatalf("hold lower: %v", err)
	}

	done := make(chan error, 1)
	go func() {
		later := time.Now().Add(time.Minute)
		refused, err := NewPGStore(savePool).SaveRows(ctx, []RowWrite{
			{Action: action, Row: row(2, higher, "2"), JobCreatedAt: later},
			{Action: action, Row: row(3, lower, "3"), JobCreatedAt: later},
		}, ann, rbac.ScopeFilter{ActorID: ann, Scope: rbac.ScopeOwnSamples})
		done <- errors.Join(append(refused, err)...)
	}()
	for waiting := 0; waiting == 0; time.Sleep(5 * time.Millisecond) {
		if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM pg_stat_activity WHERE application_name = $1 AND wait_event_type = 'Lock'`, ns).Scan(&waiting); err != nil {
			t.Fatalf("waiting save: %v", err)
		}
	}
	_, nowaitErr := pool.Exec(ctx, `SELECT 1 FROM samples WHERE sample_id = $1 FOR UPDATE NOWAIT`, higher)
	if err := hold.Rollback(ctx); err != nil {
		t.Fatalf("release lower: %v", err)
	}
	if err := <-done; err != nil {
		t.Fatalf("SaveRows: %v", err)
	}
	if nowaitErr != nil {
		t.Fatalf("the higher id was locked before the lower one, so an import and a delete can deadlock: %v", nowaitErr)
	}
	for id, want := range map[string]string{higher: "2", lower: "3"} {
		var got string
		if err := pool.QueryRow(ctx, `SELECT r.value::text FROM samples s JOIN mycotoxin_results r ON r.sample_id = s.id AND r.toxin_code = 'AFB1' WHERE s.sample_id = $1`, id).Scan(&got); err != nil || got != want {
			t.Fatalf("%s value = %q err=%v, want %q", id, got, err, want)
		}
	}
}

// Rows are saved many at a time: a refused one must not take the others with it, and an error must leave nothing.
func TestPGStoreSavesRowsTogether(t *testing.T) {
	t.Parallel()
	pool, _ := testdb.New(t)
	store := NewPGStore(pool)
	ctx := t.Context()
	ann, bee := addUser(t, pool, "Ann", rbac.RoleResearcher), addUser(t, pool, "Bee", rbac.RoleResearcher)
	scope := rbac.ScopeFilter{ActorID: ann, Scope: rbac.ScopeOwnSamples}
	row := func(number int, id, value string) ParsedRow {
		return ParsedRow{ImportID: 7, RowNumber: number, SampleID: id, SubType: "Rice", Region: "Central", Province: "Bangkok", Results: []ParsedToxin{{Code: "AFB1", Value: value}}}
	}
	for owner, ids := range map[int64][]string{ann: {"MINE", "RESULTS"}, bee: {"THEIRS"}} {
		for _, id := range ids {
			if err := createRow(ctx, store, row(2, id, "1"), owner); err != nil {
				t.Fatalf("seed %s: %v", id, err)
			}
		}
	}
	stored := func() string {
		t.Helper()
		var got string
		q := `SELECT string_agg(concat_ws(' ', s.sample_id, r.value::text, (SELECT string_agg(concat(a.action, '#', a.metadata->>'row_number'), ',' ORDER BY a.id)
			FROM audit_logs a WHERE a.resource_id = s.sample_id)), '; ' ORDER BY s.sample_id) FROM samples s LEFT JOIN mycotoxin_results r ON r.sample_id = s.id`
		if err := pool.QueryRow(ctx, q).Scan(&got); err != nil {
			t.Fatalf("read: %v", err)
		}
		return got
	}

	mixed := []RowWrite{
		{Action: audit.ImportCreate, Row: row(3, "NEW-1", "0.00001")},
		{Action: audit.ImportOverwrite, Row: row(4, "MINE", "2"), JobCreatedAt: testJobQueuedAt},
		{Action: audit.ImportCreate, Row: row(5, "THEIRS", "3")},
		{Action: audit.ImportOverwrite, Row: row(6, "THEIRS", "4"), JobCreatedAt: testJobQueuedAt},
		{Action: audit.ImportOverwrite, Row: row(7, "GONE", "5"), JobCreatedAt: testJobQueuedAt},
		{Action: audit.ImportResults, Row: row(8, "GONE", "6")},
		{Action: audit.ImportResults, Row: row(9, "RESULTS", "7")},
		{Action: audit.ImportCreate, Row: row(10, "NEW-2", "8")},
	}
	refused, err := store.SaveRows(ctx, mixed, ann, scope)
	want := []error{nil, nil, ErrDuplicateRace, ErrScopeForbidden, ErrDuplicateRace, ErrSampleNotFound, nil, nil}
	if err != nil || !slices.EqualFunc(refused, want, errors.Is) {
		t.Fatalf("SaveRows = %v, %v, want %v", refused, err, want)
	}
	const after = "MINE 2 sample.import_create#2,sample.import_overwrite#4; NEW-1 0.00001 sample.import_create#3; NEW-2 8 sample.import_create#10; " +
		"RESULTS 7 sample.import_create#2,sample.import_results#9; THEIRS 1 sample.import_create#2"
	if got := stored(); got != after {
		t.Fatalf("stored = %q, want %q", got, after)
	}

	for name, bad := range map[string]RowWrite{
		"a new sample": {Action: audit.ImportCreate, Row: row(12, "BAD", "-1")},
		"a change":     {Action: audit.ImportResults, Row: row(12, "RESULTS", "-1")},
	} {
		refused, err := store.SaveRows(ctx, []RowWrite{
			{Action: audit.ImportCreate, Row: row(11, "NEW-3", "1")},
			{Action: audit.ImportResults, Row: row(11, "MINE", "9")},
			bad,
		}, ann, scope)
		if err == nil || refused != nil {
			t.Errorf("%s with a bad value: refused=%v err=%v, want only an error", name, refused, err)
		}
		if got := stored(); got != after {
			t.Errorf("%s with a bad value left %q", name, got)
		}
	}
}

// The worker keeps a job after an outage and reports a row after any other error, so real errors decide the test.
func TestPGStoreTellsAnOutageFromABadRow(t *testing.T) {
	t.Parallel()
	pool, _ := testdb.New(t)
	ann := addUser(t, pool, "Ann", rbac.RoleResearcher)
	row := func(id, value string) ParsedRow {
		return ParsedRow{ImportID: 7, RowNumber: 2, SampleID: id, SubType: "Rice", Region: "Central", Province: "Bangkok", Results: []ParsedToxin{{Code: "AFB1", Value: value}}}
	}
	if err := createRow(t.Context(), NewPGStore(pool), row("HELD", "1"), ann); err != nil {
		t.Fatal(err)
	}
	// with gives a store whose connections are set up by setup first.
	with := func(setup string) *PGStore {
		cfg := pool.Config()
		cfg.AfterConnect = func(ctx context.Context, conn *pgx.Conn) error {
			_, err := conn.Exec(ctx, setup)
			return err
		}
		other, err := pgxpool.NewWithConfig(t.Context(), cfg)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(other.Close)
		return NewPGStore(other)
	}
	held, err := pool.Begin(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = held.Rollback(context.WithoutCancel(t.Context())) }()
	if _, err := held.Exec(t.Context(), `SELECT 1 FROM samples WHERE sample_id = 'HELD' FOR UPDATE`); err != nil {
		t.Fatal(err)
	}
	closed, err := pgxpool.NewWithConfig(t.Context(), pool.Config())
	if err != nil {
		t.Fatal(err)
	}
	closed.Close()
	canceled, cancel := context.WithCancel(t.Context())
	cancel()

	for _, tc := range []struct {
		name  string
		ctx   context.Context
		store *PGStore
		write RowWrite
		want  bool
	}{
		{"a value the table refuses", t.Context(), NewPGStore(pool), RowWrite{Action: audit.ImportCreate, Row: row("BAD", "-1")}, false},
		{"text for a number", t.Context(), NewPGStore(pool), RowWrite{Action: audit.ImportCreate, Row: row("BAD", "x")}, false},
		{"text that is too long", t.Context(), NewPGStore(pool), RowWrite{Action: audit.ImportCreate, Row: row(strings.Repeat("B", 300), "1")}, false},
		{"text that is not UTF-8", t.Context(), NewPGStore(pool), RowWrite{Action: audit.ImportCreate, Row: row("\xff", "1")}, false},
		{"no connection", t.Context(), NewPGStore(closed), RowWrite{Action: audit.ImportCreate, Row: row("NEW", "1")}, true},
		{"a canceled context", canceled, NewPGStore(pool), RowWrite{Action: audit.ImportCreate, Row: row("NEW", "1")}, true},
		{"a server that only reads", t.Context(), with("SET default_transaction_read_only = on"), RowWrite{Action: audit.ImportCreate, Row: row("NEW", "1")}, true},
		{"a lock that is not free in time", t.Context(), with("SET lock_timeout = '50ms'"), RowWrite{Action: audit.ImportResults, Row: row("HELD", "2")}, true},
		{"a statement that is stopped", t.Context(), with("SET statement_timeout = '50ms'"), RowWrite{Action: audit.ImportResults, Row: row("HELD", "2")}, true},
	} {
		refused, err := tc.store.SaveRows(tc.ctx, []RowWrite{tc.write}, ann, rbac.ScopeFilter{Scope: rbac.ScopeLabAllSamples})
		if err == nil || refused != nil || isOutage(err) != tc.want {
			t.Errorf("%s: refused=%v err=%v, want an error with outage=%v", tc.name, refused, err, tc.want)
		}
	}
	// What a test cannot cause without stopping the server.
	for _, code := range []string{"08006", "40P01", "53100", "57P01", "58030"} {
		if !isOutage(fmt.Errorf("commit: %w", &pgconn.PgError{Code: code})) {
			t.Errorf("PostgreSQL error %s counts as a bad row", code)
		}
	}
}
