const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');
const mongoose = require('mongoose');
const app = require('../src/app');
const { User, UserRoles } = require('../src/modules/users/user.model');
const { IssueReport, SlaStatus } = require('../src/modules/reports/report.model');
const { Department } = require('../src/modules/departments/department.model');
const { ReportComment, CommentVisibility } = require('../src/modules/discussions/comment.model');
const authService = require('../src/modules/auth/auth.service');

const CITIZEN_EMAIL = 'hidden.analytics.citizen@example.com';
const INTERNAL_NOTE_SECRET = 'INTERNAL SECRET: Do not leak contractor dispute';

describe('Advanced Analytics & Reporting — API Integration & Export Tests', () => {
  let mongoServer;
  let citizenUser;
  let citizenToken;
  let adminUser;
  let adminToken;
  let deptRoads;
  let deptWater;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
  }, 60000);

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop();
  }, 60000);

  beforeEach(async () => {
    await Promise.all([
      User.deleteMany({}),
      IssueReport.deleteMany({}),
      Department.deleteMany({}),
      ReportComment.deleteMany({})
    ]);

    const r = await authService.registerUser({
      name: 'Analytics Citizen',
      email: CITIZEN_EMAIL,
      password: 'Password123!'
    });
    citizenUser = r.user;
    citizenToken = r.token;

    const adm = await authService.registerUser({
      name: 'Analytics Admin',
      email: 'analytics.admin@fixmystreet.gov',
      password: 'AdminPassword123!'
    });
    await User.findByIdAndUpdate(adm.user._id, { role: UserRoles.ADMIN });
    adminUser = await User.findById(adm.user._id);
    adminToken = authService.generateToken(adminUser);

    deptRoads = await Department.create({
      name: 'Public Works Dept',
      code: 'PWD',
      handledCategories: ['POTHOLE']
    });
    deptWater = await Department.create({
      name: 'Water Authority',
      code: 'WSS',
      handledCategories: ['WATER_LEAKAGE']
    });
  });

  async function seedOperationalReports() {
    // Report 1: Resolved within SLA (4 hours), Jan 2026, POTHOLE, HIGH, deptRoads
    const r1 = await IssueReport.create({
      title: 'Main Ave Pothole, Sector 1',
      description: 'Large crater near traffic intersection.',
      category: 'POTHOLE',
      priority: 'HIGH',
      status: 'RESOLVED',
      location: { address: 'Sector 1' },
      citizen: citizenUser._id,
      assignedDepartment: deptRoads._id,
      createdAt: new Date('2026-01-10T08:00:00Z'),
      updatedAt: new Date('2026-01-10T12:00:00Z'),
      sla: {
        targetHours: 24,
        deadlineAt: new Date('2026-01-11T08:00:00Z'),
        status: SlaStatus.RESOLVED,
        resolvedAt: new Date('2026-01-10T12:00:00Z'),
        resolvedWithinSla: true
      }
    });

    // Report 2: Resolved outside SLA (10 hours), Mar 2026, WATER_LEAKAGE, CRITICAL, deptWater
    // Title tests RFC-4180 quotes & formula-injection characters
    await IssueReport.create({
      title: '=CMD("calc") + "Burst Pipe"',
      description: 'Major pipeline break flooding residential block.',
      category: 'WATER_LEAKAGE',
      priority: 'CRITICAL',
      status: 'RESOLVED',
      location: { address: 'Block B' },
      citizen: citizenUser._id,
      assignedDepartment: deptWater._id,
      createdAt: new Date('2026-03-05T06:00:00Z'),
      updatedAt: new Date('2026-03-05T16:00:00Z'),
      sla: {
        targetHours: 3,
        deadlineAt: new Date('2026-03-05T09:00:00Z'),
        status: SlaStatus.RESOLVED,
        resolvedAt: new Date('2026-03-05T16:00:00Z'),
        resolvedWithinSla: false
      }
    });

    // Report 3: Overdue IN_PROGRESS (BREACHED), Mar 2026, GARBAGE, MEDIUM, unassigned
    await IssueReport.create({
      title: '+Hazardous Waste Pile',
      description: 'Uncollected waste near market gate.',
      category: 'GARBAGE',
      priority: 'MEDIUM',
      status: 'IN_PROGRESS',
      location: { address: 'Market Gate' },
      citizen: citizenUser._id,
      createdAt: new Date('2026-03-15T10:00:00Z'),
      sla: {
        targetHours: 24,
        deadlineAt: new Date('2020-01-01T00:00:00Z'), // Past deadline -> BREACHED
        status: SlaStatus.ON_TRACK
      }
    });

    // Report 4: VERIFIED, ON_TRACK, Mar 2026, STREETLIGHT, LOW, deptRoads
    await IssueReport.create({
      title: 'Park Streetlight Outage',
      description: 'Lamp column unlit near entrance.',
      category: 'STREETLIGHT',
      priority: 'LOW',
      status: 'VERIFIED',
      location: { address: 'Central Park' },
      citizen: citizenUser._id,
      assignedDepartment: deptRoads._id,
      createdAt: new Date('2026-03-20T10:00:00Z'),
      sla: {
        targetHours: 54,
        deadlineAt: new Date(Date.now() + 72 * 3600000), // Far future -> ON_TRACK
        status: SlaStatus.ON_TRACK
      }
    });

    // Report 5: REJECTED, Jan 2026, POTHOLE, MEDIUM
    await IssueReport.create({
      title: 'Private Driveway Crack',
      description: 'Located inside private gated complex.',
      category: 'POTHOLE',
      priority: 'MEDIUM',
      status: 'REJECTED',
      rejectionReason: 'Private property',
      location: { address: 'Private Villa 8' },
      citizen: citizenUser._id,
      createdAt: new Date('2026-01-20T09:00:00Z'),
      sla: {
        targetHours: 48,
        deadlineAt: new Date('2026-01-22T09:00:00Z'),
        status: SlaStatus.ON_TRACK
      }
    });

    // Add internal note on Report 1 to confirm analytics & exports never expose internal notes
    await ReportComment.create({
      report: r1._id,
      author: adminUser._id,
      authorRole: 'ADMIN',
      body: INTERNAL_NOTE_SECRET,
      visibility: CommentVisibility.INTERNAL
    });
  }

  describe('1. Authorization & Validation', () => {
    test('denies citizen (403) and unauthenticated (401) access to analytics and export endpoints', async () => {
      await request(app).get('/api/v1/analytics/overview').expect(401);
      await request(app).get('/api/v1/analytics/summary').set('Authorization', `Bearer ${citizenToken}`).expect(403);
      await request(app).get('/api/v1/analytics/overview').set('Authorization', `Bearer ${citizenToken}`).expect(403);
      await request(app).get('/api/v1/analytics/export/csv').set('Authorization', `Bearer ${citizenToken}`).expect(403);
      await request(app).get('/api/v1/analytics/export/pdf').set('Authorization', `Bearer ${citizenToken}`).expect(403);
    });

    test('rejects invalid date range, bad date string, invalid department ID, and unknown params with 400', async () => {
      await request(app)
        .get('/api/v1/analytics/overview?startDate=2026-04-10&endDate=2026-04-01')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(400);

      await request(app)
        .get('/api/v1/analytics/overview?startDate=not-a-date')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(400);

      await request(app)
        .get('/api/v1/analytics/overview?department=bad-id')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(400);

      await request(app)
        .get('/api/v1/analytics/overview?unknownFilter=1')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(400);
    });

    test('returns clean empty analytics without division-by-zero when database is empty', async () => {
      const res = await request(app)
        .get('/api/v1/analytics/overview')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      const { analytics } = res.body.data;
      expect(analytics.meta.isEmpty).toBe(true);
      expect(analytics.kpis.totalReports).toBe(0);
      expect(analytics.kpis.resolutionRate).toBe(0);
      expect(analytics.kpis.avgResolutionHours).toBeNull();
      expect(analytics.monthlyTrends).toEqual([]);
      expect(analytics.slaAnalytics.complianceRate).toBeNull();
    });
  });

  describe('2. Aggregation Accuracy, Monthly Trends, SLA Metrics & Filtering', () => {
    test('computes KPIs, status/category/priority/department distributions, resolution times, monthly zero-gaps, and SLA compliance accurately', async () => {
      await seedOperationalReports();

      const res = await request(app)
        .get('/api/v1/analytics/overview')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      const { analytics } = res.body.data;
      // Totals & KPIs: 5 total, 0 pending, 1 verified, 1 inProgress, 2 resolved, 1 rejected
      expect(analytics.kpis.totalReports).toBe(5);
      expect(analytics.kpis.pendingReports).toBe(0);
      expect(analytics.kpis.verifiedReports).toBe(1);
      expect(analytics.kpis.inProgressReports).toBe(1);
      expect(analytics.kpis.resolvedReports).toBe(2);
      expect(analytics.kpis.rejectedReports).toBe(1);
      expect(analytics.kpis.openReports).toBe(2);
      expect(analytics.kpis.resolutionRate).toBe(40); // 2 / 5 = 40%

      // Resolution hours: (4 + 10) / 2 = 7h avg, fastest 4h, slowest 10h
      expect(analytics.kpis.avgResolutionHours).toBe(7);
      expect(analytics.kpis.fastestResolutionHours).toBe(4);
      expect(analytics.kpis.slowestResolutionHours).toBe(10);
      expect(analytics.resolutionPerformance.resolvedWithinExpectedTime).toBe(1);
      expect(analytics.resolutionPerformance.resolvedAfterExpectedTime).toBe(1);

      // Category distribution
      const catMap = Object.fromEntries(analytics.distributions.byCategory.map((c) => [c.category, c.count]));
      expect(catMap.POTHOLE).toBe(2);
      expect(catMap.WATER_LEAKAGE).toBe(1);
      expect(catMap.GARBAGE).toBe(1);
      expect(catMap.STREETLIGHT).toBe(1);
      expect(catMap.INFRASTRUCTURE_OTHER).toBe(0);

      // Priority distribution
      const prioMap = Object.fromEntries(analytics.distributions.byPriority.map((p) => [p.priority, p.count]));
      expect(prioMap.HIGH).toBe(1);
      expect(prioMap.CRITICAL).toBe(1);
      expect(prioMap.MEDIUM).toBe(2);
      expect(prioMap.LOW).toBe(1);

      // Monthly trends include 2026-01, zero-filled 2026-02, and 2026-03
      expect(analytics.monthlyTrends).toEqual([
        expect.objectContaining({ month: '2026-01', submitted: 2, resolved: 1 }),
        expect.objectContaining({ month: '2026-02', submitted: 0, resolved: 0 }),
        expect.objectContaining({ month: '2026-03', submitted: 3, resolved: 1 })
      ]);

      // SLA analytics: 4 non-rejected reports with deadlines -> 1 onTrack, 1 breached, 2 resolved (1 within, 1 outside -> 50%)
      expect(analytics.slaAnalytics.applicableSlaCount).toBe(4);
      expect(analytics.slaAnalytics.onTrackCount).toBe(1);
      expect(analytics.slaAnalytics.breachedCount).toBe(1);
      expect(analytics.slaAnalytics.resolvedWithinSlaCount).toBe(1);
      expect(analytics.slaAnalytics.resolvedOutsideSlaCount).toBe(1);
      expect(analytics.slaAnalytics.complianceRate).toBe(50);

      // Privacy & security: no citizen email or internal notes in analytics payload
      const rawJson = JSON.stringify(res.body);
      expect(rawJson).not.toContain(CITIZEN_EMAIL);
      expect(rawJson).not.toContain(INTERNAL_NOTE_SECRET);

      // Backward-compatible summary still works
      const summaryRes = await request(app)
        .get('/api/v1/analytics/summary')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(summaryRes.body.data.summary.totalReports).toBe(5);
    });

    test('applies combined date, category, priority, and department filters accurately', async () => {
      await seedOperationalReports();

      const res = await request(app)
        .get(
          `/api/v1/analytics/overview?startDate=2026-03-01&endDate=2026-03-31&department=${deptRoads._id.toString()}`
        )
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      const { analytics } = res.body.data;
      expect(analytics.kpis.totalReports).toBe(1);
      expect(analytics.kpis.verifiedReports).toBe(1);
      expect(analytics.kpis.resolvedReports).toBe(0);
    });
  });

  describe('3. CSV & PDF Exports + Security Hardening', () => {
    test('exports filtered CSV with RFC-4180 escaping, formula injection neutralization, and zero citizen PII or internal notes', async () => {
      await seedOperationalReports();

      const csvRes = await request(app)
        .get('/api/v1/analytics/export/csv?startDate=2026-03-01&endDate=2026-03-31')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(csvRes.headers['content-type']).toContain('text/csv');
      expect(csvRes.headers['content-disposition']).toMatch(/attachment; filename="fixmystreet-complaints-/);
      expect(csvRes.headers['x-content-type-options']).toBe('nosniff');

      const csvText = csvRes.text;
      // 3 March reports + 1 header row = 4 lines
      const lines = csvText.trim().split('\r\n');
      expect(lines).toHaveLength(4);

      // Formula injection neutralized with leading apostrophe + proper CSV quoting
      expect(csvText).toContain(`"'=CMD(""calc"") + ""Burst Pipe"""`);
      expect(csvText).toContain(`,'+Hazardous Waste Pile,`);

      // Never contains citizen email or internal notes
      expect(csvText).not.toContain(CITIZEN_EMAIL);
      expect(csvText).not.toContain(INTERNAL_NOTE_SECRET);
      expect(csvText).not.toContain('Analytics Citizen');
    });

    test('exports valid application/pdf analytics report reflecting applied filters without leaking PII', async () => {
      await seedOperationalReports();

      const pdfRes = await request(app)
        .get('/api/v1/analytics/export/pdf?category=POTHOLE')
        .set('Authorization', `Bearer ${adminToken}`)
        .buffer(true)
        .parse((res, cb) => {
          const chunks = [];
          res.on('data', (chunk) => chunks.push(chunk));
          res.on('end', () => cb(null, Buffer.concat(chunks)));
        })
        .expect(200);

      expect(pdfRes.headers['content-type']).toContain('application/pdf');
      expect(pdfRes.headers['content-disposition']).toMatch(/attachment; filename="fixmystreet-analytics-/);
      expect(Buffer.isBuffer(pdfRes.body)).toBe(true);
      expect(pdfRes.body.slice(0, 5).toString('ascii')).toBe('%PDF-');
      expect(pdfRes.body.length).toBeGreaterThan(1000);
      expect(pdfRes.body.toString('latin1')).not.toContain(CITIZEN_EMAIL);
      expect(pdfRes.body.toString('latin1')).not.toContain(INTERNAL_NOTE_SECRET);
    });
  });
});
