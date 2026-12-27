package samples

import (
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/agriscan-pro/agriscan/backend/internal/platform"
)

func strp(s string) *string { return &s }

func issueFields(t *testing.T, err error) map[string]string {
	t.Helper()
	invalid, ok := errors.AsType[*InvalidError](err)
	if !ok {
		t.Fatalf("error = %v, want *InvalidError", err)
	}
	out := map[string]string{}
	for _, is := range invalid.Issues {
		out[is.Field] = is.Code
	}
	return out
}

func TestFieldAndToxinInputUnmarshal(t *testing.T) {
	t.Parallel()
	var body struct {
		A Field[string]         `json:"a"`
		B Field[string]         `json:"b"`
		C Field[string]         `json:"c"`
		T map[string]ToxinInput `json:"t"`
	}
	raw := `{"a":"x","b":null,"t":{"AFB1":0.00001,"DON":"<LOD","OTA":null,"FB1":"1.50","ZEN":0,"T2":1e-7}}`
	if err := json.Unmarshal([]byte(raw), &body); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if !body.A.Set || body.A.Value == nil || *body.A.Value != "x" || !body.B.Set || body.B.Value != nil || body.C.Set {
		t.Fatalf("Field set/null/absent mismatch: %+v %+v %+v", body.A, body.B, body.C)
	}
	want := map[string]ToxinInput{"AFB1": "0.00001", "DON": "<LOD", "OTA": "", "FB1": "1.50", "ZEN": "0", "T2": "1e-7"}
	for k, v := range want {
		if body.T[k] != v {
			t.Errorf("ToxinInput[%s] = %q, want %q (number literals must stay verbatim, never float64)", k, body.T[k], v)
		}
	}

	if err := json.Unmarshal([]byte(`{"a":5}`), &body); err == nil {
		t.Error("Field[string] must reject a number")
	}
	if err := json.Unmarshal([]byte(`{"t":{"AFB1":true}}`), &body); err == nil {
		t.Error("ToxinInput must reject booleans")
	}
	var ti ToxinInput
	if err := ti.UnmarshalJSON([]byte(`"abc`)); err == nil {
		t.Error("ToxinInput must surface malformed string literals")
	}
}

