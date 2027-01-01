package ingestion

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"encoding/csv"
	"errors"
	"fmt"
	"io"
	"maps"
	"reflect"
	"regexp"
	"slices"
	"strings"
	"testing"
	"testing/iotest"
	"unicode/utf8"

	"github.com/xuri/excelize/v2"

	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
	"github.com/agriscan-pro/agriscan/backend/internal/samples"
)

var decimalPattern = regexp.MustCompile(`^(0|[1-9]\d*)(\.\d*[1-9])?$`)

var errWriteFail = errors.New("write failed")

type failAfterWriter struct {
	remaining int
}

func (w *failAfterWriter) Write(p []byte) (int, error) {
	if w.remaining <= 0 {
		return 0, errWriteFail
	}
	w.remaining--
	return len(p), nil
}

func TestTemplatesAndRoundTripParsing(t *testing.T) {
	t.Parallel()

	// Invalid mode & format.
	if err := writeTemplate(&bytes.Buffer{}, "bogus", FormatCSV); !errors.Is(err, ErrValidation) {
		t.Fatalf("expected ErrValidation for bogus mode, got %v", err)
	}
	if err := writeTemplate(&bytes.Buffer{}, ModeCreate, "pdf"); !errors.Is(err, ErrValidation) {
		t.Fatalf("expected ErrValidation for bogus format")
	}

	// Writer errors for CSV BOM, CSV flush, and XLSX WriteTo.
	if err := writeTemplate(&failAfterWriter{remaining: 0}, ModeCreate, FormatCSV); !errors.Is(err, errWriteFail) {
		t.Fatalf("expected errWriteFail on CSV BOM, got %v", err)
	}
	if err := writeTemplate(&failAfterWriter{remaining: 1}, ModeCreate, FormatCSV); !errors.Is(err, errWriteFail) {
		t.Fatalf("expected errWriteFail on CSV flush, got %v", err)
	}
	if err := writeTemplate(&failAfterWriter{remaining: 0}, ModeUpdate, FormatXLSX); !errors.Is(err, errWriteFail) {
		t.Fatalf("expected errWriteFail on XLSX WriteTo, got %v", err)
	}

	// Real CSV create template has only the 13 sample-detail columns.
	var csvBuf bytes.Buffer
	if err := writeTemplate(&csvBuf, ModeCreate, FormatCSV); err != nil {
		t.Fatalf("writeTemplate CSV: %v", err)
	}
	if !bytes.HasPrefix(csvBuf.Bytes(), utf8BOM) {
		t.Fatal("expected UTF-8 BOM prefix on CSV template")
	}
	hdrRows, err := csv.NewReader(bytes.NewReader(bytes.TrimPrefix(csvBuf.Bytes(), utf8BOM))).ReadAll()
	if err != nil || len(hdrRows) != 1 || len(hdrRows[0]) != 13 || !slices.Equal(hdrRows[0], createMetadataColumns) {
		t.Fatalf("writeTemplate(create) expected 13 metadata cols, got rows=%v err=%v", hdrRows, err)
	}
	cols := slices.Concat(hdrRows[0], samples.TemplateToxinCodes())

	// Add all 40 toxin columns by code, then append 2 rows:
	// Row 1: blank collection_date + date-like sample_id -> stays nil; RFC 4180 Thai quotes; AFB1=0.00001; AFB2=0 (non-LOD); DON=500; 37 blank toxins -> <LOD.
	// Row 2: explicit YYYY-MM-DD collection_date + feed/customer/market/dried/negative.
	csvBuf.Reset()
	_, _ = csvBuf.Write(utf8BOM)
	cw := csv.NewWriter(&csvBuf)
	_ = cw.Write(cols)
	row1 := make([]string, len(cols))
	row1[0], row1[1], row1[2], row1[3], row1[4], row1[5] = "13052026_Sample9_Rice_177.d", "food", "ข้าวหอมมะลิ", "Central", "Bangkok", `เขต"จตุจักร", กทม`
	row1[7], row1[8], row1[9], row1[10], row1[11], row1[12] = "research", "field", "raw", "นักวิจัย เอ", "หมายเหตุ", "positive"
	row1[13], row1[14], row1[15] = "0.00001", "0", "500"
	row2 := make([]string, len(cols))
	row2[0], row2[1], row2[2], row2[3], row2[4], row2[6] = "LAB-WITH-DATE", "feed", "Maize", "North", "Chiang Mai", "2026-05-12"
	row2[7], row2[8], row2[9], row2[10], row2[12] = "customer", "market", "dried", "Collector B", "negative"
	row2[13] = "1.5"
	_ = cw.Write(row1)
	_ = cw.Write(row2)
	cw.Flush()

	parsedCSV, err := parseFile("import.csv", bytes.NewReader(csvBuf.Bytes()), ModeCreate, DefaultMaxFileBytes)
	if err != nil {
		t.Fatalf("parseFile CSV: %v", err)
	}
	if parsedCSV.FileSHA256 != sha256.Sum256(csvBuf.Bytes()) || parsedCSV.TotalRows != 2 || len(parsedCSV.ValidRows) != 2 || len(parsedCSV.FailedRows) != 0 {
		t.Fatalf("unexpected CSV result: total=%d valid=%d failed=%d", parsedCSV.TotalRows, len(parsedCSV.ValidRows), len(parsedCSV.FailedRows))
	}
	vr := parsedCSV.ValidRows[0]
	if vr.RowNumber != 2 || vr.SampleID != "13052026_Sample9_Rice_177.d" ||
		*vr.FoodFeedType != "food" || vr.SubType != "ข้าวหอมมะลิ" || vr.Region != "Central" || vr.Province != "Bangkok" ||
		vr.District != `เขต"จตุจักร", กทม` || vr.CollectionDate != nil ||
		*vr.Purpose != "research" || *vr.SampleType != "field" || *vr.ProcessingType != "raw" ||
		*vr.CollectedBy != "นักวิจัย เอ" || *vr.AdditionalInfo != "หมายเหตุ" || *vr.ScreeningResult != "positive" {
		t.Fatalf("CSV row 1 metadata mismatch: %+v", vr)
	}
	if len(vr.Results) != 40 ||
		vr.Results[0] != (ParsedToxin{"AFB1", "0.00001", false}) ||
		vr.Results[1] != (ParsedToxin{"AFB2", "0", false}) ||
		vr.Results[2] != (ParsedToxin{"DON", "500", false}) ||
		vr.Results[3] != (ParsedToxin{"FB1", "0", true}) ||
		vr.BlankToxinCells != 37 {
		t.Fatalf("CSV row 1 toxins mismatch: len=%d blanks=%d first4=%+v", len(vr.Results), vr.BlankToxinCells, vr.Results[:4])
	}
	vr2 := parsedCSV.ValidRows[1]
	if vr2.CollectionDate == nil || vr2.CollectionDate.Format("2006-01-02") != "2026-05-12" ||
		*vr2.ScreeningResult != "negative" || *vr2.Purpose != "customer" || vr2.BlankToxinCells != 39 {
		t.Fatalf("CSV row 2 mismatch: %+v", vr2)
	}

	// Create XLSX template also has only the 13 sample-detail columns.
	var createXLSX bytes.Buffer
	if err := writeTemplate(&createXLSX, ModeCreate, FormatXLSX); err != nil {
		t.Fatalf("writeTemplate create XLSX: %v", err)
	}
	createXF, err := excelize.OpenReader(bytes.NewReader(createXLSX.Bytes()))
	if err != nil {
		t.Fatalf("open create xlsx template: %v", err)
	}
	createRows, err := createXF.GetRows("Sheet1")
	if err != nil || len(createRows) != 1 || !slices.Equal(createRows[0], createMetadataColumns) {
		t.Fatalf("create XLSX template headers = %v, err=%v", createRows, err)
	}
	_ = createXF.Close()

	// Generate XLSX update template -> fill cells including 0.00001 float -> parse back cleanly.
	var xlsxTmpl bytes.Buffer
	if err := writeTemplate(&xlsxTmpl, ModeUpdate, FormatXLSX); err != nil {
		t.Fatalf("writeTemplate XLSX: %v", err)
	}
	xf, err := excelize.OpenReader(bytes.NewReader(xlsxTmpl.Bytes()))
	if err != nil {
		t.Fatalf("open generated xlsx: %v", err)
	}
	updateRows, err := xf.GetRows("Sheet1")
	if err != nil || len(updateRows) != 1 || len(updateRows[0]) != 42 {
		t.Fatalf("update XLSX template expected 42 cols: %v err=%v", updateRows, err)
	}
	_ = xf.SetCellValue("Sheet1", "A2", "LAB-2026-001")
	_ = xf.SetCellValue("Sheet1", "B2", "positive")
	_ = xf.SetCellValue("Sheet1", "C2", 0.00001)
	_ = xf.SetCellValue("Sheet1", "E2", 500)
	var filledXLSX bytes.Buffer
	if err := xf.Write(&filledXLSX); err != nil {
		t.Fatalf("write xlsx: %v", err)
	}
	_ = xf.Close()

	parsedXLSX, err := parseFile("results.XLSX", bytes.NewReader(filledXLSX.Bytes()), ModeUpdate, DefaultMaxFileBytes)
	if err != nil {
		t.Fatalf("parseFile XLSX: %v", err)
	}
	if len(parsedXLSX.ValidRows) != 1 || parsedXLSX.ValidRows[0].SampleID != "LAB-2026-001" ||
		*parsedXLSX.ValidRows[0].ScreeningResult != "positive" || len(parsedXLSX.ValidRows[0].Results) != 40 ||
		parsedXLSX.ValidRows[0].Results[0] != (ParsedToxin{"AFB1", "0.00001", false}) ||
		parsedXLSX.ValidRows[0].Results[1] != (ParsedToxin{"AFB2", "0", true}) ||
		parsedXLSX.ValidRows[0].Results[2] != (ParsedToxin{"DON", "500", false}) {
		t.Fatalf("XLSX round-trip mismatch: %+v", parsedXLSX)
	}
}

