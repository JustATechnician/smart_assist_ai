require('dotenv').config();
const express = require('express');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 3000;
const AI_SUBSYSTEM_URL = process.env.AI_SUBSYSTEM_URL || 'http://localhost:8000';
const CORE_SERVICES_URL = (process.env.CORE_SERVICES_URL || 'http://localhost:4000').replace(/\/$/, '');

function redactPii(text) {
  return String(text)
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[email]')
    .replace(/\b\d{3}[-.\s]?\d{3}[-.\s]?\d{4}\b/g, '[phone]');
}

function problem(res, status, title, detail) {
  return res.status(status)
    .type('application/problem+json')
    .json({
      type: 'about:blank',
      title,
      status,
      detail,
    });
}

function acceptBearer(req, res, next) {
  const header = req.headers.authorization;
  if (!header) return next();
  const match = /^Bearer\s+(\S+)$/i.exec(header);
  if (!match) return problem(res, 401, 'Unauthorized', 'Authorization must be a Bearer token');
  if (!match[1]) {
    return problem(res, 401, 'Unauthorized', 'Invalid bearer token');
  }
  return next();
}

app.use('/api/v1', acceptBearer);

async function proxyCore(req, res, path, body) {
  const headers = {
    'Content-Type': 'application/json',
  };
  if (req.headers['x-correlation-id']) {
    headers['X-Correlation-ID'] = req.headers['x-correlation-id'];
  }
  if (req.headers['x-idempotency-key']) {
    headers['X-Idempotency-Key'] = req.headers['x-idempotency-key'];
  }
  let response;
  try {
    response = await fetch(`${CORE_SERVICES_URL}${path}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
  } catch (err) {
    return problem(res, 502, 'Bad Gateway', 'Failed to reach core-services');
  }
  const raw = await response.text();
  const contentType = response.headers.get('content-type') || 'application/json';
  return res.status(response.status).type(contentType).send(raw);
}

// Health check
app.get('/api/v1/health', (req, res) => {
  res.status(200).json({ status: 'ok', service: 'gateway' });
});

// 1. Submit customer inquiry
app.post('/api/v1/inquiries', (req, res) => {
  const { customer_id, message } = req.body;
  if (!customer_id || !message) {
    return res.status(400).json({ error: 'customer_id and message are required' });
  }
  const inquiry_id = `inq_${Date.now()}`;
  return res.status(201).json({ inquiry_id, status: 'received' });
});

// 2. Generate AI response (matches Gabe's FastAPI /infer contract)
app.post('/api/v1/ai/response', async (req, res) => {
  const { inquiry_id, prompt } = req.body;
  if (!inquiry_id || !prompt) {
    return res.status(400).json({ error: 'inquiry_id and prompt are required' });
  }

  try {
    // Forward to Gabe's FastAPI service, mapping 'prompt' to Gabe's expected 'question' field
    const response = await fetch(`${AI_SUBSYSTEM_URL}/infer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: prompt })
    });

    if (!response.ok) {
      return res.status(503).json({ error: 'AI subsystem unavailable' });
    }

    const aiData = await response.json();
    
    // Return structured response matching Gabe's output fields
    return res.status(200).json({
      inquiry_id,
      answer: aiData.answer,
      confidence: aiData.confidence,
      needs_human: aiData.needs_human,
      source: aiData.source
    });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to reach AI subsystem' });
  }
});

// Public README routes — proxy to core-services (persistence + orchestration)
app.post('/api/v1/chat/inquiry', async (req, res) => {
  const customerId = req.body.customerId || req.body.customer_id;
  const message = req.body.message;
  if (!customerId || !message) {
    return problem(res, 400, 'Bad Request', 'customerId and message are required');
  }
  return proxyCore(req, res, '/internal/chat/inquiry', {
    customerId,
    message: redactPii(message),
    question: redactPii(message),
  });
});

app.post('/api/v1/support/escalate', async (req, res) => {
  const inquiryId = req.body.inquiryId || req.body.sessionId || req.body.inquiry_id;
  const reason = req.body.reason;
  if (!inquiryId || !reason) {
    return problem(res, 400, 'Bad Request', 'inquiryId and reason are required');
  }
  return proxyCore(req, res, '/internal/support/escalate', { inquiryId, reason });
});

// 3. Submit response feedback
app.post('/api/v1/ai/feedback', async (req, res) => {
  const inquiryId = req.body.inquiryId || req.body.sessionId;
  const rating = req.body.rating;
  if (inquiryId) {
    if (typeof rating !== 'number') {
      return problem(res, 400, 'Bad Request', 'rating must be a number');
    }
    return proxyCore(req, res, '/internal/ai/feedback', {
      inquiryId,
      responseId: req.body.responseId || req.body.response_id,
      rating,
    });
  }
  const { inquiry_id } = req.body;
  if (!inquiry_id || typeof rating !== 'number') {
    return res.status(400).json({ error: 'inquiry_id and numeric rating are required' });
  }
  return res.status(200).json({ status: 'feedback_recorded', inquiry_id });
});

if (require.main === module) {
  app.listen(PORT, () => console.log(`Gateway running on port ${PORT}`));
}

module.exports = app;
