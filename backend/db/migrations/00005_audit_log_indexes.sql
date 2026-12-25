-- +goose Up
-- The activity log page reads newest first (by id), filtered by item, person or kind of action.
CREATE INDEX idx_audit_logs_resource ON audit_logs (resource_type, resource_id, id DESC);
CREATE INDEX idx_audit_logs_actor_id ON audit_logs (actor_id, id DESC);
CREATE INDEX idx_audit_logs_action_id ON audit_logs (action, id DESC);
-- At most one failed sign-in row per account and minute, so nobody can fill the table from outside.
CREATE UNIQUE INDEX uq_audit_logs_sign_in_failed_minute
    ON audit_logs (resource_id, (date_trunc('minute', created_at AT TIME ZONE 'UTC')))
    WHERE action = 'auth.sign_in_failed';

-- +goose Down
DROP INDEX uq_audit_logs_sign_in_failed_minute;
DROP INDEX idx_audit_logs_action_id;
DROP INDEX idx_audit_logs_actor_id;
DROP INDEX idx_audit_logs_resource;
