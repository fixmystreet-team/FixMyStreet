const { SlaStatus, ReportPriority } = require('../reports/report.model');
const { ReportStatus } = require('../reports/report.workflow');
const { DEFAULT_SLA_POLICY } = require('./sla-config.model');

const MS_PER_HOUR = 60 * 60 * 1000;

/**
 * Pure domain calculation of SLA target hours from category base hours and priority multiplier.
 */
function calculateTargetHours(config, category, priority = ReportPriority.MEDIUM) {
  const categoryTargets = config?.categoryTargets || DEFAULT_SLA_POLICY.categoryTargets;
  const priorityMultipliers = config?.priorityMultipliers || DEFAULT_SLA_POLICY.priorityMultipliers;

  const baseHours = Number(categoryTargets[category]) || DEFAULT_SLA_POLICY.categoryTargets.INFRASTRUCTURE_OTHER;
  const multiplier = Number(priorityMultipliers[priority]) || 1.0;

  return Math.max(1, Math.round(baseHours * multiplier));
}

/**
 * Pure calculation of SLA deadline timestamp.
 */
function calculateDeadline(startDate, targetHours) {
  const start = startDate instanceof Date ? startDate : new Date(startDate || Date.now());
  return new Date(start.getTime() + targetHours * MS_PER_HOUR);
}

/**
 * Pure evaluation of current SLA status based on report lifecycle, deadline, and at-risk threshold.
 */
function evaluateSlaStatus(report, config, now = new Date()) {
  if (!report) return SlaStatus.ON_TRACK;

  if (report.status === ReportStatus.RESOLVED) {
    return SlaStatus.RESOLVED;
  }

  if (report.status === ReportStatus.REJECTED) {
    return report.sla?.status || SlaStatus.ON_TRACK;
  }

  const deadlineAt = report.sla?.deadlineAt ? new Date(report.sla.deadlineAt) : null;
  if (!deadlineAt || isNaN(deadlineAt.getTime())) {
    return SlaStatus.ON_TRACK;
  }

  const nowMs = (now instanceof Date ? now : new Date(now)).getTime();
  const deadlineMs = deadlineAt.getTime();

  if (nowMs >= deadlineMs) {
    return SlaStatus.BREACHED;
  }

  const targetHours = Number(report.sla?.targetHours) || 48;
  const totalWindowMs = targetHours * MS_PER_HOUR;
  const remainingMs = deadlineMs - nowMs;
  const thresholdPercent =
    Number(config?.atRiskThresholdPercent) || DEFAULT_SLA_POLICY.atRiskThresholdPercent;

  if (remainingMs / totalWindowMs <= thresholdPercent / 100) {
    return SlaStatus.AT_RISK;
  }

  return SlaStatus.ON_TRACK;
}

/**
 * Determine highest applicable escalation level for an unresolved, non-rejected report past deadline.
 */
function computeTargetEscalationLevel(deadlineAt, escalationPolicy, now = new Date()) {
  if (!deadlineAt) return null;

  const nowMs = (now instanceof Date ? now : new Date(now)).getTime();
  const deadlineMs = new Date(deadlineAt).getTime();
  if (isNaN(deadlineMs) || nowMs < deadlineMs) {
    return null;
  }

  const overdueHours = (nowMs - deadlineMs) / MS_PER_HOUR;
  const policy = Array.isArray(escalationPolicy) && escalationPolicy.length > 0
    ? escalationPolicy
    : DEFAULT_SLA_POLICY.escalationPolicy;

  let highest = null;
  const sorted = [...policy].sort((a, b) => a.level - b.level);
  for (const rule of sorted) {
    if (overdueHours >= Number(rule.overdueHours)) {
      highest = rule;
    }
  }
  return highest;
}

module.exports = {
  calculateTargetHours,
  calculateDeadline,
  evaluateSlaStatus,
  computeTargetEscalationLevel,
  MS_PER_HOUR
};
