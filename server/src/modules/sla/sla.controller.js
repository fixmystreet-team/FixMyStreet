const slaService = require('./sla.service');

class SlaController {
  async getConfig(req, res, next) {
    try {
      const config = await slaService.getConfig();
      res.status(200).json({
        success: true,
        data: { config }
      });
    } catch (error) {
      next(error);
    }
  }

  async updateConfig(req, res, next) {
    try {
      const config = await slaService.updateConfig(req.body, req.user);
      res.status(200).json({
        success: true,
        message: 'SLA configuration updated successfully',
        data: { config }
      });
    } catch (error) {
      next(error);
    }
  }

  async getStats(req, res, next) {
    try {
      const stats = await slaService.getSlaStats();
      res.status(200).json({
        success: true,
        data: { stats }
      });
    } catch (error) {
      next(error);
    }
  }

  async getDepartmentStats(req, res, next) {
    try {
      const stats = await slaService.getDepartmentSlaStats(req.user);
      res.status(200).json({
        success: true,
        data: { stats }
      });
    } catch (error) {
      next(error);
    }
  }

  async listSlaReports(req, res, next) {
    try {
      const result = await slaService.listSlaReports(req.query);
      res.status(200).json({
        success: true,
        count: result.reports.length,
        pagination: result.pagination,
        data: result
      });
    } catch (error) {
      next(error);
    }
  }

  async getReportSla(req, res, next) {
    try {
      const slaDetails = await slaService.getReportSlaDetails(req.params.id, req.user);
      res.status(200).json({
        success: true,
        data: { slaDetails }
      });
    } catch (error) {
      next(error);
    }
  }

  async getReportHistory(req, res, next) {
    try {
      const result = await slaService.getReportHistory(req.params.id, req.query);
      res.status(200).json({
        success: true,
        count: result.logs.length,
        pagination: result.pagination,
        data: result
      });
    } catch (error) {
      next(error);
    }
  }

  async getGlobalHistory(req, res, next) {
    try {
      const result = await slaService.getGlobalHistory(req.query);
      res.status(200).json({
        success: true,
        count: result.logs.length,
        pagination: result.pagination,
        data: result
      });
    } catch (error) {
      next(error);
    }
  }

  async acknowledgeEscalation(req, res, next) {
    try {
      const report = await slaService.acknowledgeEscalation(req.params.id, req.body, req.user);
      res.status(200).json({
        success: true,
        message: 'Escalation acknowledged successfully',
        data: { report }
      });
    } catch (error) {
      next(error);
    }
  }

  async runEscalation(req, res, next) {
    try {
      const summary = await slaService.runEscalationCycle();
      res.status(200).json({
        success: true,
        message: 'SLA evaluation and escalation cycle completed',
        data: { summary }
      });
    } catch (error) {
      next(error);
    }
  }

  async recalculateSlas(req, res, next) {
    try {
      const summary = await slaService.recalculateExistingSlas(req.user, req.body || {});
      res.status(200).json({
        success: true,
        message: 'SLA recalculation completed',
        data: { summary }
      });
    } catch (error) {
      next(error);
    }
  }
}

module.exports = new SlaController();
