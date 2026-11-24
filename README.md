# SmartAssist AI — Customer Service Platform (Alpha Release)

**SmartAssist AI** is an enterprise customer-service platform engineered to automate customer inquiry resolution via Retrieval-Augmented Generation (RAG), seamlessly escalate complex issues to human support agents, and continuously refine its knowledge base from verified interactions.

## 👥 Development Team & Roles

* **Nathan Becker** — *Lead Architect* (System architecture, persistence layer, infrastructure, and CI/CD orchestration)
* **Clarence Ng** — *Interface Designer* (OpenAPI 3.0 contracts, React client widget, and agent escalation dashboard)
* **Gabriel Jackson** — *Integration Lead* (Python/FastAPI AI subsystem, ONNX Runtime pipeline, and Node.js service integration)

## 🏗️ System Architecture Overview

SmartAssist AI utilizes a **Modular Monolith + Isolated AI Engine** architecture designed to handle 10,000 concurrent users (~333 RPS) at `<500ms` 95th percentile latency while maintaining strict Personally Identifiable Information (PII) isolation.

1. **Client Presentation Layer:** React Single Page Application (Customer Chat Widget & Tier-2 Agent Dashboard).
2. **Boundary & API Gateway Layer:** Node.js/Express Gateway enforcing TLS 1.3, JWT authentication, OpenAPI 3.0 schema validation, and regex-based **PII Anonymization Middleware**.
3. **Core Platform Services (Node.js):** Modular services handling chat orchestration, human-agent work queues, legacy customer database adaptation, and session state.
4. **AI Feature Subsystem (Python FastAPI):** Stateless worker pool running an **ONNX Runtime** transformer pipeline (`768-d` vector generation) and RAG context matching.
5. **Data Persistence Layer:** PostgreSQL (primary relational store), `pgvector` (HNSW cosine similarity indexes), Redis (high-frequency query caching), and an external Legacy Customer Database adapter.

## 📁 Repository Structure

```text
/smart_assist_ai
├── .github/
│   └── workflows/
│       └── ci-cd-pipeline.yml       # Unit tests, coverage artifacts, persistence checks, and README contract tests
├── client/                          # React SPA (Customer Widget & Agent Dashboard)
├── gateway/                         # Node.js Express API Gateway & PII Middleware
├── core-services/                   # Chat Coordination, Escalation Queue & Legacy DB Adapter
├── ai-subsystem/                    # Python FastAPI & ONNX Runtime Inference Engine
├── persistence/                     # PostgreSQL schemas, migrations & pgvector HNSW indexes
├── tests/                           # README contract suite (`tests/contract/`)
├── docker-compose.yml               # Local multi-container orchestration
└── README.md                        # Project documentation
```

## 🚀 Getting Started (Local Development)

### Prerequisites

* **Node.js** `v20.x` or higher
* **Python** `3.10` or higher
* **Docker** & **Docker Compose** (for PostgreSQL + `pgvector` and Redis)

### 1. Clone the Repository

```bash
git clone https://github.com/JustATechnician/smart_assist_ai.git
cd smart_assist_ai
```

### 2. Environment Configuration

Copy the example environment templates into each subsystem directory:

```bash
cp gateway/.env.example gateway/.env
cp ai-subsystem/.env.example ai-subsystem/.env
```

### 3. Spin Up Persistence & Services via Docker Compose

```bash
docker-compose up --build -d
```

This will initialize:

* **PostgreSQL + pgvector** on port `5432`
* **Redis Cache** on port `6379`
* **Node.js API Gateway & Core Services** on port `3000`
* **Python FastAPI AI Subsystem** on port `8000`

### 4. Seed Knowledge Base Vectors (Alpha Test Data)

```bash
docker exec -it smartassist-ai-subsystem python scripts/seed_kb_vectors.py
```

## 🔌 Core API Endpoints (Alpha MVP)

