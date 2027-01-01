// Package ingestion implements CSV/XLSX import template generation, single-pass
// streaming parsing, exact decimal normalization, stateless preview confirmation,
// and atomic per-row ingestion into PostgreSQL 16.
package ingestion

import (
	"bytes"
	"cmp"
	"crypto/sha256"
	"encoding/csv"
	"errors"
	"fmt"
	"io"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/xuri/excelize/v2"

	"github.com/agriscan-pro/agriscan/backend/internal/locations"
	"github.com/agriscan-pro/agriscan/backend/internal/platform"
	"github.com/agriscan-pro/agriscan/backend/internal/samples"
)

// Mode selects the import operation mode.
type Mode string

// Supported import modes.
const (
	ModeCreate Mode = "create"
	ModeUpdate Mode = "update"
)

// TemplateFormat selects the download template file format.
type TemplateFormat string

// Supported import/template file formats.
const (
	FormatCSV  TemplateFormat = "csv"
	FormatXLSX TemplateFormat = "xlsx"
)

// DuplicatePolicy defines how confirmed duplicate sample_ids are handled in create commits.
type DuplicatePolicy string

// Supported duplicate confirmation policies.
const (
	PolicySkip      DuplicatePolicy = "skip"
	PolicyOverwrite DuplicatePolicy = "overwrite"
)

const (
	maxXLSXUnzipBytes    int64 = 50 << 20
	maxXLSXUnzipXMLBytes int64 = 32 << 20
)

var (
	// ErrFileTooLarge indicates an uploaded file exceeds MaxFileBytes (413 FILE_TOO_LARGE).
	ErrFileTooLarge = errors.New("uploaded file exceeds maximum allowed size")
	// ErrInvalidFileFormat indicates an unsupported extension, empty/corrupt file, or missing headers.
	ErrInvalidFileFormat = errors.New("invalid import file format or missing required headers")
	// ErrValidation indicates an invalid mode, format, or request parameter.
	ErrValidation = errors.New("validation error")
)

// FailedRow describes a single row rejected during preview or commit.
type FailedRow struct {
	RowNumber   int               `json:"row_number"`
	SampleID    string            `json:"sample_id"`
	Code        string            `json:"code"`
	ImportError string            `json:"import_error"`
	RawRow      map[string]string `json:"raw_row"`
	Field       string            `json:"field,omitempty"`
	Value       string            `json:"value,omitempty"`
	Expected    []string          `json:"expected,omitempty"`
}

// MissingColumnsError is a readable file that lacks required columns.
type MissingColumnsError struct {
	Columns []string
}

func (e MissingColumnsError) Error() string {
	if len(e.Columns) == 1 && e.Columns[0] == "sample_id" {
		return ErrInvalidFileFormat.Error() + ": sample_id column is required"
	}
	return ErrInvalidFileFormat.Error() + ": missing columns: " + strings.Join(e.Columns, ", ")
}

func (e MissingColumnsError) Unwrap() error { return ErrInvalidFileFormat }

// rowFault is the first problem found in a data row.
type rowFault struct {
	code, message, field, value string
	expected                    []string
}

// ParsedToxin holds one validated mycotoxin value parsed from a file column.
type ParsedToxin struct {
	Code       string
	Value      string
	IsBelowLOD bool
}

// ParsedRow contains validated fields and toxin results extracted from one spreadsheet/CSV row.
type ParsedRow struct {
	ImportID        int64 // the import job the row belongs to, set by the worker
	RowNumber       int
	SampleID        string
	FoodFeedType    *string
	SubType         string
	Region          string
	Province        string
	District        string
	CollectionDate  *time.Time
	Purpose         *string
	SampleType      *string
	ProcessingType  *string
	ScreeningResult *string
	CollectedBy     *string
	AdditionalInfo  *string
	Results         []ParsedToxin
	BlankToxinCells int
	RawRow          map[string]string
}

var (
	utf8BOM = []byte{0xEF, 0xBB, 0xBF}

	createMetadataColumns = []string{
		"sample_id",
		"food_feed_type",
		"sub_type",
		"region",
		"province",
		"district",
		"collection_date",
		"purpose",
		"sample_type",
		"processing_type",
		"collected_by",
		"additional_info",
		"screening_result",
	}
	updateMetadataColumns = []string{
		"sample_id",
		"screening_result",
	}
)

