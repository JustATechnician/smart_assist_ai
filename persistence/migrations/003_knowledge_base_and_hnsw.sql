-- Migration 003: Knowledge Base embeddings, HNSW cosine index, and verified feedback loop
BEGIN;

-- 1. Approved Knowledge Base Articles (Source of truth for RAG retrieval)
CREATE TABLE IF NOT EXISTS knowledge_base_articles (
    article_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    intent_category VARCHAR(64) NOT NULL,
    question_prompt TEXT NOT NULL,
    approved_answer TEXT NOT NULL,
    embedding vector(768) NOT NULL,
    version_number INTEGER NOT NULL DEFAULT 1,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    approved_by_agent_id UUID REFERENCES platform_agents(agent_id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Link chat_interactions foreign key to knowledge_base_articles
ALTER TABLE chat_interactions
    DROP CONSTRAINT IF EXISTS fk_interaction_kb_article;
ALTER TABLE chat_interactions
    ADD CONSTRAINT fk_interaction_kb_article
    FOREIGN KEY (kb_article_id) REFERENCES knowledge_base_articles(article_id) ON DELETE SET NULL;

-- 2. HNSW Index for Sub-500ms Cosine Similarity Search (<=>)
-- m = 16 (max bi-directional links per node), ef_construction = 64 (build-time search depth)
CREATE INDEX IF NOT EXISTS idx_kb_articles_embedding_hnsw
    ON knowledge_base_articles
    USING hnsw (embedding vector_cosine_ops)
    WITH (m = 16, ef_construction = 64)
    WHERE is_active = TRUE;

-- 3. AI Feedback & Knowledge Base Improvement Log
CREATE TABLE IF NOT EXISTS ai_feedback_logs (
    pattern_logged_id VARCHAR(32) PRIMARY KEY CHECK (pattern_logged_id ~ '^pat_rec_[0-9]{4,}$'),
    session_id VARCHAR(16) NOT NULL REFERENCES chat_sessions(session_id) ON DELETE CASCADE,
    interaction_id UUID NOT NULL REFERENCES chat_interactions(interaction_id) ON DELETE CASCADE,
    user_rating SMALLINT NOT NULL CHECK (user_rating BETWEEN 1 AND 5),
    suggested_correction TEXT,
    -- OWASP API3:2023 Property-Level Authorization: Only ROLE_AGENT / ROLE_REVIEWER can set TRUE
    resolution_verified BOOLEAN NOT NULL DEFAULT FALSE,
    verified_by_agent_id UUID REFERENCES platform_agents(agent_id) ON DELETE SET NULL,
    target_kb_article_id UUID REFERENCES knowledge_base_articles(article_id) ON DELETE SET NULL,
    applied_to_kb_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_verification_requires_agent CHECK (
        (resolution_verified = FALSE) OR (resolution_verified = TRUE AND verified_by_agent_id IS NOT NULL)
    )
);

CREATE INDEX IF NOT EXISTS idx_feedback_unapplied ON ai_feedback_logs(resolution_verified, applied_to_kb_at);

COMMIT;