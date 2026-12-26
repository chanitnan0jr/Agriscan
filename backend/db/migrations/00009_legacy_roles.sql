-- +goose Up
ALTER TABLE users
    DROP CONSTRAINT users_role_check,
    ADD CONSTRAINT users_role_check CHECK (role IN (
        'administrator', 'head_researcher', 'researcher', 'research_assistant', 'user'
    ));

-- +goose Down
-- Existing accounts must satisfy the old role check before this migration can be rolled back.
ALTER TABLE users
    DROP CONSTRAINT users_role_check,
    ADD CONSTRAINT users_role_check CHECK (role IN ('administrator', 'researcher'));
