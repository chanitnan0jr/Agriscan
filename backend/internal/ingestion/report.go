package ingestion

import (
	"bufio"
	"bytes"
	"compress/gzip"
	"encoding/json"
	"io"
)

// emptyReport stands in for the report of a job that has not ended.
var emptyReport = packReport([]string{}, nil)

// packReport keeps what a job could not save as gzip of {"unmatched_sample_ids": [...], "failed_rows": [...]}. The rows
// repeat their column names and reasons, so even a file where every row fails becomes small.
func packReport(unmatched []string, failed []FailedRow) []byte {
	var out bytes.Buffer
	gz := gzip.NewWriter(&out)
	_ = writeReport(gz, unmatched, failed) // a buffer accepts every write
	_ = gz.Close()
	return out.Bytes()
}

func writeReport(w io.Writer, unmatched []string, failed []FailedRow) error {
	buf := bufio.NewWriter(w)
	ids, _ := json.Marshal(unmatched)
	_, _ = buf.WriteString(`{"unmatched_sample_ids":`)
	_, _ = buf.Write(ids)
	return writeFailedRows(buf, failed)
}

// writeFailedRows ends a JSON object whose earlier members are already in buf, encoding one row at a time.
func writeFailedRows(buf *bufio.Writer, failed []FailedRow) error {
	enc := json.NewEncoder(buf)
	_, _ = buf.WriteString(`,"failed_rows":[`)
	for i := range failed {
		if i != 0 {
			_ = buf.WriteByte(',')
		}
		if err := enc.Encode(&failed[i]); err != nil {
			return err
		}
	}
	_, _ = buf.WriteString("]}\n")
	return buf.Flush()
}

// writeJobDetail writes job and its packed report as one JSON object without holding the unpacked report in memory.
func writeJobDetail(w io.Writer, job Job, packed []byte) error {
	if packed == nil {
		packed = emptyReport
	}
	report, err := gzip.NewReader(bytes.NewReader(packed))
	if err != nil {
		return err
	}
	fields, _ := json.Marshal(job)
	fields[len(fields)-1] = ',' // instead of the closing brace: the report's members follow
	if _, err := w.Write(fields); err != nil {
		return err
	}
	_, _ = io.CopyN(io.Discard, report, 1) // its opening brace
	_, err = io.Copy(w, report)            // #nosec G110 -- packReport wrote it from an upload of bounded size
	return err
}
