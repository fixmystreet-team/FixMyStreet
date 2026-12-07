const employeeApplicationService = require('./employee-application.service');

function sendDocumentResponse(res, { buffer, mimeType, originalFilename }, forceDownload = false) {
  const safeName = (originalFilename || 'document').replace(/["\r\n]/g, '_');
  res.setHeader('Content-Type', mimeType || 'application/octet-stream');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader(
    'Content-Disposition',
    `${forceDownload ? 'attachment' : 'inline'}; filename="${safeName}"`
  );
  res.status(200).send(buffer);
}

class EmployeeApplicationController {
  async submit(req, res, next) {
    try {
      const result = await employeeApplicationService.submitApplication(req.body, req.files || []);
      res.status(201).json({
        success: true,
        message: 'Department employee application submitted for administrator verification',
        data: result
      });
    } catch (error) {
      next(error);
    }
  }

  async getMine(req, res, next) {
    try {
      const application = await employeeApplicationService.getMyApplication(req.user.id);
      res.status(200).json({
        success: true,
        data: { application }
      });
    } catch (error) {
      next(error);
    }
  }

  async updateMine(req, res, next) {
    try {
      const application = await employeeApplicationService.updateMyApplication(
        req.user.id,
        req.body,
        req.files || []
      );
      res.status(200).json({
        success: true,
        message: 'Application details updated successfully',
        data: { application }
      });
    } catch (error) {
      next(error);
    }
  }

  async resubmitMine(req, res, next) {
    try {
      const application = await employeeApplicationService.resubmitMyApplication(
        req.user.id,
        req.body,
        req.files || []
      );
      res.status(200).json({
        success: true,
        message: 'Application resubmitted for fresh administrator verification',
        data: { application }
      });
    } catch (error) {
      next(error);
    }
  }

  async getMyDocument(req, res, next) {
    try {
      const fileData = await employeeApplicationService.getMyDocument(req.user.id, req.params.docId);
      sendDocumentResponse(res, fileData, req.query.download === '1' || req.query.download === 'true');
    } catch (error) {
      next(error);
    }
  }

  async listAdminApplications(req, res, next) {
    try {
      const result = await employeeApplicationService.listAdminApplications(req.query);
      res.status(200).json({
        success: true,
        count: result.applications.length,
        pagination: result.pagination,
        data: result
      });
    } catch (error) {
      next(error);
    }
  }

  async getAdminApplicationById(req, res, next) {
    try {
      const application = await employeeApplicationService.getAdminApplicationById(req.params.id);
      res.status(200).json({
        success: true,
        data: { application }
      });
    } catch (error) {
      next(error);
    }
  }

  async getAdminDocument(req, res, next) {
    try {
      const fileData = await employeeApplicationService.getAdminDocument(
        req.params.id,
        req.params.docId
      );
      sendDocumentResponse(res, fileData, req.query.download === '1' || req.query.download === 'true');
    } catch (error) {
      next(error);
    }
  }

  async approve(req, res, next) {
    try {
      const application = await employeeApplicationService.approveApplication(
        req.params.id,
        req.body,
        req.user
      );
      res.status(200).json({
        success: true,
        message: 'Department employee application approved successfully',
        data: { application }
      });
    } catch (error) {
      next(error);
    }
  }

  async reject(req, res, next) {
    try {
      const application = await employeeApplicationService.rejectApplication(
        req.params.id,
        req.body,
        req.user
      );
      res.status(200).json({
        success: true,
        message: 'Department employee application rejected',
        data: { application }
      });
    } catch (error) {
      next(error);
    }
  }

  async listAdminEmployees(req, res, next) {
    try {
      const result = await employeeApplicationService.listApprovedEmployees(req.query);
      res.status(200).json({
        success: true,
        count: result.employees.length,
        pagination: result.pagination,
        data: result
      });
    } catch (error) {
      next(error);
    }
  }

  async updateEmployeeAccess(req, res, next) {
    try {
      const employee = await employeeApplicationService.updateEmployeeAccess(
        req.params.userId,
        req.body,
        req.user
      );
      res.status(200).json({
        success: true,
        message: `Employee account ${employee.isActive ? 'activated' : 'suspended'} successfully`,
        data: { employee }
      });
    } catch (error) {
      next(error);
    }
  }
}

module.exports = new EmployeeApplicationController();
