package samples

import (
	"maps"
	"slices"
	"testing"
)

func TestCatalogAndLabelHelpers(t *testing.T) {
	t.Parallel()

	if len(catalog) != 41 {
		t.Fatalf("expected 41 toxins in catalog, got %d", len(catalog))
	}

	tmpl := TemplateToxinCodes()
	if len(tmpl) != 40 {
		t.Fatalf("expected 40 template toxins, got %d", len(tmpl))
	}
	for _, code := range tmpl {
		if code == "UNKNOWN" {
			t.Fatal("template toxins must not include UNKNOWN")
		}
	}
	tmpl[0] = "MUTATED"
	if TemplateToxinCodes()[0] != "AFB1" {
		t.Fatal("TemplateToxinCodes returned uncloned slice")
	}

	if got := ToxinLabel(" don "); got != "Deoxynivalenol" {
		t.Fatalf("ToxinLabel( don ) = %q", got)
	}
	if got := ToxinLabel(" afb1 "); got != "Aflatoxin B1" {
		t.Fatalf("ToxinLabel( afb1 ) = %q", got)
	}
	if got := ToxinLabel("CUSTOM-X"); got != "CUSTOM-X" {
		t.Fatalf("ToxinLabel fallback = %q", got)
	}
	if !CatalogToxin("AFB1") || !CatalogToxin("UNKNOWN") || CatalogToxin("afb1") || CatalogToxin(" AFB1") || CatalogToxin("CUSTOM-X") {
		t.Fatal("CatalogToxin must take the catalog spelling exactly")
	}
}

func TestResolveToxinCode(t *testing.T) {
	t.Parallel()

	cases := []struct {
		header string
		want   string
		ok     bool
	}{
		{"AFB1", "AFB1", true},
		{"  aflatoxin b1  ", "AFB1", true},
		{"Aflatoxin B1 Results", "AFB1", true},
		{"Aflatoxin B1 Results Final Conc.", "AFB1", true},
		{"DON Results Final Conc", "DON", true},
		{"AFB1 Final Conc. (ug/kg)", "AFB1", true},
		{"AFB1 Final Concentration (ug/kg)", "AFB1", true},
		{"AFB1 Final Concentration", "AFB1", true},
		{"Aflatoxin B1 Results Final Concentration", "AFB1", true},
		{"AFB1 Final Concentration (µg/kg)", "AFB1", true},
		{"AFB1 Final Concentration (ng/g)", "AFB1", true},
		{"AFB1 Final Concentration (ppb)", "AFB1", true},
		{"AFB1 Final Concentration (ppm)", "", false},
		{"AFB1 Final Concentration (mg/kg)", "", false},
		{"AFB1 Final Concentration (ng/mL)", "", false},
		{"AFB1 Concentration", "", false},
		{"AFB1 Conc.", "", false},
		{"Final Concentration", "", false},
		{"Final Conc.", "", false},
		{"T2 Results", "T-2", true},
		{"T-2 Toxin (ug/kg)", "T-2", true},
		{"Deoxynivalenol ug_kg", "DON", true},
		{"Fumonisin B1 (ng/g)", "FB1", true},
		{"OTA ng/g", "OTA", true},
		{"15-Acetyl-DON", "15ADON", true},
		{"3-Acetyl-DON", "3ADON", true},
		{"DON-3-Glucoside", "D3G", true},
		{"HT-2 Toxin Result", "HT2", true},
		{"Alternariol monomethyl ether", "AME", true},
		{"Sterigmatocystin - Results", "STC", true},
		{"Trimethoprim (ppb)", "TMP", true},
		{"AFB1 (µg/kg)", "AFB1", true},
		{"AFB1 (μg/kg)", "AFB1", true},
		{"AFB1 (ppm)", "", false},
		{"AFB1 (mg/kg)", "", false},
		{"AFB1 (ng/mL)", "", false},
		{"AFB1 (g/kg)", "", false},
		{"Unknown toxin", "UNKNOWN", true},
		{"", "", false},
		{"   ", "", false},
		{"Results", "", false},
		{"sample_id", "", false},
		{"screening_result", "", false},
	}

	for _, tc := range cases {
		got, ok := ResolveToxinCode(tc.header)
		if ok != tc.ok || got != tc.want {
			t.Errorf("ResolveToxinCode(%q) = (%q, %v), want (%q, %v)", tc.header, got, ok, tc.want, tc.ok)
		}
	}

	if got := NormalizeHeaderToken("Az09-Za!/@"); got != "az09za" {
		t.Fatalf("NormalizeHeaderToken boundary mismatch: got %q, want %q", got, "az09za")
	}
}

