package platform

import (
	"regexp"
	"strings"
)

// formulaText matches text that a spreadsheet would run as a formula when it opens a CSV file, with any
// quotes already in front of it. The character rule is the one csvCell applies in the frontend.
var formulaText = regexp.MustCompile(`^'*(?:[\s\v\p{Z}\x{FEFF}]*[=+@-]|[\t\r\n])`)

// EscapeFormula puts a quote before text that a spreadsheet would run as a formula.
func EscapeFormula(v string) string {
	if formulaText.MatchString(v) {
		return "'" + v
	}
	return v
}

// UnescapeFormula removes exactly the quote EscapeFormula added, so that an exported file imports unchanged.
func UnescapeFormula(v string) string {
	if rest, ok := strings.CutPrefix(v, "'"); ok && formulaText.MatchString(rest) {
		return rest
	}
	return v
}
