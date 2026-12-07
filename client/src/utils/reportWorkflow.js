// Exact mirror of server/src/modules/reports/report.workflow.js ALLOWED_TRANSITIONS
export const ALLOWED_TRANSITIONS = {
  SUBMITTED: ['UNDER_REVIEW'],
  UNDER_REVIEW: ['VERIFIED', 'REJECTED'],
  VERIFIED: ['ASSIGNED'],
  ASSIGNED: ['IN_PROGRESS'],
  IN_PROGRESS: ['RESOLVED'],
  RESOLVED: [],
  REJECTED: []
};

export const STATUS_LABELS = {
  SUBMITTED: 'Submitted',
  UNDER_REVIEW: 'Under Review (Triage)',
  VERIFIED: 'Verified (Confirmed Defect)',
  REJECTED: 'Rejected (Invalid / Out of Scope)',
  ASSIGNED: 'Assigned (Allocated to Department)',
  IN_PROGRESS: 'In Progress (Repair Underway)',
  RESOLVED: 'Resolved (Remediation Complete)'
};

export function getAllowedNextStatuses(currentStatus) {
  return ALLOWED_TRANSITIONS[currentStatus] || [];
}

export function canAssignDepartmentForStatus(status) {
  return status === 'VERIFIED' || status === 'ASSIGNED' || status === 'IN_PROGRESS';
}
