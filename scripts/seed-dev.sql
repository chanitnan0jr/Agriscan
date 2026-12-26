BEGIN;

-- Argon2id hashes for the development-only password in README.md.
INSERT INTO users (email, name, role, password_hash)
VALUES
    ('dev-admin@agriscan.invalid', 'Dev Administrator', 'administrator',
     '$argon2id$v=19$m=65536,t=3,p=4$v6RSHYdKXathaJoaBsoOMw$rDeh4NOGJtMbmHoD6G2j8aGbI4qSZrtFi6YrYJ9dcVE'),
    ('dev-researcher-a@agriscan.invalid', 'Dev Researcher A', 'researcher',
     '$argon2id$v=19$m=65536,t=3,p=4$NAzFcq8yYoMwz5rW8xMXSg$WgyIPYzg9ygejP1QsyFDjrhKyubEW8584W1qxKYrSCQ'),
    ('dev-researcher-b@agriscan.invalid', 'Dev Researcher B', 'researcher',
     '$argon2id$v=19$m=65536,t=3,p=4$PqIDfcDMOznlR2Lu/YwDeg$HJOAh6JwgdEEOzUvlj8SHDI7k5e0SCy80F0myEHJ+/Q'),
    ('dev-head-researcher@agriscan.invalid', 'Dev Head Researcher', 'head_researcher',
     '$argon2id$v=19$m=65536,t=3,p=4$JOInkIJFF2PBEfBQhPMczg$4nJBrpgvChrpTCt17rsKLNHOnkDm7HHSFYOc/MeZsAc'),
    ('dev-research-assistant@agriscan.invalid', 'Dev Research Assistant', 'research_assistant',
     '$argon2id$v=19$m=65536,t=3,p=4$3BjtgODy6siFCuouKr/Y9A$UQRndvJQca92wd10Iwe1/TvxbnLbtncJX29U6MKcPqw'),
    ('dev-user@agriscan.invalid', 'Dev User', 'user',
     '$argon2id$v=19$m=65536,t=3,p=4$3u5OcG/nSXvvbTDSRAmo+g$Okfgxy+tAvea+431J1AriklroyRqiB0QeTa+R3bkIN4')
ON CONFLICT (LOWER(email)) DO NOTHING;

WITH owners (tag, email, name, role, region, province, sample_count) AS (
    VALUES
        ('A', 'dev-researcher-a@agriscan.invalid', 'Dev Researcher A', 'researcher', 'Central', 'Bangkok', 26),
        ('B', 'dev-researcher-b@agriscan.invalid', 'Dev Researcher B', 'researcher', 'Northern', 'Chiang Mai', 4),
        ('C', 'dev-research-assistant@agriscan.invalid', 'Dev Research Assistant', 'research_assistant', 'Central', 'Bangkok', 3)
), fixtures AS (
    SELECT
        'DEV-MOCK-' || tag || '-' || LPAD(n::text, 3, '0') ||
            CASE WHEN tag = 'A' AND n = 26 THEN '+QA' ELSE '' END AS sample_id,
        CASE WHEN n % 5 = 0 THEN 'feed' ELSE 'food' END AS food_feed_type,
        CASE WHEN n % 5 = 0 THEN 'Maize' ELSE 'Rice' END AS sub_type,
        region,
        province,
        CASE WHEN n <> 1 THEN DATE '2026-05-01' + n END AS collection_date,
        CASE
            WHEN n % 4 = 0 OR n = 26 THEN 'completed'
            WHEN n % 4 = 1 THEN 'pending'
            WHEN n % 4 = 2 THEN 'in_progress'
            ELSE 'flagged'
        END AS status,
        u.id AS owner_id,
        TIMESTAMPTZ '2026-06-01 08:00:00+07' + n * INTERVAL '1 day' AS received_at
    FROM owners
    JOIN users u ON u.email = owners.email AND u.name = owners.name AND u.role = owners.role
    CROSS JOIN LATERAL generate_series(1, owners.sample_count) AS numbers(n)
), new_samples AS (
    INSERT INTO samples (
        sample_id, food_feed_type, sub_type, region, province, collection_date, status,
        screening_result, additional_info, recorded_by_id, updated_by_id, received_at
    )
    SELECT sample_id, food_feed_type, sub_type, region, province, collection_date, status,
           CASE WHEN status = 'completed' THEN 'positive' END,
           'Synthetic development sample', owner_id, owner_id, received_at
    FROM fixtures
    ON CONFLICT (sample_id) DO NOTHING
    RETURNING id, sample_id, status, recorded_by_id, received_at
), new_process_logs AS (
    INSERT INTO sample_process_logs (sample_id, state, conducted_by_id, created_at)
    SELECT new_samples.id, step.state, new_samples.recorded_by_id, new_samples.received_at + (step.n - 1) * INTERVAL '1 hour'
    FROM new_samples
    JOIN (VALUES (1, 'registered'), (2, 'preparing'), (3, 'prepared'), (4, 'analyzing'), (5, 'recorded'), (6, 'completed')) AS step(n, state)
      ON step.n = 1 OR new_samples.status = 'completed' OR (new_samples.status = 'in_progress' AND step.n = 2)
    ORDER BY new_samples.id, step.n
)
INSERT INTO mycotoxin_results (sample_id, toxin_code, value, is_below_lod)
SELECT new_samples.id, result.code, result.value, result.below_lod
FROM new_samples
CROSS JOIN (VALUES
    ('AFB1', 0.00001::numeric, FALSE),
    ('DON', 0::numeric, FALSE),
    ('OTA', 0::numeric, TRUE)
) AS result(code, value, below_lod)
WHERE new_samples.status = 'completed'
  AND (result.code = 'AFB1' OR new_samples.sample_id = 'DEV-MOCK-A-026+QA');

COMMIT;
