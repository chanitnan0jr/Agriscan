package export

import (
	"archive/zip"
	"bytes"
	"encoding/csv"
	"encoding/xml"
	"errors"
	"io"
	"io/fs"
	"math"
	"math/big"
	"strconv"
	"strings"
	"testing"

	"github.com/xuri/excelize/v2"
)

type failingWriter struct {
	failAfter int
	writes    int
	err       error
}

func (w *failingWriter) Write(p []byte) (int, error) {
	if w.writes >= w.failAfter {
		return 0, w.err
	}
	w.writes++
	return len(p), nil
}

func TestCSVRowWriter(t *testing.T) {
	t.Parallel()

	var buf bytes.Buffer
	w, err := newCSVRowWriter(&buf, []string{"AFB1", "DON", "OTA"})
	if err != nil {
		t.Fatalf("newCSVRowWriter: %v", err)
	}

	err = w.WriteRow(Row{
		Meta: [len(metadataColumns)]string{
			"LAB-2026-001",
			"food",
			"Rice",
			"Central",
			"Bangkok",
			"Chatuchak",
			"",
			"research",
			"field",
			"raw",
			"Somchai",
			`ข้าวหอม, "ตัวอย่างแรก"`,
			"positive",
			"completed",
			"Researcher A",
			"2026-05-01T10:00:00.123456Z",
		},
		// In no order, stored in lower case or padded, and one that has no column; OTA is absent.
		Codes:  []string{"DON", "\tafb1 ", "", "ZEA"},
		Values: []string{BelowLODText, "0.00001", "7", "9"},
	})
	if err != nil {
		t.Fatalf("WriteRow: %v", err)
	}
	if err := w.WriteRow(Row{Meta: [16]string{"LAB-NO-RESULTS"}}); err != nil {
		t.Fatalf("WriteRow without results: %v", err)
	}
	if err := w.Close(); err != nil {
		t.Fatalf("Close: %v", err)
	}

	raw := buf.Bytes()
	if !bytes.HasPrefix(raw, utf8BOM) {
		t.Fatalf("missing UTF-8 BOM: %x", raw[:min(4, len(raw))])
	}
	records, err := csv.NewReader(bytes.NewReader(raw[len(utf8BOM):])).ReadAll()
	if err != nil || len(records) != 3 {
		t.Fatalf("csv ReadAll: len=%d err=%v", len(records), err)
	}
	if records[0][0] != "sample_id" || records[0][16] != "AFB1" || records[0][18] != "OTA" {
		t.Fatalf("unexpected header: %v", records[0])
	}
	if records[1][0] != "LAB-2026-001" || records[1][6] != "" || records[1][11] != `ข้าวหอม, "ตัวอย่างแรก"` || records[1][16] != "0.00001" || records[1][17] != "<LOD" || records[1][18] != "" {
		t.Fatalf("unexpected csv row: %v", records[1])
	}
	if got := strings.Join(records[2], ""); got != "LAB-NO-RESULTS" {
		t.Fatalf("the row of a sample without results holds %q, want its ID alone", got)
	}

	// BOM write failure.
	if _, err := newCSVRowWriter(&failingWriter{failAfter: 0, err: errors.New("boom")}, []string{"AFB1"}); err == nil {
		t.Fatal("expected BOM write error")
	}

	// Flush failure on Close.
	fw := &failingWriter{failAfter: 1, err: errors.New("disk full")}
	wFail, err := newCSVRowWriter(fw, []string{"AFB1"})
	if err != nil {
		t.Fatalf("newCSVRowWriter fail flush setup: %v", err)
	}
	if err := wFail.WriteRow(Row{Meta: [16]string{"S1"}}); err != nil {
		t.Fatalf("WriteRow buffered setup: %v", err)
	}
	if err := wFail.Close(); err == nil || !strings.Contains(err.Error(), "disk full") {
		t.Fatalf("Close err = %v, want disk full", err)
	}
}

