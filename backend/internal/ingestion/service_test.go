package ingestion

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/xuri/excelize/v2"

	"github.com/agriscan-pro/agriscan/backend/internal/audit"
	"github.com/agriscan-pro/agriscan/backend/internal/platform"
	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
	"github.com/agriscan-pro/agriscan/backend/internal/samples"
)

func TestPrefilledTemplateRejectsNULBeforeLookup(t *testing.T) {
	t.Parallel()
	lookups := 0
	store := &stubStore{findFn: func(context.Context, []string) (map[string]ExistingSample, error) {
		lookups++
		return nil, errors.New("database rejects NUL")
	}}
	mux := http.NewServeMux()
	NewHandler(NewService(store, nil, Config{})).Register(mux, nil)
	req := httptest.NewRequest(http.MethodPost, "/api/v1/import-templates",
		strings.NewReader(`{"sample_ids":["LAB\u00001"],"columns":["AFB1"]}`))
	req = req.WithContext(rbac.WithIdentity(req.Context(), rbac.Identity{UserID: 10, Role: rbac.RoleResearcher}))
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if lookups != 0 {
		t.Errorf("store lookups = %d, want 0", lookups)
	}
	assertIngestionProblem(t, rec, http.StatusBadRequest, "VALIDATION_ERROR")
}

func TestServicePreviewQueriesBatches(t *testing.T) {
	t.Parallel()
	actor := rbac.Identity{UserID: 4, Role: rbac.RoleResearcher}
	var csv strings.Builder
	csv.WriteString("sample_id,AFB1\n")
	for i := range 2*previewBatchSize + 1 {
		fmt.Fprintf(&csv, "LAB-%d,0.00001\n", i)
	}
	var batches []int
	var next int
	store := &stubStore{findFn: func(_ context.Context, ids []string) (map[string]ExistingSample, error) {
		if ids[0] != fmt.Sprintf("LAB-%d", next) {
			t.Fatalf("unexpected first sample in batch: %q (offset %d)", ids[0], next)
		}
		next += len(ids)
		batches = append(batches, len(ids))
		existing := make(map[string]ExistingSample, len(ids))
		for _, id := range ids {
			existing[id] = ExistingSample{SampleID: id, RecordedByID: &actor.UserID}
		}
		return existing, nil
	}}
	svc := NewService(store, nil, Config{})
	got, err := svc.Preview(t.Context(), actor, true, ModeUpdate, "bulk.csv", strings.NewReader(csv.String()))
	if err != nil || got.ValidRows != 2*previewBatchSize+1 || got.TotalRows != got.ValidRows ||
		len(got.FailedRows) != 0 || !slices.Equal(batches, []int{previewBatchSize, previewBatchSize, 1}) {
		t.Fatalf("bulk preview: %+v, batches=%v, err=%v", got, batches, err)
	}
}

