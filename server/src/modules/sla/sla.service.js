const mongoose = require('mongoose');
const crypto = require('crypto');
const { SlaConfig, DEFAULT_SLA_POLICY } = require('./sla-config.model');
const {
  ActivityLog,
  ActivityEventTypes,
  ActivityVisibility,
  ActorTypes
} = require('./activity-log.model');
const { SchedulerLock } = require('./scheduler-lock.model');
const { IssueReport, SlaStatus, ReportPriority } = require('../reports/report.model');
const { ReportStatus } = require('../reports/report.workflow');
const { NotificationEvents } = require('../notifications/notification.model');
const notificationService = require('../notifications/notification.service');
const {
  calculateTargetHours,
  calculateDeadline,
  evaluateSlaStatus,
  computeTargetEscalationLevel
} = require('./sla.calculator');
const {
  ForbiddenError,
  NotFoundError,
  ValidationError,
  ConflictError
} = require('../../shared/errors/app-error');

const LOCK_ID = 'sla-escalation-runner';
const RECALC_LOCK_ID = 'sla-recalculation-runner';
const LOCK_LEASE_MS = 45000;

class SlaService {
  constructor(notifService = notificationService) {
    this.notifService = notifService;
    this.instanceId = `srv-${crypto.randomBytes(4).toString('hex')}`;
  }

  isDbConnected() {
    return mongoose.connection.readyState === 1;
  }

  /**
   * Retrieve persisted SLA configuration (or defaults when DB is disconnected in isolated unit tests).
   */
  async getConfig() {
    if (!this.isDbConnected()) {
      return {
        ...DEFAULT_SLA_POLICY,
        categoryTargets: { ...DEFAULT_SLA_POLICY.categoryTargets },
        priorityMultipliers: { ...DEFAULT_SLA_POLICY.priorityMultipliers },
        escalationPolicy: DEFAULT_SLA_POLICY.escalationPolicy.map((e) => ({ ...e }))
      };
    }

    let config = await SlaConfig.findOne({ key: 'DEFAULT' }).populate('updatedBy', 'name');
    if (!config) {
      try {
        config = await SlaConfig.create({ key: 'DEFAULT' });
      } catch (err) {
        if (err.code === 11000) {
          config = await SlaConfig.findOne({ key: 'DEFAULT' });
        } else {
          throw err;
        }
      }
    }
    return config;
  }

  /**
   * Update SLA policy configuration (Admin only).
   */
  async updateConfig(input, adminUser) {
    if (!adminUser || adminUser.role !== 'ADMIN') {
      throw new ForbiddenError('Access forbidden: only administrators can update SLA configuration');
    }

    const config = await this.getConfig();
    const previousValue = {
      categoryTargets: config.categoryTargets?.toObject?.() || config.categoryTargets,
      priorityMultipliers: config.priorityMultipliers?.toObject?.() || config.priorityMultipliers,
      atRiskThresholdPercent: config.atRiskThresholdPercent
    };

    if (input.categoryTargets) {
      config.categoryTargets = {
        ...(config.categoryTargets.toObject?.() || config.categoryTargets),
        ...input.categoryTargets
      };
    }
    if (input.priorityMultipliers) {
      config.priorityMultipliers = {
        ...(config.priorityMultipliers.toObject?.() || config.priorityMultipliers),
        ...input.priorityMultipliers
      };
    }
    if (input.atRiskThresholdPercent !== undefined) {
      config.atRiskThresholdPercent = input.atRiskThresholdPercent;
    }
    if (input.schedulerIntervalMinutes !== undefined) {
      config.schedulerIntervalMinutes = input.schedulerIntervalMinutes;
    }
    if (input.escalationPolicy) {
      config.escalationPolicy = [...input.escalationPolicy].sort((a, b) => a.level - b.level);
    }
    config.updatedBy = adminUser.id;

    const saved = await config.save();
    await this.logEvent({
      eventType: ActivityEventTypes.SLA_CONFIG_UPDATED,
      actorId: adminUser.id,
      actorType: ActorTypes.ADMIN,
      visibility: ActivityVisibility.INTERNAL,
      previousValue,
      newValue: {
        categoryTargets: saved.categoryTargets?.toObject?.() || saved.categoryTargets,
        priorityMultipliers: saved.priorityMultipliers?.toObject?.() || saved.priorityMultipliers,
        atRiskThresholdPercent: saved.atRiskThresholdPercent
      },
      description: 'Updated SLA policy configuration',
      note: 'Updated SLA policy configuration'
    });

    return saved;
  }

