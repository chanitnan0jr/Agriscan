package export

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
	"github.com/agriscan-pro/agriscan/backend/internal/samples"
	"github.com/agriscan-pro/agriscan/backend/internal/testdb"
)

func openExportTestPool(t *testing.T) *pgxpool.Pool {
	t.Helper()
	pool, _ := testdb.New(t)
	return pool
}

// results reads the two lists of a row as one, in order of the codes.
func results(t *testing.T, r Row) []string {
	t.Helper()
	if len(r.Codes) != len(r.Values) {
		t.Fatalf("%d codes and %d values: %+v", len(r.Codes), len(r.Values), r)
	}
	out := make([]string, len(r.Codes))
	for i, code := range r.Codes {
		out[i] = code + "=" + r.Values[i]
	}
	slices.Sort(out)
	return out
}

func TestPGStoreIntegration(t *testing.T) {
	pool := openExportTestPool(t)
	ctx := t.Context()
	ns := fmt.Sprintf("IT-EXP-%d", time.Now().UnixNano())

	mustID := func(q string, args ...any) int64 {
		var id int64
		if err := pool.QueryRow(ctx, q, args...).Scan(&id); err != nil {
			t.Fatalf("seed row (%s): %v", q, err)
		}
		return id
	}

	userAID := mustID(`INSERT INTO users (email, name, role, is_active) VALUES ($1, 'Researcher A', 'researcher', TRUE) RETURNING id`, strings.ToLower(ns+"-a@lab.th"))
	userBID := mustID(`INSERT INTO users (email, name, role, is_active) VALUES ($1, '   ', 'researcher', TRUE) RETURNING id`, strings.ToLower(ns+"-b@lab.th"))
	adminID := mustID(`INSERT INTO users (email, name, role, is_active) VALUES ($1, 'Lab Admin', 'administrator', TRUE) RETURNING id`, strings.ToLower(ns+"-admin@lab.th"))

	sidA := ns + "-A/ข้าว+1,001"
	sidB := ns + "-B-002"
	sidUnowned := ns + "-U-003"

	sampleADB := mustID(`
		INSERT INTO samples (sample_id, food_feed_type, sub_type, region, province, district, collection_date, purpose, sample_type, processing_type, status, screening_result, collected_by, additional_info, recorded_by_id, updated_by_id, received_at)
		VALUES ($1, 'food', 'Rice', 'Central', 'Bangkok', 'Chatuchak', '2026-05-20', 'research', 'field', 'raw', 'completed', 'positive', 'Collector A', 'ข้าวหอม, "ตัวอย่างแรก"', $2, $3, NOW() - INTERVAL '1 hour')
		RETURNING id`, sidA, userAID, adminID)
	sampleBDB := mustID(`
		INSERT INTO samples (sample_id, food_feed_type, sub_type, region, province, district, collection_date, sample_type, status, recorded_by_id, updated_by_id, received_at)
		VALUES ($1, 'feed', 'Maize', 'North', 'Chiang Mai', 'Mueang', '2026-05-10', 'market', 'pending', $2, $2, NOW())
		RETURNING id`, sidB, userBID)
	_ = mustID(`
		INSERT INTO samples (sample_id, food_feed_type, sub_type, region, province, district, collection_date, status, recorded_by_id, updated_by_id, received_at)
		VALUES ($1, 'feed', 'Sorghum', 'Northeast', 'Khon Kaen', 'Mueang', NULL, 'flagged', NULL, NULL, NOW() - INTERVAL '2 hour')
		RETURNING id`, sidUnowned)

	// The list of toxins is normalised, the code beside a result is not: the writer finds its column.
	if _, err := pool.Exec(ctx, `
		INSERT INTO mycotoxin_results (sample_id, toxin_code, value, is_below_lod)
		VALUES
			($1, ' afb1 ', 8.000, FALSE),
			($1, 'AFB1', 8.000, FALSE),
			($1, 'DON', 500.00, FALSE),
			($1, 'FB1', 0.00001, FALSE),
			($1, 'FB2', 0.0, FALSE),
			($1, 'OTA', 0, TRUE),
			($2, 'ZEA', 12.345, FALSE)
	`, sampleADB, sampleBDB); err != nil {
		t.Fatalf("seed mycotoxin_results: %v", err)
	}

	store := NewPGStore(pool)

	// 1. Fail-closed DataScope checks (zero ActorID / unknown scope).
	if err := store.StreamSamples(ctx, Filter{QueryFilter: samples.QueryFilter{Scope: rbac.ScopeFilter{ActorID: 0, Scope: rbac.ScopeOwnSamples}}}, nil, nil); !errors.Is(err, ErrScopeForbidden) {
		t.Fatalf("zero ActorID err = %v, want ErrScopeForbidden", err)
	}
	if err := store.StreamSamples(ctx, Filter{QueryFilter: samples.QueryFilter{Scope: rbac.ScopeFilter{ActorID: userAID, Scope: rbac.ScopePublic}}}, nil, nil); !errors.Is(err, ErrScopeForbidden) {
		t.Fatalf("public scope err = %v, want ErrScopeForbidden", err)
	}

	// 2. Researcher A bulk export gets only sidA (1 row), excludes B's ZEA from toxins, and normalizes ' afb1 ' -> AFB1.
	var (
		gotToxins []string
		rawToxins []string
		gotRows   []Row
	)
	if err := store.StreamSamples(ctx, Filter{
		QueryFilter: samples.QueryFilter{Scope: rbac.ScopeFilter{ActorID: userAID, Scope: rbac.ScopeOwnSamples}},
	}, func(toxins []string) error {
		rawToxins = slices.Clone(toxins)
		gotToxins = samples.OrderToxinCodes(toxins)
		return nil
	}, func(r Row) error {
		gotRows = append(gotRows, r)
		return nil
	}); err != nil {
		t.Fatalf("StreamSamples own_samples: %v", err)
	}
	if !slices.Equal(gotToxins, []string{"AFB1", "DON", "FB1", "FB2", "OTA"}) || len(gotRows) != 1 || gotRows[0].Meta[0] != sidA {
		t.Fatalf("own_samples got toxins=%v rows=%+v", gotToxins, gotRows)
	}
	slices.Sort(rawToxins) // the store promises no order
	if !slices.Equal(rawToxins, []string{"AFB1", "DON", "FB1", "FB2", "OTA"}) {
		t.Fatalf("own_samples raw toxins = %q", rawToxins)
	}
	r0 := gotRows[0]
	if r0.Meta[1] != "food" || r0.Meta[2] != "Rice" || r0.Meta[3] != "Central" || r0.Meta[4] != "Bangkok" ||
		r0.Meta[5] != "Chatuchak" || r0.Meta[6] != "2026-05-20" || r0.Meta[7] != "research" ||
		r0.Meta[8] != "field" || r0.Meta[9] != "raw" || r0.Meta[10] != "Collector A" ||
		r0.Meta[11] != `ข้าวหอม, "ตัวอย่างแรก"` || r0.Meta[12] != "positive" ||
		r0.Meta[13] != "completed" || r0.Meta[14] != "Researcher A" || r0.Meta[15] == "" {
		t.Fatalf("metadata mismatch: %+v", r0)
	}
	if got, want := results(t, r0), []string{" afb1 =8", "AFB1=8", "DON=500", "FB1=0.00001", "FB2=0", "OTA=<LOD"}; !slices.Equal(got, want) {
		t.Fatalf("results = %q, want %q", got, want)
	}

	// 3. Cross-owner sample_ids guard for Researcher A (both other user and unowned NULL owner).
	for _, forbiddenIDs := range [][]string{{sidA, sidB}, {sidUnowned}} {
		if err := store.StreamSamples(ctx, Filter{
			QueryFilter: samples.QueryFilter{Scope: rbac.ScopeFilter{ActorID: userAID, Scope: rbac.ScopeOwnSamples}},
			SampleIDs:   forbiddenIDs,
		}, nil, nil); !errors.Is(err, ErrScopeForbidden) {
			t.Fatalf("cross-owner sample_ids=%v got %v, want ErrScopeForbidden", forbiddenIDs, err)
		}
	}
	// Own sample_ids succeeds for Researcher A.
	var ownIDRows []Row
	if err := store.StreamSamples(ctx, Filter{
		QueryFilter: samples.QueryFilter{Scope: rbac.ScopeFilter{ActorID: userAID, Scope: rbac.ScopeOwnSamples}},
		SampleIDs:   []string{sidA},
	}, func([]string) error { return nil }, func(r Row) error {
		ownIDRows = append(ownIDRows, r)
		return nil
	}); err != nil || len(ownIDRows) != 1 || ownIDRows[0].Meta[0] != sidA {
		t.Fatalf("own sample_ids=[sidA] got len=%d err=%v", len(ownIDRows), err)
	}

	// 4. Lab-wide Administrator filter & all 6 sort orders + email fallback (u.name = '   ' -> email) + 0-toxin sample isolation.
	fromDate := time.Date(2026, 5, 1, 0, 0, 0, 0, time.UTC)
	toDate := time.Date(2026, 5, 31, 0, 0, 0, 0, time.UTC)
	var adminFiltered []Row
	if err := store.StreamSamples(ctx, Filter{
		QueryFilter: samples.QueryFilter{
			Scope:        rbac.ScopeFilter{ActorID: adminID, Scope: rbac.ScopeLabAllSamples},
			Search:       ns,
			Region:       []string{"North"},
			Province:     []string{"Chiang Mai"},
			SubType:      []string{"Maize"},
			FoodFeedType: "feed",
			Status:       "pending",
			From:         &fromDate,
			To:           &toDate,
			Sort:         "sample_id_asc",
		},
	}, func([]string) error { return nil }, func(r Row) error {
		adminFiltered = append(adminFiltered, r)
		return nil
	}); err != nil || len(adminFiltered) != 1 || adminFiltered[0].Meta[0] != sidB {
		t.Fatalf("admin filtered got rows=%+v err=%v", adminFiltered, err)
	}
	if adminFiltered[0].Meta[14] != strings.ToLower(ns+"-b@lab.th") {
		t.Fatalf("expected email fallback for blank user name, got %q", adminFiltered[0].Meta[14])
	}

	// Repeated filter values: OR within a field, AND across fields, own_samples never widened.
	for _, tc := range []struct {
		name   string
		filter samples.QueryFilter
		want   []string
	}{
		{"region OR", samples.QueryFilter{Scope: rbac.ScopeFilter{ActorID: adminID, Scope: rbac.ScopeLabAllSamples}, Search: ns, Region: []string{"Central", "Northeast"}, Sort: "sample_id_asc"}, []string{sidA, sidUnowned}},
		{"province and sub_type AND", samples.QueryFilter{Scope: rbac.ScopeFilter{ActorID: adminID, Scope: rbac.ScopeLabAllSamples}, Search: ns, Province: []string{"Bangkok", "Chiang Mai"}, SubType: []string{"Maize", "Sorghum"}}, []string{sidB}},
		{"own A not widened", samples.QueryFilter{Scope: rbac.ScopeFilter{ActorID: userAID, Scope: rbac.ScopeOwnSamples}, Region: []string{"Central", "North", "Northeast"}}, []string{sidA}},
		{"sample_type single", samples.QueryFilter{Scope: rbac.ScopeFilter{ActorID: adminID, Scope: rbac.ScopeLabAllSamples}, Search: ns, SampleType: []string{"field"}, Sort: "sample_id_asc"}, []string{sidA}},
		{"sample_type OR two values", samples.QueryFilter{Scope: rbac.ScopeFilter{ActorID: adminID, Scope: rbac.ScopeLabAllSamples}, Search: ns, SampleType: []string{"market", "field"}, Sort: "sample_id_asc"}, []string{sidA, sidB}},
		{"sample_type own not widened", samples.QueryFilter{Scope: rbac.ScopeFilter{ActorID: userAID, Scope: rbac.ScopeOwnSamples}, SampleType: []string{"field", "market"}}, []string{sidA}},
		{"recorded_by A", samples.QueryFilter{Scope: rbac.ScopeFilter{ActorID: adminID, Scope: rbac.ScopeLabAllSamples}, Search: ns, RecordedBy: "me", RecordedByID: userAID, Sort: "sample_id_asc"}, []string{sidA}},
		{"recorded_by B never shows A", samples.QueryFilter{Scope: rbac.ScopeFilter{ActorID: adminID, Scope: rbac.ScopeLabAllSamples}, Search: ns, RecordedBy: "me", RecordedByID: userBID, Sort: "sample_id_asc"}, []string{sidB}},
	} {
		var got []string
		if err := store.StreamSamples(ctx, Filter{QueryFilter: tc.filter}, func([]string) error { return nil }, func(r Row) error {
			got = append(got, r.Meta[0])
			return nil
		}); err != nil || !slices.Equal(got, tc.want) {
			t.Errorf("%s: got %v err=%v, want %v", tc.name, got, err, tc.want)
		}
	}

	// Preflight reads only the filtered rows and their stored toxins; a filter matching no rows is ErrNoRecordsToExport.
	var marketToxins, marketIDs []string
	if err := store.StreamSamples(ctx, Filter{
		QueryFilter: samples.QueryFilter{Scope: rbac.ScopeFilter{ActorID: adminID, Scope: rbac.ScopeLabAllSamples}, Search: ns, SampleType: []string{"market"}},
	}, func(toxins []string) error {
		marketToxins = append([]string(nil), toxins...)
		return nil
	}, func(r Row) error {
		marketIDs = append(marketIDs, r.Meta[0])
		return nil
	}); err != nil || !slices.Equal(marketToxins, []string{"ZEA"}) || !slices.Equal(marketIDs, []string{sidB}) {
		t.Fatalf("sample_type preflight/rows: toxins=%v ids=%v err=%v", marketToxins, marketIDs, err)
	}
	if err := store.StreamSamples(ctx, Filter{
		QueryFilter: samples.QueryFilter{Scope: rbac.ScopeFilter{ActorID: adminID, Scope: rbac.ScopeLabAllSamples}, Search: ns, SampleType: []string{"storage"}},
	}, func([]string) error { return nil }, func(Row) error { return nil }); !errors.Is(err, ErrNoRecordsToExport) {
		t.Fatalf("sample_type no match err = %v, want ErrNoRecordsToExport", err)
	}

	// Exporting a sample with zero mycotoxins produces empty toxin header and 1 row with 0 results.
	var zeroToxins []string
	var zeroToxinRows []Row
	if err := store.StreamSamples(ctx, Filter{
		QueryFilter: samples.QueryFilter{Scope: rbac.ScopeFilter{ActorID: adminID, Scope: rbac.ScopeLabAllSamples}},
		SampleIDs:   []string{sidUnowned},
	}, func(toxins []string) error {
		zeroToxins = toxins
		return nil
	}, func(r Row) error {
		zeroToxinRows = append(zeroToxinRows, r)
		return nil
	}); err != nil || len(zeroToxins) != 0 || len(zeroToxinRows) != 1 || len(results(t, zeroToxinRows[0])) != 0 {
		t.Fatalf("0-toxin sample export mismatch: toxins=%v rows=%+v err=%v", zeroToxins, zeroToxinRows, err)
	}

	// Verify NULL collection_date renders "", results never leak across rows when sidUnowned follows sidA/sidB, and all 6 sort orders work.
	for _, tc := range []struct {
		sort string
		want []string
	}{
		{"received_at_desc", []string{sidB, sidA, sidUnowned}},
		{"received_at_asc", []string{sidUnowned, sidA, sidB}},
		{"collection_date_desc", []string{sidA, sidB, sidUnowned}},
		{"collection_date_asc", []string{sidB, sidA, sidUnowned}},
		{"sample_id_asc", []string{sidA, sidB, sidUnowned}},
		{"sample_id_desc", []string{sidUnowned, sidB, sidA}},
	} {
		var ids []string
		err := store.StreamSamples(ctx, Filter{
			QueryFilter: samples.QueryFilter{
				Scope:  rbac.ScopeFilter{ActorID: adminID, Scope: rbac.ScopeLabAllSamples},
				Search: ns,
				Sort:   tc.sort,
			},
		}, func([]string) error { return nil }, func(r Row) error {
			ids = append(ids, r.Meta[0])
			if r.Meta[0] == sidUnowned && (r.Meta[6] != "" || len(results(t, r)) != 0) {
				t.Fatalf("expected empty collection_date and empty results for sidUnowned, got date=%q results=%q", r.Meta[6], results(t, r))
			}
			return nil
		})
		if err != nil || !slices.Equal(ids, tc.want) {
			t.Fatalf("sort=%q got %v err=%v, want %v", tc.sort, ids, err, tc.want)
		}
	}

	// 5. ILIKE wildcards are escaped & empty match returns ErrNoRecordsToExport.
	for _, f := range []Filter{
		{QueryFilter: samples.QueryFilter{Scope: rbac.ScopeFilter{ActorID: userAID, Scope: rbac.ScopeOwnSamples}, Search: "%"}},
		{QueryFilter: samples.QueryFilter{Scope: rbac.ScopeFilter{ActorID: userAID, Scope: rbac.ScopeOwnSamples}, Search: "_"}},
		{QueryFilter: samples.QueryFilter{Scope: rbac.ScopeFilter{ActorID: userAID, Scope: rbac.ScopeOwnSamples}}, SampleIDs: []string{ns + "-MISSING"}},
	} {
		if err := store.StreamSamples(ctx, f, nil, nil); !errors.Is(err, ErrNoRecordsToExport) {
			t.Fatalf("expected ErrNoRecordsToExport for %+v, got %v", f, err)
		}
	}

	// 6. Callback error propagation (onToxins and emit).
	cbErr := errors.New("callback stop")
	if err := store.StreamSamples(ctx, Filter{
		QueryFilter: samples.QueryFilter{Scope: rbac.ScopeFilter{ActorID: userAID, Scope: rbac.ScopeOwnSamples}},
	}, func([]string) error { return cbErr }, nil); !errors.Is(err, cbErr) {
		t.Fatalf("expected onToxins err propagation, got %v", err)
	}
	if err := store.StreamSamples(ctx, Filter{
		QueryFilter: samples.QueryFilter{Scope: rbac.ScopeFilter{ActorID: userAID, Scope: rbac.ScopeOwnSamples}},
	}, func([]string) error { return nil }, func(Row) error { return cbErr }); !errors.Is(err, cbErr) {
		t.Fatalf("expected emit err propagation, got %v", err)
	}

	// MaxRows: one sample too many is refused before a callback could start a workbook; as many as allowed are streamed.
	everything := Filter{QueryFilter: samples.QueryFilter{Scope: rbac.ScopeFilter{ActorID: adminID, Scope: rbac.ScopeLabAllSamples}}, MaxRows: 2}
	if err := store.StreamSamples(ctx, everything, nil, nil); !errors.Is(err, ErrValidation) || !strings.Contains(err.Error(), "maximum of 2 rows; use csv") {
		t.Fatalf("3 samples with MaxRows 2 = %v, want ErrValidation", err)
	}
	everything.MaxRows = 3
	streamed := 0
	if err := store.StreamSamples(ctx, everything, func([]string) error { return nil }, func(Row) error { streamed++; return nil }); err != nil || streamed != 3 {
		t.Fatalf("3 samples with MaxRows 3 = %d rows, %v", streamed, err)
	}
	one := everything
	one.SampleIDs, one.MaxRows = []string{sidA}, 1
	if err := store.StreamSamples(ctx, one, func([]string) error { return nil }, func(Row) error { return nil }); err != nil {
		t.Fatalf("1 of 3 samples with MaxRows 1: %v, want only the chosen ones to count", err)
	}
	everything.Search = "bad\x00search"
	if err := store.StreamSamples(ctx, everything, nil, nil); err == nil || !strings.Contains(err.Error(), "check export size") {
		t.Fatalf("expected size query error on NUL byte, got %v", err)
	}

	// 7. WriteAuditLog inserts complete JSONB metadata record (including embedded QueryFilter + explicit From/To).
	if err := store.WriteAuditLog(ctx, userAID, AuditMetadata{
		Format:       FormatCSV,
		DataScope:    rbac.ScopeOwnSamples,
		RowCount:     1,
		ToxinColumns: 5,
		Aborted:      true,
		Filters:      AuditFilters{QueryFilter: samples.QueryFilter{Province: []string{"Bangkok"}, SampleType: []string{"field", "market"}}, SampleIDsCount: 1, From: "2026-05-01"},
	}); err != nil {
		t.Fatalf("WriteAuditLog: %v", err)
	}
	var auditFormat, auditScope, auditProvince, auditSampleTypes, auditFrom string
	var auditRows, auditCols int
	var auditAborted bool
	if err := pool.QueryRow(ctx, `
		SELECT
			metadata->>'format',
			metadata->>'data_scope',
			(metadata->>'row_count')::int,
			(metadata->>'toxin_columns')::int,
			COALESCE((metadata->>'aborted')::boolean, FALSE),
			metadata->'filters'->'province'->>0,
			metadata->'filters'->>'sample_type',
			metadata->'filters'->>'from'
		FROM audit_logs
		WHERE actor_id = $1 AND action = 'sample.export_records' AND resource_type = 'sample'
		ORDER BY id DESC LIMIT 1
	`, userAID).Scan(&auditFormat, &auditScope, &auditRows, &auditCols, &auditAborted, &auditProvince, &auditSampleTypes, &auditFrom); err != nil ||
		auditFormat != "csv" || auditScope != "own_samples" || auditRows != 1 || auditCols != 5 || !auditAborted || auditProvince != "Bangkok" ||
		auditSampleTypes != `["field", "market"]` || auditFrom != "2026-05-01" {
		t.Fatalf("audit_logs mismatch: format=%q scope=%q rows=%d cols=%d aborted=%v prov=%q sample_type=%s from=%q err=%v",
			auditFormat, auditScope, auditRows, auditCols, auditAborted, auditProvince, auditSampleTypes, auditFrom, err)
	}

	// 8. Real PG error branches (canceled ctx on BeginTx, NUL byte in scope check / preflight, canceled ctx during ForEachRow, FK violation in WriteAuditLog).
	cancelCtx, cancelChild := context.WithCancel(ctx)
	cancelChild()
	if err := store.StreamSamples(cancelCtx, Filter{
		QueryFilter: samples.QueryFilter{Scope: rbac.ScopeFilter{ActorID: userAID, Scope: rbac.ScopeOwnSamples}},
	}, nil, nil); !errors.Is(err, context.Canceled) {
		t.Fatalf("expected context.Canceled from BeginTx, got %v", err)
	}
	if err := store.StreamSamples(ctx, Filter{
		QueryFilter: samples.QueryFilter{Scope: rbac.ScopeFilter{ActorID: userAID, Scope: rbac.ScopeOwnSamples}},
		SampleIDs:   []string{"bad\x00id"},
	}, nil, nil); err == nil || !strings.Contains(err.Error(), "check export sample scope") {
		t.Fatalf("expected scope query error on NUL byte, got %v", err)
	}
	if err := store.StreamSamples(ctx, Filter{
		QueryFilter: samples.QueryFilter{Scope: rbac.ScopeFilter{ActorID: adminID, Scope: rbac.ScopeLabAllSamples}, Search: "bad\x00search"},
	}, nil, nil); err == nil || !strings.Contains(err.Error(), "preflight export") {
		t.Fatalf("expected preflight query error on NUL byte, got %v", err)
	}
	midCtx, cancelMid := context.WithCancel(ctx)
	if err := store.StreamSamples(midCtx, Filter{
		QueryFilter: samples.QueryFilter{Scope: rbac.ScopeFilter{ActorID: adminID, Scope: rbac.ScopeLabAllSamples}},
	}, func([]string) error {
		cancelMid()
		return nil
	}, func(Row) error { return nil }); err == nil || !strings.Contains(err.Error(), "stream export rows") {
		t.Fatalf("expected stream export rows error on mid-stream cancel, got %v", err)
	}
	if err := store.WriteAuditLog(ctx, -999999, AuditMetadata{}); err == nil || !strings.Contains(err.Error(), "insert export audit log") {
		t.Fatalf("expected FK error on invalid actor_id in WriteAuditLog, got %v", err)
	}
}
