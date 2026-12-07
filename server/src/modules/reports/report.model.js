const mongoose = require('mongoose');
const { ReportStatus } = require('./report.workflow');

const IssueCategories = {
  POTHOLE: 'POTHOLE',
  GARBAGE: 'GARBAGE',
  STREETLIGHT: 'STREETLIGHT',
  WATER_LEAKAGE: 'WATER_LEAKAGE',
  INFRASTRUCTURE_OTHER: 'INFRASTRUCTURE_OTHER'
};

const ReportPriority = {
  LOW: 'LOW',
  MEDIUM: 'MEDIUM',
  HIGH: 'HIGH',
  CRITICAL: 'CRITICAL'
};

const SlaStatus = {
  ON_TRACK: 'ON_TRACK',
  AT_RISK: 'AT_RISK',
  BREACHED: 'BREACHED',
  RESOLVED: 'RESOLVED'
};

const slaHistoryEntrySchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ['RECALCULATION', 'LEGACY_BACKFILL'],
      required: true
    },
    previousTargetHours: {
      type: Number,
      default: null
    },
    previousDeadlineAt: {
      type: Date,
      default: null
    },
    newTargetHours: {
      type: Number,
      required: true
    },
    newDeadlineAt: {
      type: Date,
      required: true
    },
    previousStatus: {
      type: String,
      default: null
    },
    newStatus: {
      type: String,
      required: true
    },
    recalculatedAt: {
      type: Date,
      required: true
    },
    initiatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    reason: {
      type: String,
      trim: true,
      default: null
    },
    policyUpdatedAt: {
      type: Date,
      default: null
    }
  },
  { _id: false }
);

const slaSubSchema = new mongoose.Schema(
  {
    targetHours: {
      type: Number,
      default: 48
    },
    deadlineAt: {
      type: Date,
      default: null,
      index: true
    },
    status: {
      type: String,
      enum: Object.values(SlaStatus),
      default: SlaStatus.ON_TRACK,
      index: true
    },
    atRiskAt: {
      type: Date,
      default: null
    },
    atRiskNotifiedAt: {
      type: Date,
      default: null
    },
    breachedAt: {
      type: Date,
      default: null
    },
    resolvedAt: {
      type: Date,
      default: null
    },
    resolvedWithinSla: {
      type: Boolean,
      default: null
    },
    escalationLevel: {
      type: Number,
      default: 0,
      min: 0,
      index: true
    },
    lastEscalatedAt: {
      type: Date,
      default: null
    },
    escalationAcknowledgedAt: {
      type: Date,
      default: null
    },
    escalationAcknowledgedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    escalationAckNote: {
      type: String,
      trim: true,
      default: null
    },
    recalculatedAt: {
      type: Date,
      default: null
    },
    history: {
      type: [slaHistoryEntrySchema],
      default: []
    }
  },
  { _id: false }
);

const locationSchema = new mongoose.Schema(
  {
    address: {
      type: String,
      required: [true, 'Location address is required'],
      trim: true
    },
    latitude: {
      type: Number,
      required: false
    },
    longitude: {
      type: Number,
      required: false
    }
  },
  { _id: false }
);

const reportSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: [true, 'Report title is required'],
      trim: true,
      minlength: [3, 'Title must be at least 3 characters'],
      maxlength: [120, 'Title cannot exceed 120 characters']
    },
    description: {
      type: String,
      required: [true, 'Report description is required'],
      trim: true,
      minlength: [10, 'Description must be at least 10 characters']
    },
    category: {
      type: String,
      enum: {
        values: Object.values(IssueCategories),
        message: '{VALUE} is not a supported issue category'
      },
      required: [true, 'Issue category is required']
    },
    priority: {
      type: String,
      enum: {
        values: Object.values(ReportPriority),
        message: '{VALUE} is not a valid report priority'
      },
      default: ReportPriority.MEDIUM,
      index: true
    },
    sla: {
      type: slaSubSchema,
      default: () => ({ status: SlaStatus.ON_TRACK, escalationLevel: 0 })
    },
    location: {
      type: locationSchema,
      required: [true, 'Report location details are required']
    },
    photoUrl: {
      type: String,
      trim: true,
      default: null
    },
    photoPublicId: {
      type: String,
      trim: true,
      default: null
    },
    status: {
      type: String,
      enum: Object.values(ReportStatus),
      default: ReportStatus.SUBMITTED,
      index: true
    },
    citizen: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Reporting citizen ID is required'],
      index: true
    },
    assignedDepartment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Department',
      default: null
    },
    assignedEmployee: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true
    },
    assignedWorker: {
      type: String,
      trim: true,
      default: null
    },
    rejectionReason: {
      type: String,
      trim: true,
      default: null
    },
    resolutionNotes: {
      type: String,
      trim: true,
      default: null
    }
  },
  {
    timestamps: true
  }
);

reportSchema.index({ createdAt: -1, status: 1 });
reportSchema.index({ assignedDepartment: 1, status: 1 });

const IssueReport = mongoose.model('IssueReport', reportSchema);

module.exports = {
  IssueReport,
  IssueCategories,
  ReportPriority,
  SlaStatus,
  ReportStatus
};