func TestTwoRowLCMSHeaderAndFailureBranches(t *testing.T) {
	t.Parallel()

	// 2-row LC-MS/MS header: includes non-"Final Conc." sub-column ("RT") which MUST be ignored, plus unnamed metadata column.
	twoRowCSV := "" +
		",Sample,Aflatoxin B1 Results,Aflatoxin B1 Results,DON Results,T2 Results\n" +
		"Name,Acq. Date-Time,RT,Final Conc.,Final Conc.,Final Conc.\n" +
		"LAB-2026-001,3/13/2026 11:46,9.99,7.5,500,<LOD\n" +
		" , , , , , \n" + // blank comma row ignored
		"test-999,3/13/2026 11:50,1,4,2,3\n" +
		"LAB-2026-001,3/13/2026 11:55,1,9,9,9\n"

	res, err := parseFile("lcms.csv", strings.NewReader(twoRowCSV), ModeUpdate, DefaultMaxFileBytes)
	if err != nil {
		t.Fatalf("parseFile 2-row: %v", err)
	}
	if res.TotalRows != 3 || len(res.ValidRows) != 1 || len(res.FailedRows) != 2 {
		t.Fatalf("unexpected 2-row result: %+v", res)
	}
	if vr := res.ValidRows[0]; vr.RowNumber != 3 || vr.SampleID != "LAB-2026-001" || vr.CollectionDate != nil ||
		len(vr.Results) != 3 ||
		vr.Results[0] != (ParsedToxin{"AFB1", "7.5", false}) ||
		vr.Results[1] != (ParsedToxin{"DON", "500", false}) ||
		vr.Results[2] != (ParsedToxin{"T-2", "0", true}) {
		t.Fatalf("2-row LC-MS/MS row 3 mismatch (must ignore RT=9.99): %+v", vr)
	}
	if res.FailedRows[0].RowNumber != 5 || res.FailedRows[0].Code != "RESERVED_SAMPLE_ID" ||
		res.FailedRows[1].RowNumber != 6 || res.FailedRows[1].Code != "DUPLICATE_IN_FILE" {
		t.Fatalf("unexpected 2-row failures: %+v", res.FailedRows)
	}
	diagnostic := res.FailedRows[0].RawRow
	if diagnostic["Aflatoxin B1 Results"] != "1" || diagnostic["Aflatoxin B1 Results [4]"] != "4" {
		t.Fatalf("repeated LC-MS/MS headers must keep both diagnostic cells: %+v", diagnostic)
	}

	// Single-error-per-row verification (NO lazy multi-error cramming): one failing field per row asserted individually.
	createBadCSV := "" +
		"Sample,sub_type,region,province,district,collection_date,food_feed_type,purpose,sample_type,processing_type,screening_result,collected_by,additional_info,,AFB1,Aflatoxin B1\n" +
		",Rice,Central,Bangkok,,,,,,,,,,,1,9\n" +
		strings.Repeat("x", 65) + ",Rice,Central,Bangkok,,,,,,,,,,,1,9\n" +
		"BAD-SUB,,Central,Bangkok,,,,,,,,,,,1,9\n" +
		"LONG-SUB," + strings.Repeat("ก", 101) + ",Central,Bangkok,,,,,,,,,,,1,9\n" +
		"BAD-REG,Rice,Southern,Bangkok,,,,,,,,,,,1,9\n" +
		"BAD-PROV,Rice,Central,,,,,,,,,,,,1,9\n" +
		"BAD-DIST,Rice,Central,Bangkok," + strings.Repeat("d", 101) + ",,,,,,,,,,1,9\n" +
		"BAD-DATE,Rice,Central,Bangkok,,bad-date,,,,,,,,,1,9\n" +
		"BAD-FF,Rice,Central,Bangkok,,,drink,,,,,,,,1,9\n" +
		"BAD-PURP,Rice,Central,Bangkok,,,,fun,,,,,,,1,9\n" +
		"BAD-STYPE,Rice,Central,Bangkok,,,,,air,,,,,,1,9\n" +
		"BAD-PROC,Rice,Central,Bangkok,,,,,,boiled,,,,,1,9\n" +
		"BAD-SCR,Rice,Central,Bangkok,,,,,,,Maybe,,,,1,9\n" +
		"BAD-COLL,Rice,Central,Bangkok,,,,,,,," + strings.Repeat("c", 256) + ",,,1,9\n" +
		"BAD-INFO,Rice,Central,Bangkok,,,,,,,,," + strings.Repeat("a", 4097) + ",,1,9\n" +
		"BAD-TOX,Rice,Central,Bangkok,,,,,,,,,,ignored,-1,9\n" +
		"DUP-TOX,Rice,Central,Bangkok,,,,,,,,,,ignored,3.5,9.9\n"

	createRes, err := parseFile("create_bad.csv", strings.NewReader(createBadCSV), ModeCreate, DefaultMaxFileBytes)
	if err != nil {
		t.Fatalf("createBadCSV parseFile err: %v", err)
	}
	wantFailCodes := []struct {
		sid, code string
	}{
		{"", "MISSING_REQUIRED_FIELD"},
		{strings.Repeat("x", 65), "VALIDATION_ERROR"},
		{"BAD-SUB", "MISSING_REQUIRED_FIELD"},
		{"LONG-SUB", "VALIDATION_ERROR"},
		{"BAD-REG", "REGION_MISMATCH"},
		{"BAD-PROV", "MISSING_REQUIRED_FIELD"},
		{"BAD-DIST", "VALIDATION_ERROR"},
		{"BAD-DATE", "INVALID_DATE"},
		{"BAD-FF", "INVALID_ENUM"},
		{"BAD-PURP", "INVALID_ENUM"},
		{"BAD-STYPE", "INVALID_ENUM"},
		{"BAD-PROC", "INVALID_ENUM"},
		{"BAD-SCR", "INVALID_ENUM"},
		{"BAD-COLL", "VALIDATION_ERROR"},
		{"BAD-INFO", "VALIDATION_ERROR"},
		{"BAD-TOX", "INVALID_TOXIN_VALUE"},
	}
	if len(createRes.FailedRows) != len(wantFailCodes) || len(createRes.ValidRows) != 1 {
		t.Fatalf("got failed=%d valid=%d, want %d failed + 1 valid", len(createRes.FailedRows), len(createRes.ValidRows), len(wantFailCodes))
	}
	for i, w := range wantFailCodes {
		got := createRes.FailedRows[i]
		if got.SampleID != w.sid || got.Code != w.code {
			t.Errorf("row %d: got (%q, %q), want (%q, %q)", i, got.SampleID, got.Code, w.sid, w.code)
		}
	}
	// Duplicate toxin columns in same header deduplicates preserving first occurrence ("3.5").
	if vr := createRes.ValidRows[0]; vr.SampleID != "DUP-TOX" || vr.RawRow["col_14"] != "ignored" ||
		len(vr.Results) != 1 || vr.Results[0] != (ParsedToxin{"AFB1", "3.5", false}) {
		t.Fatalf("duplicate toxin column dedup mismatch: %+v", vr)
	}

	// Update file with missing updatable columns -> NO_UPDATABLE_FIELDS failure row.
	noUpdateRes, err := parseFile("no_cols.csv", strings.NewReader("sample_id,notes\nLAB-1,hello\n"), ModeUpdate, DefaultMaxFileBytes)
	if err != nil || len(noUpdateRes.FailedRows) != 1 || noUpdateRes.FailedRows[0].Code != "NO_UPDATABLE_FIELDS" {
		t.Fatalf("expected NO_UPDATABLE_FIELDS, got %+v err=%v", noUpdateRes, err)
	}

	// File-level error cases.
	if _, err := parseFile("a.csv", strings.NewReader("sample_id\n"), "bogus", DefaultMaxFileBytes); !errors.Is(err, ErrValidation) {
		t.Fatalf("expected ErrValidation for invalid mode")
	}
	if _, err := parseFile("a.txt", strings.NewReader("x"), ModeUpdate, DefaultMaxFileBytes); !errors.Is(err, ErrInvalidFileFormat) {
		t.Fatalf("expected ErrInvalidFileFormat for .txt")
	}
	ioErr := errors.New("io fail")
	if _, err := parseFile("a.csv", iotest.ErrReader(ioErr), ModeUpdate, DefaultMaxFileBytes); !errors.Is(err, ioErr) {
		t.Fatalf("expected wrapped ioErr, got %v", err)
	}
	if _, err := parseFile("big.csv", strings.NewReader("01234567890"), ModeUpdate, 5); !errors.Is(err, ErrFileTooLarge) {
		t.Fatalf("expected ErrFileTooLarge, got %v", err)
	}
	if _, err := parseFile("empty.csv", strings.NewReader("   "), ModeUpdate, DefaultMaxFileBytes); !errors.Is(err, ErrInvalidFileFormat) {
		t.Fatalf("expected ErrInvalidFileFormat for blank CSV")
	}
	if _, err := parseFile("badquote.csv", strings.NewReader("sample_id\n\"unclosed"), ModeUpdate, DefaultMaxFileBytes); !errors.Is(err, ErrInvalidFileFormat) {
		t.Fatalf("expected ErrInvalidFileFormat for malformed CSV quote")
	}
	if _, err := parseFile("corrupt.xlsx", strings.NewReader("not a zip"), ModeUpdate, DefaultMaxFileBytes); !errors.Is(err, ErrInvalidFileFormat) {
		t.Fatalf("expected ErrInvalidFileFormat for corrupt xlsx")
	}
	emptyXF := excelize.NewFile()
	var emptyXLSXBuf bytes.Buffer
	_, _ = emptyXF.WriteTo(&emptyXLSXBuf)
	_ = emptyXF.Close()
	if _, err := parseFile("empty.xlsx", bytes.NewReader(emptyXLSXBuf.Bytes()), ModeUpdate, DefaultMaxFileBytes); !errors.Is(err, ErrInvalidFileFormat) {
		t.Fatalf("expected ErrInvalidFileFormat for empty xlsx workbook, got %v", err)
	}
	if _, err := parseFile("no_sid.csv", strings.NewReader("foo,bar\n1,2\n"), ModeUpdate, DefaultMaxFileBytes); !errors.Is(err, ErrInvalidFileFormat) {
		t.Fatalf("expected ErrInvalidFileFormat when sample_id absent")
	}
	if _, err := parseFile("missing_req.csv", strings.NewReader("sample_id,region\nLAB-1,Central\n"), ModeCreate, DefaultMaxFileBytes); !errors.Is(err, ErrInvalidFileFormat) {
		t.Fatalf("expected ErrInvalidFileFormat when sub_type/province absent in create mode")
	}

	// XLSX zip with zero sheets triggers len(sheets) == 0 error path cleanly.
	var noSheetZip bytes.Buffer
	zw := zip.NewWriter(&noSheetZip)
	for name, body := range map[string]string{
		"[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/openxmlformats"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/></Types>`,
		"_rels/.rels":         `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
		"xl/workbook.xml":     `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheets/></workbook>`,
	} {
		w, _ := zw.Create(name)
		_, _ = w.Write([]byte(body))
	}
	_ = zw.Close()
	if _, err := parseFile("nosheets.xlsx", bytes.NewReader(noSheetZip.Bytes()), ModeUpdate, DefaultMaxFileBytes); !errors.Is(err, ErrInvalidFileFormat) {
		t.Fatalf("expected ErrInvalidFileFormat for 0-sheet workbook, got %v", err)
	}

	// Custom XLSX zip error paths: missing worksheet XML (xf.Rows err) and corrupt sharedStrings.xml (rows.Columns err) + >50MiB unzip bomb.
	buildZip := func(files map[string]string) []byte {
		var buf bytes.Buffer
		zw := zip.NewWriter(&buf)
		for name, body := range files {
			w, _ := zw.Create(name)
			_, _ = w.Write([]byte(body))
		}
		_ = zw.Close()
		return buf.Bytes()
	}
	baseWB := `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`
	baseRels := `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`
	baseRootRels := `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`
	baseCT := `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/openxmlformats"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>`

	// 1) Missing worksheet XML + missing sheet file triggers xf.Rows() error branch cleanly (or valid path when bad sharedStrings triggers rows.Columns error).
	missingSheet := buildZip(map[string]string{
		"[Content_Types].xml":        baseCT,
		"_rels/.rels":                baseRootRels,
		"xl/_rels/workbook.xml.rels": baseRels,
		"xl/workbook.xml":            baseWB,
	})
	if _, err := parseFile("missingsheet.xlsx", bytes.NewReader(missingSheet), ModeUpdate, DefaultMaxFileBytes); !errors.Is(err, ErrInvalidFileFormat) {
		t.Fatalf("expected ErrInvalidFileFormat for missing sheet XML, got %v", err)
	}

	// 2) Valid worksheet row + corrupted sharedStrings.xml triggers rows.Columns() error.
	badSharedStrings := buildZip(map[string]string{
		"[Content_Types].xml":        baseCT,
		"_rels/.rels":                baseRootRels,
		"xl/_rels/workbook.xml.rels": baseRels,
		"xl/workbook.xml":            baseWB,
		"xl/sharedStrings.xml":       `<sst><si><unclosed`,
		"xl/worksheets/sheet1.xml":   `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c></row></sheetData></worksheet>`,
	})
	if _, err := parseFile("badsst.xlsx", bytes.NewReader(badSharedStrings), ModeUpdate, DefaultMaxFileBytes); !errors.Is(err, ErrInvalidFileFormat) {
		t.Fatalf("expected ErrInvalidFileFormat for corrupt sharedStrings.xml, got %v", err)
	}

	// 3) Oversized decompressed XML inside small XLSX ZIP rejected by UnzipSizeLimit (anti ZIP bomb).
	zipBomb := buildZip(map[string]string{
		"[Content_Types].xml":        baseCT,
		"_rels/.rels":                baseRootRels,
		"xl/_rels/workbook.xml.rels": baseRels,
		"xl/workbook.xml":            baseWB,
		"xl/worksheets/sheet1.xml":   "<worksheet>" + strings.Repeat(" ", 52<<20) + "</worksheet>",
	})
	if _, err := parseFile("bomb.xlsx", bytes.NewReader(zipBomb), ModeUpdate, DefaultMaxFileBytes); !errors.Is(err, ErrInvalidFileFormat) {
		t.Fatalf("expected ErrInvalidFileFormat for XLSX ZIP bomb, got %v", err)
	}

	// 4) Header-only CSV exercises !hasSpec path for both valid and invalid single-row files.
	hdrOnlyOK, err := parseFile("hdronly.csv", strings.NewReader("sample_id,AFB1\n"), ModeUpdate, DefaultMaxFileBytes)
	if err != nil || hdrOnlyOK.TotalRows != 0 || len(hdrOnlyOK.ValidRows) != 0 {
		t.Fatalf("expected valid empty header-only CSV, got %+v err=%v", hdrOnlyOK, err)
	}
	if _, err := parseFile("hdronly_bad.csv", strings.NewReader("sample_id\n"), ModeCreate, DefaultMaxFileBytes); !errors.Is(err, ErrInvalidFileFormat) {
		t.Fatalf("expected ErrInvalidFileFormat for header-only incomplete create CSV, got %v", err)
	}

	// 5) Two-row XLSX missing required sample_id exercises XLSX row-emit early-abort branch.
	badHDRXF := excelize.NewFile()
	_ = badHDRXF.SetSheetRow("Sheet1", "A1", &[]string{"foo", "bar"})
	_ = badHDRXF.SetSheetRow("Sheet1", "A2", &[]string{"1", "2"})
	var badHDRBuf bytes.Buffer
	_, _ = badHDRXF.WriteTo(&badHDRBuf)
	_ = badHDRXF.Close()
	if _, err := parseFile("no_sid.xlsx", bytes.NewReader(badHDRBuf.Bytes()), ModeUpdate, DefaultMaxFileBytes); !errors.Is(err, ErrInvalidFileFormat) {
		t.Fatalf("expected ErrInvalidFileFormat for 2-row XLSX missing sample_id, got %v", err)
	}

	// Two-row header wider on row 2 with explicit metadata alias + unknown col.
	wideRow2CSV := ",Sample\n" +
		"colA,Final Conc.,sample_id,ExtraCol\n" +
		"skip,ignored,LAB-WIDE-1,val\n"
	wideRes, err := parseFile("wide2.csv", strings.NewReader(wideRow2CSV), ModeUpdate, DefaultMaxFileBytes)
	if err != nil || len(wideRes.FailedRows) != 1 || wideRes.FailedRows[0].SampleID != "LAB-WIDE-1" || wideRes.FailedRows[0].Code != "NO_UPDATABLE_FIELDS" {
		t.Fatalf("expected LAB-WIDE-1 NO_UPDATABLE_FIELDS, got %+v err=%v", wideRes, err)
	}

	// Exact max UTF-8 character boundaries using 3-byte Thai "ก" (64 sample_id, 100 sub_type/district, 255 collected_by, 4096 additional_info).
	boundaryCSV := "sample_id,sub_type,region,province,district,collected_by,additional_info,AFB1\n" +
		strings.Repeat("ก", 64) + "," + strings.Repeat("ก", 100) + ",Central,Bangkok," + strings.Repeat("ก", 100) + "," + strings.Repeat("ก", 255) + "," + strings.Repeat("ก", 4096) + ",1\n"
	bRes, err := parseFile("exact_bounds.csv", strings.NewReader(boundaryCSV), ModeCreate, DefaultMaxFileBytes)
	if err != nil || len(bRes.ValidRows) != 1 || len(bRes.FailedRows) != 0 {
		t.Fatalf("expected exact Thai UTF-8 rune boundary lengths to pass: %+v err=%v", bRes, err)
	}
}

func TestTwoRowConcentrationHeadings(t *testing.T) {
	t.Parallel()
	cases := []struct {
		sample, first, heading string
		accept                 bool
	}{
		{"Name", "RT", "Final Conc.", true},
		{"Name", "RT", "Final Conc. (ppb)", true},
		{"Name", "RT", "Final Conc. ppb", true},
		{"Name", "RT", "Final Conc. (ug/kg)", true},
		{"Name", "RT", "Final Conc. ug/kg", true},
		{"Name", "RT", "Final Conc. (µg/kg)", true},
		{"Name", "RT", "Final Conc. µg/kg", true},
		{"Name", "RT", "Final Conc. (μg/kg)", true},
		{"Name", "RT", "Final Conc. μg/kg", true},
		{"Name", "RT", "Final Conc. (ng/g)", true},
		{"Name", "RT", "Final Conc. ng/g", true},
		{"Name", "RT", "Final Concentration", true},
		{"Name", "RT", "Final Concentration [µg/kg]", true},
		{"Name", "RT", "Conc.", false},
		{"Name", "RT", "Concentration (ppb)", false},
		{"Name", "RT", "Calc. Conc.", false},
		{"Name", "RT", "Concentration (ppm)", false},
		{"Name", "RT", "Final Conc. (ppm)", false},
		{"Name", "RT", "Final Conc. (mg/kg)", false},
		{"Name", "RT", "Final Conc. (ng/mL)", false},
		{"Name", "RT", "Final Conc. (g/kg)", false},
		{"Name", "RT", "Final Concentration (g/kg)", false},
		{"Name", "RT", "Final Conc. (ug/kg ppb)", false},
		{"Name", "RT", "Unknown heading", false},
		{"Name", "RT", "", false},
		{"Name", "", "RT", false}, // a column without a label is not taken for the concentration
		{"Name", "RT (min)", "Conc. (ug/L)", false},
		{"Name", "RT (min)", "Amount", false},
		{"Name", "Resp.", "Exp. Conc.", false},
		{"Name", "S/N", "Accuracy", false},
		{"Sample Name", "RT", "Conc.", false},
		{"Data File", "RT", "Final Conc. (ppb)", true},
		{"Data File", "RT", "Conc.", false},
		{"No.", "RT", "Final Conc.", true},
	}
	layouts := []struct{ name, ext, sample, title, merge string }{
		{"csv merged", ".csv", "Sample", "", ""},
		{"csv repeated", ".csv", "Sample", "AFB1 Results", ""},
		{"csv sample_id", ".csv", "sample_id", "", ""},
		{"xlsx merged", ".xlsx", "Sample", "", "B1:C1"},
		{"xlsx repeated", ".xlsx", "Sample", "AFB1 Results", ""},
		{"xlsx sample_id", ".xlsx", "sample_id", "", "B1:C1"},
	}
	pool := openIngestionTestPool(t)
	store := NewPGStore(pool)
	sampleStore := samples.NewPGStore(pool)
	actor := rbac.Identity{UserID: addUser(t, pool, "MachineHeading", rbac.RoleResearcher), Role: rbac.RoleResearcher}
	svc := NewService(store, testSigner(t), Config{})
	n := 0
	for _, tc := range cases {
		for _, layout := range layouts {
			for _, mode := range []Mode{ModeCreate, ModeUpdate} {
				t.Run(string(mode)+"/"+layout.name+"/"+tc.sample+"/"+tc.first+"/"+tc.heading, func(t *testing.T) {
					n++
					id := fmt.Sprintf("LAB-%d", n)
					if mode == ModeUpdate {
						row := ParsedRow{SampleID: id, SubType: "Rice", Region: "Central", Province: "Bangkok"}
						if err := createRow(t.Context(), store, row, actor.UserID); err != nil {
							t.Fatalf("seed update sample: %v", err)
						}
					}
					sampleTitle := layout.sample
					if tc.sample == "No." {
						sampleTitle = "Sample ID"
					}
					content := sampleTitle + ",AFB1 Results," + layout.title + ",sub_type,province,screening_result\n" +
						tc.sample + "," + tc.first + "," + tc.heading + ",,,\n" +
						id + ",3.42,0.00001,Rice,Bangkok,positive\n"
					data := io.ReadSeeker(strings.NewReader(content))
					if layout.ext == ".xlsx" {
						data = bytes.NewReader(unnamedColumnsWorkbook(t, content, layout.merge).Bytes())
					}
					req := CommitRequest{Filename: "machine" + layout.ext, File: data, Mode: mode, DuplicatePolicy: PolicySkip}
					if !tc.accept {
						assertMachineImportRefused(t, svc, actor, req, data)
						return
					}
					assertMachineImportStored(t, svc, sampleStore, actor, req, data, id)
				})
			}
		}
	}
}

