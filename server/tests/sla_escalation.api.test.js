const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');
const mongoose = require('mongoose');
const app = require('../src/app');
const { User, UserRoles } = require('../src/modules/users/user.model');
const { IssueReport, ReportPriority, SlaStatus } = require('../src/modules/reports/report.model');
const { Department } = require('../src/modules/departments/department.model');
const { Notification, NotificationEvents } = require('../src/modules/notifications/notification.model');
const { SlaConfig } = require('../src/modules/sla/sla-config.model');
const { ActivityLog, ActivityEventTypes } = require('../src/modules/sla/activity-log.model');
const { SchedulerLock } = require('../src/modules/sla/scheduler-lock.model');
const slaService = require('../src/modules/sla/sla.service');
const slaCalculator = require('../src/modules/sla/sla.calculator');
const authService = require('../src/modules/auth/auth.service');

describe('SLA and Escalation Management — API & Domain Integration Tests', () => {
  let mongoServer;
  let citizen1;
  let citizen1Token;
  let citizen2;
  let citizen2Token;
  let adminUser;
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
      SlaConfig.deleteMany({}),
      ActivityLog.deleteMany({}),
      SchedulerLock.deleteMany({})
    ]);

    const r1 = await authService.registerUser({
      name: 'Citizen One',
      email: 'sla_cit1@example.com',
      password: 'Password123!'
    });
    citizen1 = r1.user;
    citizen1Token = r1.token;

    const r2 = await authService.registerUser({
      name: 'Citizen Two',
      email: 'sla_cit2@example.com',
      password: 'Password123!'
    });
    citizen2 = r2.user;
    citizen2Token = r2.token;

    const adm = await authService.registerUser({
      name: 'SLA Admin',
      email: 'sla_admin@fixmystreet.gov',
      password: 'AdminPassword123!'
    });
    await User.findByIdAndUpdate(adm.user._id, { role: UserRoles.ADMIN });
    adminUser = await User.findById(adm.user._id);
    adminToken = authService.generateToken(adminUser);

    department = await Department.create({
      name: 'Road & Drainage Authority',
      code: 'ROADS',
      handledCategories: ['POTHOLE', 'WATER_LEAKAGE']
    });
  });

  describe('1. Pure SLA Calculator', () => {
    test('calculates category base target adjusted by priority multiplier', () => {
      const cfg = {
        categoryTargets: { WATER_LEAKAGE: 12, POTHOLE: 48 },
        priorityMultipliers: { LOW: 1.5, MEDIUM: 1.0, HIGH: 0.5, CRITICAL: 0.25 }
      };

      expect(slaCalculator.calculateTargetHours(cfg, 'WATER_LEAKAGE', 'CRITICAL')).toBe(3);
      expect(slaCalculator.calculateTargetHours(cfg, 'POTHOLE', 'HIGH')).toBe(24);
      expect(slaCalculator.calculateTargetHours(cfg, 'POTHOLE', 'LOW')).toBe(72);
    });

    test('evaluates ON_TRACK, AT_RISK, BREACHED, and RESOLVED accurately', () => {
      const cfg = { atRiskThresholdPercent: 25 };
      const now = new Date('2026-12-01T12:00:00Z');

      // 10h target -> 25% remaining threshold is 2.5h
      const onTrackReport = {
        status: 'SUBMITTED',
        sla: { targetHours: 10, deadlineAt: new Date('2026-12-01T18:00:00Z') } // 6h left
      };
      const atRiskReport = {
        status: 'IN_PROGRESS',
        sla: { targetHours: 10, deadlineAt: new Date('2026-12-01T14:00:00Z') } // 2h left <= 2.5h
      };
      const breachedReport = {
        status: 'ASSIGNED',
        sla: { targetHours: 10, deadlineAt: new Date('2026-12-01T11:30:00Z') } // -0.5h overdue
      };
      const resolvedReport = {
        status: 'RESOLVED',
        sla: { targetHours: 10, deadlineAt: new Date('2026-12-01T10:00:00Z') }
      };

      expect(slaCalculator.evaluateSlaStatus(onTrackReport, cfg, now)).toBe(SlaStatus.ON_TRACK);
      expect(slaCalculator.evaluateSlaStatus(atRiskReport, cfg, now)).toBe(SlaStatus.AT_RISK);
      expect(slaCalculator.evaluateSlaStatus(breachedReport, cfg, now)).toBe(SlaStatus.BREACHED);
      expect(slaCalculator.evaluateSlaStatus(resolvedReport, cfg, now)).toBe(SlaStatus.RESOLVED);
    });
  });

  describe('2. Report Creation, Preservation Across Updates, and Resolution SLA Outcome', () => {
    test('assigns priority & SLA deadline on creation and ignores client-injected sla overrides', async () => {
      const res = await request(app)
        .post('/api/v1/reports')
        .set('Authorization', `Bearer ${citizen1Token}`)
        .send({
          title: 'Burst Water Main on Elm St',
          category: 'WATER_LEAKAGE',
          priority: ReportPriority.CRITICAL,
          description: 'Clean water flooding intersection for two blocks.',
          location: { address: 'Elm St & 4th Ave' },
          sla: { targetHours: 9999, escalationLevel: 3 }
        });

      expect(res.status).toBe(201);
      const report = res.body.data.report;
      expect(report.priority).toBe('CRITICAL');
      // Default WATER_LEAKAGE=12h * CRITICAL=0.25 -> 3h
      expect(report.sla.targetHours).toBe(3);
      expect(report.sla.status).toBe('ON_TRACK');
      expect(new Date(report.sla.deadlineAt).getTime()).toBeGreaterThan(Date.now());
      // Sanitized for non-admin response
      expect(report.sla.escalationLevel).toBeUndefined();

      const logs = await ActivityLog.find({ report: report._id });
      expect(logs.some((l) => l.eventType === ActivityEventTypes.SLA_ASSIGNED)).toBe(true);
    });

    test('preserves original deadlineAt across status transitions and department assignment', async () => {
      const createRes = await request(app)
        .post('/api/v1/reports')
        .set('Authorization', `Bearer ${citizen1Token}`)
        .send({
          title: 'Hazardous Pothole Near School',
          category: 'POTHOLE',
          description: 'Large crater outside school crosswalk.',
          location: { address: 'Oak Ave Crossing' }
        });

      const reportId = createRes.body.data.report._id;
      const originalDeadline = createRes.body.data.report.sla.deadlineAt;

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
        .send({ departmentId: department._id.toString(), workerName: 'Field Crew A' })
        .expect(200);

      await request(app)
        .patch(`/api/v1/reports/${reportId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'IN_PROGRESS' })
        .expect(200);

      const resolveRes = await request(app)
        .patch(`/api/v1/reports/${reportId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'RESOLVED', resolutionNotes: 'Resurfaced asphalt patch.' })
        .expect(200);

      const resolvedReport = resolveRes.body.data.report;
      expect(new Date(resolvedReport.sla.deadlineAt).toISOString()).toBe(
        new Date(originalDeadline).toISOString()
      );
      expect(resolvedReport.sla.status).toBe(SlaStatus.RESOLVED);
      expect(resolvedReport.sla.resolvedWithinSla).toBe(true);
      expect(resolvedReport.sla.resolvedAt).toBeTruthy();

      const logs = await ActivityLog.find({ report: reportId });
      expect(logs.some((l) => l.eventType === ActivityEventTypes.SLA_RESOLVED)).toBe(true);
    });
  });

  describe('3. Automatic Escalation Scheduler & Idempotency', () => {
    test('detects at-risk, escalates overdue reports step-by-step without duplicate notifications, and ignores resolved/rejected', async () => {
      const baseNow = new Date('2026-12-05T12:00:00Z');

      const atRiskDoc = await IssueReport.create({
        title: 'Approaching Streetlight SLA',
        description: 'Dim lamp near bus shelter.',
        category: 'STREETLIGHT',
        priority: 'MEDIUM',
        status: 'VERIFIED',
        location: { address: 'Bus Stop 9' },
        citizen: citizen1._id,
        sla: {
          targetHours: 20,
          deadlineAt: new Date(baseNow.getTime() + 2 * 60 * 60 * 1000), // 2h remaining of 20h = 10% <= 25%
          status: SlaStatus.ON_TRACK,
          escalationLevel: 0
        }
      });

      const overdueDoc = await IssueReport.create({
        title: 'Severely Overdue Water Leak',
        description: 'Broken valve continuously wasting water.',
        category: 'WATER_LEAKAGE',
        priority: 'HIGH',
        status: 'IN_PROGRESS',
        location: { address: 'Maple Rd' },
        citizen: citizen1._id,
        sla: {
          targetHours: 10,
          deadlineAt: new Date(baseNow.getTime() - 2 * 60 * 60 * 1000), // 2h overdue -> Level 1
          status: SlaStatus.ON_TRACK,
          escalationLevel: 0
        }
      });

      const resolvedPastDoc = await IssueReport.create({
        title: 'Already Resolved Late Report',
        description: 'Already repaired previously.',
        category: 'GARBAGE',
        status: 'RESOLVED',
        location: { address: 'Market Lane' },
        citizen: citizen1._id,
        sla: {
          targetHours: 24,
          deadlineAt: new Date(baseNow.getTime() - 48 * 60 * 60 * 1000),
          status: SlaStatus.RESOLVED,
          resolvedWithinSla: false,
          escalationLevel: 0
        }
      });

      const rejectedPastDoc = await IssueReport.create({
        title: 'Rejected Report',
        description: 'Out of municipal boundaries.',
        category: 'POTHOLE',
        status: 'REJECTED',
        rejectionReason: 'Private property driveway',
        location: { address: 'Private Rd' },
        citizen: citizen1._id,
        sla: {
          targetHours: 48,
          deadlineAt: new Date(baseNow.getTime() - 48 * 60 * 60 * 1000),
          status: SlaStatus.ON_TRACK,
          escalationLevel: 0
        }
      });

      // Run 1 at baseNow (overdueDoc is 2h past deadline -> Level 1)
      const cycle1 = await slaService.runEscalationCycle(baseNow);
      expect(cycle1.skipped).toBe(false);
      expect(cycle1.markedAtRisk).toBe(1);
      expect(cycle1.breached).toBe(1);
      expect(cycle1.escalated).toBe(1);

      const refreshedAtRisk = await IssueReport.findById(atRiskDoc._id);
      expect(refreshedAtRisk.sla.status).toBe(SlaStatus.AT_RISK);
      expect(refreshedAtRisk.sla.atRiskNotifiedAt).toBeTruthy();

      const refreshedOverdue1 = await IssueReport.findById(overdueDoc._id);
      expect(refreshedOverdue1.sla.status).toBe(SlaStatus.BREACHED);
      expect(refreshedOverdue1.sla.escalationLevel).toBe(1);

      const refreshedResolved = await IssueReport.findById(resolvedPastDoc._id);
      const refreshedRejected = await IssueReport.findById(rejectedPastDoc._id);
      expect(refreshedResolved.sla.escalationLevel).toBe(0);
      expect(refreshedRejected.sla.escalationLevel).toBe(0);

      const notifCountAfterRun1 = await Notification.countDocuments({ recipient: adminUser._id });
      // 1 AT_RISK + 1 ESCALATED
      expect(notifCountAfterRun1).toBe(2);

      // Run 2 immediately at same time -> idempotent, ZERO new notifications or escalations
      const cycle2 = await slaService.runEscalationCycle(new Date(baseNow.getTime() + 5 * 60 * 1000));
      expect(cycle2.markedAtRisk).toBe(0);
      expect(cycle2.breached).toBe(0);
      expect(cycle2.escalated).toBe(0);
      const notifCountAfterRun2 = await Notification.countDocuments({ recipient: adminUser._id });
      expect(notifCountAfterRun2).toBe(2);

      // Run 3 at +26h overdue -> overdueDoc escalates Level 1 -> Level 3, and atRiskDoc (24h past deadline) also reaches Level 3
      const cycle3 = await slaService.runEscalationCycle(new Date(baseNow.getTime() + 26 * 60 * 60 * 1000));
      expect(cycle3.escalated).toBe(2);
      const refreshedOverdue3 = await IssueReport.findById(overdueDoc._id);
      expect(refreshedOverdue3.sla.escalationLevel).toBe(3);

      // Run 4 immediately at +26h -> zero additional escalations
      const cycle4 = await slaService.runEscalationCycle(new Date(baseNow.getTime() + 26 * 60 * 60 * 1000));
      expect(cycle4.escalated).toBe(0);

      const escalations = await Notification.find({
        recipient: adminUser._id,
        event: NotificationEvents.SLA_ESCALATED
      });
      expect(escalations).toHaveLength(3); // overdueDoc Level 1 + overdueDoc Level 3 + atRiskDoc Level 3
    });

    test('skips escalation cycle when another active distributed lock is present', async () => {
      const now = new Date();
      await SchedulerLock.create({
        _id: 'sla-escalation-runner',
        lockedBy: 'another-instance:9999',
        lockedUntil: new Date(now.getTime() + 60000)
      });

      const res = await slaService.runEscalationCycle(now);
      expect(res.skipped).toBe(true);
      expect(res.reason).toMatch(/Lock held/i);
    });
  });

  describe('4. RBAC Authorization, Citizen Sanitization, Config & Acknowledgement APIs', () => {
    test('denies citizen access to admin SLA endpoints and blocks cross-citizen SLA details (IDOR)', async () => {
      const createRes = await request(app)
        .post('/api/v1/reports')
        .set('Authorization', `Bearer ${citizen1Token}`)
        .send({
          title: 'Citizen 1 Garbage Overflow',
          category: 'GARBAGE',
          priority: 'HIGH',
          description: 'Overflowing bin blocking sidewalk.',
          location: { address: 'North Plaza' }
        })
        .expect(201);

      const reportId = createRes.body.data.report._id;

      // Citizens rejected from all admin SLA endpoints
      await request(app).get('/api/v1/sla/config').set('Authorization', `Bearer ${citizen1Token}`).expect(403);
      await request(app).patch('/api/v1/sla/config').set('Authorization', `Bearer ${citizen1Token}`).send({ atRiskThresholdPercent: 20 }).expect(403);
      await request(app).get('/api/v1/sla/stats').set('Authorization', `Bearer ${citizen1Token}`).expect(403);
      await request(app).get('/api/v1/sla/reports').set('Authorization', `Bearer ${citizen1Token}`).expect(403);
      await request(app).get('/api/v1/sla/history').set('Authorization', `Bearer ${citizen1Token}`).expect(403);
      await request(app).get(`/api/v1/sla/reports/${reportId}/history`).set('Authorization', `Bearer ${citizen1Token}`).expect(403);
      await request(app).patch(`/api/v1/sla/reports/${reportId}/acknowledge`).set('Authorization', `Bearer ${citizen1Token}`).send({ note: 'Try' }).expect(403);
      await request(app).post('/api/v1/sla/escalate/run').set('Authorization', `Bearer ${citizen1Token}`).expect(403);

      // Citizen 2 cannot access Citizen 1 report SLA details
      await request(app)
        .get(`/api/v1/sla/reports/${reportId}`)
        .set('Authorization', `Bearer ${citizen2Token}`)
        .expect(403);

      // Citizen 1 can access their own report SLA details without internal escalation fields
      const ownSlaRes = await request(app)
        .get(`/api/v1/sla/reports/${reportId}`)
        .set('Authorization', `Bearer ${citizen1Token}`)
        .expect(200);

      expect(ownSlaRes.body.data.slaDetails.sla.deadlineAt).toBeTruthy();
      expect(ownSlaRes.body.data.slaDetails.sla.escalationLevel).toBeUndefined();
      expect(ownSlaRes.body.data.slaDetails.sla.escalationHistory).toBeUndefined();
    });

    test('admin can update SLA policy, inspect stats/history, trigger escalation, and acknowledge escalation', async () => {
      // Update config as admin
      const cfgRes = await request(app)
        .patch('/api/v1/sla/config')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          categoryTargets: { POTHOLE: 10 },
          atRiskThresholdPercent: 30
        })
        .expect(200);

      expect(cfgRes.body.data.config.categoryTargets.POTHOLE).toBe(10);
      expect(cfgRes.body.data.config.atRiskThresholdPercent).toBe(30);

      // Strict Zod validation rejects unknown fields
      await request(app)
        .patch('/api/v1/sla/config')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ maliciousField: true })
        .expect(400);

      // Create overdue report directly so trigger escalates it
      const overdueReport = await IssueReport.create({
        title: 'Escalated Streetlight Failure',
        description: 'Entire street without lighting.',
        category: 'STREETLIGHT',
        priority: 'CRITICAL',
        status: 'VERIFIED',
        location: { address: 'Industrial Ave' },
        citizen: citizen1._id,
        sla: {
          targetHours: 9,
          deadlineAt: new Date(Date.now() - 14 * 60 * 60 * 1000), // 14h overdue -> Level 2 (>= 12h)
          status: SlaStatus.ON_TRACK,
          escalationLevel: 0
        }
      });

      const runRes = await request(app)
        .post('/api/v1/sla/escalate/run')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(runRes.body.data.summary.escalated).toBe(1);

      // Acknowledge escalated report
      const ackRes = await request(app)
        .patch(`/api/v1/sla/reports/${overdueReport._id}/acknowledge`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ note: 'Emergency crew dispatched immediately.' })
        .expect(200);

      expect(ackRes.body.data.report.sla.escalationAckNote).toBe('Emergency crew dispatched immediately.');
      expect(ackRes.body.data.report.sla.escalationAcknowledgedAt).toBeTruthy();

      // Stats and history endpoints reflect updated counts and logs
      const statsRes = await request(app)
        .get('/api/v1/sla/stats')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(statsRes.body.data.stats.breached).toBe(1);
      expect(statsRes.body.data.stats.byEscalationLevel.level2).toBe(1);

      const historyRes = await request(app)
        .get(`/api/v1/sla/reports/${overdueReport._id}/history`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      const eventTypes = historyRes.body.data.logs.map((l) => l.eventType);
      expect(eventTypes).toContain(ActivityEventTypes.SLA_BREACHED);
      expect(eventTypes).toContain(ActivityEventTypes.SLA_ESCALATED);
      expect(eventTypes).toContain(ActivityEventTypes.ESCALATION_ACKNOWLEDGED);

      const globalHistoryRes = await request(app)
        .get('/api/v1/sla/history')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(globalHistoryRes.body.data.logs.some((l) => l.eventType === ActivityEventTypes.SLA_CONFIG_UPDATED)).toBe(true);
    });
  });
});