func TestIsFinalConcentrationHeader(t *testing.T) {
	t.Parallel()
	for _, heading := range []string{"Final Conc.", "Final Concentration", "Final Conc. (µg/kg)", "Final Conc. μg/kg", "Final Conc. ng/g", "Final Concentration [ppb]"} {
		if !IsFinalConcentrationHeader(NormalizeHeaderToken(heading)) {
			t.Errorf("expected concentration heading %q to be accepted", heading)
		}
	}
	for _, heading := range []string{"RT", "Conc.", "Final Conc. (g/kg)", "Final Concentration (ng/mL)", "Final Conc. ppb ug/kg"} {
		if IsFinalConcentrationHeader(NormalizeHeaderToken(heading)) {
			t.Errorf("expected concentration heading %q to be rejected", heading)
		}
	}
}

func TestOrderToxinCodes(t *testing.T) {
	t.Parallel()

	if got := OrderToxinCodes(nil); len(got) != 0 {
		t.Fatalf("OrderToxinCodes(nil) = %v, want empty", got)
	}

	got := OrderToxinCodes([]string{" ", "unknown", "ZZZ", "don", "AFB1", "DON", "AAA", "ota"})
	want := []string{"AFB1", "DON", "OTA", "UNKNOWN", "AAA", "ZZZ"}
	if !slices.Equal(got, want) {
		t.Fatalf("OrderToxinCodes = %v, want %v", got, want)
	}
}

func TestWritableToxins(t *testing.T) {
	t.Parallel()
	got := WritableToxins()
	if len(got) != len(catalog)-1 || got[0] != (Toxin{Code: "AFB1", Label: "Aflatoxin B1", Family: "aflatoxin"}) || got[len(got)-1].Code != "TRY" {
		t.Fatalf("WritableToxins = %+v", got)
	}
	for i, toxin := range got {
		if toxin.Code == "UNKNOWN" || toxin.Code != templateCode[i] || toxin.Label != ToxinLabel(toxin.Code) {
			t.Fatalf("entry %d = %+v is not the catalog entry", i, toxin)
		}
	}
	got[0].Code = "MUTATED"
	if WritableToxins()[0].Code != "AFB1" {
		t.Fatal("WritableToxins returned an uncloned slice")
	}
}

func TestToxinFamilies(t *testing.T) {
	t.Parallel()
	want := map[string]string{
		"AFB1":   "aflatoxin",
		"AFB2":   "aflatoxin",
		"DON":    "trichothecene",
		"FB1":    "fumonisin",
		"FB2":    "fumonisin",
		"ZEA":    "other",
		"OTA":    "ochratoxin",
		"T-2":    "trichothecene",
		"AFG1":   "aflatoxin",
		"AFG2":   "aflatoxin",
		"AFM1":   "aflatoxin",
		"15ADON": "trichothecene",
		"3ADON":  "trichothecene",
		"ALT":    "other",
		"AME":    "other",
		"BEA":    "other",
		"CIT":    "other",
		"CPA":    "other",
		"DAS":    "trichothecene",
		"D3G":    "trichothecene",
		"EMO":    "other",
		"ENNA":   "other",
		"ENNA1":  "other",
		"ENNB":   "other",
		"ENNB1":  "other",
		"FUSA":   "other",
		"HT2":    "trichothecene",
		"MON":    "other",
		"MPA":    "other",
		"NEOS":   "trichothecene",
		"NIV":    "trichothecene",
		"OTB":    "ochratoxin",
		"PAT":    "other",
		"PAX":    "other",
		"PEN":    "other",
		"STC":    "other",
		"TEN":    "other",
		"TEA":    "other",
		"TMP":    "other",
		"TRY":    "other",
	}
	got := make(map[string]string, len(want))
	for _, toxin := range WritableToxins() {
		got[toxin.Code] = toxin.Family
	}
	if !maps.Equal(got, want) {
		t.Fatalf("toxin families = %v, want %v", got, want)
	}
	for _, entry := range catalog {
		if entry.code == "UNKNOWN" && entry.family != "other" {
			t.Fatalf("UNKNOWN family = %q, want other", entry.family)
		}
	}
}