func assertMachineImportRefused(t *testing.T, svc *Service, actor rbac.Identity, req CommitRequest, data io.Seeker) {
	t.Helper()
	preview, err := svc.Preview(t.Context(), actor, true, req.Mode, req.Filename, req.File)
	var missing MissingColumnsError
	if !errors.As(err, &missing) || !slices.Equal(missing.Columns, []string{"Final Conc."}) ||
		preview.TotalRows != 0 || preview.ValidRows != 0 || len(preview.FailedRows) != 0 || preview.PreviewToken != "" {
		t.Fatalf("Preview = %+v, %v; want file refusal for missing Final Conc.", preview, err)
	}
	if _, err := data.Seek(0, io.SeekStart); err != nil {
		t.Fatal(err)
	}
	job, err := svc.Start(t.Context(), actor, true, req)
	if req.Mode == ModeCreate {
		if !errors.Is(err, ErrPreviewInvalid) || job.ID != 0 {
			t.Fatalf("Start create = %+v, %v; want refusal for missing preview token", job, err)
		}
		return
	}
	if !errors.As(err, &missing) || !slices.Equal(missing.Columns, []string{"Final Conc."}) || job.ID != 0 {
		t.Fatalf("Start update = %+v, %v; want refusal for missing Final Conc.", job, err)
	}
}

func assertMachineImportStored(t *testing.T, svc *Service, store *samples.PGStore, actor rbac.Identity, req CommitRequest, data io.Seeker, id string) {
	t.Helper()
	ctx := t.Context()
	preview, err := svc.Preview(ctx, actor, true, req.Mode, req.Filename, req.File)
	if err != nil || preview.TotalRows != 1 || preview.ValidRows != 1 || len(preview.FailedRows) != 0 ||
		slices.Contains(preview.IgnoredColumns, "AFB1 Results") {
		t.Fatalf("Preview = %+v, %v; want one valid data row and AFB1 group used", preview, err)
	}
	if _, err := data.Seek(0, io.SeekStart); err != nil {
		t.Fatal(err)
	}
	req.PreviewToken = preview.PreviewToken
	job, err := svc.Start(ctx, actor, true, req)
	if err != nil {
		t.Fatalf("Start: %v", err)
	}
	if err := svc.runPending(ctx); err != nil {
		t.Fatalf("runPending: %v", err)
	}
	job, _, err = svc.Job(ctx, actor, true, job.ID)
	counts := JobCounts{ProcessedRows: 1, CreatedCount: 1}
	if req.Mode == ModeUpdate {
		counts = JobCounts{ProcessedRows: 1, UpdatedCount: 1}
	}
	if err != nil || job.Status != JobCompleted || job.TotalRows != 1 || job.JobCounts != counts {
		t.Fatalf("Job = %+v, %v; want a completed job with counts %+v", job, err, counts)
	}
	detail, err := store.GetBySampleID(ctx, id)
	if err != nil || len(detail.MycotoxinResults) != 1 {
		t.Fatalf("GetBySampleID(%s) results = %+v, %v; want one result", id, detail.MycotoxinResults, err)
	}
	if got := detail.MycotoxinResults[0]; got.ToxinCode != "AFB1" || got.Value != "0.00001" || got.IsBelowLOD {
		t.Fatalf("stored result = %+v; want AFB1 concentration 0.00001", got)
	}
}

func TestMachineConcentrationReportsSkippedToxin(t *testing.T) {
	t.Parallel()
	const content = "Sample,AFB1 Results,,DON Results,DON Results,Operator,หมายเหตุ\n" +
		"Name,RT,Final Conc. ppb,RT,Final Conc. (ppm),,\n" +
		"LAB-1,3.42,0.00001,5.8,50,Alice,ข้อความ\n"
	file, err := loadImportFile("machine.csv", strings.NewReader(content), ModeUpdate, DefaultMaxFileBytes)
	if err != nil {
		t.Fatal(err)
	}
	total, ignored, err := file.scanWithHeader(ModeUpdate, func(row ParsedRow, failure *FailedRow) error {
		if failure != nil || !slices.Equal(row.Results, []ParsedToxin{{"AFB1", "0.00001", false}}) {
			t.Fatalf("row = %+v, failure = %+v; want only AFB1 concentration", row, failure)
		}
		return nil
	})
	if err != nil || total != 1 || !slices.Equal(ignored, []string{"DON Results", "Operator", "หมายเหตุ"}) {
		t.Fatalf("scan = total %d, ignored %v, error %v; want one row and all three unused titles", total, ignored, err)
	}
}

func TestSingleRowConcentrationHeadingsKeepFirstDataRow(t *testing.T) {
	t.Parallel()
	cases := []struct {
		value string
		fail  bool
	}{
		{"0.00001", false},
		{"ND", false},
		{"<LOD", false},
		{"", false},
		{"not a number", true},
	}
	for _, header := range []string{"AFB1 (µg/kg)", "AFB1 (μg/kg)"} {
		for _, tc := range cases {
			t.Run(header+"/"+tc.value, func(t *testing.T) {
				t.Parallel()
				firstID := "Name"
				if tc.fail {
					firstID = "LAB-0"
				}
				content := "sample_id," + header + ",screening_result\n" + firstID + "," + tc.value + ",positive\nLAB-2,7,positive\n"
				res, err := parseFile("one.csv", strings.NewReader(content), ModeUpdate, DefaultMaxFileBytes)
				if err != nil || res.TotalRows != 2 || len(res.ValidRows) == 0 || len(res.ValidRows)+len(res.FailedRows) != res.TotalRows {
					t.Fatalf("parseFile = %+v, %v; want both data rows accounted for", res, err)
				}
				last := res.ValidRows[len(res.ValidRows)-1]
				if last.RowNumber != 3 || last.SampleID != "LAB-2" || !slices.Equal(last.Results, []ParsedToxin{{"AFB1", "7", false}}) {
					t.Fatalf("row 3 = %+v, want LAB-2 with AFB1=7", last)
				}
				if tc.fail {
					if len(res.FailedRows) != 1 || res.FailedRows[0].RowNumber != 2 || res.FailedRows[0].Code != "INVALID_TOXIN_VALUE" {
						t.Fatalf("failed rows = %+v, want invalid toxin value at row 2", res.FailedRows)
					}
					return
				}
				want := ParsedToxin{"AFB1", "0.00001", false}
				if tc.value != "0.00001" {
					want = ParsedToxin{"AFB1", "0", true}
				}
				if row := res.ValidRows[0]; len(res.FailedRows) != 0 || row.RowNumber != 2 || row.SampleID != "Name" || !slices.Equal(row.Results, []ParsedToxin{want}) {
					t.Fatalf("row 2 = %+v, failures = %+v; want Name with %+v", row, res.FailedRows, want)
				}
			})
		}
	}
}

func TestConcentrationHeadingShapeWithSingleRowTitles(t *testing.T) {
	t.Parallel()
	cases := []struct {
		name, toxins, row, merge string
		refused                  bool
	}{
		{"text and number in different groups", "AFB1,DON", "LAB-0,abc,5", "", false},
		{"text in different groups", "AFB1,DON", "LAB-0,abc,xyz", "", false},
		{"Name with ND", "AFB1", "Name,ND", "", false},
		{"Name with text", "AFB1", "Name,abc", "", true},
		{"Name with Thai text", "AFB1", "Name,ข้อความ", "", true},
		{"Name with text and number in one group", "AFB1,", "Name,Amount,1e-5", "B1:C1", false},
		{"two texts in one group", "AFB1,", "LAB-0,RT,Amount", "", true},
		{"text on both sides of a blank", "AFB1,,", "LAB-0,RT,,Amount", "", true},
		{"no sample label and a number elsewhere", "AFB1,DON", ",abc,5", "", false},
		{"blank ID with a dash", "AFB1", ",-", "", false},
		{"blank ID with text under two toxins", "AFB1,DON", ",N/A,N/A", "", false},
		{"Thai ID with text", "AFB1", "ข้าว,N/A", "", false},
		{"the titles again", "AFB1", "sample_id,AFB1", "", false},
		{"the titles again in small letters and with spaces", "AFB1", "sample_id, afb1 ", "", false},
		{"blank ID with a mark between spaces", "AFB1", ", n/a ", "", false},
		{"two marks for no value in one group", "AFB1,", ",N/A,-", "", false},
		{"a mark and a label in one group", "AFB1,", "LAB-0,N/A,RT", "", true},
		{"the title and a label in one group", "AFB1,", "LAB-0,AFB1,RT", "", true},
		{"a label and a mark in one group", "AFB1,", "LAB-0,RT,-", "", true},
		{"a label and the title in one group", "AFB1,", "LAB-0,RT,AFB1", "", true},
		{"a label and a mark in two groups", "AFB1,DON,", "LAB-0,abc,N/A,-", "", false},
		{"blank ID with a question mark", "AFB1", ",?", "", false},
		{"Name with a mark for no value", "AFB1", "Name,N/A", "", false},
		{"the titles again under two toxins", "AFB1,DON", "sample_id,AFB1,DON", "", false},
		{"the same title three times in one group", "AFB1,AFB1", "LAB-0,AFB1,AFB1", "", false},
		{"blank ID with a unit that is not read", "AFB1", ",Final Conc. (ppm)", "", true},
		{"Thai label with an unknown concentration", "AFB1", "รหัส,Conc.", "", true},
		{"blank ID with only a retention time", "AFB1,DON", ",RT,RT", "", true},
		{"blank ID with a dash and a label", "AFB1,DON", ",-,RT", "", true},
		{"blank ID with a Thai label", "AFB1", ",ความเข้มข้น", "", true},
		{"blank ID with an error of the spreadsheet", "AFB1", ",#VALUE!", "", false},
		{"blank ID with marks for no value", "AFB1,AFB2,DON,NIV,PAT,CIT", ",na,N.A.,NaN,Null,none,undefined", "", false},
		{"text and number in one group", "AFB1,", "LAB-0,abc,1e-5", "B1:C1", false},
		{"text and LOD in one group", "AFB1,", "LAB-0,abc,<0.01", "B1:C1", false},
	}
	for _, tc := range cases {
		for _, mode := range []Mode{ModeCreate, ModeUpdate} {
			for _, ext := range []string{".csv", ".xlsx"} {
				t.Run(string(mode)+ext+"/"+tc.name, func(t *testing.T) {
					content := "sample_id," + tc.toxins + "\n" + tc.row + "\n"
					if mode == ModeCreate {
						content = "sample_id," + tc.toxins + ",sub_type,province\n" + tc.row + ",Rice,Bangkok\n"
					}
					var data io.Reader = strings.NewReader(content)
					if ext == ".xlsx" {
						data = unnamedColumnsWorkbook(t, content, tc.merge)
					}
					res, err := parseFile("shape"+ext, data, mode, DefaultMaxFileBytes)
					assertConcentrationHeadingShape(t, res, err, tc.refused, tc.row)
				})
			}
		}
	}
}

func TestNotesBesideAToxinStayInADataRow(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct{ value, want string }{{"5", "5"}, {"0", "0"}, {"ND", "0"}, {"<0.01", "0"}, {"", "0"}} {
		content := "sample_id,AFB1,,\nLAB-0," + tc.value + ",first note,second note\nLAB-1,7,,\n"
		res, err := parseFile("notes.csv", strings.NewReader(content), ModeUpdate, DefaultMaxFileBytes)
		if err != nil || res.TotalRows != 2 || len(res.FailedRows) != 0 || len(res.ValidRows) != 2 {
			t.Errorf("AFB1 %q: parseFile = %+v, %v; want two data rows", tc.value, res, err)
			continue
		}
		below := tc.value != "5" && tc.value != "0"
		if row := res.ValidRows[0]; row.SampleID != "LAB-0" || !slices.Equal(row.Results, []ParsedToxin{{"AFB1", tc.want, below}}) {
			t.Errorf("AFB1 %q: first row = %+v, want AFB1 %s below LOD %t", tc.value, row, tc.want, below)
		}
	}
}

func assertConcentrationHeadingShape(t *testing.T, res parseResult, err error, refused bool, row string) {
	t.Helper()
	if refused {
		var missing MissingColumnsError
		if !errors.As(err, &missing) || !slices.Equal(missing.Columns, []string{"Final Conc."}) || res.TotalRows != 0 {
			t.Fatalf("parseFile = %+v, %v; want file refusal for missing Final Conc.", res, err)
		}
		return
	}
	if err != nil || res.TotalRows != 1 {
		t.Fatalf("parseFile = %+v, %v; want one data row", res, err)
	}
	if row == "Name,ND" {
		if len(res.FailedRows) != 0 || len(res.ValidRows) != 1 || res.ValidRows[0].SampleID != "Name" ||
			!slices.Equal(res.ValidRows[0].Results, []ParsedToxin{{"AFB1", "0", true}}) {
			t.Fatalf("parseFile = %+v; want Name with AFB1 below LOD", res)
		}
		return
	}
	id, _, _ := strings.Cut(row, ",")
	if len(res.ValidRows) != 0 || len(res.FailedRows) != 1 || res.FailedRows[0].SampleID != id ||
		res.FailedRows[0].RowNumber != 2 || res.FailedRows[0].Code != "INVALID_TOXIN_VALUE" {
		t.Fatalf("parseFile = %+v; want row 2 of %q to fail for an invalid concentration", res, id)
	}
}

func TestRunDetailsMarkAMachineFileWithoutToxinText(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		top, bottom string
		want        bool
	}{
		{"Sample,AFB1", "Name,ND", false},
		{"Sample,,AFB1", "Name,,ND", false},
		{"Sample,Sample,sub_type", "Name,Acq. Date-Time,", true},
		{"Sample,Sample,sub_type", "Name,Final Conc.,", true},
		{"Sample,Sample,sub_type", "Name,Final Concentration,", true},
		{"Sample,Sample,sub_type", "Name,Final Conc. (ug/kg),", true},
		{"Sample,Sample,sub_type", "Name,Final Concentration (ug/kg),", true},
		{"Sample,Sample,sub_type", "Name,Final Concentration (ppb),", true},
		{"Sample,Sample,sub_type", "Name,Final Conc. (ng/g),", true},
		{"Sample,Sample,sub_type", "Name,Final Concentration (ppm),", false},
		{"Sample,Sample,sub_type", "Type,Acq. Date-Time,", false},
	} {
		if got := isTwoRowSubHeader(strings.Split(tc.top, ","), strings.Split(tc.bottom, ",")); got != tc.want {
			t.Errorf("%q above %q: sub heading = %t, want %t", tc.top, tc.bottom, got, tc.want)
		}
	}
}

