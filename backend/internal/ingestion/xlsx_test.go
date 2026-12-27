package ingestion

import (
	"archive/zip"
	"bytes"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"strings"
	"testing"
	"time"

	"github.com/xuri/excelize/v2"
)

func TestXLSXMergedToxinsAndCollectionDates(t *testing.T) {
	t.Parallel()

	book := excelize.NewFile()
	t.Cleanup(func() { _ = book.Close() })
	date1904 := true
	if err := book.SetWorkbookProps(&excelize.WorkbookPropsOptions{Date1904: &date1904}); err != nil {
		t.Fatal(err)
	}
	date := time.Date(2026, time.May, 12, 0, 0, 0, 0, time.UTC)
	contents := [][]any{
		{"sample_id", "Sample", "sub_type", "region", "province", "collection_date", "AFB1", "", "DON", ""},
		{"", "Acq. Date-Time", "", "", "", "", "RT", "Final Conc.", "RT", "Final Conc."},
		{"LAB-1", "", "Rice", "Central", "Bangkok", date, 1.2, "0.0000100000000000000123", 1.4, 500},
		{"LAB-2", "", "Rice", "Central", "Bangkok", 46154, 1.2, 7.5, 1.4, 500},
		{"LAB-3", "", "Rice", "Central", "Bangkok", date, 1.2, 7.5, 1.4, 500},
		{"LAB-4", "", "Rice", "Central", "Bangkok", 46154, 1.2, 7.5, 1.4, 500},
		{"LAB-5", "", "Rice", "Central", "Bangkok", "46154", 1.2, 7.5, 1.4, 500},
	}
	for i, row := range contents {
		if err := book.SetSheetRow("Sheet1", fmt.Sprintf("A%d", i+1), &row); err != nil {
			t.Fatal(err)
		}
	}
	for _, span := range [][2]string{{"A1", "A2"}, {"G1", "H1"}, {"I1", "J1"}} {
		if err := book.MergeCell("Sheet1", span[0], span[1]); err != nil {
			t.Fatal(err)
		}
	}
	for cell, format := range map[string]string{"F3": "dd/mm/yyyy", "F6": `"days"0`, "F7": "yyyy-mm-dd"} {
		id, err := book.NewStyle(&excelize.Style{CustomNumFmt: &format})
		if err != nil {
			t.Fatal(err)
		}
		if err := book.SetCellStyle("Sheet1", cell, cell, id); err != nil {
			t.Fatal(err)
		}
	}
	var data bytes.Buffer
	if err := book.Write(&data); err != nil {
		t.Fatal(err)
	}
	parsed, err := parseFile("results.xlsx", &data, ModeCreate, DefaultMaxFileBytes)
	if err != nil || len(parsed.ValidRows) != 2 || len(parsed.FailedRows) != 3 {
		t.Fatalf("wrong workbook result: %+v err=%v", parsed, err)
	}
	for _, row := range parsed.ValidRows {
		if row.CollectionDate == nil || !row.CollectionDate.Equal(date) || len(row.Results) != 2 || row.Results[1] != (ParsedToxin{"DON", "500", false}) {
			t.Fatalf("date or merged toxin headings incorrectly parsed: %+v", row)
		}
	}
	if row := parsed.ValidRows[0]; row.Results[0] != (ParsedToxin{"AFB1", "0.0000100000000000000123", false}) {
		t.Fatalf("raw toxin precision lost: %+v", row)
	}
	for i, wantLine := range []int{4, 6, 7} {
		if row := parsed.FailedRows[i]; row.Code != "INVALID_DATE" || row.RowNumber != wantLine {
			t.Fatalf("ordinary or text number accepted as a native date: %+v", row)
		}
	}
}

