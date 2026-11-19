# Persistence Layer (`persistence/`)

The Persistence Layer manages durable storage, vector similarity search, transactional escalations, and verified feedback loops for the SmartAssist AI Customer Service Platform. It is built on **PostgreSQL 16** with the **`pgvector`** and **`uuid-ossp`** extensions.

---

## Architecture & Core Capabilities

* **Vector Semantic Search (`pgvector`):** Stores 768-dimensional embeddings (`vector(768)`) in `knowledge_base_articles` indexed with an **HNSW** (Hierarchical Navigable Small World) index using cosine distance (`vector_cosine_ops` / `<=>`) for sub-500ms retrieval.
* **Idempotent Migrations:** Tracks applied SQL scripts in a `schema_migrations` table so schema changes apply cleanly in exact numerical order across local, Docker, and CI/CD environments.
* **Transactional Integrity & Security Controls:**
  * Enforces strict domain regex constraints on entity identifiers (`cust_...`, `sess_...`, `tkt_support_...`, `pat_rec_...`).
  * Prevents duplicate escalation tickets on timeout retries via `UNIQUE` `idempotency_key` constraints.
  * Enforces property-level authorization rules (OWASP API3:2023) at the database layer—ensuring `ai_feedback_logs.resolution_verified` cannot be marked `TRUE` without an attributed `verified_by_agent_id`.

---

## Directory Structure

```text
persistence/
├── migrations/
│   ├── 001_init_extensions_and_core.sql     # Extensions (vector, uuid-ossp), platform_agents, customers, chat_sessions
│   ├── 002_chat_and_escalations.sql         # chat_interactions & idempotent escalation_tickets
│   └── 003_knowledge_base_and_hnsw.sql      # knowledge_base_articles, HNSW index, & ai_feedback_logs
├── seeds/
│   └── seed_alpha_data.sql                  # Idempotent Alpha seed data (agents, customers, 768-d KB vectors)
├── scripts/
│   ├── migrate.sh                           # Idempotent migration runner
│   ├── docker-init.sh                       # Automated Docker entrypoint initialization script
│   └── verify_persistence.sh                # Transactional schema, constraint, & HNSW verification suite
└── README.md
```

---

## Database Schema Overview

| Table | Purpose | Key Constraints & Indexes |
| :--- | :--- | :--- |
| `platform_agents` | Staff RBAC (`ROLE_AGENT`, `ROLE_REVIEWER`, `ROLE_ADMIN`) for escalations and KB approval | `UNIQUE(email)` |
| `customers` | Customer profile records mapped from legacy CRM systems | `customer_id ~ '^cust_[a-f0-9]{6}$'`, `UNIQUE(legacy_crm_id)` |
| `chat_sessions` | Active, escalated, resolved, or closed customer support sessions | `session_id ~ '^sess_[a-f0-9]{7}$'`, FK to `customers` |
| `chat_interactions` | Sanitized prompts, AI answers, confidence scores, and escalation flags | `confidence_score` between `0.000` and `1.000`, `response_source` |
| `escalation_tickets` | Human-agent escalation queue records | `UNIQUE(idempotency_key)`, `ticket_id ~ '^tkt_support_[0-9]{4,}$'` |
| `knowledge_base_articles` | Approved RAG source-of-truth Q&A pairs and 768-d embeddings | Partial HNSW index (`idx_kb_articles_embedding_hnsw`) where `is_active = TRUE` |
| `ai_feedback_logs` | Customer satisfaction ratings (`1–5`) and agent-verified KB corrections | `chk_verification_requires_agent` (`resolution_verified = TRUE` requires agent ID) |

---

## Running Migrations & Verification

### Environment Variables
All scripts default to local PostgreSQL credentials if `DATABASE_URL` is not explicitly set:
```bash
export DATABASE_URL="postgres://postgres:postgres@localhost:5432/smartassist"
```

### 1. Apply Migrations Only
Runs any unapplied `.sql` files in `persistence/migrations/` in alphabetical order and records them in `schema_migrations`:
```bash
./persistence/scripts/migrate.sh
```

### 2. Run Full Integration & `pgvector` Verification
Applies migrations, loads `seed_alpha_data.sql`, and executes an automated SQL verification suite inside a rolled-back transaction (`BEGIN ... ROLLBACK`) to validate:
1. Active `pgvector` extension and `idx_kb_articles_embedding_hnsw` index presence.
2. Top-1 cosine similarity (`<=>`) ranking against seeded 768-dimensional vectors.
3. Rejection of unattributed `resolution_verified = TRUE` inserts (`check_violation`).
4. Rejection of duplicate `idempotency_key` escalation inserts (`unique_violation`).

```bash
./persistence/scripts/verify_persistence.sh
```

### 3. Docker Compose Initialization
When spinning up the database container from the repository root (`docker compose up -d db`), `docker-init.sh` automatically runs all migrations and seed scripts on first volume creation.

---

## Cross-Module Integration Contracts

* **`ai-subsystem/` (`InferResponse` Mapping):** `chat_interactions` stores `confidence_score`, `requires_escalation`, and `response_source` (e.g., `demo_faq`, `kb_vector`), aligning directly with the FastAPI `/infer` payload.
* **`gateway/` & `core-services/` ID Normalization:** Database `CHECK` constraints enforce strict canonical prefixes and lengths (e.g., `^cust_[a-f0-9]{6}$`, `^sess_[a-f0-9]{7}$`). Incoming gateway test/runtime identifiers (such as `cust_1` or `inq_<timestamp>`) must be normalized or mapped in `core-services` prior to persistence.

---

## CI/CD Automated Testing
On every push and pull request to `main` or `develop`, GitHub Actions (`.github/workflows/ci-cd-pipeline.yml`) provisions a `pgvector/pgvector:pg16` service container and executes both `verify_persistence.sh` and a second pass of `migrate.sh` to guarantee schema integrity and migration idempotency.
