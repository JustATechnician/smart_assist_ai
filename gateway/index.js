require('dotenv').config();
const express = require('express');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 3000;
const AI_SUBSYSTEM_URL = process.env.AI_SUBSYSTEM_URL || 'http://localhost:8000';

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

// 3. Submit response feedback
app.post('/api/v1/ai/feedback', (req, res) => {
  const { inquiry_id, rating } = req.body;
  if (!inquiry_id || typeof rating !== 'number') {
    return res.status(400).json({ error: 'inquiry_id and numeric rating are required' });
  }
  return res.status(200).json({ status: 'feedback_recorded', inquiry_id });
});

if (require.main === module) {
  app.listen(PORT, () => console.log(`Gateway running on port ${PORT}`));
}

module.exports = app;
