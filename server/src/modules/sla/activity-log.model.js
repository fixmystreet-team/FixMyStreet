const mongoose = require('mongoose');

const ActivityEventTypes = {
  REPORT_CREATED: 'REPORT_CREATED',
  REPORT_SUBMITTED: 'REPORT_SUBMITTED',
  STATUS_CHANGED: 'STATUS_CHANGED',
  REPORT_VERIFIED: 'REPORT_VERIFIED',
  REPORT_REJECTED: 'REPORT_REJECTED',
  DEPARTMENT_ASSIGNED: 'DEPARTMENT_ASSIGNED',
  STAFF_ASSIGNED: 'STAFF_ASSIGNED',
  WORK_STARTED: 'WORK_STARTED',
  EVIDENCE_UPLOADED: 'EVIDENCE_UPLOADED',
  EVIDENCE_DELETED: 'EVIDENCE_DELETED',
  REPORT_RESOLVED: 'REPORT_RESOLVED',
  PUBLIC_COMMENT_ADDED: 'PUBLIC_COMMENT_ADDED',
  INTERNAL_NOTE_ADDED: 'INTERNAL_NOTE_ADDED',
  SLA_ASSIGNED: 'SLA_ASSIGNED',
  SLA_DEADLINE_CHANGED: 'SLA_DEADLINE_CHANGED',
  SLA_MARKED_AT_RISK: 'SLA_MARKED_AT_RISK',
  SLA_BREACHED: 'SLA_BREACHED',
  SLA_ESCALATED: 'SLA_ESCALATED',
  SLA_RESOLVED: 'SLA_RESOLVED',
  ESCALATION_ACKNOWLEDGED: 'ESCALATION_ACKNOWLEDGED',
  SLA_CONFIG_UPDATED: 'SLA_CONFIG_UPDATED',
  SLA_RECALCULATED: 'SLA_RECALCULATED',
  EMPLOYEE_APPLICATION_SUBMITTED: 'EMPLOYEE_APPLICATION_SUBMITTED',
  EMPLOYEE_APPLICATION_RESUBMITTED: 'EMPLOYEE_APPLICATION_RESUBMITTED',
  EMPLOYEE_APPLICATION_APPROVED: 'EMPLOYEE_APPLICATION_APPROVED',
  EMPLOYEE_APPLICATION_REJECTED: 'EMPLOYEE_APPLICATION_REJECTED',
  EMPLOYEE_ACCESS_UPDATED: 'EMPLOYEE_ACCESS_UPDATED'
};

const ActivityVisibility = {
  PUBLIC: 'PUBLIC',
  INTERNAL: 'INTERNAL'
};

const ActorTypes = {
  SYSTEM: 'SYSTEM',
  ADMIN: 'ADMIN',
  CITIZEN: 'CITIZEN',
  DEPARTMENT_EMPLOYEE: 'DEPARTMENT_EMPLOYEE'
};

const activityLogSchema = new mongoose.Schema(
  {
    report: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'IssueReport',
      default: null,
      index: true
    },
    eventType: {
      type: String,
      enum: Object.values(ActivityEventTypes),
      required: true,
      index: true
    },
    actor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    actorType: {
      type: String,
      enum: Object.values(ActorTypes),
      default: ActorTypes.SYSTEM
    },
    previousValue: {
      type: mongoose.Schema.Types.Mixed,
      default: null
    },
    newValue: {
      type: mongoose.Schema.Types.Mixed,
      default: null
    },
    escalationLevel: {
      type: Number,
      default: null
    },
    note: {
      type: String,
      trim: true,
      default: null
    },
    description: {
      type: String,
      trim: true,
      default: null
    },
    visibility: {
      type: String,
      enum: Object.values(ActivityVisibility),
      default: ActivityVisibility.PUBLIC,
      index: true
    },
    dedupeKey: {
      type: String,
      default: null
    }
  },
  {
    timestamps: true
  }
);

activityLogSchema.index({ createdAt: -1 });
activityLogSchema.index({ report: 1, createdAt: 1, visibility: 1 });
activityLogSchema.index(
  { report: 1, dedupeKey: 1 },
  {
    unique: true,
    partialFilterExpression: { dedupeKey: { $type: 'string' } }
  }
);

const ActivityLog = mongoose.model('ActivityLog', activityLogSchema);

module.exports = {
  ActivityLog,
  ActivityEventTypes,
  ActivityVisibility,
  ActorTypes
};
