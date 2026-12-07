const express = require('express');
const reportController = require('./report.controller');
const validate = require('../../shared/middleware/validate.middleware');
const {
  handlePhotoUpload,
  parseMultipartBody
} = require('../../shared/middleware/upload.middleware');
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

module.exports = router;
