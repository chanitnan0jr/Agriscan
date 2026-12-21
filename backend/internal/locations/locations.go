// Package locations is the single source of truth for Thailand's 77 provinces:
// English and Thai names, six-region scheme, coordinates and district suggestions.
package locations

import (
	"fmt"
	"slices"
	"strings"
	"unicode"
)

// Region names of the six-region geographic scheme.
const (
	Northern     = "Northern"
	Northeastern = "Northeastern"
	Central      = "Central"
	Eastern      = "Eastern"
	Western      = "Western"
	Southern     = "Southern"
)

// Validation issue codes returned by Validate.
const (
	CodeInvalidProvince = "INVALID_ENUM"
	CodeRegionMismatch  = "REGION_MISMATCH"
)

// Province is one catalog entry. Districts are suggestions only and never validated.
type Province struct {
	Name      string
	NameTH    string
	Region    string
	Latitude  float64
	Longitude float64
	Districts []string
}

// Issue describes why a region/province pair was rejected.
type Issue struct {
	Field   string
	Code    string
	Message string
}

// regionTable lists the six regions with their Thai names and extra spellings.
var regionTable = []struct {
	name    string
	aliases []string
}{
	{Northern, []string{"ภาคเหนือ", "North"}},
	{Northeastern, []string{"ภาคตะวันออกเฉียงเหนือ", "ภาคอีสาน", "Northeast", "Isan"}},
	{Central, []string{"ภาคกลาง"}},
	{Eastern, []string{"ภาคตะวันออก", "East"}},
	{Western, []string{"ภาคตะวันตก", "West"}},
	{Southern, []string{"ภาคใต้", "South"}},
}

// provinceAliases holds spellings that normalization alone does not reduce to the canonical name.
var provinceAliases = map[string][]string{
	"Bangkok":   {"Bangkok Metropolis", "Krung Thep", "Krung Thep Maha Nakhon", "กรุงเทพ", "กรุงเทพฯ", "กทม"},
	"Ayutthaya": {"Phra Nakhon Si Ayutthaya", "อยุธยา"},
}

const thaiProvincePrefix = "จังหวัด"

var (
	byKey       map[string]*Province
	regionByKey map[string]string
	regionNames []string
)

func init() {
	byKey = make(map[string]*Province, len(provinces)*2)
	for i := range provinces {
		p := &provinces[i]
		p.Districts = legacyDistricts[p.Name]
		for _, spelling := range append([]string{p.Name, p.NameTH}, provinceAliases[p.Name]...) {
			byKey[normalize(spelling)] = p
		}
	}
	regionByKey = make(map[string]string, len(regionTable)*4)
	for _, r := range regionTable {
		regionNames = append(regionNames, r.name)
		for _, spelling := range append([]string{r.name}, r.aliases...) {
			regionByKey[strings.TrimPrefix(normalize(spelling), "ภาค")] = r.name
		}
	}
}

// thaiLookalikes folds two common ways to type a Thai vowel as separate characters that look identical on screen.
var thaiLookalikes = strings.NewReplacer("\u0e4d\u0e32", "\u0e33", "\u0e40\u0e40", "\u0e41")

// normalize lowercases and keeps only letters and combining marks, so case, spaces, dots,
// hyphens and digits never affect a match.
func normalize(raw string) string {
	return thaiLookalikes.Replace(strings.Map(func(r rune) rune {
		if unicode.IsLetter(r) || unicode.IsMark(r) {
			return unicode.ToLower(r)
		}
		return -1
	}, raw))
}

// All returns the catalog sorted by English name. The slice and its Districts are shared: callers must not modify them.
func All() []Province {
	return provinces
}

// Regions returns the six region names in scheme order.
func Regions() []string {
	return slices.Clone(regionNames)
}

// Lookup resolves an English name, Thai name (with or without "จังหวัด") or known variant to its province.
func Lookup(raw string) (Province, bool) {
	key := normalize(raw)
	p, ok := byKey[key]
	if !ok {
		p, ok = byKey[strings.TrimPrefix(key, thaiProvincePrefix)]
	}
	if !ok {
		return Province{}, false
	}
	return *p, true
}

// LookupRegion resolves a region name in English or Thai (any case, with or without "ภาค") to its canonical name.
func LookupRegion(raw string) (string, bool) {
	name, ok := regionByKey[strings.TrimPrefix(normalize(raw), "ภาค")]
	return name, ok
}

// Validate resolves province and, when region is not empty, checks that it is that province's region.
// Callers reject empty values first; both the sample form and the import parser call this one function.
func Validate(region, province string) (Province, *Issue) {
	p, ok := Lookup(province)
	if !ok {
		return Province{}, &Issue{"province", CodeInvalidProvince, fmt.Sprintf("unknown province %q", strings.TrimSpace(province))}
	}
	if region == "" {
		return p, nil
	}
	if got, _ := LookupRegion(region); got != p.Region {
		return Province{}, &Issue{"region", CodeRegionMismatch, fmt.Sprintf("region %q does not match province %s; expected %s", strings.TrimSpace(region), p.Name, p.Region)}
	}
	return p, nil
}
