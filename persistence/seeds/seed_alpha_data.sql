-- Seed Data for Unit 5 Alpha Release & Automated CI/CD Integration Tests
BEGIN;

-- 1. Seed Authorized Agents & Reviewers
INSERT INTO platform_agents (agent_id, email, display_name, role, assigned_queue)
VALUES
    ('11111111-1111-1111-1111-111111111111', 'nbecker@smartassist.local', 'Nathan Becker', 'ROLE_ADMIN', 'tier_2_escalations'),
    ('22222222-2222-2222-2222-222222222222', 'cng@smartassist.local', 'Clarence Ng', 'ROLE_REVIEWER', 'tier_1_general'),
    ('33333333-3333-3333-3333-333333333333', 'gjackson@smartassist.local', 'Gabriel Jackson', 'ROLE_AGENT', 'tier_2_human_billing')
ON CONFLICT (email) DO NOTHING;

-- 2. Seed Mapped Customers
INSERT INTO customers (customer_id, legacy_crm_id, account_tier)
VALUES
    ('cust_88321a', 'CRM-900412', 'ENTERPRISE'),
    ('cust_10492b', 'CRM-900885', 'STANDARD')
ON CONFLICT (customer_id) DO NOTHING;

-- 3. Seed Sample Knowledge Base Entries with 768-d Vectors
-- Uses PostgreSQL array generation to construct valid 768-d normalized vectors for CI testing
INSERT INTO knowledge_base_articles (
    article_id, intent_category, question_prompt, approved_answer, embedding, approved_by_agent_id
)
VALUES
    (
        'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
        'ACCOUNT_RECOVERY',
        'How do I reset my account password?',
        'You can reset your password by clicking "Forgot Password" on the sign-in screen and following the time-limited link sent to your registered email.',
        (SELECT array_fill(0.036084::float4, ARRAY[768])::vector(768)),
        '22222222-2222-2222-2222-222222222222'
    ),
    (
        'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
        'BILLING_INQUIRY',
        'How do I download my monthly invoice?',
        'Navigate to Account Settings > Billing History to download itemized PDF invoices for any billing cycle.',
        (SELECT array_fill(-0.036084::float4, ARRAY[768])::vector(768)),
        '22222222-2222-2222-2222-222222222222'
    )
ON CONFLICT (article_id) DO NOTHING;

COMMIT;