func writeTemplate(w io.Writer, mode Mode, format TemplateFormat) error {
	var cols []string
	switch mode {
	case ModeCreate:
		cols = createMetadataColumns
	case ModeUpdate:
		cols = slices.Concat(updateMetadataColumns, samples.TemplateToxinCodes())
	default:
		return fmt.Errorf("%w: invalid mode %q", ErrValidation, mode)
	}
	switch format {
	case FormatCSV:
		if _, err := w.Write(utf8BOM); err != nil {
			return fmt.Errorf("write csv bom: %w", err)
		}
		cw := csv.NewWriter(w)
		_ = cw.Write(cols)
		cw.Flush()
		if err := cw.Error(); err != nil {
			return fmt.Errorf("flush csv template: %w", err)
		}
		return nil
	case FormatXLSX:
		return writeXLSXTemplate(w, cols, nil)
	default:
		return fmt.Errorf("%w: invalid format %q", ErrValidation, format)
	}
}

func writeXLSXTemplate(w io.Writer, cols, sampleIDs []string) error {
	f := excelize.NewFile()
	defer func() { _ = f.Close() }()
	_ = f.SetSheetRow("Sheet1", "A1", &cols)
	for i, id := range sampleIDs {
		_ = f.SetCellStr("Sheet1", fmt.Sprintf("A%d", i+2), id)
	}
	if _, err := f.WriteTo(w); err != nil {
		return fmt.Errorf("write xlsx template: %w", err)
	}
	return nil
}

type importFile struct {
	ext    string
	data   []byte
	sha256 [32]byte
}

// loadImportFile validates the upload size and preserves one copy of the input
// so validation and commit can each read the same bytes.
func loadImportFile(filename string, r io.Reader, mode Mode, maxBytes int64) (importFile, error) {
	if mode != ModeCreate && mode != ModeUpdate {
		return importFile{}, fmt.Errorf("%w: invalid mode %q", ErrValidation, mode)
	}
	ext := strings.ToLower(filepath.Ext(strings.TrimSpace(filename)))
	if ext != ".csv" && ext != ".xlsx" {
		return importFile{}, fmt.Errorf("%w: supported formats are .csv and .xlsx", ErrInvalidFileFormat)
	}

	data, err := io.ReadAll(io.LimitReader(r, maxBytes+1))
	if err != nil {
		return importFile{}, fmt.Errorf("read upload: %w", err)
	}
	if int64(len(data)) > maxBytes {
		return importFile{}, ErrFileTooLarge
	}
	if len(bytes.TrimSpace(data)) == 0 {
		return importFile{}, fmt.Errorf("%w: empty file", ErrInvalidFileFormat)
	}
	if ext == ".csv" {
		if err := boundCSVColumns(data); err != nil {
			return importFile{}, err
		}
	}
	return importFile{ext: ext, data: data, sha256: sha256.Sum256(data)}, nil
}

// boundCSVColumns prevents the CSV decoder from allocating unbounded field
// bookkeeping for a single record. The decoder still validates CSV syntax.
func boundCSVColumns(data []byte) error {
	line, start, fields, quoted := 1, 1, 1, false
	for _, ch := range data {
		switch {
		case ch == '"':
			quoted = !quoted
		case ch == ',' && !quoted:
			fields++
			if fields > excelize.MaxColumns {
				return fmt.Errorf("%w: CSV record at line %d exceeds %d columns", ErrInvalidFileFormat, start, excelize.MaxColumns)
			}
		case ch == '\n':
			line++
			if !quoted {
				start, fields = line, 1
			}
		}
	}
	return nil
}

// scan validates and emits each nonempty data row, without retaining the rows.
func (f importFile) scan(mode Mode, emit func(ParsedRow, *FailedRow) error) (int, error) {
	totalRows, _, err := f.scanWithHeader(mode, emit)
	return totalRows, err
}

