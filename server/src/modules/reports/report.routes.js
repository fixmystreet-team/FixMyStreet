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
  requireAdmin
} = require('../../shared/middleware/auth.middleware');
const { reportLimiter } = require('../../shared/middleware/rate-limit.middleware');

const router = express.Router();

// Protected: All authenticated users can list and create reports (Rule 1 filters by role in service)
router.post(
  '/',
  authenticate,
  reportLimiter,
  handlePhotoUpload,
  parseMultipartBody,
  validate(createReportSchema),
  reportController.create
);
router.get('/', authenticate, validate(listReportsQuerySchema, 'query'), reportController.list);
router.get('/map', authenticate, validate(mapReportsQuerySchema, 'query'), reportController.listForMap);
router.get('/:id', authenticate, reportController.getById);

// Admin only: Status updates (Rule 2 & 3) and Department Assignment (Rule 2 & 4)
router.patch('/:id/status', authenticate, requireAdmin, validate(updateStatusSchema), reportController.updateStatus);
router.patch('/:id/assign', authenticate, requireAdmin, validate(assignDepartmentSchema), reportController.assign);

// Chronological Activity Timeline (Citizen owner or Admin; visibility filtered server-side)
router.get('/:id/timeline', authenticate, validate(listTimelineQuerySchema, 'query'), discussionController.getTimeline);

// Complaint Discussion & Comments
router.get('/:id/comments', authenticate, validate(listCommentsQuerySchema, 'query'), discussionController.listComments);
router.post('/:id/comments', authenticate, validate(createCommentSchema), discussionController.createComment);
router.patch('/:id/comments/:commentId', authenticate, validate(updateCommentSchema), discussionController.updateComment);
router.delete('/:id/comments/:commentId', authenticate, discussionController.deleteComment);

// Resolution Evidence (Admin upload/delete; Citizen owner views PUBLIC evidence only)
router.get('/:id/evidence', authenticate, validate(listEvidenceQuerySchema, 'query'), discussionController.listEvidence);
router.post(
  '/:id/evidence',
  authenticate,
  requireAdmin,
  handleEvidenceUpload,
  validate(uploadEvidenceSchema),
  discussionController.uploadEvidence
);
router.delete('/:id/evidence/:evidenceId', authenticate, requireAdmin, discussionController.deleteEvidence);

module.exports = router;