All endpoints enforce Bearer JWT authentication, `X-Correlation-ID` tracing, and RFC 7807 error formatting.

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/api/v1/chat/inquiry` | Sanitizes user input, generates `768-d` ONNX embeddings, queries `pgvector`, and returns an AI response or escalation trigger (`confidence < 0.60`). |
| `POST` | `/api/v1/support/escalate` | Routes low-confidence or user-requested escalations to the Tier-2 human agent queue. Enforces `X-Idempotency-Key` to prevent duplicate tickets. |
| `POST` | `/api/v1/ai/feedback` | Records interaction ratings and verified agent corrections (`ROLE_AGENT` / `ROLE_REVIEWER` restricted) for knowledge base updates. |
| `POST` | `/api/v1/embed` | *(Internal)* Python FastAPI endpoint converting anonymized text into `768-d` float vectors. |

## 🧪 Testing & CI/CD Pipeline

GitHub Actions (`.github/workflows/ci-cd-pipeline.yml`) runs on every push and pull request to `main` and `develop`. Jobs are split so a failure in one service does not hide the others:

| Job | When it runs | What it does |
| :--- | :--- | :--- |
| `detect` | Always | Checks out the repo and records whether `core-services/package.json` exists |
| `gateway` | Always | `npm test -- --coverage` in `gateway/` and uploads `gateway-coverage` |
| `client` | Always | `npm test` in `client/` and uploads `client-coverage` |
| `ai` | Always | `pytest --cov=main` in `ai-subsystem/` (CI also installs `pytest-cov`) and uploads `ai-coverage` |
| `persistence` | Always | `persistence/scripts/verify_persistence.sh`, then `migrate.sh` a second time to prove the migrations are idempotent |
| `core-services` | Only if `core-services/package.json` exists | `npm test` in `core-services/` and uploads `core-services-coverage` |
| `contract` | Only if `core-services/package.json` exists | Starts Postgres, the AI service, core-services on port `4000`, and the gateway on port `3000`, then runs `pytest tests/contract` |

Until `core-services/package.json` is pushed, the `core-services` and `contract` jobs are skipped and the rest of the pipeline stays green. After it is pushed, `npm start` in `core-services/` must listen on `PORT` (CI uses `4000`) and read `DATABASE_URL` and `AI_SUBSYSTEM_URL`. Each contract failure names the README rule that is still broken (session id format, legacy CRM mapping, low-confidence escalation, idempotency, feedback, stored PII, or RFC 7807 errors). Contract requests use `Authorization: Bearer test-token` unless `CONTRACT_BEARER_TOKEN` is set.

Coverage reports are uploaded as artifacts. CI does not currently run linting, Docker image builds, or a deploy job.

### Running Tests Manually

**Client:**

```bash
cd client
npm test
```

**Gateway:**

```bash
cd gateway
npm install
npm test
```

**Core services** (after `package.json` is in `core-services/`):

```bash
cd core-services
npm install
npm test
```

**AI subsystem:**

```bash
cd ai-subsystem
pip install -r requirements.txt
pytest
```

**Persistence:**

```bash
export DATABASE_URL="postgres://postgres:postgres@localhost:5432/smartassist"
chmod +x persistence/scripts/*.sh
./persistence/scripts/verify_persistence.sh
./persistence/scripts/migrate.sh
```

**README contract** (gateway on port `3000`, core-services on port `4000`, AI on port `8000`, PostgreSQL reachable):

```bash
pip install pytest
pytest tests/contract -q
```

## 🛡️ Branching Strategy & Code Review Policy

* **Feature Branching:** All work is developed on isolated branches (`feat/...`, `fix/...`, `test/...`) and merged into `develop` via Pull Requests.
* **Peer Review Gate:** Every PR requires approval from at least one team member verifying architectural alignment, contract compliance, and integration safety.
* **AI-Assisted Code Policy:** Any code or unit tests generated using AI assistants must pass the exact same automated CI checks, security scans, and human peer reviews before merging.
