# Core services

Chat coordination, the escalation queue, and legacy customer mapping. This service is not the public API. The gateway owns the HTTP routes.

CI runs the `core-services` and `contract` jobs only after `package.json` is in this folder. Until then those jobs are skipped.

`npm test` must pass. `npm start` must listen on `PORT` (CI uses 4000) and read `DATABASE_URL` and `AI_SUBSYSTEM_URL`.

The contract suite is `tests/contract/test_readme_contract.py`. It calls the gateway, then checks PostgreSQL. A failing test names the rule that still does not work:

- `POST /api/v1/chat/inquiry` returns a session id matching `^sess_[a-f0-9]{7}$`
- A legacy CRM id is stored on `customers.legacy_crm_id` and mapped to `^cust_[a-f0-9]{6}$`
- Confidence below 0.60 writes one `LOW_CONFIDENCE` ticket and sets the session to `ESCALATED`
- Replaying `POST /api/v1/support/escalate` with the same `X-Idempotency-Key` does not insert a second ticket
- Feedback stores `user_rating` 1–5 and leaves `resolution_verified` false when no agent id is present
- The AI result includes confidence, needs-human, and source, and stored text has no raw email or phone number
- `cust_12345` returns an RFC 7807 error instead of a database exception

The contract request uses `Authorization: Bearer test-token` unless `CONTRACT_BEARER_TOKEN` is set.