// scanWithHeader is scan plus the ignored column names preview reports.
func (f importFile) scanWithHeader(mode Mode, emit func(ParsedRow, *FailedRow) error) (int, []string, error) {
	var (
		rowIdx, totalRows int
		row1              []string
		spec              headerSpec
		emitErr           error
	)
	seenIDs := make(map[string]int)

	processData := func(rowNum int, rec []string, workbook *workbookRow) error {
		totalRows++
		if len(spec.pendingUnnamed) != 0 {
			spec.recordUnnamedValues(rec)
		}
		parsed, failed := parseDataRow(rowNum, rec, &spec, mode, seenIDs, workbook)
		if failed == nil {
			seenIDs[strings.Clone(parsed.SampleID)] = rowNum
		}
		emitErr = emit(parsed, failed)
		return emitErr
	}

	err := forEachRecord(f.ext, f.data, func(rowNum int, rec []string, workbook *workbookRow) error {
		if emptyRecord(rec) {
			return nil
		}
		rowIdx++
		switch rowIdx {
		case 1:
			row1 = rec
			return nil
		case 2:
			var (
				twoRow  bool
				specErr error
			)
			spec, twoRow, specErr = buildHeaderSpec(row1, rec, mode)
			if specErr != nil {
				return specErr
			}
			if !twoRow {
				return processData(rowNum, rec, workbook)
			}
			return nil
		default:
			return processData(rowNum, rec, workbook)
		}
	})
	if emitErr != nil {
		return totalRows, nil, emitErr
	}
	if err != nil {
		if errors.Is(err, ErrInvalidFileFormat) {
			return 0, nil, err
		}
		return 0, nil, fmt.Errorf("%w: %w", ErrInvalidFileFormat, err)
	}
	if rowIdx == 0 {
		return 0, nil, fmt.Errorf("%w: missing header row", ErrInvalidFileFormat)
	}
	if rowIdx == 1 {
		var specErr error
		if spec, _, specErr = buildHeaderSpec(row1, nil, mode); specErr != nil {
			return 0, nil, specErr
		}
	}
	return totalRows, spec.ignoredColumnNames(), nil
}

// forEachRecord emits the file's rows without the quote that a CSV export puts before formula-like text.
// An exported CSV saved as XLSX still carries it, so both formats are read the same way.
func forEachRecord(ext string, data []byte, emit func(int, []string, *workbookRow) error) error {
	unquoted := func(row int, rec []string, workbook *workbookRow) error {
		for i, field := range rec {
			rec[i] = platform.UnescapeFormula(field)
		}
		return emit(row, rec, workbook)
	}
	if ext == ".csv" {
		return forEachCSVRecord(data, unquoted)
	}
	return forEachXLSXRecord(data, unquoted)
}

func forEachCSVRecord(data []byte, emit func(int, []string, *workbookRow) error) error {
	cr := csv.NewReader(bytes.NewReader(bytes.TrimPrefix(data, utf8BOM)))
	cr.FieldsPerRecord = -1
	for {
		rec, err := cr.Read()
		if errors.Is(err, io.EOF) {
			return nil
		}
		if err != nil {
			return err
		}
		line, _ := cr.FieldPos(0)
		if err := emit(line, rec, nil); err != nil {
			return err
		}
	}
}

func forEachXLSXRecord(data []byte, emit func(int, []string, *workbookRow) error) error {
	xf, err := excelize.OpenReader(bytes.NewReader(data), excelize.Options{
		RawCellValue:      true,
		UnzipSizeLimit:    maxXLSXUnzipBytes,
		UnzipXMLSizeLimit: maxXLSXUnzipXMLBytes,
	})
	if err != nil {
		return err
	}
	defer func() { _ = xf.Close() }()

	sheets := xf.GetSheetList()
	if len(sheets) == 0 {
		return errors.New("workbook has no sheets")
	}
	workbook := &workbookRow{file: xf, data: data}
	defer workbook.close()
	rows, err := xf.Rows(sheets[0])
	if err != nil {
		return err
	}
	defer func() { _ = rows.Close() }()

	for rowNum := 1; rows.Next(); rowNum++ {
		rec, err := rows.Columns(excelize.Options{RawCellValue: true})
		if err != nil {
			return err
		}
		if err := emit(rowNum, rec, workbook); err != nil {
			return err
		}
	}
	return rows.Error()
}

type colKind uint8

const (
	colIgnore colKind = iota
	colSampleID
	colFoodFeedType
	colSubType
	colRegion
	colProvince
	colDistrict
	colCollectionDate
	colPurpose
	colSampleType
	colProcessingType
	colCollectedBy
	colAdditionalInfo
	colScreeningResult
	colToxin
)

type columnDef struct {
	name            string
	title           string // of a sample detail: the header cell that named it, in either row
	kind            colKind
	repeated        bool // an earlier column holds the same field or toxin, and that one counts
	hasUnnamedValue bool
	toxinCode       string
}

type extraColumn struct {
	name     string
	hasValue bool
}

type headerSpec struct {
	cols           []columnDef
	ignoredColumns []string
	pendingUnnamed []int // standalone blank headings that have yet to show a value
	extraColumns   []extraColumn
	usedNames      map[string]struct{}
	sampleColumn   int
	toxinCount     int
	hasUpdatable   bool
}