func TestTwoRowHeaderThaiTitles(t *testing.T) {
	t.Parallel()
	if isTwoRowSubHeader([]string{"Sample", "AFB1 Results"}, []string{"Type", "Final Conc."}) {
		t.Fatal("a second row that names no sample column is not a heading")
	}
	if isTwoRowSubHeader([]string{"ผู้ตรวจ", "AFB1 Results"}, []string{"Name", "Final Conc."}) {
		t.Fatal("a Thai title alone is not a sample heading")
	}
	if !isTwoRowSubHeader([]string{"sample_id", "AFB1"}, []string{"ชื่อผู้ทดสอบ", "Final Conc."}) {
		t.Fatal("a Thai title under sample_id still counts as a blank subheading")
	}
	tests := []struct {
		name        string
		row1        string
		row2        string
		data        string
		wantErr     error
		wantSample  string
		wantToxins  []ParsedToxin
		wantIgnored []string
	}{
		{
			name:        "Thai title over Name is ignored",
			row1:        "Sample,AFB1 Results,ชื่อตัวอย่าง",
			row2:        "Name,Final Conc.,Name",
			data:        "LAB-1,1,NOT-AN-ID",
			wantSample:  "LAB-1",
			wantToxins:  []ParsedToxin{{"AFB1", "1", false}},
			wantIgnored: []string{"ชื่อตัวอย่าง"},
		},
		{
			name:        "ASCII unknown title over Name stays ignored",
			row1:        "Sample,AFB1 Results,Operator",
			row2:        "Name,Final Conc.,Name",
			data:        "LAB-1,1,NOT-AN-ID",
			wantSample:  "LAB-1",
			wantToxins:  []ParsedToxin{{"AFB1", "1", false}},
			wantIgnored: []string{"Operator"},
		},
		{
			name:    "Thai title alone is not sample id",
			row1:    "ผู้ตรวจ,AFB1 Results",
			row2:    "Name,Final Conc.",
			data:    "SOMCHAI,1",
			wantErr: ErrInvalidFileFormat,
		},
		{
			name:        "Thai title over Final Conc is ignored",
			row1:        "Sample,AFB1 Results,ชื่อผู้ทดสอบ",
			row2:        "Name,Final Conc.,Final Conc.",
			data:        "LAB-1,1,NOT-AN-ID",
			wantSample:  "LAB-1",
			wantToxins:  []ParsedToxin{{"AFB1", "1", false}},
			wantIgnored: []string{"ชื่อผู้ทดสอบ"},
		},
		{
			name:        "Thai title after toxin is not continuation",
			row1:        "Sample,AFB1 Results,ชื่อผู้ทดสอบ",
			row2:        "Name,Final Conc.,",
			data:        "LAB-1,1,NOT-AN-ID",
			wantSample:  "LAB-1",
			wantToxins:  []ParsedToxin{{"AFB1", "1", false}},
			wantIgnored: []string{"ชื่อผู้ทดสอบ"},
		},
		{
			name:        "merged blank heading stays two row",
			row1:        "Sample,,AFB1 Results",
			row2:        "Name,Type,Final Conc.",
			data:        "LAB-1,food,1",
			wantSample:  "LAB-1",
			wantToxins:  []ParsedToxin{{"AFB1", "1", false}},
			wantIgnored: []string{},
		},
		{
			name:        "Thai title in second row is not concentration",
			row1:        "Sample,AFB1 Results,",
			row2:        "Name,เวลาคงอยู่,Final Conc.",
			data:        "LAB-1,9,1",
			wantSample:  "LAB-1",
			wantToxins:  []ParsedToxin{{"AFB1", "1", false}},
			wantIgnored: []string{},
		},
		{
			name:        "toxin with only Thai second-row title is ignored",
			row1:        "Sample,AFB1 Results,AFB2 Results",
			row2:        "Name,เวลาคงอยู่,Final Conc.",
			data:        "LAB-1,9,2",
			wantSample:  "LAB-1",
			wantToxins:  []ParsedToxin{{"AFB2", "2", false}},
			wantIgnored: []string{"AFB1 Results"},
		},
		{
			name:        "blank second row under toxin is concentration",
			row1:        "Sample,AFB1 Results,AFB2 Results",
			row2:        "Name,   ,Final Conc.",
			data:        "LAB-1,5,7",
			wantSample:  "LAB-1",
			wantToxins:  []ParsedToxin{{"AFB1", "5", false}, {"AFB2", "7", false}},
			wantIgnored: []string{},
		},
		{
			name:        "unused sample ID column is reported",
			row1:        "Sample,AFB1 Results,Sample ID",
			row2:        "Name,Final Conc.,Name",
			data:        "LAB-OLD,1,LAB-1",
			wantSample:  "LAB-1",
			wantToxins:  []ParsedToxin{{"AFB1", "1", false}},
			wantIgnored: []string{"Sample"},
		},
		{
			name:        "row two sample_id wins and unused sample title is reported",
			row1:        "Sample,AFB1 Results,ผู้ตรวจ",
			row2:        "Name,Final Conc.,sample_id",
			data:        "LAB-OLD,1,LAB-1",
			wantSample:  "LAB-1",
			wantToxins:  []ParsedToxin{{"AFB1", "1", false}},
			wantIgnored: []string{"Sample"},
		},
		{
			name:        "details under used Sample are not reported",
			row1:        "Sample,,AFB1 Results",
			row2:        "Name,Acq. Date-Time,Final Conc.",
			data:        "LAB-1,3/13/2026 11:46,1",
			wantSample:  "LAB-1",
			wantToxins:  []ParsedToxin{{"AFB1", "1", false}},
			wantIgnored: []string{},
		},
		{
			name:        "unused sample ID column without a title is not reported",
			row1:        ",AFB1 Results,Sample",
			row2:        "Name,Final Conc.,Name",
			data:        "LAB-OLD,1,LAB-1",
			wantSample:  "LAB-1",
			wantToxins:  []ParsedToxin{{"AFB1", "1", false}},
			wantIgnored: []string{},
		},
		{
			name:        "unused sample ID column beside a toxin leaves the toxin imported",
			row1:        "AFB1 Results,,Sample",
			row2:        "Final Conc.,Name,Name",
			data:        "1,LAB-OLD,LAB-1",
			wantSample:  "LAB-1",
			wantToxins:  []ParsedToxin{{"AFB1", "1", false}},
			wantIgnored: []string{},
		},
		{
			name:        "unused sample ID column under the same title is reported",
			row1:        "Sample,Sample,AFB1 Results",
			row2:        "Name,Name,Final Conc.",
			data:        "LAB-OLD,LAB-1,1",
			wantSample:  "LAB-1",
			wantToxins:  []ParsedToxin{{"AFB1", "1", false}},
			wantIgnored: []string{"Sample"},
		},
		{
			name:        "unused sample ID column beside an imported one is reported",
			row1:        "Sample,,AFB1 Results,Sample ID",
			row2:        "Name,screening_result,Final Conc.,Name",
			data:        "LAB-OLD,positive,1,LAB-1",
			wantSample:  "LAB-1",
			wantToxins:  []ParsedToxin{{"AFB1", "1", false}},
			wantIgnored: []string{"Sample"},
		},
		{
			name:        "run details in a group of their own are not reported",
			row1:        "Sample,AFB1 Results,Sample ID",
			row2:        "Acq. Date-Time,Final Conc.,Name",
			data:        "3/13/2026 11:46,1,LAB-1",
			wantSample:  "LAB-1",
			wantToxins:  []ParsedToxin{{"AFB1", "1", false}},
			wantIgnored: []string{},
		},
		{
			name:        "Thai title ends the group of the toxin before it",
			row1:        "Sample,DON Results,AFB1 Results,ชื่อผู้ทดสอบ,",
			row2:        "Name,Final Conc.,RT,RT,Final Conc.",
			data:        "LAB-1,1,9,8,7",
			wantSample:  "LAB-1",
			wantToxins:  []ParsedToxin{{"DON", "1", false}},
			wantIgnored: []string{"AFB1 Results", "ชื่อผู้ทดสอบ"},
		},
		{
			name:        "unused sample ID column under another title is reported",
			row1:        "Operator,AFB1 Results,Sample",
			row2:        "sample_id,Final Conc.,Name",
			data:        "LAB-OLD,1,LAB-1",
			wantSample:  "LAB-1",
			wantToxins:  []ParsedToxin{{"AFB1", "1", false}},
			wantIgnored: []string{"Operator"},
		},
		{
			name:        "Thai second row under sample_id counts as heading",
			row1:        "sample_id,AFB1",
			row2:        "ชื่อผู้ทดสอบ,Final Conc.",
			data:        "LAB-1,2",
			wantSample:  "LAB-1",
			wantToxins:  []ParsedToxin{{"AFB1", "2", false}},
			wantIgnored: []string{},
		},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			csv := tc.row1 + "\n" + tc.row2 + "\n" + tc.data + "\n"
			file, err := loadImportFile("lcms.csv", strings.NewReader(csv), ModeUpdate, DefaultMaxFileBytes)
			if err != nil {
				t.Fatalf("loadImportFile: %v", err)
			}
			var (
				valid    []ParsedRow
				failures []FailedRow
			)
			_, ignored, err := file.scanWithHeader(ModeUpdate, func(row ParsedRow, failure *FailedRow) error {
				if failure != nil {
					failures = append(failures, *failure)
				} else {
					valid = append(valid, row)
				}
				return nil
			})
			if tc.wantErr != nil {
				if !errors.Is(err, tc.wantErr) {
					t.Fatalf("error = %v, want %v", err, tc.wantErr)
				}
				return
			}
			if err != nil {
				t.Fatalf("scanWithHeader: %v", err)
			}
			if !slices.Equal(ignored, tc.wantIgnored) {
				t.Fatalf("ignored columns = %v, want %v", ignored, tc.wantIgnored)
			}
			if len(failures) != 0 || len(valid) != 1 {
				t.Fatalf("valid=%d failures=%+v, want one valid row", len(valid), failures)
			}
			if row := valid[0]; row.SampleID != tc.wantSample || !slices.Equal(row.Results, tc.wantToxins) {
				t.Fatalf("row sample=%q results=%v, want sample=%q results=%v", row.SampleID, row.Results, tc.wantSample, tc.wantToxins)
			}
		})
	}
}

func TestIgnoredUnnamedColumns(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		name        string
		csv         string
		ignored     []string
		diagnostics map[string]string
		valid       int
		failure     string
		wide        bool
	}{
		{
			name: "standalone blank headings alongside titled columns",
			csv: "sample_id,col_3,,AFB1,,หมายเหตุ,AFB1,,notes\n" +
				"LAB-1,headed,,1.5, \t,r,2,4.2,here\n" +
				"LAB-2,headed,,2, ,r,3,again,here\n" +
				"LAB-FAIL,headed,only-failed,bad, ,r,2,last,here\n",
			ignored:     []string{"col_3", "หมายเหตุ", "AFB1", "notes", "col_3 [3]", "col_8"},
			diagnostics: map[string]string{"col_3": "headed", "col_3 [3]": "only-failed", "col_8": "last"},
			valid:       2,
			failure:     "INVALID_TOXIN_VALUE",
		},
		{
			name:        "value beyond header in the first row only",
			csv:         "sample_id,AFB1\nLAB-1,1.5,4.2\nLAB-2,2, \n",
			ignored:     []string{"col_3"},
			diagnostics: map[string]string{"col_3": "4.2"},
			valid:       2,
			wide:        true,
		},
		{
			name:        "margin name collides with a title and whitespace-only margin stays unlisted",
			csv:         "sample_id,AFB1,col_4\nLAB-1,1.5,headed,4.2, \t\n",
			ignored:     []string{"col_4", "col_4 [4]"},
			diagnostics: map[string]string{"col_4": "headed", "col_4 [4]": "4.2", "col_5": " \t"},
			valid:       1,
			wide:        true,
		},
		{
			// Column 1 is before any title. The gaps in columns 3 and 6
			// continue the preceding Sample and AFB1 titles, respectively.
			name: "two-row standalone gap versus blank continuations",
			csv: " ,Sample,,AFB1 Results,,,DON Results\n" +
				" ,Name,,RT,Final Conc.,,Final Conc.\n" +
				"loose,LAB-1,run,1,1.5,detail,3\n",
			ignored:     []string{"col_1"},
			diagnostics: map[string]string{"col_1": "loose", "col_3": "run", "col_6": "detail"},
			valid:       1,
		},
	} {
		for _, ext := range []string{".csv", ".xlsx"} {
			t.Run(tc.name+ext, func(t *testing.T) {
				t.Parallel()
				data := io.Reader(strings.NewReader(tc.csv))
				if ext == ".xlsx" {
					data = unnamedColumnsWorkbook(t, tc.csv)
				}
				file, err := loadImportFile("columns"+ext, data, ModeUpdate, DefaultMaxFileBytes)
				if err != nil {
					t.Fatal(err)
				}
				var rows []ParsedRow
				var failures []FailedRow
				total, ignored, err := file.scanWithHeader(ModeUpdate, func(row ParsedRow, failure *FailedRow) error {
					if failure != nil {
						failures = append(failures, *failure)
					} else {
						rows = append(rows, row)
					}
					return nil
				})
				wantValid, wantFailure := tc.valid, tc.failure
				if tc.wide && ext == ".csv" {
					wantValid, wantFailure = 0, "INVALID_COLUMN_COUNT"
				}
				if err != nil || total != len(rows)+len(failures) || len(rows) != wantValid {
					t.Fatalf("scan = %d, rows=%+v, failures=%+v, err=%v", total, rows, failures, err)
				}
				var raw map[string]string
				if wantFailure != "" {
					if len(failures) == 0 || slices.ContainsFunc(failures, func(f FailedRow) bool { return f.Code != wantFailure }) {
						t.Fatalf("failures = %+v, want only %s", failures, wantFailure)
					}
					raw = failures[0].RawRow
				} else {
					if len(failures) != 0 {
						t.Fatalf("unexpected failures: %+v", failures)
					}
					raw = rows[0].RawRow
				}
				if len(rows) != 0 && (rows[0].SampleID != "LAB-1" || len(rows[0].Results) == 0 ||
					rows[0].Results[0] != (ParsedToxin{"AFB1", "1.5", false})) {
					t.Errorf("first valid row = %+v", rows[0])
				}
				if !slices.Equal(ignored, tc.ignored) {
					t.Errorf("ignored columns = %q, want %q", ignored, tc.ignored)
				}
				for key, want := range tc.diagnostics {
					if raw[key] != want {
						t.Errorf("raw_row[%q] = %q, want %q", key, raw[key], want)
					}
				}
			})
		}
	}
}

func unnamedColumnsWorkbook(t *testing.T, content string, merges ...string) *bytes.Buffer {
	t.Helper()
	reader := csv.NewReader(strings.NewReader(content))
	reader.FieldsPerRecord = -1
	rows, err := reader.ReadAll()
	if err != nil {
		t.Fatal(err)
	}
	book := excelize.NewFile()
	defer func() { _ = book.Close() }()
	for i, row := range rows {
		cell, err := excelize.CoordinatesToCellName(1, i+1)
		if err != nil {
			t.Fatal(err)
		}
		if err := book.SetSheetRow("Sheet1", cell, &row); err != nil {
			t.Fatal(err)
		}
	}
	for _, merge := range merges {
		if merge != "" {
			first, last, _ := strings.Cut(merge, ":")
			if err := book.MergeCell("Sheet1", first, last); err != nil {
				t.Fatal(err)
			}
		}
	}
	buf, err := book.WriteToBuffer()
	if err != nil {
		t.Fatal(err)
	}
	return buf
}

