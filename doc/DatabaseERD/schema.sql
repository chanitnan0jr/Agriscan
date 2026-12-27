-- =============================================================================
-- DOC COPY (read-only mirror) of backend/db/migrations/ — do NOT edit here.
-- Source of truth: 00001_initial_schema.sql + 00002_samples_received_at_indexes.sql + 00003_sample_process_logs.sql
--   + 00004_users_temporary_password.sql + 00005_audit_log_indexes.sql + 00006_process_log_performed_by.sql
--   + 00007_import_jobs.sql + 00008_user_sessions.sql + 00009_legacy_roles.sql
--   + 00010_password_resets.sql
-- This file is the byte-for-byte concatenation of all goose files (each with its own
-- "+goose Up/Down" markers), in order. Run migrations with:
--   goose -dir backend/db/migrations postgres "$DATABASE_URL" up
-- Docs: doc/DatabaseERD/README.md · doc/DatabaseERD/DataDictionary.md
-- =============================================================================

-- ##### 00001_initial_schema.sql #####
-- =============================================================================
-- AgriScan Pro (Rewrite MVP) — Lean PostgreSQL 16 Schema (goose migration)
-- Reference: MigrateDoc/DatabaseERD/README.md · MigrateDoc/TechStack/Database.md
-- Scope: 6 Domain Tables (pruned from 26 legacy Django tables)
-- =============================================================================

-- +goose Up