  /**
   * Compute initial SLA assignment object for a newly submitted complaint.
   */
  async buildInitialSla(category, priority, now = new Date()) {
    const config = await this.getConfig();
    const targetHours = calculateTargetHours(config, category, priority);
    const deadlineAt = calculateDeadline(now, targetHours);

    return {
      targetHours,
      deadlineAt,
      status: SlaStatus.ON_TRACK,
      escalationLevel: 0
    };
  }

  /**
   * Record an SLA, Lifecycle, Discussion, or Evidence event into ActivityLog.
   * Supports optional dedupeKey per report to prevent duplicate timeline entries.
   */
  async logEvent({
    reportId = null,
    eventType,
    actorId = null,
    actorType = ActorTypes.SYSTEM,
    visibility = ActivityVisibility.PUBLIC,
    previousValue = null,
    newValue = null,
    escalationLevel = null,
    description = null,
    note = null,
    dedupeKey = null
  }) {
    if (!this.isDbConnected()) {
      return null;
    }
    const globalEvents = new Set([
      ActivityEventTypes.SLA_CONFIG_UPDATED,
      ActivityEventTypes.SLA_RECALCULATED,
      ActivityEventTypes.EMPLOYEE_APPLICATION_SUBMITTED,
      ActivityEventTypes.EMPLOYEE_APPLICATION_RESUBMITTED,
      ActivityEventTypes.EMPLOYEE_APPLICATION_APPROVED,
      ActivityEventTypes.EMPLOYEE_APPLICATION_REJECTED,
      ActivityEventTypes.EMPLOYEE_ACCESS_UPDATED
    ]);
    if (!reportId && !globalEvents.has(eventType)) {
      return null;
    }

    if (reportId && dedupeKey) {
      const existing = await ActivityLog.findOne({ report: reportId, dedupeKey });
      if (existing) {
        return existing;
      }
    }

    try {
      return await ActivityLog.create({
        report: reportId,
        eventType,
        actor: actorId,
        actorType,
        visibility,
        previousValue,
        newValue,
        escalationLevel,
        description: description || note || null,
        note: note || description || null,
        dedupeKey
      });
    } catch (err) {
      if (err && err.code === 11000 && reportId && dedupeKey) {
        return ActivityLog.findOne({ report: reportId, dedupeKey });
      }
      throw err;
    }
  }

  /**
   * Synchronize live SLA evaluation and sanitize internal escalation fields based on caller role.
   * - ADMIN: full SLA metadata
   * - DEPARTMENT_EMPLOYEE: operational SLA fields (status, targetHours, deadlineAt, escalationLevel, resolved info)
   * - CITIZEN / others: escalation and recalculation internals stripped
   */
  applyLiveSlaToReport(report, config, user) {
    if (!report || !report.sla) return report;

    const liveStatus = evaluateSlaStatus(report, config, new Date());
    report.sla.status = liveStatus;

    if (user && user.role === 'DEPARTMENT_EMPLOYEE') {
      report.sla.escalationAcknowledgedBy = undefined;
      report.sla.escalationAckNote = undefined;
      report.sla.atRiskNotifiedAt = undefined;
      report.sla.recalculatedAt = undefined;
      report.sla.history = undefined;
      return report;
    }

    if (user && user.role !== 'ADMIN') {
      // Strip internal administrative escalation fields from citizen responses
      report.sla.escalationLevel = undefined;
      report.sla.lastEscalatedAt = undefined;
      report.sla.escalationAcknowledgedAt = undefined;
      report.sla.escalationAcknowledgedBy = undefined;
      report.sla.escalationAckNote = undefined;
      report.sla.atRiskNotifiedAt = undefined;
      report.sla.atRiskAt = undefined;
      report.sla.recalculatedAt = undefined;
      report.sla.history = undefined;
    }

    return report;
  }

