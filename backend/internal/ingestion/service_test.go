package ingestion

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/xuri/excelize/v2"

	"github.com/agriscan-pro/agriscan/backend/internal/platform"
	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
)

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
	researcher := rbac.Identity{UserID: 10, Role: rbac.RoleResearcher}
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
		got, err := svc.Preview(ctx, researcher, true, ModeCreate, "blanks.csv", strings.NewReader(csv))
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
		got, err := svc.Preview(ctx, researcher, true, ModeCreate, "dup.csv", strings.NewReader(csv))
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
		got, err := svc.Preview(ctx, researcher, true, ModeUpdate, "update.csv", strings.NewReader(csv))
		if err != nil || got.TotalRows != 4 || got.ValidRows != 1 || got.BlankToxinCells != 2 ||
			!slices.Equal(got.UnmatchedSampleIDs, []string{"LAB-MISS"}) ||
			!slices.Equal(got.IgnoredColumns, []string{"sub_type", "food_feed_type"}) || len(got.FailedRows) != 2 ||
			got.FailedRows[0].Code != "INVALID_TOXIN_VALUE" || got.FailedRows[1].Code != "SCOPE_FORBIDDEN" {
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
		got, err := svc.Preview(ctx, researcher, true, ModeUpdate, "lcms.csv", strings.NewReader(twoRowCSV))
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
			got, err := svc.Preview(ctx, researcher, true, ModeUpdate, "titles.csv", strings.NewReader(tc.csv))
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
		got, err := svc.Preview(ctx, researcher, true, ModeCreate, "details.csv",
			strings.NewReader("sample_id,sub_type,region,province\nLAB-NONE,Rice,Central,Bangkok\n"))
		if err != nil || got.TotalRows != 1 || got.ValidRows != 1 || got.BlankToxinCells != 0 ||
			got.IgnoredColumns == nil || len(got.IgnoredColumns) != 0 {
			t.Fatalf("no-toxin preview = %+v, err=%v", got, err)
		}
	})
}

func TestServiceCommitChecksWholeFileBeforeWriting(t *testing.T) {
	t.Parallel()
	actor := rbac.Identity{UserID: 4, Role: rbac.RoleResearcher}
	const valid = "sample_id,AFB1\nLAB-1,1\nLAB-2,2\n"
	for _, tc := range []struct {
		name   string
		file   string
		budget int64
		want   error
	}{
		{"semantic report limit", valid, 500, ErrReportTooLarge},
		{"late CSV syntax error", "sample_id,AFB1\nLAB-1,1\nLAB-2,\"", defaultMaxReportCost, ErrInvalidFileFormat},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			store := &stubStore{updateFn: func(_ context.Context, row ParsedRow, _ int64, _ rbac.ScopeFilter) error {
				t.Errorf("unexpected write to %q before validating complete file", row.SampleID)
				return nil
			}}
			svc := NewService(store, nil, Config{MaxReportCost: tc.budget})
			res, err := svc.Commit(t.Context(), actor, true, CommitRequest{
				Mode: ModeUpdate, Filename: "bulk.csv", File: strings.NewReader(tc.file),
			})
			if !errors.Is(err, tc.want) || res.UpdatedCount != 0 {
				t.Fatalf("commit = %+v, %v, want no writes and %v", res, err, tc.want)
			}
		})
	}
}

