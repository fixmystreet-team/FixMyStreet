const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');
const mongoose = require('mongoose');

jest.mock('../src/config/cloudinary', () => ({
  cloudinary: {
    config: jest.fn(),
    uploader: {
      upload_stream: jest.fn(),
      destroy: jest.fn()
    }
  },
  uploadImageStream: jest.fn(),
  deleteImage: jest.fn()
}));

const app = require('../src/app');
const cloudinaryService = require('../src/config/cloudinary');
const { User, UserRoles } = require('../src/modules/users/user.model');
const { IssueReport, SlaStatus } = require('../src/modules/reports/report.model');
const { Department } = require('../src/modules/departments/department.model');
const { Notification, NotificationEvents } = require('../src/modules/notifications/notification.model');
const { ReportComment, CommentVisibility } = require('../src/modules/discussions/comment.model');
const { ResolutionEvidence } = require('../src/modules/discussions/evidence.model');
const {
  ActivityLog,
  ActivityEventTypes,
  ActivityVisibility
} = require('../src/modules/sla/activity-log.model');
const slaService = require('../src/modules/sla/sla.service');
const authService = require('../src/modules/auth/auth.service');

const VALID_JPEG_BUFFER = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
const INVALID_TEXT_BUFFER = Buffer.from('not-a-valid-image-file-content-12345');