  /**
   * Operational SLA & complaint counts scoped strictly to an approved Department Employee's department.
   */
  async getDepartmentSlaStats(user, now = new Date()) {
    if (!user || user.role !== 'DEPARTMENT_EMPLOYEE' || !user.department) {
      throw new ForbiddenError('Access forbidden: approved department membership required');
    }

    const config = await this.getConfig();
    const reports = await IssueReport.find({ assignedDepartment: user.department })
      .select('status priority category sla assignedEmployee createdAt')
      .lean();

    const stats = {
      totalReports: reports.length,
      assignedCount: 0,
      inProgressCount: 0,
      resolvedCount: 0,
      assignedToMeCount: 0,
      atRiskCount: 0,
      breachedCount: 0,
      onTrackCount: 0
    };

    for (const report of reports) {
      if (report.status === ReportStatus.ASSIGNED) stats.assignedCount += 1;
      else if (report.status === ReportStatus.IN_PROGRESS) stats.inProgressCount += 1;
      else if (report.status === ReportStatus.RESOLVED) stats.resolvedCount += 1;

      if (report.assignedEmployee && report.assignedEmployee.toString() === user.id.toString()) {
        stats.assignedToMeCount += 1;
      }

      if (report.status !== ReportStatus.RESOLVED && report.status !== ReportStatus.REJECTED && report.sla?.deadlineAt) {
        const liveStatus = evaluateSlaStatus(report, config, now);
        if (liveStatus === SlaStatus.AT_RISK) stats.atRiskCount += 1;
        else if (liveStatus === SlaStatus.BREACHED) stats.breachedCount += 1;
        else if (liveStatus === SlaStatus.ON_TRACK) stats.onTrackCount += 1;
      }
    }

    return stats;
  }

  /**
   * Get SLA summary statistics (Admin only).
   */
  async getSlaStats(now = new Date()) {
    const config = await this.getConfig();
    const reports = await IssueReport.find({})
      .select('status priority category sla createdAt')
      .lean();

    const summary = {
      totalReports: reports.length,
      onTrack: 0,
      atRisk: 0,
      breached: 0,
      unassigned: 0,
      resolved: 0,
      rejected: 0,
      overdueCount: 0,
      resolvedWithinSla: 0,
      resolvedAfterSla: 0,
      complianceRate: 0,
      byEscalationLevel: { level0: 0, level1: 0, level2: 0, level3: 0 }
    };

    for (const report of reports) {
      if (report.status === ReportStatus.REJECTED) {
        summary.rejected += 1;
        continue;
      }

      if (report.status !== ReportStatus.RESOLVED && (!report.sla || !report.sla.deadlineAt)) {
        summary.unassigned += 1;
        continue;
      }

      const liveStatus = evaluateSlaStatus(report, config, now);
      if (liveStatus === SlaStatus.ON_TRACK) summary.onTrack += 1;
      else if (liveStatus === SlaStatus.AT_RISK) summary.atRisk += 1;
      else if (liveStatus === SlaStatus.BREACHED) {
        summary.breached += 1;
        summary.overdueCount += 1;
      } else if (liveStatus === SlaStatus.RESOLVED) {
        summary.resolved += 1;
        if (report.sla?.resolvedWithinSla === true) summary.resolvedWithinSla += 1;
        else if (report.sla?.resolvedWithinSla === false) summary.resolvedAfterSla += 1;
      }

      const level = report.sla?.escalationLevel || 0;
      if (level === 0) summary.byEscalationLevel.level0 += 1;
      else if (level === 1) summary.byEscalationLevel.level1 += 1;
      else if (level === 2) summary.byEscalationLevel.level2 += 1;
      else summary.byEscalationLevel.level3 += 1;
    }

    summary.complianceRate =
      summary.resolved > 0
        ? Math.round((summary.resolvedWithinSla / summary.resolved) * 100)
        : 0;

    return summary;
  }