func TestServiceCommitKeepsRejectedRowsWhileReplayingValidRows(t *testing.T) {
	t.Parallel()
	actor := rbac.Identity{UserID: 4, Role: rbac.RoleResearcher}
	var updated []string
	store := &stubStore{updateFn: func(_ context.Context, row ParsedRow, _ int64, _ rbac.ScopeFilter) error {
		updated = append(updated, row.SampleID)
		return nil
	}}
	svc := NewService(store, nil, Config{})
	res, err := svc.Commit(t.Context(), actor, true, CommitRequest{
		Mode: ModeUpdate, Filename: "results.csv", File: strings.NewReader("sample_id,AFB1\nLAB-1,invalid\nLAB-2,0.00001\n"),
	})
	if err != nil || res.UpdatedCount != 1 || !slices.Equal(updated, []string{"LAB-2"}) ||
		len(res.FailedRows) != 1 || res.FailedRows[0].SampleID != "LAB-1" || res.FailedRows[0].Code != "INVALID_TOXIN_VALUE" {
		t.Fatalf("commit result: %+v, updated=%v, err=%v", res, updated, err)
	}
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
	b.SetBytes(int64(buf.Len()))
	for b.Loop() {
		preview, err := svc.Preview(b.Context(), actor, true, ModeCreate, "bench.csv", bytes.NewReader(buf.Bytes()))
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
}

func (s *stubStore) FindExistingBySampleIDs(ctx context.Context, ids []string) (map[string]ExistingSample, error) {
	return s.findFn(ctx, ids)
}
func (s *stubStore) CreateSampleRow(ctx context.Context, row ParsedRow, actorID int64) error {
	return s.createFn(ctx, row, actorID)
}
func (s *stubStore) OverwriteSampleRow(ctx context.Context, row ParsedRow, actorID int64, scope rbac.ScopeFilter) error {
	return s.overwriteFn(ctx, row, actorID, scope)
}
func (s *stubStore) UpdateResultsRow(ctx context.Context, row ParsedRow, actorID int64, scope rbac.ScopeFilter) error {
	return s.updateFn(ctx, row, actorID, scope)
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

func TestServicePreviewAndCommit(t *testing.T) {
	t.Parallel()
	ctx := t.Context()
	signer, err := platform.NewHMACSigner("test-secret-for-service-tokens-32b")
	if err != nil {
		t.Fatalf("NewHMACSigner: %v", err)
	}
	researcher := rbac.Identity{UserID: 10, Role: rbac.RoleResearcher}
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
		if _, err := svc.Preview(ctx, researcher, true, ModeCreate, "bad.txt", strings.NewReader("x")); !errors.Is(err, ErrInvalidFileFormat) {
			t.Fatalf("expected ErrInvalidFileFormat")
		}
		if _, err := svc.Preview(ctx, researcher, true, ModeUpdate, "u.csv", strings.NewReader("sample_id,AFB1\nDB-ERR,1\n")); !errors.Is(err, dbErr) {
			t.Fatalf("expected dbErr propagation, got %v", err)
		}

		// Create preview detects LAB-A duplicate, preserves parser FailedRows (TEST-1), and signs verifiable preview_token.
		createCSV := "sample_id,sub_type,region,province,AFB1\nLAB-A,Rice,Central,Bangkok,1\nLAB-NEW,Rice,Central,Bangkok,2\nTEST-1,Rice,Central,Bangkok,3\n"
		prevCreate, err := svc.Preview(ctx, researcher, true, ModeCreate, "c.csv", strings.NewReader(createCSV))
		if err != nil || prevCreate.TotalRows != 3 || prevCreate.ValidRows != 2 ||
			len(prevCreate.DuplicateSampleIDs) != 1 || prevCreate.DuplicateSampleIDs[0] != "LAB-A" ||
			len(prevCreate.UnmatchedSampleIDs) != 0 ||
			len(prevCreate.FailedRows) != 1 || prevCreate.FailedRows[0].Code != "RESERVED_SAMPLE_ID" {
			t.Fatalf("unexpected create preview: %+v err=%v", prevCreate, err)
		}
		if err := verifyPreviewToken(signer, prevCreate.PreviewToken, researcher.UserID, ModeCreate, sha256.Sum256([]byte(createCSV)), []string{"LAB-A"}, time.Now()); err != nil {
			t.Fatalf("PreviewToken verification failed: %v", err)
		}

		// Update preview separates matched (LAB-A), scope_forbidden (LAB-B), unmatched (LAB-MISS), and keeps empty PreviewToken.
		updateCSV := "sample_id,AFB1\nLAB-A,1\nLAB-B,2\nLAB-MISS,3\n"
		prevUpdate, err := svc.Preview(ctx, researcher, true, ModeUpdate, "u.csv", strings.NewReader(updateCSV))
		if err != nil || prevUpdate.ValidRows != 1 || prevUpdate.PreviewToken != "" ||
			len(prevUpdate.DuplicateSampleIDs) != 0 ||
			len(prevUpdate.UnmatchedSampleIDs) != 1 || prevUpdate.UnmatchedSampleIDs[0] != "LAB-MISS" ||
			len(prevUpdate.FailedRows) != 1 || prevUpdate.FailedRows[0].SampleID != "LAB-B" || prevUpdate.FailedRows[0].Code != "SCOPE_FORBIDDEN" {
			t.Fatalf("unexpected update preview: %+v err=%v", prevUpdate, err)
		}
	})

	t.Run("Commit create covers skip, overwrite, race, and scope forwarding", func(t *testing.T) {
		t.Parallel()
		csvCreate := "sample_id,sub_type,region,province,AFB1\n" +
			"DUP-SKIP,Rice,Central,Bangkok,1\n" +
			"NEW-OK,Rice,Central,Bangkok,2\n" +
			"RACE-NEW,Rice,Central,Bangkok,3\n" +
			"DB-ERR,Rice,Central,Bangkok,4\n" +
			"TEST-ROW,Rice,Central,Bangkok,5\n"
		tokSkip := issuePreviewToken(signer, 0, researcher.UserID, ModeCreate, sha256.Sum256([]byte(csvCreate)), []string{"DUP-SKIP"}, time.Now())

		var gotOVActor int64
		var gotOVScope rbac.ScopeFilter
		svc := NewService(&stubStore{
			findFn: func(_ context.Context, ids []string) (map[string]ExistingSample, error) {
				if !slices.Equal(ids, []string{"DUP-SKIP"}) {
					t.Fatalf("skip lookup IDs = %v", ids)
				}
				return map[string]ExistingSample{"DUP-SKIP": {SampleID: "DUP-SKIP"}}, nil
			},
			createFn: func(_ context.Context, row ParsedRow, _ int64) error {
				switch row.SampleID {
				case "RACE-NEW":
					return ErrDuplicateRace
				case "DB-ERR":
					return errors.New("db fail")
				default:
					return nil
				}
			},
			overwriteFn: func(_ context.Context, row ParsedRow, actorID int64, scope rbac.ScopeFilter) error {
				gotOVActor = actorID
				gotOVScope = scope
				switch row.SampleID {
				case "OV-OK":
					return nil
				case "OV-SCOPE":
					return ErrScopeForbidden
				case "OV-VANISH":
					return ErrDuplicateRace
				default:
					return errors.New("db overwrite fail")
				}
			},
		}, signer, Config{})

		if _, err := svc.Commit(ctx, rbac.Identity{}, false, CommitRequest{Mode: ModeCreate}); !errors.Is(err, ErrUnauthenticated) {
			t.Fatalf("expected ErrUnauthenticated")
		}
		if _, err := svc.Commit(ctx, rbac.Identity{Role: rbac.RoleGuest}, true, CommitRequest{Mode: ModeCreate}); !errors.Is(err, ErrInsufficientPermission) {
			t.Fatalf("expected ErrInsufficientPermission for Guest")
		}
		if _, err := svc.Commit(ctx, researcher, true, CommitRequest{Mode: ModeCreate, DuplicatePolicy: "invalid"}); !errors.Is(err, ErrValidation) {
			t.Fatalf("expected ErrValidation for duplicate_policy")
		}
		if _, err := svc.Commit(ctx, researcher, true, CommitRequest{Mode: ModeCreate, DuplicatePolicy: PolicySkip, Filename: "bad.txt", File: strings.NewReader("x")}); !errors.Is(err, ErrInvalidFileFormat) {
			t.Fatalf("expected ErrInvalidFileFormat")
		}
		if _, err := svc.Commit(ctx, researcher, true, CommitRequest{Mode: ModeCreate, DuplicatePolicy: PolicySkip, Filename: "c.csv", File: strings.NewReader(csvCreate), PreviewToken: "bad"}); !errors.Is(err, ErrPreviewInvalid) {
			t.Fatalf("expected ErrPreviewInvalid")
		}

		// Zero writes with skip-only confirmed set.
		csvOnlySkip := "sample_id,sub_type,region,province,AFB1\nDUP-SKIP,Rice,Central,Bangkok,1\n"
		resZero, err := svc.Commit(ctx, researcher, true, CommitRequest{
			Mode:                  ModeCreate,
			Filename:              "skip.csv",
			File:                  strings.NewReader(csvOnlySkip),
			PreviewToken:          issuePreviewToken(signer, 0, researcher.UserID, ModeCreate, sha256.Sum256([]byte(csvOnlySkip)), []string{"DUP-SKIP"}, time.Now()),
			ConfirmedDuplicateIDs: []string{" DUP-SKIP\t", "DUP-SKIP", " "},
			DuplicatePolicy:       PolicySkip,
		})
		if err != nil || resZero.SkippedCount != 1 || resZero.CreatedCount != 0 {
			t.Fatalf("expected 1 skipped & 0 created: %+v err=%v", resZero, err)
		}

		// PolicySkip: verifies parser FailedRows preserved + create race + internal error codes.
		resSkip, err := svc.Commit(ctx, researcher, true, CommitRequest{
			Mode:                  ModeCreate,
			Filename:              "c.csv",
			File:                  strings.NewReader(csvCreate),
			PreviewToken:          tokSkip,
			ConfirmedDuplicateIDs: []string{"DUP-SKIP"},
			DuplicatePolicy:       PolicySkip,
		})
		if err != nil || resSkip.SkippedCount != 1 || resSkip.CreatedCount != 1 || len(resSkip.FailedRows) != 3 ||
			resSkip.FailedRows[0].Code != "RESERVED_SAMPLE_ID" ||
			resSkip.FailedRows[1].Code != "DUPLICATE_REQUIRES_CONFIRMATION" ||
			resSkip.FailedRows[2].Code != "INTERNAL_ERROR" {
			t.Fatalf("unexpected skip commit: %+v err=%v", resSkip, err)
		}

		// PolicyOverwrite: verifies OverwrittenCount & researcher own_samples scope forwarding.
		csvOV := "sample_id,sub_type,region,province,AFB1\nOV-OK,Rice,Central,Bangkok,1\nOV-SCOPE,Rice,Central,Bangkok,2\nOV-VANISH,Rice,Central,Bangkok,3\nOV-ERR,Rice,Central,Bangkok,4\n"
		dups := []string{"OV-OK", "OV-SCOPE", "OV-VANISH", "OV-ERR"}
		tokOV := issuePreviewToken(signer, 0, researcher.UserID, ModeCreate, sha256.Sum256([]byte(csvOV)), dups, time.Now())
		resOV, err := svc.Commit(ctx, researcher, true, CommitRequest{
			Mode:                  ModeCreate,
			Filename:              "ov.csv",
			File:                  strings.NewReader(csvOV),
			PreviewToken:          tokOV,
			ConfirmedDuplicateIDs: dups,
			DuplicatePolicy:       PolicyOverwrite,
		})
		if err != nil || resOV.OverwrittenCount != 1 || len(resOV.FailedRows) != 3 ||
			resOV.FailedRows[0].Code != "SCOPE_FORBIDDEN" ||
			resOV.FailedRows[1].Code != "DUPLICATE_REQUIRES_CONFIRMATION" ||
			resOV.FailedRows[2].Code != "INTERNAL_ERROR" ||
			gotOVActor != researcher.UserID || gotOVScope.Scope != rbac.ScopeOwnSamples {
			t.Fatalf("unexpected overwrite commit: %+v actor=%d scope=%+v err=%v", resOV, gotOVActor, gotOVScope, err)
		}
	})

	t.Run("Commit update covers updated, unmatched, scope_forbidden, error, and scope forwarding", func(t *testing.T) {
		t.Parallel()
		var gotActor int64
		var gotScope rbac.ScopeFilter
		admin := rbac.Identity{UserID: 1, Role: rbac.RoleAdministrator}
		svc := NewService(&stubStore{
			updateFn: func(_ context.Context, row ParsedRow, actorID int64, scope rbac.ScopeFilter) error {
				gotActor = actorID
				gotScope = scope
				switch row.SampleID {
				case "U-OK":
					return nil
				case "U-MISS":
					return ErrSampleNotFound
				case "U-SCOPE":
					return ErrScopeForbidden
				default:
					return errors.New("db fail")
				}
			},
		}, signer, Config{})

		updCSV := "sample_id,AFB1\nU-OK,1\nU-MISS,2\nU-SCOPE,3\nU-ERR,4\n"
		res, err := svc.Commit(ctx, admin, true, CommitRequest{
			Mode:     ModeUpdate,
			Filename: "upd.csv",
			File:     strings.NewReader(updCSV),
		})
		if err != nil || res.UpdatedCount != 1 ||
			len(res.UnmatchedSampleIDs) != 1 || res.UnmatchedSampleIDs[0] != "U-MISS" ||
			len(res.FailedRows) != 2 || res.FailedRows[0].Code != "SCOPE_FORBIDDEN" || res.FailedRows[1].Code != "INTERNAL_ERROR" ||
			gotActor != 1 || gotScope.Scope != rbac.ScopeLabAllSamples {
			t.Fatalf("unexpected update commit: %+v actor=%d scope=%+v err=%v", res, gotActor, gotScope, err)
		}
	})
}

