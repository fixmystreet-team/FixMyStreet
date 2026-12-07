const express = require('express');
const slaController = require('./sla.controller');
const validate = require('../../shared/middleware/validate.middleware');
const {
  authenticate,
  requireAdmin,
  requireEmployee,
  requireOperationalUser
} = require('../../shared/middleware/auth.middleware');
const {
  updateSlaConfigSchema,
  listSlaReportsQuerySchema,
  listHistoryQuerySchema,
  acknowledgeEscalationSchema,
  recalculateSlaSchema
} = require('./sla.validation');

const router = express.Router();

router.use(authenticate);

// Admin-only configuration, statistics, global history & escalation runner
router.get('/config', requireAdmin, slaController.getConfig);
router.patch('/config', requireAdmin, validate(updateSlaConfigSchema), slaController.updateConfig);
router.get('/stats', requireAdmin, slaController.getStats);
router.get('/reports', requireAdmin, validate(listSlaReportsQuerySchema, 'query'), slaController.listSlaReports);
router.get('/history', requireAdmin, validate(listHistoryQuerySchema, 'query'), slaController.getGlobalHistory);
router.post('/escalate/run', requireAdmin, slaController.runEscalation);
router.post('/recalculate', requireAdmin, validate(recalculateSlaSchema), slaController.recalculateSlas);

// Department Employee scoped department SLA & workload summary
router.get('/department-stats', requireEmployee, slaController.getDepartmentStats);

// Single-report SLA view (enforces citizen/department ownership + strips internal fields based on role)
router.get('/reports/:id', requireOperationalUser, slaController.getReportSla);

// Admin-only escalation history & acknowledgement
router.get('/reports/:id/history', requireAdmin, validate(listHistoryQuerySchema, 'query'), slaController.getReportHistory);
router.patch('/reports/:id/acknowledge', requireAdmin, validate(acknowledgeEscalationSchema), slaController.acknowledgeEscalation);

module.exports = router;
