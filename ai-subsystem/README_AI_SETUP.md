# SmartAssist AI Subsystem — First Milestone

This is a **working FastAPI prototype** for the team's Python service. It provides an HTTP interface, simple demonstration FAQ logic, escalation for unknown questions, and automated tests.

**Important limitations:** This version does **not** use ONNX Runtime, embeddings, retrieval-augmented generation, a language model, or the real customer support knowledge base. The demo FAQ answer is a placeholder, **not verified company policy**. The `confidence` value is currently `1.0` for one demo rule match and `0.0` otherwise. It is **not** a calibrated probability or reliable AI confidence score. Do not use these values for real customer decisions.

## Run locally

You need Python 3.10 or newer. Open a terminal in the `ai-subsystem` folder and run:

```bash
python -m pip install -r requirements.txt
python -m uvicorn main:app --reload
```

If your computer uses `python3` instead of `python`, substitute `python3` in the commands.

Open http://127.0.0.1:8000/docs in your browser. Choose **POST /infer**, click **Try it out**, enter the JSON body, and click **Execute**.

Example request:

```json
{"question": "How do I reset my password?"}
```

Example response:

```json
{
  "answer": "Demo answer: Use the password-reset option on the sign-in page. Check your organization's official support instructions.",
  "confidence": 1.0,
  "needs_human": false,
  "source": "demo_faq"
}
```

Try another question, such as `Why was I charged twice?`; that should return `needs_human: true`.

## Run automated tests

From the `ai-subsystem` folder:

```bash
python -m pytest -q
```

These tests check the health endpoint, demo FAQ, unknown-question escalation, and invalid requests.

## Proposed interface (needs team agreement)

- `GET /health` returns `{"status":"ok"}`.
- `POST /infer` accepts `{"question":"..."}` and returns `{ "answer": string-or-null, "confidence": number, "needs_human": boolean, "source": string-or-null }`.

Before connecting this to Node.js, compare with `gateway/` OpenAPI specification and agree on the exact endpoint, field names, HTTP status codes, authentication requirements, and who owns human escalation.

## Next milestones

1. Align the response contract with the Node.js gateway.
2. Introduce a real knowledge-base data source and retrieval.
3. Add ONNX Runtime inference and measure model behavior.
4. Replace mock confidence with a well-defined, tested scoring method.
5. Wire Python tests into the team's CI workflow and add integration tests.

Never commit credentials, real customer questions, or secret keys to the repository.