var metadataAliases = map[string]colKind{
	"sampleid":               colSampleID,
	"samplecode":             colSampleID,
	"foodfeedtype":           colFoodFeedType,
	"foodorfeed":             colFoodFeedType,
	"foodfeed":               colFoodFeedType,
	"type":                   colFoodFeedType,
	"subtype":                colSubType,
	"commodity":              colSubType,
	"region":                 colRegion,
	"province":               colProvince,
	"district":               colDistrict,
	"collectiondate":         colCollectionDate,
	"dateofcollection":       colCollectionDate,
	"purpose":                colPurpose,
	"sampletype":             colSampleType,
	"processingtype":         colProcessingType,
	"collectedby":            colCollectedBy,
	"additionalinfo":         colAdditionalInfo,
	"screeningresult":        colScreeningResult,
	"result":                 colScreeningResult,
	"resultpositivenegative": colScreeningResult,
}

func buildHeaderSpec(row1, row2 []string, mode Mode) (headerSpec, bool, error) {
	twoRow := isTwoRowSubHeader(row1, row2)
	if !twoRow {
		row2 = nil
	}
	width := max(len(row1), len(row2))
	spec := headerSpec{cols: make([]columnDef, width), sampleColumn: -1, usedNames: make(map[string]struct{}, width)}
	seenToxins := make(map[string]struct{})
	var seen [colToxin + 1]bool
	sampleIDFallback := -1
	groupCode := ""
	coveredByGroup := false
	hasToxinGroup, hasFinalConcentration := false, false

	for i := range width {
		label, subLabel := cellAt(row1, i), cellAt(row2, i)
		if !validCellText(label) || !validCellText(subLabel) {
			return headerSpec{}, false, fmt.Errorf("%w: header column %d is not valid UTF-8 text", ErrInvalidFileFormat, i+1)
		}
		if label != "" {
			groupCode, _ = samples.ResolveToxinCode(label)
			coveredByGroup = twoRow
			hasToxinGroup = hasToxinGroup || groupCode != ""
		}
		def := resolveColumnDef(label, subLabel, groupCode, twoRow, &sampleIDFallback, i)
		if label == "" && subLabel == "" && !coveredByGroup {
			spec.pendingUnnamed = append(spec.pendingUnnamed, i)
		}
		def.name = diagnosticColumnName(spec.usedNames, def.name, i+1)
		switch def.kind {
		case colIgnore, colSampleID: // the last sample ID column counts, see findIgnored
		case colToxin:
			_, def.repeated = seenToxins[def.toxinCode]
			seenToxins[def.toxinCode] = struct{}{}
			hasFinalConcentration = hasFinalConcentration || subLabel != ""
		default:
			def.repeated = seen[def.kind]
		}
		seen[def.kind] = true
		spec.cols[i] = def
		if def.kind == colSampleID {
			spec.sampleColumn = i
		}
	}

	if !seen[colSampleID] && sampleIDFallback >= 0 {
		spec.cols[sampleIDFallback].kind = colSampleID
		spec.sampleColumn = sampleIDFallback
		seen[colSampleID] = true
	}

	if twoRow && hasToxinGroup && !hasFinalConcentration {
		return headerSpec{}, false, MissingColumnsError{Columns: []string{"Final Conc."}}
	}
	if missing := missingRequiredColumns(seen, mode); len(missing) > 0 {
		return headerSpec{}, false, MissingColumnsError{Columns: missing}
	}
	spec.toxinCount = len(seenToxins)
	spec.hasUpdatable = seen[colScreeningResult] || seen[colToxin]
	spec.ignoredColumns = findIgnored(spec, row1, twoRow, mode)
	return spec, twoRow, nil
}

// findIgnored returns the titles, as written and in file order, that hold values this mode does not import: nothing under
// the title is used, or a field, toxin or sample ID is there again and only one column of it counts. In a two-row machine file a
// title covers several columns; the retention time beside an imported concentration and the run details under the sample
// title are left out, because no result is lost with them.
func findIgnored(spec headerSpec, titles []string, twoRow bool, mode Mode) []string {
	ignored := []string{}
	title, used, repeated, place := "", false, false, 0
	report := func() {
		if title != "" && (!used || repeated) {
			ignored = slices.Insert(ignored, place, title)
		}
	}
	for i, def := range spec.cols {
		if label := cellAt(titles, i); !twoRow || (label != "" && label != title) {
			report()
			title, repeated, place = label, false, len(ignored)
			used = twoRow && isSampleHeaderGroup(label)
		}
		if def.repeated && def.kind != colToxin && def.importedIn(mode) {
			// Named by itself: in a two-row file the title above it also covers columns that are used.
			ignored = append(ignored, def.title)
			used = used || def.title == title
			continue
		}
		// The last sample ID column is the one in use; an earlier one is lost with its title, like a toxin that is there again.
		lostID := def.kind == colSampleID && i != spec.sampleColumn
		if def.repeated && def.kind == colToxin || lostID && isSampleHeaderGroup(title) {
			repeated = true
			continue
		}
		used = used || def.importedIn(mode) && !lostID
	}
	report()
	return ignored
}

