package samples

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"math"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
	"github.com/agriscan-pro/agriscan/backend/internal/testdb"
)

func TestPGStoreIntegration(t *testing.T) {
	pool, _ := testdb.New(t)
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()

	ns := fmt.Sprintf("IT-SMP-%d", time.Now().UnixNano())

	mustID := func(q string, args ...any) int64 {
		var id int64
		if err := pool.QueryRow(ctx, q, args...).Scan(&id); err != nil {
			t.Fatalf("seed row (%s): %v", q, err)
		}
		return id
	}

	userAID := mustID(`INSERT INTO users (email, name, role, is_active) VALUES ($1, 'Researcher A', 'researcher', TRUE) RETURNING id`, strings.ToLower(ns+"-a@lab.th"))
	userBID := mustID(`INSERT INTO users (email, name, role, is_active) VALUES ($1, 'Researcher B', 'researcher', TRUE) RETURNING id`, strings.ToLower(ns+"-b@lab.th"))

	// Seed non-monotonic order across sample_id, received_at, and collection_date (+ NULL date) so all 6 sort modes differ!
	// Ordering:
	// - sample_id ASC:        A, B, C
	// - received_at ASC:      C (now-2h), A (now-1h), B (now)
	// - collection_date ASC:  B (May 10), A (May 20), C (NULL LAST)
	// - collection_date DESC: A (May 20), B (May 10), C (NULL LAST)
	sidA := ns + "-A-001"
	sidB := ns + "-B-002"
	sidC := ns + "-C-003"
	sampleADB := mustID(`
		INSERT INTO samples (sample_id, food_feed_type, sub_type, region, province, district, collection_date, purpose, sample_type, processing_type, status, screening_result, collected_by, additional_info, recorded_by_id, updated_by_id, received_at)
		VALUES ($1, 'food', 'Rice', 'Central', 'Bangkok', 'Chatuchak', '2026-05-20', 'research', 'field', 'raw', 'completed', 'positive', 'Collector A', 'Note A', $2, $2, NOW() - INTERVAL '1 hour')
		RETURNING id`, sidA, userAID)
	sampleBDB := mustID(`
		INSERT INTO samples (sample_id, food_feed_type, sub_type, region, province, district, collection_date, status, recorded_by_id, updated_by_id, received_at)
		VALUES ($1, 'feed', 'Maize', 'North', 'Chiang Mai', 'Mueang', '2026-05-10', 'pending', $2, $2, NOW())
		RETURNING id`, sidB, userBID)
	_ = mustID(`
		INSERT INTO samples (sample_id, food_feed_type, sub_type, region, province, district, collection_date, status, recorded_by_id, updated_by_id, received_at)
		VALUES ($1, 'feed', 'Sorghum', 'Northeast', 'Khon Kaen', 'Mueang', NULL, 'flagged', $2, $2, NOW() - INTERVAL '2 hour')
		RETURNING id`, sidC, userBID)

	// Explicit "0.0" NUMERIC with is_below_lod=FALSE + <LOD must NOT count positive; only AFB1(0.00001) & DON(500) are positive.
	if _, err := pool.Exec(ctx, `
		INSERT INTO mycotoxin_results (sample_id, toxin_code, value, is_below_lod, unit)
		VALUES
			($1, 'AFB1', 0.00001, FALSE, 'ug_kg'),
			($1, 'DON', 500, FALSE, 'ug_kg'),
			($1, 'FB1', 0.0, FALSE, 'ug_kg'),
			($1, 'OTA', 0, TRUE, 'ug_kg'),
			($2, 'AFB1', 0, TRUE, 'ug_kg')
	`, sampleADB, sampleBDB); err != nil {
		// sampleCDB intentionally left without mycotoxin results.
		t.Fatalf("insert results: %v", err)
	}

	store := NewPGStore(pool)

	// 1. Denied/public scope fails closed with 0 rows.
	deniedRows, deniedTotal, deniedCounts, err := store.List(ctx, ListFilter{
		QueryFilter: QueryFilter{Scope: rbac.ScopeFilter{ActorID: userAID, Scope: rbac.ScopePublic}}, Page: 1, PageSize: 25,
	})
	if err != nil || deniedTotal != 0 || deniedCounts != (StatusCounts{}) || len(deniedRows) != 0 {
		t.Fatalf("expected empty fail-closed result, got rows=%d total=%d err=%v", len(deniedRows), deniedTotal, err)
	}

	// 2. Own scope filters exclusively to researcher A's 1 sample (even with empty Search).
	ownRows, ownTotal, ownCounts, err := store.List(ctx, ListFilter{
		QueryFilter: QueryFilter{Scope: rbac.ScopeFilter{ActorID: userAID, Scope: rbac.ScopeOwnSamples}}, Page: 1, PageSize: 25,
	})
	if err != nil || ownTotal != 1 || ownCounts != (StatusCounts{Completed: 1}) || len(ownRows) != 1 || ownRows[0].SampleID != sidA {
		t.Fatalf("own scope list mismatch: total=%d rows=%+v err=%v", ownTotal, ownRows, err)
	}
	if ownRows[0].TestedToxinCount != 4 || ownRows[0].PositiveToxinCount != 2 {
		t.Fatalf("explicit 0.0 must not count positive: %+v", ownRows[0])
	}
	if ownRows[0].CollectionDate == nil || *ownRows[0].CollectionDate != "2026-05-20" ||
		ownRows[0].RecordedByName == nil || *ownRows[0].RecordedByName != "Researcher A" {
		t.Fatalf("unexpected summary fields: %+v", ownRows[0])
	}

	// 3. Individual equality and date-range filters isolate exact expected subsets.
	fromMay15 := time.Date(2026, 5, 15, 0, 0, 0, 0, time.UTC)
	toMay15 := time.Date(2026, 5, 15, 0, 0, 0, 0, time.UTC)
	for _, tc := range []struct {
		name   string
		filter QueryFilter
		want   []string
	}{
		{"search", QueryFilter{Search: sidB}, []string{sidB}},
		{"region", QueryFilter{Search: ns, Region: []string{"Northeast"}}, []string{sidC}},
		{"province", QueryFilter{Search: ns, Province: []string{"Bangkok"}}, []string{sidA}},
		{"sub_type", QueryFilter{Search: ns, SubType: []string{"Maize"}}, []string{sidB}},
		{"food_feed_type", QueryFilter{Search: ns, FoodFeedType: "food"}, []string{sidA}},
		{"status", QueryFilter{Search: ns, Status: "flagged"}, []string{sidC}},
		{"from excludes May 10 and NULL", QueryFilter{Search: ns, From: &fromMay15}, []string{sidA}},
		{"to excludes May 20 and NULL", QueryFilter{Search: ns, To: &toMay15}, []string{sidB}},
	} {
		qf := tc.filter
		qf.Scope = rbac.ScopeFilter{Scope: rbac.ScopeLabAllSamples}
		rows, total, _, err := store.List(ctx, ListFilter{QueryFilter: qf, Page: 1, PageSize: 10})
		if err != nil || int(total) != len(tc.want) || len(rows) != len(tc.want) || rows[0].SampleID != tc.want[0] {
			t.Errorf("%s: got total=%d rows=%+v err=%v, want %v", tc.name, total, rows, err, tc.want)
		}
	}

	// 3b. Repeated values are OR within a field, AND across fields, and always AND with own_samples scope.
	lab := rbac.ScopeFilter{Scope: rbac.ScopeLabAllSamples}
	for _, tc := range []struct {
		name   string
		scope  rbac.ScopeFilter
		filter QueryFilter
		want   []string
	}{
		{"region OR", lab, QueryFilter{Region: []string{"Central", "Northeast"}}, []string{sidA, sidC}},
		{"province OR", lab, QueryFilter{Province: []string{"Chiang Mai", "Khon Kaen", "Nowhere"}}, []string{sidB, sidC}},
		{"sub_type OR", lab, QueryFilter{SubType: []string{"Rice", "Maize"}}, []string{sidA, sidB}},
		{"dedupe and blanks", lab, QueryFilter{Region: []string{" Central ", "Central", ""}}, []string{sidA}},
		{"mixed fields AND", lab, QueryFilter{Region: []string{"Central", "North"}, SubType: []string{"Maize", "Sorghum"}}, []string{sidB}},
		{"mixed fields AND empty", lab, QueryFilter{Region: []string{"Central"}, Province: []string{"Khon Kaen"}}, nil},
		{"own scope never leaks", rbac.ScopeFilter{ActorID: userAID, Scope: rbac.ScopeOwnSamples},
			QueryFilter{Region: []string{"Central", "North", "Northeast"}}, []string{sidA}},
		{"own scope other user", rbac.ScopeFilter{ActorID: userBID, Scope: rbac.ScopeOwnSamples},
			QueryFilter{Province: []string{"Bangkok", "Chiang Mai"}}, []string{sidB}},
		{"recorded_by A", lab, QueryFilter{RecordedBy: "me", RecordedByID: userAID}, []string{sidA}},
		{"recorded_by B never shows A", lab, QueryFilter{RecordedBy: "me", RecordedByID: userBID}, []string{sidB, sidC}},
	} {
		qf := tc.filter
		qf.Scope, qf.Search, qf.Sort = tc.scope, ns, "sample_id_asc"
		rows, total, _, err := store.List(ctx, ListFilter{QueryFilter: qf, Page: 1, PageSize: 10})
		got := make([]string, 0, len(rows))
		for _, r := range rows {
			got = append(got, r.SampleID)
		}
		if err != nil || int(total) != len(tc.want) || !slices.Equal(got, tc.want) && (len(got) != 0 || len(tc.want) != 0) {
			t.Errorf("%s: got total=%d rows=%v err=%v, want %v", tc.name, total, got, err, tc.want)
		}
	}

	_, recordedTotal, recordedCounts, err := store.List(ctx, ListFilter{
		QueryFilter: QueryFilter{Scope: lab, Search: ns, RecordedBy: "me", RecordedByID: userAID, Sort: "sample_id_asc"},
		Page:        1, PageSize: 10,
	})
	if err != nil || recordedTotal != 1 || recordedCounts != (StatusCounts{Completed: 1}) {
		t.Fatalf("recorded_by counts must follow the same filter: total=%d counts=%+v err=%v", recordedTotal, recordedCounts, err)
	}

	missingIDRows, missingIDTotal, missingIDCounts, err := store.List(ctx, ListFilter{
		QueryFilter: QueryFilter{Scope: lab, Search: ns, RecordedBy: "me", Sort: "sample_id_asc"},
		Page:        1, PageSize: 10,
	})
	if err != nil || missingIDTotal != 0 || missingIDCounts != (StatusCounts{}) || len(missingIDRows) != 0 {
		t.Fatalf("recorded_by=me without an account id must give no rows: total=%d rows=%d err=%v", missingIDTotal, len(missingIDRows), err)
	}

	// 4. All 6 sort modes enforce exact distinct ordering (including NULLS LAST).
	for _, tc := range []struct {
		sort string
		want [3]string
	}{
		{"", [3]string{sidB, sidA, sidC}},
		{"received_at_desc", [3]string{sidB, sidA, sidC}},
		{"received_at_asc", [3]string{sidC, sidA, sidB}},
		{"collection_date_desc", [3]string{sidA, sidB, sidC}},
		{"collection_date_asc", [3]string{sidB, sidA, sidC}},
		{"sample_id_asc", [3]string{sidA, sidB, sidC}},
		{"sample_id_desc", [3]string{sidC, sidB, sidA}},
	} {
		rows, total, _, err := store.List(ctx, ListFilter{
			QueryFilter: QueryFilter{Scope: rbac.ScopeFilter{Scope: rbac.ScopeLabAllSamples}, Search: ns, Sort: tc.sort}, Page: 1, PageSize: 10,
		})
		if err != nil || total != 3 || len(rows) != 3 ||
			rows[0].SampleID != tc.want[0] || rows[1].SampleID != tc.want[1] || rows[2].SampleID != tc.want[2] {
			t.Errorf("sort=%q got [%s %s %s] err=%v, want %v", tc.sort, rows[0].SampleID, rows[1].SampleID, rows[2].SampleID, err, tc.want)
		}
	}

	// 4b. Column sorts (region/province/district/food_feed_type/status) with ties, NULLs and id tie-break.
	nsCol := fmt.Sprintf("IT-SMC-%d", time.Now().UnixNano())
	colRows := []struct{ region, province, district, fft, status string }{
		{"R2", "P1", "D2", "food", "pending"},
		{"R1", "P2", "D1", "", "flagged"},
		{"R2", "P1", "D1", "feed", "completed"},
		{"R1", "P2", "D2", "feed", "pending"},
		{"R3", "P3", "D1", "", "completed"},
	}
	userColID := mustID(`INSERT INTO users (email, name, role, is_active) VALUES ($1, 'Column Sorter', 'researcher', TRUE) RETURNING id`, strings.ToLower(ns+"-col@lab.th"))
	for i, r := range colRows {
		var fft any
		if r.fft != "" {
			fft = r.fft
		}
		_ = mustID(`
			INSERT INTO samples (sample_id, food_feed_type, sub_type, region, province, district, status, recorded_by_id, updated_by_id)
			VALUES ($1, $2, 'Rice', $3, $4, $5, $6, $7, $7) RETURNING id`,
			fmt.Sprintf("%s-N%d", nsCol, i+1), fft, r.region, r.province, r.district, r.status, userColID)
	}
	for _, tc := range []struct {
		sort string
		want []int
	}{
		{"region_asc", []int{2, 4, 1, 3, 5}},
		{"region_desc", []int{5, 3, 1, 4, 2}},
		{"province_asc", []int{1, 3, 2, 4, 5}},
		{"province_desc", []int{5, 4, 2, 3, 1}},
		{"district_asc", []int{2, 3, 5, 1, 4}},
		{"district_desc", []int{4, 1, 5, 3, 2}},
		{"food_feed_type_asc", []int{3, 4, 1, 2, 5}},
		{"food_feed_type_desc", []int{1, 4, 3, 5, 2}},
		{"status_asc", []int{3, 5, 2, 1, 4}},
		{"status_desc", []int{4, 1, 2, 5, 3}},
	} {
		rows, _, _, err := store.List(ctx, ListFilter{
			QueryFilter: QueryFilter{Scope: rbac.ScopeFilter{Scope: rbac.ScopeLabAllSamples}, Search: nsCol, Sort: tc.sort}, Page: 1, PageSize: 10,
		})
		if err != nil || len(rows) != len(tc.want) {
			t.Fatalf("sort=%q rows=%d err=%v", tc.sort, len(rows), err)
		}
		for i, n := range tc.want {
			if want := fmt.Sprintf("%s-N%d", nsCol, n); rows[i].SampleID != want {
				t.Errorf("sort=%q pos %d = %s, want %s", tc.sort, i, rows[i].SampleID, want)
			}
		}
		// The second page holds the third and fourth row of the whole order, not of the rows as they are stored. The same
		// rows are asked for by their owner here, because a query without a search runs another way.
		second, _, _, err := store.List(ctx, ListFilter{
			QueryFilter: QueryFilter{Scope: rbac.ScopeFilter{Scope: rbac.ScopeOwnSamples, ActorID: userColID}, Sort: tc.sort}, Page: 2, PageSize: 2,
		})
		if err != nil || len(second) != 2 || second[0].SampleID != rows[2].SampleID || second[1].SampleID != rows[3].SampleID {
			t.Errorf("sort=%q page 2 = %+v err=%v, want %s and %s", tc.sort, second, err, rows[2].SampleID, rows[3].SampleID)
		}
	}

	// 5. Pagination OFFSET multiplication ((Page-1)*PageSize = 2).
	page2Rows, page2Total, _, err := store.List(ctx, ListFilter{
		QueryFilter: QueryFilter{Scope: rbac.ScopeFilter{Scope: rbac.ScopeLabAllSamples}, Search: ns, Sort: "sample_id_asc"}, Page: 2, PageSize: 2,
	})
	if err != nil || page2Total != 3 || len(page2Rows) != 1 || page2Rows[0].SampleID != sidC {
		t.Fatalf("page 2 offset failed: total=%d rows=%+v err=%v", page2Total, page2Rows, err)
	}

	// 6. GetBySampleID returns full metadata + exact "0.00001" and explicit "0.0" SQL-computed PositiveToxinCount=2.
	detail, err := store.GetBySampleID(ctx, sidA)
	if err != nil {
		t.Fatalf("GetBySampleID: %v", err)
	}
	if detail.TestedToxinCount != 4 || detail.PositiveToxinCount != 2 || len(detail.MycotoxinResults) != 4 ||
		detail.FoodFeedType == nil || *detail.FoodFeedType != "food" || detail.SubType != "Rice" ||
		detail.Region != "Central" || detail.Province != "Bangkok" || detail.District != "Chatuchak" ||
		detail.Purpose == nil || *detail.Purpose != "research" || detail.SampleType == nil || *detail.SampleType != "field" ||
		detail.ProcessingType == nil || *detail.ProcessingType != "raw" || detail.Status != "completed" ||
		detail.ScreeningResult == nil || *detail.ScreeningResult != "positive" ||
		detail.CollectedBy == nil || *detail.CollectedBy != "Collector A" ||
		detail.AdditionalInfo == nil || *detail.AdditionalInfo != "Note A" ||
		detail.RecordedByID == nil || *detail.RecordedByID != userAID || detail.CreatedAt.IsZero() {
		t.Fatalf("detail mismatch: %+v", detail)
	}
	if detail.MycotoxinResults[0].ToxinCode != "AFB1" || detail.MycotoxinResults[0].Value != "0.00001" || detail.MycotoxinResults[0].IsBelowLOD ||
		detail.MycotoxinResults[1].ToxinCode != "DON" || detail.MycotoxinResults[1].Value != "500" || detail.MycotoxinResults[1].IsBelowLOD ||
		detail.MycotoxinResults[2].ToxinCode != "FB1" || detail.MycotoxinResults[2].Value != "0.0" || detail.MycotoxinResults[2].IsBelowLOD ||
		detail.MycotoxinResults[3].ToxinCode != "OTA" || detail.MycotoxinResults[3].Value != "0" || !detail.MycotoxinResults[3].IsBelowLOD {
		t.Fatalf("unexpected mycotoxin results: %+v", detail.MycotoxinResults)
	}

	// Sample with 0 mycotoxins returns empty slice + 0/0 counts via LATERAL agg, and ILIKE wildcard chars (% / _) are escaped.
	detailEmpty, err := store.GetBySampleID(ctx, sidC)
	if err != nil || detailEmpty.TestedToxinCount != 0 || detailEmpty.PositiveToxinCount != 0 || len(detailEmpty.MycotoxinResults) != 0 {
		t.Fatalf("expected 0/0 counts & empty results for sidC, got %+v err=%v", detailEmpty, err)
	}
	for _, wild := range []string{"%", "_"} {
		wRows, wTotal, _, err := store.List(ctx, ListFilter{
			QueryFilter: QueryFilter{Scope: rbac.ScopeFilter{ActorID: userAID, Scope: rbac.ScopeOwnSamples}, Search: wild}, Page: 1, PageSize: 10,
		})
		if err != nil || wTotal != 0 || len(wRows) != 0 {
			t.Fatalf("ILIKE wildcard %q should match 0 owned rows, got total=%d rows=%+v err=%v", wild, wTotal, wRows, err)
		}
	}

	// 7. ErrNotFound + real PG errors.
	if _, err := store.GetBySampleID(ctx, ns+"-MISSING"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("expected ErrNotFound, got %v", err)
	}
	cancelCtx, cancelChild := context.WithCancel(ctx)
	cancelChild()
	if _, _, _, err := store.List(cancelCtx, ListFilter{
		QueryFilter: QueryFilter{Scope: rbac.ScopeFilter{Scope: rbac.ScopeLabAllSamples}}, Page: 1, PageSize: 10,
	}); !errors.Is(err, context.Canceled) {
		t.Fatalf("expected context.Canceled from List, got %v", err)
	}
	if _, err := store.GetBySampleID(ctx, "bad\x00id"); err == nil || errors.Is(err, ErrNotFound) {
		t.Fatalf("expected wrapped PG error on NUL byte sample_id, got %v", err)
	}

	late := SampleLocation{Region: "South-" + ns, Province: "Province-" + ns}
	if _, err := pool.Exec(ctx, `
		INSERT INTO samples (sample_id, sub_type, region, province, recorded_by_id)
		SELECT $1 || '-loc-' || n, 'Rice', 'Central', 'Bangkok', $2::bigint FROM generate_series(1, 25) AS n
		UNION ALL SELECT $1 || '-loc-late', 'Rice', $3, $4, $2
		UNION ALL SELECT $1 || '-loc-partial', 'Rice', ' Legacy ', $4, $2
		UNION ALL SELECT $1 || '-loc-blank', 'Rice', '', '', $2`, ns, userAID, late.Region, late.Province); err != nil {
		t.Fatal(err)
	}
	locationsA := []SampleLocation{{Province: late.Province}, {Region: "Central", Province: "Bangkok"}, late}
	locationsB := []SampleLocation{{Region: "North", Province: "Chiang Mai"}, {Region: "Northeast", Province: "Khon Kaen"}}
	for id, expected := range map[int64][]SampleLocation{userAID: locationsA, userBID: locationsB, math.MaxInt64: {}} {
		opts, err := store.ListFilterOptions(ctx, rbac.ScopeFilter{Scope: rbac.ScopeOwnSamples, ActorID: id})
		got := opts.Locations
		if err != nil || got == nil || !slices.Equal(got, expected) {
			t.Fatalf("locations for %d = %+v, err=%v, want %+v", id, got, err, expected)
		}
	}
	allOpts, err := store.ListFilterOptions(ctx, rbac.ScopeFilter{Scope: rbac.ScopeLabAllSamples})
	all := allOpts.Locations
	if err != nil || !slices.Contains(all, late) || !slices.Contains(all, locationsB[0]) {
		t.Fatalf("lab locations = %+v, err=%v", all, err)
	}
	if _, err := store.ListFilterOptions(ctx, rbac.ScopeFilter{Scope: rbac.ScopePublic}); !errors.Is(err, ErrScopeForbidden) {
		t.Fatalf("expected ErrScopeForbidden, got %v", err)
	}
	if _, err := store.ListFilterOptions(cancelCtx, rbac.ScopeFilter{Scope: rbac.ScopeLabAllSamples}); !errors.Is(err, context.Canceled) {
		t.Fatalf("expected context.Canceled, got %v", err)
	}

	testStatusCountsAndSubTypes(ctx, t, pool, store, ns)
}