func TestServicePreviewReportsBlankToxinsAndIgnoredColumns(t *testing.T) {
	t.Parallel()
	ctx := t.Context()
	assistant := rbac.Identity{UserID: 10, Role: rbac.RoleResearchAssistant}
	ownerA, ownerB := int64(10), int64(20)
	signer, err := platform.NewHMACSigner("test-secret-for-preview-reporting-32b")
	if err != nil {
		t.Fatalf("NewHMACSigner: %v", err)
	}

	t.Run("create counts blank and spaces, markers and 0, failed rows, duplicates and unknown columns", func(t *testing.T) {
		t.Parallel()
		csv := "sample_id,sub_type,region,province,AFB1,AFB2,DON,FB1,FB2,ZEA,,AFB!,notes\n" +
			"LAB-BLANK,Rice,Central,Bangkok,,   ,LOD,<LOD,ND,BDL,,1,2\n" +
			"LAB-MARK,Rice,Central,Bangkok,<0.5,0,0.0,LOD,<LOD,ND,,1,2\n" +
			"LAB-FAIL,,Central,Bangkok,,,,,,0,,1,2\n"
		svc := NewService(&stubStore{findFn: func(_ context.Context, ids []string) (map[string]ExistingSample, error) {
			if !slices.Equal(ids, []string{"LAB-BLANK", "LAB-MARK"}) {
				t.Fatalf("unexpected preview lookup ids: %v", ids)
			}
			return map[string]ExistingSample{"LAB-BLANK": {SampleID: "LAB-BLANK"}}, nil
		}}, signer, Config{})
		got, err := svc.Preview(ctx, assistant, true, ModeCreate, "blanks.csv", strings.NewReader(csv))
		if err != nil || got.TotalRows != 3 || got.ValidRows != 2 || got.BlankToxinCells != 2 ||
			!slices.Equal(got.DuplicateSampleIDs, []string{"LAB-BLANK"}) ||
			len(got.FailedRows) != 1 || got.FailedRows[0].Code != "MISSING_REQUIRED_FIELD" ||
			!slices.Equal(got.IgnoredColumns, []string{"AFB!", "notes"}) {
			t.Fatalf("create preview = %+v, err=%v", got, err)
		}
	})

	t.Run("duplicate toxin column counts only the first used value and is reported ignored", func(t *testing.T) {
		t.Parallel()
		csv := "sample_id,sub_type,region,province,AFG1,Aflatoxin G1\n" +
			"LAB-DUP1,Rice,Central,Bangkok,,7\n" +
			"LAB-DUP2,Rice,Central,Bangkok,3,\n" +
			"LAB-DUP3,Rice,Central,Bangkok,3,garbage\n"
		svc := NewService(&stubStore{findFn: func(context.Context, []string) (map[string]ExistingSample, error) {
			return map[string]ExistingSample{}, nil
		}}, signer, Config{})
		got, err := svc.Preview(ctx, assistant, true, ModeCreate, "dup.csv", strings.NewReader(csv))
		if err != nil || got.TotalRows != 3 || got.ValidRows != 2 || got.BlankToxinCells != 1 ||
			len(got.FailedRows) != 1 || got.FailedRows[0].Code != "INVALID_TOXIN_VALUE" ||
			!slices.Equal(got.IgnoredColumns, []string{"Aflatoxin G1"}) {
			t.Fatalf("duplicate toxin preview = %+v, err=%v", got, err)
		}
	})

	t.Run("update counts only matched in-scope rows and reports create-only columns ignored", func(t *testing.T) {
		t.Parallel()
		csv := "sample_id,sub_type,food_feed_type,screening_result,AFB1,AFB2\n" +
			"LAB-OWN,Rice,food,positive,,   \n" +
			"LAB-OTHER,Rice,food,,,\n" +
			"LAB-MISS,Rice,food,,,\n" +
			"LAB-BAD,Rice,food,,bad,\n"
		svc := NewService(&stubStore{findFn: func(_ context.Context, ids []string) (map[string]ExistingSample, error) {
			if !slices.Equal(ids, []string{"LAB-OWN", "LAB-OTHER", "LAB-MISS"}) {
				t.Fatalf("unexpected preview lookup ids: %v", ids)
			}
			return map[string]ExistingSample{
				"LAB-OWN":   {SampleID: "LAB-OWN", RecordedByID: &ownerA},
				"LAB-OTHER": {SampleID: "LAB-OTHER", RecordedByID: &ownerB},
			}, nil
		}}, nil, Config{})
		got, err := svc.Preview(ctx, assistant, true, ModeUpdate, "update.csv", strings.NewReader(csv))
		if err != nil || got.TotalRows != 4 || got.ValidRows != 1 || got.BlankToxinCells != 2 ||
			!slices.Equal(got.UnmatchedSampleIDs, []string{"LAB-MISS"}) ||
			!slices.Equal(got.IgnoredColumns, []string{"sub_type", "food_feed_type"}) || len(got.FailedRows) != 2 ||
			got.FailedRows[0].Code != "INVALID_TOXIN_VALUE" || got.FailedRows[1].Code != "SCOPE_FORBIDDEN" ||
			got.FailedRows[1].Field != "sample_id" || got.FailedRows[1].Value != "LAB-OTHER" {
			t.Fatalf("update preview = %+v, err=%v", got, err)
		}
	})

	t.Run("two-row LC-MS header reports only titles nothing is imported from", func(t *testing.T) {
		t.Parallel()
		// Aflatoxin B1 keeps its retention time unlisted, Ochratoxin A has no concentration column, Zearalenon is misspelled.
		twoRowCSV := ",Sample,,Aflatoxin B1 Results,Aflatoxin B1 Results,DON Results,Ochratoxin A Results,Zearalenon Results,\n" +
			"Name,Acq. Date-Time,Data File,RT,Final Conc.,Final Conc.,RT,RT,Final Conc.\n" +
			"LAB-2026-001,3/13/2026 11:46,QC,9.99,7.5,,1,2,3\n" +
			"test-999,3/13/2026 11:50,QC,1,4,2,1,2,3\n"
		svc := NewService(&stubStore{findFn: func(context.Context, []string) (map[string]ExistingSample, error) {
			return map[string]ExistingSample{"LAB-2026-001": {SampleID: "LAB-2026-001", RecordedByID: &ownerA}}, nil
		}}, nil, Config{})
		got, err := svc.Preview(ctx, assistant, true, ModeUpdate, "lcms.csv", strings.NewReader(twoRowCSV))
		if err != nil || got.TotalRows != 2 || got.ValidRows != 1 || got.BlankToxinCells != 1 ||
			len(got.FailedRows) != 1 || got.FailedRows[0].Code != "RESERVED_SAMPLE_ID" ||
			!slices.Equal(got.IgnoredColumns, []string{"Ochratoxin A Results", "Zearalenon Results"}) {
			t.Fatalf("two-row preview = %+v, err=%v", got, err)
		}
	})

	for name, tc := range map[string]struct {
		csv  string
		want []string
	}{
		"a toxin measured twice under one merged title": {"Sample,AFB1 Results,,\nName,RT,Final Conc.,Final Conc.\nLAB-OWN,1,,44\n", []string{"AFB1 Results"}},
		"the same title twice in a row":                 {"Sample,AFB1 Results,AFB1 Results\nName,Final Conc.,Final Conc.\nLAB-OWN,2,3\n", []string{"AFB1 Results"}},
		"titles without Latin letters":                  {"Sample,AFB1 Results,อะฟลาทอกซิน,***\nName,Final Conc.,Final Conc.,Final Conc.\nLAB-OWN,2,9,9\n", []string{"อะฟลาทอกซิน", "***"}},
		"the same header three times":                   {"sample_id,AFB1,AFB1,AFB1\nLAB-OWN,1,2,3\n", []string{"AFB1", "AFB1"}},
		"a second sample ID column":                     {"Sample Code,AFB1,sample_id\nLAB-OLD,1,LAB-OWN\n", []string{"Sample Code"}},
	} {
		t.Run("reports "+name, func(t *testing.T) {
			t.Parallel()
			svc := NewService(&stubStore{findFn: func(context.Context, []string) (map[string]ExistingSample, error) {
				return map[string]ExistingSample{"LAB-OWN": {SampleID: "LAB-OWN", RecordedByID: &ownerA}}, nil
			}}, nil, Config{})
			got, err := svc.Preview(ctx, assistant, true, ModeUpdate, "titles.csv", strings.NewReader(tc.csv))
			if err != nil || got.ValidRows != 1 || !slices.Equal(got.IgnoredColumns, tc.want) {
				t.Fatalf("preview = %+v, err=%v, want ignored %v", got, err, tc.want)
			}
		})
	}

	t.Run("file without toxin columns has zero blanks and no ignored columns", func(t *testing.T) {
		t.Parallel()
		svc := NewService(&stubStore{findFn: func(context.Context, []string) (map[string]ExistingSample, error) {
			return map[string]ExistingSample{}, nil
		}}, signer, Config{})
		got, err := svc.Preview(ctx, assistant, true, ModeCreate, "details.csv",
			strings.NewReader("sample_id,sub_type,region,province\nLAB-NONE,Rice,Central,Bangkok\n"))
		if err != nil || got.TotalRows != 1 || got.ValidRows != 1 || got.BlankToxinCells != 0 ||
			got.IgnoredColumns == nil || len(got.IgnoredColumns) != 0 {
			t.Fatalf("no-toxin preview = %+v, err=%v", got, err)
		}
	})
}

