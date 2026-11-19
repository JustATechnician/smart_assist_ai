#!/usr/bin/env bash
set -euo pipefail

DB_URL="${DATABASE_URL:-postgres://postgres:postgres@localhost:5432/smartassist}"
SCRIPT_DIR="$(dirname "$0")"

echo "=== Step 1: Running Idempotent Migrations ==="
bash "$SCRIPT_DIR/migrate.sh"

echo "=== Step 2: Loading Alpha Seed Data ==="
psql "$DB_URL" -v ON_ERROR_STOP=1 -f "$SCRIPT_DIR/../seeds/seed_alpha_data.sql"

echo "=== Step 3: Running Schema, Constraint & pgvector HNSW Verification ==="
psql "$DB_URL" -v ON_ERROR_STOP=1 <<'SQL'
BEGIN;

-- 1. Verify pgvector extension is active
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector') THEN
        RAISE EXCEPTION 'FAIL: pgvector extension is not installed';
    END IF;
END $$;

-- 2. Verify HNSW index exists on knowledge_base_articles
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_indexes
        WHERE tablename = 'knowledge_base_articles'
          AND indexname = 'idx_kb_articles_embedding_hnsw'
    ) THEN
        RAISE EXCEPTION 'FAIL: HNSW index idx_kb_articles_embedding_hnsw missing';
    END IF;
END $$;

-- 3. Verify semantic cosine similarity (<=>) returns password reset article first
DO $$
DECLARE
    top_intent VARCHAR(64);
    sim_score NUMERIC;
BEGIN
    SELECT
        intent_category,
        ROUND((1 - (embedding <=> (SELECT array_fill(0.036084::float4, ARRAY[768])::vector(768))))::numeric, 4)
    INTO top_intent, sim_score
    FROM knowledge_base_articles
    WHERE is_active = TRUE
    ORDER BY embedding <=> (SELECT array_fill(0.036084::float4, ARRAY[768])::vector(768))
    LIMIT 1;

    IF top_intent IS DISTINCT FROM 'ACCOUNT_RECOVERY' THEN
        RAISE EXCEPTION 'FAIL: Expected ACCOUNT_RECOVERY as top match, got %', top_intent;
    END IF;

    IF sim_score < 0.99 THEN
        RAISE EXCEPTION 'FAIL: Expected cosine similarity ~1.0, got %', sim_score;
    END IF;
END $$;

-- 4. Verify constraint enforcement: reject unverified feedback marked verified without an agent
DO $$
DECLARE
    test_interaction_id UUID := uuid_generate_v4();
BEGIN
    INSERT INTO chat_sessions (session_id, customer_id, status)
    VALUES ('sess_abc1234', 'cust_88321a', 'ACTIVE');

    INSERT INTO chat_interactions (
        interaction_id, session_id, correlation_id, sender_type, sanitized_message, confidence_score
    ) VALUES (
        test_interaction_id, 'sess_abc1234', uuid_generate_v4(), 'AI_BOT', 'Test response', 0.950
    );

    BEGIN
        INSERT INTO ai_feedback_logs (
            pattern_logged_id, session_id, interaction_id, user_rating, resolution_verified, verified_by_agent_id
        ) VALUES (
            'pat_rec_9999', 'sess_abc1234', test_interaction_id, 5, TRUE, NULL
        );
        RAISE EXCEPTION 'FAIL: Constraint chk_verification_requires_agent failed to block unattributed verification';
    EXCEPTION WHEN check_violation THEN
        -- Expected behavior
        NULL;
    END;
END $$;

-- 5. Verify idempotency key uniqueness on escalation_tickets
DO $$
BEGIN
    INSERT INTO escalation_tickets (
        ticket_id, idempotency_key, session_id, customer_id, escalation_trigger, escalation_reason, chat_transcript_summary
    ) VALUES (
        'tkt_support_9001', 'idem_key_test_01', 'sess_abc1234', 'cust_88321a',
        'LOW_CONFIDENCE', 'Confidence below threshold', 'Customer asked about billing dispute.'
    );

    BEGIN
        INSERT INTO escalation_tickets (
            ticket_id, idempotency_key, session_id, customer_id, escalation_trigger, escalation_reason, chat_transcript_summary
        ) VALUES (
            'tkt_support_9002', 'idem_key_test_01', 'sess_abc1234', 'cust_88321a',
            'LOW_CONFIDENCE', 'Duplicate retry', 'Customer asked about billing dispute.'
        );
        RAISE EXCEPTION 'FAIL: Unique constraint on idempotency_key failed to block duplicate escalation';
    EXCEPTION WHEN unique_violation THEN
        -- Expected behavior
        NULL;
    END;
END $$;

ROLLBACK;
SQL

echo "=== ALL PERSISTENCE CHECKS PASSED ==="