  /**
   * Filterable list of reports with live SLA evaluation (Admin only).
   */
  async listSlaReports(filters = {}) {
    const {
      slaStatus,
      escalationLevel,
      overdueOnly,
      category,
      priority,
      page = 1,
      limit = 20
    } = filters;

    const config = await this.getConfig();
    const now = new Date();
    const dbQuery = {};
    if (category) dbQuery.category = category;
    if (priority) dbQuery.priority = priority;
    if (escalationLevel !== undefined) {
      dbQuery['sla.escalationLevel'] = escalationLevel;
    }
    if (overdueOnly) {
      dbQuery.status = { $nin: [ReportStatus.RESOLVED, ReportStatus.REJECTED] };
      dbQuery['sla.deadlineAt'] = { $lte: now };
    }

    const candidates = await IssueReport.find(dbQuery)
      .sort({ 'sla.deadlineAt': 1, createdAt: -1 })
      .populate('citizen', 'name')
      .populate('assignedDepartment', 'name code')
      .populate('sla.escalationAcknowledgedBy', 'name');

    const enriched = candidates.map((doc) => {
      const liveStatus = evaluateSlaStatus(doc, config, now);
      doc.sla.status = liveStatus;
      return doc;
    });

    const filtered = slaStatus
      ? enriched.filter((r) => r.sla?.status === slaStatus)
      : enriched;

    const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 50);
    const safePage = Math.max(parseInt(page, 10) || 1, 1);
    const totalCount = filtered.length;
    const startIdx = (safePage - 1) * safeLimit;
    const reports = filtered.slice(startIdx, startIdx + safeLimit);

