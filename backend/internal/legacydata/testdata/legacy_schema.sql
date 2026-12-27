-- Django tables of the old AgriScan database, without indexes and keys.
CREATE TABLE accounts_user (
    id bigint NOT NULL,
    password character varying(128) NOT NULL,
    last_login timestamp with time zone,
    is_superuser boolean NOT NULL,
    username character varying(150) NOT NULL,
    first_name character varying(150) NOT NULL,
    last_name character varying(150) NOT NULL,
    is_staff boolean NOT NULL,
    is_active boolean NOT NULL,
    date_joined timestamp with time zone NOT NULL,
    name character varying(255) NOT NULL,
    email character varying(254) NOT NULL,
    role character varying(50) NOT NULL
);
CREATE TABLE samples_mycotoxinresult (
    id bigint NOT NULL,
    unit character varying(10) NOT NULL,
    sample_id bigint NOT NULL,
    toxin_type character varying(10) NOT NULL,
    value double precision,
    risk_level character varying(15) NOT NULL,
    eu_threshold_low double precision,
    eu_threshold_high double precision,
    "timestamp" timestamp with time zone NOT NULL,
    notes text NOT NULL,
    is_below_lod boolean NOT NULL
);
CREATE TABLE samples_processlog (
    id bigint NOT NULL,
    "timestamp" timestamp with time zone NOT NULL,
    state character varying(20) NOT NULL,
    test_id character varying(100),
    notes text,
    conducted_by character varying(255) NOT NULL,
    sample_id bigint NOT NULL
);
CREATE TABLE samples_sample (
    id bigint NOT NULL,
    sample_id character varying(50) NOT NULL,
    region character varying(100) NOT NULL,
    province character varying(100) NOT NULL,
    district character varying(100) NOT NULL,
    vegetation_variety character varying(100) NOT NULL,
    collection_date date,
    status character varying(20) NOT NULL,
    purpose character varying(50),
    sample_type character varying(20),
    processing_type character varying(20),
    collected_by character varying(255),
    additional_info text,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    updated_by_id bigint,
    sequence_number integer DEFAULT 0 NOT NULL,
    food_feed_type character varying(10),
    sub_type character varying(100),
    received_at timestamp with time zone NOT NULL,
    recorded_by_id bigint,
    screening_result character varying(8),
    CONSTRAINT sample_taxonomy_consistent CHECK (((sub_type IS NULL) OR ((sub_type)::text = ''::text) OR ((vegetation_variety)::text = (sub_type)::text)))
);
