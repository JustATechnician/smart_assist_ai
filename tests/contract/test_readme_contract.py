"""README integration contract.

CI runs this suite after the unit and persistence jobs succeed. Each failure
names the rule that is still broken. The gateway on GATEWAY_URL is the only
public API (it proxies to core-services). PostgreSQL is reached with psql
and DATABASE_URL.

Requests send Authorization: Bearer <CONTRACT_BEARER_TOKEN> (default
``test-token``) and a UUID X-Correlation-ID. Change CONTRACT_BEARER_TOKEN if 
the gateway issues a different development token.
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import uuid
import urllib.error
import urllib.request

import pytest

SESSION_ID = re.compile(r"^sess_[a-f0-9]{7}$")
CUSTOMER_ID = re.compile(r"^cust_[a-f0-9]{6}$")
TICKET_ID = re.compile(r"^tkt_support_[0-9]{4,}$")
SAFE_SQL_ID = re.compile(r"[A-Za-z0-9_-]+")

GATEWAY_URL = os.environ.get("GATEWAY_URL", "http://127.0.0.1:3000").rstrip("/")
DATABASE_URL = os.environ.get(
    "DATABASE_URL", "postgres://postgres:postgres@localhost:5432/smartassist"
)
BEARER = os.environ.get("CONTRACT_BEARER_TOKEN", "test-token")

SEEDED_CUSTOMER = "cust_88321a"
PII_EMAIL = "ada@example.com"
PII_PHONE = "415-555-0199"


def _sql_literal(value: str) -> str:
    if not isinstance(value, str) or not SAFE_SQL_ID.fullmatch(value):
        pytest.fail(f"Refusing to query with unexpected id {value!r}")
    return "'" + value + "'"


def psql(query: str) -> list[str]:
    result = subprocess.run(
        ["psql", DATABASE_URL, "-v", "ON_ERROR_STOP=1", "-tA", "-c", query],
        check=False,
        capture_output=True,
        text=True,
    )
    if result.returncode != 0:
        pytest.fail(
            "Database query failed.\n"
            f"SQL: {query}\n"
            f"stderr: {result.stderr.strip()}"
        )
    return [line for line in result.stdout.splitlines() if line.strip()]


def post(path: str, body: dict, extra_headers: dict | None = None):
    headers = {
        "Content-Type": "application/json",
        "Accept": "application/problem+json, application/json",
        "Authorization": f"Bearer {BEARER}",
        "X-Correlation-ID": str(uuid.uuid4()),
    }
    if extra_headers:
        headers.update(extra_headers)
    request = urllib.request.Request(
        GATEWAY_URL + path,
        data=json.dumps(body).encode(),
        headers=headers,
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=15) as response:
            raw = response.read().decode()
            status = response.status
            response_headers = dict(response.headers)
    except urllib.error.HTTPError as error:
        raw = error.read().decode()
        status = error.code
        response_headers = dict(error.headers)
    except urllib.error.URLError as error:
        pytest.fail(
            f"Gateway is not reachable at {GATEWAY_URL}{path}. "
            "Start the gateway on port 3000. "
            f"Reason: {error.reason}"
        )
    try:
        payload = json.loads(raw) if raw else None
    except json.JSONDecodeError:
        payload = None
    return status, response_headers, payload, raw, headers["X-Correlation-ID"]


def session_id_from(payload) -> str:
    if not isinstance(payload, dict):
        pytest.fail(
            "POST /api/v1/chat/inquiry must return JSON with the database "
            f"session id matching {SESSION_ID.pattern}. Body was: {payload!r}"
        )
    for key in ("sessionId", "inquiryId", "session_id", "inquiry_id"):
        value = payload.get(key)
        if isinstance(value, str) and SESSION_ID.fullmatch(value):
            return value
    pytest.fail(
        "POST /api/v1/chat/inquiry must return the database session id "
        f"in sessionId or inquiryId, matching {SESSION_ID.pattern}. "
        "Do not return inq_<timestamp>. "
        f"Body was: {payload}"
    )


def ai_fields(payload) -> tuple:
    if not isinstance(payload, dict):
        pytest.fail(
            "POST /api/v1/chat/inquiry must return JSON including confidence, "
            f"needsHuman (or needs_human), and source. Body was: {payload!r}"
        )
    missing = []
    if "confidence" not in payload:
        missing.append("confidence")
    if "needsHuman" not in payload and "needs_human" not in payload:
        missing.append("needsHuman or needs_human")
    if "source" not in payload:
        missing.append("source")
    if missing:
        pytest.fail(
            "POST /api/v1/chat/inquiry is missing "
            + ", ".join(missing)
            + f". Body was: {payload}"
        )
    needs = payload["needsHuman"] if "needsHuman" in payload else payload["needs_human"]
    return payload["confidence"], needs, payload["source"]


def open_session(customer_id: str, message: str):
    status, _, payload, raw, correlation_id = post(
        "/api/v1/chat/inquiry",
        {"customerId": customer_id, "message": message},
    )
    if status == 401:
        pytest.fail(
            "POST /api/v1/chat/inquiry rejected the development token. "
            f"Accept Authorization: Bearer {BEARER}, or set CONTRACT_BEARER_TOKEN "
            "to a token this gateway issues. "
            f"Body was: {raw}"
        )
    if status == 404:
        pytest.fail(
            "POST /api/v1/chat/inquiry is not on the gateway. "
            "Add that route and delegate session, persistence, and escalation "
            "to core-services. "
            f"Body was: {raw}"
        )
    if status >= 400:
        pytest.fail(
            "POST /api/v1/chat/inquiry failed for "
            f"customerId={customer_id!r}. Status {status}. Body was: {raw}"
        )
    return session_id_from(payload), payload, correlation_id


def test_chat_inquiry_returns_canonical_session_id():
    session_id, payload, _ = open_session(
        SEEDED_CUSTOMER, "How do I reset my account password?"
    )
    assert SESSION_ID.fullmatch(session_id)
    confidence, needs_human, _source = ai_fields(payload)
    assert isinstance(needs_human, bool)
    assert isinstance(confidence, (int, float))


def test_legacy_crm_id_is_mapped_to_canonical_customer_id():
    legacy_id = "CRM-" + uuid.uuid4().hex[:12]
    status, _, payload, raw, _ = post(
        "/api/v1/chat/inquiry",
        {"customerId": legacy_id, "message": "How do I reset my account password?"},
    )
    if status >= 400:
        pytest.fail(
            f"Map legacy CRM id {legacy_id} through customers.legacy_crm_id "
            f"to a new customer id matching {CUSTOMER_ID.pattern}. "
            "Do not reject a CRM id as an invalid customer id. "
            f"Status {status}. Body was: {raw}"
        )
    session_id_from(payload)
    rows = psql(
        "SELECT customer_id FROM customers "
        f"WHERE legacy_crm_id = {_sql_literal(legacy_id)};"
    )
    if len(rows) != 1 or not CUSTOMER_ID.fullmatch(rows[0]):
        pytest.fail(
            f"customers.legacy_crm_id should store {legacy_id} and customer_id "
            f"should match {CUSTOMER_ID.pattern}. Query returned {rows}."
        )


def test_low_confidence_writes_one_escalation_and_marks_session_escalated():
    message = "What is the melting point of unobtainium in this contract test?"
    session_id, payload, _ = open_session(SEEDED_CUSTOMER, message)
    confidence, needs_human, _source = ai_fields(payload)
    if not (float(confidence) < 0.60 or needs_human is True):
        pytest.fail(
            "This question is not in the seeded knowledge base. "
            "Return confidence below 0.60 and needsHuman true, then escalate. "
            f"Body was: {payload}"
        )

    tickets = psql(
        "SELECT ticket_id FROM escalation_tickets "
        f"WHERE session_id = {_sql_literal(session_id)} "
        "AND escalation_trigger = 'LOW_CONFIDENCE';"
    )
    if len(tickets) != 1 or not TICKET_ID.fullmatch(tickets[0]):
        pytest.fail(
            "A confidence below 0.60 must write exactly one escalation_tickets "
            "row with escalation_trigger LOW_CONFIDENCE and a ticket_id matching "
            f"{TICKET_ID.pattern}. Found {tickets} for session {session_id}."
        )
    statuses = psql(
        "SELECT status FROM chat_sessions "
        f"WHERE session_id = {_sql_literal(session_id)};"
    )
    if statuses != ["ESCALATED"]:
        pytest.fail(
            f"Session {session_id} should be ESCALATED after a low-confidence "
            f"answer. Status query returned {statuses}."
        )


def test_escalate_idempotency_key_does_not_create_a_second_ticket():
    session_id, _, _ = open_session(
        SEEDED_CUSTOMER, "How do I reset my account password?"
    )
    idempotency_key = "contract-" + uuid.uuid4().hex
    body = {"inquiryId": session_id, "reason": "Customer asked for a person"}
    first_status, _, first_payload, first_raw, _ = post(
        "/api/v1/support/escalate",
        body,
        {"X-Idempotency-Key": idempotency_key},
    )
    if first_status == 404:
        pytest.fail(
            "POST /api/v1/support/escalate is not on the gateway. "
            "Accept X-Idempotency-Key and write escalation_trigger "
            "USER_REQUESTED. "
            f"Body was: {first_raw}"
        )
    if first_status >= 400:
        pytest.fail(
            "POST /api/v1/support/escalate failed. Send inquiryId set to the "
            "session id and honor X-Idempotency-Key. "
            f"Status {first_status}. Body was: {first_raw}"
        )

    second_status, _, second_payload, second_raw, _ = post(
        "/api/v1/support/escalate",
        body,
        {"X-Idempotency-Key": idempotency_key},
    )
    if second_status >= 400:
        pytest.fail(
            "Replaying POST /api/v1/support/escalate with the same "
            "X-Idempotency-Key must return the original ticket, not an error. "
            f"Status {second_status}. Body was: {second_raw}"
        )

    rows = psql(
        "SELECT ticket_id, escalation_trigger FROM escalation_tickets "
        f"WHERE idempotency_key = {_sql_literal(idempotency_key)};"
    )
    if len(rows) != 1:
        pytest.fail(
            "The same X-Idempotency-Key must insert one escalation_tickets row. "
            f"Found {rows}."
        )
    ticket_id, trigger = rows[0].split("|", 1)
    if not TICKET_ID.fullmatch(ticket_id) or trigger != "USER_REQUESTED":
        pytest.fail(
            "The user-requested ticket must use escalation_trigger "
            f"USER_REQUESTED and ticket_id matching {TICKET_ID.pattern}. "
            f"Stored {ticket_id!r} / {trigger!r}."
        )
    for payload in (first_payload, second_payload):
        if isinstance(payload, dict):
            returned = payload.get("ticketId", payload.get("ticket_id"))
            if returned is not None and returned != ticket_id:
                pytest.fail(
                    "Both escalate responses must return the original ticket id "
                    f"{ticket_id}. One response returned {returned}."
                )


def test_feedback_stores_rating_and_leaves_verification_false():
    session_id, payload, _ = open_session(
        SEEDED_CUSTOMER, "How do I reset my account password?"
    )
    response_id = None
    if isinstance(payload, dict):
        response_id = payload.get("responseId", payload.get("response_id"))
    status, _, _, raw, _ = post(
        "/api/v1/ai/feedback",
        {"inquiryId": session_id, "responseId": response_id, "rating": 4},
    )
    if status == 404:
        pytest.fail(
            "POST /api/v1/ai/feedback is not on the gateway. "
            f"Body was: {raw}"
        )
    if status >= 400:
        pytest.fail(
            "POST /api/v1/ai/feedback should store rating 4 for this session. "
            f"Status {status}. Body was: {raw}"
        )
    rows = psql(
        "SELECT user_rating::text, resolution_verified::text, "
        "verified_by_agent_id::text "
        "FROM ai_feedback_logs "
        f"WHERE session_id = {_sql_literal(session_id)};"
    )
    if len(rows) != 1:
        pytest.fail(
            "Store one ai_feedback_logs row for the session, with user_rating "
            "between 1 and 5. "
            f"Query returned {rows}."
        )
    rating, verified, agent_id = (rows[0].split("|") + ["", ""])[:3]
    if rating != "4" or verified != "false" or agent_id not in ("",):
        pytest.fail(
            "Customer feedback must store user_rating 4 and leave "
            "resolution_verified false unless verified_by_agent_id is set. "
            f"Stored rating={rating}, resolution_verified={verified}, "
            f"verified_by_agent_id={agent_id!r}."
        )


def test_ai_result_fields_and_stored_message_has_no_pii():
    message = (
        f"Email {PII_EMAIL} or call {PII_PHONE} about resetting my password."
    )
    _session_id, payload, correlation_id = open_session(SEEDED_CUSTOMER, message)
    ai_fields(payload)
    rows = psql(
        "SELECT sanitized_message FROM chat_interactions "
        f"WHERE correlation_id = {_sql_literal(correlation_id)}::uuid;"
    )
    if not rows:
        pytest.fail(
            "No chat_interactions row stored X-Correlation-ID "
            f"{correlation_id}. Persist the customer message in "
            "sanitized_message after the gateway removes PII, and copy that "
            "header into correlation_id."
        )
    leaked = [
        text
        for text in rows
        if PII_EMAIL in text or PII_PHONE in text
    ]
    if leaked:
        pytest.fail(
            "sanitized_message still contains an email or phone number. "
            "Strip both in the gateway before insert. "
            f"Stored: {leaked}"
        )


def test_invalid_customer_id_returns_rfc7807():
    status, headers, payload, raw, _ = post(
        "/api/v1/chat/inquiry",
        {"customerId": "cust_12345", "message": "How do I reset my account password?"},
    )
    content_type = headers.get("Content-Type", headers.get("content-type", ""))
    problem_fields = isinstance(payload, dict) and {"type", "title", "status"} <= set(payload)
    if status >= 500 or "check constraint" in raw.lower() or "sqlstate" in raw.lower():
        pytest.fail(
            "cust_12345 fails the customer_id check "
            f"({CUSTOMER_ID.pattern}). Return an RFC 7807 error instead of an "
            f"unhandled database exception. Status {status}. Body was: {raw}"
        )
    if not (400 <= status < 500 and "application/problem+json" in content_type and problem_fields):
        pytest.fail(
            "cust_12345 is not a legal customer_id and is not a legacy CRM id. "
            "Reject it with HTTP 4xx, Content-Type application/problem+json, "
            "and a body that includes type, title, and status. "
            f"Status {status}. Content-Type {content_type!r}. Body was: {raw}"
        )