func (d columnDef) importedIn(mode Mode) bool {
	switch d.kind {
	case colIgnore:
		return false
	case colSampleID, colScreeningResult, colToxin:
		return true
	default:
		return mode == ModeCreate
	}
}

func diagnosticColumnName(used map[string]struct{}, name string, column int) string {
	for candidate := name; ; column++ {
		if _, exists := used[candidate]; !exists {
			used[candidate] = struct{}{}
			return candidate
		}
		candidate = fmt.Sprintf("%s [%d]", name, column)
	}
}

func unnamedColumnName(column int) string {
	return fmt.Sprintf("col_%d", column)
}

func (s *headerSpec) recordUnnamedValues(rec []string) {
	s.pendingUnnamed = slices.DeleteFunc(s.pendingUnnamed, func(i int) bool {
		if cellAt(rec, i) == "" {
			return false
		}
		s.cols[i].hasUnnamedValue = true
		return true
	})
}

func (s *headerSpec) recordExtraCell(i int, value string) string {
	extraIndex := i - len(s.cols)
	if extraIndex == len(s.extraColumns) {
		column := i + 1
		name := diagnosticColumnName(s.usedNames, unnamedColumnName(column), column)
		s.extraColumns = append(s.extraColumns, extraColumn{name: name})
	}
	extra := &s.extraColumns[extraIndex]
	extra.hasValue = extra.hasValue || strings.TrimSpace(value) != ""
	return extra.name
}

func (s *headerSpec) ignoredColumnNames() []string {
	ignored := s.ignoredColumns
	for _, def := range s.cols {
		if def.hasUnnamedValue {
			ignored = append(ignored, def.name)
		}
	}
	for _, extra := range s.extraColumns {
		if extra.hasValue {
			ignored = append(ignored, extra.name)
		}
	}
	return ignored
}

func cellAt(row []string, i int) string {
	if i < len(row) {
		return strings.TrimSpace(row[i])
	}
	return ""
}

// emptyRecord reports a row whose cells are all empty after strings.TrimSpace.
func emptyRecord(rec []string) bool {
	return !slices.ContainsFunc(rec, func(c string) bool { return strings.TrimSpace(c) != "" })
}

func resolveColumnDef(r1, r2, groupCode string, twoRow bool, sampleIDFallback *int, idx int) columnDef {
	displayName := cmp.Or(r1, r2, unnamedColumnName(idx+1))
	n1 := samples.NormalizeHeaderToken(r1)
	n2 := samples.NormalizeHeaderToken(r2)

	if twoRow {
		if def, matched := resolveTwoRowColumnDef(r1, r2, n2, displayName, groupCode); matched {
			return def
		}
	}
	if n1 == "sample" && *sampleIDFallback < 0 {
		*sampleIDFallback = idx
	}
	if kind, ok := metadataAliases[n1]; ok {
		return columnDef{name: displayName, title: r1, kind: kind}
	}
	if code, ok := samples.ResolveToxinCode(r1); ok {
		return columnDef{name: displayName, kind: colToxin, toxinCode: code}
	}
	return columnDef{name: displayName, kind: colIgnore}
}

// In 2-row LC-MS/MS headers, row 2 disambiguates sub-columns under a toxin or sample group.
func resolveTwoRowColumnDef(r1, r2, n2, displayName, groupCode string) (columnDef, bool) {
	switch n2 {
	case "acqdatetime", "acqdate", "datetime", "analyzedat":
		return columnDef{name: displayName, kind: colIgnore}, true
	}
	if kind, ok := metadataAliases[n2]; ok {
		return columnDef{name: displayName, title: r2, kind: kind}, true
	}
	if n2 == "name" && isSampleHeaderGroup(r1) {
		return columnDef{name: displayName, kind: colSampleID}, true
	}
	// The first cell of a merged instrument heading holds the compound
	// name. Its blank continuation can still hold the concentration below.
	finalConcentration := samples.IsFinalConcentrationHeader(n2)
	if r1 == "" && finalConcentration && groupCode != "" {
		return columnDef{name: groupCode + " " + displayName, kind: colToxin, toxinCode: groupCode}, true
	}
	if code, ok := samples.ResolveToxinCode(r1); ok {
		if r2 == "" || finalConcentration {
			return columnDef{name: displayName, kind: colToxin, toxinCode: code}, true
		}
		return columnDef{name: displayName, kind: colIgnore}, true
	}
	return columnDef{}, false
}