func TestXLSXRowWriter(t *testing.T) {
	t.Parallel()

	var out bytes.Buffer
	sinkCalled := 0
	w := newXLSXRowWriter([]string{"AFB1", "DON", "FB1", "OTA"}, func() io.Writer {
		sinkCalled++
		return &out
	})

	longDec := "0.1234567890123456789"
	if err := w.WriteRow(Row{
		Meta: [len(metadataColumns)]string{
			0: "LAB-XLSX-1", 2: "Maize", 3: "North", 4: "Chiang Mai", 13: "completed", 15: "2026-05-01T10:00:00Z",
		},
		// One code has no column; OTA is absent.
		Codes:  []string{"FB1", "", "AFB1", "don"},
		Values: []string{longDec, "7", "0.00001", BelowLODText},
	}); err != nil {
		t.Fatalf("WriteRow: %v", err)
	}
	if sinkCalled != 0 {
		t.Fatalf("sink opened prematurely before Close (%d)", sinkCalled)
	}
	if err := w.Close(); err != nil {
		t.Fatalf("Close: %v", err)
	}
	_ = w.file.Close() // idempotent close check
	if sinkCalled != 1 {
		t.Fatalf("sinkCalled = %d, want 1", sinkCalled)
	}

	f, err := excelize.OpenReader(bytes.NewReader(out.Bytes()))
	if err != nil {
		t.Fatalf("OpenReader: %v", err)
	}
	defer func() { _ = f.Close() }()

	rows, err := f.GetRows("Sheet1", excelize.Options{RawCellValue: true})
	if err != nil || len(rows) != 2 {
		t.Fatalf("GetRows: len=%d err=%v", len(rows), err)
	}
	if rows[0][16] != "AFB1" || rows[1][0] != "LAB-XLSX-1" || rows[1][16] != "0.00001" || rows[1][17] != "<LOD" || rows[1][18] != longDec {
		t.Fatalf("unexpected xlsx values: header=%v row=%v", rows[0], rows[1])
	}
	cellTypeAFB1, _ := f.GetCellType("Sheet1", "Q2")
	cellTypeFB1, _ := f.GetCellType("Sheet1", "S2")
	if cellTypeAFB1 != excelize.CellTypeUnset && cellTypeAFB1 != excelize.CellTypeNumber {
		t.Fatalf("expected numeric cell for AFB1 (0.00001), got type %v", cellTypeAFB1)
	}
	if cellTypeFB1 != excelize.CellTypeSharedString && cellTypeFB1 != excelize.CellTypeInlineString {
		t.Fatalf("expected text cell for 19-digit FB1, got type %v", cellTypeFB1)
	}

	// SetRow error path (exceed TotalRows).
	wRowErr := newXLSXRowWriter([]string{"AFB1"}, func() io.Writer { return &bytes.Buffer{} })
	wRowErr.rowNum = excelize.TotalRows
	if err := wRowErr.WriteRow(Row{Meta: [16]string{"OVER"}}); err == nil {
		t.Fatal("expected SetRow error when exceeding TotalRows")
	}
	_ = wRowErr.file.Close()

	// StreamWriter.Flush error path when >16 MiB temp file is closed underneath.
	wFlushErr := newXLSXRowWriter([]string{"AFB1"}, func() io.Writer { return &bytes.Buffer{} })
	bigText := strings.Repeat("x", 32000)
	for range 550 {
		if err := wFlushErr.WriteRow(Row{Meta: [16]string{0: "BIG", 11: bigText}}); err != nil {
			t.Fatalf("WriteRow setup for Flush failure: %v", err)
		}
	}
	_ = wFlushErr.file.Close()
	if err := wFlushErr.Close(); err == nil || !strings.Contains(err.Error(), "flush xlsx stream") {
		t.Fatalf("expected flush xlsx stream error, got %v", err)
	}

	// WriteTo error path.
	wWriteErr := newXLSXRowWriter([]string{"AFB1"}, func() io.Writer {
		return &failingWriter{failAfter: 0, err: errors.New("write pipe closed")}
	})
	if err := wWriteErr.Close(); err == nil || !strings.Contains(err.Error(), "write xlsx") {
		t.Fatalf("WriteTo Close err = %v", err)
	}
}

