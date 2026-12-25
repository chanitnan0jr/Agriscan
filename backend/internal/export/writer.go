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

// Cell holds a single persisted mycotoxin result formatted as an exact base-10 string.
type Cell struct {
	Value      string `json:"value"`
	IsBelowLOD bool   `json:"is_below_lod"`
}

// Row represents one streamed sample record and its latest mycotoxin results.
type Row struct {
	Meta    [len(metadataColumns)]string
	Results map[string]Cell
}

type rowWriter interface {
	WriteRow(Row) error
	Close() error
}

type csvRowWriter struct {
	cw     *csv.Writer
	toxins []string
	buf    []string
}

func newCSVRowWriter(w io.Writer, toxins []string) (*csvRowWriter, error) {
	if _, err := w.Write(utf8BOM); err != nil {
		return nil, fmt.Errorf("write csv bom: %w", err)
	}
	header := slices.Concat(metadataColumns[:], toxins)
	cw := csv.NewWriter(w)
	_ = cw.Write(header)
	return &csvRowWriter{
		cw:     cw,
		toxins: toxins,
		buf:    make([]string, len(metadataColumns)+len(toxins)),
	}, nil
}

func (w *csvRowWriter) WriteRow(r Row) error {
	for i, v := range r.Meta {
		w.buf[i] = platform.EscapeFormula(v)
	}
	for i, code := range w.toxins {
		if cell := r.Results[code]; cell.IsBelowLOD {
			w.buf[len(r.Meta)+i] = BelowLODText
		} else {
			w.buf[len(r.Meta)+i] = cell.Value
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
	toxins   []string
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
		toxins:   toxins,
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
	for i, code := range w.toxins {
		if cell := r.Results[code]; cell.IsBelowLOD {
			w.buf[len(r.Meta)+i] = BelowLODText
		} else if cell.Value != "" {
			w.buf[len(r.Meta)+i] = excelNumericOrText(cell.Value)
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