// isSampleHeaderGroup reports whether a title is a blank continuation or a sample heading.
func isSampleHeaderGroup(title string) bool {
	if title == "" {
		return true
	}
	token := samples.NormalizeHeaderToken(title)
	return token == "sample" || metadataAliases[token] == colSampleID
}

// isTwoRowSubHeader recognizes the second heading row by its shape: labels under the
// titles, never a number under a toxin. A label it cannot place still marks the row,
// so that a retention time is refused instead of stored as a concentration.
func isTwoRowSubHeader(top, bottom []string) bool {
	var sampleLabel, verticalSampleLabel, instrumentLabel, toxinLabel, twoTexts bool
	var title string
	var toxinGroup, startsWithText, groupLabel bool
	for i := range bottom {
		label, cell := cellAt(top, i), cellAt(bottom, i)
		sub := samples.NormalizeHeaderToken(cell)
		newGroup := label != "" && label != title
		if newGroup {
			title = label
			_, toxinGroup = samples.ResolveToxinCode(title)
		}
		if toxinGroup {
			toxin, err := samples.ParseToxinCell(cell)
			if err == nil && !toxin.IsBelowLOD {
				return false
			}
			// A mark for a missing value or the title once more is a row to report, not a label.
			isLabel := err != nil && !isNoValue(cell) && !strings.EqualFold(cell, title)
			if newGroup {
				startsWithText, groupLabel = err != nil, false
			}
			groupLabel = groupLabel || isLabel
			toxinLabel = toxinLabel || isLabel
			twoTexts = twoTexts || err != nil && groupLabel && startsWithText && !newGroup
			continue
		}
		if isSampleHeaderGroup(title) && (sub == "name" || metadataAliases[sub] == colSampleID) {
			sampleLabel = true
		}
		group := samples.NormalizeHeaderToken(label)
		if metadataAliases[group] == colSampleID && sub == "" {
			verticalSampleLabel = true
		}
		// A machine file without toxin results is known by its run details.
		if group == "sample" && (samples.IsFinalConcentrationHeader(sub) || sub == "acqdatetime") {
			instrumentLabel = true
		}
	}
	return twoTexts || (sampleLabel || verticalSampleLabel) && toxinLabel || sampleLabel && instrumentLabel
}

// isNoValue tells a mark that people and spreadsheets write for a missing value from a label.
func isNoValue(cell string) bool {
	if strings.HasPrefix(cell, "#") || !strings.ContainsFunc(cell, unicode.IsLetter) {
		return true
	}
	switch strings.ToLower(cell) {
	case "n/a", "na", "n.a.", "nan", "null", "none", "undefined":
		return true
	}
	return false
}

func validCellText(val string) bool {
	return utf8.ValidString(val) && !strings.ContainsRune(val, '\x00')
}

func parseDataRow(rowNum int, rec []string, spec *headerSpec, mode Mode, seenIDs map[string]int, workbook *workbookRow) (ParsedRow, *FailedRow) {
	rawRow := make(map[string]string, max(len(spec.cols), len(rec)))
	out := ParsedRow{
		RowNumber: rowNum,
		SampleID:  cellAt(rec, spec.sampleColumn),
		RawRow:    rawRow,
	}
	var fault rowFault

	setErr := func(next rowFault) {
		if fault.code == "" {
			fault = next
		}
	}

	if workbook == nil && len(rec) != len(spec.cols) {
		setErr(rowFault{
			code: "INVALID_COLUMN_COUNT", message: fmt.Sprintf("CSV row has %d columns, expected %d", len(rec), len(spec.cols)),
			value: strconv.Itoa(len(rec)), expected: []string{strconv.Itoa(len(spec.cols))},
		})
	}
	for i, val := range rec {
		if !validCellText(val) {
			field := unnamedColumnName(i + 1)
			if i < len(spec.cols) {
				field = spec.cols[i].name
			}
			setErr(rowFault{
				code: "INVALID_TEXT", message: fmt.Sprintf("column %d is not valid UTF-8 text or contains a NUL byte", i+1),
				field: field,
			})
		}
		if i >= len(spec.cols) {
			rawRow[spec.recordExtraCell(i, val)] = val
		}
	}

	for i, def := range spec.cols {
		val := cellAt(rec, i)
		rawRow[def.name] = val
		if !def.importedIn(mode) || def.repeated && def.kind != colToxin {
			continue
		}
		applyColumnCell(def, val, rowNum, i+1, workbook, &out, spec.toxinCount, setErr)
	}

	validateParsedRow(mode, &out, spec.hasUpdatable, seenIDs, setErr)

	if fault.code != "" {
		return ParsedRow{}, &FailedRow{
			RowNumber:   rowNum,
			SampleID:    out.SampleID,
			Code:        fault.code,
			ImportError: fault.message,
			RawRow:      rawRow,
			Field:       fault.field,
			Value:       fault.value,
			Expected:    fault.expected,
		}
	}
	return out, nil
}

