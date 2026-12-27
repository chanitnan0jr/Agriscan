package ingestion

import (
	"archive/zip"
	"bytes"
	"cmp"
	"encoding/xml"
	"fmt"
	"io"
	"math"
	"path"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/agriscan-pro/agriscan/backend/internal/platform"
	"github.com/xuri/excelize/v2"
)

type workbookRow struct {
	file     *excelize.File
	data     []byte
	metadata *xlsxCellReader
}

func (w *workbookRow) close() {
	if w.metadata != nil {
		_ = w.metadata.source.Close()
	}
}

var xlsxDateLayouts = [...]string{
	time.RFC3339,
	"2006-01-02T15:04:05",
	"20060102T150405Z",
	"20060102T150405",
}

// A date may be stored as text, as an explicitly dated OOXML cell, or as a
// number with a calendar format. Only the date column uses serial conversion.
func parseCollectionDate(val string, row, col int, workbook *workbookRow) (time.Time, error) {
	date, isoErr := platform.ParseCalendarDate(time.DateOnly, val, time.UTC)
	if isoErr == nil || workbook == nil {
		return date, isoErr
	}
	if workbook.metadata == nil {
		reader, err := openXLSXCellReader(workbook.file, workbook.data)
		if err != nil {
			return time.Time{}, err
		}
		workbook.metadata = reader
	}
	cell, err := workbook.metadata.cellAt(row, col)
	if err != nil {
		return time.Time{}, err
	}
	if cell.kind == "d" {
		if typedDate, ok := parseTypedXLSXDate(val); ok {
			return typedDate, nil
		}
	}
	return parseExcelSerialDate(val, cell, workbook.metadata, isoErr)
}

func parseTypedXLSXDate(val string) (time.Time, bool) {
	for _, layout := range xlsxDateLayouts {
		if typedDate, err := platform.ParseCalendarDate(layout, val, time.UTC); err == nil {
			year, month, day := typedDate.Date()
			return time.Date(year, month, day, 0, 0, 0, 0, time.UTC), true
		}
	}
	return time.Time{}, false
}

func parseExcelSerialDate(val string, cell xlsxCell, meta *xlsxCellReader, fallbackErr error) (time.Time, error) {
	if cell.kind != "" && cell.kind != "n" || cell.style >= len(meta.calendarStyles) || !meta.calendarStyles[cell.style] {
		return time.Time{}, fallbackErr
	}
	serial, err := strconv.ParseFloat(val, 64)
	if err != nil || math.IsNaN(serial) || serial < 0 || serial >= 2_958_466 {
		return time.Time{}, fallbackErr
	}
	day := math.Floor(serial)
	// The 1900 calendar represents a fictitious February 29 as day 60.
	if !meta.date1904 && (day == 0 || day == 60) {
		return time.Time{}, fallbackErr
	}
	date, err := excelize.ExcelDateToTime(day, meta.date1904)
	if err != nil || date.Year() > 9999 {
		return time.Time{}, fallbackErr
	}
	return date, nil
}

// Use the workbook relationships to open its first sheet as a stream. Cell
// metadata cannot be obtained through excelize.Rows without formatting values.
func openXLSXCellReader(file *excelize.File, data []byte) (*xlsxCellReader, error) {
	workbookPath, err := xlsxRelationshipTarget(file, "_rels/.rels", "")
	if err != nil {
		return nil, err
	}
	workbookPath = strings.TrimPrefix(workbookPath, "/")
	relationshipPath := path.Join(path.Dir(workbookPath), "_rels", path.Base(workbookPath)+".rels")
	sheetID := file.WorkBook.Sheets.Sheet[0].ID
	target, err := xlsxRelationshipTarget(file, relationshipPath, sheetID)
	if err != nil {
		return nil, err
	}
	sheetPath, absolute := strings.CutPrefix(strings.ReplaceAll(target, "\\", "/"), "/")
	if absolute {
		sheetPath = path.Clean(sheetPath)
	} else {
		sheetPath = path.Join(path.Dir(workbookPath), sheetPath)
	}
	archive, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return nil, err
	}
	for i := len(archive.File) - 1; i >= 0; i-- {
		part := archive.File[i]
		if strings.ReplaceAll(part.Name, "\\", "/") != sheetPath {
			continue
		}
		source, err := part.Open()
		if err != nil {
			return nil, err
		}
		decoder := xml.NewDecoder(io.LimitReader(source, maxXLSXUnzipBytes))
		decoder.CharsetReader = file.CharsetReader
		return &xlsxCellReader{
			source:         source,
			decoder:        decoder,
			calendarStyles: xlsxCalendarStyles(file),
			date1904:       file.WorkBook.WorkbookPr != nil && file.WorkBook.WorkbookPr.Date1904,
		}, nil
	}
	return nil, fmt.Errorf("worksheet part %q is missing", sheetPath)
}

