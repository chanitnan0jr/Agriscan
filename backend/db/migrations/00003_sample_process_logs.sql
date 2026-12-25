-- +goose Up
CREATE TABLE sample_process_logs (
    id              BIGSERIAL    PRIMARY KEY,
    sample_id       BIGINT       NOT NULL REFERENCES samples(id) ON DELETE CASCADE,
    state           VARCHAR(20)  NOT NULL CHECK (state IN ('registered', 'preparing', 'prepared', 'analyzing', 'recorded', 'completed')),
    test_id         VARCHAR(100) NOT NULL DEFAULT '',
    notes           TEXT         NOT NULL DEFAULT '' CHECK (char_length(notes) <= 4096),
    conducted_by_id BIGINT       NULL REFERENCES users(id) ON DELETE SET NULL,
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_sample_process_logs_sample ON sample_process_logs (sample_id, id);

-- Backfill from the existing status, one stage at a time so ids follow the process order.
-- A flagged sample that already has an outcome is completed underneath the flag.
INSERT INTO sample_process_logs (sample_id, state, notes, conducted_by_id, created_at)
SELECT id, 'registered', 'Backfilled from existing status', recorded_by_id, received_at FROM samples;

INSERT INTO sample_process_logs (sample_id, state, notes, conducted_by_id, created_at)
SELECT id, 'preparing', 'Backfilled from existing status', updated_by_id, GREATEST(updated_at, received_at)
FROM samples WHERE status = 'in_progress';

INSERT INTO sample_process_logs (sample_id, state, notes, conducted_by_id, created_at)
SELECT id, 'completed', 'Backfilled from existing status', updated_by_id, GREATEST(updated_at, received_at)
FROM samples s
WHERE s.status = 'completed'
   OR (s.status = 'flagged' AND (s.screening_result IS NOT NULL
       OR EXISTS (SELECT 1 FROM mycotoxin_results r WHERE r.sample_id = s.id)));

-- +goose Down
DROP TABLE IF EXISTS sample_process_logs;