func TestServiceSkipRechecksConfirmedDuplicate(t *testing.T) {
	t.Parallel()
	signer, err := platform.NewHMACSigner("service-test-preview-token-secret-32b")
	if err != nil {
		t.Fatal(err)
	}
	actor := rbac.Identity{UserID: 10, Role: rbac.RoleResearcher}
	const file = "sample_id,sub_type,region,province,AFB1\nDUP,Rice,Central,Bangkok,1\nNEW,Rice,Central,Bangkok,2\n"
	for _, tc := range []struct {
		name       string
		lookupErr  error
		failedCode string
	}{
		{name: "deleted", failedCode: "DUPLICATE_REQUIRES_CONFIRMATION"},
		{name: "lookup unavailable", lookupErr: errors.New("lookup unavailable"), failedCode: "INTERNAL_ERROR"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			var createdIDs []string
			store := &stubStore{
				findFn: func(_ context.Context, ids []string) (map[string]ExistingSample, error) {
					if !slices.Equal(ids, []string{"DUP", "NEW"}) {
						t.Fatalf("preview lookup IDs = %v", ids)
					}
					return map[string]ExistingSample{"DUP": {SampleID: "DUP"}}, nil
				},
				createFn: func(_ context.Context, row ParsedRow, _ int64) error {
					createdIDs = append(createdIDs, row.SampleID)
					return nil
				},
			}
			svc := NewService(store, signer, Config{PreviewTTL: time.Minute})
			preview, err := svc.Preview(t.Context(), actor, true, ModeCreate, "sample.csv", strings.NewReader(file))
			if err != nil || !slices.Equal(preview.DuplicateSampleIDs, []string{"DUP"}) {
				t.Fatalf("preview = %+v, err = %v", preview, err)
			}
			store.findFn = func(_ context.Context, ids []string) (map[string]ExistingSample, error) {
				if !slices.Equal(ids, []string{"DUP"}) {
					t.Fatalf("commit lookup IDs = %v", ids)
				}
				return nil, tc.lookupErr
			}
			result, err := svc.Commit(t.Context(), actor, true, CommitRequest{
				Mode:                  ModeCreate,
				Filename:              "sample.csv",
				File:                  strings.NewReader(file),
				PreviewToken:          preview.PreviewToken,
				ConfirmedDuplicateIDs: preview.DuplicateSampleIDs,
				DuplicatePolicy:       PolicySkip,
			})
			if err != nil || result.SkippedCount != 0 || result.CreatedCount != 1 ||
				len(result.FailedRows) != 1 || result.FailedRows[0].Code != tc.failedCode ||
				result.FailedRows[0].SampleID != "DUP" || result.FailedRows[0].RowNumber != 2 ||
				!slices.Equal(createdIDs, []string{"NEW"}) {
				t.Fatalf("commit = %+v, created IDs = %v, err = %v", result, createdIDs, err)
			}
		})
	}
}

