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

There are no Dockerfiles or `.env.example` files yet, and `docker compose up --build` will not start the stack. You do **not** need Redis, ONNX, Docker Compose, or a React toolchain to run this locally. Start PostgreSQL (Docker is the supported path), apply migrations, then start three processes in separate terminals (the same layout CI uses).

### Prerequisites

* **Git**
* **Node.js** `v20.x` or higher, which includes **npm**
* **Python** `3.10` or higher, which includes **pip** (`python` or `python3`, whichever your install provides)
* **Docker Desktop** running, with `docker` on your `PATH` (Git Bash on Windows often needs a new terminal after Docker starts)
* **Bash** (Git Bash on Windows) for `migrate.sh`
* **`curl`** for the smoke request (Git Bash includes it)
* Ports **5432**, **8000**, **4000**, and **3000** free
* Network access the first time you pull `pgvector/pgvector:pg16`, run `npm install`, and run `pip install`

`./persistence/scripts/migrate.sh` calls **`psql` on the host**. If you do not have a local PostgreSQL client, skip that script and apply SQL **inside** the container (shown below). You do not need a separate `psql` install if you use `docker exec` for both migrations and seed.

Confirm tools before continuing:

```bash
git --version
node --version
npm --version
python --version || python3 --version
docker version
curl --version
```

If `docker: command not found`, install Docker Desktop, start it, and open a new terminal.

### 1. Clone the Repository

```bash
git clone https://github.com/JustATechnician/smart_assist_ai.git
cd smart_assist_ai
```

### 2. Start PostgreSQL and load the schema

```bash
docker run --name smartassist-postgres \
  -e POSTGRES_PASSWORD=postgres \
  -e POSTGRES_DB=smartassist \
  -p 5432:5432 \
  -d pgvector/pgvector:pg16
```

Wait until the container is accepting connections (`docker exec smartassist-postgres pg_isready -U postgres -d smartassist`). Then load migrations **in filename order**, then the seed.

**If `psql` is on your `PATH`:**

```bash
export DATABASE_URL="postgres://postgres:postgres@localhost:5432/smartassist"
chmod +x persistence/scripts/*.sh
./persistence/scripts/migrate.sh
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f persistence/seeds/seed_alpha_data.sql
```

**If `psql` is not installed** (Docker-only):

```bash
docker exec -i smartassist-postgres psql -U postgres -d smartassist < persistence/migrations/001_init_extensions_and_core.sql
docker exec -i smartassist-postgres psql -U postgres -d smartassist < persistence/migrations/002_chat_and_escalations.sql
docker exec -i smartassist-postgres psql -U postgres -d smartassist < persistence/migrations/003_knowledge_base_and_hnsw.sql
docker exec -i smartassist-postgres psql -U postgres -d smartassist < persistence/seeds/seed_alpha_data.sql
```

A seeded customer you can use in requests is `cust_88321a`.

### 3. Start the three services

Use `python3` in place of `python` if that is the command on your machine. `npm install` and `pip install` need network the first time.

**Terminal 1 — AI subsystem** (port `8000`):

```bash
cd ai-subsystem
python -m pip install -r requirements.txt
python -m uvicorn main:app --host 127.0.0.1 --port 8000
```

**Terminal 2 — Core services** (port `4000`):

```bash
cd core-services
npm install
export DATABASE_URL="postgres://postgres:postgres@localhost:5432/smartassist"
export AI_SUBSYSTEM_URL="http://127.0.0.1:8000"
export PORT=4000
export HOST=127.0.0.1
npm start
```

**Terminal 3 — Gateway** (port `3000`):

```bash
cd gateway
npm install
export CORE_SERVICES_URL="http://127.0.0.1:4000"
export PORT=3000
npm start
```

Check `http://127.0.0.1:8000/health`, `http://127.0.0.1:4000/health`, and `http://127.0.0.1:3000/api/v1/health`.

### 4. Send a test inquiry

The wired public route is `POST /api/v1/chat/inquiry`. Use `Authorization: Bearer test-token` and a UUID `X-Correlation-ID`.

```bash
curl -s -X POST http://127.0.0.1:3000/api/v1/chat/inquiry \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer test-token" \
  -H "X-Correlation-ID: 11111111-1111-4111-8111-111111111111" \
  -d '{"customerId":"cust_88321a","message":"How do I reset my password?"}'
```

A password-reset question should return a `sess_` session id and `needsHuman: false`. An unknown question should escalate.

Optional: `cd client && npx serve .` serves the static chat page (downloads `serve` via npm the first time). That UI still calls `/api/v1/inquiries` and does not exercise this path until the client is updated.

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
| `gateway` | Always | `npm test -- --coverage` in `gateway/` and uploads `gateway-coverage` |
| `client` | Always | `npm test` in `client/` and uploads `client-coverage` |
| `ai` | Always | `pytest --cov=main` in `ai-subsystem/` (CI also installs `pytest-cov`) and uploads `ai-coverage` |
| `persistence` | Always | `persistence/scripts/verify_persistence.sh`, then `migrate.sh` a second time to prove the migrations are idempotent |
| `core-services` | Always | `npm test` in `core-services/` and uploads `core-services-coverage` |
| `contract` | After the jobs above succeed | Starts Postgres, the AI service, core-services on port `4000`, and the gateway on port `3000`, then runs `pytest tests/contract` |

`npm start` in `core-services/` listens on `PORT` (CI uses `4000`) and reads `DATABASE_URL` plus `AI_SUBSYSTEM_URL` or `AI_SERVICE_URL`. The gateway proxies `/api/v1/chat/inquiry`, `/api/v1/support/escalate`, and camelCase `/api/v1/ai/feedback` to core-services. Each contract failure names the README rule that is still broken (session id format, legacy CRM mapping, low-confidence escalation, idempotency, feedback, stored PII, or RFC 7807 errors). Contract requests use `Authorization: Bearer test-token` unless `CONTRACT_BEARER_TOKEN` is set.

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
