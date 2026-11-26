/**
 * SmartAssist Core Services — alpha prototype.
 * This is an INTERNAL demo module, not an authenticated public API.
 * The queue is in memory and disappears when the process restarts.
 */
import { randomUUID } from 'node:crypto';

export const CONFIDENCE_THRESHOLD = 0.60;

export class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ValidationError';
  }
}

export function validateQuestion(value) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new ValidationError('question must be a nonempty string');
  }
  const question = value.trim();
  if (question.length > 2000) {
    throw new ValidationError('question must be 2000 characters or fewer');
  }
  return question;
}

/** Create one stateful, in-memory instance for demos and unit tests. */
export function createCoreService({ infer, createId = randomUUID } = {}) {
  if (typeof infer !== 'function') {
    throw new TypeError('createCoreService requires an infer(question) function');
  }

  const tickets = [];
  const idempotency = new Map();

  function enqueue(reason, correlationId, idempotencyKey = null) {
    if (idempotencyKey && idempotency.has(idempotencyKey)) {
      return idempotency.get(idempotencyKey);
    }
    const ticket = {
      id: `esc_${createId()}`,
      reason,
      correlation_id: correlationId,
      status: 'open',
      created_at: new Date().toISOString(),
    };
    // Deliberately never store raw customer questions or answers in demo tickets.
    tickets.push(ticket);
    if (idempotencyKey) idempotency.set(idempotencyKey, ticket);
    return ticket;
  }

  async function chatInquiry({ question, correlationId = createId() }) {
    const sanitized = validateQuestion(question);
    let result;
    try {
      result = await infer(sanitized);
      if (
        !result || typeof result !== 'object' ||
        typeof result.needs_human !== 'boolean' ||
        typeof result.confidence !== 'number' ||
        !Number.isFinite(result.confidence) ||
        result.confidence < 0 || result.confidence > 1 ||
        (result.answer !== null && typeof result.answer !== 'string') ||
        (result.source !== null && typeof result.source !== 'string')
      ) {
        throw new Error('AI response does not match the agreed prototype contract');
      }
    } catch {
      // Availability fallback: a human ticket is safer than making up an answer.
      const ticket = enqueue('ai_unavailable', correlationId);
      return {
        status: 'escalated', answer: null, confidence: null,
        source: null, needs_human: true, reason: 'ai_unavailable',
        escalation_id: ticket.id, correlation_id: correlationId,
      };
    }

    if (
      result.needs_human || result.confidence < CONFIDENCE_THRESHOLD ||
      !result.answer?.trim()
    ) {
      const ticket = enqueue('low_confidence_or_no_answer', correlationId);
      return {
        status: 'escalated', answer: null, confidence: result.confidence,
        source: result.source ?? null, needs_human: true,
        reason: 'low_confidence_or_no_answer',
        escalation_id: ticket.id, correlation_id: correlationId,
      };
    }

    return {
      status: 'answered', answer: result.answer, confidence: result.confidence,
      source: result.source ?? null, needs_human: false,
      escalation_id: null, correlation_id: correlationId,
    };
  }

  function manualEscalate({ reason, correlationId = createId(), idempotencyKey } = {}) {
    if (typeof reason !== 'string' || !reason.trim() || reason.length > 150) {
      throw new ValidationError('reason must be 1 to 150 characters');
    }
    if (idempotencyKey != null &&
        (typeof idempotencyKey !== 'string' || idempotencyKey.length > 128 || !idempotencyKey.trim())) {
      throw new ValidationError('X-Idempotency-Key must be 1 to 128 characters');
    }
    const ticket = enqueue(reason.trim(), correlationId, idempotencyKey || null);
    return {
      status: 'escalated', needs_human: true, escalation_id: ticket.id,
      correlation_id: ticket.correlation_id,
    };
  }

  function getQueue() {
    return { count: tickets.length, tickets: tickets.map((ticket) => ({ ...ticket })) };
  }

  return { chatInquiry, manualEscalate, getQueue };
}

/**
 * Calls the already-built FastAPI POST /infer endpoint.
 * Timeout and URL can be configured without changing application code.
 */
export function createHttpInference({
  url = process.env.AI_SERVICE_URL || process.env.AI_SUBSYSTEM_URL || 'http://127.0.0.1:8000',
  timeoutMs = 3000,
} = {}) {
  return async (question) => {
    const response = await fetch(`${url.replace(/\/$/, '')}/infer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) throw new Error(`AI service returned ${response.status}`);
    return response.json();
  };
}