func TestServicePreviewStopsOnCancellation(t *testing.T) {
	t.Parallel()
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	svc := NewService(&stubStore{}, nil, Config{})
	actor := rbac.Identity{UserID: 4, Role: rbac.RoleResearcher}
	_, err := svc.Preview(ctx, actor, true, ModeUpdate, "bulk.csv", strings.NewReader("sample_id,AFB1\nLAB-1,1\n"))
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("cancelled preview = %v", err)
	}
}

func TestReportStringCostCoversJSONEscapes(t *testing.T) {
	t.Parallel()
	for _, raw := range []string{"ไทย", "<LOD>", "\n\t\x00", "ABC\"\\", "\u2028\u2029", "\xff"} {
		encoded, err := json.Marshal(raw)
		if err != nil {
			t.Fatal(err)
		}
		if got := reportStringCost(raw); got < int64(len(encoded)-2) {
			t.Errorf("estimated cost for %q = %d, JSON cost = %d", raw, got, len(encoded)-2)
		}
	}
}

func BenchmarkPreviewCSV20MB(b *testing.B) {
	var buf bytes.Buffer
	buf.Write(utf8BOM)
	buf.WriteString("sample_id,food_feed_type,sub_type,region,province,district,collection_date,AFB1,AFB2,DON,FB1,FB2,ZEA,OTA,T-2\n")
	var count int
	for buf.Len() < 19<<20 {
		count++
		fmt.Fprintf(&buf, "LAB-2026-%06d,food,Rice,Central,Bangkok,Chatuchak,2026-05-12,0.00001,0,500,<LOD,1.25,,2.5,ND\n", count)
	}
	benchmarkPreviewCSV(b, buf.Bytes(), count)
}