func xlsxRelationshipTarget(file *excelize.File, part, id string) (string, error) {
	raw, ok := file.Pkg.Load(part)
	if !ok {
		return "", fmt.Errorf("worksheet relationship is missing from %q", part)
	}
	var document struct {
		Relationships []struct {
			ID     string `xml:"Id,attr"`
			Type   string `xml:"Type,attr"`
			Target string `xml:"Target,attr"`
		} `xml:"Relationship"`
	}
	decoder := xml.NewDecoder(bytes.NewReader(raw.([]byte)))
	decoder.CharsetReader = file.CharsetReader
	if err := decoder.Decode(&document); err != nil {
		return "", err
	}
	for _, rel := range document.Relationships {
		if id != "" && rel.ID == id || id == "" && strings.HasSuffix(rel.Type, "/officeDocument") {
			return rel.Target, nil
		}
	}
	return "", fmt.Errorf("worksheet relationship is missing from %q", part)
}

type xlsxCell struct {
	row, col, style int
	kind            string
}

type xlsxCellReader struct {
	source         io.ReadCloser
	decoder        *xml.Decoder
	current        xlsxCell
	row, col       int
	rowStyle       int
	columnStyles   []int
	calendarStyles []bool
	date1904       bool
}

func (r *xlsxCellReader) cellAt(row, col int) (xlsxCell, error) {
	for r.current.row < row || r.current.row == row && r.current.col < col {
		token, err := r.decoder.Token()
		if err != nil {
			return xlsxCell{}, err
		}
		element, ok := token.(xml.StartElement)
		if !ok {
			continue
		}
		if err := r.applyStartElement(element); err != nil {
			return xlsxCell{}, err
		}
	}
	if r.current.row == row && r.current.col == col {
		return r.current, nil
	}
	return xlsxCell{}, nil
}

func (r *xlsxCellReader) applyStartElement(element xml.StartElement) error {
	switch element.Name.Local {
	case "col":
		return r.readColumnStyle(element.Attr)
	case "row":
		r.row = cmp.Or(xlsxIntAttr(element.Attr, "r"), r.row+1)
		r.col = 0
		r.rowStyle = xlsxIntAttr(element.Attr, "s")
		return nil
	case "c":
		return r.readCell(element.Attr)
	default:
		return nil
	}
}

func (r *xlsxCellReader) readCell(attrs []xml.Attr) error {
	r.col++
	if ref := xlsxAttr(attrs, "r"); ref != "" {
		col, _, err := excelize.CellNameToCoordinates(ref)
		if err != nil {
			return err
		}
		r.col = col
	}
	style := r.resolveCellStyle(attrs)
	r.current = xlsxCell{row: r.row, col: r.col, style: style, kind: xlsxAttr(attrs, "t")}
	return nil
}

func (r *xlsxCellReader) resolveCellStyle(attrs []xml.Attr) int {
	if raw := xlsxAttr(attrs, "s"); raw != "" {
		value, _ := strconv.Atoi(raw)
		return max(0, value)
	}
	if r.rowStyle != 0 {
		return r.rowStyle
	}
	if r.col < len(r.columnStyles) {
		return r.columnStyles[r.col]
	}
	return 0
}

func (r *xlsxCellReader) readColumnStyle(attrs []xml.Attr) error {
	first, last := xlsxIntAttr(attrs, "min"), xlsxIntAttr(attrs, "max")
	style := xlsxIntAttr(attrs, "style")
	if style == 0 || first < 1 || first > last || last > excelize.MaxColumns {
		return nil
	}
	if r.columnStyles == nil {
		r.columnStyles = make([]int, excelize.MaxColumns+1)
	}
	for col := first; col <= last; col++ {
		if r.columnStyles[col] != 0 {
			return fmt.Errorf("overlapping style definition for column %d", col)
		}
		r.columnStyles[col] = style
	}
	return nil
}

func xlsxAttr(attrs []xml.Attr, name string) string {
	for _, attr := range attrs {
		if attr.Name.Local == name {
			return attr.Value
		}
	}
	return ""
}

func xlsxIntAttr(attrs []xml.Attr, name string) int {
	value, _ := strconv.Atoi(xlsxAttr(attrs, name))
	return max(0, value)
}

// Strip literals, locale/color metadata and escaped characters before testing
// for calendar fields in a custom number format.
var excelFormatLiterals = regexp.MustCompile(`"[^"]*"|\[[^\]]*\]|[\\_*].`)

func xlsxCalendarStyles(file *excelize.File) []bool {
	styles := file.Styles
	if styles == nil || styles.CellXfs == nil {
		return nil
	}
	customCalendars := make(map[int]bool)
	if styles.NumFmts != nil {
		for _, format := range styles.NumFmts.NumFmt {
			code := cmp.Or(format.FormatCode16, format.FormatCode)
			section, _, _ := strings.Cut(excelFormatLiterals.ReplaceAllString(code, ""), ";")
			customCalendars[format.NumFmtID] = strings.ContainsAny(section, "dyDY")
		}
	}
	calendarStyles := make([]bool, len(styles.CellXfs.Xf))
	for i, xf := range styles.CellXfs.Xf {
		if xf.NumFmtID == nil {
			continue
		}
		if isDate, isCustom := customCalendars[*xf.NumFmtID]; isCustom {
			calendarStyles[i] = isDate
			continue
		}
		switch *xf.NumFmtID {
		case 14, 15, 16, 17, 22, 27, 28, 29, 30, 31, 36, 50, 51, 57, 58:
			calendarStyles[i] = true
		}
	}
	return calendarStyles
}
