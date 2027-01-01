// Package samples implements sample listing, detail lookup, and the
// single-source-of-truth 41-mycotoxin catalog (with EU thresholds omitted per Q5).
package samples

import (
	"cmp"
	"slices"
	"strings"
)

const (
	familyAflatoxin     = "aflatoxin"
	familyTrichothecene = "trichothecene"
	familyFumonisin     = "fumonisin"
	familyOchratoxin    = "ochratoxin"
	familyOther         = "other"
)

type toxinEntry struct {
	code, label, family string
}

var catalog = []toxinEntry{
	{"AFB1", "Aflatoxin B1", familyAflatoxin},
	{"AFB2", "Aflatoxin B2", familyAflatoxin},
	{"DON", "Deoxynivalenol", familyTrichothecene},
	{"FB1", "Fumonisin B1", familyFumonisin},
	{"FB2", "Fumonisin B2", familyFumonisin},
	{"ZEA", "Zearalenone", familyOther},
	{"OTA", "Ochratoxin A", familyOchratoxin},
	{"T-2", "T-2 Toxin", familyTrichothecene},
	{"AFG1", "Aflatoxin G1", familyAflatoxin},
	{"AFG2", "Aflatoxin G2", familyAflatoxin},
	{"AFM1", "Aflatoxin M1", familyAflatoxin},
	{"15ADON", "15-Acetyl-Deoxynivalenol", familyTrichothecene},
	{"3ADON", "3-Acetyl-Deoxynivalenol", familyTrichothecene},
	{"ALT", "Alternariol", familyOther},
	{"AME", "Alternariol monomethyl ether", familyOther},
	{"BEA", "Beauvericin", familyOther},
	{"CIT", "Citrinin", familyOther},
	{"CPA", "Cyclopiazonic acid", familyOther},
	{"DAS", "Diacetoxyscirpenol", familyTrichothecene},
	{"D3G", "Deoxynivalenol-3-glucoside", familyTrichothecene},
	{"EMO", "Emodin", familyOther},
	{"ENNA", "Enniatin A", familyOther},
	{"ENNA1", "Enniatin A1", familyOther},
	{"ENNB", "Enniatin B", familyOther},
	{"ENNB1", "Enniatin B1", familyOther},
	{"FUSA", "Fusaric acid", familyOther},
	{"HT2", "HT-2 toxin", familyTrichothecene},
	{"MON", "Moniliformin", familyOther},
	{"MPA", "Mycophenolic acid", familyOther},
	{"NEOS", "Neosolaniol", familyTrichothecene},
	{"NIV", "Nivalenol", familyTrichothecene},
	{"OTB", "Ochratoxin B", familyOchratoxin},
	{"PAT", "Patulin", familyOther},
	{"PAX", "Paxiline", familyOther},
	{"PEN", "Penitrem A", familyOther},
	{"STC", "Sterigmatocystin", familyOther},
	{"TEN", "Tentoxin", familyOther},
	{"TEA", "Tenuazonic acid", familyOther},
	{"TMP", "Trimethoprim", familyOther},
	{"TRY", "Tryptophol", familyOther},
	{"UNKNOWN", "Unknown toxin", familyOther},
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
	concentrationUnitSuffixes = []string{"ugkg", "ngg", "ppb"}
	finalConcentrationLabels  = []string{"finalconc", "finalconcentration"}
	normalizedSuffixes        = slices.Concat(finalConcentrationLabels, []string{"results", "result"}, concentrationUnitSuffixes)
)

func init() {
	for i, spec := range catalog {
		toxinLabels[spec.code] = spec.label
		toxinOrder[spec.code] = i - len(catalog)
		toxinLookup[NormalizeHeaderToken(spec.code)] = spec.code
		toxinLookup[NormalizeHeaderToken(spec.label)] = spec.code
		if spec.code != "UNKNOWN" {
			templateCode = append(templateCode, spec.code)
			writable = append(writable, Toxin{Code: spec.code, Label: spec.label, Family: spec.family})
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
	Code   string `json:"code"`
	Label  string `json:"label"`
	Family string `json:"family"`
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

// CatalogToxin reports whether code is written exactly as the catalog stores it.
func CatalogToxin(code string) bool {
	_, ok := toxinLabels[code]
	return ok
}

// ResolveToxinCode resolves a canonical toxin code, display name, or LC-MS/MS
// header (including "Results", "Final Conc.", "Final Concentration", and unit suffixes) to its canonical code.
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

// IsFinalConcentrationHeader checks a normalized subheading for a final
// concentration label with at most one supported unit suffix.
func IsFinalConcentrationHeader(token string) bool {
	for _, unit := range concentrationUnitSuffixes {
		if label, ok := strings.CutSuffix(token, unit); ok {
			token = label
			break
		}
	}
	return slices.Contains(finalConcentrationLabels, token)
}

// NormalizeHeaderToken keeps ASCII letters and digits, lowercases letters,
// and maps both spellings of the micro symbol to u.
func NormalizeHeaderToken(s string) string {
	return strings.Map(func(r rune) rune {
		if r == 'µ' || r == 'μ' {
			return 'u'
		}
		if r >= 'A' && r <= 'Z' {
			return r + ('a' - 'A')
		}
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
			return r
		}
		return -1
	}, s)
}
