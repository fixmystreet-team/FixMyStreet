const analyticsService = require('./analytics.service');

class AnalyticsController {
  async getSummary(req, res, next) {
    try {
      const summary = await analyticsService.getDashboardSummary();
      res.status(200).json({
        success: true,
        data: { summary }
      });
    } catch (error) {
      next(error);
    }
  }

  async getOverview(req, res, next) {
    try {
      const analytics = await analyticsService.getAdvancedAnalytics(req.query);
      res.status(200).json({
        success: true,
        data: { analytics }
      });
    } catch (error) {
      next(error);
    }
  }

  async exportCsv(req, res, next) {
    try {
      const { csvContent, filename } = await analyticsService.generateCsvExport(req.query);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.status(200).send(csvContent);
    } catch (error) {
      next(error);
    }
  }

  async exportPdf(req, res, next) {
    try {
      const { pdfBuffer, filename } = await analyticsService.generatePdfExport(req.query);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.status(200).send(pdfBuffer);
    } catch (error) {
      next(error);
    }
  }
}

module.exports = new AnalyticsController();
