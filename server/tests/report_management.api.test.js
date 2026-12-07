const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');
const mongoose = require('mongoose');
const app = require('../src/app');
const { User, UserRoles } = require('../src/modules/users/user.model');
const { IssueReport, SlaStatus } = require('../src/modules/reports/report.model');
const { Department } = require('../src/modules/departments/department.model');
const { Notification } = require('../src/modules/notifications/notification.model');
const { ActivityLog, ActivityEventTypes } = require('../src/modules/sla/activity-log.model');
const authService = require('../src/modules/auth/auth.service');

describe('Department Assignment & Inline Status Management — API Regression Tests', () => {
  let mongoServer;
  let citizenUser;
  let citizenToken;
  let adminToken;
  let deptA;
  let deptB;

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
      ActivityLog.deleteMany({})
    ]);

    const cit = await authService.registerUser({
      name: 'Report Citizen',
      email: 'rm_cit@example.com',
      password: 'Password123!'
    });
    citizenUser = cit.user;
    citizenToken = cit.token;

    const adm = await authService.registerUser({
      name: 'Report Admin',
      email: 'rm_admin@fixmystreet.gov',
      password: 'AdminPassword123!'
    });
    await User.findByIdAndUpdate(adm.user._id, { role: UserRoles.ADMIN });
    const adminDoc = await User.findById(adm.user._id);
    adminToken = authService.generateToken(adminDoc);

    deptA = await Department.create({
      name: 'Public Works Department',
      code: 'PWD',
      handledCategories: ['POTHOLE']
    });
    deptB = await Department.create({
      name: 'Water Supply & Sewerage',
      code: 'WSS',
      handledCategories: ['WATER_LEAKAGE']
    });
  });

  async function createVerifiedReport() {
    const createRes = await request(app)
      .post('/api/v1/reports')
      .set('Authorization', `Bearer ${citizenToken}`)
      .send({
        title: 'Broken Drain Cover on 5th Ave',
        category: 'POTHOLE',
        priority: 'HIGH',
        description: 'Heavy metal grate collapsed near crosswalk.',
        location: { address: '5th Avenue' }
      })
      .expect(201);

    const reportId = createRes.body.data.report._id;

    await request(app)
      .patch(`/api/v1/reports/${reportId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'UNDER_REVIEW' })
      .expect(200);

    await request(app)
      .patch(`/api/v1/reports/${reportId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'VERIFIED' })
      .expect(200);

    return reportId;
  }

  describe('1. Department Assignment Fixes & Validation', () => {
    test('admin assigns department without optional worker name (including empty string) and persists in MongoDB', async () => {
      const reportId = await createVerifiedReport();

      // Empty string assignedWorker used to fail Zod min(2) validation
      const assignRes = await request(app)
        .patch(`/api/v1/reports/${reportId}/assign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ departmentId: deptA._id.toString(), assignedWorker: '' })
        .expect(200);

      expect(assignRes.body.data.report.status).toBe('ASSIGNED');

      const dbReport = await IssueReport.findById(reportId);
      expect(dbReport.assignedDepartment.toString()).toBe(deptA._id.toString());
      expect(dbReport.status).toBe('ASSIGNED');

      const logs = await ActivityLog.find({
        report: reportId,
        eventType: ActivityEventTypes.DEPARTMENT_ASSIGNED
      });
      expect(logs).toHaveLength(1);
      expect(logs[0].newValue).toBe('Public Works Department');
    });

    test('admin changes existing department assignment and avoids duplicate logs when department is unchanged', async () => {
      const reportId = await createVerifiedReport();

      // First assignment to Dept A
      await request(app)
        .patch(`/api/v1/reports/${reportId}/assign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ departmentId: deptA._id.toString() })
        .expect(200);

      // Duplicate submission with identical Dept A must not create duplicate DEPARTMENT_ASSIGNED log
      await request(app)
        .patch(`/api/v1/reports/${reportId}/assign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ departmentId: deptA._id.toString() })
        .expect(200);

      const logsAfterRepeat = await ActivityLog.find({
        report: reportId,
        eventType: ActivityEventTypes.DEPARTMENT_ASSIGNED
      });
      expect(logsAfterRepeat).toHaveLength(1);

      // Reassign to Dept B -> updates DB and records new DEPARTMENT_ASSIGNED event
      await request(app)
        .patch(`/api/v1/reports/${reportId}/assign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ departmentId: deptB._id.toString(), assignedWorker: 'Crew Bravo' })
        .expect(200);

      const dbReport = await IssueReport.findById(reportId);
      expect(dbReport.assignedDepartment.toString()).toBe(deptB._id.toString());
      expect(dbReport.assignedWorker).toBe('Crew Bravo');

      const logsAfterChange = await ActivityLog.find({
        report: reportId,
        eventType: ActivityEventTypes.DEPARTMENT_ASSIGNED
      });
      expect(logsAfterChange).toHaveLength(2);
      expect(logsAfterChange[1].previousValue).toBe('Public Works Department');
      expect(logsAfterChange[1].newValue).toBe('Water Supply & Sewerage');
    });

    test('rejects invalid department ID format (400), nonexistent department (404), and citizen requests (403)', async () => {
      const reportId = await createVerifiedReport();

      await request(app)
        .patch(`/api/v1/reports/${reportId}/assign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ departmentId: 'not-a-valid-objectid' })
        .expect(400);

      await request(app)
        .patch(`/api/v1/reports/${reportId}/assign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ departmentId: new mongoose.Types.ObjectId().toString() })
        .expect(404);

      await request(app)
        .patch(`/api/v1/reports/${reportId}/assign`)
        .set('Authorization', `Bearer ${citizenToken}`)
        .send({ departmentId: deptA._id.toString() })
        .expect(403);
    });
  });

  describe('2. Inline Status Workflow, Notifications & SLA Consistency', () => {
    test('updates statuses step-by-step, rejects invalid transition, blocks citizen, and preserves SLA outcome', async () => {
      const createRes = await request(app)
        .post('/api/v1/reports')
        .set('Authorization', `Bearer ${citizenToken}`)
        .send({
          title: 'Overflowing Curb Inlet',
          category: 'WATER_LEAKAGE',
          priority: 'CRITICAL',
          description: 'Road flooded after morning supply.',
          location: { address: 'Station Cross' }
        })
        .expect(201);

      const reportId = createRes.body.data.report._id;
      const originalDeadline = createRes.body.data.report.sla.deadlineAt;

      // Citizen cannot update status
      await request(app)
        .patch(`/api/v1/reports/${reportId}/status`)
        .set('Authorization', `Bearer ${citizenToken}`)
        .send({ status: 'UNDER_REVIEW' })
        .expect(403);

      // Invalid direct jump SUBMITTED -> RESOLVED rejected
      await request(app)
        .patch(`/api/v1/reports/${reportId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'RESOLVED' })
        .expect(400);

      // Valid workflow transitions + department assignment
      await request(app)
        .patch(`/api/v1/reports/${reportId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'UNDER_REVIEW' })
        .expect(200);

      await request(app)
        .patch(`/api/v1/reports/${reportId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'VERIFIED' })
        .expect(200);

      await request(app)
        .patch(`/api/v1/reports/${reportId}/assign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ departmentId: deptB._id.toString() })
        .expect(200);

      await request(app)
        .patch(`/api/v1/reports/${reportId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'IN_PROGRESS' })
        .expect(200);

      const resolveRes = await request(app)
        .patch(`/api/v1/reports/${reportId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'RESOLVED', resolutionNotes: 'Cleared blockage and flushed line.' })
        .expect(200);

      expect(resolveRes.body.data.report.status).toBe('RESOLVED');
      expect(resolveRes.body.data.report.sla.status).toBe(SlaStatus.RESOLVED);
      expect(resolveRes.body.data.report.sla.resolvedWithinSla).toBe(true);
      expect(new Date(resolveRes.body.data.report.sla.deadlineAt).toISOString()).toBe(
        new Date(originalDeadline).toISOString()
      );

      const citizenNotifs = await Notification.find({ recipient: citizenUser._id });
      expect(citizenNotifs.length).toBeGreaterThanOrEqual(5);

      const logs = await ActivityLog.find({ report: reportId });
      const types = logs.map((l) => l.eventType);
      expect(types).toContain(ActivityEventTypes.REPORT_VERIFIED);
      expect(types).toContain(ActivityEventTypes.DEPARTMENT_ASSIGNED);
      expect(types).toContain(ActivityEventTypes.WORK_STARTED);
      expect(types).toContain(ActivityEventTypes.REPORT_RESOLVED);
      expect(types).toContain(ActivityEventTypes.SLA_RESOLVED);
    });
  });
});