func TestUpdateModeUnimportedColumnCells(t *testing.T) {
	t.Parallel()
	tests := []struct {
		name        string
		mode        Mode
		header      string
		row         string
		wantCode    string
		wantSample  string
		wantToxins  []ParsedToxin
		wantBlank   int
		wantRaw     map[string]string
		wantIgnored []string
	}{
		{
			name:        "invalid enum in unimported column ignored",
			header:      "sample_id,AFB1,food_feed_type,collection_date",
			row:         "LAB-1,2,drink,not-a-date",
			wantSample:  "LAB-1",
			wantToxins:  []ParsedToxin{{"AFB1", "2", false}},
			wantRaw:     map[string]string{"food_feed_type": "drink", "collection_date": "not-a-date"},
			wantIgnored: []string{"food_feed_type", "collection_date"},
		},
		{
			name:        "invalid date in unimported column ignored",
			header:      "sample_id,AFB1,food_feed_type,collection_date",
			row:         "LAB-1,2,food,not-a-date",
			wantSample:  "LAB-1",
			wantToxins:  []ParsedToxin{{"AFB1", "2", false}},
			wantRaw:     map[string]string{"food_feed_type": "food", "collection_date": "not-a-date"},
			wantIgnored: []string{"food_feed_type", "collection_date"},
		},
		{
			name:        "blank toxin with invalid unimported cells still valid",
			header:      "sample_id,AFB1,food_feed_type,collection_date",
			row:         "LAB-1,,drink,not-a-date",
			wantSample:  "LAB-1",
			wantToxins:  []ParsedToxin{{"AFB1", "0", true}},
			wantBlank:   1,
			wantRaw:     map[string]string{"food_feed_type": "drink", "collection_date": "not-a-date"},
			wantIgnored: []string{"food_feed_type", "collection_date"},
		},
		{
			name:        "invalid text in unimported column still fails",
			header:      "sample_id,AFB1,food_feed_type,collection_date",
			row:         "LAB-1,2,drink,\xff",
			wantCode:    "INVALID_TEXT",
			wantIgnored: []string{"food_feed_type", "collection_date"},
		},
		{
			name:        "wrong column count with unimported columns still fails",
			header:      "sample_id,AFB1,food_feed_type,collection_date",
			row:         "LAB-1,2",
			wantCode:    "INVALID_COLUMN_COUNT",
			wantIgnored: []string{"food_feed_type", "collection_date"},
		},
		{
			name:        "unreadable value in repeated toxin still fails",
			header:      "sample_id,AFB1,Aflatoxin B1,food_feed_type,collection_date",
			row:         "LAB-1,2,bad,drink,not-a-date",
			wantCode:    "INVALID_TOXIN_VALUE",
			wantIgnored: []string{"Aflatoxin B1", "food_feed_type", "collection_date"},
		},
		{
			name:        "location is not imported and stays in the raw row",
			header:      "sample_id,region,province,AFB1",
			row:         "LAB-1,R2,P,2",
			wantSample:  "LAB-1",
			wantToxins:  []ParsedToxin{{"AFB1", "2", false}},
			wantRaw:     map[string]string{"region": "R2", "province": "P"},
			wantIgnored: []string{"region", "province"},
		},
		{
			name:        "create mode still validates food feed type",
			mode:        ModeCreate,
			header:      "sample_id,sub_type,region,province,food_feed_type,collection_date,AFB1",
			row:         "LAB-1,Rice,Central,Bangkok,drink,not-a-date,2",
			wantCode:    "INVALID_ENUM",
			wantIgnored: []string{},
		},
		{
			name:        "create mode still validates collection date",
			mode:        ModeCreate,
			header:      "sample_id,sub_type,region,province,food_feed_type,collection_date,AFB1",
			row:         "LAB-1,Rice,Central,Bangkok,food,not-a-date,2",
			wantCode:    "INVALID_DATE",
			wantIgnored: []string{},
		},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			mode := tc.mode
			if mode == "" {
				mode = ModeUpdate
			}
			csv := tc.header + "\n" + tc.row + "\n"
			file, err := loadImportFile("import.csv", strings.NewReader(csv), mode, DefaultMaxFileBytes)
			if err != nil {
				t.Fatalf("loadImportFile: %v", err)
			}
			var (
				valid    []ParsedRow
				failures []FailedRow
			)
			_, ignored, err := file.scanWithHeader(mode, func(row ParsedRow, failure *FailedRow) error {
				if failure != nil {
					failures = append(failures, *failure)
				} else {
					valid = append(valid, row)
				}
				return nil
			})
			if err != nil {
				t.Fatalf("scanWithHeader: %v", err)
			}
			if !slices.Equal(ignored, tc.wantIgnored) {
				t.Fatalf("ignored columns = %v, want %v", ignored, tc.wantIgnored)
			}
			if tc.wantCode != "" {
				if len(failures) != 1 || len(valid) != 0 || failures[0].Code != tc.wantCode {
					t.Fatalf("failures=%+v valid=%d, want code %s", failures, len(valid), tc.wantCode)
				}
				return
			}
			if len(failures) != 0 || len(valid) != 1 {
				t.Fatalf("valid=%d failures=%+v, want one valid row", len(valid), failures)
			}
			row := valid[0]
			if row.SampleID != tc.wantSample || !slices.Equal(row.Results, tc.wantToxins) || row.BlankToxinCells != tc.wantBlank || row.Region != "" || row.Province != "" {
				t.Fatalf("row = %+v, want sample=%q results=%v blanks=%d and no location", row, tc.wantSample, tc.wantToxins, tc.wantBlank)
			}
			for key, want := range tc.wantRaw {
				if got, ok := row.RawRow[key]; !ok || got != want {
					t.Fatalf("raw row[%q] = %q (present %t), want %q", key, got, ok, want)
				}
			}
		})
	}
}

// Of two columns for one field the first counts, whatever the other holds, and the preview names the other.
func TestRepeatedFieldCountsOnce(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		name, file  string
		mode        Mode
		want        ParsedRow
		wantIgnored []string
		wantRaw     map[string]string // only where two columns share a title
	}{
		{
			name: "two names of the screening result", mode: ModeUpdate,
			file: "sample_id,screening_result,result,AFB1\nLAB-1,positive,negative,5\n",
			want: ParsedRow{ScreeningResult: new("positive")}, wantIgnored: []string{"result"},
		},
		{
			name: "a blank first column stays blank", mode: ModeUpdate,
			file: "sample_id,result,screening_result,AFB1\nLAB-1,,negative,5\n",
			want: ParsedRow{}, wantIgnored: []string{"screening_result"},
		},
		{
			name: "one title twice, the second blank", mode: ModeCreate,
			file: "sample_id,sub_type,region,province,province\nLAB-1,Rice,Central,Bangkok,\n",
			want: ParsedRow{SubType: "Rice", Region: "Central", Province: "Bangkok"}, wantIgnored: []string{"province"},
			wantRaw: map[string]string{"sample_id": "LAB-1", "sub_type": "Rice", "region": "Central", "province": "Bangkok", "province [5]": ""},
		},
		{
			name: "a value that is not used is not checked", mode: ModeCreate,
			file: "sample_id,food_feed_type,type,sub_type,commodity,region,province\nLAB-1,feed,drink,Rice,Maize,Central,Bangkok\n",
			want: ParsedRow{SubType: "Rice", Region: "Central", Province: "Bangkok", FoodFeedType: new("feed")}, wantIgnored: []string{"type", "commodity"},
		},
		{
			name: "details of the machine twice under Sample", mode: ModeUpdate,
			file: "Sample,,,AFB1 Results\nName,Type,Type,Final Conc.\nLAB-1,Sample,Sample,5\n",
			want: ParsedRow{}, wantIgnored: []string{},
		},
		{
			name: "a machine file names the column, not the group", mode: ModeUpdate,
			file: "Sample,,,AFB1 Results\nName,screening_result,result,Final Conc.\nLAB-1,positive,negative,5\n",
			want: ParsedRow{ScreeningResult: new("positive")}, wantIgnored: []string{"result"},
		},
		{
			name: "a machine file with the details of a new sample", mode: ModeCreate,
			file: "Sample,,,,,AFB1 Results\nName,sub_type,commodity,region,province,Final Conc.\nLAB-1,Rice,Maize,Central,Bangkok,5\n",
			want: ParsedRow{SubType: "Rice", Region: "Central", Province: "Bangkok"}, wantIgnored: []string{"commodity"},
		},
		{
			name: "a group with only the repeated column", mode: ModeUpdate,
			file: "Sample,result,AFB1 Results,Notes\nName,,Final Conc.,screening_result\nLAB-1,positive,5,negative\n",
			want: ParsedRow{ScreeningResult: new("positive")}, wantIgnored: []string{"Notes", "screening_result"},
		},
		{
			name: "a machine file with the name in the first row", mode: ModeUpdate,
			file: "Sample,result,AFB1 Results,screening_result\nName,,Final Conc.,Remark\nLAB-1,positive,5,negative\n",
			want: ParsedRow{ScreeningResult: new("positive")}, wantIgnored: []string{"screening_result"},
		},
		{
			name: "a group of which nothing is used is named before its column", mode: ModeUpdate,
			file: "Sample,Remark,result,AFB1 Results,Operator,,Notes,\nName,,,Final Conc.,Name,result,screening_result,Text\nLAB-1,a,positive,5,b,negative,c,d\n",
			want: ParsedRow{ScreeningResult: new("positive")}, wantIgnored: []string{"Remark", "Operator", "result", "Notes", "screening_result"},
		},
	} {
		file := importFile{ext: ".csv", data: []byte(tc.file)}
		rows := 0
		_, ignored, err := file.scanWithHeader(tc.mode, func(row ParsedRow, failure *FailedRow) error {
			rows++
			lines := strings.Split(strings.TrimSpace(tc.file), "\n")
			cells := strings.Split(lines[len(lines)-1], ",")
			slices.Sort(cells)
			if raw := slices.Sorted(maps.Values(row.RawRow)); !slices.Equal(raw, cells) {
				t.Errorf("%s: raw row = %q, want every cell of the file: %q", tc.name, raw, cells)
			}
			if tc.wantRaw != nil && !maps.Equal(row.RawRow, tc.wantRaw) {
				t.Errorf("%s: raw row = %q, want %q", tc.name, row.RawRow, tc.wantRaw)
			}
			if failure != nil || row.SampleID != "LAB-1" || row.SubType != tc.want.SubType || row.Region != tc.want.Region || row.Province != tc.want.Province ||
				!reflect.DeepEqual(row.FoodFeedType, tc.want.FoodFeedType) || !reflect.DeepEqual(row.ScreeningResult, tc.want.ScreeningResult) {
				t.Errorf("%s: row = %+v failure = %+v, want %+v", tc.name, row, failure, tc.want)
			}
			return nil
		})
		if err != nil || rows != 1 || !slices.Equal(ignored, tc.wantIgnored) {
			t.Errorf("%s: rows=%d ignored=%q err=%v, want one row and %q", tc.name, rows, ignored, err, tc.wantIgnored)
		}
	}
}

func TestLegacyDashboardScreeningHeader(t *testing.T) {
	t.Parallel()
	const csv = "Sample ID,Type,Sub-type,Result (positive/negative)\nSCREEN-001,Food,Rice,Negative\n"
	upload, err := loadImportFile("dashboard.csv", strings.NewReader(csv), ModeUpdate, DefaultMaxFileBytes)
	if err != nil {
		t.Fatal(err)
	}
	rows, err := upload.scan(ModeUpdate, func(row ParsedRow, failure *FailedRow) error {
		if failure != nil || row.SampleID != "SCREEN-001" || row.ScreeningResult == nil || *row.ScreeningResult != "negative" {
			t.Fatalf("legacy screening row = %+v, failure = %+v", row, failure)
		}
		return nil
	})
	if err != nil || rows != 1 {
		t.Fatalf("rows = %d, error = %v", rows, err)
	}
	if _, err := upload.scan(ModeCreate, func(ParsedRow, *FailedRow) error { return nil }); !errors.Is(err, ErrInvalidFileFormat) {
		t.Fatalf("create requires province: %v", err)
	}
}

func TestCreateRowLocationValidation(t *testing.T) {
	t.Parallel()
	const header = "sample_id,sub_type,region,province,AFB1\n"
	long := strings.Repeat("ก", 101)
	res, err := parseFile("loc.csv", strings.NewReader(header+
		"OK-EN,Rice,northern,chiang mai,1\n"+
		"OK-TH,Rice,ภาคกลาง,จังหวัดกรุงเทพฯ,1\n"+
		"BAD-PROV,Rice,Central,Atlantis,1\n"+
		"BAD-REGION,Rice,Southern,Chiang Mai,1\n"+
		"MADE-UP,Rice,R2,P,1\n"+
		"NO-REGION,Rice,,Bangkok,1\n"+
		"LONG-PROV,Rice,Central,"+long+",1\n"), ModeCreate, DefaultMaxFileBytes)
	if err != nil || len(res.ValidRows) != 3 || len(res.FailedRows) != 4 {
		t.Fatalf("result = %+v err=%v", res, err)
	}
	for i, want := range [][2]string{{"Northern", "Chiang Mai"}, {"Central", "Bangkok"}, {"Central", "Bangkok"}} {
		if row := res.ValidRows[i]; row.Region != want[0] || row.Province != want[1] {
			t.Errorf("row %s stored %s/%s, want canonical %s/%s", row.SampleID, row.Region, row.Province, want[0], want[1])
		}
	}
	for i, want := range []struct{ id, code, msg string }{
		{"BAD-PROV", "INVALID_ENUM", `unknown province "Atlantis"`},
		{"BAD-REGION", "REGION_MISMATCH", `region "Southern" does not match province Chiang Mai; expected Northern`},
		{"MADE-UP", "INVALID_ENUM", `unknown province "P"`},
		{"LONG-PROV", "VALIDATION_ERROR", "province exceeds 100 characters"},
	} {
		if f := res.FailedRows[i]; f.SampleID != want.id || f.Code != want.code || f.ImportError != want.msg {
			t.Errorf("failed row %d = %+v, want %+v", i, f, want)
		}
	}
	upd, err := parseFile("upd.csv", strings.NewReader("sample_id,region,province,AFB1\nUPD-1,R2,P,1\n"), ModeUpdate, DefaultMaxFileBytes)
	if err != nil || len(upd.ValidRows) != 1 || upd.ValidRows[0].RawRow["region"] != "R2" || len(upd.FailedRows) != 0 {
		t.Fatalf("update mode must not validate location: %+v err=%v", upd, err)
	}
}

func TestCSVRecordValidationAndPhysicalLines(t *testing.T) {
	t.Parallel()

	csvText := "sample_id,sub_type,region,province,additional_info,AFB1,DON\n" +
		"LAB-1,Rice,Central,Bangkok,Final Conc.,7.5,500\n" +
		"\n" +
		"LAB-2,Rice,Central,Bangkok,\"two\nlines\",0.00001,\n" +
		"LAB-SHORT,Rice,Central,Bangkok,,7.5\n" +
		"LAB-WIDE,Rice,Central,Bangkok,,1,250.50,500\n" +
		"LAB-\xff,Rice,Central,Bangkok,,7.5,500\n" +
		"LAB-NUL,Rice,Central,Bangkok,notes\x00,7.5,500\n" +
		"LAB-LOD,Rice,Central,Bangkok,,<no result,500\n"
	res, err := parseFile("records.csv", strings.NewReader(csvText), ModeCreate, DefaultMaxFileBytes)
	if err != nil || res.TotalRows != 7 || len(res.ValidRows) != 2 || len(res.FailedRows) != 5 {
		t.Fatalf("unexpected CSV result: %+v error=%v", res, err)
	}
	first, second := res.ValidRows[0], res.ValidRows[1]
	if first.SampleID != "LAB-1" || first.RowNumber != 2 || first.Results[0] != (ParsedToxin{"AFB1", "7.5", false}) {
		t.Fatalf("first data row was treated as a header: %+v", first)
	}
	if second.SampleID != "LAB-2" || second.RowNumber != 4 || second.Results[0] != (ParsedToxin{"AFB1", "0.00001", false}) || second.Results[1] != (ParsedToxin{"DON", "0", true}) {
		t.Fatalf("multiline row or explicit empty value lost: %+v", second)
	}
	for i, want := range []string{"INVALID_COLUMN_COUNT", "INVALID_COLUMN_COUNT", "INVALID_TEXT", "INVALID_TEXT", "INVALID_TOXIN_VALUE"} {
		if row := res.FailedRows[i]; row.Code != want || row.RowNumber != i+6 {
			t.Errorf("failed row %d: got %+v, want %s at physical line %d", i, row, want, i+6)
		}
	}
	if row := res.FailedRows[1]; row.SampleID != "LAB-WIDE" || row.RawRow["col_8"] != "500" {
		t.Fatalf("extra field unavailable in the failed row: %+v", row)
	}
	if _, err := parseFile("header.csv", strings.NewReader("sample_id,AFB1,\xff\n"), ModeUpdate, DefaultMaxFileBytes); !errors.Is(err, ErrInvalidFileFormat) {
		t.Fatalf("invalid UTF-8 header got %v", err)
	}
}

func TestShortRowWithWideHeader(t *testing.T) {
	t.Parallel()
	header := make([]string, excelize.MaxColumns)
	header[0], header[1], header[2], header[len(header)-1] = "sample_id", "AFB1", "Aflatoxin B1", "DON"
	spec, _, err := buildHeaderSpec(header, nil, ModeUpdate)
	if err != nil {
		t.Fatal(err)
	}
	rec := []string{"LAB-SHORT", "0.00001"}
	_, failure := parseDataRow(2, rec, &spec, ModeUpdate, nil, nil)
	if failure == nil || failure.Code != "INVALID_COLUMN_COUNT" || len(failure.RawRow) != len(header) {
		t.Fatal("short CSV row must fail and keep every header field")
	}
	row, failure := parseDataRow(2, rec, &spec, ModeUpdate, nil, &workbookRow{})
	want := []ParsedToxin{{"AFB1", "0.00001", false}, {"DON", "0", true}}
	if failure != nil || !slices.Equal(row.Results, want) || row.BlankToxinCells != 1 {
		t.Fatalf("short XLSX row: results=%v blanks=%d failure=%v", row.Results, row.BlankToxinCells, failure != nil)
	}
	for _, name := range []string{"Aflatoxin B1", "col_4", "DON"} {
		if val, ok := row.RawRow[name]; !ok || val != "" {
			t.Errorf("missing cell %q: value=%q present=%t", name, val, ok)
		}
	}
}

func TestToxinResultCapacity(t *testing.T) {
	t.Parallel()
	csvText := "sample_id,AFB1,Aflatoxin B1,AFB2,DON\nLAB-1,1,2,,<LOD\n"
	res, err := parseFile("panel.csv", strings.NewReader(csvText), ModeUpdate, DefaultMaxFileBytes)
	if err != nil || len(res.ValidRows) != 1 {
		t.Fatalf("panel: %+v error=%v", res, err)
	}
	if got := cap(res.ValidRows[0].Results); got != 3 {
		t.Fatalf("result capacity = %d, want one slot per distinct toxin (3)", got)
	}
}