func TestXLSXDateCellTypesAndInheritedStyles(t *testing.T) {
	t.Parallel()

	const sheet = `<worksheet>
		<cols><col min="1" max="1" style="1"/></cols>
		<sheetData>
			<row r="1" s="1"><c r="A1"/><c r="B1"/><c r="C1" t="d"/></row>
			<row r="2"><c r="A2"/><c r="B2" t="s" s="1"/><c r="C2" s="1"/></row>
			<row r="3" s="1">
				<c t="d"/><c s="1"/><c s="1"/><c s="0"/><c t="d"/>
				<c t="s"/><c t="s"/><c t="d"/><c t="d"/>
			</row>
		</sheetData>
	</worksheet>`
	workbook := &workbookRow{metadata: &xlsxCellReader{
		decoder:        xml.NewDecoder(strings.NewReader(sheet)),
		calendarStyles: []bool{false, true},
	}}
	for _, tc := range []struct {
		row, column int
		value, want string
	}{
		{1, 1, "46154.5", "2026-05-12"},
		{1, 2, "46154", "2026-05-12"},
		{1, 3, "2026-05-12T23:00:00+07:00", "2026-05-12"},
		{2, 1, "46154", "2026-05-12"},
		{2, 2, "46154", ""},
		{2, 3, "60", ""},
		{3, 1, "2026-05-12T01:02:03.123", "2026-05-12"},
		{3, 2, "-10", ""},
		{3, 3, "NaN", ""},
		{3, 4, "46154", ""},
		{3, 5, "not-a-date", ""},
		{3, 6, "0000-01-01", ""},
		{3, 7, "0001-01-01", "0001-01-01"},
		{3, 8, "0000-01-01T00:00:00+07:00", ""},
		{3, 9, "0001-01-01T00:00:00+07:00", "0001-01-01"},
		{4, 1, "46154", ""},
	} {
		got, err := parseCollectionDate(tc.value, tc.row, tc.column, workbook)
		if tc.want == "" {
			if err == nil {
				t.Errorf("row %d col %d: %q unexpectedly yielded %s", tc.row, tc.column, tc.value, got)
			}
		} else if err != nil || got.Format(time.RFC3339) != tc.want+"T00:00:00Z" {
			t.Errorf("row %d col %d: got %s err=%v, want %s", tc.row, tc.column, got, err, tc.want)
		}
	}
}

func TestXLSXInvalidWorksheetRelationships(t *testing.T) {
	t.Parallel()

	file := excelize.NewFile()
	t.Cleanup(func() { _ = file.Close() })
	var archive bytes.Buffer
	if err := file.Write(&archive); err != nil {
		t.Fatal(err)
	}
	const rootPart = "_rels/.rels"
	const workbookPart = "xl/_rels/workbook.xml.rels"
	for _, tc := range []struct {
		name, part, contents, want string
	}{
		{"missing workbook", rootPart, "", "worksheet relationship is missing"},
		{"invalid relationships XML", rootPart, "<Relationships>", "XML syntax error"},
		{"missing sheet relationship", workbookPart, `<Relationships><Relationship Id="other" Target="worksheets/sheet1.xml"/></Relationships>`, "worksheet relationship is missing"},
		{"missing absolute sheet path", workbookPart, `<Relationships><Relationship Id="rId1" Target="/xl/worksheets/missing.xml"/></Relationships>`, `worksheet part "xl/worksheets/missing.xml" is missing`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			book, err := excelize.OpenReader(bytes.NewReader(archive.Bytes()))
			if err != nil {
				t.Fatal(err)
			}
			t.Cleanup(func() { _ = book.Close() })
			if tc.contents == "" {
				book.Pkg.Delete(tc.part)
			} else {
				book.Pkg.Store(tc.part, []byte(tc.contents))
			}
			_, err = parseCollectionDate("46154", 1, 1, &workbookRow{file: book, data: archive.Bytes()})
			if err == nil || !strings.Contains(err.Error(), tc.want) {
				t.Fatalf("got error %v, want %q", err, tc.want)
			}
		})
	}
}

