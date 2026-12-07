const { IssueReport } = require('../reports/report.model');
const { ReportComment, CommentVisibility } = require('./comment.model');
const { ResolutionEvidence, EvidenceVisibility } = require('./evidence.model');
const {
  ActivityLog,
  ActivityEventTypes,
  ActivityVisibility,
  ActorTypes
} = require('../sla/activity-log.model');
const { NotificationEvents } = require('../notifications/notification.model');
const notificationService = require('../notifications/notification.service');
const slaService = require('../sla/sla.service');
const cloudinaryService = require('../../config/cloudinary');
const { UserRoles } = require('../users/user.model');
const { isApprovedEmployee, isPendingOrRejectedApplicant } = require('../../shared/middleware/auth.middleware');
const {
  AppError,
  ForbiddenError,
  NotFoundError,
  ValidationError
} = require('../../shared/errors/app-error');

const INTERNAL_ONLY_ACTIVITY_TYPES = new Set([
  ActivityEventTypes.INTERNAL_NOTE_ADDED,
  ActivityEventTypes.EVIDENCE_DELETED,
  ActivityEventTypes.SLA_MARKED_AT_RISK,
  ActivityEventTypes.SLA_BREACHED,
  ActivityEventTypes.SLA_ESCALATED,
  ActivityEventTypes.ESCALATION_ACKNOWLEDGED,
  ActivityEventTypes.SLA_CONFIG_UPDATED
]);

class DiscussionService {
  constructor(
    notifService = notificationService,
    slaSvc = slaService,
    cloudService = cloudinaryService
  ) {
    this.notifService = notifService;
    this.slaService = slaSvc;
    this.cloudService = cloudService;
  }

  isStaffUser(user) {
    return Boolean(user && (user.role === UserRoles.ADMIN || isApprovedEmployee(user)));
  }

  /**
   * Enforce Rule 1 ownership/role check for report sub-resources (Citizen, Admin, or assigned Dept Employee).
   */
  async verifyReportAccess(reportId, user) {
    if (isPendingOrRejectedApplicant(user)) {
      throw new ForbiddenError('Access forbidden: pending or rejected employee applications cannot access reports');
    }

    const report = await IssueReport.findById(reportId).select(
      '_id title citizen assignedDepartment assignedEmployee status category priority createdAt'
    );
    if (!report) {
      throw new NotFoundError(`IssueReport with ID ${reportId} not found`);
    }

    if (!user) {
      throw new ForbiddenError('Access forbidden');
    }

    if (user.role === UserRoles.ADMIN) {
      return report;
    }

    if (user.role === UserRoles.DEPARTMENT_EMPLOYEE) {
      if (!isApprovedEmployee(user)) {
        throw new ForbiddenError('Access forbidden: department employee account is not approved or active');
      }
      const reportDeptId = report.assignedDepartment?._id
        ? report.assignedDepartment._id.toString()
        : report.assignedDepartment?.toString() || null;
      if (!reportDeptId || reportDeptId !== user.department.toString()) {
        throw new ForbiddenError('Access forbidden: you can only access complaints assigned to your department');
      }
      return report;
    }

    const ownerId = report.citizen?._id ? report.citizen._id.toString() : report.citizen.toString();
    if (ownerId !== user.id.toString()) {
      throw new ForbiddenError('Access forbidden: you can access only your own reports');
    }

    return report;
  }

  serializeTimelineEntry(log) {
    const actorName =
      log.actor?.name ||
      (log.actorType === ActorTypes.SYSTEM
        ? 'System'
        : log.actorType === ActorTypes.ADMIN
          ? 'Municipal Admin'
          : log.actorType === ActorTypes.DEPARTMENT_EMPLOYEE
            ? 'Department Staff'
            : 'Citizen');

    return {
      _id: log._id,
      report: log.report,
      eventType: log.eventType,
      description: log.description || log.note || log.eventType.replace(/_/g, ' '),
      actorName,
      actorRole: log.actor?.role || log.actorType,
      actorType: log.actorType,
      visibility: log.visibility || ActivityVisibility.PUBLIC,
      previousValue: log.previousValue ?? null,
      newValue: log.newValue ?? null,
      escalationLevel: log.escalationLevel ?? null,
      createdAt: log.createdAt
    };
  }

