const mongoose = require('mongoose');

const DEFAULT_SLA_POLICY = {
  categoryTargets: {
    POTHOLE: 48,
    GARBAGE: 24,
    STREETLIGHT: 36,
    WATER_LEAKAGE: 12,
    INFRASTRUCTURE_OTHER: 72
  },
  priorityMultipliers: {
    LOW: 1.5,
    MEDIUM: 1.0,
    HIGH: 0.5,
    CRITICAL: 0.25
  },
  atRiskThresholdPercent: 25,
  escalationPolicy: [
    { level: 1, overdueHours: 0, label: 'Level 1 — Department Supervisor Alert' },
    { level: 2, overdueHours: 12, label: 'Level 2 — Municipal Commissioner Escalation' },
    { level: 3, overdueHours: 24, label: 'Level 3 — Executive Emergency Override' }
  ],
  schedulerIntervalMinutes: 5
};

const escalationLevelSchema = new mongoose.Schema(
  {
    level: { type: Number, required: true, min: 1 },
    overdueHours: { type: Number, required: true, min: 0 },
    label: { type: String, required: true, trim: true }
  },
  { _id: false }
);

const slaConfigSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      unique: true,
      default: 'DEFAULT'
    },
    categoryTargets: {
      POTHOLE: { type: Number, default: DEFAULT_SLA_POLICY.categoryTargets.POTHOLE, min: 1 },
      GARBAGE: { type: Number, default: DEFAULT_SLA_POLICY.categoryTargets.GARBAGE, min: 1 },
      STREETLIGHT: { type: Number, default: DEFAULT_SLA_POLICY.categoryTargets.STREETLIGHT, min: 1 },
      WATER_LEAKAGE: { type: Number, default: DEFAULT_SLA_POLICY.categoryTargets.WATER_LEAKAGE, min: 1 },
      INFRASTRUCTURE_OTHER: {
        type: Number,
        default: DEFAULT_SLA_POLICY.categoryTargets.INFRASTRUCTURE_OTHER,
        min: 1
      }
    },
    priorityMultipliers: {
      LOW: { type: Number, default: DEFAULT_SLA_POLICY.priorityMultipliers.LOW, min: 0.1 },
      MEDIUM: { type: Number, default: DEFAULT_SLA_POLICY.priorityMultipliers.MEDIUM, min: 0.1 },
      HIGH: { type: Number, default: DEFAULT_SLA_POLICY.priorityMultipliers.HIGH, min: 0.1 },
      CRITICAL: { type: Number, default: DEFAULT_SLA_POLICY.priorityMultipliers.CRITICAL, min: 0.1 }
    },
    atRiskThresholdPercent: {
      type: Number,
      default: DEFAULT_SLA_POLICY.atRiskThresholdPercent,
      min: 5,
      max: 80
    },
    escalationPolicy: {
      type: [escalationLevelSchema],
      default: () => DEFAULT_SLA_POLICY.escalationPolicy.map((item) => ({ ...item }))
    },
    schedulerIntervalMinutes: {
      type: Number,
      default: DEFAULT_SLA_POLICY.schedulerIntervalMinutes,
      min: 1,
      max: 60
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    }
  },
  {
    timestamps: true
  }
);

const SlaConfig = mongoose.model('SlaConfig', slaConfigSchema);

module.exports = {
  SlaConfig,
  DEFAULT_SLA_POLICY
};
