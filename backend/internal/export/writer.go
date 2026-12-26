// Package export implements server-side streaming CSV and XLSX sample export
// with RBAC scope enforcement, exact decimal preservation, <LOD rendering, and audit logging.
package export

import (
	"encoding/csv"
	"fmt"
	"io"
	"math"
	"slices"
	"strconv"
	"strings"

	"github.com/xuri/excelize/v2"

	"github.com/agriscan-pro/agriscan/backend/internal/platform"
)

// Format selects the file format produced by GET /api/v1/samples/export.
type Format string

// Supported export formats.
const (
	FormatCSV  Format = "csv"
	FormatXLSX Format = "xlsx"
)

// BelowLODText is the canonical string representation for results marked is_below_lod.
const BelowLODText = "<LOD"

const minExcelPositive = 0x1p-1022

var (
	utf8BOM = []byte{0xEF, 0xBB, 0xBF}

	metadataColumns = [16]string{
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
		"status",
		"recorded_by",
		"received_at",
	}
)

// Row represents one streamed sample record and its latest mycotoxin results.
type Row struct {
	Meta   [len(metadataColumns)]string
	Codes  []string // the toxins of the sample, as stored
	Values []string // the result of each: an exact base-10 number or BelowLODText
}

// toxinColumns says in which column of the file each toxin stands.
type toxinColumns map[string]int

func newToxinColumns(toxins []string) toxinColumns {
	columns := make(toxinColumns, len(toxins))
	for i, code := range toxins {
		columns[code] = len(metadataColumns) + i
	}
	return columns
}

// of finds the column of a stored code. Few codes are not in the form of the header, so SQL does not bring all of them into it.
func (c toxinColumns) of(stored string) (int, bool) {
	column, ok := c[stored]
	if !ok {
		column, ok = c[strings.ToUpper(strings.TrimSpace(stored))]
	}
	return column, ok
}

type rowWriter interface {
	WriteRow(Row) error
	Close() error
}

type csvRowWriter struct {
	cw      *csv.Writer
	columns toxinColumns
	buf     []string
}

func newCSVRowWriter(w io.Writer, toxins []string) (*csvRowWriter, error) {
	if _, err := w.Write(utf8BOM); err != nil {
		return nil, fmt.Errorf("write csv bom: %w", err)
	}
	header := slices.Concat(metadataColumns[:], toxins)
	cw := csv.NewWriter(w)
	_ = cw.Write(header)
	return &csvRowWriter{
		cw:      cw,
		columns: newToxinColumns(toxins),
		buf:     make([]string, len(header)),
	}, nil
}

func (w *csvRowWriter) WriteRow(r Row) error {
	clear(w.buf)
	for i, v := range r.Meta {
		w.buf[i] = platform.EscapeFormula(v)
	}
	for i, code := range r.Codes {
		if column, ok := w.columns.of(code); ok {
			w.buf[column] = r.Values[i]
		}
	}
	return w.cw.Write(w.buf)
}

func (w *csvRowWriter) Close() error {
	w.cw.Flush()
	if err := w.cw.Error(); err != nil {
		return fmt.Errorf("flush csv: %w", err)
	}
	return nil
}

type xlsxRowWriter struct {
	file     *excelize.File
	sw       *excelize.StreamWriter
	columns  toxinColumns
	rowNum   int
	buf      []any
	openSink func() io.Writer
}

func newXLSXRowWriter(toxins []string, openSink func() io.Writer) *xlsxRowWriter {
	f := excelize.NewFile()
	sw, _ := f.NewStreamWriter("Sheet1")
	headerCols := slices.Concat(metadataColumns[:], toxins)
	header := make([]any, len(headerCols))
	for i, col := range headerCols {
		header[i] = col
	}
	_ = sw.SetRow("A1", header)
	return &xlsxRowWriter{
		file:     f,
		sw:       sw,
		columns:  newToxinColumns(toxins),
		rowNum:   1,
		buf:      make([]any, len(headerCols)),
		openSink: openSink,
	}
}

func (w *xlsxRowWriter) WriteRow(r Row) error {
	w.rowNum++
	clear(w.buf) // The stream writer skips nil cells.
	for i, v := range r.Meta {
		if v != "" {
			w.buf[i] = v
		}
	}
	for i, code := range r.Codes {
		if column, ok := w.columns.of(code); ok {
			w.buf[column] = excelNumericOrText(r.Values[i])
		}
	}
	if err := w.sw.SetRow("A"+strconv.Itoa(w.rowNum), w.buf); err != nil {
		return fmt.Errorf("write xlsx row %d: %w", w.rowNum, err)
	}
	return nil
}

func (w *xlsxRowWriter) Close() error {
	defer func() { _ = w.file.Close() }()
	if err := w.sw.Flush(); err != nil {
		return fmt.Errorf("flush xlsx stream: %w", err)
	}
	if _, err := w.file.WriteTo(w.openSink()); err != nil {
		return fmt.Errorf("write xlsx: %w", err)
	}
	return nil
}

// excelNumericOrText returns a float64 when val is a non-negative, non-subnormal,
// non-negative-zero Excel number with at most 15 significant digits whose plain decimal
// IEEE-754 representation matches val identically; otherwise it preserves val as text.
func excelNumericOrText(val string) any {
	if val == BelowLODText {
		return val // most results of a file: not worth the error that ParseFloat would build
	}
	f, err := strconv.ParseFloat(val, 64)
	if err != nil || math.IsNaN(f) || math.IsInf(f, 0) || math.Signbit(f) || (f != 0 && f < minExcelPositive) {
		return val
	}
	if len(strings.TrimLeft(strings.ReplaceAll(val, ".", ""), "0")) > 15 {
		return val
	}
	if strconv.FormatFloat(f, 'f', -1, 64) != val {
		return val
	}
	return f
}
