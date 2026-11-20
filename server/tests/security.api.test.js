const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const app = require('../src/app');
const env = require('../src/config/env');
const { User, UserRoles } = require('../src/modules/users/user.model');
const { IssueReport } = require('../src/modules/reports/report.model');
const { Department } = require('../src/modules/departments/department.model');
const { resetActiveUploads } = require('../src/shared/middleware/upload.middleware');

describe('Security Remediation & Regression Test Suite', () => {
  let mongoServer;
  let citizenToken;
  let citizenUser;
  let adminToken;
  let adminUser;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    const uri = mongoServer.getUri();
    await mongoose.connect(uri);
  }, 60000);

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop();
  }, 60000);

  beforeEach(async () => {
    await User.deleteMany({});
    await IssueReport.deleteMany({});
    await Department.deleteMany({});
    resetActiveUploads();

    // Create Citizen directly or via register
    citizenUser = await User.create({
      name: 'Regular Citizen',
      email: 'citizen@example.com',
      password: 'StrongPassword123!',
      role: UserRoles.CITIZEN
    });
    citizenToken = jwt.sign(
      { id: citizenUser._id.toString(), role: citizenUser.role },
      env.jwtSecret,
      { algorithm: 'HS256', expiresIn: '1h' }
    );

    // Create Admin directly in database (safe administrative provisioning)
    adminUser = await User.create({
      name: 'System Admin',
      email: 'admin@fixmystreet.gov',
      password: 'AdminSuperPassword123!',
      role: UserRoles.ADMIN
    });
    adminToken = jwt.sign(
      { id: adminUser._id.toString(), role: adminUser.role },
      env.jwtSecret,
      { algorithm: 'HS256', expiresIn: '1h' }
    );
  });

  // 1. Privilege Escalation Prevention
  describe('1. Privilege Escalation Prevention', () => {
    test('Public registration must reject or ignore role: ADMIN and always create CITIZEN', async () => {
      const res = await request(app)
        .post('/api/v1/auth/register')
        .send({
          name: 'Hacker Attempt',
          email: 'hacker@example.com',
          password: 'Password123!',
          role: 'ADMIN'
        });

      // Zod validation rejects role in payload OR service forces CITIZEN
      if (res.status === 201) {
        expect(res.body.data.user.role).toBe(UserRoles.CITIZEN);
        const savedUser = await User.findOne({ email: 'hacker@example.com' });
        expect(savedUser.role).toBe(UserRoles.CITIZEN);
      } else {
        expect(res.status).toBe(400);
      }
    });
  });

  // 2. Active Account & Token Validation
  describe('2. Token Verification & Middleware Account Validity', () => {
    test('Rejects request if user was deleted or deactivated after token issuance', async () => {
      // Delete the citizen user from the database
      await User.findByIdAndDelete(citizenUser._id);

      const res = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${citizenToken}`);

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/not found|no longer exists/i);
    });

    test('Rejects token signed with non-HS256 algorithm or wrong secret', async () => {
      const fakeToken = jwt.sign(
        { id: citizenUser._id.toString(), role: citizenUser.role },
        'wrong_secret_key_12345678901234567890',
        { algorithm: 'HS256' }
      );

      const res = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${fakeToken}`);

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });
  });

  // 3. NoSQL / Operator Injection Prevention
  describe('3. Query Validation & NoSQL Injection Prevention', () => {
    test('Rejects NoSQL operator injection in query params like ?status[$ne]=REJECTED', async () => {
      const res = await request(app)
        .get('/api/v1/reports?status[$ne]=REJECTED')
        .set('Authorization', `Bearer ${citizenToken}`);

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    test('Rejects invalid category injection in query params', async () => {
      const res = await request(app)
        .get('/api/v1/reports?category=INVALID_CATEGORY')
        .set('Authorization', `Bearer ${citizenToken}`);

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });
  });

  // 4. Pagination Enforcement
  describe('4. Pagination Enforcement', () => {
    test('Enforces maximum limit of 50 and defaults to 10', async () => {
      // Seed 15 sample reports for citizenUser
      const reports = [];
      for (let i = 1; i <= 15; i++) {
        reports.push({
          title: `Civic Issue #${i}`,
          description: `Description for civic issue #${i}`,
          category: 'POTHOLE',
          citizen: citizenUser._id,
          location: { address: `Street #${i}` }
        });
      }
      await IssueReport.insertMany(reports);

      // Default pagination
      const defaultRes = await request(app)
        .get('/api/v1/reports')
        .set('Authorization', `Bearer ${citizenToken}`);

      expect(defaultRes.status).toBe(200);
      expect(defaultRes.body.data.reports.length).toBe(10);
      expect(defaultRes.body.pagination.total).toBe(15);
      expect(defaultRes.body.pagination.page).toBe(1);
      expect(defaultRes.body.pagination.pages).toBe(2);

      // Attempt limit > 50
      const oversizedRes = await request(app)
        .get('/api/v1/reports?limit=100')
        .set('Authorization', `Bearer ${citizenToken}`);

      expect(oversizedRes.status).toBe(400);
      expect(oversizedRes.body.success).toBe(false);
    });
  });

  // 5. CastError & Schema Validation
  describe('5. CastError and ID Validation Handling', () => {
    test('Returns HTTP 400 instead of 500 when invalid ObjectId is passed', async () => {
      const res = await request(app)
        .get('/api/v1/reports/invalid-object-id-123')
        .set('Authorization', `Bearer ${citizenToken}`);

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/Invalid resource identifier/i);
    });
  });

  // 6. Department Validation & Admin Protection
  describe('6. Department Validation & Admin Authorization', () => {
    test('Rejects department creation by Citizen with HTTP 403', async () => {
      const res = await request(app)
        .post('/api/v1/departments')
        .set('Authorization', `Bearer ${citizenToken}`)
        .send({
          name: 'Unauthorized Dept',
          code: 'UNAUTH',
          description: 'Citizen trying to create department'
        });

      expect(res.status).toBe(403);
    });

    test('Rejects invalid department payload from Admin with HTTP 400', async () => {
      const res = await request(app)
        .post('/api/v1/departments')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: '', // Empty name violates schema
          code: 'INVALID_LONG_CODE_12345'
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });
  });

  // 7. HTTP Security Headers
  describe('7. HTTP Security Headers', () => {
    test('Includes Helmet security headers and excludes X-Powered-By', async () => {
      const res = await request(app).get('/health');
      expect(res.status).toBe(200);
      expect(res.headers['x-powered-by']).toBeUndefined();
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['x-frame-options']).toBeDefined();
    });

    test('Includes restricted Helmet CSP headers without wildcard vercel or onrender domains', async () => {
      const res = await request(app).get('/health');
      const csp = res.headers['content-security-policy'];
      expect(csp).toBeDefined();
      expect(csp).not.toContain('*.vercel.app');
      expect(csp).not.toContain('*.onrender.com');
      expect(csp).toContain('fix-my-street-kappa.vercel.app');
      expect(csp).toContain('res.cloudinary.com');
    });
  });
});
