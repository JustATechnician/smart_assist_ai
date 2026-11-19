-- Migration 001: Initialize extensions, RBAC users, customer mappings, and sessions
BEGIN;

-- Enable pgvector for 768-dimensional semantic similarity search
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 1. Platform Staff & Agents (RBAC for escalation handling & KB verification)
CREATE TABLE IF NOT EXISTS platform_agents (
    agent_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    email VARCHAR(255) UNIQUE NOT NULL,
    display_name VARCHAR(120) NOT NULL,
    role VARCHAR(32) NOT NULL CHECK (role IN ('ROLE_AGENT', 'ROLE_REVIEWER', 'ROLE_ADMIN')),
    assigned_queue VARCHAR(64) DEFAULT 'tier_1_general',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Customer Records (Synchronized/mapped from Legacy Customer DB via IDatabaseIntegrationService)
CREATE TABLE IF NOT EXISTS customers (
    customer_id VARCHAR(16) PRIMARY KEY CHECK (customer_id ~ '^cust_[a-f0-9]{6}$'),
    legacy_crm_id VARCHAR(64) UNIQUE NOT NULL,
    account_tier VARCHAR(32) NOT NULL DEFAULT 'STANDARD',
    last_synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Chat Sessions (Tracks active conversations, status, and escalation state)
CREATE TABLE IF NOT EXISTS chat_sessions (
    session_id VARCHAR(16) PRIMARY KEY CHECK (session_id ~ '^sess_[a-f0-9]{7}$'),
    customer_id VARCHAR(16) NOT NULL REFERENCES customers(customer_id) ON DELETE RESTRICT,
    status VARCHAR(24) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'ESCALATED', 'RESOLVED', 'CLOSED')),
    assigned_agent_id UUID REFERENCES platform_agents(agent_id) ON DELETE SET NULL,
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_chat_sessions_customer_id ON chat_sessions(customer_id);
CREATE INDEX IF NOT EXISTS idx_chat_sessions_status ON chat_sessions(status);

COMMIT;