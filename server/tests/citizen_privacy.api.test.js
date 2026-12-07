const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');
const mongoose = require('mongoose');

jest.mock('../src/config/cloudinary', () => ({
  cloudinary: {
    config: jest.fn(),
    uploader: { upload_stream: jest.fn(), destroy: jest.fn() }
  },
  uploadImageStream: jest.fn(),
  deleteImage: jest.fn()
}));

const app = require('../src/app');
const cloudinaryService = require('../src/config/cloudinary');
const { User, UserRoles } = require('../src/modules/users/user.model');
const { IssueReport, SlaStatus } = require('../src/modules/reports/report.model');
const { Department } = require('../src/modules/departments/department.model');
const { Notification } = require('../src/modules/notifications/notification.model');
const { ActivityLog } = require('../src/modules/sla/activity-log.model');
const { ReportComment } = require('../src/modules/discussions/comment.model');
const { ResolutionEvidence } = require('../src/modules/discussions/evidence.model');
const authService = require('../src/modules/auth/auth.service');

const SECRET_CITIZEN_EMAIL = 'private.citizen.pii@example.com';
const VALID_JPEG_BUFFER = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);

describe('Citizen Email Privacy Protection — Security Regression Tests', () => {
  let mongoServer;
  let citizenUser;
  let citizenToken;
  let adminToken;
  let department;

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
      Notification.deleteMany({}),
      ActivityLog.deleteMany({}),
      ReportComment.deleteMany({}),
      ResolutionEvidence.deleteMany({})
    ]);

    const reg = await authService.registerUser({
      name: 'Priya Citizen',
      email: SECRET_CITIZEN_EMAIL,
      password: 'Password123!'
    });
    citizenUser = reg.user;
    citizenToken = reg.token;

    const adm = await authService.registerUser({
      name: 'Console Admin',
      email: 'admin.console@fixmystreet.gov',
      password: 'AdminPassword123!'
    });
    await User.findByIdAndUpdate(adm.user._id, { role: UserRoles.ADMIN });
    const adminDoc = await User.findById(adm.user._id);
    adminToken = authService.generateToken(adminDoc);

    department = await Department.create({
      name: 'Public Works',
      code: 'PWD',
      handledCategories: ['POTHOLE']
    });
  });

  test('all Admin APIs omit citizen email addresses while preserving citizen names', async () => {
    // 1. Citizen submits a report with GPS coordinates
    const createRes = await request(app)
      .post('/api/v1/reports')
      .set('Authorization', `Bearer ${citizenToken}`)
      .send({
        title: 'Privacy Test Pothole',
        category: 'POTHOLE',
        priority: 'HIGH',
        description: 'Deep defect outside library.',
        location: { address: '12 Library Road', latitude: 23.2156, longitude: 72.6369 }
      })
      .expect(201);

    const reportId = createRes.body.data.report._id;

    // Citizen adds a comment (triggers citizen actor in ActivityLog, ReportComment, Notification)
    await request(app)
      .post(`/api/v1/reports/${reportId}/comments`)
      .set('Authorization', `Bearer ${citizenToken}`)
      .send({ body: 'Still hazardous for cyclists.' })
      .expect(201);

    // Admin advances workflow, assigns department, and uploads evidence
    const statusRes = await request(app)
      .patch(`/api/v1/reports/${reportId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'UNDER_REVIEW' })
      .expect(200);
    expect(statusRes.body.data.report.citizen.name).toBe('Priya Citizen');
    expect(statusRes.body.data.report.citizen.email).toBeUndefined();
    expect(JSON.stringify(statusRes.body)).not.toContain(SECRET_CITIZEN_EMAIL);

    await request(app)
      .patch(`/api/v1/reports/${reportId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'VERIFIED' })
      .expect(200);

    const assignRes = await request(app)
      .patch(`/api/v1/reports/${reportId}/assign`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ departmentId: department._id.toString(), assignedWorker: 'Crew 1' })
      .expect(200);
    expect(assignRes.body.data.report.citizen.name).toBe('Priya Citizen');
    expect(assignRes.body.data.report.citizen.email).toBeUndefined();
    expect(JSON.stringify(assignRes.body)).not.toContain(SECRET_CITIZEN_EMAIL);

    cloudinaryService.uploadImageStream.mockResolvedValueOnce({
      secure_url: 'https://res.cloudinary.com/demo/image/upload/v1/fixmystreet/evidence/check.jpg',
      public_id: 'fixmystreet/evidence/check_id'
    });
    await request(app)
      .post(`/api/v1/reports/${reportId}/evidence`)
      .set('Authorization', `Bearer ${adminToken}`)
      .field('evidenceType', 'AFTER')
      .attach('evidence', VALID_JPEG_BUFFER, 'check.jpg')
      .expect(201);

    // Mark report overdue & run SLA escalation so SLA endpoints also return this citizen's report
    await IssueReport.findByIdAndUpdate(reportId, {
      'sla.deadlineAt': new Date(Date.now() - 3 * 60 * 60 * 1000),
      'sla.status': SlaStatus.BREACHED,
      'sla.escalationLevel': 1
    });

    // Check every Admin endpoint
    const listRes = await request(app)
      .get('/api/v1/reports')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(listRes.body.data.reports[0].citizen.name).toBe('Priya Citizen');
    expect(listRes.body.data.reports[0].citizen.email).toBeUndefined();
    expect(JSON.stringify(listRes.body)).not.toContain(SECRET_CITIZEN_EMAIL);

    const detailRes = await request(app)
      .get(`/api/v1/reports/${reportId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(detailRes.body.data.report.citizen.name).toBe('Priya Citizen');
    expect(detailRes.body.data.report.citizen.email).toBeUndefined();
    expect(JSON.stringify(detailRes.body)).not.toContain(SECRET_CITIZEN_EMAIL);

    const mapRes = await request(app)
      .get('/api/v1/reports/map')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(JSON.stringify(mapRes.body)).not.toContain(SECRET_CITIZEN_EMAIL);

    const slaListRes = await request(app)
      .get('/api/v1/sla/reports')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(slaListRes.body.data.reports[0].citizen.name).toBe('Priya Citizen');
    expect(slaListRes.body.data.reports[0].citizen.email).toBeUndefined();
    expect(JSON.stringify(slaListRes.body)).not.toContain(SECRET_CITIZEN_EMAIL);

    const slaDetailRes = await request(app)
      .get(`/api/v1/sla/reports/${reportId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(JSON.stringify(slaDetailRes.body)).not.toContain(SECRET_CITIZEN_EMAIL);

    const slaHistoryRes = await request(app)
      .get('/api/v1/sla/history')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(JSON.stringify(slaHistoryRes.body)).not.toContain(SECRET_CITIZEN_EMAIL);

    const slaReportHistoryRes = await request(app)
      .get(`/api/v1/sla/reports/${reportId}/history`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(JSON.stringify(slaReportHistoryRes.body)).not.toContain(SECRET_CITIZEN_EMAIL);

    const timelineRes = await request(app)
      .get(`/api/v1/reports/${reportId}/timeline`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(timelineRes.body.data.timeline.some((e) => e.actorName === 'Priya Citizen')).toBe(true);
    expect(JSON.stringify(timelineRes.body)).not.toContain(SECRET_CITIZEN_EMAIL);

    const commentsRes = await request(app)
      .get(`/api/v1/reports/${reportId}/comments`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(commentsRes.body.data.comments[0].author.name).toBe('Priya Citizen');
    expect(commentsRes.body.data.comments[0].author.email).toBeUndefined();
    expect(JSON.stringify(commentsRes.body)).not.toContain(SECRET_CITIZEN_EMAIL);

    const evidenceRes = await request(app)
      .get(`/api/v1/reports/${reportId}/evidence`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(JSON.stringify(evidenceRes.body)).not.toContain(SECRET_CITIZEN_EMAIL);

    const notifRes = await request(app)
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(JSON.stringify(notifRes.body)).not.toContain(SECRET_CITIZEN_EMAIL);

    const analyticsRes = await request(app)
      .get('/api/v1/analytics/summary')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(JSON.stringify(analyticsRes.body)).not.toContain(SECRET_CITIZEN_EMAIL);
  });

  test('citizen authentication, DB email retention, and self-profile retrieval continue working normally', async () => {
    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: SECRET_CITIZEN_EMAIL, password: 'Password123!' })
      .expect(200);
    expect(loginRes.body.data.user.email).toBe(SECRET_CITIZEN_EMAIL);

    const profileRes = await request(app)
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${citizenToken}`)
      .expect(200);
    expect(profileRes.body.data.user.email).toBe(SECRET_CITIZEN_EMAIL);

    const dbUser = await User.findById(citizenUser._id);
    expect(dbUser.email).toBe(SECRET_CITIZEN_EMAIL);
  });
});
