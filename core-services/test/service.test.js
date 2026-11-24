import test from 'node:test';
import assert from 'node:assert/strict';
import { createCoreService, validateQuestion, CONFIDENCE_THRESHOLD } from '../src/service.js';
import { createServer } from '../src/server.js';

const known = { answer: 'Demo answer', confidence: 1, needs_human: false, source: 'demo_faq' };
const unknown = { answer: null, confidence: 0, needs_human: true, source: null };
const makeService = (infer) => createCoreService({ infer, createId: (() => { let i = 0; return () => `test-${++i}`; })() });

test('known question receives an answer without creating a ticket', async () => {
  const service = makeService(async () => known);
  const result = await service.chatInquiry({ question: 'How to reset password?', correlationId: 'corr-1' });
  assert.equal(result.status, 'answered');
  assert.equal(result.answer, 'Demo answer');
  assert.equal(result.escalation_id, null);
  assert.equal(service.getQueue().count, 0);
});

test('unknown question creates an escalation ticket', async () => {
  const service = makeService(async () => unknown);
  const result = await service.chatInquiry({ question: 'Why was I charged twice?' });
  assert.equal(result.status, 'escalated');
  assert.match(result.escalation_id, /^esc_/);
  assert.equal(service.getQueue().count, 1);
  assert.equal('question' in service.getQueue().tickets[0], false);
});

test('confidence below 0.60 escalates even if AI returns text', async () => {
  assert.equal(CONFIDENCE_THRESHOLD, 0.60);
  const service = makeService(async () => ({ ...known, confidence: 0.59 }));
  const result = await service.chatInquiry({ question: 'Any question' });
  assert.equal(result.needs_human, true);
  assert.equal(result.reason, 'low_confidence_or_no_answer');
});

test('AI unavailable creates a ticket instead of inventing an answer', async () => {
  const service = makeService(async () => { throw new Error('offline'); });
  const result = await service.chatInquiry({ question: 'Can you help?' });
  assert.equal(result.reason, 'ai_unavailable');
  assert.equal(result.answer, null);
  assert.equal(service.getQueue().count, 1);
});

test('bad AI response is treated as unavailable', async () => {
  const service = makeService(async () => ({ answer: 'unsafe', confidence: 'high', needs_human: false }));
  const result = await service.chatInquiry({ question: 'Any question' });
  assert.equal(result.reason, 'ai_unavailable');
});

test('blank and oversized questions are rejected', async () => {
  assert.throws(() => validateQuestion('   '), /nonempty/);
  assert.throws(() => validateQuestion('x'.repeat(2001)), /2000/);
});

test('manual escalation reuses ticket with same idempotency key', () => {
  const service = makeService(async () => known);
  const a = service.manualEscalate({ reason: 'customer_request', idempotencyKey: 'same-key' });
  const b = service.manualEscalate({ reason: 'customer_request', idempotencyKey: 'same-key' });
  assert.equal(a.escalation_id, b.escalation_id);
  assert.equal(service.getQueue().count, 1);
});

test('internal HTTP endpoints handle known requests, escalation, validation and queue', async (t) => {
  const server = createServer({ service: makeService(async (question) => question.includes('password') ? known : unknown) });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}`;
  const health = await fetch(`${url}/health`);
  assert.equal((await health.json()).status, 'ok');
  const inquiry = await fetch(`${url}/internal/chat/inquiry`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Correlation-ID': 'corr-22' },
    body: JSON.stringify({ question: 'password reset' }),
  });
  assert.equal(inquiry.status, 200);
  assert.equal((await inquiry.json()).correlation_id, 'corr-22');
  const escalate = await fetch(`${url}/internal/chat/inquiry`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question: 'billing issue' }),
  });
  assert.equal((await escalate.json()).status, 'escalated');
  const invalid = await fetch(`${url}/internal/chat/inquiry`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ question: ' ' }),
  });
  assert.equal(invalid.status, 422);
  assert.match(invalid.headers.get('content-type'), /problem\+json/);
  const queue = await fetch(`${url}/internal/support/queue`);
  assert.equal((await queue.json()).count, 1);
});