func TestPrefilledTemplateKeepsIDsAndOnlyRequestedResults(t *testing.T) {
	t.Parallel()
	owner, other := int64(17), int64(18)
	researcher := rbac.Identity{UserID: owner, Role: rbac.RoleResearcher}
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
			err := svc.BuildPrefilledTemplate(ctx, researcher, true, tc.ids, tc.columns, &out)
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

type countingBackup struct{ n int }

func (c *countingBackup) Request() { c.n++ }

func TestServiceCommitRequestsBackupOnlyWhenRowsWritten(t *testing.T) {
	t.Parallel()
	actor := rbac.Identity{UserID: 4, Role: rbac.RoleResearcher}
	for _, tc := range []struct {
		name    string
		file    string
		updated error
		want    int
	}{
		{"rows written", "sample_id,AFB1\nLAB-1,1\n", nil, 1},
		{"every row rejected", "sample_id,AFB1\nLAB-1,invalid\n", nil, 0},
		{"store failure writes nothing", "sample_id,AFB1\nLAB-1,1\n", errors.New("db down"), 0},
		{"preflight error writes nothing", "sample_id,AFB1\nLAB-1,1\nLAB-2,\"", nil, 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			backup := &countingBackup{}
			store := &stubStore{updateFn: func(context.Context, ParsedRow, int64, rbac.ScopeFilter) error { return tc.updated }}
			svc := NewService(store, nil, Config{Backup: backup})
			_, _ = svc.Commit(t.Context(), actor, true, CommitRequest{Mode: ModeUpdate, Filename: "r.csv", File: strings.NewReader(tc.file)})
			if backup.n != tc.want {
				t.Fatalf("backup requests = %d, want %d", backup.n, tc.want)
			}
		})
	}
}

func TestServiceCommitRequestsBackupWhenLateErrorFollowsWrites(t *testing.T) {
	t.Parallel()
	backup := &countingBackup{}
	ctx, cancel := context.WithCancel(t.Context())
	store := &stubStore{updateFn: func(context.Context, ParsedRow, int64, rbac.ScopeFilter) error {
		cancel() // the next row sees a cancelled context after this row was written
		return nil
	}}
	svc := NewService(store, nil, Config{Backup: backup})
	_, err := svc.Commit(ctx, rbac.Identity{UserID: 4, Role: rbac.RoleResearcher}, true, CommitRequest{
		Mode: ModeUpdate, Filename: "r.csv", File: strings.NewReader("sample_id,AFB1\nLAB-1,1\nLAB-2,2\n"),
	})
	if !errors.Is(err, context.Canceled) || backup.n != 1 {
		t.Fatalf("err=%v backup requests=%d, want canceled and 1", err, backup.n)
	}
}
