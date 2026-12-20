// Package samples implements sample listing, detail lookup, and the
// single-source-of-truth 41-mycotoxin catalog (with EU thresholds omitted per Q5).
package samples

import (
	"cmp"
	"slices"
	"strings"
)

type toxinEntry struct {
	code, label string
}

var catalog = []toxinEntry{
	{"AFB1", "Aflatoxin B1"},
	{"AFB2", "Aflatoxin B2"},
	{"DON", "Deoxynivalenol"},
	{"FB1", "Fumonisin B1"},
	{"FB2", "Fumonisin B2"},
	{"ZEA", "Zearalenone"},
	{"OTA", "Ochratoxin A"},
	{"T-2", "T-2 Toxin"},
	{"AFG1", "Aflatoxin G1"},
	{"AFG2", "Aflatoxin G2"},
	{"AFM1", "Aflatoxin M1"},
	{"15ADON", "15-Acetyl-Deoxynivalenol"},
	{"3ADON", "3-Acetyl-Deoxynivalenol"},
	{"ALT", "Alternariol"},
	{"AME", "Alternariol monomethyl ether"},
	{"BEA", "Beauvericin"},
	{"CIT", "Citrinin"},
	{"CPA", "Cyclopiazonic acid"},
	{"DAS", "Diacetoxyscirpenol"},
	{"D3G", "Deoxynivalenol-3-glucoside"},
	{"EMO", "Emodin"},
	{"ENNA", "Enniatin A"},
	{"ENNA1", "Enniatin A1"},
	{"ENNB", "Enniatin B"},
	{"ENNB1", "Enniatin B1"},
	{"FUSA", "Fusaric acid"},
	{"HT2", "HT-2 toxin"},
	{"MON", "Moniliformin"},
	{"MPA", "Mycophenolic acid"},
	{"NEOS", "Neosolaniol"},
	{"NIV", "Nivalenol"},
	{"OTB", "Ochratoxin B"},
	{"PAT", "Patulin"},
	{"PAX", "Paxiline"},
	{"PEN", "Penitrem A"},
	{"STC", "Sterigmatocystin"},
	{"TEN", "Tentoxin"},
	{"TEA", "Tenuazonic acid"},
	{"TMP", "Trimethoprim"},
	{"TRY", "Tryptophol"},
	{"UNKNOWN", "Unknown toxin"},
}

var (
	toxinLabels  = make(map[string]string, len(catalog))
	toxinOrder   = make(map[string]int, len(catalog))
	templateCode = make([]string, 0, len(catalog))
	writable     = make([]Toxin, 0, len(catalog))
	toxinLookup  = map[string]string{
		"15acetyldon":   "15ADON",
		"3acetyldon":    "3ADON",
		"don3glucoside": "D3G",
	}
	normalizedSuffixes = []string{"finalconc", "results", "result", "ugkg", "ngg", "ppb"}
)

func init() {
	for i, spec := range catalog {
		toxinLabels[spec.code] = spec.label
		toxinOrder[spec.code] = i - len(catalog)
		toxinLookup[NormalizeHeaderToken(spec.code)] = spec.code
		toxinLookup[NormalizeHeaderToken(spec.label)] = spec.code
		if spec.code != "UNKNOWN" {
			templateCode = append(templateCode, spec.code)
			writable = append(writable, Toxin{Code: spec.code, Label: spec.label})
		}
	}
}

// OrderToxinCodes deduplicates, normalizes to uppercase, and sorts toxin codes
// in canonical catalog order, placing any unknown codes alphabetically at the end.
func OrderToxinCodes(codes []string) []string {
	out := make([]string, 0, len(codes))
	for _, raw := range codes {
		if code := strings.TrimSpace(strings.ToUpper(raw)); code != "" {
			out = append(out, code)
		}
	}
	slices.SortFunc(out, func(a, b string) int {
		return cmp.Or(cmp.Compare(toxinOrder[a], toxinOrder[b]), cmp.Compare(a, b))
	})
	return slices.Compact(out)
}

// Toxin is a catalog entry as exposed to API clients.
type Toxin struct {
	Code  string `json:"code"`
	Label string `json:"label"`
}

// WritableToxins returns the toxins a sample write accepts (every catalog entry except UNKNOWN) in catalog order.
func WritableToxins() []Toxin {
	return slices.Clone(writable)
}

// TemplateToxinCodes returns the 40 active toxin codes used in import templates.
func TemplateToxinCodes() []string {
	return slices.Clone(templateCode)
}

// ToxinLabel returns the human-readable label for code, falling back to code itself.
func ToxinLabel(code string) string {
	return cmp.Or(toxinLabels[strings.TrimSpace(strings.ToUpper(code))], code)
}

// ResolveToxinCode resolves a canonical toxin code, display name, or LC-MS/MS
// header (including "Results", "Final Conc.", and unit suffixes) to its canonical code.
func ResolveToxinCode(header string) (string, bool) {
	tok := NormalizeHeaderToken(header)
	for tok != "" {
		if code, ok := toxinLookup[tok]; ok {
			return code, true
		}
		trimmed := false
		for _, suffix := range normalizedSuffixes {
			if rest, ok := strings.CutSuffix(tok, suffix); ok {
				tok = rest
				trimmed = true
				break
			}
		}
		if !trimmed {
			return "", false
		}
	}
	return "", false
}

// NormalizeHeaderToken strips non-alphanumeric ASCII characters and lowercases ASCII letters.
func NormalizeHeaderToken(s string) string {
	return strings.Map(func(r rune) rune {
		if r >= 'A' && r <= 'Z' {
			return r + ('a' - 'A')
		}
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
			return r
		}
		return -1
	}, s)
}