    return {
      reports,
      pagination: {
        page: safePage,
        limit: safeLimit,
        totalCount,
        totalPages: Math.ceil(totalCount / safeLimit) || 1
      }
    };
  }

  /**
   * Retrieve SLA & escalation details for a single report with role-based sanitization.
   */
  async getReportSlaDetails(reportId, user) {
    if (
      user &&
      user.role !== 'ADMIN' &&
      (user.employeeStatus === 'PENDING' ||
        user.employeeStatus === 'REJECTED' ||
        user.employeeStatus === 'SUSPENDED')
    ) {
      throw new ForbiddenError('Access forbidden: pending or rejected employee applications cannot access SLA details');
    }

    const report = await IssueReport.findById(reportId)
      .populate('assignedDepartment', 'name code')
      .populate('sla.escalationAcknowledgedBy', 'name');

    if (!report) {
      throw new NotFoundError(`IssueReport with ID ${reportId} not found`);
    }

    if (user.role === 'DEPARTMENT_EMPLOYEE') {
      const reportDeptId = report.assignedDepartment?._id
        ? report.assignedDepartment._id.toString()
        : report.assignedDepartment?.toString() || null;
      if (!user.department || user.employeeStatus !== 'APPROVED' || !reportDeptId || reportDeptId !== user.department.toString()) {
        throw new ForbiddenError('Access forbidden: this complaint is not assigned to your department');
      }
    } else if (user.role !== 'ADMIN') {
      const ownerId = report.citizen?._id ? report.citizen._id.toString() : report.citizen.toString();
      if (ownerId !== user.id.toString()) {
        throw new ForbiddenError('Access forbidden: you can access only your own reports');
      }
    }

    const config = await this.getConfig();
    this.applyLiveSlaToReport(report, config, user);

    return {
      reportId: report._id,
      title: report.title,
      category: report.category,
      priority: report.priority,
      status: report.status,
      sla: report.sla
    };
  }

  /**
   * Retrieve ActivityLog audit trail for a report (Admin only).
   */
  async getReportHistory(reportId, { page = 1, limit = 20 } = {}) {
    const exists = await IssueReport.exists({ _id: reportId });
    if (!exists) {
      throw new NotFoundError(`IssueReport with ID ${reportId} not found`);
    }

    const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 50);
    const safePage = Math.max(parseInt(page, 10) || 1, 1);
    const skip = (safePage - 1) * safeLimit;

    const [logs, totalCount] = await Promise.all([
      ActivityLog.find({ report: reportId })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(safeLimit)
        .populate('actor', 'name role'),
      ActivityLog.countDocuments({ report: reportId })
    ]);

    return {
      logs,
      pagination: {
        page: safePage,
        limit: safeLimit,
        totalCount,
        totalPages: Math.ceil(totalCount / safeLimit) || 1
      }
    };
  }

  /**
   * Retrieve global recent SLA & escalation ActivityLog history (Admin only).
   */
  async getGlobalHistory({ page = 1, limit = 20 } = {}) {
    const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 50);
    const safePage = Math.max(parseInt(page, 10) || 1, 1);
    const skip = (safePage - 1) * safeLimit;

    const [logs, totalCount] = await Promise.all([
      ActivityLog.find({})
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(safeLimit)
        .populate('report', 'title category priority status')
        .populate('actor', 'name role'),
      ActivityLog.countDocuments({})
    ]);

    return {
      logs,
      pagination: {
        page: safePage,
        limit: safeLimit,
        totalCount,
        totalPages: Math.ceil(totalCount / safeLimit) || 1
      }
    };
  }

  /**
   * Acknowledge an active escalation (Admin only).
   */
  async acknowledgeEscalation(reportId, { note } = {}, adminUser) {
    if (!adminUser || adminUser.role !== 'ADMIN') {
      throw new ForbiddenError('Access forbidden: only administrators can acknowledge escalations');
    }

    const report = await IssueReport.findById(reportId);
    if (!report) {
      throw new NotFoundError(`IssueReport with ID ${reportId} not found`);
    }

    if (!report.sla || (report.sla.escalationLevel || 0) < 1) {
      throw new ValidationError('This report does not have an active escalation to acknowledge');
    }

    const now = new Date();
    report.sla.escalationAcknowledgedAt = now;
    report.sla.escalationAcknowledgedBy = adminUser.id;
    report.sla.escalationAckNote = note || 'Escalation acknowledged by administrator';
    await report.save();

    await this.logEvent({
      reportId: report._id,
      eventType: ActivityEventTypes.ESCALATION_ACKNOWLEDGED,
      actorId: adminUser.id,
      actorType: ActorTypes.ADMIN,
      visibility: ActivityVisibility.INTERNAL,
      escalationLevel: report.sla.escalationLevel,
      description: `Escalation Level ${report.sla.escalationLevel} acknowledged`,
      note: report.sla.escalationAckNote
    });

    return report;
  }

  /**
   * Acquire distributed lease lock in MongoDB to guard multi-instance scheduler/recalculation executions.
   */
  async acquireSchedulerLock(now = new Date(), lockKey = LOCK_ID) {
    const leaseUntil = new Date(now.getTime() + LOCK_LEASE_MS);
    try {
      const lock = await SchedulerLock.findOneAndUpdate(
        {
          _id: lockKey,
          $or: [{ lockedUntil: { $lte: now } }, { lockedUntil: null }]
        },
        {
          $set: {
            _id: lockKey,
            lockedBy: this.instanceId,
            lockedUntil: leaseUntil
          }
        },
        { upsert: true, new: true }
      );
      return Boolean(lock && lock.lockedBy === this.instanceId);
    } catch (err) {
      // Duplicate key error means another instance concurrently inserted the active lock
      if (err.code === 11000) {
        return false;
      }
      throw err;
    }
  }

  async releaseSchedulerLock(lockKey = LOCK_ID) {
    try {
      await SchedulerLock.findOneAndUpdate(
        { _id: lockKey, lockedBy: this.instanceId },
        { $set: { lockedUntil: new Date(0) } }
      );
    } catch (err) {
      console.error('[SLA Scheduler] Failed to release lock:', err.message);
    }
  }

  async saveRecalculatedReport(report) {
    return report.save();
  }

  /**
   * Recalculate SLA deadlines and statuses for all eligible active complaints (including legacy null deadlines)
   * using each complaint's original createdAt and current SLA configuration, while preserving SLA history.
   */
  async recalculateExistingSlas(adminUser, { reason, now = new Date(), batchSize = 50 } = {}) {
    if (!adminUser || adminUser.role !== 'ADMIN') {
      throw new ForbiddenError('Access forbidden: only administrators can recalculate existing SLAs');
    }

    if (!this.isDbConnected()) {
      throw new ValidationError('Database connection is required for SLA recalculation');
    }

    const locked = await this.acquireSchedulerLock(now, RECALC_LOCK_ID);
    if (!locked) {
      throw new ConflictError('An SLA recalculation is already in progress. Please try again shortly.');
    }

    const summary = {
      totalEligible: 0,
      updatedCount: 0,
      backfilledCount: 0,
      skippedCount: 0,
      failedCount: 0,
      errors: []
    };

    try {
      const config = await this.getConfig();
      const safeBatchSize = Math.min(Math.max(parseInt(batchSize, 10) || 50, 1), 200);
      let lastId = null;

      // Keyset pagination across active complaints without loading the entire collection into memory
      while (true) {
        const query = {
          status: { $nin: [ReportStatus.RESOLVED, ReportStatus.REJECTED] }
        };
        if (lastId) {
          query._id = { $gt: lastId };
        }

        const batch = await IssueReport.find(query)
          .sort({ _id: 1 })
          .limit(safeBatchSize);

        if (batch.length === 0) {
          break;
        }

        lastId = batch[batch.length - 1]._id;
        summary.totalEligible += batch.length;

        for (const report of batch) {
          try {
            const priority = report.priority || ReportPriority.MEDIUM;
            const revisedTargetHours = calculateTargetHours(config, report.category, priority);
            const originDate = report.createdAt || now;
            const revisedDeadlineAt = calculateDeadline(originDate, revisedTargetHours);

            const isLegacyBackfill = !report.sla || !report.sla.deadlineAt;
            const previousTargetHours = isLegacyBackfill ? null : (report.sla.targetHours ?? null);
            const previousDeadlineAt = isLegacyBackfill ? null : (report.sla.deadlineAt ?? null);
            const previousStatus = isLegacyBackfill ? null : (report.sla.status ?? null);

            const evalCandidate = {
              status: report.status,
              sla: {
                targetHours: revisedTargetHours,
                deadlineAt: revisedDeadlineAt,
                status: report.sla?.status || SlaStatus.ON_TRACK
              }
            };
            const newStatus = evaluateSlaStatus(evalCandidate, config, now);

            const sameTarget = previousTargetHours === revisedTargetHours;
            const sameDeadline =
              previousDeadlineAt &&
              new Date(previousDeadlineAt).getTime() === revisedDeadlineAt.getTime();
            const sameStatus = previousStatus === newStatus;

            // Idempotency: skip if active report already reflects exact target, deadline, and status
            if (!isLegacyBackfill && sameTarget && sameDeadline && sameStatus) {
              summary.skippedCount += 1;
              continue;
            }

            if (!report.sla) {
              report.sla = {};
            }

            const existingHistory = Array.isArray(report.sla.history) ? report.sla.history : [];
            const historyEntry = {
              type: isLegacyBackfill ? 'LEGACY_BACKFILL' : 'RECALCULATION',
              previousTargetHours,
              previousDeadlineAt,
              newTargetHours: revisedTargetHours,
              newDeadlineAt: revisedDeadlineAt,
              previousStatus,
              newStatus,
              recalculatedAt: now,
              initiatedBy: adminUser.id,
              reason:
                reason ||
                (isLegacyBackfill
                  ? 'Legacy SLA backfill from original submission date'
                  : 'SLA recalculated from updated policy configuration'),
              policyUpdatedAt: config.updatedAt || null
            };

            report.sla.targetHours = revisedTargetHours;
            report.sla.deadlineAt = revisedDeadlineAt;
            report.sla.status = newStatus;
            report.sla.recalculatedAt = now;

            // Preserve historical escalation & breach timestamps; set breach/at-risk timestamps if newly crossed
            if (newStatus === SlaStatus.BREACHED && !report.sla.breachedAt) {
              report.sla.breachedAt = now;
            } else if (newStatus === SlaStatus.AT_RISK && !report.sla.atRiskAt) {
              report.sla.atRiskAt = now;
            }

            report.sla.history = [...existingHistory, historyEntry];

            await this.saveRecalculatedReport(report);

            if (isLegacyBackfill) {
              summary.backfilledCount += 1;
            } else {
              summary.updatedCount += 1;
            }

            await this.logEvent({
              reportId: report._id,
              eventType: ActivityEventTypes.SLA_DEADLINE_CHANGED,
              actorId: adminUser.id,
              actorType: ActorTypes.ADMIN,
              visibility: ActivityVisibility.INTERNAL,
              previousValue: isLegacyBackfill
                ? null
                : {
                    targetHours: previousTargetHours,
                    deadlineAt: previousDeadlineAt,
                    status: previousStatus
                  },
              newValue: {
                targetHours: revisedTargetHours,
                deadlineAt: revisedDeadlineAt,
                status: newStatus
              },
              description: isLegacyBackfill
                ? `Legacy SLA backfilled: ${revisedTargetHours}h target (${newStatus})`
                : `SLA recalculated from ${previousTargetHours}h to ${revisedTargetHours}h (${newStatus})`,
              note: historyEntry.reason,
              dedupeKey: `SLA_RECALC:${report.sla.history.length}:${revisedTargetHours}:${newStatus}`
            });
          } catch (itemErr) {
            summary.failedCount += 1;
            summary.errors.push({
              reportId: report._id.toString(),
              message: itemErr.message || 'Recalculation failed for report'
            });
          }
        }
      }

      await this.logEvent({
        eventType: ActivityEventTypes.SLA_RECALCULATED,
        actorId: adminUser.id,
        actorType: ActorTypes.ADMIN,
        visibility: ActivityVisibility.INTERNAL,
        newValue: {
          updatedCount: summary.updatedCount,
          backfilledCount: summary.backfilledCount,
          skippedCount: summary.skippedCount,
          failedCount: summary.failedCount
        },
        description: `SLA recalculation finished: ${summary.updatedCount} updated, ${summary.backfilledCount} legacy backfilled, ${summary.skippedCount} skipped, ${summary.failedCount} failed`,
        note: reason || 'Bulk active SLA recalculation'
      });

      return summary;
    } finally {
      await this.releaseSchedulerLock(RECALC_LOCK_ID);
    }
  }

  /**
   * Persistent, idempotent SLA & Escalation runner.
   * Safe across restarts and concurrent server instances via DB locks + atomic per-report updates.
   */
  async runEscalationCycle(now = new Date()) {
    if (!this.isDbConnected()) {
      return { skipped: true, reason: 'Database not connected' };
    }

    const locked = await this.acquireSchedulerLock(now);
    if (!locked) {
      return { skipped: true, reason: 'Lock held by another instance' };
    }

    const summary = {
      skipped: false,
      evaluated: 0,
      markedAtRisk: 0,
      breached: 0,
      escalated: 0
    };

    try {
      const config = await this.getConfig();
      const candidates = await IssueReport.find({
        status: { $nin: [ReportStatus.RESOLVED, ReportStatus.REJECTED] },
        'sla.deadlineAt': { $ne: null }
      }).select('_id title category priority status sla');

      summary.evaluated = candidates.length;

      for (const report of candidates) {
        const liveStatus = evaluateSlaStatus(report, config, now);

        if (liveStatus === SlaStatus.AT_RISK && !report.sla?.atRiskNotifiedAt) {
          const claimedAtRisk = await IssueReport.findOneAndUpdate(
            {
              _id: report._id,
              status: { $nin: [ReportStatus.RESOLVED, ReportStatus.REJECTED] },
              'sla.atRiskNotifiedAt': null
            },
            {
              $set: {
                'sla.status': SlaStatus.AT_RISK,
                'sla.atRiskAt': report.sla?.atRiskAt || now,
                'sla.atRiskNotifiedAt': now
              }
            },
            { new: true }
          );

          if (claimedAtRisk) {
            summary.markedAtRisk += 1;
            await this.logEvent({
              reportId: report._id,
              eventType: ActivityEventTypes.SLA_MARKED_AT_RISK,
              actorType: ActorTypes.SYSTEM,
              visibility: ActivityVisibility.INTERNAL,
              previousValue: SlaStatus.ON_TRACK,
              newValue: SlaStatus.AT_RISK,
              description: `Complaint approaching SLA deadline (${report.sla.deadlineAt.toISOString()})`,
              note: `Complaint approaching SLA deadline (${report.sla.deadlineAt.toISOString()})`,
              dedupeKey: 'SLA_MARKED_AT_RISK'
            });

            await this.notifService.notifyAdmins({
              reportId: report._id,
              event: NotificationEvents.SLA_AT_RISK,
              title: 'Complaint At Risk of SLA Breach',
              message: `Report "${report.title}" (${report.priority} ${report.category}) is approaching its SLA deadline.`
            });
          }
        }

        if (liveStatus === SlaStatus.BREACHED) {
          if (!report.sla?.breachedAt) {
            const claimedBreach = await IssueReport.findOneAndUpdate(
              {
                _id: report._id,
                status: { $nin: [ReportStatus.RESOLVED, ReportStatus.REJECTED] },
                'sla.breachedAt': null
              },
              {
                $set: {
                  'sla.status': SlaStatus.BREACHED,
                  'sla.breachedAt': now
                }
              },
              { new: true }
            );

            if (claimedBreach) {
              summary.breached += 1;
              await this.logEvent({
                reportId: report._id,
                eventType: ActivityEventTypes.SLA_BREACHED,
                actorType: ActorTypes.SYSTEM,
                visibility: ActivityVisibility.INTERNAL,
                previousValue: report.sla?.status || SlaStatus.ON_TRACK,
                newValue: SlaStatus.BREACHED,
                description: `SLA deadline exceeded (${report.sla.deadlineAt.toISOString()})`,
                note: `SLA deadline exceeded (${report.sla.deadlineAt.toISOString()})`,
                dedupeKey: 'SLA_BREACHED'
              });
            }
          }

          const targetRule = computeTargetEscalationLevel(
            report.sla.deadlineAt,
            config.escalationPolicy,
            now
          );

          const currentLevel = report.sla?.escalationLevel || 0;
          if (targetRule && targetRule.level > currentLevel) {
            const escalatedDoc = await IssueReport.findOneAndUpdate(
              {
                _id: report._id,
                status: { $nin: [ReportStatus.RESOLVED, ReportStatus.REJECTED] },
                'sla.escalationLevel': { $lt: targetRule.level }
              },
              {
                $set: {
                  'sla.status': SlaStatus.BREACHED,
                  'sla.breachedAt': report.sla?.breachedAt || now,
                  'sla.escalationLevel': targetRule.level,
                  'sla.lastEscalatedAt': now
                }
              },
              { new: true }
            );

            if (escalatedDoc) {
              summary.escalated += 1;
              await this.logEvent({
                reportId: report._id,
                eventType: ActivityEventTypes.SLA_ESCALATED,
                actorType: ActorTypes.SYSTEM,
                visibility: ActivityVisibility.INTERNAL,
                previousValue: currentLevel,
                newValue: targetRule.level,
                escalationLevel: targetRule.level,
                description: targetRule.label,
                note: targetRule.label,
                dedupeKey: `SLA_ESCALATED:L${targetRule.level}`
              });

              await this.notifService.notifyAdmins({
                reportId: report._id,
                event: NotificationEvents.SLA_ESCALATED,
                title: `SLA Escalation Level ${targetRule.level}`,
                message: `Overdue report "${report.title}" escalated to ${targetRule.label}.`
              });
            }
          }
        }
      }

      return summary;
    } finally {
      await this.releaseSchedulerLock();
    }
  }
}

module.exports = new SlaService();
module.exports.SlaService = SlaService;
