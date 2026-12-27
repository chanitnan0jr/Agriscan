package export

import (
	"bytes"
	"context"
	"encoding/csv"
	"errors"
	"fmt"
	"io"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/xuri/excelize/v2"

	"github.com/agriscan-pro/agriscan/backend/internal/audit"
	"github.com/agriscan-pro/agriscan/backend/internal/ingestion"
	"github.com/agriscan-pro/agriscan/backend/internal/platform"
	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
	"github.com/agriscan-pro/agriscan/backend/internal/samples"
)

type stubStore struct {
	streamFn func(ctx context.Context, f Filter, onToxins func([]string) error, emit func(Row) error) error
	auditFn  func(ctx context.Context, actorID int64, meta AuditMetadata) error
}

func (s *stubStore) StreamSamples(ctx context.Context, f Filter, onToxins func([]string) error, emit func(Row) error) error {
	return s.streamFn(ctx, f, onToxins, emit)
}

func (s *stubStore) WriteAuditLog(ctx context.Context, actorID int64, meta AuditMetadata) error {
	if s.auditFn == nil {
		return nil
	}
	return s.auditFn(ctx, actorID, meta)
}

// importRow saves one row the way an import does.
func importRow(ctx context.Context, store *ingestion.PGStore, action audit.Action, row ingestion.ParsedRow, scope rbac.ScopeFilter) error {
	refused, err := store.SaveRows(ctx, []ingestion.RowWrite{{Action: action, Row: row}}, scope.ActorID, scope)
	return errors.Join(append(refused, err)...)
}

