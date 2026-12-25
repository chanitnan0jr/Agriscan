package locations

import (
	"slices"
	"strings"
	"testing"
)

func TestSpellingsResolveToOneProvince(t *testing.T) {
	t.Parallel()
	owner := map[string]string{}
	for _, p := range All() {
		for _, s := range append([]string{p.Name, p.NameTH}, provinceAliases[p.Name]...) {
			key := normalize(s)
			if prev, dup := owner[key]; dup && prev != p.Name {
				t.Errorf("spelling %q resolves to both %s and %s", s, prev, p.Name)
			}
			owner[key] = p.Name
			if got, ok := Lookup(s); !ok || got.Name != p.Name {
				t.Errorf("Lookup(%q) = %q, %v, want %s", s, got.Name, ok, p.Name)
			}
		}
	}
	for name := range provinceAliases {
		if _, ok := Lookup(name); !ok {
			t.Errorf("alias table names unknown province %q", name)
		}
	}
}

func TestLookup(t *testing.T) {
	t.Parallel()
	for raw, want := range map[string]string{
		"Chiang Mai":      "Chiang Mai",
		"  chiang   mai ": "Chiang Mai",
		"CHIANG-MAI":      "Chiang Mai",
		"Chiang.Mai":      "Chiang Mai",
		"เชียงใหม่":       "Chiang Mai",
		"จังหวัดเชียงใหม่":  "Chiang Mai",
		"จังหวัด เชียงใหม่": "Chiang Mai",
		"Bangkok Metropolis":       "Bangkok",
		"Krung Thep":               "Bangkok",
		"กรุงเทพฯ":                 "Bangkok",
		"กรุงเทพ":                  "Bangkok",
		"กทม":                      "Bangkok",
		"กรุงเทพมหานคร":            "Bangkok",
		"Phra Nakhon Si Ayutthaya": "Ayutthaya",
		"อยุธยา":                   "Ayutthaya",
		"Chon Buri":                "Chonburi",
		"Lop Buri":                 "Lopburi",
		"Buri Ram":                 "Buriram",
		"Si Sa Ket":                "Sisaket",
		"Prachin Buri":             "Prachinburi",
		"Nong Bua Lamphu":          "Nong Bua Lam Phu",
		"Phangnga":                 "Phang Nga",
		"ปัตตานี":                  "Pattani",
		"ล\u0e4d\u0e32ปาง":         "Lampang", // sara am typed as nikhahit + sara aa
		"\u0e40\u0e40พร่":          "Phrae",   // sara ae typed as two sara e
		"นครศรีธรรมราช":        "Nakhon Si Thammarat",
		"จังหวัดนครศรีธรรมราช": "Nakhon Si Thammarat",
	} {
		got, ok := Lookup(raw)
		if !ok || got.Name != want {
			t.Errorf("Lookup(%q) = %q, %v, want %q", raw, got.Name, ok, want)
		}
	}
	for _, raw := range []string{"", "  ", "Unknown Province 99", "จังหวัด", "C", "123", "Chiang Mai, Chiang Rai"} {
		if p, ok := Lookup(raw); ok {
			t.Errorf("Lookup(%q) = %q, want no match", raw, p.Name)
		}
	}
	if got := normalize(" Chiang-Mai 50 \u200bเชียงใหม่. "); got != "chiangmaiเชียงใหม่" {
		t.Errorf("normalize = %q, want letters and Thai marks only", got)
	}
}

func TestLookupRegion(t *testing.T) {
	t.Parallel()
	for raw, want := range map[string]string{
		"Northern": Northern, "northern": Northern, "NORTHERN": Northern, "\tnorthern \n": Northern, "ภาคเหนือ": Northern, "เหนือ": Northern,
		"Northeastern": Northeastern, "ภาคตะวันออกเฉียงเหนือ": Northeastern, "อีสาน": Northeastern, "Isan": Northeastern,
		"Central": Central, "ภาคกลาง": Central, "กลาง": Central,
		"Eastern": Eastern, "ภาคตะวันออก": Eastern,
		"Western": Western, "ภาคตะวันตก": Western,
		"Southern": Southern, "ภาคใต้": Southern, "ใต้": Southern, "South": Southern,
	} {
		if got, ok := LookupRegion(raw); !ok || got != want {
			t.Errorf("LookupRegion(%q) = %q, %v, want %q", raw, got, ok, want)
		}
	}
	for _, raw := range []string{"", "R2", "Middle", "ภาค"} {
		if got, ok := LookupRegion(raw); ok {
			t.Errorf("LookupRegion(%q) = %q, want no match", raw, got)
		}
	}
	owner := map[string]string{}
	for _, r := range regionTable {
		for _, s := range append([]string{r.name}, r.aliases...) {
			key := strings.TrimPrefix(normalize(s), "ภาค")
			if prev, dup := owner[key]; dup {
				t.Errorf("region spelling %q belongs to both %s and %s", s, prev, r.name)
			}
			owner[key] = r.name
		}
	}
	want := []string{Northern, Northeastern, Central, Eastern, Western, Southern}
	got := Regions()
	if !slices.Equal(got, want) {
		t.Fatalf("Regions() = %v, want %v", got, want)
	}
	got[0] = "mutated"
	if Regions()[0] != Northern {
		t.Fatal("Regions() must return a copy")
	}
}

func TestValidate(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		name, region, province string
		wantProvince, wantCode string
		wantField, wantMessage string
	}{
		{name: "canonical", region: "Northern", province: "Chiang Mai", wantProvince: "Chiang Mai"},
		{name: "thai both", region: "ภาคเหนือ", province: "จังหวัดเชียงใหม่", wantProvince: "Chiang Mai"},
		{name: "variant and case", region: "central", province: "Krung Thep", wantProvince: "Bangkok"},
		{name: "region skipped when empty", region: "", province: "Phuket", wantProvince: "Phuket"},
		{name: "unknown province", region: "Northern", province: " Atlantis ", wantCode: CodeInvalidProvince, wantField: "province", wantMessage: `unknown province "Atlantis"`},
		{name: "unknown province wins over region", region: "R2", province: "P", wantCode: CodeInvalidProvince, wantField: "province", wantMessage: `unknown province "P"`},
		{name: "mismatch", region: "Southern", province: "Chiang Mai", wantCode: CodeRegionMismatch, wantField: "region", wantMessage: `region "Southern" does not match province Chiang Mai; expected Northern`},
		{name: "unknown region", region: "R2", province: "Tak", wantCode: CodeRegionMismatch, wantField: "region", wantMessage: `region "R2" does not match province Tak; expected Western`},
	} {
		p, issue := Validate(tc.region, tc.province)
		if tc.wantCode == "" {
			if issue != nil || p.Name != tc.wantProvince {
				t.Errorf("%s: got %q, %+v, want %q", tc.name, p.Name, issue, tc.wantProvince)
			}
			continue
		}
		if issue == nil || issue.Code != tc.wantCode || issue.Field != tc.wantField || issue.Message != tc.wantMessage || p.Name != "" {
			t.Errorf("%s: got %q, %+v, want %s on %s: %s", tc.name, p.Name, issue, tc.wantCode, tc.wantField, tc.wantMessage)
		}
	}
}
