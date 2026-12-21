package locations

import (
	"slices"
	"strings"
	"testing"
)

func TestCatalogShape(t *testing.T) {
	t.Parallel()
	all := All()
	if len(all) != 77 {
		t.Fatalf("province count = %d, want 77", len(all))
	}
	wantRegions := map[string]int{Northern: 9, Northeastern: 20, Central: 22, Eastern: 7, Western: 5, Southern: 14}
	gotRegions := map[string]int{}
	names, thai := map[string]bool{}, map[string]bool{}
	for _, p := range all {
		gotRegions[p.Region]++
		if p.Name == "" || p.NameTH == "" {
			t.Errorf("province %+v has an empty name", p)
		}
		if names[p.Name] || thai[p.NameTH] {
			t.Errorf("duplicate province %s / %s", p.Name, p.NameTH)
		}
		names[p.Name], thai[p.NameTH] = true, true
		if p.Latitude < 5.5 || p.Latitude > 20.5 || p.Longitude < 97.3 || p.Longitude > 105.7 {
			t.Errorf("%s coordinates (%v, %v) are outside Thailand", p.Name, p.Latitude, p.Longitude)
		}
	}
	for region, want := range wantRegions {
		if gotRegions[region] != want {
			t.Errorf("%s provinces = %d, want %d", region, gotRegions[region], want)
		}
	}
	if len(gotRegions) != len(wantRegions) {
		t.Errorf("regions = %v, want exactly %d", gotRegions, len(wantRegions))
	}
}

func TestCatalogRegionMembers(t *testing.T) {
	t.Parallel()
	for region, members := range map[string][]string{
		Western:  {"Kanchanaburi", "Phetchaburi", "Prachuap Khiri Khan", "Ratchaburi", "Tak"},
		Eastern:  {"Chachoengsao", "Chanthaburi", "Chonburi", "Prachinburi", "Rayong", "Sa Kaeo", "Trat"},
		Northern: {"Chiang Mai", "Chiang Rai", "Lampang", "Lamphun", "Mae Hong Son", "Nan", "Phayao", "Phrae", "Uttaradit"},
	} {
		var got []string
		for _, p := range All() {
			if p.Region == region {
				got = append(got, p.Name)
			}
		}
		if !slices.Equal(got, members) {
			t.Errorf("%s = %v, want %v", region, got, members)
		}
	}
	for name, region := range map[string]string{"Bangkok": Central, "Phuket": Southern, "Tak": Western, "Loei": Northeastern} {
		if p, _ := Lookup(name); p.Region != region {
			t.Errorf("%s region = %q, want %q", name, p.Region, region)
		}
	}
}

func TestCatalogOrderIsStable(t *testing.T) {
	t.Parallel()
	// The filter-options response keeps catalog order (alphabetical by English name).
	if !slices.IsSortedFunc(All(), func(a, b Province) int { return strings.Compare(a.Name, b.Name) }) {
		t.Fatal("catalog must stay in alphabetical order")
	}
	if got := All()[0].Name; got != "Amnat Charoen" {
		t.Fatalf("first province = %q", got)
	}
	if got := All()[76].Name; got != "Yasothon" {
		t.Fatalf("last province = %q", got)
	}
}
