-- Migration 002: Chat interactions and idempotent human-agent escalation tickets
BEGIN;

-- 1. Chat Interactions (Stores sanitized queries, AI responses, and confidence metrics)
CREATE TABLE IF NOT EXISTS chat_interactions (
    interaction_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    session_id VARCHAR(16) NOT NULL REFERENCES chat_sessions(session_id) ON DELETE CASCADE,
    correlation_id UUID NOT NULL,
    sender_type VARCHAR(16) NOT NULL CHECK (sender_type IN ('CUSTOMER', 'AI_BOT', 'HUMAN_AGENT')),
    sanitized_message TEXT NOT NULL CHECK (char_length(sanitized_message) BETWEEN 1 AND 2000),
    intent_classified VARCHAR(64),
    confidence_score NUMERIC(4, 3) CHECK (confidence_score >= 0.000 AND confidence_score <= 1.000),
    requires_escalation BOOLEAN NOT NULL DEFAULT FALSE,
    response_source VARCHAR(64), -- Maps directly to InferResponse.source (e.g., 'demo_faq', 'kb_vector')
    kb_article_id UUID,          -- Populated when grounded in a specific knowledge_base_articles row
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_interactions_session_created ON chat_interactions(session_id, created_at ASC);

-- 2. Human-Agent Escalation Tickets (Enforces idempotency on timeout retries)
CREATE TABLE IF NOT EXISTS escalation_tickets (
    ticket_id VARCHAR(32) PRIMARY KEY CHECK (ticket_id ~ '^tkt_support_[0-9]{4,}$'),
    idempotency_key VARCHAR(128) UNIQUE NOT NULL,
    session_id VARCHAR(16) NOT NULL REFERENCES chat_sessions(session_id) ON DELETE RESTRICT,
    customer_id VARCHAR(16) NOT NULL REFERENCES customers(customer_id) ON DELETE RESTRICT,
    assigned_queue VARCHAR(64) NOT NULL DEFAULT 'tier_1_general',
    escalation_trigger VARCHAR(32) NOT NULL CHECK (
        escalation_trigger IN ('LOW_CONFIDENCE', 'USER_REQUESTED', 'AI_SERVICE_TIMEOUT')
    ),
    escalation_reason TEXT NOT NULL,
    chat_transcript_summary TEXT NOT NULL,
    escalation_status VARCHAR(24) NOT NULL DEFAULT 'QUEUED' CHECK (
        escalation_status IN ('QUEUED', 'IN_PROGRESS', 'RESOLVED', 'CANCELLED')
    ),
    claimed_by_agent_id UUID REFERENCES platform_agents(agent_id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    resolved_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_escalation_queue_status ON escalation_tickets(assigned_queue, escalation_status);

COMMIT;