func BenchmarkPreviewCSVFullPanel(b *testing.B) {
	const count = 20_000
	var buf bytes.Buffer
	buf.Write(utf8BOM)
	buf.WriteString("sample_id,food_feed_type,sub_type,region,province,district,collection_date,")
	codes := samples.TemplateToxinCodes()
	buf.WriteString(strings.Join(codes, ",") + "\n")
	cells := []string{",0.1", ",0", ",<LOD", ",", ",2"}
	var panel strings.Builder
	for i := range codes {
		panel.WriteString(cells[i%len(cells)])
	}
	for i := range count {
		fmt.Fprintf(&buf, "LAB-2026-%06d,food,Rice,Central,Bangkok,Chatuchak,2026-05-12%s\n", i, panel.String())
	}
	benchmarkPreviewCSV(b, buf.Bytes(), count)
}

func benchmarkPreviewCSV(b *testing.B, data []byte, count int) {
	signer, err := platform.NewHMACSigner(strings.Repeat("s", 32))
	if err != nil {
		b.Fatal(err)
	}
	store := &stubStore{findFn: func(context.Context, []string) (map[string]ExistingSample, error) {
		return nil, nil
	}}
	svc := NewService(store, signer, Config{})
	actor := rbac.Identity{UserID: 4, Role: rbac.RoleResearcher}
	b.ReportAllocs()
	b.SetBytes(int64(len(data)))
	for b.Loop() {
		preview, err := svc.Preview(b.Context(), actor, true, ModeCreate, "bench.csv", bytes.NewReader(data))
		if err != nil || preview.ValidRows != count || len(preview.FailedRows) != 0 {
			b.Fatalf("bulk preview: valid=%d failures=%d err=%v", preview.ValidRows, len(preview.FailedRows), err)
		}
	}
}

type stubStore struct {
	findFn      func(ctx context.Context, ids []string) (map[string]ExistingSample, error)
	createFn    func(ctx context.Context, row ParsedRow, actorID int64) error
	overwriteFn func(ctx context.Context, row ParsedRow, actorID int64, scope rbac.ScopeFilter) error
	updateFn    func(ctx context.Context, row ParsedRow, actorID int64, scope rbac.ScopeFilter) error
	saved       [][]string // the sample_ids of every transaction that was committed
	writes      []RowWrite // every row offered to SaveRows
	stubJobs
}

func (s *stubStore) FindExistingBySampleIDs(ctx context.Context, ids []string) (map[string]ExistingSample, error) {
	if s.findFn == nil {
		found := make(map[string]ExistingSample, len(ids))
		for _, id := range ids {
			found[id] = ExistingSample{SampleID: id}
		}
		return found, nil
	}
	return s.findFn(ctx, ids)
}

