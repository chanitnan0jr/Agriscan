package samples

import (
	"context"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
)

// NewSample is one sample of a bulk insert; Fields.Status is stored as given.
type NewSample struct {
	SampleID string
	Fields   SampleFields
	Results  []ToxinResultInput
}

// InsertSamples writes new samples with their results and first process steps in one statement, which costs far less
// than one sample at a time. It returns the sample_ids written: one that already exists is left untouched and out.
func InsertSamples(ctx context.Context, tx pgx.Tx, items []NewSample, actorID int64) (map[string]bool, error) {
	const q = `
		WITH new AS (
			INSERT INTO samples (
				sample_id, food_feed_type, sub_type, region, province, district,
				collection_date, purpose, sample_type, processing_type, status,
				screening_result, collected_by, additional_info, recorded_by_id, updated_by_id
			)
			SELECT s.*, $1::bigint, $1::bigint
			FROM unnest($2::varchar[], $3::varchar[], $4::varchar[], $5::varchar[], $6::varchar[], $7::varchar[], $8::date[],
			            $9::varchar[], $10::varchar[], $11::varchar[], $12::varchar[], $13::varchar[], $14::varchar[], $15::text[]) AS s
			ON CONFLICT (sample_id) DO NOTHING
			RETURNING id, sample_id, status
		), results AS (
			INSERT INTO mycotoxin_results (sample_id, toxin_code, value, is_below_lod, unit)
			SELECT new.id, r.code, r.val, r.below, 'ug_kg'
			FROM unnest($16::varchar[], $17::varchar[], $18::numeric[], $19::boolean[]) AS r(sample_id, code, val, below)
			JOIN new USING (sample_id)
		), steps AS (
			INSERT INTO sample_process_logs (sample_id, state, notes, conducted_by_id)
			SELECT new.id, step.state, step.notes, $1
			FROM new JOIN (VALUES (1, '` + registeredState + `', ''), (2, '` + completedState + `', '` + autoCompletedNote + `')) AS step(seq, state, notes)
			     ON step.seq = 1 OR new.status = '` + statusCompleted + `'
			ORDER BY new.id, step.seq
		)
		SELECT sample_id FROM new
	`
	rows, _ := tx.Query(ctx, q, append([]any{actorID}, bulkColumns(items)...)...)
	written := make(map[string]bool, len(items))
	var id string
	if _, err := pgx.ForEachRow(rows, []any{&id}, func() error {
		written[id] = true
		return nil
	}); err != nil {
		return nil, fmt.Errorf("insert samples: %w", err)
	}
	return written, nil
}

// bulkColumns turns items into the arrays $2 to $19 of InsertSamples: one per column of samples, then one per column of the results.
func bulkColumns(items []NewSample) []any {
	var c struct {
		id, subType, region, province, district, status                                                 []string
		foodFeedType, purpose, sampleType, processingType, screeningResult, collectedBy, additionalInfo []*string
		collected                                                                                       []*time.Time
		ofSample, code, value                                                                           []string
		below                                                                                           []bool
	}
	for _, item := range items {
		f := item.Fields
		c.id, c.subType, c.region = append(c.id, item.SampleID), append(c.subType, f.SubType), append(c.region, f.Region)
		c.province, c.district, c.status = append(c.province, f.Province), append(c.district, f.District), append(c.status, f.Status)
		c.foodFeedType, c.purpose = append(c.foodFeedType, f.FoodFeedType), append(c.purpose, f.Purpose)
		c.sampleType, c.processingType = append(c.sampleType, f.SampleType), append(c.processingType, f.ProcessingType)
		c.screeningResult, c.collectedBy = append(c.screeningResult, f.ScreeningResult), append(c.collectedBy, f.CollectedBy)
		c.additionalInfo, c.collected = append(c.additionalInfo, f.AdditionalInfo), append(c.collected, f.CollectionDate)
		for _, r := range item.Results {
			c.ofSample, c.code = append(c.ofSample, item.SampleID), append(c.code, r.Code)
			c.value, c.below = append(c.value, r.Value), append(c.below, r.IsBelowLOD)
		}
	}
	return []any{
		c.id, c.foodFeedType, c.subType, c.region, c.province, c.district, c.collected, c.purpose, c.sampleType,
		c.processingType, c.status, c.screeningResult, c.collectedBy, c.additionalInfo, c.ofSample, c.code, c.value, c.below,
	}
}
