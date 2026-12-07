const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');
const mongoose = require('mongoose');
const app = require('../src/app');
const { User, UserRoles } = require('../src/modules/users/user.model');
const { IssueReport } = require('../src/modules/reports/report.model');
const reportService = require('../src/modules/reports/report.service');
const authService = require('../src/modules/auth/auth.service');

describe('Interactive Complaint Map — API Integration Tests', () => {
  let mongoServer;
  let citizen1;
  let citizen1Token;
  let citizen2;
  let citizen2Token;
  let adminToken;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
  }, 60000);

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop();
  }, 60000);

  beforeEach(async () => {
    await User.deleteMany({});
    await IssueReport.deleteMany({});

    const r1 = await authService.registerUser({
      name: 'Citizen One',
      email: 'cit1@example.com',
      password: 'Password123!'
    });
    citizen1 = r1.user;
    citizen1Token = r1.token;

    const r2 = await authService.registerUser({
      name: 'Citizen Two',
      email: 'cit2@example.com',
      password: 'Password123!'
    });
    citizen2 = r2.user;
    citizen2Token = r2.token;

    const adm = await authService.registerUser({
      name: 'Admin Officer',
      email: 'admin@fixmystreet.gov',
      password: 'AdminPassword123!'
    });
    await User.findByIdAndUpdate(adm.user._id, { role: UserRoles.ADMIN });
    const adminDoc = await User.findById(adm.user._id);
    adminToken = authService.generateToken(adminDoc);

    // Seed reports across citizens with and without coordinates
    await IssueReport.create([
      {
        title: 'Main Street Pothole',
        description: 'Deep crater causing traffic delay.',
        category: 'POTHOLE',
        status: 'SUBMITTED',
        location: { address: 'Main Street, Sector 4', latitude: 23.2156, longitude: 72.6369 },
        citizen: citizen1._id,
        createdAt: new Date('2026-11-10T10:00:00Z')
      },
      {
        title: 'Park Streetlight Outage',
        description: 'Dark pedestrian walkway near central park.',
        category: 'STREETLIGHT',
        status: 'RESOLVED',
        location: { address: 'Central Park, Sector 7', latitude: 23.225, longitude: 72.648 },
        citizen: citizen1._id,
        createdAt: new Date('2026-11-15T10:00:00Z')
      },
      {
        title: 'Citizen 1 Unmapped Issue',
        description: 'Submitted without GPS coordinates.',
        category: 'GARBAGE',
        status: 'SUBMITTED',
        location: { address: 'Market Lane, Sector 2' },
        citizen: citizen1._id,
        createdAt: new Date('2026-11-16T10:00:00Z')
      },
      {
        title: 'Citizen 2 Water Leak',
        description: 'Burst main pipe flooding intersection.',
        category: 'WATER_LEAKAGE',
        status: 'IN_PROGRESS',
        location: { address: 'Station Road, Sector 1', latitude: 23.205, longitude: 72.625 },
        citizen: citizen2._id,
        createdAt: new Date('2026-11-18T10:00:00Z')
      }
    ]);
  });

  test('1. Unauthenticated access to /api/v1/reports/map is rejected with 401', async () => {
    const res = await request(app).get('/api/v1/reports/map');
    expect(res.status).toBe(401);
  });

  test('2. Citizens see only their own mappable reports and missing-coordinate reports are excluded', async () => {
    const res = await request(app)
      .get('/api/v1/reports/map')
      .set('Authorization', `Bearer ${citizen1Token}`);

    expect(res.status).toBe(200);
    expect(res.body.data.reports).toHaveLength(2);
    const titles = res.body.data.reports.map((r) => r.title);
    expect(titles).toContain('Main Street Pothole');
    expect(titles).toContain('Park Streetlight Outage');
    expect(titles).not.toContain('Citizen 2 Water Leak');
    expect(titles).not.toContain('Citizen 1 Unmapped Issue');

    expect(res.body.data.meta.totalWithCoordinates).toBe(2);
    expect(res.body.data.meta.missingCoordinatesCount).toBe(1);

    // Ensure citizen PII is not exposed on map payloads
    expect(res.body.data.reports[0]).not.toHaveProperty('citizen');
  });

  test('3. Admins see all mappable reports across all citizens', async () => {
    const res = await request(app)
      .get('/api/v1/reports/map')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data.reports).toHaveLength(3);
    expect(res.body.data.meta.missingCoordinatesCount).toBe(1);
  });

  test('4. Supports combined category, status, date range, search, and bounding-box filters', async () => {
    // Combined category + status filter as Admin
    const catStatusRes = await request(app)
      .get('/api/v1/reports/map?category=WATER_LEAKAGE&status=IN_PROGRESS')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(catStatusRes.status).toBe(200);
    expect(catStatusRes.body.data.reports).toHaveLength(1);
    expect(catStatusRes.body.data.reports[0].title).toBe('Citizen 2 Water Leak');

    // Date range filter
    const dateRes = await request(app)
      .get('/api/v1/reports/map?startDate=2026-11-14&endDate=2026-11-16')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(dateRes.status).toBe(200);
    expect(dateRes.body.data.reports).toHaveLength(1);
    expect(dateRes.body.data.reports[0].title).toBe('Park Streetlight Outage');

    // Search by title
    const searchRes = await request(app)
      .get('/api/v1/reports/map?search=Pothole')
      .set('Authorization', `Bearer ${citizen1Token}`);

    expect(searchRes.status).toBe(200);
    expect(searchRes.body.data.reports).toHaveLength(1);
    expect(searchRes.body.data.reports[0].title).toBe('Main Street Pothole');

    // Geographic bounding box filter
    const boundsRes = await request(app)
      .get('/api/v1/reports/map?south=23.22&north=23.23&west=72.64&east=72.65')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(boundsRes.status).toBe(200);
    expect(boundsRes.body.data.reports).toHaveLength(1);
    expect(boundsRes.body.data.reports[0].title).toBe('Park Streetlight Outage');
  });

  test('5. Rejects invalid query parameters, bounds, NoSQL injection, and invalid coordinates with 400', async () => {
    const nosqlRes = await request(app)
      .get('/api/v1/reports/map?status[$ne]=REJECTED')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(nosqlRes.status).toBe(400);

    const badBoundsRes = await request(app)
      .get('/api/v1/reports/map?south=25&north=20&west=70&east=75')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(badBoundsRes.status).toBe(400);

    const badDateOrderRes = await request(app)
      .get('/api/v1/reports/map?startDate=2026-12-10&endDate=2026-12-01')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(badDateOrderRes.status).toBe(400);

    // Reject out-of-range coordinates on report creation
    const invalidCoordCreate = await request(app)
      .post('/api/v1/reports')
      .set('Authorization', `Bearer ${citizen1Token}`)
      .send({
        title: 'Invalid GPS Report',
        description: 'Testing coordinate boundaries.',
        category: 'POTHOLE',
        location: { address: 'Test Road', latitude: 95.5, longitude: 72.6 }
      });
    expect(invalidCoordCreate.status).toBe(400);

    // Reject partial coordinates (latitude without longitude)
    const partialCoordCreate = await request(app)
      .post('/api/v1/reports')
      .set('Authorization', `Bearer ${citizen1Token}`)
      .send({
        title: 'Partial GPS Report',
        description: 'Testing paired coordinate validation.',
        category: 'POTHOLE',
        location: { address: 'Test Road', latitude: 23.21 }
      });
    expect(partialCoordCreate.status).toBe(400);
  });

  test('6. Rejects unexpected query parameters, numeric date strings, and invalid list date ranges', async () => {
    const unknownMapParam = await request(app)
      .get(`/api/v1/reports/map?citizen=${citizen2._id}`)
      .set('Authorization', `Bearer ${citizen1Token}`);
    expect(unknownMapParam.status).toBe(400);

    const unknownListParam = await request(app)
      .get('/api/v1/reports?unexpected=1')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(unknownListParam.status).toBe(400);

    const numericDateRes = await request(app)
      .get('/api/v1/reports/map?startDate=123')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(numericDateRes.status).toBe(400);

    const calendarRolloverRes = await request(app)
      .get('/api/v1/reports/map?startDate=2026-02-30')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(calendarRolloverRes.status).toBe(400);

    const badListDateOrder = await request(app)
      .get('/api/v1/reports?startDate=2026-12-10&endDate=2026-12-01')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(badListDateOrder.status).toBe(400);
  });

  test('7. Enforces fail-closed ownership for any non-ADMIN role and counts out-of-range coordinates accurately', async () => {
    // Non-admin custom role cannot retrieve Citizen 2's reports
    const scopedResult = await reportService.listMapReports(
      { id: citizen1._id.toString(), role: 'SUPERVISOR' },
      {}
    );
    expect(scopedResult.reports).toHaveLength(2);
    scopedResult.reports.forEach((r) => {
      expect(r.title).not.toBe('Citizen 2 Water Leak');
    });

    // Insert report with out-of-range latitude directly in collection (bypassing schema middleware)
    await IssueReport.collection.insertOne({
      title: 'Corrupted Lat Report',
      description: 'Out of range latitude in legacy record.',
      category: 'POTHOLE',
      status: 'SUBMITTED',
      location: { address: 'Legacy Street', latitude: 95, longitude: 72.6 },
      citizen: new mongoose.Types.ObjectId(citizen1._id),
      createdAt: new Date(),
      updatedAt: new Date()
    });

    const res = await request(app)
      .get('/api/v1/reports/map')
      .set('Authorization', `Bearer ${citizen1Token}`);

    expect(res.status).toBe(200);
    // Still returns only 2 valid mapped reports
    expect(res.body.data.reports).toHaveLength(2);
    // Counts BOTH missing-coordinate report and out-of-range coordinate report
    expect(res.body.data.meta.missingCoordinatesCount).toBe(2);
  });

  test('8. Returns accurate truncation metadata when result limit caps returned markers', async () => {
    const res = await request(app)
      .get('/api/v1/reports/map?limit=1')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data.reports).toHaveLength(1);
    expect(res.body.data.meta).toMatchObject({
      totalWithCoordinates: 3,
      returnedCount: 1,
      limit: 1,
      truncated: true,
      missingCoordinatesCount: 1
    });
  });
});