func testStatusCountsAndSubTypes(ctx context.Context, t *testing.T, pool *pgxpool.Pool, store *PGStore, ns string) {
	t.Helper()
	var uid, otherUID int64
	if err := pool.QueryRow(ctx, `INSERT INTO users (email, name, role, is_active) VALUES ($1, 'Researcher C', 'researcher', TRUE) RETURNING id`, strings.ToLower(ns+"-c@lab.th")).Scan(&uid); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `INSERT INTO users (email, name, role, is_active) VALUES ($1, 'Researcher D', 'researcher', TRUE) RETURNING id`, strings.ToLower(ns+"-d@lab.th")).Scan(&otherUID); err != nil {
		t.Fatal(err)
	}
	seed := []struct {
		suffix, status, subType string
		owner                   int64
	}{
		{"s1", "pending", "Wheat", uid},
		{"s2", "pending", " Barley ", uid},
		{"s3", "in_progress", "Wheat", uid},
		{"s4", "completed", "", uid},
		{"s5", "completed", "   ", uid},
		{"s6", "completed", "Oat", uid},
		{"s7", "flagged", "Zea", otherUID},
	}
	for _, r := range seed {
		if _, err := pool.Exec(ctx, `INSERT INTO samples (sample_id, sub_type, region, province, status, recorded_by_id) VALUES ($1, $2, '', '', $3, $4)`, ns+"-sc-"+r.suffix, r.subType, r.status, r.owner); err != nil {
			t.Fatal(err)
		}
	}
	list := func(qf QueryFilter) (int64, StatusCounts) {
		t.Helper()
		_, total, counts, err := store.List(ctx, ListFilter{QueryFilter: qf, Page: 1, PageSize: 1})
		if err != nil {
			t.Fatal(err)
		}
		return total, counts
	}
	lab := rbac.ScopeFilter{Scope: rbac.ScopeLabAllSamples}
	own := rbac.ScopeFilter{Scope: rbac.ScopeOwnSamples, ActorID: uid}

	// Counts cover the whole filtered set, not just the requested page (PageSize 1).
	if total, c := list(QueryFilter{Scope: lab, Search: ns + "-sc-"}); total != 7 || c != (StatusCounts{Pending: 2, InProgress: 1, Completed: 3, Flagged: 1}) {
		t.Fatalf("lab counts: total=%d counts=%+v", total, c)
	}
	// The status filter narrows total, which the table pages through, but not the counts behind the status cards.
	all := StatusCounts{Pending: 2, InProgress: 1, Completed: 3, Flagged: 1}
	for status, want := range map[string]int64{"pending": 2, "in_analysis": 3, "completed": 3, "flagged": 1} {
		if total, c := list(QueryFilter{Scope: lab, Search: ns + "-sc-", Status: status}); total != want || c != all {
			t.Fatalf("status %s: total=%d counts=%+v", status, total, c)
		}
	}
	// The scope still applies to the counts while a status with no own rows is selected.
	if total, c := list(QueryFilter{Scope: own, Search: ns + "-sc-", Status: "flagged"}); total != 0 || c != (StatusCounts{Pending: 2, InProgress: 1, Completed: 3}) {
		t.Fatalf("own flagged: total=%d counts=%+v", total, c)
	}
	rows, _, _, err := store.List(ctx, ListFilter{QueryFilter: QueryFilter{Scope: lab, Search: ns + "-sc-", Status: "flagged"}, Page: 1, PageSize: 10})
	if err != nil || len(rows) != 1 || rows[0].SampleID != ns+"-sc-s7" {
		t.Fatalf("flagged rows: %+v %v", rows, err)
	}
	// Own scope excludes the other user's flagged row.
	if total, c := list(QueryFilter{Scope: own, Search: ns + "-sc-"}); total != 6 || c != (StatusCounts{Pending: 2, InProgress: 1, Completed: 3}) {
		t.Fatalf("own counts: total=%d counts=%+v", total, c)
	}
	// Empty result keeps all four zeros.
	if total, c := list(QueryFilter{Scope: lab, Search: ns + "-no-such-row"}); total != 0 || c != (StatusCounts{}) {
		t.Fatalf("empty counts: total=%d counts=%+v", total, c)
	}

	// Sub types: distinct, trimmed, non-empty, ascending, scope respected.
	opts, err := store.ListFilterOptions(ctx, own)
	if err != nil || !slices.Equal(opts.SubTypes, []string{"Barley", "Oat", "Wheat"}) {
		t.Fatalf("own sub_types = %+v err=%v", opts.SubTypes, err)
	}
	opts, err = store.ListFilterOptions(ctx, rbac.ScopeFilter{Scope: rbac.ScopeOwnSamples, ActorID: otherUID})
	if err != nil || !slices.Equal(opts.SubTypes, []string{"Zea"}) {
		t.Fatalf("other sub_types = %+v err=%v", opts.SubTypes, err)
	}
	opts, err = store.ListFilterOptions(ctx, rbac.ScopeFilter{Scope: rbac.ScopeOwnSamples, ActorID: math.MaxInt64})
	if err != nil || opts.SubTypes == nil || len(opts.SubTypes) != 0 || opts.Locations == nil {
		t.Fatalf("empty options = %+v err=%v", opts, err)
	}
	// Mixed case sorts case-insensitively; exact-case ties fall back to byte order.
	var mixedUID int64
	if err := pool.QueryRow(ctx, `INSERT INTO users (email, name, role, is_active) VALUES ($1, 'Researcher E', 'researcher', TRUE) RETURNING id`, strings.ToLower(ns+"-e@lab.th")).Scan(&mixedUID); err != nil {
		t.Fatal(err)
	}
	for i, v := range []string{"rice", "Maize", "barley", "Rice"} {
		if _, err := pool.Exec(ctx, `INSERT INTO samples (sample_id, sub_type, region, province, status, recorded_by_id) VALUES ($1, $2, '', '', 'pending', $3)`, fmt.Sprintf("%s-mc-%d", ns, i), v, mixedUID); err != nil {
			t.Fatal(err)
		}
	}
	opts, err = store.ListFilterOptions(ctx, rbac.ScopeFilter{Scope: rbac.ScopeOwnSamples, ActorID: mixedUID})
	if err != nil || !slices.Equal(opts.SubTypes, []string{"barley", "Maize", "Rice", "rice"}) {
		t.Fatalf("mixed-case sub_types = %+v err=%v", opts.SubTypes, err)
	}
	opts, err = store.ListFilterOptions(ctx, lab)
	if err != nil || !slices.IsSortedFunc(opts.SubTypes, func(a, b string) int {
		return cmp.Or(cmp.Compare(strings.ToLower(a), strings.ToLower(b)), cmp.Compare(a, b))
	}) || !slices.Contains(opts.SubTypes, "Barley") || !slices.Contains(opts.SubTypes, "Zea") || slices.Contains(opts.SubTypes, "") {
		t.Fatalf("lab sub_types = %+v err=%v", opts.SubTypes, err)
	}
}

