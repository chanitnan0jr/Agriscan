-- +goose Up
-- conducted_by_id is the account that recorded the step; performed_by names who did the lab work when that is
-- someone else, who may have no account. Empty means the same person. Existing steps stay empty.
ALTER TABLE sample_process_logs ADD COLUMN performed_by VARCHAR(255) NOT NULL DEFAULT '';

-- +goose Down
-- Going down loses the recorded names.
ALTER TABLE sample_process_logs DROP COLUMN performed_by;