func TestCreateRequestNormalize(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 12, 20, 10, 0, 0, 0, time.UTC)

	t.Run("happy path trims, lowercases enums, derives status and ID prefix, orders toxins", func(t *testing.T) {
		t.Parallel()
		in, err := CreateRequest{
			SampleID: "  LAB-1  ", FoodFeedType: strp(" FOOD "), SubType: " Rice ", Region: "ภาคเหนือ", Province: "จังหวัดเชียงใหม่", District: " Muang ",
			CollectionDate: strp("2025-03-04"), Purpose: strp("Research"), SampleType: strp(""), ProcessingType: strp("RAW"),
			CollectedBy: strp(" Somchai "), AdditionalInfo: strp("  "), ScreeningResult: strp("Positive"),
			MycotoxinResults: map[string]ToxinInput{"don": "<LOD", "AFB1": "0.00001", "Ochratoxin A": "0"},
		}.Normalize(now)
		if err != nil {
			t.Fatalf("Normalize: %v", err)
		}
		f := in.Fields
		if in.SampleID != "LAB-1" || *f.FoodFeedType != "food" || f.SubType != "Rice" || f.District != "Muang" || *f.Purpose != "research" ||
			f.SampleType != nil || *f.ProcessingType != "raw" || *f.CollectedBy != "Somchai" || f.AdditionalInfo != nil ||
			*f.ScreeningResult != "positive" || f.Region != "Northern" || f.Province != "Chiang Mai" || f.Status != "completed" || f.CollectionDate.Format("2006-01-02") != "2025-03-04" {
			t.Fatalf("unexpected normalized fields: %+v", in)
		}
		if in.IDPrefix != "RIC-2025-" {
			t.Errorf("IDPrefix = %q, want RIC-2025- (collection year, never import date)", in.IDPrefix)
		}
		if len(in.Results) != 3 || in.Results[0].Code != "AFB1" || in.Results[0].Value != "0.00001" || in.Results[0].IsBelowLOD ||
			!in.Results[1].IsBelowLOD && in.Results[1].Code == "DON" {
			t.Fatalf("results = %+v", in.Results)
		}
		for _, r := range in.Results {
			if r.Code == "OTA" && (r.Value != "0" || r.IsBelowLOD) {
				t.Errorf("literal 0 must stay 0 with is_below_lod=false: %+v", r)
			}
			if r.Code == "DON" && (r.Value != "0" || !r.IsBelowLOD) {
				t.Errorf("<LOD must be 0 with is_below_lod=true: %+v", r)
			}
		}
	})

	t.Run("minimal request stays pending without a collection date and uses current year", func(t *testing.T) {
		t.Parallel()
		in, err := CreateRequest{SubType: "ข้าว", Region: "Central", Province: "Bangkok"}.Normalize(now)
		if err != nil || in.SampleID != "" || in.Fields.Status != "pending" || in.Fields.CollectionDate != nil || in.IDPrefix != "SAM-2026-" || in.Results != nil {
			t.Fatalf("minimal create = %+v err=%v", in, err)
		}
	})

	t.Run("flags every invalid field at once", func(t *testing.T) {
		t.Parallel()
		long := strings.Repeat("a", 101)
		_, err := CreateRequest{
			SampleID: "test-001", FoodFeedType: strp("meat"), SubType: " ", Region: long, Province: "bad\xff", District: "a\x00b",
			CollectionDate: strp("04/03/2025"), Purpose: strp("x"), SampleType: strp("x"), ProcessingType: strp("x"),
			CollectedBy: strp(strings.Repeat("c", 256)), AdditionalInfo: strp(strings.Repeat("i", 4097)), ScreeningResult: strp("maybe"),
			MycotoxinResults: map[string]ToxinInput{"bogus": "1", "AFB1": "-3", "unknown": "1", "afb1 results": "2", "AFB1 ": "1"},
		}.Normalize(now)
		got := issueFields(t, err)
		for field, code := range map[string]string{
			"sample_id": "RESERVED_SAMPLE_ID", "food_feed_type": "INVALID_ENUM", "sub_type": "MISSING_REQUIRED_FIELD", "region": "VALIDATION_ERROR",
			"province": "INVALID_TEXT", "district": "INVALID_TEXT", "collection_date": "INVALID_DATE", "purpose": "INVALID_ENUM",
			"sample_type": "INVALID_ENUM", "processing_type": "INVALID_ENUM", "collected_by": "VALIDATION_ERROR", "additional_info": "VALIDATION_ERROR",
			"screening_result": "INVALID_ENUM", "mycotoxin_results.bogus": "INVALID_TOXIN_CODE", "mycotoxin_results.AFB1": "INVALID_TOXIN_VALUE",
			"mycotoxin_results.afb1 results": "DUPLICATE_TOXIN",
		} {
			if got[field] != code {
				t.Errorf("issue[%s] = %q, want %q (all: %v)", field, got[field], code, got)
			}
		}
		if !strings.Contains(err.Error(), "sub_type is required") {
			t.Errorf("Error() = %q should join messages", err.Error())
		}
	})

	t.Run("stores canonical location and reports the right code per failure", func(t *testing.T) {
		t.Parallel()
		for _, tc := range []struct {
			region, province, wantRegion, wantProvince, field, code string
		}{
			{region: "southern", province: "Phuket", wantRegion: "Southern", wantProvince: "Phuket"},
			{region: "ภาคกลาง", province: "กรุงเทพฯ", wantRegion: "Central", wantProvince: "Bangkok"},
			{region: "Northern", province: "Atlantis", field: "province", code: "INVALID_ENUM"},
			{region: "R2", province: "P", field: "province", code: "INVALID_ENUM"},
			{region: "Southern", province: "Chiang Mai", field: "region", code: "REGION_MISMATCH"},
			{region: "R2", province: "Tak", field: "region", code: "REGION_MISMATCH"},
			{region: "", province: "Atlantis", field: "region", code: "MISSING_REQUIRED_FIELD"},
		} {
			in, err := CreateRequest{SubType: "Rice", Region: tc.region, Province: tc.province}.Normalize(now)
			if tc.code == "" {
				if err != nil || in.Fields.Region != tc.wantRegion || in.Fields.Province != tc.wantProvince {
					t.Errorf("%q/%q = %+v err=%v, want %s/%s", tc.region, tc.province, in.Fields, err, tc.wantRegion, tc.wantProvince)
				}
				continue
			}
			if got := issueFields(t, err); len(got) != 1 || got[tc.field] != tc.code {
				t.Errorf("%q/%q issues = %v, want only %s=%s", tc.region, tc.province, got, tc.field, tc.code)
			}
		}
	})

	t.Run("rejects the UNKNOWN catalog placeholder and an overlong sample_id", func(t *testing.T) {
		t.Parallel()
		_, err := CreateRequest{SampleID: strings.Repeat("x", 65), SubType: "S", Region: "Central", Province: "Bangkok", MycotoxinResults: map[string]ToxinInput{"UNKNOWN": "1"}}.Normalize(now)
		got := issueFields(t, err)
		if got["sample_id"] != "VALIDATION_ERROR" || got["mycotoxin_results.UNKNOWN"] != "INVALID_TOXIN_CODE" {
			t.Fatalf("issues = %v", got)
		}
	})
}