func TestServiceValidationAndErrors(t *testing.T) {
	t.Parallel()

	fixedNow := func() time.Time { return time.Date(2026, 5, 22, 10, 30, 0, 0, time.UTC) }
	validScope := rbac.ScopeFilter{ActorID: 1, Scope: rbac.ScopeOwnSamples}

	svc := NewService(&stubStore{
		streamFn: func(context.Context, Filter, func([]string) error, func(Row) error) error {
			return nil
		},
	}, Config{Now: fixedNow, MaxSampleIDs: 2, MaxXLSXRows: 1, MaxConcurrentExports: 1})

	// Validation errors including ActorID == 0 on ScopeLabAllSamples.
	from := time.Date(2026, 5, 20, 0, 0, 0, 0, time.UTC)
	to := time.Date(2026, 5, 10, 0, 0, 0, 0, time.UTC)
	for _, tc := range []struct {
		name   string
		format Format
		filter Filter
		want   error
	}{
		{"unknown scope", FormatCSV, Filter{QueryFilter: samples.QueryFilter{Scope: rbac.ScopeFilter{Scope: rbac.ScopePublic}}}, ErrScopeForbidden},
		{"zero actor on own", FormatCSV, Filter{QueryFilter: samples.QueryFilter{Scope: rbac.ScopeFilter{ActorID: 0, Scope: rbac.ScopeOwnSamples}}}, ErrScopeForbidden},
		{"zero actor on lab", FormatCSV, Filter{QueryFilter: samples.QueryFilter{Scope: rbac.ScopeFilter{ActorID: 0, Scope: rbac.ScopeLabAllSamples}}}, ErrScopeForbidden},
		{"invalid format", Format("pdf"), Filter{QueryFilter: samples.QueryFilter{Scope: validScope}}, ErrValidation},
		{"invalid food_feed_type", FormatCSV, Filter{QueryFilter: samples.QueryFilter{Scope: validScope, FoodFeedType: "pet"}}, ErrValidation},
		{"invalid sample_type", FormatCSV, Filter{QueryFilter: samples.QueryFilter{Scope: validScope, SampleType: []string{"field", "lab"}}}, ErrValidation},
		{"invalid status", FormatCSV, Filter{QueryFilter: samples.QueryFilter{Scope: validScope, Status: "deleted"}}, ErrValidation},
		{"invalid sort", FormatCSV, Filter{QueryFilter: samples.QueryFilter{Scope: validScope, Sort: "evil;drop"}}, ErrValidation},
		{"from > to", FormatCSV, Filter{QueryFilter: samples.QueryFilter{Scope: validScope, From: &from, To: &to}}, ErrValidation},
		{"unknown recorded_by", FormatCSV, Filter{QueryFilter: samples.QueryFilter{Scope: validScope, RecordedBy: "7"}}, ErrValidation},
		{"empty normalized sample_ids", FormatCSV, Filter{QueryFilter: samples.QueryFilter{Scope: validScope}, SampleIDs: []string{" ", ""}}, ErrValidation},
		{"too many sample_ids", FormatCSV, Filter{QueryFilter: samples.QueryFilter{Scope: validScope}, SampleIDs: []string{"S1", "S2", "S3"}}, ErrValidation},
	} {
		err := svc.Export(t.Context(), tc.format, tc.filter, nil)
		if !errors.Is(err, tc.want) {
			t.Errorf("%s: got %v, want %v", tc.name, err, tc.want)
		}
	}

	t.Run("recorded_by=me is filled from the session actor", func(t *testing.T) {
		var got Filter
		svc := NewService(&stubStore{
			streamFn: func(_ context.Context, f Filter, onToxins func([]string) error, emit func(Row) error) error {
				got = f
				if err := onToxins(nil); err != nil {
					return err
				}
				return emit(Row{})
			},
		}, Config{Now: fixedNow})
		err := svc.Export(t.Context(), FormatCSV, Filter{QueryFilter: samples.QueryFilter{
			Scope: rbac.ScopeFilter{ActorID: 10, Scope: rbac.ScopeLabAllSamples}, RecordedBy: "me",
		}}, func(string, string) io.Writer { return io.Discard })
		if err != nil || got.RecordedBy != "me" || got.RecordedByID != 10 {
			t.Fatalf("session actor not applied: filter=%+v err=%v", got, err)
		}
	})

	// Default Config constructor + concurrency saturation -> ErrTooManyExports.
	defaultSvc := NewService(&stubStore{}, Config{})
	if defaultSvc.maxSampleIDs != defaultMaxSampleIDs || defaultSvc.maxXLSXRows != defaultMaxXLSXRows || cap(defaultSvc.slots) != defaultMaxConcurrentExports {
		t.Fatalf("unexpected default config values: maxIDs=%d maxXLSX=%d cap=%d", defaultSvc.maxSampleIDs, defaultSvc.maxXLSXRows, cap(defaultSvc.slots))
	}

	entered := make(chan struct{})
	release := make(chan struct{})
	busySvc := NewService(&stubStore{
		streamFn: func(context.Context, Filter, func([]string) error, func(Row) error) error {
			close(entered)
			<-release
			return ErrNoRecordsToExport
		},
	}, Config{MaxConcurrentExports: 1})

	done1 := make(chan error, 1)
	go func() {
		done1 <- busySvc.Export(t.Context(), FormatCSV, Filter{QueryFilter: samples.QueryFilter{Scope: validScope}}, nil)
	}()
	<-entered
	if err := busySvc.Export(t.Context(), FormatCSV, Filter{QueryFilter: samples.QueryFilter{Scope: validScope}}, nil); !errors.Is(err, ErrTooManyExports) {
		t.Fatalf("concurrent Export err = %v, want ErrTooManyExports", err)
	}
	close(release)
	if err := <-done1; !errors.Is(err, ErrNoRecordsToExport) {
		t.Fatalf("first Export err = %v, want ErrNoRecordsToExport", err)
	}

	// BOM / write failure before any row emitted does NOT write audit log.
	auditCalled := 0
	csvSinkErrSvc := NewService(&stubStore{
		streamFn: func(_ context.Context, _ Filter, onToxins func([]string) error, _ func(Row) error) error {
			return onToxins([]string{"AFB1"})
		},
		auditFn: func(context.Context, int64, AuditMetadata) error { auditCalled++; return nil },
	}, Config{Now: fixedNow})
	if err := csvSinkErrSvc.Export(t.Context(), FormatCSV, Filter{QueryFilter: samples.QueryFilter{Scope: validScope}}, func(string, string) io.Writer {
		return &failingWriter{failAfter: 0, err: errors.New("bom failed")}
	}); err == nil || !strings.Contains(err.Error(), "bom failed") || auditCalled != 0 {
		t.Fatalf("csv bom fail err=%v auditCalled=%d", err, auditCalled)
	}

	// Mid-stream CSV abort AFTER >=1 row emitted still writes Aborted: true audit log!
	var (
		gotAbortedMeta AuditMetadata
		gotAbortedCnt  int
	)
	csvMidAbortSvc := NewService(&stubStore{
		streamFn: func(_ context.Context, _ Filter, onToxins func([]string) error, emit func(Row) error) error {
			if err := onToxins([]string{"AFB1"}); err != nil {
				return err
			}
			if err := emit(Row{Meta: [16]string{"S1"}}); err != nil {
				return err
			}
			return errors.New("client disconnected mid-stream")
		},
		auditFn: func(_ context.Context, _ int64, meta AuditMetadata) error {
			gotAbortedCnt++
			gotAbortedMeta = meta
			return nil
		},
	}, Config{Now: fixedNow})
	if err := csvMidAbortSvc.Export(t.Context(), FormatCSV, Filter{QueryFilter: samples.QueryFilter{Scope: validScope}}, func(string, string) io.Writer {
		return &bytes.Buffer{}
	}); err == nil || !strings.Contains(err.Error(), "client disconnected") || gotAbortedCnt != 1 || !gotAbortedMeta.Aborted || gotAbortedMeta.RowCount != 1 {
		t.Fatalf("mid-stream abort mismatch: err=%v cnt=%d meta=%+v", err, gotAbortedCnt, gotAbortedMeta)
	}

	// The store gets the limit of a workbook, and none for CSV; what it refuses opens no sink and writes no audit_logs.
	xlsxCapAudit := 0
	xlsxCapOpen := 0
	var gotMaxRows []int
	xlsxCapSvc := NewService(&stubStore{
		streamFn: func(_ context.Context, f Filter, _ func([]string) error, _ func(Row) error) error {
			gotMaxRows = append(gotMaxRows, f.MaxRows)
			return ErrValidation
		},
		auditFn: func(context.Context, int64, AuditMetadata) error { xlsxCapAudit++; return nil },
	}, Config{MaxXLSXRows: 7})
	for _, format := range []Format{FormatXLSX, FormatCSV} {
		if err := xlsxCapSvc.Export(t.Context(), format, Filter{QueryFilter: samples.QueryFilter{Scope: validScope}}, func(string, string) io.Writer {
			xlsxCapOpen++
			return &bytes.Buffer{}
		}); !errors.Is(err, ErrValidation) {
			t.Fatalf("%s refused by the store: %v", format, err)
		}
	}
	if !slices.Equal(gotMaxRows, []int{7, 0}) || xlsxCapOpen != 0 || xlsxCapAudit != 0 {
		t.Fatalf("MaxXLSXRows cap mismatch: limits=%v open=%d audit=%d", gotMaxRows, xlsxCapOpen, xlsxCapAudit)
	}

	// XLSX Close write failure.
	xlsxCloseFail := NewService(&stubStore{
		streamFn: func(_ context.Context, _ Filter, onToxins func([]string) error, emit func(Row) error) error {
			if err := onToxins([]string{"AFB1"}); err != nil {
				return err
			}
			return emit(Row{Meta: [16]string{"S1"}})
		},
		auditFn: func(context.Context, int64, AuditMetadata) error { return errors.New("audit down") },
	}, Config{Now: fixedNow})
	if err := xlsxCloseFail.Export(t.Context(), FormatXLSX, Filter{QueryFilter: samples.QueryFilter{Scope: validScope}}, func(string, string) io.Writer {
		return &failingWriter{failAfter: 0, err: errors.New("xlsx write fail")}
	}); err == nil || !strings.Contains(err.Error(), "xlsx write fail") {
		t.Fatalf("xlsx write fail err = %v", err)
	}

	// MaxSampleIDs=2 boundary succeeds with deduplication.
	boundarySvc := NewService(&stubStore{
		streamFn: func(_ context.Context, _ Filter, onToxins func([]string) error, emit func(Row) error) error {
			if err := onToxins([]string{"AFB1"}); err != nil {
				return err
			}
			return emit(Row{Meta: [16]string{"S1"}})
		},
	}, Config{Now: fixedNow, MaxSampleIDs: 2})
	if err := boundarySvc.Export(t.Context(), FormatCSV,
		Filter{QueryFilter: samples.QueryFilter{Scope: validScope}, SampleIDs: []string{"S1", "S2", "S1"}},
		func(string, string) io.Writer { return &bytes.Buffer{} },
	); err != nil {
		t.Fatalf("MaxSampleIDs=2 boundary failed: err=%v", err)
	}

	// WriteAuditLog error after successful streaming returns ErrAuditLog and uses WithoutCancel ctx.
	var (
		auditCtxErr  error
		gotAuditMeta AuditMetadata
	)
	xlsxAuditFail := NewService(&stubStore{
		streamFn: func(_ context.Context, _ Filter, onToxins func([]string) error, emit func(Row) error) error {
			if err := onToxins([]string{"DON", "AFB1"}); err != nil {
				return err
			}
			return emit(Row{Meta: [16]string{"S1"}, Codes: []string{"AFB1", "DON"}, Values: []string{"0.00001", BelowLODText}})
		},
		auditFn: func(actx context.Context, _ int64, meta AuditMetadata) error {
			auditCtxErr = actx.Err()
			gotAuditMeta = meta
			return errors.New("db write fail")
		},
	}, Config{Now: fixedNow})
	cctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	err := xlsxAuditFail.Export(cctx, FormatXLSX,
		Filter{
			QueryFilter: samples.QueryFilter{Scope: validScope, From: &to, To: &from, SampleType: []string{" field ", "market", "field"}},
			SampleIDs:   []string{" S1 ", "S1"},
		},
		func(filename, contentType string) io.Writer {
			cancel()
			if filename != "samples_export_20260522T103000Z.xlsx" || contentType == "" {
				t.Fatalf("unexpected sink args: %q %q", filename, contentType)
			}
			return &bytes.Buffer{}
		},
	)
	if !errors.Is(err, ErrAuditLog) || gotAuditMeta.RowCount != 1 || gotAuditMeta.ToxinColumns != 2 || gotAuditMeta.Aborted || auditCtxErr != nil ||
		!slices.Equal(gotAuditMeta.Filters.SampleType, []string{"field", "market"}) {
		t.Fatalf("audit error path mismatch: meta=%+v err=%v auditCtxErr=%v", gotAuditMeta, err, auditCtxErr)
	}
}

