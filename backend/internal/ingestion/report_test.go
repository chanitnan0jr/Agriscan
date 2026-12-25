package ingestion

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"testing"
)

func TestPackedReportReadsBackWhole(t *testing.T) {
	t.Parallel()
	failed := []FailedRow{
		{RowNumber: 2, SampleID: "ไทย-1", Code: "INVALID_DATE", ImportError: `bad "date" <x>`, RawRow: map[string]string{"collection_date": "31/12"}},
		{RowNumber: 9, SampleID: "LAB-9", Code: "INTERNAL_ERROR"},
	}
	for _, tc := range []struct {
		name          string
		packed        []byte
		wantUnmatched int
		wantFailed    int
	}{
		{"rows", packReport([]string{"A", "B"}, failed), 2, 2},
		{"nothing to report", packReport([]string{}, nil), 0, 0},
		{"job not ended", nil, 0, 0},
	} {
		var out bytes.Buffer
		if err := writeJobDetail(&out, Job{ID: 7, Filename: "a.csv"}, tc.packed); err != nil {
			t.Fatalf("%s: %v", tc.name, err)
		}
		var got struct {
			ID         int64       `json:"id"`
			Filename   string      `json:"filename"`
			Unmatched  []string    `json:"unmatched_sample_ids"`
			FailedRows []FailedRow `json:"failed_rows"`
		}
		if err := json.Unmarshal(out.Bytes(), &got); err != nil {
			t.Fatalf("%s: %v in %s", tc.name, err, out.String())
		}
		if got.ID != 7 || got.Filename != "a.csv" || got.Unmatched == nil || got.FailedRows == nil ||
			len(got.Unmatched) != tc.wantUnmatched || len(got.FailedRows) != tc.wantFailed {
			t.Errorf("%s: %+v, want empty lists rather than null", tc.name, got)
		}
		if tc.wantFailed > 0 && (got.FailedRows[0].SampleID != "ไทย-1" || got.FailedRows[0].ImportError != failed[0].ImportError || got.FailedRows[0].RawRow["collection_date"] != "31/12") {
			t.Errorf("%s: first row = %+v", tc.name, got.FailedRows[0])
		}
	}
}

func TestPackedReportOfManyRowsIsSmall(t *testing.T) {
	t.Parallel()
	failed := make([]FailedRow, 20_000)
	for i := range failed {
		id := fmt.Sprintf("LAB-2026-%06d", i)
		failed[i] = FailedRow{RowNumber: i + 2, SampleID: id, Code: "INVALID_TOXIN_VALUE", ImportError: "AFB1 is not a number", RawRow: map[string]string{"sample_id": id, "AFB1": "x"}}
	}
	plain, err := json.Marshal(failed)
	if err != nil {
		t.Fatal(err)
	}
	if packed := packReport([]string{}, failed); len(packed)*5 > len(plain) {
		t.Fatalf("packed %d bytes from %d, want at most a fifth", len(packed), len(plain))
	}
}

type brokenWriter struct{ after int }

var errBrokenWriter = errors.New("client left")

func (w *brokenWriter) Write(p []byte) (int, error) {
	if w.after -= len(p); w.after < 0 {
		return 0, errBrokenWriter
	}
	return len(p), nil
}

func TestWriteJobDetailErrors(t *testing.T) {
	t.Parallel()
	packed := packReport([]string{strings.Repeat("A", 64<<10)}, nil)
	for _, after := range []int{0, 2000} { // gone before the job, and gone inside the report
		if err := writeJobDetail(&brokenWriter{after: after}, Job{}, packed); !errors.Is(err, errBrokenWriter) {
			t.Errorf("client gone after %d bytes: %v", after, err)
		}
	}
	if err := writeJobDetail(&bytes.Buffer{}, Job{}, []byte("not gzip")); err == nil {
		t.Error("a damaged report must be an error")
	}
	rows := []FailedRow{{ImportError: strings.Repeat("x", 64<<10)}, {ImportError: "next"}}
	if err := writeReport(&brokenWriter{after: 10}, []string{}, rows); !errors.Is(err, errBrokenWriter) {
		t.Errorf("writer broken in the rows: %v", err)
	}
}