func TestXLSXRowWriterOmitsEmptyCells(t *testing.T) {
	t.Parallel()

	var out bytes.Buffer
	w := newXLSXRowWriter([]string{"AFB1", "DON"}, func() io.Writer { return &out })
	for _, row := range []Row{
		{Meta: [16]string{"S1", "food"}, Codes: []string{"AFB1"}, Values: []string{"1"}},
		{Meta: [16]string{"S2"}, Codes: []string{"DON"}, Values: []string{"0"}},
	} {
		if err := w.WriteRow(row); err != nil {
			t.Fatalf("WriteRow: %v", err)
		}
	}
	if err := w.Close(); err != nil {
		t.Fatalf("Close: %v", err)
	}

	// Reading cell values alone cannot distinguish missing cells from empty text.
	book, err := zip.NewReader(bytes.NewReader(out.Bytes()), int64(out.Len()))
	if err != nil {
		t.Fatal(err)
	}
	data, err := fs.ReadFile(book, "xl/worksheets/sheet1.xml")
	if err != nil {
		t.Fatal(err)
	}
	var sheet struct {
		Rows []struct {
			Cells []struct {
				Ref   string `xml:"r,attr"`
				Value string `xml:"v"`
			} `xml:"c"`
		} `xml:"sheetData>row"`
	}
	if err := xml.Unmarshal(data, &sheet); err != nil {
		t.Fatal(err)
	}
	if len(sheet.Rows) != 3 {
		t.Fatalf("got %d rows, want 3", len(sheet.Rows))
	}
	if c := sheet.Rows[1].Cells; len(c) != 3 || c[0].Ref != "A2" || c[1].Ref != "B2" || c[2].Ref != "Q2" {
		t.Errorf("row 2 cells = %v, want A2 B2 Q2", c)
	}
	if c := sheet.Rows[2].Cells; len(c) != 2 || c[0].Ref != "A3" || c[1].Ref != "R3" || c[1].Value != "0" {
		t.Errorf("row 3 cells = %v, want A3 and numeric zero in R3", c)
	}
}

func TestExcelNumericOrTextAndHelpers(t *testing.T) {
	t.Parallel()

	// Numeric round-trip values (up to 15 sig digits, normal non-negative).
	for _, tc := range []struct {
		in   string
		want float64
	}{
		{"0", 0},
		{"8", 8},
		{"500", 500},
		{"0.00001", 0.00001},
		{"123.45", 123.45},
		{"1000000", 1000000},
		{"123456789012345", 123456789012345},
		{"0.123456789012345", 0.123456789012345},
		{"0.0000000000000001", 0.0000000000000001},
	} {
		got := excelNumericOrText(tc.in)
		num, ok := got.(float64)
		if !ok || num != tc.want || math.Signbit(num) {
			t.Fatalf("excelNumericOrText(%q) = %#v (%T), want float64(%v)", tc.in, got, got, tc.want)
		}
	}

	// Exact text preservation values (invalid, -0, negative, subnormal, >15 digits, non-canonical).
	subnormal := "0." + strings.Repeat("0", 309) + "1"
	for _, raw := range []string{
		"",
		"not-a-number",
		"NaN",
		"Inf",
		"1e400",
		"-0",
		"-1",
		"1e-5",
		"1e-350",
		subnormal,
		"0.0",
		"0.1234567890123456",
		"1234567890123456",
		"1000000000000000",
		"9999999999999990",
	} {
		got := excelNumericOrText(raw)
		if s, ok := got.(string); !ok || s != raw {
			t.Fatalf("excelNumericOrText(%q) = %#v (%T), want string %q", raw, got, got, raw)
		}
	}
}

