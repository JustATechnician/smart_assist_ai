# Core services (`core-services/`)

Chat coordination, the escalation queue, and legacy customer mapping. This service is **not** the public API. The gateway owns `/api/v1/*` and proxies here.

## What it does

- `GET /health` (and `GET /`) health check
- `POST /internal/chat/inquiry`: validates a question, calls Python `POST /infer`, returns an answer or escalates when `needs_human` is true, the answer is empty, confidence is below **0.60**, or the AI service is unavailable
- `POST /internal/support/escalate`: creates a user-requested ticket; honors `X-Idempotency-Key`
- `POST /internal/ai/feedback`: stores a 1–5 rating when `DATABASE_URL` is set
- `GET /internal/support/queue`: in-memory tickets for local development
- RFC 7807-style errors, correlation IDs, bounded JSON bodies, and Node.js tests

When `DATABASE_URL` is set, inquiry, escalate, and feedback calls that include a customer or session id are written to PostgreSQL using the persistence schema (`cust_`, `sess_`, `tkt_support_`, `pat_rec_`). Unit tests still use the in-memory queue and do not need a database.

## Run locally

Node.js 20+ and the AI subsystem on port 8000.

```bash
npm install
npm test
npm start
```

Default listen address is `http://127.0.0.1:3001`. CI uses `PORT=4000`.

```bash
curl -s http://127.0.0.1:3001/health
curl -s -X POST http://127.0.0.1:3001/internal/chat/inquiry \
  -H 'Content-Type: application/json' \
  -H 'X-Correlation-ID: 11111111-1111-4111-8111-111111111111' \
  -d '{"question":"How do I reset my password?"}'
```

Without `customerId`, the in-memory path runs (unit tests). With `customerId` and `DATABASE_URL`, a `sess_` session is stored.

### Configuration

- `AI_SERVICE_URL` or `AI_SUBSYSTEM_URL` (default `http://127.0.0.1:8000`)
- `PORT` (default `3001`; CI uses `4000`)
- `HOST` (default `127.0.0.1`)
- `DATABASE_URL` (optional; required in the contract job)

Keep the process on loopback unless Compose networking is agreed. Do not expose it as a public API.

## Contract checks (via the gateway)

`tests/contract/test_readme_contract.py` calls the gateway, then PostgreSQL:

- `POST /api/v1/chat/inquiry` returns a session id matching `^sess_[a-f0-9]{7}$`
- A legacy CRM id is stored on `customers.legacy_crm_id` and mapped to `^cust_[a-f0-9]{6}$`
- Confidence below 0.60 writes one `LOW_CONFIDENCE` ticket and sets the session to `ESCALATED`
- Replaying `POST /api/v1/support/escalate` with the same `X-Idempotency-Key` does not insert a second ticket
- Feedback stores `user_rating` 1–5 and leaves `resolution_verified` false when no agent id is present
- Stored text has no raw email or phone number
- `cust_12345` returns an RFC 7807 error

Contract requests use `Authorization: Bearer test-token` unless `CONTRACT_BEARER_TOKEN` is set.