-- -----------------------------------------------------------------------------
-- 1. Auth & Users (one laboratory per database, invite-only, RBAC policy in Go)
-- -----------------------------------------------------------------------------
CREATE TABLE users (
    id            BIGSERIAL    PRIMARY KEY,
    email         VARCHAR(255) NOT NULL,
    name          VARCHAR(255) NOT NULL,
    password_hash TEXT         NULL, -- Argon2id for email/password login, NULL for Google-only accounts
    role          VARCHAR(32)  NOT NULL DEFAULT 'researcher' CHECK (role IN ('administrator', 'researcher')),
    token_version INT          NOT NULL DEFAULT 1, -- increment on logout/revocation to invalidate refresh cookies
    is_active     BOOLEAN      NOT NULL DEFAULT TRUE,
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX uq_users_email_ci ON users (LOWER(email));

CREATE TABLE user_auth_providers (
    id               BIGSERIAL    PRIMARY KEY,
    user_id          BIGINT       NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    provider         VARCHAR(32)  NOT NULL CHECK (provider IN ('google')),
    provider_user_id VARCHAR(255) NOT NULL,
    email            VARCHAR(255) NOT NULL DEFAULT '',
    last_used_at     TIMESTAMPTZ  NULL,
    created_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_provider_external_id UNIQUE (provider, provider_user_id),
    CONSTRAINT uq_user_provider UNIQUE (user_id, provider)
);

-- -----------------------------------------------------------------------------
-- 2. Core Lab Data (Samples & Mycotoxin Results — 41 toxins validated in Go)
-- -----------------------------------------------------------------------------
CREATE TABLE samples (
    id               BIGSERIAL    PRIMARY KEY,
    sample_id        VARCHAR(64)  NOT NULL UNIQUE CHECK (sample_id !~* '^TEST-'),
    food_feed_type   VARCHAR(10)  NULL CHECK (food_feed_type IN ('food', 'feed')),
    sub_type         VARCHAR(100) NOT NULL, -- unified from legacy vegetation_variety + sub_type
    region           VARCHAR(100) NOT NULL,
    province         VARCHAR(100) NOT NULL,
    district         VARCHAR(100) NOT NULL DEFAULT '',
    collection_date  DATE         NULL,     -- never auto-filled from import date or sample_id
    purpose          VARCHAR(50)  NULL CHECK (purpose IN ('research', 'customer')),
    sample_type      VARCHAR(20)  NULL CHECK (sample_type IN ('field', 'market', 'storage', 'export')),
    processing_type  VARCHAR(20)  NULL CHECK (processing_type IN ('raw', 'dried', 'milled', 'processed', 'fermented')),
    status           VARCHAR(20)  NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_progress', 'completed', 'flagged')),
    screening_result VARCHAR(10)  NULL CHECK (screening_result IN ('positive', 'negative')),
    collected_by     VARCHAR(255) NULL,
    additional_info  TEXT         NULL,
    recorded_by_id   BIGINT       NULL REFERENCES users(id) ON DELETE SET NULL, -- registration owner, preserved by imports
    updated_by_id    BIGINT       NULL REFERENCES users(id) ON DELETE SET NULL, -- actor who last changed this sample
    received_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(), -- original receipt time, preserved by imports
    created_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- Scope & Filter Indexes (Researcher own_samples + Admin lab_all_samples)
CREATE INDEX idx_samples_owner_date ON samples (recorded_by_id, collection_date DESC NULLS LAST);
CREATE INDEX idx_samples_owner_province ON samples (recorded_by_id, province);
CREATE INDEX idx_samples_region_province_date ON samples (region, province, collection_date);
CREATE INDEX idx_samples_sub_type ON samples (sub_type);
CREATE INDEX idx_samples_status ON samples (status);

-- Note Q4 & Q5: Empty cells and LOD map to value = 0, is_below_lod = TRUE (exported as "<LOD").
-- EU threshold / risk_level columns intentionally omitted in MVP (Q5).
CREATE TABLE mycotoxin_results (
    id           BIGSERIAL     PRIMARY KEY,
    sample_id    BIGINT        NOT NULL REFERENCES samples(id) ON DELETE CASCADE,
    toxin_code   VARCHAR(16)   NOT NULL,
    value        NUMERIC       NOT NULL CHECK (value >= 0 AND value < 'Infinity'::numeric),
    is_below_lod BOOLEAN       NOT NULL DEFAULT FALSE,
    unit         VARCHAR(10)   NOT NULL DEFAULT 'ug_kg' CHECK (unit IN ('ug_kg', 'ng_g', 'ppb')),
    notes        TEXT          NOT NULL DEFAULT '',
    updated_at   TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_sample_toxin UNIQUE (sample_id, toxin_code),
    CONSTRAINT chk_below_lod_zero CHECK (NOT is_below_lod OR value = 0)
);

-- Partial Indexes for Q5 Positive Samples (> 0) KPI & Co-contamination
CREATE INDEX idx_results_positive_sample_toxin ON mycotoxin_results (sample_id, toxin_code) WHERE value > 0;
CREATE INDEX idx_results_positive_toxin ON mycotoxin_results (toxin_code, sample_id) WHERE value > 0;

-- -----------------------------------------------------------------------------
-- 3. External Weather Cache (NASA POWER) & Audit Logs
-- -----------------------------------------------------------------------------
CREATE TABLE external_weather_cache (
    id         BIGSERIAL    PRIMARY KEY,
    source     VARCHAR(32)  NOT NULL DEFAULT 'NASA_POWER',
    cache_key  VARCHAR(255) NOT NULL,
    payload    JSONB        NOT NULL,
    fetched_at TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ  NOT NULL,
    CONSTRAINT uq_weather_source_key UNIQUE (source, cache_key)
);

CREATE INDEX idx_weather_cache_source_expires ON external_weather_cache (source, expires_at);

CREATE TABLE audit_logs (
    id            BIGSERIAL    PRIMARY KEY,
    actor_id      BIGINT       NULL REFERENCES users(id) ON DELETE SET NULL,
    action        VARCHAR(64)  NOT NULL,
    resource_type VARCHAR(64)  NOT NULL,
    resource_id   VARCHAR(128) NOT NULL DEFAULT '',
    metadata      JSONB        NOT NULL DEFAULT '{}'::jsonb,
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_audit_logs_created ON audit_logs (created_at DESC);
CREATE INDEX idx_audit_logs_actor_action ON audit_logs (actor_id, action, created_at DESC);

-- +goose Down
DROP TABLE IF EXISTS audit_logs;
DROP TABLE IF EXISTS external_weather_cache;
DROP TABLE IF EXISTS mycotoxin_results;
DROP TABLE IF EXISTS samples;
DROP TABLE IF EXISTS user_auth_providers;
DROP TABLE IF EXISTS users;


-- ##### 00002_samples_received_at_indexes.sql #####
-- +goose Up
CREATE INDEX idx_samples_owner_received ON samples (recorded_by_id, received_at DESC, id DESC);
CREATE INDEX idx_samples_received_desc ON samples (received_at DESC, id DESC);

-- +goose Down
DROP INDEX IF EXISTS idx_samples_received_desc;
DROP INDEX IF EXISTS idx_samples_owner_received;


-- ##### 00003_sample_process_logs.sql #####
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

-- ##### 00004_users_temporary_password.sql #####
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

-- ##### 00005_audit_log_indexes.sql #####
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

-- ##### 00006_process_log_performed_by.sql #####
-- +goose Up
-- conducted_by_id is the account that recorded the step; performed_by names who did the lab work when that is
-- someone else, who may have no account. Empty means the same person. Existing steps stay empty.
ALTER TABLE sample_process_logs ADD COLUMN performed_by VARCHAR(255) NOT NULL DEFAULT '';

-- +goose Down
-- Going down loses the recorded names.
ALTER TABLE sample_process_logs DROP COLUMN performed_by;

-- ##### 00007_import_jobs.sql #####
-- +goose Up
-- One row per imported file: who sent it, how far the background worker is and what came of it. Which sample came
-- from which file is in audit_logs.metadata (import_id and row_number), written together with the sample; after a
-- restart the worker reads it there to know which rows are already saved.
CREATE TABLE import_jobs (
    id                BIGSERIAL    PRIMARY KEY,
    user_id           BIGINT       NULL REFERENCES users(id) ON DELETE SET NULL,
    filename          VARCHAR(255) NOT NULL,
    file_sha256       CHAR(64)     NOT NULL,
    mode              VARCHAR(10)  NOT NULL CHECK (mode IN ('create', 'update')),
    duplicate_policy  VARCHAR(10)  NULL CHECK (duplicate_policy IN ('skip', 'overwrite')),
    -- What the worker needs to do the work; emptied when the job ends.
    confirmed_ids     TEXT[]       NULL,
    file_data         BYTEA        NULL,
    status            VARCHAR(12)  NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'processing', 'completed', 'failed')),
    error_code        VARCHAR(40)  NULL,
    total_rows        INTEGER      NOT NULL CHECK (total_rows >= 0),
    processed_rows    INTEGER      NOT NULL DEFAULT 0 CHECK (processed_rows >= 0),
    created_count     INTEGER      NOT NULL DEFAULT 0,
    overwritten_count INTEGER      NOT NULL DEFAULT 0,
    updated_count     INTEGER      NOT NULL DEFAULT 0,
    skipped_count     INTEGER      NOT NULL DEFAULT 0,
    unmatched_count   INTEGER      NOT NULL DEFAULT 0,
    failed_count      INTEGER      NOT NULL DEFAULT 0,
    -- gzip of {"unmatched_sample_ids": [...], "failed_rows": [...]}: a file where every row fails is too large for JSONB.
    report            BYTEA        NULL,
    created_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    started_at        TIMESTAMPTZ  NULL,
    finished_at       TIMESTAMPTZ  NULL,
    CONSTRAINT import_jobs_policy_for_create CHECK ((duplicate_policy IS NOT NULL) = (mode = 'create')),
    CONSTRAINT import_jobs_error_when_failed CHECK ((error_code IS NOT NULL) = (status = 'failed')),
    CONSTRAINT import_jobs_file_while_active CHECK ((file_data IS NOT NULL) = (status IN ('queued', 'processing'))),
    CONSTRAINT import_jobs_report_when_ended CHECK ((report IS NOT NULL) = (status IN ('completed', 'failed'))),
    CONSTRAINT import_jobs_finished_when_ended CHECK ((finished_at IS NOT NULL) = (status IN ('completed', 'failed')))
);

-- One unfinished import per account, so confirming twice cannot save a file twice. The worker finds its next job here.
CREATE UNIQUE INDEX uq_import_jobs_active_user ON import_jobs (user_id) WHERE status IN ('queued', 'processing');
CREATE INDEX idx_import_jobs_user ON import_jobs (user_id, id DESC);

-- +goose Down
-- Going down loses the import history; the samples and their audit rows stay.
DROP TABLE import_jobs;

-- ##### 00008_user_sessions.sql #####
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

-- ##### 00009_legacy_roles.sql #####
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

-- ##### 00010_password_resets.sql #####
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
