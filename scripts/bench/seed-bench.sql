BEGIN;

-- Benchmark users (Argon2id hashes for password: AgriScan-dev-only-2026!)
INSERT INTO users (email, name, role, password_hash)
VALUES
    ('dev-admin@agriscan.invalid', 'Dev Administrator', 'administrator',
     '$argon2id$v=19$m=65536,t=3,p=4$v6RSHYdKXathaJoaBsoOMw$rDeh4NOGJtMbmHoD6G2j8aGbI4qSZrtFi6YrYJ9dcVE'),
    ('dev-researcher-a@agriscan.invalid', 'Dev Researcher A', 'researcher',
     '$argon2id$v=19$m=65536,t=3,p=4$NAzFcq8yYoMwz5rW8xMXSg$WgyIPYzg9ygejP1QsyFDjrhKyubEW8584W1qxKYrSCQ'),
    ('dev-researcher-b@agriscan.invalid', 'Dev Researcher B', 'researcher',
     '$argon2id$v=19$m=65536,t=3,p=4$PqIDfcDMOznlR2Lu/YwDeg$HJOAh6JwgdEEOzUvlj8SHDI7k5e0SCy80F0myEHJ+/Q')
ON CONFLICT (LOWER(email)) DO NOTHING;

-- Seed 3,000 realistic samples (2,000 Researcher A, 1,000 Researcher B) and 18,000 toxin results.
WITH user_ids AS (
    SELECT
        MAX(id) FILTER (WHERE email = 'dev-researcher-a@agriscan.invalid') AS researcher_a_id,
        MAX(id) FILTER (WHERE email = 'dev-researcher-b@agriscan.invalid') AS researcher_b_id
    FROM users
),
locations (idx, region, province, district) AS (
    VALUES
        (0,  'Central',      'Bangkok',           'Chatuchak'),
        (1,  'Central',      'Pathum Thani',      'Khlong Luang'),
        (2,  'Northern',     'Chiang Mai',        'Mueang'),
        (3,  'Northern',     'Chiang Rai',        'Mae Chan'),
        (4,  'Northeastern', 'Khon Kaen',         'Mueang'),
        (5,  'Northeastern', 'Nakhon Ratchasima', 'Pak Chong'),
        (6,  'Northeastern', 'Ubon Ratchathani',  'Warin Chamrap'),
        (7,  'Eastern',      'Chonburi',          'Si Racha'),
        (8,  'Eastern',      'Rayong',            'Klaeng'),
        (9,  'Western',      'Kanchanaburi',      'Tha Maka'),
        (10, 'Southern',     'Songkhla',          'Hat Yai'),
        (11, 'Southern',     'Surat Thani',       'Phunphin')
),
commodities (idx, food_feed_type, sub_type) AS (
    VALUES
        (0, 'food', 'Rice'),
        (1, 'feed', 'Maize'),
        (2, 'food', 'Peanut'),
        (3, 'food', 'Chili'),
        (4, 'feed', 'Cassava'),
        (5, 'food', 'Soybean')
),
fixtures AS (
    SELECT
        'BENCH-' || LPAD(n::text, 5, '0') AS sample_id,
        c.food_feed_type, c.sub_type, l.region, l.province, l.district,
        CASE WHEN n % 20 = 0 THEN NULL ELSE DATE '2025-01-01' + ((n * 7) % 600) END AS collection_date,
        CASE WHEN n % 3 = 0 THEN 'customer' ELSE 'research' END AS purpose,
        (ARRAY['field', 'market', 'storage', 'export'])[1 + (n % 4)] AS sample_type,
        (ARRAY['raw', 'dried', 'milled', 'processed', 'fermented'])[1 + (n % 5)] AS processing_type,
        CASE
            WHEN n % 10 <= 5 THEN 'completed'
            WHEN n % 10 <= 7 THEN 'in_progress'
            WHEN n % 10 = 8 THEN 'pending'
            ELSE 'flagged'
        END AS status,
        CASE
            WHEN n % 10 <= 5 AND n % 3 <> 0 THEN 'positive'
            WHEN n % 10 <= 5 THEN 'negative'
            ELSE NULL
        END AS screening_result,
        'Lab Tech ' || (1 + (n % 8))::text AS collected_by,
        'Benchmark lot #' || n::text || ' ' || c.sub_type || ' from ' || l.province AS additional_info,
        CASE WHEN n <= 2000 THEN u.researcher_a_id ELSE u.researcher_b_id END AS owner_id,
        TIMESTAMPTZ '2025-01-02 09:00:00+07' + (n * INTERVAL '2 hours') AS received_at
    FROM generate_series(1, 3000) AS n
    CROSS JOIN user_ids u
    JOIN locations l ON l.idx = (n % 12)
    JOIN commodities c ON c.idx = (n % 6)
),
inserted_samples AS (
    INSERT INTO samples (
        sample_id, food_feed_type, sub_type, region, province, district,
        collection_date, purpose, sample_type, processing_type, status,
        screening_result, collected_by, additional_info,
        recorded_by_id, updated_by_id, received_at
    )
    SELECT
        sample_id, food_feed_type, sub_type, region, province, district,
        collection_date, purpose, sample_type, processing_type, status,
        screening_result, collected_by, additional_info,
        owner_id, owner_id, received_at
    FROM fixtures
    ON CONFLICT (sample_id) DO NOTHING
    RETURNING id, SUBSTRING(sample_id FROM 7)::int AS n
),
toxin_slots (slot, code) AS (
    VALUES
        (0, 'AFB1'), (1, 'AFB2'), (2, 'DON'),  (3, 'FB1'),  (4, 'FB2'),
        (5, 'ZEA'),  (6, 'OTA'),  (7, 'T-2'),  (8, 'AFG1'), (9, 'AFG2')
)
INSERT INTO mycotoxin_results (sample_id, toxin_code, value, is_below_lod)
SELECT
    sn.id,
    ts.code,
    CASE
        WHEN (sn.n + ts.slot) % 5 = 0 OR (sn.n + ts.slot) % 7 = 0 THEN 0::numeric
        WHEN (sn.n + ts.slot) % 11 = 0 THEN 0.00001::numeric
        ELSE ROUND((((sn.n * 17 + ts.slot * 31) % 5000)::numeric / 100.0), 4)
    END,
    ((sn.n + ts.slot) % 5 = 0)
FROM inserted_samples sn
JOIN toxin_slots ts ON ts.slot IN (
    (sn.n % 10), ((sn.n + 1) % 10), ((sn.n + 2) % 10),
    ((sn.n + 3) % 10), ((sn.n + 4) % 10), ((sn.n + 5) % 10)
)
ON CONFLICT (sample_id, toxin_code) DO NOTHING;

COMMIT;
ANALYZE users, samples, mycotoxin_results;
