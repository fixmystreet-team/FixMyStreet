const reportRepository = require('./report.repository');
const departmentService = require('../departments/department.service');
const notificationService = require('../notifications/notification.service');
const cloudinaryService = require('../../config/cloudinary');
const { NotificationEvents } = require('../notifications/notification.model');
const { validateTransition, ReportStatus } = require('./report.workflow');
const {
  AppError,
  NotFoundError,
  ForbiddenError,
  ValidationError
} = require('../../shared/errors/app-error');

class ReportService {
  constructor(
    repo = reportRepository,
    deptService = departmentService,
    notifService = notificationService,
    cloudService = cloudinaryService
  ) {
    this.repo = repo;
    this.deptService = deptService;
    this.notifService = notifService;
    this.cloudService = cloudService;
  }

  /**
   * Rule 1 & Rule 5: Citizen creates an IssueReport and receives a submission notification.
   * Supports optional photographic evidence upload via Cloudinary.
   * If DB save fails after Cloudinary upload, cleans up the orphaned asset.
   */
  async createReport(citizenId, reportInput, file = null) {
    // Strip client-injected photoPublicId to prevent security bypass
    const sanitizedInput = { ...reportInput };
    delete sanitizedInput.photoPublicId;

    let uploadedAsset = null;

    if (file && file.buffer) {
      // Server-side upload to Cloudinary via buffer stream
      try {
        uploadedAsset = await this.cloudService.uploadImageStream(file.buffer);
      } catch (err) {
        if (err instanceof AppError) {
          throw err;
        }
        throw new AppError(
          `Cloudinary upload failed: ${err.message || 'Service unavailable'}`,
          502
        );
      }
      sanitizedInput.photoUrl = uploadedAsset.secure_url;
      sanitizedInput.photoPublicId = uploadedAsset.public_id;
    } else {
      if (sanitizedInput.photoUrl === '') {
        sanitizedInput.photoUrl = null;
      }
    }

    let report;
    try {
      report = await this.repo.createReport({
        ...sanitizedInput,
        citizen: citizenId,
        status: ReportStatus.SUBMITTED
      });
    } catch (dbError) {
      // Orphan asset cleanup if MongoDB transaction/save fails
      if (uploadedAsset && uploadedAsset.public_id) {
        try {
          await this.cloudService.deleteImage(uploadedAsset.public_id);
        } catch (cleanupError) {
          console.error('[Cloudinary] Cleanup failed for orphaned asset:', cleanupError.message);
        }
      }
      throw dbError;
    }

    // Notify the citizen of successful report creation (Rule 5)
    await this.notifService.notifyCitizen({
      recipientId: citizenId,
      reportId: report._id,
      event: NotificationEvents.REPORT_SUBMITTED,
      title: 'Report Submitted',
      message: `Your civic issue report "${report.title}" was successfully submitted and is awaiting review.`
    });

    return report;
  }

  /**
   * Rule 1: Citizens can access only their own reports; Admins can access all
   */
  async getReportById(reportId, user) {
    const report = await this.repo.findById(reportId);
    if (!report) {
      throw new NotFoundError(`IssueReport with ID ${reportId} not found`);
    }

    // Enforce Rule 1: Citizen isolation
    if (user.role === 'CITIZEN') {
      const ownerId = report.citizen._id ? report.citizen._id.toString() : report.citizen.toString();
      if (ownerId !== user.id.toString()) {
        throw new ForbiddenError('Access forbidden: you can access only your own reports');
      }
    }

    return report;
  }

  /**
   * Builds a safe MongoDB filter query with strict role-based citizen isolation.
   */
  buildReportFilterQuery(user, filters = {}) {
    const { status, category, department, startDate, endDate, search } = filters;
    const query = {};

    if (user.role !== 'ADMIN') {
      query.citizen = user.id;
    } else if (department) {
      query.assignedDepartment = department;
    }

    if (status) query.status = status;
    if (category) query.category = category;

    if (startDate || endDate) {
      query.createdAt = {};
      if (startDate) {
        query.createdAt.$gte = new Date(startDate);
      }
      if (endDate) {
        const parsedEnd =
          /^\d{4}-\d{2}-\d{2}$/.test(endDate)
            ? new Date(`${endDate}T23:59:59.999Z`)
            : new Date(endDate);
        query.createdAt.$lte = parsedEnd;
      }
    }

    if (search && search.trim()) {
      const trimmed = search.trim();
      const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (/^[0-9a-fA-F]{24}$/.test(trimmed)) {
        query.$or = [
          { _id: trimmed },
          { title: { $regex: escaped, $options: 'i' } }
        ];
      } else {
        query.title = { $regex: escaped, $options: 'i' };
      }
    }

    return query;
  }

  /**
   * Rule 1: Citizens view only their submitted reports; Admins view all with validated filters & pagination
   */
  async listReports(user, filters = {}) {
    const { page = 1, limit = 10 } = filters;
    const query = this.buildReportFilterQuery(user, filters);
    return this.repo.findReportsPaginated(query, { page, limit });
  }