func TestXLSXDateMetadataRejectsMalformedCoordinates(t *testing.T) {
	t.Parallel()

	for _, tc := range []struct{ name, xml, want string }{
		{"invalid cell", `<worksheet><sheetData><row r="1"><c r="A0"/></row></sheetData></worksheet>`, "invalid cell name"},
		{"overlapping column styles", `<worksheet><cols><col min="1" max="1" style="1"/><col min="1" max="1" style="2"/></cols></worksheet>`, "overlapping style definition"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			cells := &xlsxCellReader{decoder: xml.NewDecoder(strings.NewReader(tc.xml))}
			if _, err := cells.cellAt(1, 1); err == nil || !strings.Contains(err.Error(), tc.want) {
				t.Fatalf("got error %v, want %q", err, tc.want)
			}
		})
	}

	const sparse = `<worksheet><cols><col min="3" max="1" style="1"/></cols><sheetData><row r="2"><c r="B2" t="d"/></row></sheetData></worksheet>`
	cells := &xlsxCellReader{decoder: xml.NewDecoder(strings.NewReader(sparse))}
	if cell, err := cells.cellAt(2, 1); err != nil || cell != (xlsxCell{}) {
		t.Fatalf("missing cell received neighboring metadata: %+v err=%v", cell, err)
	}
	if cell, err := cells.cellAt(2, 2); err != nil || cell.kind != "d" || cell.style != 0 {
		t.Fatalf("invalid column range applied or neighboring cell lost: %+v err=%v", cell, err)
	}
	if _, err := cells.cellAt(3, 1); !errors.Is(err, io.EOF) {
		t.Fatalf("past-end cell got %v", err)
	}
}

func TestXLSX1904DateBeyondCalendarRange(t *testing.T) {
	t.Parallel()

	workbook := &workbookRow{metadata: &xlsxCellReader{
		decoder:        xml.NewDecoder(strings.NewReader(`<worksheet><sheetData><row r="1"><c r="A1" s="1"/></row></sheetData></worksheet>`)),
		calendarStyles: []bool{false, true},
		date1904:       true,
	}}
	if _, err := parseCollectionDate("2958465", 1, 1, workbook); err == nil {
		t.Fatal("expected a date beyond year 9999 to be rejected")
	}
}