// SaveRows offers each row to the function for its action. Like the database, an error that is no refusal undoes them all.
func (s *stubStore) SaveRows(ctx context.Context, writes []RowWrite, actorID int64, scope rbac.ScopeFilter) ([]error, error) {
	refused := make([]error, len(writes))
	var saved []string
	for i, w := range writes {
		s.writes = append(s.writes, w)
		var err error
		switch w.Action {
		case audit.ImportCreate:
			err = s.createFn(ctx, w.Row, actorID)
		case audit.ImportOverwrite:
			err = s.overwriteFn(ctx, w.Row, actorID, scope)
		default:
			err = s.updateFn(ctx, w.Row, actorID, scope)
		}
		if err != nil && !isRefusal(err) {
			return nil, err
		}
		if refused[i] = err; err == nil {
			saved = append(saved, w.Row.SampleID)
		}
	}
	s.saved = append(s.saved, saved)
	return refused, nil
}

func TestServiceBuildTemplate(t *testing.T) {
	t.Parallel()
	svc := NewService(&stubStore{}, nil, Config{})
	researcher := rbac.Identity{UserID: 10, Role: rbac.RoleResearcher}

	if _, _, err := svc.BuildTemplate(rbac.Identity{}, false, ModeCreate, FormatCSV, &bytes.Buffer{}); !errors.Is(err, ErrUnauthenticated) {
		t.Fatalf("expected ErrUnauthenticated, got %v", err)
	}
	if _, _, err := svc.BuildTemplate(rbac.Identity{Role: rbac.RoleGuest}, true, ModeCreate, FormatCSV, &bytes.Buffer{}); !errors.Is(err, ErrInsufficientPermission) {
		t.Fatalf("expected ErrInsufficientPermission, got %v", err)
	}
	if _, _, err := svc.BuildTemplate(researcher, true, "bad", FormatCSV, &bytes.Buffer{}); !errors.Is(err, ErrValidation) {
		t.Fatalf("expected ErrValidation for bad mode")
	}
	if _, _, err := svc.BuildTemplate(researcher, true, ModeCreate, "pdf", &bytes.Buffer{}); !errors.Is(err, ErrValidation) {
		t.Fatalf("expected ErrValidation for bad format")
	}

	var csvOut bytes.Buffer
	nameCSV, ctCSV, err := svc.BuildTemplate(researcher, true, ModeCreate, FormatCSV, &csvOut)
	if err != nil || nameCSV != "agriscan-create-template.csv" || !strings.Contains(ctCSV, "text/csv") ||
		!bytes.HasPrefix(csvOut.Bytes(), utf8BOM) || !strings.Contains(csvOut.String(), "sample_id,food_feed_type,sub_type") {
		t.Fatalf("unexpected CSV template: %q %q err=%v", nameCSV, ctCSV, err)
	}

	var xlsxOut bytes.Buffer
	nameXLSX, ctXLSX, err := svc.BuildTemplate(researcher, true, ModeUpdate, FormatXLSX, &xlsxOut)
	if err != nil || nameXLSX != "agriscan-update-template.xlsx" || !strings.Contains(ctXLSX, "spreadsheetml") {
		t.Fatalf("unexpected XLSX template: %q %q err=%v", nameXLSX, ctXLSX, err)
	}
	xf, err := excelize.OpenReader(bytes.NewReader(xlsxOut.Bytes()))
	if err != nil {
		t.Fatalf("generated update XLSX invalid: %v", err)
	}
	_ = xf.Close()
}