type queryRecorder struct{ sql []string }

func (r *queryRecorder) TraceQueryStart(ctx context.Context, _ *pgx.Conn, data pgx.TraceQueryStartData) context.Context {
	r.sql = append(r.sql, data.SQL)
	return ctx
}

func (r *queryRecorder) TraceQueryEnd(context.Context, *pgx.Conn, pgx.TraceQueryEndData) {}

var pageCutByID = regexp.MustCompile(`page AS \(\s*SELECT s\.id FROM matched s WHERE .+ ORDER BY .+ LIMIT \$\d+ OFFSET \$\d+\s*\)`)

// A text search costs much per row, so the list query must run it once. Without one the CTE stays inline, so that
// the count and the page can each use their own index of samples.
func TestPGStoreListRunsATextSearchOnce(t *testing.T) {
	_, dsn := testdb.New(t)
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()

	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		t.Fatalf("parse dsn: %v", err)
	}
	recorder := &queryRecorder{}
	cfg.ConnConfig.Tracer = recorder
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatalf("pool: %v", err)
	}
	t.Cleanup(pool.Close)

	for _, tc := range []struct{ search, want string }{
		{"", "matched AS NOT MATERIALIZED"},
		{"  ", "matched AS NOT MATERIALIZED"},
		{"LAB", "matched AS MATERIALIZED"},
	} {
		recorder.sql = nil
		_, _, _, err := NewPGStore(pool).List(ctx, ListFilter{
			QueryFilter: QueryFilter{Scope: rbac.ScopeFilter{Scope: rbac.ScopeLabAllSamples}, Search: tc.search}, Page: 1, PageSize: 10,
		})
		if err != nil {
			t.Fatalf("list with search %q: %v", tc.search, err)
		}
		sent := strings.Join(recorder.sql, "\n")
		if !strings.Contains(sent, tc.want) {
			t.Errorf("search %q: want %q in the query, got:\n%s", tc.search, tc.want, sent)
		}
		// Whole rows, or a LIMIT after the ROW_NUMBER, make a sorted page two to eight times as slow on 50,000 samples.
		if strings.Contains(sent, "SELECT s.* FROM samples s") || !pageCutByID.MatchString(sent) {
			t.Errorf("search %q: want the page cut by id alone before its rows are read, got:\n%s", tc.search, sent)
		}
	}
}

