-- +goose Up
-- A non-null value marks the current password as temporary (issued by an administrator) and is the moment it stops working for sign-in.
ALTER TABLE users ADD COLUMN temporary_password_expires_at TIMESTAMPTZ NULL;

-- The "was this account ever used" check of user management looks these two foreign keys up per user.
CREATE INDEX idx_samples_updated_by ON samples (updated_by_id);
CREATE INDEX idx_sample_process_logs_conducted_by ON sample_process_logs (conducted_by_id);

-- +goose Down
-- Going down forgets which passwords were temporary: pending ones stay valid as normal passwords, with no expiry.
-- Reset or deactivate those accounts first if that matters.
DROP INDEX idx_sample_process_logs_conducted_by;
DROP INDEX idx_samples_updated_by;
ALTER TABLE users DROP COLUMN temporary_password_expires_at;
