const express = require('express');
const request = require('supertest');
const { createLimiter } = require('../src/shared/middleware/rate-limit.middleware');

describe('Login Rate Limiter & Abuse Prevention Suite', () => {
  let app;
  let testLoginLimiter;
  let attempts;

  beforeEach(() => {
    attempts = 0;
    // Dedicated isolated test limiter: 5 failed attempts allowed, skip successful requests
    testLoginLimiter = createLimiter({
      windowMs: 15 * 60 * 1000,
      max: 5,
      skipSuccessfulRequests: true,
      message: 'Too many failed login attempts. Please wait 15 minutes before trying again.'
    });

    app = express();
    app.set('trust proxy', 1);
    app.use(express.json());

    // Simulated login endpoint matching production auth logic
    app.post('/test-login', testLoginLimiter, (req, res) => {
      attempts++;
      const { email, password } = req.body;

      // Consistent generic error for both non-existent users and bad passwords (no enumeration)
      if (email === 'citizen@example.com' && password === 'correctPassword123') {
        return res.status(200).json({ success: true, message: 'Login successful' });
      }

      return res.status(401).json({ success: false, message: 'Invalid email or password' });
    });
  });

  test('1. Normal logins below threshold succeed without penalty', async () => {
    for (let i = 0; i < 3; i++) {
      const res = await request(app)
        .post('/test-login')
        .send({ email: 'citizen@example.com', password: 'wrongPassword' });
      expect(res.status).toBe(401);
      expect(res.body.message).toBe('Invalid email or password');
    }

    // Next login succeeds
    const successRes = await request(app)
      .post('/test-login')
      .send({ email: 'citizen@example.com', password: 'correctPassword123' });
    expect(successRes.status).toBe(200);
    expect(successRes.body.success).toBe(true);
  });

  test('2. Successful logins do NOT consume the failed attempt quota (skipSuccessfulRequests: true)', async () => {
    // Perform 10 successful logins in a row
    for (let i = 0; i < 10; i++) {
      const res = await request(app)
        .post('/test-login')
        .send({ email: 'citizen@example.com', password: 'correctPassword123' });
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
    }

    // A user can still fail up to 5 times after multiple successful logins
    for (let i = 0; i < 4; i++) {
      const failRes = await request(app)
        .post('/test-login')
        .send({ email: 'citizen@example.com', password: 'wrongPassword' });
      expect(failRes.status).toBe(401);
    }
  });

  test('3. Failed login attempts reaching threshold return HTTP 429', async () => {
    // 5 consecutive failed attempts
    for (let i = 1; i <= 5; i++) {
      const res = await request(app)
        .post('/test-login')
        .send({ email: 'citizen@example.com', password: 'badPassword' });
      expect(res.status).toBe(401);
    }

    // 6th attempt is blocked by rate limiter
    const blockedRes = await request(app)
      .post('/test-login')
      .send({ email: 'citizen@example.com', password: 'badPassword' });

    expect(blockedRes.status).toBe(429);
    expect(blockedRes.body.success).toBe(false);
    expect(blockedRes.body.message).toBe('Too many failed login attempts. Please wait 15 minutes before trying again.');
  });

  test('4. Rate limiter does not reveal whether email exists (prevents account enumeration)', async () => {
    const resExistingBadPass = await request(app)
      .post('/test-login')
      .send({ email: 'citizen@example.com', password: 'wrongPassword' });

    const resNonExistent = await request(app)
      .post('/test-login')
      .send({ email: 'nonexistent@example.com', password: 'wrongPassword' });

    expect(resExistingBadPass.status).toBe(401);
    expect(resNonExistent.status).toBe(401);
    expect(resExistingBadPass.body.message).toBe(resNonExistent.body.message);
  });
});
