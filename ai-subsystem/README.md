# AI subsystem (`ai-subsystem/`)

Python FastAPI service that answers a customer question or flags it for a human. The public API stays on the gateway. This service exposes `GET /health` and `POST /infer`.

**Current limitations:** This version does **not** use ONNX Runtime, embeddings, retrieval-augmented generation, or the PostgreSQL knowledge base. One demonstration FAQ rule returns `confidence: 1.0` and `source: "demo_faq"`. Anything else returns `confidence: 0.0` and `needs_human: true`. Those scores are not calibrated model probabilities. Do not use them for real customer decisions.

## Run locally

Python 3.10 or newer:

```bash
python -m pip install -r requirements.txt
python -m uvicorn main:app --reload
```

Use `python3` if that is the command on your machine. Open http://127.0.0.1:8000/docs, choose **POST /infer**, and send:

```json
{"question": "How do I reset my password?"}
```

Expected response:

```json
{
  "answer": "Demo answer: Use the password-reset option on the sign-in page. Check your organization's official support instructions.",
  "confidence": 1.0,
  "needs_human": false,
  "source": "demo_faq"
}
```

`Why was I charged twice?` should return `needs_human: true`.

## Tests

```bash
python -m pytest -q
```

CI runs the same suite with coverage (`pytest --cov=main`) in the `ai` job.

## Interface used by core-services

- `GET /health` returns `{"status":"ok"}`.
- `POST /infer` accepts `{"question":"..."}` and returns `{ "answer": string-or-null, "confidence": number, "needs_human": boolean, "source": string-or-null }`.

Never commit credentials, real customer questions, or secret keys.