func TestEndToEndImportToExportRoundTripPG16(t *testing.T) {
	pool := openExportTestPool(t)
	ctx := t.Context()
	ns := fmt.Sprintf("IT-E2E-%d", time.Now().UnixNano())

	mustUser := func(suffix, name, role string) int64 {
		var id int64
		if err := pool.QueryRow(ctx,
			`INSERT INTO users (email, name, role, is_active) VALUES ($1, $2, $3, TRUE) RETURNING id`,
			strings.ToLower(ns+suffix), name, role,
		).Scan(&id); err != nil {
			t.Fatalf("insert user %s: %v", suffix, err)
		}
		return id
	}
	resAID := mustUser("-a@lab.th", "Researcher A", "researcher")
	resBID := mustUser("-b@lab.th", "Researcher B", "researcher")
	adminID := mustUser("-admin@lab.th", "Lab Admin", "administrator")

	ingStore := ingestion.NewPGStore(pool)
	sidMain := ns + "-LAB-001"
	sidTiny := ns + "-LAB-TINY"
	sidB := ns + "-LAB-B"

	colDate := time.Date(2026, 5, 12, 0, 0, 0, 0, time.UTC)
	note := `ข้าวหอม, "ตัวอย่างหลัก"`

	// 1. Researcher A creates LAB-2026-001 + tiny decimal + 20-digit precision + NULL collection_date.
	if err := importRow(ctx, ingStore, audit.ImportCreate, ingestion.ParsedRow{
		RowNumber: 2, SampleID: sidMain, FoodFeedType: new("food"), SubType: "Rice",
		Region: "Central", Province: "Bangkok", District: "Chatuchak", CollectionDate: &colDate,
		Purpose: new("research"), SampleType: new("field"), ProcessingType: new("raw"),
		ScreeningResult: new("positive"), CollectedBy: new("Researcher A"), AdditionalInfo: &note,
		Results: []ingestion.ParsedToxin{
			{Code: "AFB1", Value: "7.5", IsBelowLOD: false},
			{Code: "DON", Value: "500", IsBelowLOD: false},
			{Code: "OTA", Value: "0", IsBelowLOD: true},
		},
	}, rbac.ScopeFilter{ActorID: resAID}); err != nil {
		t.Fatalf("create sidMain: %v", err)
	}
	// Admin updates ONLY AFB1=8.0 -> recorded_by_id & DON & OTA remain intact!
	if err := importRow(ctx, ingStore, audit.ImportResults, ingestion.ParsedRow{
		RowNumber: 2, SampleID: sidMain,
		Results: []ingestion.ParsedToxin{{Code: "AFB1", Value: "8.0", IsBelowLOD: false}},
	}, rbac.ScopeFilter{ActorID: adminID, Scope: rbac.ScopeLabAllSamples}); err != nil {
		t.Fatalf("admin update AFB1: %v", err)
	}

	// Researcher A creates second sample testing 0.00001, literal 0, 20-digit decimal, and NULL collection_date.
	longDec := "0.12345678901234567891"
	if err := importRow(ctx, ingStore, audit.ImportCreate, ingestion.ParsedRow{
		RowNumber: 3, SampleID: sidTiny, SubType: "Maize", Region: "Central", Province: "Bangkok",
		CollectionDate: nil,
		Results: []ingestion.ParsedToxin{
			{Code: "AFB1", Value: "0.00001", IsBelowLOD: false},
			{Code: "DON", Value: "0", IsBelowLOD: false},
			{Code: "FB1", Value: longDec, IsBelowLOD: false},
			{Code: "OTA", Value: "0", IsBelowLOD: true},
		},
	}, rbac.ScopeFilter{ActorID: resAID}); err != nil {
		t.Fatalf("create sidTiny: %v", err)
	}
	// Researcher B owns sidB.
	if err := importRow(ctx, ingStore, audit.ImportCreate, ingestion.ParsedRow{
		RowNumber: 2, SampleID: sidB, SubType: "Sorghum", Region: "North", Province: "Chiang Mai",
		Results: []ingestion.ParsedToxin{{Code: "ZEA", Value: "12.5"}},
	}, rbac.ScopeFilter{ActorID: resBID}); err != nil {
		t.Fatalf("create sidB: %v", err)
	}

	expSvc := NewService(NewPGStore(pool), Config{
		Now: func() time.Time { return time.Date(2026, 5, 22, 12, 0, 0, 0, time.UTC) },
	})
	prevSigner, err := platform.NewHMACSigner("export-roundtrip-preview-secret-32c")
	if err != nil {
		t.Fatalf("NewHMACSigner: %v", err)
	}
	ingSvc := ingestion.NewService(ingStore, prevSigner, ingestion.Config{})
	actorA := rbac.Identity{UserID: resAID, Role: rbac.RoleResearcher, Email: strings.ToLower(ns + "-a@lab.th")}

	// 2. Researcher A exports CSV & XLSX -> verify lossless round-trip through ingestion Preview + cell parsers!
	for _, format := range []Format{FormatCSV, FormatXLSX} {
		var buf bytes.Buffer
		if err := expSvc.Export(ctx, format, Filter{
			QueryFilter: samples.QueryFilter{
				Scope: rbac.ScopeFilter{ActorID: resAID, Scope: rbac.ScopeOwnSamples},
				Sort:  "sample_id_asc",
			},
		}, func(string, string) io.Writer {
			return &buf
		}); err != nil {
			t.Fatalf("Export(%s): %v", format, err)
		}

		prevResp, err := ingSvc.Preview(ctx, actorA, true, ingestion.ModeCreate, "roundtrip."+string(format), bytes.NewReader(buf.Bytes()))
		if err != nil || len(prevResp.FailedRows) != 0 || prevResp.TotalRows != 2 || prevResp.ValidRows != 2 ||
			!slices.Equal(prevResp.DuplicateSampleIDs, []string{sidMain, sidTiny}) {
			t.Fatalf("ingestion.Service.Preview(export %s): err=%v resp=%+v", format, err, prevResp)
		}

		var rows [][]string
		if format == FormatCSV {
			recs, err := csv.NewReader(bytes.NewReader(buf.Bytes()[len(utf8BOM):])).ReadAll()
			if err != nil {
				t.Fatalf("csv.ReadAll: %v", err)
			}
			rows = recs
		} else {
			xf, err := excelize.OpenReader(bytes.NewReader(buf.Bytes()))
			if err != nil {
				t.Fatalf("OpenReader: %v", err)
			}
			rows, err = xf.GetRows("Sheet1", excelize.Options{RawCellValue: true})
			_ = xf.Close()
			if err != nil {
				t.Fatalf("GetRows: %v", err)
			}
		}
		if len(rows) != 3 {
			t.Fatalf("expected 3 rows (header + 2 samples) in %s, got %d", format, len(rows))
		}
		if !slices.Equal(rows[0][16:], []string{"AFB1", "DON", "FB1", "OTA"}) {
			t.Fatalf("toxin header mismatch (%s): %v", format, rows[0][16:])
		}
		afb1Main, _ := samples.ParseToxinCell(rows[1][16])
		donMain, _ := samples.ParseToxinCell(rows[1][17])
		otaMain, _ := samples.ParseToxinCell(rows[1][19])
		if rows[1][0] != sidMain || rows[1][6] != "2026-05-12" || rows[1][11] != note ||
			rows[1][14] != "Researcher A" || rows[1][15] == "" ||
			afb1Main.Value != "8" || afb1Main.IsBelowLOD ||
			donMain.Value != "500" || donMain.IsBelowLOD ||
			!otaMain.IsBelowLOD {
			t.Fatalf("sidMain roundtrip cell mismatch (%s): row=%v", format, rows[1])
		}
		afb1Tiny, _ := samples.ParseToxinCell(rows[2][16])
		donTiny, _ := samples.ParseToxinCell(rows[2][17])
		fb1Tiny, _ := samples.ParseToxinCell(rows[2][18])
		otaTiny, _ := samples.ParseToxinCell(rows[2][19])
		if rows[2][0] != sidTiny || rows[2][6] != "" ||
			afb1Tiny != (samples.ToxinCell{Value: "0.00001", IsBelowLOD: false}) ||
			donTiny != (samples.ToxinCell{Value: "0", IsBelowLOD: false}) ||
			fb1Tiny != (samples.ToxinCell{Value: longDec, IsBelowLOD: false}) ||
			!otaTiny.IsBelowLOD {
			t.Fatalf("sidTiny roundtrip cell mismatch (%s): row=%v", format, rows[2])
		}
	}

	// 3. Researcher B bulk export contains only sidB, and explicit sidMain returns ErrScopeForbidden.
	var bBuf bytes.Buffer
	if err := expSvc.Export(ctx, FormatCSV, Filter{
		QueryFilter: samples.QueryFilter{Scope: rbac.ScopeFilter{ActorID: resBID, Scope: rbac.ScopeOwnSamples}, Search: ns},
	}, func(string, string) io.Writer { return &bBuf }); err != nil || !strings.Contains(bBuf.String(), sidB) || strings.Contains(bBuf.String(), sidMain) {
		t.Fatalf("Researcher B bulk export leaked/failed: err=%v", err)
	}
	if err := expSvc.Export(ctx, FormatCSV, Filter{
		QueryFilter: samples.QueryFilter{Scope: rbac.ScopeFilter{ActorID: resBID, Scope: rbac.ScopeOwnSamples}},
		SampleIDs:   []string{sidMain},
	}, nil); !errors.Is(err, ErrScopeForbidden) {
		t.Fatalf("Researcher B explicit sidMain err = %v, want ErrScopeForbidden", err)
	}

	var auditCount int
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM audit_logs WHERE actor_id = $1 AND action = 'sample.export_records'`, resAID).Scan(&auditCount); err != nil || auditCount != 2 {
		t.Fatalf("expected 2 audit_logs rows for resAID, got %d err=%v", auditCount, err)
	}
}

func TestServiceRejectsTooManyFilterValues(t *testing.T) {
	t.Parallel()
	called := 0
	store := &stubStore{streamFn: func(context.Context, Filter, func([]string) error, func(Row) error) error {
		called++
		return nil
	}}
	svc := NewService(store, Config{MaxFilterValues: 2})
	f := Filter{QueryFilter: samples.QueryFilter{
		Scope:    rbac.ScopeFilter{ActorID: 1, Scope: rbac.ScopeOwnSamples},
		Province: []string{"A", "B", "C"},
	}}
	err := svc.Export(t.Context(), FormatCSV, f, nil)
	if !errors.Is(err, samples.ErrValidation) || err.Error() != "invalid query parameter: province accepts at most 2 values" || called != 0 {
		t.Fatalf("over limit: err=%v calls=%d", err, called)
	}
}
