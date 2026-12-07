const express = require('express');
const reportController = require('./report.controller');
const discussionController = require('../discussions/discussion.controller');
const validate = require('../../shared/middleware/validate.middleware');
const {
  handlePhotoUpload,
  handleEvidenceUpload,
  parseMultipartBody
} = require('../../shared/middleware/upload.middleware');
const {
  listTimelineQuerySchema,
  listCommentsQuerySchema,
  createCommentSchema,
  updateCommentSchema,
  listEvidenceQuerySchema,
  uploadEvidenceSchema
} = require('../discussions/discussion.validation');
const {
  createReportSchema,
  listReportsQuerySchema,
  mapReportsQuerySchema,
  updateStatusSchema,
  assignDepartmentSchema
} = require('./report.validation');
const {
  authenticate,
  requireAdmin,
  requireStaff,
  requireRole,
  requireOperationalUser
} = require('../../shared/middleware/auth.middleware');
const { reportLimiter } = require('../../shared/middleware/rate-limit.middleware');

const router = express.Router();

// Protected: Operational Citizens (and Admin if applicable) can submit reports; Pending/Rejected applicants & Employees are blocked
router.post(
  '/',
  authenticate,
  requireRole('CITIZEN', 'ADMIN'),
  reportLimiter,
  handlePhotoUpload,
  parseMultipartBody,
  validate(createReportSchema),
  reportController.create
);
router.get('/', authenticate, requireOperationalUser, validate(listReportsQuerySchema, 'query'), reportController.list);
router.get('/map', authenticate, requireOperationalUser, validate(mapReportsQuerySchema, 'query'), reportController.listForMap);
router.get('/:id', authenticate, requireOperationalUser, reportController.getById);

// Status updates (Admin full triage; Approved Department Employee scoped field-work transitions) & Department Assignment (Admin only)
router.patch('/:id/status', authenticate, requireStaff, validate(updateStatusSchema), reportController.updateStatus);
router.patch('/:id/assign', authenticate, requireAdmin, validate(assignDepartmentSchema), reportController.assign);

// Chronological Activity Timeline (Citizen owner, Admin, or assigned Dept Employee; visibility filtered server-side)
router.get('/:id/timeline', authenticate, requireOperationalUser, validate(listTimelineQuerySchema, 'query'), discussionController.getTimeline);

// Complaint Discussion & Comments
router.get('/:id/comments', authenticate, requireOperationalUser, validate(listCommentsQuerySchema, 'query'), discussionController.listComments);
router.post('/:id/comments', authenticate, requireOperationalUser, validate(createCommentSchema), discussionController.createComment);
router.patch('/:id/comments/:commentId', authenticate, requireOperationalUser, validate(updateCommentSchema), discussionController.updateComment);
router.delete('/:id/comments/:commentId', authenticate, requireOperationalUser, discussionController.deleteComment);

// Resolution Evidence (Admin or assigned Dept Employee upload; Admin-only delete; Citizen views PUBLIC only)
router.get('/:id/evidence', authenticate, requireOperationalUser, validate(listEvidenceQuerySchema, 'query'), discussionController.listEvidence);
router.post(
  '/:id/evidence',
  authenticate,
  requireStaff,
  handleEvidenceUpload,
  validate(uploadEvidenceSchema),
  discussionController.uploadEvidence
);
router.delete('/:id/evidence/:evidenceId', authenticate, requireAdmin, discussionController.deleteEvidence);

module.exports = router;
