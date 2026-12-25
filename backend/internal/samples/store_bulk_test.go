package samples

import (
	"cmp"
	"context"
	"fmt"
	"maps"
	"os"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestInsertSamples(t *testing.T) {
	dsn := cmp.Or(strings.TrimSpace(os.Getenv("DATABASE_URL")), "postgres://agriscan:agriscan@127.0.0.1:5436/agriscan?sslmode=disable")
	ctx, cancel := context.WithTimeout(t.Context(), 30*time.Second)
	defer cancel()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Skipf("skipping PG integration test (pool create): %v", err)
	}
	t.Cleanup(pool.Close)
	if err := pool.Ping(ctx); err != nil {
		t.Skipf("skipping PG integration test (db unreachable): %v", err)
	}
	ns := fmt.Sprintf("IT-BLK-%d", time.Now().UnixNano())
	t.Cleanup(func() {
		bg := context.Background()
		_, _ = pool.Exec(bg, `DELETE FROM samples WHERE sample_id LIKE $1`, ns+"%")
		_, _ = pool.Exec(bg, `DELETE FROM users WHERE email LIKE $1`, strings.ToLower(ns)+"%")
	})
	var actor int64
	if err := pool.QueryRow(ctx, `INSERT INTO users (email, name, role) VALUES ($1, 'Bulk', 'researcher') RETURNING id`, strings.ToLower(ns)+"@lab.th").Scan(&actor); err != nil {
		t.Fatalf("seed user: %v", err)
	}
	insert := func(items ...NewSample) (written map[string]bool, err error) {
		err = pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
			written, err = InsertSamples(ctx, tx, items, actor)
			return err
		})
		return written, err
	}
	place := SampleFields{SubType: "ข้าว", Region: "กลาง", Province: "กรุงเทพมหานคร", District: "จตุจักร", Status: "pending"}
	full := place
	day := time.Date(2026, 5, 12, 0, 0, 0, 0, time.UTC)
	full.Status, full.CollectionDate = "completed", &day
	full.FoodFeedType, full.Purpose, full.SampleType = new("food"), new("research"), new("field")
	full.ProcessingType, full.ScreeningResult, full.CollectedBy, full.AdditionalInfo = new("raw"), new("positive"), new("สมชาย"), new(`a, "b"`)

	written, err := insert(
		NewSample{SampleID: ns + "-FULL", Fields: full, Results: []ToxinResultInput{{Code: "AFB1", Value: "0.00001"}, {Code: "OTA", Value: "0", IsBelowLOD: true}, {Code: "FB1", Value: "0.12345678901234567891"}}},
		NewSample{SampleID: ns + "-BARE", Fields: place},
	)
	if err != nil || !maps.Equal(written, map[string]bool{ns + "-FULL": true, ns + "-BARE": true}) {
		t.Fatalf("InsertSamples = %v, %v", written, err)
	}
	store := NewPGStore(pool)
	read := func(id string) SampleDetail {
		t.Helper()
		d, err := store.GetBySampleID(ctx, ns+id)
		if err != nil {
			t.Fatalf("read %s: %v", id, err)
		}
		return d
	}
	summary := func(d SampleDetail) string {
		var parts []string
		for _, r := range d.MycotoxinResults {
			parts = append(parts, fmt.Sprintf("%s=%s/%t/%s", r.ToxinCode, r.Value, r.IsBelowLOD, r.Unit))
		}
		slices.Sort(parts)
		for _, l := range d.ProcessLogs {
			parts = append(parts, l.State+":"+l.Notes+":"+*l.ConductedBy)
		}
		return strings.Join(parts, " ")
	}
	got := read("-FULL")
	if got.SubType != "ข้าว" || got.Region != "กลาง" || got.Province != "กรุงเทพมหานคร" || got.District != "จตุจักร" || got.Status != "completed" ||
		got.CollectionDate == nil || *got.CollectionDate != "2026-05-12" || *got.FoodFeedType != "food" || *got.Purpose != "research" || *got.SampleType != "field" ||
		*got.ProcessingType != "raw" || *got.ScreeningResult != "positive" || *got.CollectedBy != "สมชาย" || *got.AdditionalInfo != `a, "b"` ||
		*got.RecordedByID != actor || *got.UpdatedByID != actor {
		t.Errorf("stored sample = %+v", got)
	}
	if want := "AFB1=0.00001/false/ug_kg FB1=0.12345678901234567891/false/ug_kg OTA=0/true/ug_kg registered::Bulk completed:" + autoCompletedNote + ":Bulk"; summary(got) != want {
		t.Errorf("results and steps = %q, want %q", summary(got), want)
	}
	bare := read("-BARE")
	if bare.Status != "pending" || bare.CollectionDate != nil || bare.FoodFeedType != nil || bare.AdditionalInfo != nil || summary(bare) != "registered::Bulk" {
		t.Errorf("sample without results = %+v (%s)", bare, summary(bare))
	}

	// A sample_id that exists is left as it is, results included, and the others are still written.
	written, err = insert(
		NewSample{SampleID: ns + "-BARE", Fields: full, Results: []ToxinResultInput{{Code: "AFB1", Value: "9"}}},
		NewSample{SampleID: ns + "-NEXT", Fields: place, Results: []ToxinResultInput{{Code: "DON", Value: "500"}}},
	)
	if err != nil || !maps.Equal(written, map[string]bool{ns + "-NEXT": true}) {
		t.Fatalf("InsertSamples with a taken id = %v, %v", written, err)
	}
	if again := read("-BARE"); again.Status != "pending" || summary(again) != "registered::Bulk" {
		t.Errorf("taken sample changed: %+v (%s)", again, summary(again))
	}

	// One bad value stops all of them.
	if _, err := insert(
		NewSample{SampleID: ns + "-GOOD", Fields: place},
		NewSample{SampleID: ns + "-BAD", Fields: place, Results: []ToxinResultInput{{Code: "AFB1", Value: "-1"}}},
	); err == nil || !strings.Contains(err.Error(), "insert samples") {
		t.Errorf("bad value = %v", err)
	}
	var left int
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM samples WHERE sample_id = ANY($1)`, []string{ns + "-GOOD", ns + "-BAD"}).Scan(&left); err != nil || left != 0 {
		t.Errorf("samples left by the refused insert = %d, %v", left, err)
	}
}
