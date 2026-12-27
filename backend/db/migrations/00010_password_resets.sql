-- +goose Up
-- The one link of an account that sets a new password, sent by email. A new request replaces the row, so only the
-- newest link works, and using it removes the row. The database holds a hash: reading it gives no usable link.
CREATE TABLE password_resets (
    user_id       BIGINT      PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    token_hash    BYTEA       NOT NULL UNIQUE,
    -- users.token_version when the link was sent. Whatever ends the sessions of the account (another password, another
    -- email address, switching it off) moves that number, and the link stops working with them.
    token_version INTEGER     NOT NULL,
    requested_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at    TIMESTAMPTZ NOT NULL
);

-- +goose Down
DROP TABLE password_resets;
