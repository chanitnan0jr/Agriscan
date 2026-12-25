-- +goose Up
-- One row per signed-in device, so that signing out ends only that one. Every token names its row and is refused
-- once the row is gone. users.token_version still ends all sessions of an account at once, for example when its
-- password changes; such rows are of no use any more and are removed after they expire.
CREATE TABLE user_sessions (
    id         BIGSERIAL   PRIMARY KEY,
    user_id    BIGINT      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    -- When the refresh token of the session stops working; every refresh moves it.
    expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX idx_user_sessions_user ON user_sessions (user_id);

-- +goose Down
DROP TABLE user_sessions;