func TestPatchRequestNormalizeAndApply(t *testing.T) {
	t.Parallel()
	stamp := time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC)
	cur := SampleFields{
		FoodFeedType: strp("food"), SubType: "Rice", Region: "Northern", Province: "Chiang Mai", District: "D", CollectionDate: &stamp,
		Purpose: strp("research"), SampleType: strp("field"), ProcessingType: strp("raw"), ScreeningResult: nil,
		CollectedBy: strp("A"), AdditionalInfo: strp("note"), Status: "pending",
	}
	decode := func(t *testing.T, body string) PatchRequest {
		t.Helper()
		var r PatchRequest
		if err := json.Unmarshal([]byte(body), &r); err != nil {
			t.Fatalf("decode %s: %v", body, err)
		}
		return r
	}

	t.Run("partial update keeps absent fields, clears nulls, empties district, and derives completed", func(t *testing.T) {
		t.Parallel()
		p, err := decode(t, `{"updated_at":"2026-01-02T03:04:05Z","sub_type":" Corn ","collection_date":null,"purpose":null,"district":null,"screening_result":"negative","mycotoxin_results":{"AFB1":"ND"}}`).Normalize()
		if err != nil {
			t.Fatalf("Normalize: %v", err)
		}
		next := p.Apply(cur, "registered")
		if next.SubType != "Corn" || next.CollectionDate != nil || next.Purpose != nil || next.District != "" || *next.ScreeningResult != "negative" ||
			next.Status != "completed" || next.Region != "Northern" || *next.SampleType != "field" || *next.CollectedBy != "A" {
			t.Fatalf("Apply = %+v", next)
		}
		if len(p.Results) != 1 || !p.Results[0].IsBelowLOD || p.Results[0].Value != "0" {
			t.Fatalf("results = %+v", p.Results)
		}
	})

	t.Run("flagged is sticky against derived completion", func(t *testing.T) {
		t.Parallel()
		flagged := cur
		flagged.Status = "flagged"
		p, _ := decode(t, `{"updated_at":"2026-01-02T03:04:05Z","mycotoxin_results":{"DON":"5"}}`).Normalize()
		if got := p.Apply(flagged, "registered").Status; got != "flagged" {
			t.Errorf("status = %s, want flagged", got)
		}
		p, _ = decode(t, `{"updated_at":"2026-01-02T03:04:05Z","collection_date":"2026-02-03","food_feed_type":"feed","sample_type":"market","processing_type":"dried","collected_by":"B","additional_info":"x","region":"Central","province":"กทม"}`).Normalize()
		next := p.Apply(cur, "registered")
		if next.Status != "pending" || next.CollectionDate.Format("2006-01-02") != "2026-02-03" || *next.FoodFeedType != "feed" || next.Region != "Central" || next.Province != "Bangkok" {
			t.Errorf("explicit patch = %+v", next)
		}
	})

	t.Run("province alone sets the region, region alone is rejected, pairs must match", func(t *testing.T) {
		t.Parallel()
		ok, err := decode(t, `{"updated_at":"2026-01-02T03:04:05Z","province":"เชียงราย"}`).Normalize()
		next := ok.Apply(SampleFields{Region: "Southern", Province: "Phuket"}, "registered")
		if err != nil || next.Region != "Northern" || next.Province != "Chiang Rai" {
			t.Fatalf("province only = %+v err=%v", next, err)
		}
		pair, err := decode(t, `{"updated_at":"2026-01-02T03:04:05Z","region":"ภาคเหนือ","province":"Chiang Rai"}`).Normalize()
		if err != nil || *pair.Region.Value != "Northern" || *pair.Province.Value != "Chiang Rai" {
			t.Fatalf("matching pair = %+v err=%v", pair, err)
		}
		for body, want := range map[string]string{
			`{"updated_at":"2026-01-02T03:04:05Z","region":"Southern"}`:                  "region=REGION_MISMATCH",
			`{"updated_at":"2026-01-02T03:04:05Z","region":"Northern"}`:                  "region=REGION_MISMATCH",
			`{"updated_at":"2026-01-02T03:04:05Z","region":"Southern","province":"Nan"}`: "region=REGION_MISMATCH",
			`{"updated_at":"2026-01-02T03:04:05Z","province":"Atlantis"}`:                "province=INVALID_ENUM",
			`{"updated_at":"2026-01-02T03:04:05Z","province":null}`:                      "province=MISSING_REQUIRED_FIELD",
			`{"updated_at":"2026-01-02T03:04:05Z","province":" "}`:                       "province=MISSING_REQUIRED_FIELD",
			`{"updated_at":"2026-01-02T03:04:05Z","region":null,"province":"Nan"}`:       "region=MISSING_REQUIRED_FIELD",
		} {
			_, err := decode(t, body).Normalize()
			got := issueFields(t, err)
			field, code, _ := strings.Cut(want, "=")
			if len(got) != 1 || got[field] != code {
				t.Errorf("%s issues = %v, want %s", body, got, want)
			}
		}
		_, err = decode(t, `{"updated_at":"2026-01-02T03:04:05Z","region":"Southern"}`).Normalize()
		if !strings.Contains(err.Error(), "send province with region") {
			t.Errorf("region-only message = %q", err.Error())
		}
	})

	t.Run("flagged true flags and false restores the status of the latest process step", func(t *testing.T) {
		t.Parallel()
		on, _ := decode(t, `{"updated_at":"2026-01-02T03:04:05Z","flagged":true}`).Normalize()
		off, _ := decode(t, `{"updated_at":"2026-01-02T03:04:05Z","flagged":false}`).Normalize()
		flagged := cur
		flagged.Status = "flagged"
		for _, tc := range []struct {
			name   string
			patch  SamplePatch
			from   SampleFields
			latest string
			want   string
		}{
			{"flag a pending sample", on, cur, "registered", "flagged"},
			{"unflag to pending", off, flagged, "registered", "pending"},
			{"unflag to in_progress", off, flagged, "analyzing", "in_progress"},
			{"unflag to completed", off, flagged, "completed", "completed"},
			{"unflag a sample that is not flagged changes nothing", off, cur, "analyzing", "pending"},
		} {
			if got := tc.patch.Apply(tc.from, tc.latest).Status; got != tc.want {
				t.Errorf("%s: status = %s, want %s", tc.name, got, tc.want)
			}
		}
		withResults, _ := decode(t, `{"updated_at":"2026-01-02T03:04:05Z","flagged":false,"mycotoxin_results":{"DON":"5"}}`).Normalize()
		if got := withResults.Apply(flagged, "registered").Status; got != "completed" {
			t.Errorf("unflag with results = %s, want completed", got)
		}
	})

	t.Run("metadata-only edit leaves status alone", func(t *testing.T) {
		t.Parallel()
		p, _ := decode(t, `{"updated_at":"2026-01-02T03:04:05Z","additional_info":null}`).Normalize()
		if next := p.Apply(cur, "registered"); next.Status != "pending" || next.AdditionalInfo != nil {
			t.Errorf("Apply = %+v", next)
		}
	})

	t.Run("removes named results without completing the sample", func(t *testing.T) {
		t.Parallel()
		p, err := decode(t, `{"updated_at":"2026-01-02T03:04:05Z","remove_mycotoxin_results":["don"," Unknown toxin "]}`).Normalize()
		if err != nil || !slices.Equal(p.Removed, []string{"DON", "UNKNOWN"}) || len(p.Results) != 0 {
			t.Fatalf("Removed = %v Results = %v err=%v", p.Removed, p.Results, err)
		}
		if got := p.Apply(cur, "registered").Status; got != "pending" {
			t.Errorf("status = %s, want pending: a removal is not an outcome", got)
		}
	})

	t.Run("rejects unknown, repeated and contradictory removals", func(t *testing.T) {
		t.Parallel()
		_, err := decode(t, `{"updated_at":"2026-01-02T03:04:05Z","mycotoxin_results":{"AFB1":"1"},"remove_mycotoxin_results":["aflatoxin b1","bogus","DON","don"]}`).Normalize()
		got := issueFields(t, err)
		if len(got) != 3 || got["remove_mycotoxin_results.aflatoxin b1"] != "DUPLICATE_TOXIN" || got["remove_mycotoxin_results.bogus"] != "INVALID_TOXIN_CODE" ||
			got["remove_mycotoxin_results.don"] != "DUPLICATE_TOXIN" {
			t.Errorf("issues = %v", got)
		}
		_, err = decode(t, `{"updated_at":"2026-01-02T03:04:05Z","remove_mycotoxin_results":[]}`).Normalize()
		if got := issueFields(t, err); got["body"] != "NO_UPDATABLE_FIELDS" {
			t.Errorf("empty removal issues = %v", got)
		}
	})

	t.Run("rejects empty patches, nulls on required fields and bad values", func(t *testing.T) {
		t.Parallel()
		_, err := decode(t, `{"updated_at":"2026-01-02T03:04:05Z"}`).Normalize()
		if got := issueFields(t, err); got["body"] != "NO_UPDATABLE_FIELDS" {
			t.Errorf("empty patch issues = %v", got)
		}
		_, err = decode(t, `{"updated_at":"2026-01-02T03:04:05Z","sub_type":null,"region":" ","province":null,"district":"`+strings.Repeat("d", 101)+`"}`).Normalize()
		got := issueFields(t, err)
		if got["sub_type"] != "MISSING_REQUIRED_FIELD" || got["region"] != "MISSING_REQUIRED_FIELD" || got["province"] != "MISSING_REQUIRED_FIELD" ||
			got["district"] != "VALIDATION_ERROR" {
			t.Errorf("null/blank issues = %v", got)
		}
		_, err = decode(t, `{"updated_at":"2026-01-02T03:04:05Z","collection_date":"x","purpose":"x","mycotoxin_results":{"AFB1":"abc"}}`).Normalize()
		got = issueFields(t, err)
		if got["collection_date"] != "INVALID_DATE" || got["purpose"] != "INVALID_ENUM" || got["mycotoxin_results.AFB1"] != "INVALID_TOXIN_VALUE" {
			t.Errorf("bad value issues = %v", got)
		}
	})
}

