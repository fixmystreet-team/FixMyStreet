const { ValidationError, ForbiddenError } = require('../../shared/errors/app-error');

const ReportStatus = {
  SUBMITTED: 'SUBMITTED',
  UNDER_REVIEW: 'UNDER_REVIEW',
  VERIFIED: 'VERIFIED',
  ASSIGNED: 'ASSIGNED',
  IN_PROGRESS: 'IN_PROGRESS',
  RESOLVED: 'RESOLVED',
  REJECTED: 'REJECTED'
};

// Explicit allowed state transitions map
const ALLOWED_TRANSITIONS = {
  [ReportStatus.SUBMITTED]: [ReportStatus.UNDER_REVIEW],
  [ReportStatus.UNDER_REVIEW]: [ReportStatus.VERIFIED, ReportStatus.REJECTED],
  [ReportStatus.VERIFIED]: [ReportStatus.ASSIGNED],
  [ReportStatus.ASSIGNED]: [ReportStatus.IN_PROGRESS],
  [ReportStatus.IN_PROGRESS]: [ReportStatus.RESOLVED],
  [ReportStatus.RESOLVED]: [], // Terminal state
  [ReportStatus.REJECTED]: []  // Terminal state
};

/**
 * Pure domain function to evaluate if a state transition is permitted
 * @param {string} currentStatus 
 * @param {string} nextStatus 
 * @returns {boolean}
 */
function isValidTransition(currentStatus, nextStatus) {
  const allowedNext = ALLOWED_TRANSITIONS[currentStatus] || [];
  return allowedNext.includes(nextStatus);
}

/**
 * Validates transition and throws ValidationError if disallowed
 * @param {string} currentStatus 
 * @param {string} nextStatus 
 */
function validateTransition(currentStatus, nextStatus) {
  if (!isValidTransition(currentStatus, nextStatus)) {
    throw new ValidationError(
      `Invalid report status transition from '${currentStatus}' to '${nextStatus}'. ` +
      `Allowed transitions from '${currentStatus}': [${(ALLOWED_TRANSITIONS[currentStatus] || []).join(', ')}]`
    );
  }
}

const EMPLOYEE_ALLOWED_TRANSITIONS = {
  [ReportStatus.ASSIGNED]: [ReportStatus.IN_PROGRESS],
  [ReportStatus.IN_PROGRESS]: [ReportStatus.RESOLVED]
};

function validateTransitionForRole(role, currentStatus, nextStatus) {
  validateTransition(currentStatus, nextStatus);
  if (role === 'DEPARTMENT_EMPLOYEE') {
    const allowedForEmployee = EMPLOYEE_ALLOWED_TRANSITIONS[currentStatus] || [];
    if (!allowedForEmployee.includes(nextStatus)) {
      throw new ForbiddenError(
        `Department employees cannot transition reports from '${currentStatus}' to '${nextStatus}'. Permitted employee transitions: ASSIGNED -> IN_PROGRESS and IN_PROGRESS -> RESOLVED.`
      );
    }
  }
}

module.exports = {
  ReportStatus,
  ALLOWED_TRANSITIONS,
  EMPLOYEE_ALLOWED_TRANSITIONS,
  isValidTransition,
  validateTransition,
  validateTransitionForRole
};
