/** Internal alpha prototype server. The gateway team will decide public routes. */
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { createCoreService, createHttpInference, ValidationError } from './service.js';
import { createPersistence, ProblemError } from './persistence.js';

const MAX_BODY_BYTES = 16 * 1024;

function sendJson(res, code, payload, type = 'application/json') {
  res.writeHead(code, { 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(payload));
}

function problem(res, status, detail, correlationId) {
  sendJson(res, status, {
    type: 'about:blank', title: http.STATUS_CODES[status] || 'Error',
    status, detail, correlation_id: correlationId,
  }, 'application/problem+json');
}

async function readJson(req) {
  if (!req.headers['content-type']?.toLowerCase().startsWith('application/json')) {
    throw new ValidationError('Content-Type must be application/json');
  }
  let bytes = 0;
  const chunks = [];
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > MAX_BODY_BYTES) throw new ValidationError('JSON body is too large');
    chunks.push(chunk);
  }
  let body;
  try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new ValidationError('Request must contain valid JSON'); }
  if (!body || Array.isArray(body) || typeof body !== 'object') {
    throw new ValidationError('JSON body must be an object');
  }
  return body;
}

export function createServer({
  service = createCoreService({ infer: createHttpInference() }),
  store = null,
} = {}) {
  return http.createServer(async (req, res) => {
    // This server binds to loopback by default. NO external auth is provided.
    const url = new URL(req.url, 'http://localhost');
    const correlationId = req.headers['x-correlation-id'] || randomUUID();
    if (typeof correlationId !== 'string' || correlationId.length > 128) {
      problem(res, 422, 'Invalid X-Correlation-ID', randomUUID());
      return;
    }
    try {
      if (req.method === 'GET' && (url.pathname === '/health' || url.pathname === '/')) {
        sendJson(res, 200, { status: 'ok', service: 'core-services' });
      } else if (req.method === 'POST' && url.pathname === '/internal/chat/inquiry') {
        const body = await readJson(req);
        if (store && (body.customerId || body.customer_id)) {
          const output = await store.handleInquiry({
            customerId: body.customerId || body.customer_id,
            message: body.message || body.question,
            question: body.question || body.message,
            correlationId,
          });
          sendJson(res, 200, output);
        } else {
          const output = await service.chatInquiry({ question: body.question, correlationId });
          sendJson(res, 200, output);
        }
      } else if (req.method === 'POST' && url.pathname === '/internal/support/escalate') {
        const body = await readJson(req);
        if (store && (body.inquiryId || body.sessionId || body.inquiry_id)) {
          const output = await store.handleEscalate({
            inquiryId: body.inquiryId || body.sessionId || body.inquiry_id,
            reason: body.reason,
            correlationId,
            idempotencyKey: req.headers['x-idempotency-key'],
          });
          sendJson(res, 200, output);
        } else {
          const output = service.manualEscalate({
            reason: body.reason,
            correlationId,
            idempotencyKey: req.headers['x-idempotency-key'],
          });
          sendJson(res, 200, output);
        }
      } else if (req.method === 'POST' && url.pathname === '/internal/ai/feedback') {
        if (!store) {
          problem(res, 503, 'Feedback persistence is not configured', correlationId);
          return;
        }
        const body = await readJson(req);
        const output = await store.handleFeedback({
          inquiryId: body.inquiryId || body.sessionId || body.inquiry_id,
          responseId: body.responseId || body.response_id,
          rating: body.rating,
        });
        sendJson(res, 200, output);
      } else if (req.method === 'GET' && url.pathname === '/internal/support/queue') {
        sendJson(res, 200, service.getQueue());
      } else {
        problem(res, 404, 'Route not found', correlationId);
      }
    } catch (error) {
      if (error instanceof ProblemError) problem(res, error.status, error.message, correlationId);
      else if (error instanceof ValidationError) problem(res, 422, error.message, correlationId);
      else problem(res, 500, 'Unexpected internal server error', correlationId);
    }
  });
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const port = Number.parseInt(process.env.PORT || '3001', 10);
  const host = process.env.HOST || '127.0.0.1';
  const service = createCoreService({ infer: createHttpInference() });
  const store = process.env.DATABASE_URL ? createPersistence({ service }) : null;
  createServer({ service, store }).listen(port, host, () => {
    console.log(`SmartAssist core-services demo listening at http://${host}:${port}`);
  });
}
