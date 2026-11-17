# API Gateway (`gateway/`)

The API Gateway acts as the central entry point and routing layer between the client application and Gabe's Python FastAPI AI inference subsystem (`ai-subsystem/`).

## How It Works (Architecture & Integration Flow)
1. **Client Request Validation:** Incoming HTTP requests arrive at the Node.js/Express gateway (`http://localhost:3000/api/v1`) and are validated against the schemas defined in `openapi.yaml`.
2. **AI Subsystem Routing:** Validated customer prompts (`POST /api/v1/ai/response`) are mapped to Gabe's expected payload (`question`) and forwarded via HTTP JSON POST to the Python FastAPI service (`AI_SUBSYSTEM_URL`, defaulting to `http://localhost:8000/infer`).
3. **Response Standardization:** The gateway receives Gabe's subsystem output (`answer`, `confidence`, `needs_human`, `source`) and proxies it back to the client.

## Endpoints (`openapi.yaml`)
- **`GET /api/v1/health`** — Gateway service health check.
- **`POST /api/v1/inquiries`** — Validates and logs incoming customer support queries.
- **`POST /api/v1/ai/response`** — Forwards customer prompts to the Python FastAPI subsystem and returns the structured AI answer.
- **`POST /api/v1/ai/feedback`** — Captures user satisfaction ratings (`1–5`) for response tracking.

### Integration Contract with `ai-subsystem` (JSON Payload)
**Gateway -> FastAPI Request (`POST /infer`):**
```json
{
  "question": "How do I reset my account password?"
}
