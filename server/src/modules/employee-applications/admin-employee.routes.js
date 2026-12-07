const express = require('express');
const controller = require('./employee-application.controller');
const validate = require('../../shared/middleware/validate.middleware');
const { authenticate, requireAdmin } = require('../../shared/middleware/auth.middleware');
const {
  listAdminApplicationsQuerySchema,
  approveApplicationSchema,
  rejectApplicationSchema,
  listAdminEmployeesQuerySchema,
  updateEmployeeAccessSchema
} = require('./employee-application.validation');

const router = express.Router();

router.use(authenticate, requireAdmin);

// Admin Department Employee Verification routes
router.get(
  '/department-employee-applications',
  validate(listAdminApplicationsQuerySchema, 'query'),
  controller.listAdminApplications
);
router.get('/department-employee-applications/:id', controller.getAdminApplicationById);
router.get('/department-employee-applications/:id/documents/:docId', controller.getAdminDocument);
router.patch(
  '/department-employee-applications/:id/approve',
  validate(approveApplicationSchema),
  controller.approve
);
router.patch(
  '/department-employee-applications/:id/reject',
  validate(rejectApplicationSchema),
  controller.reject
);

// Admin Department Staff Management routes
router.get(
  '/department-employees',
  validate(listAdminEmployeesQuerySchema, 'query'),
  controller.listAdminEmployees
);
router.patch(
  '/department-employees/:userId/status',
  validate(updateEmployeeAccessSchema),
  controller.updateEmployeeAccess
);

module.exports = router;
