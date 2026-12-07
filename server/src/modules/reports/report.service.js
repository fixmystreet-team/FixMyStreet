const reportRepository = require('./report.repository');
const departmentService = require('../departments/department.service');
const notificationService = require('../notifications/notification.service');
const cloudinaryService = require('../../config/cloudinary');
const slaService = require('../sla/sla.service');
const { User, UserRoles, EmployeeAccountStatuses } = require('../users/user.model');
const { ActivityEventTypes, ActivityVisibility, ActorTypes } = require('../sla/activity-log.model');
const { ReportPriority, SlaStatus } = require('./report.model');
const { NotificationEvents } = require('../notifications/notification.model');
const { validateTransition, validateTransitionForRole, ReportStatus } = require('./report.workflow');
const { isApprovedEmployee, isPendingOrRejectedApplicant } = require('../../shared/middleware/auth.middleware');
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
    cloudService = cloudinaryService,
    slaSvc = slaService
  ) {
    this.repo = repo;
    this.deptService = deptService;
    this.notifService = notifService;
    this.cloudService = cloudService;
    this.slaService = slaSvc;
  }

  /**
   * Rule 1 & Rule 5: Citizen creates an IssueReport and receives a submission notification.
   * Supports optional photographic evidence upload via Cloudinary.
   * If DB save fails after Cloudinary upload, cleans up the orphaned asset.
   */
  async createReport(citizenId, reportInput, file = null) {
    // Strip client-injected photoPublicId and sla overrides to prevent security bypass
    const sanitizedInput = { ...reportInput };
    delete sanitizedInput.photoPublicId;
    delete sanitizedInput.sla;

    const priority = sanitizedInput.priority || ReportPriority.MEDIUM;
    sanitizedInput.priority = priority;

    const now = new Date();
    const initialSla = await this.slaService.buildInitialSla(sanitizedInput.category, priority, now);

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
        sla: initialSla,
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

    await this.slaService.logEvent({
      reportId: report._id,
      eventType: ActivityEventTypes.REPORT_CREATED,
      actorId: citizenId,
      actorType: ActorTypes.CITIZEN,
      visibility: ActivityVisibility.PUBLIC,
      newValue: ReportStatus.SUBMITTED,
      description: `Complaint submitted (${sanitizedInput.category.replace(/_/g, ' ')}, Priority: ${priority})`,
      note: `Complaint submitted under ${sanitizedInput.category}`,
      dedupeKey: 'REPORT_CREATED'
    });

    await this.slaService.logEvent({
      reportId: report._id,
      eventType: ActivityEventTypes.SLA_ASSIGNED,
      actorId: citizenId,
      actorType: ActorTypes.SYSTEM,
      visibility: ActivityVisibility.PUBLIC,
      newValue: {
        category: sanitizedInput.category,
        priority,
        targetHours: initialSla.targetHours,
        deadlineAt: initialSla.deadlineAt
      },
      description: `Assigned ${initialSla.targetHours}h SLA target resolution window`,
      note: `Assigned ${initialSla.targetHours}h SLA deadline for ${priority} ${sanitizedInput.category}`,
      dedupeKey: 'SLA_ASSIGNED'
    });

    // Notify the citizen of successful report creation (Rule 5)
    await this.notifService.notifyCitizen({
      recipientId: citizenId,
      reportId: report._id,
      event: NotificationEvents.REPORT_SUBMITTED,
      title: 'Report Submitted',
      message: `Your civic issue report "${report.title}" was successfully submitted and is awaiting review.`
    });

    if (report.sla && typeof this.slaService.applyLiveSlaToReport === 'function') {
      this.slaService.applyLiveSlaToReport(report, null, { role: 'CITIZEN' });
    }

    return report;
  }

  /**
   * Rule 1: Citizens can access only their own reports; Department Employees only their assigned department's; Admins all
   */
  async getReportById(reportId, user) {
    if (isPendingOrRejectedApplicant(user)) {
      throw new ForbiddenError('Access forbidden: pending or rejected employee applications cannot access reports');
    }

    const report = await this.repo.findById(reportId);
    if (!report) {
      throw new NotFoundError(`IssueReport with ID ${reportId} not found`);
    }

    if (user.role === UserRoles.DEPARTMENT_EMPLOYEE) {
      if (!isApprovedEmployee(user)) {
        throw new ForbiddenError('Access forbidden: department employee account is not approved or active');
      }
      const reportDeptId = report.assignedDepartment?._id
        ? report.assignedDepartment._id.toString()
        : report.assignedDepartment?.toString() || null;
      if (!reportDeptId || reportDeptId !== user.department.toString()) {
        throw new ForbiddenError('Access forbidden: this complaint is not assigned to your department');
      }
    } else if (user.role !== UserRoles.ADMIN) {
      const ownerId = report.citizen._id ? report.citizen._id.toString() : report.citizen.toString();
      if (ownerId !== user.id.toString()) {
        throw new ForbiddenError('Access forbidden: you can access only your own reports');
      }
    }

    if (report.sla) {
      const config = await this.slaService.getConfig();
      this.slaService.applyLiveSlaToReport(report, config, user);
    }

    return report;
  }

  /**
   * Builds a safe MongoDB filter query with strict role-based citizen and department isolation.
   */
  buildReportFilterQuery(user, filters = {}) {
    const { status, category, priority, slaStatus, escalationLevel, department, startDate, endDate, search } = filters;
    const query = {};

    if (isPendingOrRejectedApplicant(user)) {
      query._id = null;
      return query;
    }

    if (user.role === UserRoles.DEPARTMENT_EMPLOYEE) {
      if (!isApprovedEmployee(user)) {
        query._id = null;
        return query;
      }
      // Always force department isolation; employees cannot override assignedDepartment filter
      query.assignedDepartment = user.department;
      if (escalationLevel !== undefined) query['sla.escalationLevel'] = escalationLevel;
    } else if (user.role !== UserRoles.ADMIN) {
      query.citizen = user.id;
    } else {
      if (department) query.assignedDepartment = department;
      if (escalationLevel !== undefined) query['sla.escalationLevel'] = escalationLevel;
    }

    if (status) query.status = status;
    if (category) query.category = category;
    if (priority) query.priority = priority;
    if (slaStatus) query['sla.status'] = slaStatus;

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
    const result = await this.repo.findReportsPaginated(query, { page, limit });

    if (result.reports && result.reports.length > 0) {
      const config = await this.slaService.getConfig();
      result.reports.forEach((report) => {
        if (report.sla) {
          this.slaService.applyLiveSlaToReport(report, config, user);
        }
      });
    }

    return result;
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
   * Rule 2, Rule 3 & Rule 5: Status update with role-scoped workflow verification and notifications
   */
  async updateReportStatus(reportId, { status: nextStatus, rejectionReason, resolutionNotes }, actorUser) {
    if (isPendingOrRejectedApplicant(actorUser)) {
      throw new ForbiddenError('Access forbidden: pending or rejected employee applications cannot update reports');
    }

    const isAdmin = actorUser.role === UserRoles.ADMIN;
    const isEmployee = actorUser.role === UserRoles.DEPARTMENT_EMPLOYEE;

    if (!isAdmin && !isEmployee) {
      throw new ForbiddenError('Access forbidden: only administrators or approved department employees can update report status');
    }

    if (isEmployee && !isApprovedEmployee(actorUser)) {
      throw new ForbiddenError('Access forbidden: department employee account is not approved or active');
    }

    const report = await this.repo.findById(reportId);
    if (!report) {
      throw new NotFoundError(`IssueReport with ID ${reportId} not found`);
    }

    if (isEmployee) {
      const reportDeptId = report.assignedDepartment?._id
        ? report.assignedDepartment._id.toString()
        : report.assignedDepartment?.toString() || null;
      if (!reportDeptId || reportDeptId !== actorUser.department.toString()) {
        throw new ForbiddenError('Access forbidden: you can only update complaints assigned to your department');
      }
    }

    // Enforce Rule 3 + Role-scoped workflow transitions
    validateTransitionForRole(actorUser.role, report.status, nextStatus);

    // Business invariant: Rejection requires a reason
    if (nextStatus === ReportStatus.REJECTED && !rejectionReason) {
      throw new ValidationError('A rejection reason is mandatory when rejecting a report');
    }

    // Apply status update (preserve existing SLA deadline)
    const previousReportStatus = report.status;
    const previousSlaStatus = report.sla?.status || SlaStatus.ON_TRACK;
    report.status = nextStatus;
    if (rejectionReason) report.rejectionReason = rejectionReason;
    if (resolutionNotes) report.resolutionNotes = resolutionNotes;

    if (nextStatus === ReportStatus.RESOLVED && report.sla) {
      const resolvedAt = new Date();
      report.sla.status = SlaStatus.RESOLVED;
      report.sla.resolvedAt = resolvedAt;
      report.sla.resolvedWithinSla = report.sla.deadlineAt
        ? resolvedAt.getTime() <= new Date(report.sla.deadlineAt).getTime()
        : true;
    }

    const updatedReport = await this.repo.saveReport(report);

    let timelineEventType = ActivityEventTypes.STATUS_CHANGED;
    let timelineDescription = `Status updated from ${previousReportStatus.replace(/_/g, ' ')} to ${nextStatus.replace(/_/g, ' ')}`;
    if (nextStatus === ReportStatus.VERIFIED) {
      timelineEventType = ActivityEventTypes.REPORT_VERIFIED;
      timelineDescription = 'Complaint verified by municipal administrator';
    } else if (nextStatus === ReportStatus.REJECTED) {
      timelineEventType = ActivityEventTypes.REPORT_REJECTED;
      timelineDescription = `Complaint rejected: ${rejectionReason}`;
    } else if (nextStatus === ReportStatus.IN_PROGRESS) {
      timelineEventType = ActivityEventTypes.WORK_STARTED;
      timelineDescription = 'Field repair work started';
    } else if (nextStatus === ReportStatus.RESOLVED) {
      timelineEventType = ActivityEventTypes.REPORT_RESOLVED;
      timelineDescription = resolutionNotes
        ? `Complaint resolved: ${resolutionNotes}`
        : 'Complaint marked as resolved';
    }

    const actorType = isEmployee ? ActorTypes.DEPARTMENT_EMPLOYEE : ActorTypes.ADMIN;

    await this.slaService.logEvent({
      reportId: report._id,
      eventType: timelineEventType,
      actorId: actorUser.id,
      actorType,
      visibility: ActivityVisibility.PUBLIC,
      previousValue: previousReportStatus,
      newValue: nextStatus,
      description: timelineDescription,
      note: timelineDescription,
      dedupeKey: `STATUS:${previousReportStatus}->${nextStatus}`
    });

    if (nextStatus === ReportStatus.RESOLVED) {
      await this.slaService.logEvent({
        reportId: report._id,
        eventType: ActivityEventTypes.SLA_RESOLVED,
        actorId: actorUser.id,
        actorType,
        visibility: ActivityVisibility.PUBLIC,
        previousValue: previousSlaStatus,
        newValue: {
          status: SlaStatus.RESOLVED,
          resolvedWithinSla: report.sla?.resolvedWithinSla ?? true
        },
        description:
          report.sla?.resolvedWithinSla === false
            ? 'Complaint resolved after SLA deadline breach'
            : 'Complaint resolved within SLA deadline',
        note:
          report.sla?.resolvedWithinSla === false
            ? 'Complaint resolved after SLA deadline breach'
            : 'Complaint resolved within SLA deadline',
        dedupeKey: 'SLA_RESOLVED'
      });
    }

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
   * Rule 2, Rule 3, Rule 4 & Rule 5: Department & optional specific employee assignment
   */
  async assignDepartment(reportId, { departmentId, assignedWorker, assignedEmployeeId }, adminUser) {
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

    let selectedEmployee = null;
    if (assignedEmployeeId) {
      selectedEmployee = await User.findById(assignedEmployeeId).select(
        '_id name role department employeeStatus isActive'
      );
      if (!selectedEmployee) {
        throw new NotFoundError(`Department employee with ID ${assignedEmployeeId} not found`);
      }
      if (
        selectedEmployee.role !== UserRoles.DEPARTMENT_EMPLOYEE ||
        selectedEmployee.employeeStatus !== EmployeeAccountStatuses.APPROVED ||
        selectedEmployee.isActive === false
      ) {
        throw new ValidationError('Selected user is not an active approved department employee');
      }
      if (
        !selectedEmployee.department ||
        selectedEmployee.department.toString() !== department._id.toString()
      ) {
        throw new ValidationError(
          `Selected employee does not belong to ${department.name}`
        );
      }
    }

    // If report is VERIFIED, transition to ASSIGNED; if already ASSIGNED or IN_PROGRESS, allow reassignment
    const wasVerified = report.status === ReportStatus.VERIFIED;
    if (wasVerified) {
      validateTransition(report.status, ReportStatus.ASSIGNED);
      report.status = ReportStatus.ASSIGNED;
    } else if (report.status !== ReportStatus.ASSIGNED && report.status !== ReportStatus.IN_PROGRESS) {
      throw new ValidationError(
        `Cannot assign department to report in '${report.status}' status. Report must be in 'VERIFIED', 'ASSIGNED', or 'IN_PROGRESS' state.`
      );
    }

    const previousDepartmentId = report.assignedDepartment?._id
      ? report.assignedDepartment._id.toString()
      : report.assignedDepartment
      ? report.assignedDepartment.toString()
      : null;
    const previousDepartmentName = report.assignedDepartment?.name || null;
    const previousEmployeeId = report.assignedEmployee?._id
      ? report.assignedEmployee._id.toString()
      : report.assignedEmployee?.toString() || null;
    const previousWorker = report.assignedWorker || null;

    const departmentChanged = !previousDepartmentId || previousDepartmentId !== department._id.toString();
    const resolvedWorkerName = assignedWorker
      ? assignedWorker.trim()
      : selectedEmployee
      ? selectedEmployee.name
      : departmentChanged
      ? null
      : report.assignedWorker;
    const nextEmployeeId = selectedEmployee ? selectedEmployee._id.toString() : null;
    const employeeChanged = Boolean(nextEmployeeId && nextEmployeeId !== previousEmployeeId);
    const workerChanged = Boolean(resolvedWorkerName && resolvedWorkerName !== previousWorker);

    report.assignedDepartment = department._id;
    report.assignedEmployee = selectedEmployee
      ? selectedEmployee._id
      : departmentChanged
      ? null
      : report.assignedEmployee;
    if (assignedWorker) {
      report.assignedWorker = assignedWorker.trim();
    } else if (selectedEmployee) {
      report.assignedWorker = selectedEmployee.name;
    } else if (departmentChanged) {
      report.assignedWorker = null;
    }

    const updatedReport = await this.repo.saveReport(report);
    if (updatedReport && updatedReport.assignedEmployee && typeof updatedReport.populate === 'function') {
      await updatedReport.populate('assignedEmployee', 'name employeeId designation department');
    }

    if (departmentChanged) {
      await this.slaService.logEvent({
        reportId: report._id,
        eventType: ActivityEventTypes.DEPARTMENT_ASSIGNED,
        actorId: adminUser.id,
        actorType: ActorTypes.ADMIN,
        visibility: ActivityVisibility.PUBLIC,
        previousValue: previousDepartmentName,
        newValue: department.name,
        description: `Assigned to department: ${department.name}`,
        note: `Assigned to department: ${department.name}`
      });
    }

    if (employeeChanged || workerChanged) {
      const assignedStaffLabel = selectedEmployee?.name || resolvedWorkerName;
      await this.slaService.logEvent({
        reportId: report._id,
        eventType: ActivityEventTypes.STAFF_ASSIGNED,
        actorId: adminUser.id,
        actorType: ActorTypes.ADMIN,
        visibility: ActivityVisibility.PUBLIC,
        previousValue: previousWorker,
        newValue: assignedStaffLabel,
        description: `Assigned department staff: ${assignedStaffLabel}`,
        note: `Assigned department staff: ${assignedStaffLabel}`
      });
    }

    // Rule 5: Notify citizen only when a new department/assignment transition occurs
    if (departmentChanged || wasVerified) {
      const ownerId = report.citizen._id ? report.citizen._id : report.citizen;
      await this.notifService.notifyCitizen({
        recipientId: ownerId,
        reportId: report._id,
        event: NotificationEvents.REPORT_ASSIGNED,
        title: 'Department Assigned',
        message: `Your report "${report.title}" has been assigned to the ${department.name}.`
      });
    }

    // Notify specific assigned employee or all active approved employees in the department
    if (
      (departmentChanged || wasVerified || employeeChanged) &&
      typeof this.notifService.notifyDepartmentEmployees === 'function'
    ) {
      await this.notifService.notifyDepartmentEmployees({
        departmentId: department._id,
        assignedEmployeeId: selectedEmployee ? selectedEmployee._id : null,
        reportId: report._id,
        event: NotificationEvents.REPORT_ASSIGNED,
        title: selectedEmployee
          ? 'Complaint Assigned to You'
          : `New Complaint for ${department.code}`,
        message: selectedEmployee
          ? `You have been assigned to handle "${report.title}" (${department.name}).`
          : `A civic complaint "${report.title}" has been assigned to ${department.name}.`
      });
    }

    return updatedReport;
  }
}

module.exports = new ReportService();
module.exports.ReportService = ReportService;