func TestCSVColumnLimitAndScanCallback(t *testing.T) {
	t.Parallel()

	delimiters := strings.Repeat(",", excelize.MaxColumns)
	content := "sample_id,AFB1\n\"LAB-1\"\n" + delimiters + "\n"
	if _, err := loadImportFile("wide.csv", strings.NewReader(content), ModeUpdate, DefaultMaxFileBytes); !errors.Is(err, ErrInvalidFileFormat) || !strings.Contains(err.Error(), "line 3") {
		t.Fatalf("oversized CSV row got %v", err)
	}
	file, err := loadImportFile("quoted.csv", strings.NewReader("sample_id,AFB1\nLAB-1,\"note "+delimiters+"\n\"\"quoted\"\"\"\n"), ModeUpdate, DefaultMaxFileBytes)
	if err != nil {
		t.Fatalf("delimiters inside a quoted cell count as extra columns: %v", err)
	}
	callbackErr := errors.New("stop scanning")
	total, err := file.scan(ModeUpdate, func(row ParsedRow, failure *FailedRow) error {
		if row.SampleID != "" || failure == nil || failure.Code != "INVALID_TOXIN_VALUE" || failure.RowNumber != 2 {
			t.Fatalf("unexpected callback row=%+v failure=%+v", row, failure)
		}
		return callbackErr
	})
	if total != 1 || !errors.Is(err, callbackErr) || err.Error() != callbackErr.Error() {
		t.Fatalf("scan got total=%d err=%v; want one row and the original callback error", total, err)
	}
}

func FuzzCSVImportParser(f *testing.F) {
	f.Add("sample_id,sub_type,region,province,AFB1\nLAB-2026-001,Rice,Central,Bangkok,7.5\n", true)
	f.Add(",Sample,Aflatoxin B1 Results\nName,Acq. Date-Time,Final Conc.\nSAM-1,3/13/2026,0.00001\n", false)
	f.Fuzz(func(t *testing.T, content string, createMode bool) {
		mode := ModeUpdate
		if createMode {
			mode = ModeCreate
		}
		res, err := parseFile("fuzz.csv", strings.NewReader(content), mode, 1<<20)
		if err != nil {
			return
		}
		if res.TotalRows != len(res.ValidRows)+len(res.FailedRows) {
			t.Fatalf("row accounting broken: total=%d valid=%d failed=%d", res.TotalRows, len(res.ValidRows), len(res.FailedRows))
		}
		if res.FileSHA256 != sha256.Sum256([]byte(content)) {
			t.Fatal("FileSHA256 mismatch")
		}
		seenSID := make(map[string]struct{}, len(res.ValidRows))
		for _, r := range res.ValidRows {
			if r.SampleID == "" || utf8.RuneCountInString(r.SampleID) > 64 || strings.HasPrefix(strings.ToUpper(r.SampleID), "TEST-") {
				t.Fatalf("invariant violation: invalid sample_id in ValidRows: %q", r.SampleID)
			}
			if _, dup := seenSID[r.SampleID]; dup {
				t.Fatalf("invariant violation: duplicate sample_id %q in ValidRows", r.SampleID)
			}
			seenSID[r.SampleID] = struct{}{}
			if mode == ModeCreate && (r.SubType == "" || utf8.RuneCountInString(r.SubType) > 100 || r.Region == "" || utf8.RuneCountInString(r.Region) > 100 || r.Province == "" || utf8.RuneCountInString(r.Province) > 100 || utf8.RuneCountInString(r.District) > 100) {
				t.Fatalf("invariant violation: create field bounds violated: %+v", r)
			}
			seenTox := make(map[string]struct{}, len(r.Results))
			for _, tx := range r.Results {
				if _, dup := seenTox[tx.Code]; dup {
					t.Fatalf("invariant violation: duplicate toxin %q in row %q", tx.Code, r.SampleID)
				}
				seenTox[tx.Code] = struct{}{}
				if tx.IsBelowLOD && tx.Value != "0" {
					t.Fatalf("invariant violation: below_lod toxin has non-zero value %q", tx.Value)
				}
				if !decimalPattern.MatchString(tx.Value) {
					t.Fatalf("invariant violation: non-canonical toxin value %q", tx.Value)
				}
			}
		}
		for _, fr := range res.FailedRows {
			if fr.Code == "" || fr.ImportError == "" || fr.RowNumber < 2 {
				t.Fatalf("invariant violation: malformed FailedRow %+v", fr)
			}
		}
	})
}

// parseResult holds file integrity metadata plus separated valid and failed rows.
type parseResult struct {
	FileSHA256 [32]byte
	TotalRows  int
	ValidRows  []ParsedRow
	FailedRows []FailedRow
}

// parseFile collects the validated rows and file digest for callers that need all rows.
func parseFile(filename string, r io.Reader, mode Mode, maxBytes int64) (parseResult, error) {
	file, err := loadImportFile(filename, r, mode, maxBytes)
	if err != nil {
		return parseResult{}, err
	}
	res := parseResult{
		FileSHA256: file.sha256,
		ValidRows:  make([]ParsedRow, 0),
		FailedRows: make([]FailedRow, 0),
	}
	res.TotalRows, err = file.scan(mode, func(row ParsedRow, failure *FailedRow) error {
		if failure != nil {
			res.FailedRows = append(res.FailedRows, *failure)
		} else {
			res.ValidRows = append(res.ValidRows, row)
		}
		return nil
	})
	if err != nil {
		return parseResult{}, err
	}
	return res, nil
}

// An exported CSV quotes formula-like text; reading it back must give the stored text again.
func TestCSVImportRemovesTheExportQuote(t *testing.T) {
	t.Parallel()
	const csv = "sample_id,sub_type,region,province,collected_by,additional_info,AFB1\n" +
		"'-LAB-1,Rice,Central,Bangkok,'rice farmer,'=1+1,1\n"
	res, err := parseFile("export.csv", strings.NewReader(csv), ModeCreate, DefaultMaxFileBytes)
	if err != nil || len(res.ValidRows) != 1 {
		t.Fatalf("parse: %+v err=%v", res, err)
	}
	row := res.ValidRows[0]
	if row.SampleID != "-LAB-1" || row.CollectedBy == nil || *row.CollectedBy != "'rice farmer" || row.AdditionalInfo == nil || *row.AdditionalInfo != "=1+1" {
		t.Fatalf("row = %+v", row)
	}
}

// A CSV opened in a spreadsheet and saved as XLSX still carries the export quote, now as ordinary cell text.
func TestXLSXImportRemovesTheExportQuote(t *testing.T) {
	t.Parallel()
	xf := excelize.NewFile()
	defer func() { _ = xf.Close() }()
	for cell, row := range map[string][]any{
		"A1": {"sample_id", "sub_type", "region", "province", "collected_by", "additional_info", "AFB1"},
		"A2": {"'-LAB-1", "Rice", "Central", "Bangkok", "'rice farmer", "'=1+1", 1},
	} {
		if err := xf.SetSheetRow("Sheet1", cell, &row); err != nil {
			t.Fatalf("set row %s: %v", cell, err)
		}
	}
	file, err := xf.WriteToBuffer()
	if err != nil {
		t.Fatalf("write workbook: %v", err)
	}
	res, err := parseFile("export.xlsx", file, ModeCreate, DefaultMaxFileBytes)
	if err != nil || len(res.ValidRows) != 1 {
		t.Fatalf("parse: %+v err=%v", res, err)
	}
	row := res.ValidRows[0]
	if row.SampleID != "-LAB-1" || row.CollectedBy == nil || *row.CollectedBy != "'rice farmer" || row.AdditionalInfo == nil || *row.AdditionalInfo != "=1+1" {
		t.Fatalf("row = %+v", row)
	}
}

func TestEmptyRowsSkippedAtEveryHeaderPosition(t *testing.T) {
	t.Parallel()

	const (
		oneHeaderUpdate = "sample_id,AFB1\n"
		oneDataUpdate   = "LAB-2026-001,7.5\n"
		oneFailUpdate   = ",7.5\n"
		twoHeaderUpdate = ",Sample,Aflatoxin B1 Results,Aflatoxin B1 Results\nName,Acq. Date-Time,RT,Final Conc.\n"
		twoTopUpdate    = ",Sample,Aflatoxin B1 Results,Aflatoxin B1 Results\n"
		twoSubUpdate    = "Name,Acq. Date-Time,RT,Final Conc.\n"
		twoDataUpdate   = "LAB-2026-001,3/13/2026 11:46,9.99,7.5\n"
		twoFailUpdate   = ",3/13/2026 11:50,1,4\n"
		oneHeaderCreate = "sample_id,sub_type,region,province,AFB1\n"
		oneDataCreate   = "LAB-2026-001,Rice,Central,Bangkok,7.5\n"
		oneFailCreate   = ",Rice,Central,Bangkok,7.5\n"
		twoTopCreate    = "Sample,,,,Aflatoxin B1 Results\n"
		twoSubCreate    = "Name,sub_type,region,province,Final Conc.\n"
		twoDataCreate   = "LAB-2026-001,Rice,Central,Bangkok,7.5\n"
		emptyUpdate     = ",,\n"
		emptyUpdate2    = ",,,,\n"
		emptyCreate     = ",,,,\n"
		emptyCreate2    = ",,,,,\n"
	)

	tests := []struct {
		name       string
		csv        string
		mode       Mode
		wantErr    string
		wantTotal  int
		wantSample string
		wantValue  string
		wantRow    int
		wantFail   int
	}{
		{name: "one header empty above", csv: emptyUpdate + oneHeaderUpdate + oneDataUpdate, mode: ModeUpdate, wantTotal: 1, wantSample: "LAB-2026-001", wantValue: "7.5", wantRow: 3},
		{name: "one header empty below", csv: oneHeaderUpdate + emptyUpdate + oneDataUpdate, mode: ModeUpdate, wantTotal: 1, wantSample: "LAB-2026-001", wantValue: "7.5", wantRow: 3},
		{name: "one header empty above and below", csv: emptyUpdate + oneHeaderUpdate + emptyUpdate + oneDataUpdate, mode: ModeUpdate, wantTotal: 1, wantSample: "LAB-2026-001", wantValue: "7.5", wantRow: 4},
		{name: "one header two empty above", csv: emptyUpdate + emptyUpdate + oneHeaderUpdate + oneDataUpdate, mode: ModeUpdate, wantTotal: 1, wantSample: "LAB-2026-001", wantValue: "7.5", wantRow: 4},
		{name: "one header two empty below", csv: oneHeaderUpdate + emptyUpdate + emptyUpdate + oneDataUpdate, mode: ModeUpdate, wantTotal: 1, wantSample: "LAB-2026-001", wantValue: "7.5", wantRow: 4},
		{name: "one header failed row below empty", csv: oneHeaderUpdate + oneDataUpdate + emptyUpdate + oneFailUpdate, mode: ModeUpdate, wantTotal: 2, wantSample: "LAB-2026-001", wantValue: "7.5", wantRow: 2, wantFail: 4},
		{name: "two header empty above", csv: emptyUpdate2 + twoHeaderUpdate + twoDataUpdate, mode: ModeUpdate, wantTotal: 1, wantSample: "LAB-2026-001", wantValue: "7.5", wantRow: 4},
		{name: "two header empty between", csv: twoTopUpdate + emptyUpdate2 + twoSubUpdate + twoDataUpdate, mode: ModeUpdate, wantTotal: 1, wantSample: "LAB-2026-001", wantValue: "7.5", wantRow: 4},
		{name: "two header empty above and between", csv: emptyUpdate2 + twoTopUpdate + emptyUpdate2 + twoSubUpdate + twoDataUpdate, mode: ModeUpdate, wantTotal: 1, wantSample: "LAB-2026-001", wantValue: "7.5", wantRow: 5},
		{name: "two header two empty between", csv: twoTopUpdate + emptyUpdate2 + emptyUpdate2 + twoSubUpdate + twoDataUpdate, mode: ModeUpdate, wantTotal: 1, wantSample: "LAB-2026-001", wantValue: "7.5", wantRow: 5},
		{name: "two header empty below", csv: twoHeaderUpdate + emptyUpdate2 + twoDataUpdate, mode: ModeUpdate, wantTotal: 1, wantSample: "LAB-2026-001", wantValue: "7.5", wantRow: 4},
		{name: "two header failed row below empty", csv: twoHeaderUpdate + twoDataUpdate + emptyUpdate2 + twoFailUpdate, mode: ModeUpdate, wantTotal: 2, wantSample: "LAB-2026-001", wantValue: "7.5", wantRow: 3, wantFail: 5},
		{name: "create one header empty above", csv: emptyCreate + oneHeaderCreate + oneDataCreate, mode: ModeCreate, wantTotal: 1, wantSample: "LAB-2026-001", wantValue: "7.5", wantRow: 3},
		{name: "create one header empty below", csv: oneHeaderCreate + emptyCreate + oneDataCreate, mode: ModeCreate, wantTotal: 1, wantSample: "LAB-2026-001", wantValue: "7.5", wantRow: 3},
		{name: "create one header failed row below empty", csv: oneHeaderCreate + oneDataCreate + emptyCreate + oneFailCreate, mode: ModeCreate, wantTotal: 2, wantSample: "LAB-2026-001", wantValue: "7.5", wantRow: 2, wantFail: 4},
		{name: "create two header empty between", csv: twoTopCreate + emptyCreate2 + twoSubCreate + twoDataCreate, mode: ModeCreate, wantTotal: 1, wantSample: "LAB-2026-001", wantValue: "7.5", wantRow: 4},
		{name: "create two header empty above and between", csv: emptyCreate2 + twoTopCreate + emptyCreate2 + twoSubCreate + twoDataCreate, mode: ModeCreate, wantTotal: 1, wantSample: "LAB-2026-001", wantValue: "7.5", wantRow: 5},
		{name: "no-break and em spaces are empty", csv: "\u00a0,\u2003,\n" + oneHeaderUpdate + "\u2003,\u00a0\n" + oneDataUpdate, mode: ModeUpdate, wantTotal: 1, wantSample: "LAB-2026-001", wantValue: "7.5", wantRow: 4},
		{name: "zero-width space is a value", csv: "\u200b,,\n" + oneHeaderUpdate + oneDataUpdate, mode: ModeUpdate, wantErr: "sample_id column is required"},
		{name: "only empty rows", csv: emptyUpdate + emptyUpdate, mode: ModeUpdate, wantErr: "missing header row"},
		{name: "only empty rows create", csv: emptyCreate + emptyCreate, mode: ModeCreate, wantErr: "missing header row"},
	}

	for _, tc := range tests {
		for _, ext := range []string{".csv", ".xlsx"} {
			t.Run(tc.name+ext, func(t *testing.T) {
				t.Parallel()
				data := io.Reader(strings.NewReader(tc.csv))
				if ext == ".xlsx" {
					data = unnamedColumnsWorkbook(t, tc.csv)
				}
				res, err := parseFile("empty-rows"+ext, data, tc.mode, DefaultMaxFileBytes)
				if tc.wantErr != "" {
					if !errors.Is(err, ErrInvalidFileFormat) || !strings.Contains(err.Error(), tc.wantErr) {
						t.Fatalf("error = %v, want %s", err, tc.wantErr)
					}
					return
				}
				if err != nil {
					t.Fatalf("parseFile: %v", err)
				}
				if res.TotalRows != tc.wantTotal {
					t.Fatalf("total_rows = %d, want %d", res.TotalRows, tc.wantTotal)
				}
				if len(res.ValidRows) != 1 {
					t.Fatalf("valid rows = %+v failed = %+v, want one valid row", res.ValidRows, res.FailedRows)
				}
				row := res.ValidRows[0]
				if row.SampleID != tc.wantSample || row.RowNumber != tc.wantRow || len(row.Results) != 1 || row.Results[0] != (ParsedToxin{"AFB1", tc.wantValue, false}) {
					t.Fatalf("row = %+v, want sample %s value %s at row %d", row, tc.wantSample, tc.wantValue, tc.wantRow)
				}
				if tc.wantFail == 0 {
					if len(res.FailedRows) != 0 {
						t.Fatalf("unexpected failed rows: %+v", res.FailedRows)
					}
					return
				}
				if len(res.FailedRows) != 1 || res.FailedRows[0].RowNumber != tc.wantFail || res.FailedRows[0].Code != "MISSING_REQUIRED_FIELD" {
					t.Fatalf("failed rows = %+v, want MISSING_REQUIRED_FIELD at row %d", res.FailedRows, tc.wantFail)
				}
			})
		}
	}
}