func applyColumnCell(
	def columnDef,
	val string,
	rowNum, colNum int,
	workbook *workbookRow,
	out *ParsedRow,
	toxinCount int,
	setErr func(rowFault),
) {
	switch def.kind {
	case colIgnore, colSampleID, colScreeningResult, colToxin:
	default:
		val = blankDetailMarker(val)
	}
	switch def.kind {
	case colIgnore, colSampleID:
	case colFoodFeedType:
		assignOptionalEnum(val, "food_feed_type", samples.ValidFoodFeed, &out.FoodFeedType, setErr)
	case colSubType:
		out.SubType = val
	case colRegion:
		out.Region = val
	case colProvince:
		out.Province = val
	case colDistrict:
		out.District = val
	case colCollectionDate:
		assignOptionalDate(val, rowNum, colNum, workbook, &out.CollectionDate, setErr)
	case colPurpose:
		assignOptionalEnum(val, "purpose", samples.ValidPurpose, &out.Purpose, setErr)
	case colSampleType:
		assignOptionalEnum(val, "sample_type", samples.ValidSampleType, &out.SampleType, setErr)
	case colProcessingType:
		assignOptionalEnum(val, "processing_type", samples.ValidProcessing, &out.ProcessingType, setErr)
	case colCollectedBy:
		assignOptionalText(val, 255, "collected_by", &out.CollectedBy, setErr)
	case colAdditionalInfo:
		assignOptionalText(val, 4096, "additional_info", &out.AdditionalInfo, setErr)
	case colScreeningResult:
		assignOptionalEnum(val, "screening_result", samples.ValidScreening, &out.ScreeningResult, setErr)
	case colToxin:
		appendParsedToxin(def, val, out, toxinCount, setErr)
	}
}

func assignOptionalDate(val string, rowNum, colNum int, workbook *workbookRow, dst **time.Time, setErr func(rowFault)) {
	if val == "" {
		return
	}
	parsedDate, err := parseCollectionDate(val, rowNum, colNum, workbook)
	if err != nil {
		setErr(rowFault{
			code: "INVALID_DATE", message: fmt.Sprintf("collection_date %q must match YYYY-MM-DD", val),
			field: "collection_date", value: val, expected: []string{"2023-05-04"},
		})
		return
	}
	*dst = &parsedDate
}

func appendParsedToxin(def columnDef, val string, out *ParsedRow, toxinCount int, setErr func(rowFault)) {
	cell, err := samples.ParseToxinCell(val)
	if err != nil {
		setErr(rowFault{
			code: "INVALID_TOXIN_VALUE", message: fmt.Sprintf("invalid %s concentration %q", def.toxinCode, val),
			field: def.toxinCode, value: val, expected: []string{"number", "<LOD", "ND"},
		})
		return
	}
	// Repeated columns must still pass validation, but only the first contributes a result.
	if def.repeated {
		return
	}
	if out.Results == nil {
		out.Results = make([]ParsedToxin, 0, toxinCount)
	}
	if val == "" {
		out.BlankToxinCells++
	}
	out.Results = append(out.Results, ParsedToxin{
		Code:       def.toxinCode,
		Value:      cell.Value,
		IsBelowLOD: cell.IsBelowLOD,
	})
}