  serializeComment(comment) {
    const obj = typeof comment.toJSON === 'function' ? comment.toJSON() : { ...comment };
    return {
      _id: obj._id,
      report: obj.report,
      author: obj.author
        ? {
          _id: obj.author._id || obj.author,
          name: obj.author.name || (obj.authorRole === 'ADMIN' ? 'Municipal Admin' : 'Citizen'),
          role: obj.author.role || obj.authorRole
        }
        : null,
      authorRole: obj.authorRole,
      body: obj.body,
      visibility: obj.visibility,
      isEdited: Boolean(obj.isEdited),
      editedAt: obj.editedAt || null,
      createdAt: obj.createdAt,
      updatedAt: obj.updatedAt
    };
  }

  serializeEvidence(evidence) {
    const obj = typeof evidence.toJSON === 'function' ? evidence.toJSON() : { ...evidence };
    delete obj.publicId;
    return {
      _id: obj._id,
      report: obj.report,
      uploadedBy: obj.uploadedBy
        ? {
          _id: obj.uploadedBy._id || obj.uploadedBy,
          name: obj.uploadedBy.name || 'Municipal Admin',
          role: obj.uploadedBy.role || 'ADMIN'
        }
        : null,
      url: obj.url,
      caption: obj.caption || '',
      evidenceType: obj.evidenceType,
      visibility: obj.visibility,
      mimeType: obj.mimeType || null,
      fileSizeBytes: obj.fileSizeBytes || null,
      originalFilename: obj.originalFilename || null,
      createdAt: obj.createdAt
    };
  }

  /**
   * Chronological activity timeline for a complaint.
   * Strictly enforces visibility at both DB query and serializer levels.
   */
  async getReportTimeline(reportId, user, { visibility, page = 1, limit = 50 } = {}) {
    const report = await this.verifyReportAccess(reportId, user);
    const isStaff = this.isStaffUser(user);

    if (!isStaff && visibility === ActivityVisibility.INTERNAL) {
      throw new ForbiddenError('Access forbidden: internal activity logs are restricted to municipal staff');
    }

    const query = { report: reportId };
    if (!isStaff) {
      query.visibility = { $ne: ActivityVisibility.INTERNAL };
      query.eventType = { $nin: Array.from(INTERNAL_ONLY_ACTIVITY_TYPES) };
    } else if (visibility) {
      query.visibility = visibility;
    }

    const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 100);
    const safePage = Math.max(parseInt(page, 10) || 1, 1);
    const skip = (safePage - 1) * safeLimit;

    const [logs, totalCount] = await Promise.all([
      ActivityLog.find(query)
        .sort({ createdAt: 1, _id: 1 })
        .skip(skip)
        .limit(safeLimit)
        .populate('actor', 'name role'),
      ActivityLog.countDocuments(query)
    ]);

    // Defense-in-depth serialization filter
    const filteredLogs = isStaff
      ? logs
      : logs.filter(
        (l) =>
          l.visibility !== ActivityVisibility.INTERNAL &&
          !INTERNAL_ONLY_ACTIVITY_TYPES.has(l.eventType)
      );

    const timeline = filteredLogs.map((l) => this.serializeTimelineEntry(l));

    // Include synthesized creation baseline only if report predates ActivityLog creation tracking
    if (
      safePage === 1 &&
      !visibility &&
      !timeline.some((e) => e.eventType === ActivityEventTypes.REPORT_CREATED)
    ) {
      const hasAnyCreatedLog = await ActivityLog.exists({
        report: reportId,
        eventType: ActivityEventTypes.REPORT_CREATED
      });
      if (!hasAnyCreatedLog) {
        timeline.unshift({
          _id: `origin-${report._id}`,
          report: report._id,
          eventType: ActivityEventTypes.REPORT_CREATED,
          description: `Complaint submitted (${report.category.replace(/_/g, ' ')})`,
          actorName: 'Citizen',
          actorRole: ActorTypes.CITIZEN,
          actorType: ActorTypes.CITIZEN,
          visibility: ActivityVisibility.PUBLIC,
          previousValue: null,
          newValue: 'SUBMITTED',
          escalationLevel: null,
          createdAt: report.createdAt
        });
      }
    }

