# SmartAssist AI — Core Services alpha contribution

This module fills part of the **`core-services/`** role in the team's architecture. It connects the existing Python FastAPI `POST /infer` prototype with Node.js-based chat orchestration and an **in-memory** human-support queue. It is a milestone, not the full platform.

## What's implemented

- Node.js core service using built-in `node:http` (no external npm packages)
- `GET /health` health check
- `POST /internal/chat/inquiry`: validates a question, calls Python `POST /infer`, returns answer or creates an escalation when `needs_human` is true, answer is empty, confidence is below **0.60**, or the AI service is unavailable
- `POST /internal/support/escalate`: creates a manual support ticket; honors optional `X-Idempotency-Key` to prevent duplicate demo tickets
- `GET /internal/support/queue`: shows tickets for local development
- Request validation, bounded JSON bodies, correlation IDs, timeout to Python, RFC 7807-style error responses, and automated tests

**Not implemented:** PostgreSQL/Redis persistence, a real work queue, session state, legacy database adapter, gateway auth, JWT/TLS, role-based access, OpenAPI contract matching, PII anonymization, ONNX, or actual RAG. The existing FastAPI service is a rule-based FAQ demonstration; its confidence numbers are NOT calibrated model probabilities. The 0.60 rule is included to match the target design, not as evidence of AI reliability.

## Run locally (Linux Mint)

Prerequisites: Node.js **20+** and the existing Python AI subsystem.

**Terminal 1 — AI subsystem:** from `ai-subsystem/`

```bash
source .venv/bin/activate
python -m uvicorn main:app --host 127.0.0.1 --port 8000
```

**Terminal 2 — Core services:** from `core-services/`

```bash
node --version
npm test
npm start
```

Open a third terminal and run:

```bash
curl -s http://127.0.0.1:3001/health
curl -s -X POST http://127.0.0.1:3001/internal/chat/inquiry \
  -H 'Content-Type: application/json' \
  -H 'X-Correlation-ID: classroom-demo-1' \
  -d '{"question":"How do I reset my password?"}'
curl -s -X POST http://127.0.0.1:3001/internal/chat/inquiry \
  -H 'Content-Type: application/json' \
  -d '{"question":"Why was I charged twice?"}'
curl -s http://127.0.0.1:3001/internal/support/queue
```

You should receive `status: answered` for the demonstration password question, `status: escalated` for unknown questions, and a queue entry for the latter. If the Python service is stopped, the core service returns an escalation with reason `ai_unavailable`.

### Configuration

- `AI_SERVICE_URL` (default `http://127.0.0.1:8000`)
- `PORT` (default `3001`)
- `HOST` (default `127.0.0.1`)

This server has **no authentication**. Keep it bound to local loopback for classroom demos. Do **not** expose it to a public network or use real customer/PII data. Queue records are process-local and disappear on restart. For Docker, internal networking and security design must be agreed with the team before changing `HOST`.

## Proposed interface for Clarence's gateway

These are **internal**, provisional routes (NOT the public `/api/v1/*` routes listed in the repository's architecture README). Clarence should confirm how the Node.js gateway maps its documented endpoints to the core module.

Example core request:

```json
{"question":"How do I reset my password?"}
```

Example core response:

```json
{
  "status":"answered",
  "answer":"Demo answer: ...",
  "confidence":1.0,
  "source":"demo_faq",
  "needs_human":false,
  "escalation_id":null,
  "correlation_id":"classroom-demo-1"
}
```

Clarence and Nathan should review authentication, PII handling, the request schema, ticket persistence, and idempotency behavior before any shared integration or deployment. **Do not overwrite their gateway or persistence files.**

## Recommended next PRs

1. Confirm OpenAPI mapping with the gateway owner.
2. Coordinate queue storage interfaces with persistence owner; replace in-memory tickets with DB-backed records.
3. Add integration tests from gateway to core-services to Python FastAPI.
4. Add authenticated agent-side queue access and end-to-end CI after team review.

Suggested PR description: "Introduce alpha core chat orchestration, FastAPI `/infer` integration, local escalation queue, error handling, and Node.js tests. This is a nonproduction scaffold; persistence and gateway contracts are not implemented."