func validateParsedRow(mode Mode, out *ParsedRow, hasUpdatable bool, seenIDs map[string]int, setErr func(rowFault)) {
	switch {
	case out.SampleID == "":
		setErr(rowFault{code: "MISSING_REQUIRED_FIELD", message: "sample_id is required", field: "sample_id"})
	case utf8.RuneCountInString(out.SampleID) > 64:
		setErr(rowFault{code: "VALIDATION_ERROR", message: "sample_id exceeds 64 characters", field: "sample_id", value: out.SampleID, expected: []string{"64"}})
	case strings.HasPrefix(strings.ToUpper(out.SampleID), "TEST-"):
		setErr(rowFault{code: "RESERVED_SAMPLE_ID", message: "TEST- prefix is reserved for test samples", field: "sample_id", value: out.SampleID})
	default:
		if firstRow, dup := seenIDs[out.SampleID]; dup {
			setErr(rowFault{
				code: "DUPLICATE_IN_FILE", message: fmt.Sprintf("duplicate sample_id %q already seen at row %d", out.SampleID, firstRow),
				field: "sample_id", value: out.SampleID, expected: []string{strconv.Itoa(firstRow)},
			})
		}
	}

	if mode == ModeCreate {
		validateRequiredText(out.SubType, "sub_type", 100, setErr)
		if utf8.RuneCountInString(out.Region) > 100 {
			setErr(rowFault{code: "VALIDATION_ERROR", message: "region exceeds 100 characters", field: "region", value: out.Region, expected: []string{"100"}})
		}
		validateRequiredText(out.Province, "province", 100, setErr)
		canonicalizeLocation(out, setErr)
		if utf8.RuneCountInString(out.District) > 100 {
			setErr(rowFault{code: "VALIDATION_ERROR", message: "district exceeds 100 characters", field: "district", value: out.District, expected: []string{"100"}})
		}
		return
	}

	if !hasUpdatable {
		setErr(rowFault{code: "NO_UPDATABLE_FIELDS", message: "update file must contain screening_result or at least one toxin column"})
	}
}

func validateRequiredText(val, field string, maxLen int, setErr func(rowFault)) {
	if val == "" {
		setErr(rowFault{code: "MISSING_REQUIRED_FIELD", message: field + " is required", field: field})
		return
	}
	if utf8.RuneCountInString(val) > maxLen {
		setErr(rowFault{
			code: "VALIDATION_ERROR", message: fmt.Sprintf("%s exceeds %d characters", field, maxLen),
			field: field, value: val, expected: []string{strconv.Itoa(maxLen)},
		})
	}
}

// canonicalizeLocation applies the same region/province rule as the sample form and stores canonical names.
// setErr keeps a row's first error, so an earlier missing-field error is never replaced.
func canonicalizeLocation(out *ParsedRow, setErr func(rowFault)) {
	prov, issue := locations.Validate(out.Region, out.Province)
	if issue != nil {
		fault := rowFault{code: issue.Code, message: issue.Message, field: issue.Field}
		if issue.Field == "province" {
			fault.value = out.Province
		} else {
			fault.value = out.Region
			if p, ok := locations.Lookup(out.Province); ok {
				fault.expected = []string{p.Region}
			}
		}
		setErr(fault)
		return
	}
	out.Region, out.Province = prov.Region, prov.Name
}

// blankDetailMarker treats '-', 'null', 'undefined' and blank sample-detail cells as empty, in any case.
// sample_id, screening_result and toxin cells keep those markers: '-' may mean a negative screen, and a toxin
// that was not tested is not <LOD.
func blankDetailMarker(val string) string {
	switch strings.ToLower(val) {
	case "", "-", "null", "undefined":
		return ""
	}
	return val
}

func assignOptionalEnum(val, field string, allowed []string, dst **string, setErr func(rowFault)) {
	if val == "" {
		return
	}
	norm := strings.ToLower(val)
	if !slices.Contains(allowed, norm) {
		setErr(rowFault{
			code: "INVALID_ENUM", message: fmt.Sprintf("invalid %s %q", field, val),
			field: field, value: val, expected: slices.Clone(allowed),
		})
		return
	}
	*dst = &norm
}

func assignOptionalText(val string, maxLen int, field string, dst **string, setErr func(rowFault)) {
	if val == "" {
		return
	}
	if utf8.RuneCountInString(val) > maxLen {
		setErr(rowFault{
			code: "VALIDATION_ERROR", message: fmt.Sprintf("%s exceeds %d characters", field, maxLen),
			field: field, value: val, expected: []string{strconv.Itoa(maxLen)},
		})
		return
	}
	*dst = &val
}

func missingRequiredColumns(seen [colToxin + 1]bool, mode Mode) []string {
	var missing []string
	if !seen[colSampleID] {
		missing = append(missing, "sample_id")
	}
	if mode == ModeCreate {
		if !seen[colSubType] {
			missing = append(missing, "sub_type")
		}
		if !seen[colProvince] {
			missing = append(missing, "province")
		}
	}
	return missing
}