    return {
      timeline,
      pagination: {
        page: safePage,
        limit: safeLimit,
        totalCount,
        totalPages: Math.ceil(totalCount / safeLimit) || 1
      }
    };
  }

  /**
   * List discussion comments for a complaint.
   * Internal notes are excluded at DB query AND response serialization levels for citizens.
   */
  async listComments(reportId, user, { visibility, page = 1, limit = 50 } = {}) {
    await this.verifyReportAccess(reportId, user);
    const isStaff = this.isStaffUser(user);

    if (!isStaff && visibility === CommentVisibility.INTERNAL) {
      throw new ForbiddenError('Access forbidden: internal notes are restricted to municipal staff');
    }

    const query = { report: reportId };
    if (!isStaff) {
      query.visibility = CommentVisibility.PUBLIC;
    } else if (visibility) {
      query.visibility = visibility;
    }

    const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 100);
    const safePage = Math.max(parseInt(page, 10) || 1, 1);
    const skip = (safePage - 1) * safeLimit;

    const [docs, totalCount] = await Promise.all([
      ReportComment.find(query)
        .sort({ createdAt: 1, _id: 1 })
        .skip(skip)
        .limit(safeLimit)
        .populate('author', 'name role'),
      ReportComment.countDocuments(query)
    ]);

    const visibleDocs = isStaff
      ? docs
      : docs.filter((doc) => doc.visibility === CommentVisibility.PUBLIC);

    return {
      comments: visibleDocs.map((doc) => this.serializeComment(doc)),
      pagination: {
        page: safePage,
        limit: safeLimit,
        totalCount,
        totalPages: Math.ceil(totalCount / safeLimit) || 1
      }
    };
  }

  /**
   * Create a public reply/comment or (Admin / Dept Employee) internal note.
   */
  async createComment(reportId, { body, visibility }, user) {
    const report = await this.verifyReportAccess(reportId, user);
    const isAdmin = user.role === UserRoles.ADMIN;
    const isEmployee = isApprovedEmployee(user);
    const isStaff = isAdmin || isEmployee;

    if (!isStaff && visibility === CommentVisibility.INTERNAL) {
      throw new ForbiddenError('Access forbidden: only municipal staff can create internal notes');
    }

    const resolvedVisibility = isStaff
      ? visibility || CommentVisibility.PUBLIC
      : CommentVisibility.PUBLIC;

    const resolvedAuthorRole = isAdmin
      ? 'ADMIN'
      : isEmployee
        ? 'DEPARTMENT_EMPLOYEE'
        : 'CITIZEN';

    const comment = await ReportComment.create({
      report: report._id,
      author: user.id,
      authorRole: resolvedAuthorRole,
      body,
      visibility: resolvedVisibility
    });

    await comment.populate('author', 'name role');

    const isInternal = resolvedVisibility === CommentVisibility.INTERNAL;
    const actorType = isAdmin
      ? ActorTypes.ADMIN
      : isEmployee
        ? ActorTypes.DEPARTMENT_EMPLOYEE
        : ActorTypes.CITIZEN;

    await this.slaService.logEvent({
      reportId: report._id,
      eventType: isInternal
        ? ActivityEventTypes.INTERNAL_NOTE_ADDED
        : ActivityEventTypes.PUBLIC_COMMENT_ADDED,
      actorId: user.id,
      actorType,
      visibility: isInternal ? ActivityVisibility.INTERNAL : ActivityVisibility.PUBLIC,
      description: isInternal
        ? `Internal ${isEmployee ? 'department' : 'administrative'} note added`
        : isAdmin
          ? 'Municipal reply posted in discussion'
          : isEmployee
            ? 'Department staff reply posted in discussion'
            : 'Citizen posted a comment in discussion',
      note: isInternal ? 'Internal staff note added' : 'Public discussion comment added',
      dedupeKey: `COMMENT:${comment._id}`
    });

    // Notify appropriate party for PUBLIC comments only (never expose internal notes)
    if (!isInternal) {
      const ownerId = report.citizen?._id ? report.citizen._id.toString() : report.citizen.toString();
      if (isStaff) {
        if (ownerId !== user.id.toString()) {
          await this.notifService.notifyCitizen({
            recipientId: ownerId,
            reportId: report._id,
            event: NotificationEvents.ADMIN_REPLY_ADDED,
            title: isEmployee ? 'Department Staff Reply' : 'New Municipal Reply',
            message: `${isEmployee ? 'A department employee' : 'A municipal administrator'
              } replied on your report "${report.title}".`
          });
        }
      } else {
        await this.notifService.notifyAdmins({
          reportId: report._id,
          event: NotificationEvents.COMMENT_ADDED,
          title: 'New Citizen Comment',
          message: `Citizen commented on report "${report.title}".`,
          excludeUserId: user.id
        });
        if (
          report.assignedDepartment &&
          typeof this.notifService.notifyDepartmentEmployees === 'function'
        ) {
          await this.notifService.notifyDepartmentEmployees({
            departmentId: report.assignedDepartment,
            reportId: report._id,
            event: NotificationEvents.COMMENT_ADDED,
            title: 'New Citizen Comment',
            message: `Citizen commented on assigned report "${report.title}".`,
            excludeUserId: user.id
          });
        }
      }
    }

    return this.serializeComment(comment);
  }

  /**
   * Edit an existing comment (Author for own public comment, or Admin).
   */
  async updateComment(reportId, commentId, { body }, user) {
    await this.verifyReportAccess(reportId, user);
    const isAdmin = user.role === 'ADMIN';

    const comment = await ReportComment.findOne({ _id: commentId, report: reportId });
    if (!comment) {
      throw new NotFoundError(`Comment with ID ${commentId} not found`);
    }

    if (!isAdmin) {
      if (comment.visibility !== CommentVisibility.PUBLIC) {
        throw new ForbiddenError('Access forbidden: cannot edit internal administrative notes');
      }
      if (comment.author.toString() !== user.id.toString()) {
        throw new ForbiddenError('Access forbidden: you can only edit your own comments');
      }
    }

    comment.body = body;
    comment.isEdited = true;
    comment.editedAt = new Date();
    await comment.save();
    await comment.populate('author', 'name role');

    return this.serializeComment(comment);
  }

  /**
   * Delete a comment (Author for own public comment, or Admin).
   */
  async deleteComment(reportId, commentId, user) {
    await this.verifyReportAccess(reportId, user);
    const isAdmin = user.role === 'ADMIN';

    const comment = await ReportComment.findOne({ _id: commentId, report: reportId });
    if (!comment) {
      throw new NotFoundError(`Comment with ID ${commentId} not found`);
    }

    if (!isAdmin) {
      if (comment.visibility !== CommentVisibility.PUBLIC) {
        throw new ForbiddenError('Access forbidden: cannot delete internal administrative notes');
      }
      if (comment.author.toString() !== user.id.toString()) {
        throw new ForbiddenError('Access forbidden: you can only delete your own comments');
      }
    }

    await comment.deleteOne();
    return { deletedId: commentId };
  }

  /**
   * List resolution evidence for a complaint.
   * Non-staff (citizens) receive only PUBLIC evidence; Admins and assigned Dept Employees see both.
   */
  async listEvidence(reportId, user, { visibility, evidenceType, page = 1, limit = 25 } = {}) {
    await this.verifyReportAccess(reportId, user);
    const isStaff = this.isStaffUser(user);

    if (!isStaff && visibility === EvidenceVisibility.INTERNAL) {
      throw new ForbiddenError('Access forbidden: internal evidence is restricted to municipal staff');
    }

    const query = { report: reportId };
    if (!isStaff) {
      query.visibility = EvidenceVisibility.PUBLIC;
    } else if (visibility) {
      query.visibility = visibility;
    }
    if (evidenceType) {
      query.evidenceType = evidenceType;
    }

    const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 25, 1), 50);
    const safePage = Math.max(parseInt(page, 10) || 1, 1);
    const skip = (safePage - 1) * safeLimit;

    const [docs, totalCount] = await Promise.all([
      ResolutionEvidence.find(query)
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(safeLimit)
        .populate('uploadedBy', 'name role'),
      ResolutionEvidence.countDocuments(query)
    ]);

    const visibleDocs = isStaff
      ? docs
      : docs.filter((doc) => doc.visibility === EvidenceVisibility.PUBLIC);

    return {
      evidence: visibleDocs.map((doc) => this.serializeEvidence(doc)),
      pagination: {
        page: safePage,
        limit: safeLimit,
        totalCount,
        totalPages: Math.ceil(totalCount / safeLimit) || 1
      }
    };
  }

  /**
   * Upload resolution evidence image via existing Cloudinary infrastructure (Admin or assigned Dept Employee).
   */
  async uploadEvidence(reportId, { caption = '', evidenceType, visibility }, file, staffUser) {
    const isAdmin = staffUser && staffUser.role === UserRoles.ADMIN;
    const isEmployee = isApprovedEmployee(staffUser);

    if (!isAdmin && !isEmployee) {
      throw new ForbiddenError('Access forbidden: only administrators or approved department employees can upload resolution evidence');
    }

    const report = await this.verifyReportAccess(reportId, staffUser);

    if (!file || !file.buffer) {
      throw new ValidationError('Please select an evidence image file to upload');
    }

    let uploadedAsset;
    try {
      uploadedAsset = await this.cloudService.uploadImageStream(file.buffer, {
        folder: 'fixmystreet/evidence'
      });
    } catch (err) {
      if (err instanceof AppError) {
        throw err;
      }
      throw new AppError(
        `Cloudinary upload failed: ${err.message || 'Service unavailable'}`,
        502
      );
    }

    const resolvedVisibility = visibility || EvidenceVisibility.PUBLIC;

    let evidence;
    try {
      evidence = await ResolutionEvidence.create({
        report: report._id,
        uploadedBy: staffUser.id,
        url: uploadedAsset.secure_url,
        publicId: uploadedAsset.public_id,
        caption,
        evidenceType,
        visibility: resolvedVisibility,
        mimeType: file.mimetype || null,
        fileSizeBytes: file.size || null,
        originalFilename: file.originalname || null
      });
    } catch (dbErr) {
      if (uploadedAsset && uploadedAsset.public_id) {
        await this.cloudService.deleteImage(uploadedAsset.public_id);
      }
      throw dbErr;
    }

    await evidence.populate('uploadedBy', 'name role');

    const isInternal = resolvedVisibility === EvidenceVisibility.INTERNAL;
    await this.slaService.logEvent({
      reportId: report._id,
      eventType: ActivityEventTypes.EVIDENCE_UPLOADED,
      actorId: staffUser.id,
      actorType: isEmployee ? ActorTypes.DEPARTMENT_EMPLOYEE : ActorTypes.ADMIN,
      visibility: isInternal ? ActivityVisibility.INTERNAL : ActivityVisibility.PUBLIC,
      newValue: evidenceType,
      description: isInternal
        ? `Internal ${evidenceType.toLowerCase()} evidence uploaded`
        : `Uploaded ${evidenceType.toLowerCase()} resolution evidence${caption ? `: ${caption}` : ''}`,
      note: caption || `Uploaded ${evidenceType} evidence`,
      dedupeKey: `EVIDENCE:${evidence._id}`
    });

    if (!isInternal) {
      const ownerId = report.citizen?._id ? report.citizen._id.toString() : report.citizen.toString();
      if (ownerId !== staffUser.id.toString()) {
        await this.notifService.notifyCitizen({
          recipientId: ownerId,
          reportId: report._id,
          event: NotificationEvents.EVIDENCE_UPLOADED,
          title: 'Resolution Evidence Uploaded',
          message: `Resolution evidence (${evidenceType}) was uploaded for your report "${report.title}".`
        });
      }
    }

    return this.serializeEvidence(evidence);
  }

  /**
   * Delete resolution evidence item and clean up Cloudinary asset (Admin only).
   */
  async deleteEvidence(reportId, evidenceId, adminUser) {
    if (!adminUser || adminUser.role !== 'ADMIN') {
      throw new ForbiddenError('Access forbidden: only administrators can delete resolution evidence');
    }

    await this.verifyReportAccess(reportId, adminUser);

    const evidence = await ResolutionEvidence.findOne({ _id: evidenceId, report: reportId });
    if (!evidence) {
      throw new NotFoundError(`Evidence attachment with ID ${evidenceId} not found`);
    }

    if (evidence.publicId) {
      await this.cloudService.deleteImage(evidence.publicId);
    }

    await evidence.deleteOne();

    await this.slaService.logEvent({
      reportId,
      eventType: ActivityEventTypes.EVIDENCE_DELETED,
      actorId: adminUser.id,
      actorType: ActorTypes.ADMIN,
      visibility: ActivityVisibility.INTERNAL,
      description: `Removed ${evidence.evidenceType.toLowerCase()} evidence attachment`,
      note: `Deleted evidence ${evidenceId}`,
      dedupeKey: `EVIDENCE_DELETED:${evidenceId}`
    });

    return { deletedId: evidenceId };
  }
}

module.exports = new DiscussionService();
module.exports.DiscussionService = DiscussionService;
module.exports.DiscussionService = DiscussionService;