func TestServicePreview(t *testing.T) {
	t.Parallel()
	ctx := t.Context()
	signer, err := platform.NewHMACSigner("test-secret-for-service-tokens-32b")
	if err != nil {
		t.Fatalf("NewHMACSigner: %v", err)
	}
	assistant := rbac.Identity{UserID: 10, Role: rbac.RoleResearchAssistant}
	ownerA := int64(10)
	ownerB := int64(20)

	t.Run("Preview handles create duplicates, update unmatched & scope forbidden, parser FailedRows preservation, and errors", func(t *testing.T) {
		t.Parallel()
		dbErr := errors.New("db unavailable")
		svc := NewService(&stubStore{
			findFn: func(_ context.Context, ids []string) (map[string]ExistingSample, error) {
				if len(ids) > 0 && ids[0] == "DB-ERR" {
					return nil, dbErr
				}
				return map[string]ExistingSample{
					"LAB-A": {ID: 1, SampleID: "LAB-A", RecordedByID: &ownerA},
					"LAB-B": {ID: 2, SampleID: "LAB-B", RecordedByID: &ownerB},
				}, nil
			},
		}, signer, Config{MaxFileBytes: DefaultMaxFileBytes})

		if _, err := svc.Preview(ctx, rbac.Identity{}, false, ModeCreate, "a.csv", strings.NewReader("")); !errors.Is(err, ErrUnauthenticated) {
			t.Fatalf("expected ErrUnauthenticated")
		}
		if _, err := svc.Preview(ctx, rbac.Identity{Role: rbac.RoleGuest}, true, ModeCreate, "a.csv", strings.NewReader("")); !errors.Is(err, ErrInsufficientPermission) {
			t.Fatalf("expected ErrInsufficientPermission for Guest")
		}
		if _, err := svc.Preview(ctx, assistant, true, ModeCreate, "bad.txt", strings.NewReader("x")); !errors.Is(err, ErrInvalidFileFormat) {
			t.Fatalf("expected ErrInvalidFileFormat")
		}
		if _, err := svc.Preview(ctx, assistant, true, ModeUpdate, "u.csv", strings.NewReader("sample_id,AFB1\nDB-ERR,1\n")); !errors.Is(err, dbErr) {
			t.Fatalf("expected dbErr propagation, got %v", err)
		}

		// Create preview detects LAB-A duplicate, preserves parser FailedRows (TEST-1), and signs verifiable preview_token.
		createCSV := "sample_id,sub_type,region,province,AFB1\nLAB-A,Rice,Central,Bangkok,1\nLAB-NEW,Rice,Central,Bangkok,2\nTEST-1,Rice,Central,Bangkok,3\n"
		prevCreate, err := svc.Preview(ctx, assistant, true, ModeCreate, "c.csv", strings.NewReader(createCSV))
		if err != nil || prevCreate.TotalRows != 3 || prevCreate.ValidRows != 2 ||
			len(prevCreate.DuplicateSampleIDs) != 1 || prevCreate.DuplicateSampleIDs[0] != "LAB-A" ||
			len(prevCreate.UnmatchedSampleIDs) != 0 ||
			len(prevCreate.FailedRows) != 1 || prevCreate.FailedRows[0].Code != "RESERVED_SAMPLE_ID" {
			t.Fatalf("unexpected create preview: %+v err=%v", prevCreate, err)
		}
		if claims, err := verifyPreviewToken(signer, prevCreate.PreviewToken, assistant.UserID, ModeCreate, csvFile(createCSV), time.Now()); err != nil || claims.Rows != prevCreate.TotalRows || claims.Rows != 3 ||
			!claims.matchesDuplicates([]string{"LAB-A"}, map[string]ExistingSample{"LAB-A": {ID: 1, SampleID: "LAB-A"}}) {
			t.Fatalf("PreviewToken verification = %+v, %v; want total rows %d", claims, err, prevCreate.TotalRows)
		}

		// Update preview separates matched (LAB-A), scope_forbidden (LAB-B), unmatched (LAB-MISS), and keeps empty PreviewToken.
		updateCSV := "sample_id,AFB1\nLAB-A,1\nLAB-B,2\nLAB-MISS,3\n"
		prevUpdate, err := svc.Preview(ctx, assistant, true, ModeUpdate, "u.csv", strings.NewReader(updateCSV))
		if err != nil || prevUpdate.ValidRows != 1 || prevUpdate.PreviewToken != "" ||
			len(prevUpdate.DuplicateSampleIDs) != 0 ||
			len(prevUpdate.UnmatchedSampleIDs) != 1 || prevUpdate.UnmatchedSampleIDs[0] != "LAB-MISS" ||
			len(prevUpdate.FailedRows) != 1 || prevUpdate.FailedRows[0].SampleID != "LAB-B" || prevUpdate.FailedRows[0].Code != "SCOPE_FORBIDDEN" {
			t.Fatalf("unexpected update preview: %+v err=%v", prevUpdate, err)
		}
	})

}