func FuzzExcelNumericOrText(f *testing.F) {
	for _, seed := range []string{
		"0", "0.0", "-0", "8", "500", "0.00001", "0.123456789012345",
		"0.1234567890123456", "1000000", "1e-5", "1e-310", "1e400", "-1", "NaN", "abc",
	} {
		f.Add(seed)
	}
	f.Fuzz(func(t *testing.T, raw string) {
		got := excelNumericOrText(raw)
		switch v := got.(type) {
		case float64:
			if math.IsNaN(v) || math.IsInf(v, 0) || math.Signbit(v) || (v != 0 && v < minExcelPositive) {
				t.Fatalf("unsafe float64 for Excel: raw=%q -> %v", raw, v)
			}
			formatted := strconv.FormatFloat(v, 'f', -1, 64)
			rRaw, okRaw := new(big.Rat).SetString(raw)
			rFmt, okFmt := new(big.Rat).SetString(formatted)
			if !okRaw || !okFmt || rRaw.Cmp(rFmt) != 0 || formatted != raw || len(strings.TrimLeft(strings.ReplaceAll(raw, ".", ""), "0")) > 15 {
				t.Fatalf("lossy float conversion: raw=%q -> %v (formatted=%q)", raw, v, formatted)
			}
		case string:
			if v != raw {
				t.Fatalf("mutated text: raw=%q -> %q", raw, v)
			}
		default:
			t.Fatalf("unexpected return type %T", got)
		}
	})
}

func BenchmarkExportCSV(b *testing.B) {
	toxins := []string{"AFB1", "AFB2", "DON", "FB1", "FB2", "ZEA", "OTA", "T-2"}
	row := Row{
		Meta: [len(metadataColumns)]string{
			0: "BENCH-1", 2: "Rice", 3: "Central", 4: "Bangkok", 13: "completed", 14: "Researcher A", 15: "2026-05-01T10:00:00Z",
		},
		Codes:  []string{"AFB1", "DON", "OTA"},
		Values: []string{"0.00001", "500", BelowLODText},
	}
	b.ReportAllocs()
	for b.Loop() {
		w, _ := newCSVRowWriter(io.Discard, toxins)
		for range 1000 {
			_ = w.WriteRow(row)
		}
		_ = w.Close()
	}
}

func BenchmarkExportXLSX(b *testing.B) {
	toxins := []string{"AFB1", "AFB2", "DON", "FB1", "FB2", "ZEA", "OTA", "T-2"}
	row := Row{
		Meta: [len(metadataColumns)]string{
			0: "BENCH-1", 2: "Rice", 3: "Central", 4: "Bangkok", 13: "completed", 14: "Researcher A", 15: "2026-05-01T10:00:00Z",
		},
		Codes:  []string{"AFB1", "DON", "OTA"},
		Values: []string{"0.00001", "500", BelowLODText},
	}
	b.ReportAllocs()
	for b.Loop() {
		w := newXLSXRowWriter(toxins, func() io.Writer { return io.Discard })
		for range 1000 {
			_ = w.WriteRow(row)
		}
		_ = w.Close()
	}
}

func TestCSVRowWriterEscapesFormulas(t *testing.T) {
	t.Parallel()

	var buf bytes.Buffer
	w, err := newCSVRowWriter(&buf, []string{"AFB1"})
	if err != nil {
		t.Fatalf("newCSVRowWriter: %v", err)
	}
	row := Row{Codes: []string{"AFB1"}, Values: []string{"1.5"}}
	row.Meta[0] = "=HYPERLINK(\"http://evil.example\")"
	row.Meta[10] = "@cmd"
	row.Meta[11] = "plain note"
	if err := w.WriteRow(row); err != nil {
		t.Fatalf("WriteRow: %v", err)
	}
	if err := w.Close(); err != nil {
		t.Fatalf("Close: %v", err)
	}
	records, err := csv.NewReader(bytes.NewReader(buf.Bytes()[len(utf8BOM):])).ReadAll()
	if err != nil {
		t.Fatalf("read back: %v", err)
	}
	got := records[1]
	if got[0] != "'=HYPERLINK(\"http://evil.example\")" || got[10] != "'@cmd" || got[11] != "plain note" || got[len(metadataColumns)] != "1.5" {
		t.Fatalf("cells = %q", got)
	}
}