  /**
   * Retrieve reports with valid geographic coordinates for Interactive Map view.
   * Respects Rule 1 citizen isolation and omits unnecessary PII from marker payloads.
   */
  async listMapReports(user, filters = {}) {
    const { north, south, east, west, limit = 200 } = filters;
    const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 200, 1), 500);
    const baseQuery = this.buildReportFilterQuery(user, filters);

    const latMin = south !== undefined ? south : -90;
    const latMax = north !== undefined ? north : 90;
    const lngMin = west !== undefined ? west : -180;
    const lngMax = east !== undefined ? east : 180;

    const mapQuery = {
      ...baseQuery,
      'location.latitude': { $type: 'number', $gte: latMin, $lte: latMax },
      'location.longitude': { $type: 'number', $gte: lngMin, $lte: lngMax }
    };

    const validCoordinateClause = {
      'location.latitude': { $type: 'number', $gte: -90, $lte: 90 },
      'location.longitude': { $type: 'number', $gte: -180, $lte: 180 }
    };

    const missingCoordsQuery = {
      $and: [
        baseQuery,
        { $nor: [validCoordinateClause] }
      ]
    };

    const [{ reports, totalMatching }, missingCoordinatesCount] = await Promise.all([
      this.repo.findMapReports(mapQuery, { limit: safeLimit }),
      this.repo.countReports(missingCoordsQuery)
    ]);

    return {
      reports,
      meta: {
        totalWithCoordinates: totalMatching,
        returnedCount: reports.length,
        limit: safeLimit,
        truncated: reports.length < totalMatching,
        missingCoordinatesCount
      }
    };
  }

  /**
   * Rule 2, Rule 3 & Rule 5: Status update with workflow verification and citizen notification
   */
  async updateReportStatus(reportId, { status: nextStatus, rejectionReason, resolutionNotes }, adminUser) {
    // Enforce Rule 2: Only Admins can manage report status
    if (adminUser.role !== 'ADMIN') {
      throw new ForbiddenError('Access forbidden: only administrators can update report status');
    }

    const report = await this.repo.findById(reportId);
    if (!report) {
      throw new NotFoundError(`IssueReport with ID ${reportId} not found`);
    }

    // Enforce Rule 3: Validate deterministic transition
    validateTransition(report.status, nextStatus);

    // Business invariant: Rejection requires a reason
    if (nextStatus === ReportStatus.REJECTED && !rejectionReason) {
      throw new ValidationError('A rejection reason is mandatory when rejecting a report');
    }

    // Apply status update
    report.status = nextStatus;
    if (rejectionReason) report.rejectionReason = rejectionReason;
    if (resolutionNotes) report.resolutionNotes = resolutionNotes;

    const updatedReport = await this.repo.saveReport(report);

    // Rule 5: In-app notification for the report owner
    const ownerId = report.citizen._id ? report.citizen._id : report.citizen;
    let eventType = NotificationEvents.REPORT_VERIFIED;
    let eventTitle = 'Report Status Updated';
    let eventMessage = `Your report "${report.title}" status changed to ${nextStatus}.`;

    if (nextStatus === ReportStatus.VERIFIED) {
      eventType = NotificationEvents.REPORT_VERIFIED;
      eventTitle = 'Report Verified';
      eventMessage = `Your report "${report.title}" has been verified by the municipal authority.`;
    } else if (nextStatus === ReportStatus.REJECTED) {
      eventType = NotificationEvents.REPORT_REJECTED;
      eventTitle = 'Report Rejected';
      eventMessage = `Your report "${report.title}" was rejected: ${rejectionReason}`;
    } else if (nextStatus === ReportStatus.IN_PROGRESS) {
      eventType = NotificationEvents.WORK_STARTED;
      eventTitle = 'Work In Progress';
      eventMessage = `Field work has commenced on your report "${report.title}".`;
    } else if (nextStatus === ReportStatus.RESOLVED) {
      eventType = NotificationEvents.REPORT_RESOLVED;
      eventTitle = 'Report Resolved';
      eventMessage = `Your report "${report.title}" has been resolved. Notes: ${resolutionNotes || 'Remediation completed'}`;
    }

    await this.notifService.notifyCitizen({
      recipientId: ownerId,
      reportId: report._id,
      event: eventType,
      title: eventTitle,
      message: eventMessage
    });

    return updatedReport;
  }

  /**
   * Rule 2, Rule 3, Rule 4 & Rule 5: Department assignment with valid department reference
   */
  async assignDepartment(reportId, { departmentId, assignedWorker }, adminUser) {
    // Enforce Rule 2: Admin only
    if (adminUser.role !== 'ADMIN') {
      throw new ForbiddenError('Access forbidden: only administrators can assign departments');
    }

    // Enforce Rule 4: Department must exist
    const department = await this.deptService.getDepartmentById(departmentId);

    const report = await this.repo.findById(reportId);
    if (!report) {
      throw new NotFoundError(`IssueReport with ID ${reportId} not found`);
    }

    // If report is VERIFIED, transition to ASSIGNED; if already ASSIGNED, update assignment
    if (report.status === ReportStatus.VERIFIED) {
      validateTransition(report.status, ReportStatus.ASSIGNED);
      report.status = ReportStatus.ASSIGNED;
    } else if (report.status !== ReportStatus.ASSIGNED && report.status !== ReportStatus.IN_PROGRESS) {
      throw new ValidationError(
        `Cannot assign department to report in '${report.status}' status. Report must be in 'VERIFIED' or 'ASSIGNED' state.`
      );
    }

    report.assignedDepartment = department._id;
    if (assignedWorker) {
      report.assignedWorker = assignedWorker;
    }

    const updatedReport = await this.repo.saveReport(report);

    // Rule 5: Notify citizen of departmental assignment
    const ownerId = report.citizen._id ? report.citizen._id : report.citizen;
    await this.notifService.notifyCitizen({
      recipientId: ownerId,
      reportId: report._id,
      event: NotificationEvents.REPORT_ASSIGNED,
      title: 'Department Assigned',
      message: `Your report "${report.title}" has been assigned to the ${department.name}.`
    });

    return updatedReport;
  }
}

module.exports = new ReportService();
module.exports.ReportService = ReportService;