describe('Complaint Discussion, Activity Timeline & Resolution Evidence — API Tests', () => {
  let mongoServer;
  let citizen1;
  let citizen1Token;
  let citizen2;
  let citizen2Token;
  let admin1;
  let admin1Token;
  let admin2;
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
      ReportComment.deleteMany({}),
      ResolutionEvidence.deleteMany({}),
      ActivityLog.deleteMany({})
    ]);
    jest.clearAllMocks();

    const r1 = await authService.registerUser({
      name: 'Nirmal Citizen',
      email: 'disc_cit1@example.com',
      password: 'Password123!'
    });
    citizen1 = r1.user;
    citizen1Token = r1.token;

    const r2 = await authService.registerUser({
      name: 'Other Citizen',
      email: 'disc_cit2@example.com',
      password: 'Password123!'
    });
    citizen2 = r2.user;
    citizen2Token = r2.token;

    const a1 = await authService.registerUser({
      name: 'Admin One',
      email: 'disc_admin1@fixmystreet.gov',
      password: 'AdminPassword123!'
    });
    await User.findByIdAndUpdate(a1.user._id, { role: UserRoles.ADMIN });
    admin1 = await User.findById(a1.user._id);
    admin1Token = authService.generateToken(admin1);

    const a2 = await authService.registerUser({
      name: 'Admin Two',
      email: 'disc_admin2@fixmystreet.gov',
      password: 'AdminPassword123!'
    });
    await User.findByIdAndUpdate(a2.user._id, { role: UserRoles.ADMIN });
    admin2 = await User.findById(a2.user._id);

    department = await Department.create({
      name: 'Municipal Lighting Dept',
      code: 'LIGHT',
      handledCategories: ['STREETLIGHT', 'POTHOLE']
    });
  });

  async function createCitizen1Report() {
    const res = await request(app)
      .post('/api/v1/reports')
      .set('Authorization', `Bearer ${citizen1Token}`)
      .send({
        title: 'Broken Streetlight Near Station',
        category: 'STREETLIGHT',
        priority: 'HIGH',
        description: 'Lamp post dark for three nights creating safety risk.',
        location: { address: 'Station Road, Sector 2' }
      })
      .expect(201);
    return res.body.data.report;
  }

  describe('1. Discussion Comments, Internal Notes & Visibility Enforcement', () => {
    test('citizen can comment on own complaint and notifies admins (excluding actor)', async () => {
      const report = await createCitizen1Report();
      await Notification.deleteMany({});

      const res = await request(app)
        .post(`/api/v1/reports/${report._id}/comments`)
        .set('Authorization', `Bearer ${citizen1Token}`)
        .send({ body: 'The flickering started getting worse tonight.' })
        .expect(201);

      expect(res.body.data.comment.body).toBe('The flickering started getting worse tonight.');
      expect(res.body.data.comment.visibility).toBe(CommentVisibility.PUBLIC);
      expect(res.body.data.comment.author.name).toBe('Nirmal Citizen');

      // Admins notified with COMMENT_ADDED; citizen is not notified
      const adminNotifs = await Notification.find({
        report: report._id,
        event: NotificationEvents.COMMENT_ADDED
      });
      expect(adminNotifs).toHaveLength(2);
      const citizenNotifs = await Notification.find({
        recipient: citizen1._id,
        event: NotificationEvents.COMMENT_ADDED
      });
      expect(citizenNotifs).toHaveLength(0);
    });

    test('citizen cannot comment on another citizen complaint or read comments/timeline (IDOR)', async () => {
      const report = await createCitizen1Report();

      await request(app)
        .post(`/api/v1/reports/${report._id}/comments`)
        .set('Authorization', `Bearer ${citizen2Token}`)
        .send({ body: 'Trying unauthorized comment' })
        .expect(403);

      await request(app)
        .get(`/api/v1/reports/${report._id}/comments`)
        .set('Authorization', `Bearer ${citizen2Token}`)
        .expect(403);

      await request(app)
        .get(`/api/v1/reports/${report._id}/timeline`)
        .set('Authorization', `Bearer ${citizen2Token}`)
        .expect(403);
    });

    test('citizen cannot create internal notes or inject mass-assignment fields', async () => {
      const report = await createCitizen1Report();

      await request(app)
        .post(`/api/v1/reports/${report._id}/comments`)
        .set('Authorization', `Bearer ${citizen1Token}`)
        .send({ body: 'Trying internal note', visibility: 'INTERNAL' })
        .expect(403);

      // Unknown / mass-assignment fields rejected by Zod .strict()
      await request(app)
        .post(`/api/v1/reports/${report._id}/comments`)
        .set('Authorization', `Bearer ${citizen1Token}`)
        .send({ body: 'Hello', authorRole: 'ADMIN' })
        .expect(400);
    });

    test('admin public reply notifies citizen, while internal notes stay strictly hidden from citizen and emit no notifications', async () => {
      const report = await createCitizen1Report();
      await Notification.deleteMany({});

      // Admin posts PUBLIC reply
      await request(app)
        .post(`/api/v1/reports/${report._id}/comments`)
        .set('Authorization', `Bearer ${admin1Token}`)
        .send({ body: 'Crew scheduled for inspection tomorrow morning.', visibility: 'PUBLIC' })
        .expect(201);

      const publicNotifs = await Notification.find({
        recipient: citizen1._id,
        event: NotificationEvents.ADMIN_REPLY_ADDED
      });
      expect(publicNotifs).toHaveLength(1);

      // Admin posts INTERNAL note
      await request(app)
        .post(`/api/v1/reports/${report._id}/comments`)
        .set('Authorization', `Bearer ${admin1Token}`)
        .send({
          body: 'INTERNAL: Contractor delayed due to transformer parts.',
          visibility: 'INTERNAL'
        })
        .expect(201);

      // Verify zero new notifications generated for internal note (citizen or other admin)
      const allNotifs = await Notification.find({ report: report._id });
      expect(allNotifs).toHaveLength(1);
      expect(JSON.stringify(allNotifs)).not.toContain('transformer parts');

      // Citizen retrieves discussion -> MUST see only public reply, NEVER internal note
      const citCommentsRes = await request(app)
        .get(`/api/v1/reports/${report._id}/comments`)
        .set('Authorization', `Bearer ${citizen1Token}`)
        .expect(200);

      expect(citCommentsRes.body.data.comments).toHaveLength(1);
      expect(citCommentsRes.body.data.comments[0].visibility).toBe('PUBLIC');
      expect(JSON.stringify(citCommentsRes.body)).not.toContain('transformer parts');

      // Even if citizen attempts ?visibility=INTERNAL query, request is explicitly rejected with 403
      await request(app)
        .get(`/api/v1/reports/${report._id}/comments?visibility=INTERNAL`)
        .set('Authorization', `Bearer ${citizen1Token}`)
        .expect(403);

      // Admin sees BOTH public reply and internal note
      const admCommentsRes = await request(app)
        .get(`/api/v1/reports/${report._id}/comments`)
        .set('Authorization', `Bearer ${admin1Token}`)
        .expect(200);
      expect(admCommentsRes.body.data.comments).toHaveLength(2);
    });

    test('comment editing and deletion enforce ownership and admin permissions', async () => {
      const report = await createCitizen1Report();

      const citCommentRes = await request(app)
        .post(`/api/v1/reports/${report._id}/comments`)
        .set('Authorization', `Bearer ${citizen1Token}`)
        .send({ body: 'Original citizen comment' })
        .expect(201);
      const citCommentId = citCommentRes.body.data.comment._id;

      const admNoteRes = await request(app)
        .post(`/api/v1/reports/${report._id}/comments`)
        .set('Authorization', `Bearer ${admin1Token}`)
        .send({ body: 'Secret internal remark', visibility: 'INTERNAL' })
        .expect(201);
      const admNoteId = admNoteRes.body.data.comment._id;

      // Citizen can edit their own public comment
      const edited = await request(app)
        .patch(`/api/v1/reports/${report._id}/comments/${citCommentId}`)
        .set('Authorization', `Bearer ${citizen1Token}`)
        .send({ body: 'Updated citizen comment' })
        .expect(200);
      expect(edited.body.data.comment.body).toBe('Updated citizen comment');
      expect(edited.body.data.comment.isEdited).toBe(true);

      // Citizen cannot edit or delete admin internal note
      await request(app)
        .patch(`/api/v1/reports/${report._id}/comments/${admNoteId}`)
        .set('Authorization', `Bearer ${citizen1Token}`)
        .send({ body: 'Hacked' })
        .expect(403);
      await request(app)
        .delete(`/api/v1/reports/${report._id}/comments/${admNoteId}`)
        .set('Authorization', `Bearer ${citizen1Token}`)
        .expect(403);

      // Admin can delete comment
      await request(app)
        .delete(`/api/v1/reports/${report._id}/comments/${citCommentId}`)
        .set('Authorization', `Bearer ${admin1Token}`)
        .expect(200);
    });
  });

  describe('2. Chronological Complaint Activity Timeline & Deduplication', () => {
    test('generates chronological events across full lifecycle while hiding internal events from citizen', async () => {
      const report = await createCitizen1Report();

      await request(app)
        .patch(`/api/v1/reports/${report._id}/status`)
        .set('Authorization', `Bearer ${admin1Token}`)
        .send({ status: 'UNDER_REVIEW' })
        .expect(200);

      await request(app)
        .patch(`/api/v1/reports/${report._id}/status`)
        .set('Authorization', `Bearer ${admin1Token}`)
        .send({ status: 'VERIFIED' })
        .expect(200);

      await request(app)
        .patch(`/api/v1/reports/${report._id}/assign`)
        .set('Authorization', `Bearer ${admin1Token}`)
        .send({ departmentId: department._id.toString(), assignedWorker: 'Crew Alpha' })
        .expect(200);

      await request(app)
        .patch(`/api/v1/reports/${report._id}/status`)
        .set('Authorization', `Bearer ${admin1Token}`)
        .send({ status: 'IN_PROGRESS' })
        .expect(200);

      // Internal note + Internal SLA escalation event
      await request(app)
        .post(`/api/v1/reports/${report._id}/comments`)
        .set('Authorization', `Bearer ${admin1Token}`)
        .send({ body: 'Internal triage review', visibility: 'INTERNAL' })
        .expect(201);

      await slaService.logEvent({
        reportId: report._id,
        eventType: ActivityEventTypes.SLA_ESCALATED,
        visibility: ActivityVisibility.INTERNAL,
        escalationLevel: 1,
        note: 'Internal SLA escalation alert',
        dedupeKey: 'SLA_ESCALATED:L1'
      });

      // Duplicate dedupeKey call must NOT create a second identical log
      await slaService.logEvent({
        reportId: report._id,
        eventType: ActivityEventTypes.SLA_ESCALATED,
        visibility: ActivityVisibility.INTERNAL,
        escalationLevel: 1,
        note: 'Internal SLA escalation alert',
        dedupeKey: 'SLA_ESCALATED:L1'
      });

      await request(app)
        .patch(`/api/v1/reports/${report._id}/status`)
        .set('Authorization', `Bearer ${admin1Token}`)
        .send({ status: 'RESOLVED', resolutionNotes: 'Replaced LED fixture and ballast.' })
        .expect(200);

      // Admin timeline sees ALL public + internal events in chronological order
      const adminTimelineRes = await request(app)
        .get(`/api/v1/reports/${report._id}/timeline`)
        .set('Authorization', `Bearer ${admin1Token}`)
        .expect(200);

      const adminTimeline = adminTimelineRes.body.data.timeline;
      const adminEvents = adminTimeline.map((e) => e.eventType);

      expect(adminEvents).toContain(ActivityEventTypes.REPORT_CREATED);
      expect(adminEvents).toContain(ActivityEventTypes.SLA_ASSIGNED);
      expect(adminEvents).toContain(ActivityEventTypes.STATUS_CHANGED);
      expect(adminEvents).toContain(ActivityEventTypes.REPORT_VERIFIED);
      expect(adminEvents).toContain(ActivityEventTypes.DEPARTMENT_ASSIGNED);
      expect(adminEvents).toContain(ActivityEventTypes.STAFF_ASSIGNED);
      expect(adminEvents).toContain(ActivityEventTypes.WORK_STARTED);
      expect(adminEvents).toContain(ActivityEventTypes.INTERNAL_NOTE_ADDED);
      expect(adminEvents).toContain(ActivityEventTypes.SLA_ESCALATED);
      expect(adminEvents).toContain(ActivityEventTypes.REPORT_RESOLVED);
      expect(adminEvents).toContain(ActivityEventTypes.SLA_RESOLVED);

      // Verify deduplication worked for SLA_ESCALATED:L1
      expect(adminEvents.filter((t) => t === ActivityEventTypes.SLA_ESCALATED)).toHaveLength(1);

      // Verify strictly ascending chronological timestamps
      for (let i = 1; i < adminTimeline.length; i += 1) {
        expect(new Date(adminTimeline[i].createdAt).getTime()).toBeGreaterThanOrEqual(
          new Date(adminTimeline[i - 1].createdAt).getTime()
        );
      }

      // Citizen timeline hides INTERNAL events (INTERNAL_NOTE_ADDED, SLA_ESCALATED)
      const citTimelineRes = await request(app)
        .get(`/api/v1/reports/${report._id}/timeline`)
        .set('Authorization', `Bearer ${citizen1Token}`)
        .expect(200);

      const citEvents = citTimelineRes.body.data.timeline.map((e) => e.eventType);
      expect(citEvents).toContain(ActivityEventTypes.REPORT_CREATED);
      expect(citEvents).toContain(ActivityEventTypes.REPORT_RESOLVED);
      expect(citEvents).not.toContain(ActivityEventTypes.INTERNAL_NOTE_ADDED);
      expect(citEvents).not.toContain(ActivityEventTypes.SLA_ESCALATED);
    });
  });

  describe('3. Resolution Evidence Upload, Validation, Access Control & Cleanup', () => {
    test('rejects citizen upload/delete, enforces magic-byte validation, and notifies citizen on public evidence', async () => {
      const report = await createCitizen1Report();
      await Notification.deleteMany({});

      // Citizen cannot upload evidence (403)
      await request(app)
        .post(`/api/v1/reports/${report._id}/evidence`)
        .set('Authorization', `Bearer ${citizen1Token}`)
        .attach('evidence', VALID_JPEG_BUFFER, 'repair.jpg')
        .expect(403);

      // Admin invalid/spoofed image content rejected (400)
      await request(app)
        .post(`/api/v1/reports/${report._id}/evidence`)
        .set('Authorization', `Bearer ${admin1Token}`)
        .attach('evidence', INVALID_TEXT_BUFFER, 'fake.jpg')
        .expect(400);

      expect(cloudinaryService.uploadImageStream).not.toHaveBeenCalled();

      // Admin uploads valid PUBLIC evidence
      cloudinaryService.uploadImageStream.mockResolvedValueOnce({
        secure_url: 'https://res.cloudinary.com/demo/image/upload/v1/fixmystreet/evidence/fixed.jpg',
        public_id: 'fixmystreet/evidence/fixed_public_id'
      });

      const pubUpload = await request(app)
        .post(`/api/v1/reports/${report._id}/evidence`)
        .set('Authorization', `Bearer ${admin1Token}`)
        .field('evidenceType', 'AFTER')
        .field('visibility', 'PUBLIC')
        .field('caption', 'Streetlight restored and tested')
        .attach('evidence', VALID_JPEG_BUFFER, 'fixed.jpg')
        .expect(201);

      expect(pubUpload.body.data.evidence.url).toContain('fixmystreet/evidence/fixed.jpg');
      expect(pubUpload.body.data.evidence.publicId).toBeUndefined();
      expect(cloudinaryService.uploadImageStream).toHaveBeenCalledWith(
        expect.any(Buffer),
        expect.objectContaining({ folder: 'fixmystreet/evidence' })
      );

      // Citizen notified about public evidence
      const evNotifs = await Notification.find({
        recipient: citizen1._id,
        event: NotificationEvents.EVIDENCE_UPLOADED
      });
      expect(evNotifs).toHaveLength(1);

      // Admin uploads INTERNAL evidence -> must NOT notify citizen or appear to citizen
      cloudinaryService.uploadImageStream.mockResolvedValueOnce({
        secure_url: 'https://res.cloudinary.com/demo/image/upload/v1/fixmystreet/evidence/internal.jpg',
        public_id: 'fixmystreet/evidence/internal_public_id'
      });

      await request(app)
        .post(`/api/v1/reports/${report._id}/evidence`)
        .set('Authorization', `Bearer ${admin1Token}`)
        .field('evidenceType', 'BEFORE')
        .field('visibility', 'INTERNAL')
        .field('caption', 'Internal electrical wiring log')
        .attach('evidence', VALID_JPEG_BUFFER, 'internal.jpg')
        .expect(201);

      const evNotifsAfterInternal = await Notification.find({
        recipient: citizen1._id,
        event: NotificationEvents.EVIDENCE_UPLOADED
      });
      expect(evNotifsAfterInternal).toHaveLength(1);

      // Citizen 1 sees only PUBLIC evidence; Citizen 2 gets 403; Admin sees both
      const citEvidenceRes = await request(app)
        .get(`/api/v1/reports/${report._id}/evidence`)
        .set('Authorization', `Bearer ${citizen1Token}`)
        .expect(200);
      expect(citEvidenceRes.body.data.evidence).toHaveLength(1);
      expect(citEvidenceRes.body.data.evidence[0].visibility).toBe('PUBLIC');

      await request(app)
        .get(`/api/v1/reports/${report._id}/evidence`)
        .set('Authorization', `Bearer ${citizen2Token}`)
        .expect(403);

      const admEvidenceRes = await request(app)
        .get(`/api/v1/reports/${report._id}/evidence`)
        .set('Authorization', `Bearer ${admin1Token}`)
        .expect(200);
      expect(admEvidenceRes.body.data.evidence).toHaveLength(2);

      // Citizen cannot delete evidence (403); Admin can delete and triggers Cloudinary cleanup
      const evId = pubUpload.body.data.evidence._id;
      await request(app)
        .delete(`/api/v1/reports/${report._id}/evidence/${evId}`)
        .set('Authorization', `Bearer ${citizen1Token}`)
        .expect(403);

      await request(app)
        .delete(`/api/v1/reports/${report._id}/evidence/${evId}`)
        .set('Authorization', `Bearer ${admin1Token}`)
        .expect(200);

      expect(cloudinaryService.deleteImage).toHaveBeenCalledWith('fixmystreet/evidence/fixed_public_id');
    });
  });
});
