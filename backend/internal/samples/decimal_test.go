package samples

import (
	"errors"
	"regexp"
	"strings"
	"testing"
)

func TestParseToxinCell(t *testing.T) {
	t.Parallel()

	cases := []struct {
		raw      string
		wantVal  string
		wantLOD  bool
		wantFail bool
	}{
		// Below LOD sentinels (Q4).
		{"", "0", true, false},
		{"   ", "0", true, false},
		{"LOD", "0", true, false},
		{"lod", "0", true, false},
		{"<LOD", "0", true, false},
		{"< LoD", "0", true, false},
		{"nd", "0", true, false},
		{"BDL", "0", true, false},
		{"<0.5", "0", true, false},
		{"< 2.5e-4", "0", true, false},
		{"<", "", false, true},
		{"<no result", "", false, true},
		{"<-3", "", false, true},
		{"<NaN", "", false, true},

		// Explicit numeric zeroes preserve IsBelowLOD: false.
		{"0", "0", false, false},
		{"0.0", "0", false, false},
		{"+0", "0", false, false},
		{"0e5", "0", false, false},

		// Exact decimal values (zero float64 rounding drift).
		{"7.5", "7.5", false, false},
		{"7.500", "7.5", false, false},
		{"+7.00", "7", false, false},
		{"500", "500", false, false},
		{"0.00001", "0.00001", false, false},
		{"1e-5", "0.00001", false, false},
		{"1e+0", "1", false, false},
		{"1.5E+3", "1500", false, false},
		{"1500e-2", "15", false, false},
		{"1,000e-3", "1", false, false},
		{"1,250.50", "1250.5", false, false},
		{"123,456", "123456", false, false},
		{".25", "0.25", false, false},
		{strings.Repeat("9", 100), strings.Repeat("9", 100), false, false},
		{"1e-99", "0." + strings.Repeat("0", 98) + "1", false, false},
		{"1e99", "1" + strings.Repeat("0", 99), false, false},

		// Rejected inputs.
		{"+", "", false, true},
		{"-0", "", false, true},
		{"-0.0", "", false, true},
		{"-1", "", false, true},
		{"NaN", "", false, true},
		{"Inf", "", false, true},
		{"abc", "", false, true},
		{"1.2.3", "", false, true},
		{"1.2,3", "", false, true},
		{",5", "", false, true},
		{"1,,2", "", false, true},
		{"12,34", "", false, true},
		// A comma typed for the decimal point must not turn 0.005 into 5.
		{"0,005", "", false, true},
		{"0,500", "", false, true},
		{"01,000", "", false, true},
		// After "<" the number is not stored, so there the decimal comma cannot change a value.
		{"<0,005", "0", true, false},
		{"< 0,5", "0", true, false},
		{"<0,005,5", "", false, true},
		{"<0,abc", "", false, true},
		{"1234,567", "", false, true},
		{"1e", "", false, true},
		{"1ee2", "", false, true},
		{"1e 2", "", false, true},
		{"1e100", "", false, true},
		{"1e-100", "", false, true},
		{"1e201", "", false, true},
		{"1e-201", "", false, true},
		{"1e999999999999", "", false, true},
		{".", "", false, true},
		{strings.Repeat("1", 101), "", false, true},
		{strings.Repeat("0", 100) + "1", "", false, true},
	}

	for _, tc := range cases {
		got, err := ParseToxinCell(tc.raw)
		if tc.wantFail {
			if !errors.Is(err, ErrInvalidToxinValue) {
				t.Errorf("ParseToxinCell(%q) expected ErrInvalidToxinValue, got (%+v, %v)", tc.raw, got, err)
			}
			continue
		}
		if err != nil {
			t.Errorf("ParseToxinCell(%q) unexpected error: %v", tc.raw, err)
			continue
		}
		if got.Value != tc.wantVal || got.IsBelowLOD != tc.wantLOD {
			t.Errorf("ParseToxinCell(%q) = %+v, want {Value:%q IsBelowLOD:%v}", tc.raw, got, tc.wantVal, tc.wantLOD)
		}
	}
}

var decimalPattern = regexp.MustCompile(`^(0|[1-9]\d*)(\.\d*[1-9])?$`)

func FuzzParseToxinCell(f *testing.F) {
	for _, seed := range []string{"", "LOD", "<LOD", "ND", "BDL", "<0.5", "0", "0.0", "0.00001", "1e-5", "-0", "-1", "1,250.50", "NaN"} {
		f.Add(seed)
	}
	f.Fuzz(func(t *testing.T, raw string) {
		trimmed := strings.TrimSpace(raw)
		low := strings.ToLower(trimmed)
		cell, err := ParseToxinCell(raw)
		if err != nil {
			if !errors.Is(err, ErrInvalidToxinValue) {
				t.Fatalf("expected ErrInvalidToxinValue for %q, got %v", raw, err)
			}
			return
		}
		if strings.HasPrefix(trimmed, "-") {
			t.Fatalf("invariant broken: negative input %q succeeded as %+v", raw, cell)
		}
		if trimmed == "" || low == "lod" || low == "nd" || low == "bdl" || strings.HasPrefix(trimmed, "<") {
			if !cell.IsBelowLOD || cell.Value != "0" {
				t.Fatalf("invariant broken for sentinel %q: got %+v", raw, cell)
			}
		}
		if cell.IsBelowLOD && cell.Value != "0" {
			t.Fatalf("invariant broken for %q: is_below_lod=true but value=%q", raw, cell.Value)
		}
		if !decimalPattern.MatchString(cell.Value) {
			t.Fatalf("invariant broken for %q: non-canonical decimal %q", raw, cell.Value)
		}
		// Idempotency invariant on canonical output value.
		again, err := ParseToxinCell(cell.Value)
		if err != nil || again.Value != cell.Value || again.IsBelowLOD {
			t.Fatalf("idempotency broken for %q -> %q: got (%+v, %v)", raw, cell.Value, again, err)
		}
	})
}