// Old SampleList export: 15 columns in this order. CSV quotes every data cell; a missing
// region, province, district, sub-type or collection date is null or undefined; a missing
// purpose, sample type, recorder, note or received date is '-'; Last Updated By is empty
// when nobody changed the row. XLSX uses the same words, except a missing date or district
// is an empty cell.
var legacyExportHeader = []string{
	"Sample ID", "Region", "Province", "District", "Food / Feed", "Sub-type", "Collection Date",
	"Received At", "Status", "Risk Level", "Purpose", "Sample Type", "Recorded By", "Additional Info", "Last Updated By",
}

func legacyExportRows(xlsx bool) [][]string {
	missingDate, missingDistrict := "null", "undefined"
	if xlsx {
		missingDate, missingDistrict = "", ""
	}
	return [][]string{
		{"LEG-FULL", "Central", "Bangkok", "Chatuchak", "Food", "Rice", "2026-05-12", "2026-05-12T08:15:00.000Z", "completed", "Low", "research", "field", "Ann", "note", "Bee"},
		{"LEG-NOREG", "null", "Chiang Mai", "Mueang", "Feed", "Maize", "2026-05-13", "2026-05-13T09:00:00.000Z", "pending", "High", "customer", "market", "Bob", "หมายเหตุ", ""},
		{"LEG-NODIST", "Northern", "Chiang Mai", missingDistrict, "Food", "Rice", "2026-05-14", "2026-05-14T10:00:00.000Z", "pending", "Low", "research", "field", "Ann", "note", ""},
		{"LEG-NODATE", "undefined", "Bangkok", "Chatuchak", "Food", "Rice", missingDate, "-", "pending", "Low", "-", "-", "-", "-", ""},
		{"LEG-NOPURP", "Central", "Bangkok", "Chatuchak", "Food", "Rice", "2026-05-15", "2026-05-15T11:00:00.000Z", "completed", "Low", "-", "storage", "Ann", "note", "Bee"},
		{"LEG-NOTYPE", "Central", "Bangkok", "Chatuchak", "Feed", "Maize", "2026-05-16", "2026-05-16T12:00:00.000Z", "completed", "High", "customer", "-", "Bob", "note", ""},
		{"LEG-NONOTE", "Central", "Bangkok", "Chatuchak", "Food", "Rice", "2026-05-17", "2026-05-17T13:00:00.000Z", "pending", "Low", "research", "export", "Ann", "-", ""},
	}
}

func quotedLegacyCSV(rows [][]string) string {
	var b strings.Builder
	b.WriteString(strings.Join(legacyExportHeader, ","))
	b.WriteByte('\n')
	for _, row := range rows {
		for i, cell := range row {
			if i > 0 {
				b.WriteByte(',')
			}
			b.WriteByte('"')
			b.WriteString(strings.ReplaceAll(cell, `"`, `""`))
			b.WriteByte('"')
		}
		b.WriteByte('\n')
	}
	return b.String()
}

func legacyExportWorkbook(t *testing.T, rows [][]string) *bytes.Buffer {
	t.Helper()
	book := excelize.NewFile()
	defer func() { _ = book.Close() }()
	if err := book.SetSheetRow("Sheet1", "A1", &legacyExportHeader); err != nil {
		t.Fatal(err)
	}
	for i, row := range rows {
		cell, err := excelize.CoordinatesToCellName(1, i+2)
		if err != nil {
			t.Fatal(err)
		}
		if err := book.SetSheetRow("Sheet1", cell, &row); err != nil {
			t.Fatal(err)
		}
	}
	buf, err := book.WriteToBuffer()
	if err != nil {
		t.Fatal(err)
	}
	return buf
}

func TestLegacyLabExportImportsWithoutEdits(t *testing.T) {
	t.Parallel()
	wantCreateIgnored := []string{"Received At", "Status", "Risk Level", "Recorded By", "Last Updated By"}
	wantUpdateIgnored := []string{
		"Region", "Province", "District", "Food / Feed", "Sub-type", "Collection Date",
		"Received At", "Status", "Risk Level", "Purpose", "Sample Type", "Recorded By", "Additional Info", "Last Updated By",
	}
	for _, ext := range []string{".csv", ".xlsx"} {
		t.Run(ext, func(t *testing.T) {
			t.Parallel()
			xlsx := ext == ".xlsx"
			rows := legacyExportRows(xlsx)
			open := func() io.Reader {
				if xlsx {
					return legacyExportWorkbook(t, rows)
				}
				return strings.NewReader(quotedLegacyCSV(rows))
			}
			file, err := loadImportFile("legacy-export"+ext, open(), ModeCreate, DefaultMaxFileBytes)
			if err != nil {
				t.Fatalf("loadImportFile: %v", err)
			}
			var valid []ParsedRow
			var failed []FailedRow
			total, ignored, err := file.scanWithHeader(ModeCreate, func(row ParsedRow, failure *FailedRow) error {
				if failure != nil {
					failed = append(failed, *failure)
				} else {
					valid = append(valid, row)
				}
				return nil
			})
			if err != nil || total != 7 || len(valid) != 7 || len(failed) != 0 {
				t.Fatalf("preview total=%d valid=%d failed=%+v err=%v", total, len(valid), failed, err)
			}
			if !slices.Equal(ignored, wantCreateIgnored) {
				t.Fatalf("ignored columns = %v, want %v", ignored, wantCreateIgnored)
			}
			full := valid[0]
			if full.SampleID != "LEG-FULL" || full.FoodFeedType == nil || *full.FoodFeedType != "food" ||
				full.SubType != "Rice" || full.Region != "Central" || full.Province != "Bangkok" || full.District != "Chatuchak" ||
				full.CollectionDate == nil || full.CollectionDate.Format("2006-01-02") != "2026-05-12" ||
				full.Purpose == nil || *full.Purpose != "research" || full.SampleType == nil || *full.SampleType != "field" ||
				full.AdditionalInfo == nil || *full.AdditionalInfo != "note" {
				t.Fatalf("legacy full row = %+v", full)
			}
			noRegion := valid[1]
			if noRegion.SampleID != "LEG-NOREG" || noRegion.Region != "Northern" || noRegion.Province != "Chiang Mai" ||
				noRegion.FoodFeedType == nil || *noRegion.FoodFeedType != "feed" ||
				noRegion.AdditionalInfo == nil || *noRegion.AdditionalInfo != "หมายเหตุ" {
				t.Fatalf("legacy missing region = %+v", noRegion)
			}
			if valid[2].District != "" || valid[3].CollectionDate != nil || valid[3].Region != "Central" ||
				valid[3].Purpose != nil || valid[3].SampleType != nil || valid[3].AdditionalInfo != nil ||
				valid[4].Purpose != nil || valid[5].SampleType != nil || valid[6].AdditionalInfo != nil {
				t.Fatalf("legacy optional blanks: dist=%q date=%v region=%q purpose=%v type=%v note=%v / %v / %v / %v",
					valid[2].District, valid[3].CollectionDate, valid[3].Region, valid[3].Purpose, valid[3].SampleType,
					valid[3].AdditionalInfo, valid[4].Purpose, valid[5].SampleType, valid[6].AdditionalInfo)
			}

			commit, err := parseFile("legacy-export"+ext, open(), ModeCreate, DefaultMaxFileBytes)
			if err != nil || len(commit.ValidRows) != 7 || commit.ValidRows[1].Region != "Northern" || commit.ValidRows[2].District != "" {
				t.Fatalf("import = %+v err=%v", commit, err)
			}

			upd, err := loadImportFile("legacy-export"+ext, open(), ModeUpdate, DefaultMaxFileBytes)
			if err != nil {
				t.Fatalf("update load: %v", err)
			}
			var updFailed []FailedRow
			updTotal, updIgnored, err := upd.scanWithHeader(ModeUpdate, func(_ ParsedRow, failure *FailedRow) error {
				if failure != nil {
					updFailed = append(updFailed, *failure)
				}
				return nil
			})
			if err != nil || updTotal != 7 || len(updFailed) != 7 || updFailed[0].Code != "NO_UPDATABLE_FIELDS" {
				t.Fatalf("update preview total=%d failed=%+v err=%v", updTotal, updFailed, err)
			}
			if !slices.Equal(updIgnored, wantUpdateIgnored) {
				t.Fatalf("update ignored = %v, want %v", updIgnored, wantUpdateIgnored)
			}
			updCommit, err := parseFile("legacy-export"+ext, open(), ModeUpdate, DefaultMaxFileBytes)
			if err != nil || len(updCommit.FailedRows) != 7 || updCommit.FailedRows[0].Code != "NO_UPDATABLE_FIELDS" {
				t.Fatalf("update import = %+v err=%v", updCommit, err)
			}
		})
	}
}

func TestCreateWithoutRegionColumnUsesProvinceRegion(t *testing.T) {
	t.Parallel()
	const csv = "sample_id,sub_type,province\nLAB-NR,Rice,เชียงใหม่\n"
	res, err := parseFile("no-region.csv", strings.NewReader(csv), ModeCreate, DefaultMaxFileBytes)
	if err != nil || len(res.ValidRows) != 1 || res.ValidRows[0].Region != "Northern" || res.ValidRows[0].Province != "Chiang Mai" {
		t.Fatalf("missing region column: %+v err=%v", res, err)
	}
	xlsx := unnamedColumnsWorkbook(t, csv)
	xres, err := parseFile("no-region.xlsx", xlsx, ModeCreate, DefaultMaxFileBytes)
	if err != nil || len(xres.ValidRows) != 1 || xres.ValidRows[0].Region != "Northern" {
		t.Fatalf("missing region column xlsx: %+v err=%v", xres, err)
	}
}

func TestOptionalDashAndNullAreEmpty(t *testing.T) {
	t.Parallel()
	header := "sample_id,sub_type,region,province,collection_date,purpose,sample_type,processing_type,collected_by,additional_info,food_feed_type,district,screening_result,AFB1\n"
	ok := "LAB-OK,Rice, NULL ,Bangkok, - ,NULL,null, Null , - , undefined , UNDEFINED , - ,positive,1\n"
	res, err := parseFile("optional.csv", strings.NewReader(header+ok), ModeCreate, DefaultMaxFileBytes)
	if err != nil || len(res.ValidRows) != 1 {
		t.Fatalf("optional markers: %+v err=%v", res, err)
	}
	row := res.ValidRows[0]
	if row.SubType != "Rice" || row.Region != "Central" || row.Province != "Bangkok" || row.District != "" ||
		row.CollectionDate != nil || row.Purpose != nil || row.SampleType != nil || row.ProcessingType != nil ||
		row.CollectedBy != nil || row.AdditionalInfo != nil || row.FoodFeedType != nil ||
		row.ScreeningResult == nil || *row.ScreeningResult != "positive" {
		t.Fatalf("sample-detail markers stored %+v", row)
	}

	for _, tc := range []struct {
		name, row, code string
	}{
		{"required province dash", "LAB-P,Rice,Central,-,2026-05-12,research,field,raw,Ann,note,food,Muang,positive,1\n", "MISSING_REQUIRED_FIELD"},
		{"required province null", "LAB-PN,Rice,Central,null,2026-05-12,research,field,raw,Ann,note,food,Muang,positive,1\n", "MISSING_REQUIRED_FIELD"},
		{"required sub_type dash", "LAB-S,-,Central,Bangkok,2026-05-12,research,field,raw,Ann,note,food,Muang,positive,1\n", "MISSING_REQUIRED_FIELD"},
		{"required sub_type undefined", "LAB-SU,undefined,Central,Bangkok,2026-05-12,research,field,raw,Ann,note,food,Muang,positive,1\n", "MISSING_REQUIRED_FIELD"},
		{"required sub_type empty stays required", "LAB-SE,,Central,Bangkok,2026-05-12,research,field,raw,Ann,note,food,Muang,positive,1\n", "MISSING_REQUIRED_FIELD"},
		{"toxin dash stays unread", "LAB-T,Rice,Central,Bangkok,2026-05-12,research,field,raw,Ann,note,food,Muang,positive,-\n", "INVALID_TOXIN_VALUE"},
		{"toxin null stays unread", "LAB-N,Rice,Central,Bangkok,2026-05-12,research,field,raw,Ann,note,food,Muang,positive,null\n", "INVALID_TOXIN_VALUE"},
		{"toxin undefined stays unread", "LAB-TU,Rice,Central,Bangkok,2026-05-12,research,field,raw,Ann,note,food,Muang,positive,undefined\n", "INVALID_TOXIN_VALUE"},
		{"screening dash stays strict", "LAB-SCR,Rice,Central,Bangkok,2026-05-12,research,field,raw,Ann,note,food,Muang,-,1\n", "INVALID_ENUM"},
		{"region mismatch stays", "LAB-RM,Rice,Southern,Chiang Mai,2026-05-12,research,field,raw,Ann,note,food,Muang,positive,1\n", "REGION_MISMATCH"},
	} {
		got, err := parseFile(tc.name+".csv", strings.NewReader(header+tc.row), ModeCreate, DefaultMaxFileBytes)
		if err != nil || len(got.FailedRows) != 1 || got.FailedRows[0].Code != tc.code {
			t.Errorf("%s: %+v err=%v, want %s", tc.name, got, err, tc.code)
		}
	}

	xlsx := unnamedColumnsWorkbook(t, header+ok)
	xres, err := parseFile("optional.xlsx", xlsx, ModeCreate, DefaultMaxFileBytes)
	if err != nil || len(xres.ValidRows) != 1 || xres.ValidRows[0].Purpose != nil || xres.ValidRows[0].CollectionDate != nil ||
		xres.ValidRows[0].District != "" || xres.ValidRows[0].Region != "Central" {
		t.Fatalf("optional markers xlsx: %+v err=%v", xres, err)
	}

	upd, err := parseFile("optional-upd.csv", strings.NewReader("sample_id,screening_result,AFB1\nLAB-U,-,1\n"), ModeUpdate, DefaultMaxFileBytes)
	if err != nil || len(upd.FailedRows) != 1 || upd.FailedRows[0].Code != "INVALID_ENUM" {
		t.Fatalf("update screening dash: %+v err=%v", upd, err)
	}
}

func TestFoodFeedHeaderAliasesAndIgnoredColumns(t *testing.T) {
	t.Parallel()
	file, err := loadImportFile("food.csv", strings.NewReader(
		"sample_id,Food / Feed,Food / Feed,sub_type,province,ชนิดสินค้า,unknown_col\n"+
			"LAB-FF,feed,food,Rice,Bangkok,ข้าว,x\n"), ModeCreate, DefaultMaxFileBytes)
	if err != nil {
		t.Fatal(err)
	}
	var row ParsedRow
	_, ignored, err := file.scanWithHeader(ModeCreate, func(parsed ParsedRow, failure *FailedRow) error {
		if failure != nil {
			t.Fatalf("row failed: %+v", failure)
		}
		row = parsed
		return nil
	})
	if err != nil || row.FoodFeedType == nil || *row.FoodFeedType != "feed" || row.Region != "Central" {
		t.Fatalf("Food / Feed row = %+v ignored=%v err=%v", row, ignored, err)
	}
	if !slices.Equal(ignored, []string{"Food / Feed", "ชนิดสินค้า", "unknown_col"}) {
		t.Fatalf("ignored = %v", ignored)
	}

	twoRow := "Sample,,,,,,AFB1 Results\n" +
		"Name,Food / Feed,sub_type,province,collection_date,purpose,Final Conc.\n" +
		"LAB-2R,Food,Rice,Bangkok,-,-,7.5\n"
	two, err := parseFile("two.csv", strings.NewReader(twoRow), ModeCreate, DefaultMaxFileBytes)
	if err != nil || len(two.ValidRows) != 1 || two.ValidRows[0].FoodFeedType == nil || *two.ValidRows[0].FoodFeedType != "food" ||
		two.ValidRows[0].CollectionDate != nil || two.ValidRows[0].Purpose != nil {
		t.Fatalf("two-row Food / Feed: %+v err=%v", two, err)
	}

	upd, err := loadImportFile("upd.csv", strings.NewReader("sample_id,Food / Feed,AFB1\nLAB-U,food,2\n"), ModeUpdate, DefaultMaxFileBytes)
	if err != nil {
		t.Fatal(err)
	}
	_, updIgnored, err := upd.scanWithHeader(ModeUpdate, func(parsed ParsedRow, failure *FailedRow) error {
		if failure != nil || parsed.FoodFeedType != nil {
			t.Fatalf("update must ignore Food / Feed: %+v %+v", parsed, failure)
		}
		return nil
	})
	if err != nil || !slices.Equal(updIgnored, []string{"Food / Feed"}) {
		t.Fatalf("update ignored = %v err=%v", updIgnored, err)
	}
}

