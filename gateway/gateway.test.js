const request = require('supertest');
const app = require('./index');

describe('SmartAssist Gateway API', () => {
  test('GET /api/v1/health returns 200 OK', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.statusCode).toBe(200);
    expect(res.body.status).toBe('ok');
  });

  test('POST /api/v1/inquiries validates required fields', async () => {
    const badRes = await request(app).post('/api/v1/inquiries').send({});
    expect(badRes.statusCode).toBe(400);

    const okRes = await request(app)
      .post('/api/v1/inquiries')
      .send({ customer_id: 'cust_1', message: 'Where is my order?' });
    expect(okRes.statusCode).toBe(201);
    expect(okRes.body).toHaveProperty('inquiry_id');
  });

  test('POST /api/v1/ai/response validates required fields', async () => {
    const res = await request(app)
      .post('/api/v1/ai/response')
      .send({ inquiry_id: 'inq_123' }); // missing prompt
    expect(res.statusCode).toBe(400);
  });

  test('POST /api/v1/ai/feedback validates rating', async () => {
    const res = await request(app)
      .post('/api/v1/ai/feedback')
      .send({ inquiry_id: 'inq_123', rating: 5 });
    expect(res.statusCode).toBe(200);
  });
});
