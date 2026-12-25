package platform

import "testing"

func TestEscapeFormulaRoundTrip(t *testing.T) {
	t.Parallel()
	formulas := []string{"=1+1", "+1", "-1 bags", "@SUM(A1)", "  =x", "\v=x", "\u00a0=x", "\ufeff=x", "\tx", "\rx", "\nx", "'=x", "''-x"}
	for _, v := range formulas {
		escaped := EscapeFormula(v)
		if escaped != "'"+v {
			t.Errorf("EscapeFormula(%q) = %q, want a leading quote", v, escaped)
		}
		if got := UnescapeFormula(escaped); got != v {
			t.Errorf("UnescapeFormula(%q) = %q, want %q", escaped, got, v)
		}
	}
	for _, v := range []string{"", " ", "'", "rice", "a=b", "'rice", "<LOD", "0.5", "2026-05-01", "ข้าว-หอม", " \tx"} {
		if got := EscapeFormula(v); got != v {
			t.Errorf("EscapeFormula(%q) = %q, want it unchanged", v, got)
		}
		if got := UnescapeFormula(v); got != v {
			t.Errorf("UnescapeFormula(%q) = %q, want it unchanged", v, got)
		}
	}
}
