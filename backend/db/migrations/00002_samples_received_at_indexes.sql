-- +goose Up
CREATE INDEX idx_samples_owner_received ON samples (recorded_by_id, received_at DESC, id DESC);
CREATE INDEX idx_samples_received_desc ON samples (received_at DESC, id DESC);

-- +goose Down
DROP INDEX IF EXISTS idx_samples_received_desc;
DROP INDEX IF EXISTS idx_samples_owner_received;

