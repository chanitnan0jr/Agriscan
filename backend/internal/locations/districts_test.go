package locations

import "testing"

// legacy pins the district list of each of the 38 legacy provinces: count, first, last and region.
var legacy = []struct {
	province string
	count    int
	first    string
	last     string
	region   string
}{
	{"Chiang Mai", 25, "Mueang Chiang Mai", "Galyani Vadhana", Northern},
	{"Chiang Rai", 18, "Mueang Chiang Rai", "Doi Luang", Northern},
	{"Lampang", 13, "Mueang Lampang", "Mueang Pan", Northern},
	{"Lamphun", 8, "Mueang Lamphun", "Wiang Nong Long", Northern},
	{"Mae Hong Son", 7, "Mueang Mae Hong Son", "Pangmapha", Northern},
	{"Nan", 15, "Mueang Nan", "Chaloem Phra Kiat", Northern},
	{"Phayao", 9, "Mueang Phayao", "Phu Kamyao", Northern},
	{"Phrae", 8, "Mueang Phrae", "Nong Muang Khai", Northern},
	{"Uttaradit", 9, "Mueang Uttaradit", "Thong Saen Khan", Northern},
	{"Khon Kaen", 26, "Mueang Khon Kaen", "Pueai Noi", Northeastern},
	{"Nakhon Ratchasima", 32, "Mueang Nakhon Ratchasima", "Chaloem Phra Kiat", Northeastern},
	{"Udon Thani", 20, "Mueang Udon Thani", "Prachak Sinlapakhom", Northeastern},
	{"Ubon Ratchathani", 25, "Mueang Ubon Ratchathani", "Nam Khun", Northeastern},
	{"Buriram", 23, "Mueang Buriram", "Chaloem Phra Kiat", Northeastern},
	{"Surin", 17, "Mueang Surin", "Non Narai", Northeastern},
	{"Bangkok", 50, "Phra Nakhon", "Bang Bon", Central},
	{"Nonthaburi", 6, "Mueang Nonthaburi", "Pak Kret", Central},
	{"Pathum Thani", 7, "Mueang Pathum Thani", "Sam Khok", Central},
	{"Samut Prakan", 6, "Mueang Samut Prakan", "Bang Sao Thong", Central},
	{"Ayutthaya", 16, "Phra Nakhon Si Ayutthaya", "Ban Phraek", Central},
	{"Nakhon Pathom", 7, "Mueang Nakhon Pathom", "Phutthamonthon", Central},
	{"Saraburi", 13, "Mueang Saraburi", "Chaloem Phra Kiat", Central},
	{"Chonburi", 11, "Mueang Chonburi", "Ko Chan", Eastern},
	{"Rayong", 8, "Mueang Rayong", "Nikhom Phatthana", Eastern},
	{"Chanthaburi", 10, "Mueang Chanthaburi", "Khao Khitchakut", Eastern},
	{"Trat", 7, "Mueang Trat", "Ko Chang", Eastern},
	{"Prachinburi", 7, "Mueang Prachinburi", "Si Mahosot", Eastern},
	{"Sa Kaeo", 9, "Mueang Sa Kaeo", "Wang Sombun", Eastern},
	{"Kanchanaburi", 13, "Mueang Kanchanaburi", "Huai Krachao", Western},
	{"Ratchaburi", 10, "Mueang Ratchaburi", "Ban Kha", Western},
	{"Phetchaburi", 8, "Mueang Phetchaburi", "Kaeng Krachan", Western},
	{"Prachuap Khiri Khan", 8, "Mueang Prachuap Khiri Khan", "Sam Roi Yot", Western},
	{"Surat Thani", 19, "Mueang Surat Thani", "Vibhavadi", Southern},
	{"Nakhon Si Thammarat", 23, "Mueang Nakhon Si Thammarat", "Chaloem Phra Kiat", Southern},
	{"Phuket", 3, "Mueang Phuket", "Thalang", Southern},
	{"Krabi", 8, "Mueang Krabi", "Nuea Khlong", Southern},
	{"Songkhla", 16, "Mueang Songkhla", "Khlong Hoi Khong", Southern},
	{"Trang", 10, "Mueang Trang", "Hat Samran", Southern},
}

func TestLegacyDistrictsAttachToRightProvince(t *testing.T) {
	t.Parallel()
	if len(legacy) != 38 || len(legacyDistricts) != 38 {
		t.Fatalf("legacy provinces = %d / %d, want 38", len(legacy), len(legacyDistricts))
	}
	total := 0
	for _, tc := range legacy {
		p, ok := Lookup(tc.province)
		if !ok {
			t.Fatalf("legacy province %q missing from catalog", tc.province)
		}
		d := p.Districts
		if len(d) != tc.count || d[0] != tc.first || d[len(d)-1] != tc.last || p.Region != tc.region {
			t.Errorf("%s = %d districts [%s .. %s] in %s, want %d [%s .. %s] in %s",
				tc.province, len(d), d[0], d[len(d)-1], p.Region, tc.count, tc.first, tc.last, tc.region)
		}
		total += len(d)
	}
	if total != 530 {
		t.Errorf("legacy district total = %d, want 530", total)
	}
}

func TestProvincesWithoutLegacyDistrictsHaveNone(t *testing.T) {
	t.Parallel()
	withDistricts := 0
	for _, p := range All() {
		if len(p.Districts) > 0 {
			withDistricts++
		}
	}
	if withDistricts != 38 {
		t.Fatalf("provinces with districts = %d, want 38", withDistricts)
	}
	if p, _ := Lookup("Yala"); len(p.Districts) != 0 {
		t.Fatalf("Yala districts = %v, want none", p.Districts)
	}
}
