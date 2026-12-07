export const SLA_STATUS_META = {
  ON_TRACK: {
    label: 'On Track',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200'
  },
  AT_RISK: {
    label: 'At Risk',
    badgeClass: 'bg-amber-50 text-amber-700 border-amber-200'
  },
  BREACHED: {
    label: 'Breached',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200'
  },
  RESOLVED: {
    label: 'SLA Resolved',
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200'
  },
  UNASSIGNED: {
    label: 'SLA Not Assigned',
    badgeClass: 'bg-slate-100 text-slate-600 border-slate-200'
  }
};

export const PRIORITY_META = {
  LOW: {
    label: 'Low',
    badgeClass: 'bg-slate-100 text-slate-600 border-slate-200'
  },
  MEDIUM: {
    label: 'Medium',
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200'
  },
  HIGH: {
    label: 'High',
    badgeClass: 'bg-orange-50 text-orange-700 border-orange-200'
  },
  CRITICAL: {
    label: 'Critical',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-300'
  }
};

export function getSlaStatusMeta(status, deadlineAt) {
  if (status === 'RESOLVED') {
    return SLA_STATUS_META.RESOLVED;
  }
  if (arguments.length >= 2 && !deadlineAt) {
    return SLA_STATUS_META.UNASSIGNED;
  }
  return SLA_STATUS_META[status] || SLA_STATUS_META.UNASSIGNED;
}

export function getPriorityMeta(priority) {
  return PRIORITY_META[priority] || PRIORITY_META.MEDIUM;
}

export function formatDeadlineRemaining(deadlineAt, slaStatus) {
  if (!deadlineAt) return 'Not assigned';
  const deadline = new Date(deadlineAt);
  if (isNaN(deadline.getTime())) return 'Not assigned';

  if (slaStatus === 'RESOLVED') {
    return `Target ${deadline.toLocaleDateString()}`;
  }

  const diffMs = deadline.getTime() - Date.now();
  const absHours = Math.round(Math.abs(diffMs) / (60 * 60 * 1000));
  if (diffMs < 0) {
    return absHours < 1 ? 'Overdue (<1h)' : `Overdue by ${absHours}h`;
  }
  return absHours < 1 ? 'Due <1h' : `${absHours}h remaining`;
}