func TestCurrentExportRoundTripKeepsSampleDetails(t *testing.T) {
	t.Parallel()
	const csv = "sample_id,food_feed_type,sub_type,region,province,district,collection_date,purpose,sample_type,processing_type,collected_by,additional_info,screening_result,status,recorded_by,received_at,AFB1\n" +
		"LAB-RT,food,Rice,Central,Bangkok,Chatuchak,2026-05-12,research,field,raw,Ann,note,positive,completed,Ann,2026-05-12T00:00:00Z,7.5\n"
	res, err := parseFile("export.csv", strings.NewReader(csv), ModeCreate, DefaultMaxFileBytes)
	if err != nil || len(res.ValidRows) != 1 {
		t.Fatalf("export csv: %+v err=%v", res, err)
	}
	row := res.ValidRows[0]
	if row.SampleID != "LAB-RT" || row.FoodFeedType == nil || *row.FoodFeedType != "food" || row.SubType != "Rice" ||
		row.Region != "Central" || row.Province != "Bangkok" || row.District != "Chatuchak" ||
		row.CollectionDate == nil || row.CollectionDate.Format("2006-01-02") != "2026-05-12" ||
		row.Purpose == nil || *row.Purpose != "research" || row.SampleType == nil || *row.SampleType != "field" ||
		row.ProcessingType == nil || *row.ProcessingType != "raw" || row.CollectedBy == nil || *row.CollectedBy != "Ann" ||
		row.AdditionalInfo == nil || *row.AdditionalInfo != "note" || row.ScreeningResult == nil || *row.ScreeningResult != "positive" ||
		len(row.Results) != 1 || row.Results[0] != (ParsedToxin{"AFB1", "7.5", false}) {
		t.Fatalf("round trip row = %+v", row)
	}
	xlsx := unnamedColumnsWorkbook(t, csv)
	xres, err := parseFile("export.xlsx", xlsx, ModeCreate, DefaultMaxFileBytes)
	if err != nil || len(xres.ValidRows) != 1 || xres.ValidRows[0].Region != "Central" || xres.ValidRows[0].Results[0].Value != "7.5" {
		t.Fatalf("export xlsx: %+v err=%v", xres, err)
	}
}

func TestLongRegionStillRejected(t *testing.T) {
	t.Parallel()
	csv := "sample_id,sub_type,region,province\nLAB-LR,Rice," + strings.Repeat("ก", 101) + ",Bangkok\n"
	res, err := parseFile("long-region.csv", strings.NewReader(csv), ModeCreate, DefaultMaxFileBytes)
	if err != nil || len(res.FailedRows) != 1 || res.FailedRows[0].Code != "VALIDATION_ERROR" || res.FailedRows[0].ImportError != "region exceeds 100 characters" {
		t.Fatalf("long region: %+v err=%v", res, err)
	}
}

func TestFailedRowCarriesFieldValueAndExpected(t *testing.T) {
	t.Parallel()
	csv := "sample_id,sub_type,region,province,collection_date,purpose,AFB1\n" +
		",Rice,Central,Bangkok,2023-05-04,research,1\n" +
		"LAB-DATE,Rice,Central,Bangkok,31/12/2023,research,1\n" +
		"LAB-ENUM,Rice,Central,Bangkok,2023-05-04,unknown,1\n" +
		"LAB-TOX,Rice,Central,Bangkok,2023-05-04,research,N/A\n" +
		"LAB-REG,Rice,Southern,Chiang Mai,2023-05-04,research,1\n" +
		"LAB-PROV,Rice,Central,Atlantis,2023-05-04,research,1\n" +
		"LAB-DUP,Rice,Central,Bangkok,2023-05-04,research,1\n" +
		"LAB-DUP,Rice,Central,Bangkok,2023-05-04,research,1\n" +
		"LAB-LONG," + strings.Repeat("x", 101) + ",Central,Bangkok,2023-05-04,research,1\n" +
		"TEST-1,Rice,Central,Bangkok,2023-05-04,research,1\n"
	res, err := parseFile("details.csv", strings.NewReader(csv), ModeCreate, DefaultMaxFileBytes)
	if err != nil {
		t.Fatalf("parseFile: %v", err)
	}
	want := []struct {
		code, field, value string
		expected           []string
	}{
		{"MISSING_REQUIRED_FIELD", "sample_id", "", nil},
		{"INVALID_DATE", "collection_date", "31/12/2023", []string{"2023-05-04"}},
		{"INVALID_ENUM", "purpose", "unknown", []string{"research", "customer"}},
		{"INVALID_TOXIN_VALUE", "AFB1", "N/A", []string{"number", "<LOD", "ND"}},
		{"REGION_MISMATCH", "region", "Southern", []string{"Northern"}},
		{"INVALID_ENUM", "province", "Atlantis", nil},
		{"DUPLICATE_IN_FILE", "sample_id", "LAB-DUP", []string{"8"}},
		{"VALIDATION_ERROR", "sub_type", strings.Repeat("x", 101), []string{"100"}},
		{"RESERVED_SAMPLE_ID", "sample_id", "TEST-1", nil},
	}
	if len(res.FailedRows) != len(want) {
		t.Fatalf("failed rows = %d, want %d: %+v", len(res.FailedRows), len(want), res.FailedRows)
	}
	for i, row := range res.FailedRows {
		got := want[i]
		if row.Code != got.code || row.Field != got.field || row.Value != got.value || !slices.Equal(row.Expected, got.expected) {
			t.Errorf("row %d = %+v, want code=%s field=%s value=%q expected=%v", i, row, got.code, got.field, got.value, got.expected)
		}
		if row.ImportError == "" {
			t.Errorf("row %d lost import_error", i)
		}
	}

	short, err := parseFile("short.csv", strings.NewReader("sample_id,AFB1\nLAB-1\n"), ModeUpdate, DefaultMaxFileBytes)
	if err != nil || len(short.FailedRows) != 1 || short.FailedRows[0].Code != "INVALID_COLUMN_COUNT" ||
		short.FailedRows[0].Value != "1" || !slices.Equal(short.FailedRows[0].Expected, []string{"2"}) {
		t.Fatalf("column count details: %+v err=%v", short, err)
	}
	text, err := parseFile("text.csv", strings.NewReader("sample_id,AFB1\nLAB-\xff,1\n"), ModeUpdate, DefaultMaxFileBytes)
	if err != nil || len(text.FailedRows) != 1 || text.FailedRows[0].Code != "INVALID_TEXT" || text.FailedRows[0].Field != "sample_id" ||
		!strings.HasPrefix(text.FailedRows[0].ImportError, "column 1 ") {
		t.Fatalf("invalid text details: %+v err=%v", text, err)
	}
	none, err := parseFile("none.csv", strings.NewReader("sample_id,notes\nLAB-1,hello\n"), ModeUpdate, DefaultMaxFileBytes)
	if err != nil || len(none.FailedRows) != 1 || none.FailedRows[0].Code != "NO_UPDATABLE_FIELDS" {
		t.Fatalf("no updatable fields: %+v err=%v", none, err)
	}
}

func TestMissingColumnsNameOnlyThoseThatLack(t *testing.T) {
	t.Parallel()
	cases := []struct {
		name, file, csv string
		mode            Mode
		want            []string
	}{
		{"create lacks both", "missing.csv", "sample_id,region\nLAB-1,Central\n", ModeCreate, []string{"sub_type", "province"}},
		{"create lacks province", "noprov.csv", "sample_id,sub_type,region\nLAB-1,Rice,Central\n", ModeCreate, []string{"province"}},
		{"create lacks sub_type", "nosub.csv", "sample_id,province\nLAB-1,Bangkok\n", ModeCreate, []string{"sub_type"}},
		{"update lacks sample_id", "nosid.csv", "foo,bar\n1,2\n", ModeUpdate, []string{"sample_id"}},
		{"thai headers are not the required names", "thai.csv", "รหัส,ชนิด,จังหวัด\nLAB-1,Rice,Bangkok\n", ModeCreate, []string{"sample_id", "sub_type", "province"}},
		{"repeated extra columns do not fill a missing one", "repeat.csv", "sample_id,sample_id,notes\nLAB-1,LAB-1,x\n", ModeCreate, []string{"sub_type", "province"}},
		{"unknown columns do not fill a missing one", "unknown.csv", "sample_id,commodityx,จังหวัดx\nLAB-1,Rice,Bangkok\n", ModeCreate, []string{"sub_type", "province"}},
		{"two header rows still name the missing column", "two.csv", "Sample,AFB1,AFB1\nName,Final Conc.,RT\nLAB-1,1,2\n", ModeCreate, []string{"sub_type", "province"}},
		{"machine heading with unsupported unit", "two.csv", "Sample,AFB1 Results,\nName,RT,Final Conc. (g/kg)\nLAB-1,3.42,0.00001\n", ModeCreate, []string{"Final Conc."}},
		{"machine heading with vertical sample ID", "two.csv", "sample_id,AFB1 Results\n,Final Concentration (ppm)\nLAB-1,3.42\n", ModeUpdate, []string{"Final Conc."}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			_, err := parseFile(tc.file, strings.NewReader(tc.csv), tc.mode, DefaultMaxFileBytes)
			var missing MissingColumnsError
			if !errors.As(err, &missing) || !errors.Is(err, ErrInvalidFileFormat) || !slices.Equal(missing.Columns, tc.want) {
				t.Fatalf("error = %v missing=%+v, want %v", err, missing, tc.want)
			}
			for _, name := range tc.want {
				if !strings.Contains(err.Error(), name) {
					t.Errorf("error %q does not name %s", err, name)
				}
			}
		})
	}
}

func TestFinalConcentrationSpellingsAreRead(t *testing.T) {
	t.Parallel()
	accepted := []string{
		"AFB1 Final Conc. (ug/kg)",
		"AFB1 Final Concentration (ug/kg)",
		"AFB1 Final Concentration",
		"Aflatoxin B1 Results Final Concentration",
	}
	for _, header := range accepted {
		for _, mode := range []Mode{ModeCreate, ModeUpdate} {
			for _, ext := range []string{".csv", ".xlsx"} {
				t.Run(string(mode)+ext+"/"+header, func(t *testing.T) {
					t.Parallel()
					content := "sample_id," + header + "\nLAB-1,7\n"
					if mode == ModeCreate {
						content = "sample_id,sub_type,province," + header + "\nLAB-1,Rice,Bangkok,7\n"
					}
					assertFinalConcentrationRead(t, "one"+ext, content, ext, mode, "LAB-1")
				})
			}
		}
	}

	for _, header := range []string{
		"AFB1 Final Concentration (ppm)",
		"AFB1 Final Concentration (mg/kg)",
		"AFB1 Final Concentration (ng/mL)",
		"AFB1 Concentration",
		"AFB1 Conc.",
		"Final Concentration",
	} {
		t.Run("refused/"+header, func(t *testing.T) {
			t.Parallel()
			content := "sample_id," + header + "\nLAB-1,7\n"
			file, err := loadImportFile("one.csv", strings.NewReader(content), ModeUpdate, DefaultMaxFileBytes)
			if err != nil {
				t.Fatal(err)
			}
			var failed *FailedRow
			total, ignored, err := file.scanWithHeader(ModeUpdate, func(_ ParsedRow, failure *FailedRow) error {
				failed = failure
				return nil
			})
			if err != nil || total != 1 || failed == nil || failed.Code != "NO_UPDATABLE_FIELDS" ||
				!slices.Equal(ignored, []string{header}) {
				t.Fatalf("scan = total %d, failed %+v, ignored %v, err %v; want %q ignored and NO_UPDATABLE_FIELDS",
					total, failed, ignored, err, header)
			}
		})
	}

	t.Run("repeated, unknown and Thai columns", func(t *testing.T) {
		t.Parallel()
		content := "sample_id,AFB1 Final Concentration,AFB1 Final Conc.,Notes,หมายเหตุ\n" +
			"LAB-1,7,9,skip,ข้อความ\n"
		file, err := loadImportFile("repeat.csv", strings.NewReader(content), ModeUpdate, DefaultMaxFileBytes)
		if err != nil {
			t.Fatal(err)
		}
		var row ParsedRow
		total, ignored, err := file.scanWithHeader(ModeUpdate, func(parsed ParsedRow, failure *FailedRow) error {
			if failure != nil {
				t.Fatalf("row failed: %+v", failure)
			}
			row = parsed
			return nil
		})
		if err != nil || total != 1 || row.SampleID != "LAB-1" ||
			!slices.Equal(row.Results, []ParsedToxin{{"AFB1", "7", false}}) ||
			!slices.Equal(ignored, []string{"AFB1 Final Conc.", "Notes", "หมายเหตุ"}) {
			t.Fatalf("scan = total %d, row %+v, ignored %v, err %v; want AFB1=7 from the first column and the later columns named",
				total, row, ignored, err)
		}
	})

	for _, bottom := range []string{"Name,Final Concentration", "Name,Final Conc. (ug/kg)"} {
		for _, ext := range []string{".csv", ".xlsx"} {
			t.Run("two heading rows"+ext+"/"+bottom, func(t *testing.T) {
				t.Parallel()
				content := "Sample,Sample\n" + bottom + "\nLAB-1,7\n"
				var data io.Reader = strings.NewReader(content)
				if ext == ".xlsx" {
					data = unnamedColumnsWorkbook(t, content)
				}
				res, err := parseFile("two"+ext, data, ModeUpdate, DefaultMaxFileBytes)
				if err != nil || res.TotalRows != 1 || len(res.ValidRows) != 0 || len(res.FailedRows) != 1 ||
					res.FailedRows[0].SampleID != "LAB-1" || res.FailedRows[0].Code != "NO_UPDATABLE_FIELDS" {
					t.Fatalf("parseFile = %+v, %v; want the second heading kept as a heading, not a sample called Name", res, err)
				}
			})
		}
	}
}

func assertFinalConcentrationRead(t *testing.T, filename, content, ext string, mode Mode, id string) {
	t.Helper()
	var data io.Reader = strings.NewReader(content)
	if ext == ".xlsx" {
		data = unnamedColumnsWorkbook(t, content)
	}
	res, err := parseFile(filename, data, mode, DefaultMaxFileBytes)
	if err != nil || res.TotalRows != 1 || len(res.FailedRows) != 0 || len(res.ValidRows) != 1 {
		t.Fatalf("parseFile = %+v, %v; want one valid row", res, err)
	}
	row := res.ValidRows[0]
	if row.SampleID != id || !slices.Equal(row.Results, []ParsedToxin{{"AFB1", "7", false}}) {
		t.Fatalf("row = %+v; want %s with AFB1=7", row, id)
	}
}

func TestFirstRowWithoutAValueLeavesTheOthers(t *testing.T) {
	for _, first := range []string{",-", "ข้าว,N/A", "sample_id,AFB1"} {
		parsed, err := parseFile("a.csv", strings.NewReader("sample_id,AFB1\n"+first+"\nLAB-2,7\n"), ModeUpdate, 1<<20)
		if err != nil || len(parsed.FailedRows) != 1 || parsed.FailedRows[0].RowNumber != 2 ||
			len(parsed.ValidRows) != 1 || parsed.ValidRows[0].SampleID != "LAB-2" || parsed.ValidRows[0].Results[0].Value != "7" {
			t.Errorf("%q: err %v, result %+v", first, err, parsed)
		}
	}
}