func TestServiceUploadTimeoutsDefaultAndOverride(t *testing.T) {
	t.Parallel()
	svc := NewService(nil, nil, Config{})
	if svc.uploadReadTimeout != 75*time.Second || svc.uploadWriteTimeout != 90*time.Second {
		t.Fatalf("defaults = %s / %s, want 75s / 90s", svc.uploadReadTimeout, svc.uploadWriteTimeout)
	}
	svc = NewService(nil, nil, Config{UploadReadTimeout: -time.Second, UploadWriteTimeout: -time.Second})
	if svc.uploadReadTimeout != 75*time.Second || svc.uploadWriteTimeout != 90*time.Second {
		t.Fatalf("non-positive = %s / %s, want defaults", svc.uploadReadTimeout, svc.uploadWriteTimeout)
	}
	svc = NewService(nil, nil, Config{UploadReadTimeout: 200 * time.Millisecond, UploadWriteTimeout: 400 * time.Millisecond})
	if svc.uploadReadTimeout != 200*time.Millisecond || svc.uploadWriteTimeout != 400*time.Millisecond {
		t.Fatalf("override = %s / %s", svc.uploadReadTimeout, svc.uploadWriteTimeout)
	}
}

func TestUpdateTemplatesRejectAccountsWithoutImportPermission(t *testing.T) {
	t.Parallel()
	svc := NewService(nil, nil, Config{})
	user := rbac.Identity{UserID: 10, Role: rbac.RoleUser}
	if columns, err := svc.UpdateTemplateColumns(user, true); columns != nil || !errors.Is(err, ErrInsufficientPermission) {
		t.Fatalf("update columns = %v, %v, want permission error and no columns", columns, err)
	}
	var out bytes.Buffer
	if err := svc.BuildPrefilledTemplate(t.Context(), user, true, []string{"A"}, []string{"AFB1"}, &out); !errors.Is(err, ErrInsufficientPermission) || out.Len() != 0 {
		t.Fatalf("prefilled template = %d bytes, %v, want permission error and no file", out.Len(), err)
	}
}

func TestPrefilledTemplateKeepsIDsAndOnlyRequestedResults(t *testing.T) {
	t.Parallel()
	owner, other := int64(17), int64(18)
	assistant := rbac.Identity{UserID: owner, Role: rbac.RoleResearchAssistant}
	admin := rbac.Identity{UserID: owner, Role: rbac.RoleAdministrator}
	const ownID = "=001"
	const otherID = "00042"
	dbErr := errors.New("unavailable")
	svc := NewService(&stubStore{findFn: func(_ context.Context, ids []string) (map[string]ExistingSample, error) {
		if ids[0] == "DB-FAIL" {
			return nil, dbErr
		}
		return map[string]ExistingSample{ownID: {RecordedByID: &owner}, otherID: {RecordedByID: &other}}, nil
	}}, nil, Config{})
	ctx := context.Background()
	for _, tc := range []struct {
		name         string
		ids, columns []string
		want         error
	}{
		{"no columns", []string{ownID}, nil, ErrValidation},
		{"unknown column", []string{ownID}, []string{"sample_id"}, ErrValidation},
		{"duplicate column", []string{ownID}, []string{"AFB1", "AFB1"}, ErrValidation},
		{"no IDs", nil, []string{"AFB1"}, ErrValidation},
		{"duplicate IDs", []string{ownID, ownID}, []string{"AFB1"}, ErrValidation},
		{"unmatched ID", []string{"missing"}, []string{"AFB1"}, ErrInsufficientPermission},
		{"another owner", []string{ownID, otherID}, []string{"AFB1"}, ErrInsufficientPermission},
		{"store failure", []string{"DB-FAIL"}, []string{"AFB1"}, dbErr},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var out bytes.Buffer
			err := svc.BuildPrefilledTemplate(ctx, assistant, true, tc.ids, tc.columns, &out)
			if !errors.Is(err, tc.want) || out.Len() != 0 {
				t.Fatalf("err = %v, wrote %d bytes, want %v with no file", err, out.Len(), tc.want)
			}
		})
	}

	var out bytes.Buffer
	if err := svc.BuildPrefilledTemplate(ctx, admin, true, []string{ownID, otherID}, []string{"AFB1"}, &out); err != nil {
		t.Fatal(err)
	}
	workbook, err := excelize.OpenReader(&out)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = workbook.Close() }()
	rows, err := workbook.GetRows("Sheet1")
	want := [][]string{{"sample_id", "AFB1"}, {ownID}, {otherID}}
	if err != nil || !slices.EqualFunc(rows, want, slices.Equal[[]string]) {
		t.Fatalf("rows = %v, err = %v, want %v", rows, err, want)
	}
	formula, err := workbook.GetCellFormula("Sheet1", "A2")
	if err != nil || formula != "" {
		t.Fatalf("sample ID should be text, formula = %q, err = %v", formula, err)
	}
}
