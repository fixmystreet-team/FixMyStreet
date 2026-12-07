const express = require('express');
const controller = require('./employee-application.controller');
const validate = require('../../shared/middleware/validate.middleware');
const { authenticate } = require('../../shared/middleware/auth.middleware');
const { registerLimiter } = require('../../shared/middleware/rate-limit.middleware');
const {
  handleEmployeeDocumentsRequired,
  handleEmployeeDocumentsOptional
} = require('../../shared/middleware/upload.middleware');
const {
  applyEmployeeSchema,
  updateApplicationSchema,
  resubmitApplicationSchema
} = require('./employee-application.validation');

const router = express.Router();

// Public registration application for department employees (creates PENDING application only)
router.post(
  '/',
  registerLimiter,
  handleEmployeeDocumentsRequired,
  validate(applyEmployeeSchema),
  controller.submit
);

// Applicant-only status, editing, resubmission & own-document preview
router.get('/me', authenticate, controller.getMine);
router.patch(
  '/me',
  authenticate,
  handleEmployeeDocumentsOptional,
  validate(updateApplicationSchema),
  controller.updateMine
);
router.post(
  '/me/resubmit',
  authenticate,
  handleEmployeeDocumentsOptional,
  validate(resubmitApplicationSchema),
  controller.resubmitMine
);
router.get('/me/documents/:docId', authenticate, controller.getMyDocument);

module.exports = router;
