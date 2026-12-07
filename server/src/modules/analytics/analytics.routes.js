const express = require('express');
const analyticsController = require('./analytics.controller');
const validate = require('../../shared/middleware/validate.middleware');
const { authenticate, requireAdmin } = require('../../shared/middleware/auth.middleware');
const { analyticsFilterQuerySchema, exportCsvQuerySchema } = require('./analytics.validation');

const router = express.Router();

// All analytics and export routes require authenticated ADMIN identity
router.use(authenticate, requireAdmin);

router.get('/summary', analyticsController.getSummary);
router.get('/overview', validate(analyticsFilterQuerySchema, 'query'), analyticsController.getOverview);
router.get('/export/csv', validate(exportCsvQuerySchema, 'query'), analyticsController.exportCsv);
router.get('/export/pdf', validate(analyticsFilterQuerySchema, 'query'), analyticsController.exportPdf);

module.exports = router;
