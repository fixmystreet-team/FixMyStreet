const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');
const mongoose = require('mongoose');
const app = require('../src/app');
const { User, UserRoles } = require('../src/modules/users/user.model');
const { IssueReport, SlaStatus } = require('../src/modules/reports/report.model');
const { Notification, NotificationEvents } = require('../src/modules/notifications/notification.model');
const { SlaConfig } = require('../src/modules/sla/sla-config.model');
const { ActivityLog, ActivityEventTypes } = require('../src/modules/sla/activity-log.model');
const { SchedulerLock } = require('../src/modules/sla/scheduler-lock.model');
const slaService = require('../src/modules/sla/sla.service');
const { resolveIntervalMs } = require('../src/modules/sla/sla.scheduler');
const authService = require('../src/modules/auth/auth.service');

describe('Existing SLA Recalculation & Legacy SLA Backfill — Integration Tests', () => {
  let mongoServer;
  let citizenUser;
  let citizenToken;
  let adminUser;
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
    await Promise.all([
      User.deleteMany({}),
      IssueReport.deleteMany({}),
      Notification.deleteMany({}),
      SlaConfig.deleteMany({}),
      ActivityLog.deleteMany({}),
      SchedulerLock.deleteMany({})
    ]);

    const cRes = await authService.registerUser({
      name: 'Harshal Citizen',
      email: 'recalc_cit@example.com',
      password: 'Password123!'
    });
    citizenUser = cRes.user;
    citizenToken = cRes.token;

    const adm = await authService.registerUser({
      name: 'Harshal Admin',
      email: 'recalc_admin@fixmystreet.gov',
      password: 'AdminPassword123!'
    });
    await User.findByIdAndUpdate(adm.user._id, { role: UserRoles.ADMIN });
    adminUser = await User.findById(adm.user._id);
    adminToken = authService.generateToken(adminUser);
  });

  test('rejects unauthenticated (401), citizen (403), and unknown body fields (400)', async () => {
    await request(app).post('/api/v1/sla/recalculate').send({}).expect(401);

    await request(app)
      .post('/api/v1/sla/recalculate')
      .set('Authorization', `Bearer ${citizenToken}`)
      .send({})
      .expect(403);

    await request(app)
      .post('/api/v1/sla/recalculate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ unexpectedFlag: true })
      .expect(400);
  });

  test('recalculates active complaints from original createdAt, backfills legacy null deadlines, excludes resolved/rejected, preserves history, and is idempotent', async () => {
    const now = Date.now();
    const hoursAgo = (h) => new Date(now - h * 3600000);

    // 1. Active POTHOLE / MEDIUM created 10h ago with old 48h deadline
    // When POTHOLE target is lowered to 4h -> 10h ago + 4h = 6h past -> becomes BREACHED
    const activeOldDeadlineCreated = hoursAgo(10);
    const oldDeadline = new Date(activeOldDeadlineCreated.getTime() + 48 * 3600000);
    const activeReport = await IssueReport.create({
      title: 'Existing Active Pothole',
      description: 'Pothole originally given 48h target.',
      category: 'POTHOLE',
      priority: 'MEDIUM',
      status: 'IN_PROGRESS',
      location: { address: 'Main St 1' },
      citizen: citizenUser._id,
      createdAt: activeOldDeadlineCreated,
      sla: {
        targetHours: 48,
        deadlineAt: oldDeadline,
        status: SlaStatus.ON_TRACK,
        escalationLevel: 1,
        escalationAckNote: 'Prior supervisory note preserved'
      }
    });

    // 2. Active GARBAGE / HIGH created 9h ago; GARBAGE=20h * HIGH=0.5 => 10h target -> 1h left (10% <= 25%) => AT_RISK
    const nearDeadlineCreated = hoursAgo(9);
    const nearDeadlineReport = await IssueReport.create({
      title: 'Near Deadline Garbage Dump',
      description: 'Bin approaching revised deadline.',
      category: 'GARBAGE',
      priority: 'HIGH',
      status: 'VERIFIED',
      location: { address: 'Market Lane' },
      citizen: citizenUser._id,
      createdAt: nearDeadlineCreated,
      sla: {
        targetHours: 48,
        deadlineAt: new Date(nearDeadlineCreated.getTime() + 48 * 3600000),
        status: SlaStatus.ON_TRACK
      }
    });

    // 3. Legacy active STREETLIGHT complaint with deadlineAt: null created 20h ago (target 12h -> BREACHED)
    const legacyCreated = hoursAgo(20);
    const legacyReport = await IssueReport.create({
      title: 'Legacy Unbaselined Streetlight',
      description: 'Seeded or pre-SLA report without deadlineAt.',
      category: 'STREETLIGHT',
      priority: 'MEDIUM',
      status: 'SUBMITTED',
      location: { address: 'Station Road' },
      citizen: citizenUser._id,
      createdAt: legacyCreated,
      sla: { status: SlaStatus.ON_TRACK, deadlineAt: null, escalationLevel: 0 }
    });

    // 4. RESOLVED report must remain completely untouched
    const resolvedCreated = hoursAgo(30);
    const resolvedOriginalDeadline = new Date(resolvedCreated.getTime() + 48 * 3600000);
    const resolvedReport = await IssueReport.create({
      title: 'Completed Repair',
      description: 'Already resolved earlier.',
      category: 'POTHOLE',
      priority: 'MEDIUM',
      status: 'RESOLVED',
      location: { address: 'Park Ave' },
      citizen: citizenUser._id,
      createdAt: resolvedCreated,
      sla: {
        targetHours: 48,
        deadlineAt: resolvedOriginalDeadline,
        status: SlaStatus.RESOLVED,
        resolvedWithinSla: true
      }
    });

    // 5. REJECTED report must remain completely untouched
    const rejectedReport = await IssueReport.create({
      title: 'Out of Jurisdiction Issue',
      description: 'Private road issue rejected earlier.',
      category: 'POTHOLE',
      priority: 'MEDIUM',
      status: 'REJECTED',
      rejectionReason: 'Private lane',
      location: { address: 'Private Villa' },
      citizen: citizenUser._id,
      createdAt: hoursAgo(25),
      sla: { targetHours: 48, deadlineAt: null, status: SlaStatus.ON_TRACK }
    });

    // Admin updates SLA configuration (POTHOLE: 4h, GARBAGE: 20h, STREETLIGHT: 12h, atRiskThresholdPercent: 25)
    await request(app)
      .patch('/api/v1/sla/config')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        categoryTargets: { POTHOLE: 4, GARBAGE: 20, STREETLIGHT: 12 },
        atRiskThresholdPercent: 25
      })
      .expect(200);

    // Execute explicit recalculation endpoint
    const recalcRes = await request(app)
      .post('/api/v1/sla/recalculate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Shortened civic response targets' })
      .expect(200);

    const summary = recalcRes.body.data.summary;
    expect(summary.updatedCount).toBe(2); // activeReport + nearDeadlineReport
    expect(summary.backfilledCount).toBe(1); // legacyReport
    expect(summary.skippedCount).toBe(0);
    expect(summary.failedCount).toBe(0);

    // Verify activeReport: createdAt-based deadline (10h ago + 4h), BREACHED, original SLA & escalation history preserved
    const dbActive = await IssueReport.findById(activeReport._id);
    expect(dbActive.sla.targetHours).toBe(4);
    expect(dbActive.sla.deadlineAt.getTime()).toBe(activeOldDeadlineCreated.getTime() + 4 * 3600000);
    expect(dbActive.sla.status).toBe(SlaStatus.BREACHED);
    expect(dbActive.sla.breachedAt).toBeTruthy();
    expect(dbActive.sla.escalationLevel).toBe(1);
    expect(dbActive.sla.escalationAckNote).toBe('Prior supervisory note preserved');
    expect(dbActive.createdAt.getTime()).toBe(activeOldDeadlineCreated.getTime());
    expect(dbActive.sla.history).toHaveLength(1);
    expect(dbActive.sla.history[0]).toMatchObject({
      type: 'RECALCULATION',
      previousTargetHours: 48,
      newTargetHours: 4,
      previousStatus: SlaStatus.ON_TRACK,
      newStatus: SlaStatus.BREACHED,
      reason: 'Shortened civic response targets'
    });
    expect(new Date(dbActive.sla.history[0].previousDeadlineAt).getTime()).toBe(oldDeadline.getTime());

    // Verify nearDeadlineReport became AT_RISK (20h * 0.5 = 10h, 1h left <= 2.5h)
    const dbNear = await IssueReport.findById(nearDeadlineReport._id);
    expect(dbNear.sla.targetHours).toBe(10);
    expect(dbNear.sla.status).toBe(SlaStatus.AT_RISK);

    // Verify legacyReport backfilled cleanly with LEGACY_BACKFILL type and null previous deadline
    const dbLegacy = await IssueReport.findById(legacyReport._id);
    expect(dbLegacy.sla.targetHours).toBe(12);
    expect(dbLegacy.sla.deadlineAt.getTime()).toBe(legacyCreated.getTime() + 12 * 3600000);
    expect(dbLegacy.sla.status).toBe(SlaStatus.BREACHED);
    expect(dbLegacy.sla.history).toHaveLength(1);
    expect(dbLegacy.sla.history[0].type).toBe('LEGACY_BACKFILL');
    expect(dbLegacy.sla.history[0].previousDeadlineAt).toBeNull();

    // Verify RESOLVED and REJECTED were excluded and untouched
    const dbResolved = await IssueReport.findById(resolvedReport._id);
    expect(dbResolved.sla.targetHours).toBe(48);
    expect(dbResolved.sla.status).toBe(SlaStatus.RESOLVED);
    expect(dbResolved.sla.history).toHaveLength(0);

    const dbRejected = await IssueReport.findById(rejectedReport._id);
    expect(dbRejected.sla.deadlineAt).toBeNull();
    expect(dbRejected.sla.history).toHaveLength(0);

    // Verify Citizen API does NOT expose internal sla.history or policy metadata
    const citizenReportRes = await request(app)
      .get(`/api/v1/reports/${activeReport._id}`)
      .set('Authorization', `Bearer ${citizenToken}`)
      .expect(200);
    expect(citizenReportRes.body.data.report.sla.history).toBeUndefined();
    expect(citizenReportRes.body.data.report.sla.recalculatedAt).toBeUndefined();
    expect(citizenReportRes.body.data.report.sla.targetHours).toBe(4);

    // Verify ActivityLog records SLA_DEADLINE_CHANGED & SLA_RECALCULATED
    const deadlineLogs = await ActivityLog.find({
      report: activeReport._id,
      eventType: ActivityEventTypes.SLA_DEADLINE_CHANGED
    });
    expect(deadlineLogs).toHaveLength(1);
    const recalcSummaryLogs = await ActivityLog.find({
      eventType: ActivityEventTypes.SLA_RECALCULATED
    });
    expect(recalcSummaryLogs).toHaveLength(1);

    // Repeated recalculation with unchanged config is idempotent -> skips all 3 without duplicate history
    const repeatRes = await request(app)
      .post('/api/v1/sla/recalculate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({})
      .expect(200);
    expect(repeatRes.body.data.summary.updatedCount).toBe(0);
    expect(repeatRes.body.data.summary.backfilledCount).toBe(0);
    expect(repeatRes.body.data.summary.skippedCount).toBe(3);
    const dbActiveAfterRepeat = await IssueReport.findById(activeReport._id);
    expect(dbActiveAfterRepeat.sla.history).toHaveLength(1);

    // Manual escalation immediately picks up recalculated/backfilled BREACHED reports (legacyReport escalated 0 -> 1)
    const escRes = await request(app)
      .post('/api/v1/sla/escalate/run')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(escRes.body.data.summary.escalated).toBeGreaterThanOrEqual(1);
    const escalatedLegacy = await IssueReport.findById(legacyReport._id);
    expect(escalatedLegacy.sla.escalationLevel).toBe(1);
    const escNotifs = await Notification.find({
      report: legacyReport._id,
      event: NotificationEvents.SLA_ESCALATED
    });
    expect(escNotifs).toHaveLength(1);
  });

  test('handles partial batch failures gracefully without losing other updated reports', async () => {
    const r1 = await IssueReport.create({
      title: 'Batch Report 1',
      description: 'First report in batch.',
      category: 'POTHOLE',
      priority: 'MEDIUM',
      status: 'SUBMITTED',
      location: { address: 'Batch St 1' },
      citizen: citizenUser._id,
      sla: { targetHours: 48, deadlineAt: new Date(Date.now() + 48 * 3600000), status: SlaStatus.ON_TRACK }
    });
    const r2 = await IssueReport.create({
      title: 'Batch Report 2',
      description: 'Second report in batch.',
      category: 'GARBAGE',
      priority: 'MEDIUM',
      status: 'SUBMITTED',
      location: { address: 'Batch St 2' },
      citizen: citizenUser._id,
      sla: { targetHours: 24, deadlineAt: new Date(Date.now() + 24 * 3600000), status: SlaStatus.ON_TRACK }
    });

    await request(app)
      .patch('/api/v1/sla/config')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ categoryTargets: { POTHOLE: 12, GARBAGE: 10 }, schedulerIntervalMinutes: 15 })
      .expect(200);

    // Inject transient failure for r1 only
    const originalSave = slaService.saveRecalculatedReport.bind(slaService);
    const saveSpy = jest
      .spyOn(slaService, 'saveRecalculatedReport')
      .mockImplementation(async (doc) => {
        if (doc._id.toString() === r1._id.toString()) {
          throw new Error('Simulated DB write error on report 1');
        }
        return originalSave(doc);
      });

    try {
      const res = await request(app)
        .post('/api/v1/sla/recalculate')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({})
        .expect(200);

      expect(res.body.data.summary.failedCount).toBe(1);
      expect(res.body.data.summary.updatedCount).toBe(1);
      expect(res.body.data.summary.errors[0].reportId).toBe(r1._id.toString());

      // r2 succeeded and persisted despite r1 failing
      const dbR2 = await IssueReport.findById(r2._id);
      expect(dbR2.sla.targetHours).toBe(10);
    } finally {
      saveSpy.mockRestore();
    }

    // Also verify scheduler resolves configured 15-minute interval dynamically
    const intervalMs = await resolveIntervalMs();
    expect(intervalMs).toBe(15 * 60 * 1000);
  });
});
