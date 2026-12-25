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