func TestXLSXOpenReaderAndCalendarStylesEdgeCases(t *testing.T) {
	t.Parallel()

	file := excelize.NewFile()
	t.Cleanup(func() { _ = file.Close() })

	// 1. Corrupt non-zip bytes fail zip.NewReader after relationship lookup succeeds.
	if _, err := openXLSXCellReader(file, []byte("not-a-zip")); err == nil {
		t.Fatal("expected error for non-zip archive bytes")
	}

	// 2. Unsupported ZIP compression method on xl/worksheets/sheet1.xml fails part.Open().
	var unsupportedZip bytes.Buffer
	zw := zip.NewWriter(&unsupportedZip)
	if _, err := zw.CreateRaw(&zip.FileHeader{Name: "xl/worksheets/sheet1.xml", Method: 99}); err != nil {
		t.Fatal(err)
	}
	_ = zw.Close()
	if _, err := openXLSXCellReader(file, unsupportedZip.Bytes()); err == nil || !errors.Is(err, zip.ErrAlgorithm) {
		t.Fatalf("expected zip.ErrAlgorithm on unsupported worksheet method, got %v", err)
	}

	// 3. Workbook without Styles / CellXfs returns nil from xlsxCalendarStyles.
	if got := xlsxCalendarStyles(&excelize.File{}); got != nil {
		t.Fatalf("expected nil calendarStyles for empty excelize.File, got %v", got)
	}

	// 4. OOXML styleSheet with <xf/> lacking numFmtId attribute hits nil NumFmtID guard safely.
	var noNumFmtBuf bytes.Buffer
	zw2 := zip.NewWriter(&noNumFmtBuf)
	for name, body := range map[string]string{
		"[Content_Types].xml":        `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/openxmlformats"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
		"_rels/.rels":                `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
		"xl/_rels/workbook.xml.rels": `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
		"xl/workbook.xml":            `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`,
		"xl/worksheets/sheet1.xml":   `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData/></worksheet>`,
		"xl/styles.xml":              `<?xml version="1.0" encoding="UTF-8"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cellXfs count="1"><xf/></cellXfs></styleSheet>`,
	} {
		w, _ := zw2.Create(name)
		_, _ = w.Write([]byte(body))
	}
	_ = zw2.Close()

	noNumFmtBook, err := excelize.OpenReader(bytes.NewReader(noNumFmtBuf.Bytes()))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = noNumFmtBook.Close() })
	if cal := xlsxCalendarStyles(noNumFmtBook); len(cal) != 1 || cal[0] {
		t.Fatalf("expected [false] for <xf/> without numFmtId, got %v", cal)
	}
}

func TestXLSXDateSerialsAtTheEdgesOfTheCalendars(t *testing.T) {
	t.Parallel()

	for _, tc := range []struct {
		serial, want1900, want1904 string
	}{
		{"-1", "", ""},
		{"0", "", "1904-01-01"},
		{"0.99", "", "1904-01-01"},
		{"1", "1900-01-01", "1904-01-02"},
		{"59", "1900-02-28", "1904-02-29"},
		{"60", "", "1904-03-01"}, // Excel's February 29, 1900 never existed
		{"60.5", "", "1904-03-01"},
		{"61", "1900-03-01", "1904-03-02"},
		{"2957003", "9995-12-30", "9999-12-31"},
		{"2957004", "9995-12-31", ""},
		{"2958465.75", "9999-12-31", ""},
		{"2958466", "", ""},
		{"1e300", "", ""},
	} {
		for date1904, want := range map[bool]string{false: tc.want1900, true: tc.want1904} {
			workbook := &workbookRow{metadata: &xlsxCellReader{
				decoder:        xml.NewDecoder(strings.NewReader(`<worksheet><sheetData><row r="1"><c r="A1" s="1"/></row></sheetData></worksheet>`)),
				calendarStyles: []bool{false, true},
				date1904:       date1904,
			}}
			got, err := parseCollectionDate(tc.serial, 1, 1, workbook)
			if (err != nil) != (want == "") || err == nil && got.Format(time.DateOnly) != want {
				t.Errorf("serial %s (1904: %t): got %s err=%v, want %q", tc.serial, date1904, got.Format(time.DateOnly), err, want)
			}
		}
	}
}

// A cell takes its own style, else the one of its row, else the one of its column.
func TestXLSXCellStyleComesFromCellRowOrColumn(t *testing.T) {
	t.Parallel()

	const sheet = `<worksheet>
		<cols>
			<col min="0" max="1" style="9"/><col min="2" max="3" style="5"/><col min="5" max="5"/>
			<col min="16384" max="16384" style="6"/><col min="16384" max="16385" style="9"/>
		</cols>
		<sheetData>
			<row r="1"><c r="A1"/><c r="B1"/><c/><c/><c r="E1" s="-2"/><c r="XFD1"/><c/></row>
			<row s="7"><c/><c/><c s="0"/><c s="8"/></row>
		</sheetData>
	</worksheet>`
	cells := &xlsxCellReader{decoder: xml.NewDecoder(strings.NewReader(sheet))}
	for _, want := range []struct{ row, col, style int }{
		{1, 1, 0},
		{1, 2, 5},
		{1, 3, 5},
		{1, 4, 0},
		{1, 5, 0},
		{1, excelize.MaxColumns, 6},
		{1, excelize.MaxColumns + 1, 0},
		{2, 1, 7},
		{2, 2, 7},
		{2, 3, 0},
		{2, 4, 8},
	} {
		got, err := cells.cellAt(want.row, want.col)
		if err != nil || got.row != want.row || got.col != want.col || got.style != want.style {
			t.Errorf("row %d col %d: got %+v err=%v, want style %d", want.row, want.col, got, err, want.style)
		}
	}
}

func TestXLSXUnknownStyleIsNoDate(t *testing.T) {
	t.Parallel()

	workbook := &workbookRow{metadata: &xlsxCellReader{
		decoder:        xml.NewDecoder(strings.NewReader(`<worksheet><sheetData><row r="1"><c r="A1" s="2"/></row></sheetData></worksheet>`)),
		calendarStyles: []bool{false, true},
	}}
	if got, err := parseCollectionDate("46154", 1, 1, workbook); err == nil {
		t.Fatalf("a style that the workbook does not define yielded %s", got)
	}
}
