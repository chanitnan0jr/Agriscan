package samples

import (
	"errors"
	"strconv"
	"strings"
)

// ErrInvalidToxinValue indicates a non-sentinel toxin concentration that is negative,
// non-finite, malformed, or outside supported base-10 precision bounds.
var ErrInvalidToxinValue = errors.New("invalid toxin concentration value")

// ToxinCell holds the normalized decimal string representation and LOD flag for one cell.
type ToxinCell struct {
	Value      string
	IsBelowLOD bool
}

const (
	maxSignificantDigits = 100
	maxDecimalExponent   = 200
)

// ParseToxinCell parses an LC-MS/MS or template cell string into an exact decimal
// ToxinCell without ever converting through float64.
//
// Empty cells, "LOD", "<LOD", "ND", "BDL", and "<" followed by a number map to
// {Value: "0", IsBelowLOD: true} per Q4. Explicit "0" or "0.0" preserves
// IsBelowLOD: false. Negative values and non-numeric strings fail.
func ParseToxinCell(raw string) (ToxinCell, error) {
	s := strings.TrimSpace(raw)
	low := strings.ToLower(s)
	if s == "" || low == "lod" || low == "<lod" || low == "nd" || low == "bdl" {
		return ToxinCell{Value: "0", IsBelowLOD: true}, nil
	}

	numeric, belowLOD := strings.CutPrefix(s, "<")
	numeric = strings.TrimSpace(numeric)
	if belowLOD && strings.EqualFold(numeric, "lod") {
		return ToxinCell{Value: "0", IsBelowLOD: true}, nil
	}
	// The number after "<" is checked and then dropped, so a decimal comma there cannot change a stored value.
	if rest, ok := strings.CutPrefix(numeric, "0,"); ok && belowLOD {
		numeric = "0." + rest
	}
	value, err := normalizeToxinNumber(numeric)
	if err != nil {
		return ToxinCell{}, err
	}
	if belowLOD {
		return ToxinCell{Value: "0", IsBelowLOD: true}, nil
	}
	return ToxinCell{Value: value}, nil
}

func normalizeToxinNumber(s string) (string, error) {
	s = strings.TrimPrefix(s, "+")
	mantissa, exp, err := splitExponent(s)
	if err != nil {
		return "", err
	}

	rawInt, fracPart, _ := strings.Cut(mantissa, ".")
	intPart, ok := stripThousandsCommas(rawInt)
	if !ok {
		return "", ErrInvalidToxinValue
	}

	allDigits := intPart + fracPart
	if len(allDigits) == 0 || len(allDigits) > maxSignificantDigits || strings.IndexFunc(allDigits, isNonASCIIDigit) >= 0 {
		return "", ErrInvalidToxinValue
	}

	firstNZ := strings.IndexFunc(allDigits, func(r rune) bool { return r != '0' })
	if firstNZ < 0 {
		return "0", nil
	}

	decPos := len(intPart) + exp - firstNZ
	d := strings.TrimRight(allDigits[firstNZ:], "0")
	if decPos > maxSignificantDigits || (decPos <= 0 && 1-decPos+len(d) > maxSignificantDigits) {
		return "", ErrInvalidToxinValue
	}
	return formatFixedDecimal(d, decPos), nil
}

func isNonASCIIDigit(r rune) bool { return r < '0' || r > '9' }

func splitExponent(s string) (mantissa string, exp int, err error) {
	idx := strings.IndexAny(s, "eE")
	if idx < 0 {
		return s, 0, nil
	}
	exp, err = strconv.Atoi(s[idx+1:])
	if err != nil || exp < -maxDecimalExponent || exp > maxDecimalExponent {
		return "", 0, ErrInvalidToxinValue
	}
	return s[:idx], exp, nil
}

func stripThousandsCommas(intPart string) (string, bool) {
	if !strings.Contains(intPart, ",") {
		return intPart, true
	}
	groups := strings.Split(intPart, ",")
	// A first group starting with 0 means the comma stands for a decimal point: "0,005" must not be read as 5.
	if len(groups[0]) < 1 || len(groups[0]) > 3 || groups[0][0] == '0' {
		return "", false
	}
	for _, g := range groups[1:] {
		if len(g) != 3 {
			return "", false
		}
	}
	return strings.Join(groups, ""), true
}

func formatFixedDecimal(d string, decPos int) string {
	switch {
	case decPos <= 0:
		return "0." + strings.Repeat("0", -decPos) + d
	case decPos >= len(d):
		return d + strings.Repeat("0", decPos-len(d))
	default:
		return d[:decPos] + "." + d[decPos:]
	}
}