func TestPGStoreListProcessStateAndSampleType(t *testing.T) {
	pool, _ := testdb.New(t)
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()

	ns := fmt.Sprintf("IT-SMP-PS-%d", time.Now().UnixNano())
	mustID := func(q string, args ...any) int64 {
		var id int64
		if err := pool.QueryRow(ctx, q, args...).Scan(&id); err != nil {
			t.Fatalf("seed row (%s): %v", q, err)
		}
		return id
	}
	ownerA := mustID(`INSERT INTO users (email, name, role, is_active) VALUES ($1, 'Researcher PS A', 'researcher', TRUE) RETURNING id`, strings.ToLower(ns+"-a@lab.th"))
	ownerB := mustID(`INSERT INTO users (email, name, role, is_active) VALUES ($1, 'Researcher PS B', 'researcher', TRUE) RETURNING id`, strings.ToLower(ns+"-b@lab.th"))

	insertSample := func(suffix string, sampleType any, status string, owner int64) int64 {
		return mustID(`
			INSERT INTO samples (sample_id, sub_type, region, province, sample_type, status, recorded_by_id)
			VALUES ($1, 'Rice', 'Central', 'Bangkok', $2, $3, $4)
			RETURNING id`, ns+"-"+suffix, sampleType, status, owner)
	}
	sampleA := insertSample("field", "field", "completed", ownerA)
	_ = insertSample("market", "market", "pending", ownerB)
	sampleC := insertSample("null", nil, "flagged", ownerA)
	sampleD := insertSample("storage", "storage", "completed", ownerB)

	if _, err := pool.Exec(ctx, `
		INSERT INTO sample_process_logs (sample_id, state, created_at) VALUES
			($1, 'registered', NOW()),
			($1, 'completed', NOW() - INTERVAL '1 day'),
			($2, 'registered', NOW()),
			($3, 'preparing', NOW())
	`, sampleA, sampleC, sampleD); err != nil {
		t.Fatalf("insert process logs: %v", err)
	}

	store := NewPGStore(pool)
	lab := rbac.ScopeFilter{Scope: rbac.ScopeLabAllSamples}
	ownA := rbac.ScopeFilter{ActorID: ownerA, Scope: rbac.ScopeOwnSamples}

	list := func(scope rbac.ScopeFilter, f QueryFilter) ([]SampleListItem, int64, StatusCounts) {
		t.Helper()
		f.Scope, f.Search, f.Sort = scope, ns, "sample_id_asc"
		rows, total, counts, err := store.List(ctx, ListFilter{QueryFilter: f, Page: 1, PageSize: 10})
		if err != nil {
			t.Fatalf("List(%+v): %v", f, err)
		}
		return rows, total, counts
	}
	state := func(r SampleListItem) string {
		if r.ProcessState == nil {
			return "<nil>"
		}
		return *r.ProcessState
	}

	allRows, allTotal, allCounts := list(lab, QueryFilter{})
	if allTotal != 4 || len(allRows) != 4 ||
		allRows[0].SampleID != ns+"-field" || state(allRows[0]) != "completed" ||
		allRows[1].SampleID != ns+"-market" || allRows[1].ProcessState != nil ||
		allRows[2].SampleID != ns+"-null" || state(allRows[2]) != "registered" ||
		allRows[3].SampleID != ns+"-storage" || state(allRows[3]) != "preparing" {
		t.Fatalf("process states mismatch: total=%d rows=%+v counts=%+v", allTotal, allRows, allCounts)
	}
	if allCounts != (StatusCounts{Pending: 1, Completed: 2, Flagged: 1}) {
		t.Fatalf("unfiltered counts = %+v", allCounts)
	}

	fieldRows, fieldTotal, fieldCounts := list(lab, QueryFilter{SampleType: []string{"field", "field", " "}})
	if fieldTotal != 1 || len(fieldRows) != 1 || fieldRows[0].SampleID != ns+"-field" || state(fieldRows[0]) != "completed" ||
		fieldCounts != (StatusCounts{Completed: 1}) {
		t.Fatalf("field filter: total=%d rows=%+v counts=%+v", fieldTotal, fieldRows, fieldCounts)
	}
	// NULL sample_type is excluded by a sample_type filter; two values are OR within the field.
	fieldMarket, fmTotal, fmCounts := list(lab, QueryFilter{SampleType: []string{"market", "field"}})
	if fmTotal != 2 || len(fieldMarket) != 2 ||
		fieldMarket[0].SampleID != ns+"-field" || fieldMarket[1].SampleID != ns+"-market" ||
		fmCounts != (StatusCounts{Pending: 1, Completed: 1}) {
		t.Fatalf("field+market filter: total=%d rows=%+v counts=%+v", fmTotal, fieldMarket, fmCounts)
	}
	// status narrows total/rows, while status_counts still follows sample_type and ignores status.
	doneRows, doneTotal, doneCounts := list(lab, QueryFilter{SampleType: []string{"field", "market"}, Status: "completed"})
	if doneTotal != 1 || len(doneRows) != 1 || doneRows[0].SampleID != ns+"-field" ||
		doneCounts != (StatusCounts{Pending: 1, Completed: 1}) {
		t.Fatalf("sample_type + status: total=%d rows=%+v counts=%+v", doneTotal, doneRows, doneCounts)
	}
	// Own scope still applies with the sample_type filter and never includes another owner's row.
	ownRows, ownTotal, ownCounts := list(ownA, QueryFilter{SampleType: []string{"field", "market"}})
	if ownTotal != 1 || len(ownRows) != 1 || ownRows[0].SampleID != ns+"-field" ||
		ownCounts != (StatusCounts{Completed: 1}) {
		t.Fatalf("own sample_type filter: total=%d rows=%+v counts=%+v", ownTotal, ownRows, ownCounts)
	}
	ownAll, ownAllTotal, ownAllCounts := list(ownA, QueryFilter{})
	if ownAllTotal != 2 || len(ownAll) != 2 || ownAll[0].SampleID != ns+"-field" || ownAll[1].SampleID != ns+"-null" ||
		ownAllCounts != (StatusCounts{Completed: 1, Flagged: 1}) {
		t.Fatalf("own all rows: total=%d rows=%+v counts=%+v", ownAllTotal, ownAll, ownAllCounts)
	}
}