func TestCollectionDateCalendarYears(t *testing.T) {
	t.Parallel()
	stamp := time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC)
	for _, raw := range []string{"2026-02-30", "0000-01-01", "0001-01-01"} {
		t.Run(raw, func(t *testing.T) {
			create, createErr := (CreateRequest{
				SubType: "Rice", Region: "Central", Province: "Bangkok", CollectionDate: &raw,
			}).Normalize(stamp)
			patch, patchErr := (PatchRequest{
				UpdatedAt: stamp, CollectionDate: Field[string]{Set: true, Value: &raw},
			}).Normalize()
			if raw == "0001-01-01" {
				want := time.Date(1, 1, 1, 0, 0, 0, 0, time.UTC)
				if d := create.Fields.CollectionDate; createErr != nil || d == nil || *d != want {
					t.Errorf("create date=%v err=%v, want %v", d, createErr, want)
				}
				if d := patch.CollectionDate.Value; patchErr != nil || !patch.CollectionDate.Set || d == nil || *d != want {
					t.Errorf("patch date=%v err=%v, want %v", d, patchErr, want)
				}
				return
			}
			want := []FieldIssue{{Field: "collection_date", Code: "INVALID_DATE", Message: "collection_date must match YYYY-MM-DD"}}
			for action, err := range map[string]error{"create": createErr, "patch": patchErr} {
				invalid, ok := errors.AsType[*InvalidError](err)
				if !ok || !slices.Equal(invalid.Issues, want) {
					t.Errorf("%s date=%s: got %v, want issues %+v", action, raw, err, want)
				}
			}
		})
	}
}

