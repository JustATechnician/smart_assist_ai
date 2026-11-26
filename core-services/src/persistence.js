/**
 * Optional PostgreSQL adapter used when DATABASE_URL is set.
 * Unit tests keep using the in-memory createCoreService path.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import pg from 'pg';
import { ValidationError } from './service.js';

export class ProblemError extends Error {
  constructor(status, detail) {
    super(detail);
    this.name = 'ProblemError';
    this.status = status;
  }
}

const CUSTOMER_ID = /^cust_[a-f0-9]{6}$/;
const SESSION_ID = /^sess_[a-f0-9]{7}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function hexId(prefix, hexLen) {
  const bytes = Math.ceil(hexLen / 2);
  return prefix + randomBytes(bytes).toString('hex').slice(0, hexLen);
}

function asUuid(value) {
  if (typeof value === 'string' && UUID.test(value)) return value;
  return randomUUID();
}

function redact(text) {
  return String(text)
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[email]')
    .replace(/\b\d{3}[-.\s]?\d{3}[-.\s]?\d{4}\b/g, '[phone]');
}

export function createPersistence({ service, pool } = {}) {
  if (!service) throw new TypeError('createPersistence requires a core service instance');
  const db = pool || new pg.Pool({ connectionString: process.env.DATABASE_URL });
  let ticketSeq = Number.parseInt(String(Date.now()).slice(-6), 10) || 100000;
  let feedbackSeq = ticketSeq;

  function nextTicketId() {
    ticketSeq += 1;
    return `tkt_support_${ticketSeq}`;
  }

  function nextFeedbackId() {
    feedbackSeq += 1;
    return `pat_rec_${feedbackSeq}`;
  }

  async function resolveCustomer(customerId) {
    if (typeof customerId !== 'string' || !customerId.trim()) {
      throw new ValidationError('customerId is required');
    }
    const raw = customerId.trim();
    if (raw.startsWith('cust_') && !CUSTOMER_ID.test(raw)) {
      throw new ProblemError(400, 'customerId is not a legal customer id or legacy CRM id');
    }
    if (CUSTOMER_ID.test(raw)) {
      const found = await db.query('SELECT customer_id FROM customers WHERE customer_id = $1', [raw]);
      if (!found.rowCount) {
        throw new ProblemError(404, 'Unknown customerId');
      }
      return raw;
    }
    const existing = await db.query(
      'SELECT customer_id FROM customers WHERE legacy_crm_id = $1',
      [raw]
    );
    if (existing.rowCount) return existing.rows[0].customer_id;
    const canonical = hexId('cust_', 6);
    await db.query(
      `INSERT INTO customers (customer_id, legacy_crm_id, account_tier)
       VALUES ($1, $2, 'STANDARD')`,
      [canonical, raw]
    );
    return canonical;
  }

  async function handleInquiry({ customerId, message, question, correlationId }) {
    const canonicalCustomer = await resolveCustomer(customerId);
    const text = redact(message || question || '');
    const sessionId = hexId('sess_', 7);
    if (!SESSION_ID.test(sessionId)) {
      throw new ProblemError(500, 'Failed to allocate a session id');
    }
    const corr = asUuid(correlationId);
    await db.query(
      `INSERT INTO chat_sessions (session_id, customer_id, status)
       VALUES ($1, $2, 'ACTIVE')`,
      [sessionId, canonicalCustomer]
    );

    const result = await service.chatInquiry({ question: text, correlationId: corr });
    const escalated = result.status === 'escalated' || result.needs_human === true;
    const customerRow = await db.query(
      `INSERT INTO chat_interactions (
         session_id, correlation_id, sender_type, sanitized_message,
         confidence_score, requires_escalation, response_source
       ) VALUES ($1, $2, 'CUSTOMER', $3, NULL, $4, NULL)
       RETURNING interaction_id`,
      [sessionId, corr, text.slice(0, 2000) || '[empty]', escalated]
    );
    const aiText = (result.answer && String(result.answer).trim())
      || 'Escalated to a human support agent.';
    await db.query(
      `INSERT INTO chat_interactions (
         session_id, correlation_id, sender_type, sanitized_message,
         confidence_score, requires_escalation, response_source
       ) VALUES ($1, $2, 'AI_BOT', $3, $4, $5, $6)`,
      [
        sessionId,
        corr,
        aiText.slice(0, 2000),
        result.confidence == null ? null : result.confidence,
        escalated,
        result.source ?? null,
      ]
    );

    let ticketId = null;
    if (escalated) {
      const trigger = result.reason === 'ai_unavailable' ? 'AI_SERVICE_TIMEOUT' : 'LOW_CONFIDENCE';
      ticketId = nextTicketId();
      await db.query(
        `INSERT INTO escalation_tickets (
           ticket_id, idempotency_key, session_id, customer_id,
           escalation_trigger, escalation_reason, chat_transcript_summary, escalation_status
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'QUEUED')`,
        [
          ticketId,
          `auto:${sessionId}`,
          sessionId,
          canonicalCustomer,
          trigger,
          result.reason || trigger,
          text.slice(0, 2000),
        ]
      );
      await db.query(
        `UPDATE chat_sessions SET status = 'ESCALATED', updated_at = NOW()
         WHERE session_id = $1`,
        [sessionId]
      );
    }

    return {
      sessionId,
      inquiryId: sessionId,
      session_id: sessionId,
      inquiry_id: sessionId,
      responseId: customerRow.rows[0].interaction_id,
      reply: result.answer,
      answer: result.answer,
      confidence: result.confidence,
      needsHuman: Boolean(result.needs_human),
      needs_human: Boolean(result.needs_human),
      source: result.source ?? null,
      status: result.status,
      ticketId,
      correlation_id: corr,
    };
  }

  async function handleEscalate({ inquiryId, reason, idempotencyKey, correlationId }) {
    if (!inquiryId || !SESSION_ID.test(inquiryId)) {
      throw new ValidationError('inquiryId must be a session id');
    }
    const key = typeof idempotencyKey === 'string' && idempotencyKey.trim()
      ? idempotencyKey.trim()
      : `user:${inquiryId}:${asUuid(correlationId)}`;
    const replay = await db.query(
      'SELECT ticket_id FROM escalation_tickets WHERE idempotency_key = $1',
      [key]
    );
    if (replay.rowCount) {
      service.manualEscalate({ reason: reason || 'user_requested', correlationId, idempotencyKey: key });
      return {
        status: 'escalated',
        needs_human: true,
        ticketId: replay.rows[0].ticket_id,
        ticket_id: replay.rows[0].ticket_id,
        inquiryId,
        sessionId: inquiryId,
      };
    }
    const session = await db.query(
      'SELECT session_id, customer_id FROM chat_sessions WHERE session_id = $1',
      [inquiryId]
    );
    if (!session.rowCount) throw new ProblemError(404, 'Unknown inquiryId');
    service.manualEscalate({ reason: reason || 'user_requested', correlationId, idempotencyKey: key });
    const ticketId = nextTicketId();
    try {
      await db.query(
        `INSERT INTO escalation_tickets (
           ticket_id, idempotency_key, session_id, customer_id,
           escalation_trigger, escalation_reason, chat_transcript_summary, escalation_status
         ) VALUES ($1, $2, $3, $4, 'USER_REQUESTED', $5, $6, 'QUEUED')`,
        [
          ticketId,
          key,
          session.rows[0].session_id,
          session.rows[0].customer_id,
          reason || 'USER_REQUESTED',
          reason || 'User requested a human agent',
        ]
      );
    } catch (error) {
      if (error.code === '23505') {
        const again = await db.query(
          'SELECT ticket_id FROM escalation_tickets WHERE idempotency_key = $1',
          [key]
        );
        return {
          status: 'escalated',
          needs_human: true,
          ticketId: again.rows[0].ticket_id,
          ticket_id: again.rows[0].ticket_id,
          inquiryId,
          sessionId: inquiryId,
        };
      }
      throw error;
    }
    await db.query(
      `UPDATE chat_sessions SET status = 'ESCALATED', updated_at = NOW()
       WHERE session_id = $1`,
      [inquiryId]
    );
    return {
      status: 'escalated',
      needs_human: true,
      ticketId,
      ticket_id: ticketId,
      inquiryId,
      sessionId: inquiryId,
    };
  }

  async function handleFeedback({ inquiryId, responseId, rating }) {
    if (!inquiryId || !SESSION_ID.test(inquiryId)) {
      throw new ValidationError('inquiryId must be a session id');
    }
    if (typeof rating !== 'number' || rating < 1 || rating > 5) {
      throw new ValidationError('rating must be a number from 1 to 5');
    }
    let interactionId = responseId;
    if (!interactionId || !UUID.test(String(interactionId))) {
      const row = await db.query(
        `SELECT interaction_id FROM chat_interactions
         WHERE session_id = $1
         ORDER BY created_at DESC
         LIMIT 1`,
        [inquiryId]
      );
      if (!row.rowCount) throw new ProblemError(404, 'No interactions for this session');
      interactionId = row.rows[0].interaction_id;
    }
    await db.query(
      `INSERT INTO ai_feedback_logs (
         pattern_logged_id, session_id, interaction_id, user_rating, resolution_verified
       ) VALUES ($1, $2, $3, $4, FALSE)`,
      [nextFeedbackId(), inquiryId, interactionId, rating]
    );
    return { status: 'feedback_recorded', inquiryId, rating };
  }

  return { handleInquiry, handleEscalate, handleFeedback, pool: db };
}
