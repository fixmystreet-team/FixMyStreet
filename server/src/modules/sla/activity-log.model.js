const mongoose = require('mongoose');

const ActivityEventTypes = {
  SLA_ASSIGNED: 'SLA_ASSIGNED',
  SLA_DEADLINE_CHANGED: 'SLA_DEADLINE_CHANGED',
  SLA_MARKED_AT_RISK: 'SLA_MARKED_AT_RISK',
  SLA_BREACHED: 'SLA_BREACHED',
  SLA_ESCALATED: 'SLA_ESCALATED',
  SLA_RESOLVED: 'SLA_RESOLVED',
  ESCALATION_ACKNOWLEDGED: 'ESCALATION_ACKNOWLEDGED',
  SLA_CONFIG_UPDATED: 'SLA_CONFIG_UPDATED'
};

const ActorTypes = {
  SYSTEM: 'SYSTEM',
  ADMIN: 'ADMIN',
  CITIZEN: 'CITIZEN'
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
    }
  },
  {
    timestamps: true
  }
);

activityLogSchema.index({ createdAt: -1 });

const ActivityLog = mongoose.model('ActivityLog', activityLogSchema);

module.exports = {
  ActivityLog,
  ActivityEventTypes,
  ActorTypes
};