func TestMutationHelpers(t *testing.T) {
	t.Parallel()
	if DeriveStatus("flagged", true) != "flagged" || DeriveStatus("pending", true) != "completed" || DeriveStatus("in_progress", false) != "in_progress" {
		t.Error("DeriveStatus table mismatch")
	}
	if !AcceptableText("Rice", MaxLabelLen) || AcceptableText(" Rice", MaxLabelLen) || AcceptableText("Rice ", MaxLabelLen) {
		t.Fatal("AcceptableText must keep only text a write would store as it stands")
	}
	if AcceptableText("a\x00b", MaxLabelLen) || AcceptableText(string([]byte{0xff}), MaxLabelLen) || AcceptableText(strings.Repeat("x", 101), MaxLabelLen) {
		t.Fatal("AcceptableText must reject NUL, invalid UTF-8 and overlong text")
	}
	if !AcceptableSampleID("S-OK") || AcceptableSampleID("") || AcceptableSampleID(" S-OK") || AcceptableSampleID("TEST-1") || AcceptableSampleID("test-1") {
		t.Fatal("AcceptableSampleID must use the same sample_id check as a write")
	}

	now := time.Date(2026, 6, 1, 0, 0, 0, 0, time.UTC)
	d := time.Date(2024, 1, 1, 0, 0, 0, 0, time.UTC)
	for _, tc := range []struct {
		sub  string
		date *time.Time
		want string
	}{
		{"Rice", nil, "RIC-2026-"}, {"a", nil, "SAM-2026-"}, {"ข้าว", &d, "SAM-2024-"}, {"m1a2i3z4e", nil, "MAI-2026-"}, {"z-ea", nil, "ZEA-2026-"},
	} {
		if got := idPrefix(tc.sub, tc.date, now); got != tc.want {
			t.Errorf("idPrefix(%q) = %q, want %q", tc.sub, got, tc.want)
		}
	}
	for _, tc := range []struct {
		now  time.Time
		want string
	}{
		{time.Date(2026, 12, 31, 23, 59, 0, 0, platform.Bangkok), "RIC-2026-"},
		{time.Date(2027, 1, 1, 0, 0, 0, 0, platform.Bangkok), "RIC-2027-"},
	} {
		if got := idPrefix("Rice", nil, tc.now); got != tc.want {
			t.Errorf("idPrefix at %s = %q, want %q", tc.now, got, tc.want)
		}
	}

	fm := fieldMap(SampleFields{SubType: "S", CollectionDate: &d, Status: "pending"})
	if fm["collection_date"] != "2024-01-01" || fm["purpose"] != nil {
		t.Errorf("fieldMap = %v", fm)
	}

	diff := diffMaps(map[string]any{"a": "1", "b": nil, "c": "3", "gone": "x", "nilgone": nil}, map[string]any{"a": "2", "b": nil, "c": "3", "new": "n"})
	if len(diff) != 3 || diff["a"]["from"] != "1" || diff["a"]["to"] != "2" || diff["new"]["from"] != nil || diff["gone"]["from"] != "x" || diff["gone"]["to"] != nil {
		t.Errorf("diffMaps = %v", diff)
	}

	// The old value is the last copy and stays whole; the new one is in the sample, so it is shortened. A change past the cut is still a change.
	long := strings.Repeat("ก", 250)
	diff = diffMaps(map[string]any{"notes": long + "1"}, map[string]any{"notes": long + "2"})
	to, _ := diff["notes"]["to"].(string)
	if diff["notes"]["from"] != long+"1" || len([]rune(to)) != 201 || !strings.HasSuffix(to, "…") {
		t.Errorf("long diff = %v", diff)
	}
}
