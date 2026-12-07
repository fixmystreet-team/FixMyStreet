const mongoose = require('mongoose');

const ApplicationStatus = {
  PENDING: 'PENDING',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED'
};

const DocumentTypes = {
  EMPLOYEE_ID_CARD: 'EMPLOYEE_ID_CARD',
  APPOINTMENT_LETTER: 'APPOINTMENT_LETTER',
  AUTHORIZATION_LETTER: 'AUTHORIZATION_LETTER',
  OTHER: 'OTHER'
};

const applicationDocumentSchema = new mongoose.Schema(
  {
    documentType: {
      type: String,
      enum: Object.values(DocumentTypes),
      default: DocumentTypes.OTHER
    },
    originalFilename: {
      type: String,
      required: true,
      trim: true
    },
    mimeType: {
      type: String,
      required: true,
      trim: true
    },
    fileSizeBytes: {
      type: Number,
      required: true
    },
    storageKey: {
      type: String,
      required: true
    },
    uploadedAt: {
      type: Date,
      default: Date.now
    }
  },
  { _id: true }
);

const historyDocumentSnapshotSchema = new mongoose.Schema(
  {
    documentType: { type: String, required: true },
    originalFilename: { type: String, required: true },
    mimeType: { type: String, required: true },
    fileSizeBytes: { type: Number, required: true },
    uploadedAt: { type: Date, default: Date.now }
  },
  { _id: false }
);

const applicationHistoryEntrySchema = new mongoose.Schema(
  {
    revisionNumber: {
      type: Number,
      required: true
    },
    action: {
      type: String,
      enum: ['SUBMITTED', 'UPDATED', 'RESUBMITTED', 'APPROVED', 'REJECTED'],
      required: true
    },
    status: {
      type: String,
      enum: Object.values(ApplicationStatus),
      required: true
    },
    fullName: { type: String, trim: true },
    phone: { type: String, trim: true },
    employeeId: { type: String, trim: true },
    designation: { type: String, trim: true },
    requestedDepartment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Department',
      default: null
    },
    documents: {
      type: [historyDocumentSnapshotSchema],
      default: []
    },
    rejectionReason: {
      type: String,
      trim: true,
      default: null
    },
    adminRemarks: {
      type: String,
      trim: true,
      default: null
    },
    actedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    actedAt: {
      type: Date,
      required: true
    }
  },
  { _id: false }
);

const departmentEmployeeApplicationSchema = new mongoose.Schema(
  {
    applicant: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true
    },
    fullName: {
      type: String,
      required: [true, 'Full name is required'],
      trim: true,
      minlength: [2, 'Full name must be at least 2 characters'],
      maxlength: [100, 'Full name cannot exceed 100 characters']
    },
    email: {
      type: String,
      required: [true, 'Email address is required'],
      lowercase: true,
      trim: true,
      index: true
    },
    phone: {
      type: String,
      required: [true, 'Phone number is required'],
      trim: true,
      maxlength: [20, 'Phone number cannot exceed 20 characters']
    },
    employeeId: {
      type: String,
      required: [true, 'Employee / Staff ID is required'],
      trim: true,
      maxlength: [50, 'Employee ID cannot exceed 50 characters'],
      index: true
    },
    designation: {
      type: String,
      required: [true, 'Designation is required'],
      trim: true,
      maxlength: [100, 'Designation cannot exceed 100 characters']
    },
    requestedDepartment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Department',
      required: [true, 'Requested department is required'],
      index: true
    },
    documents: {
      type: [applicationDocumentSchema],
      default: []
    },
    status: {
      type: String,
      enum: Object.values(ApplicationStatus),
      default: ApplicationStatus.PENDING,
      index: true
    },
    adminRemarks: {
      type: String,
      trim: true,
      default: null
    },
    rejectionReason: {
      type: String,
      trim: true,
      default: null
    },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    reviewedAt: {
      type: Date,
      default: null
    },
    submittedAt: {
      type: Date,
      default: Date.now
    },
    resubmittedAt: {
      type: Date,
      default: null
    },
    revisionNumber: {
      type: Number,
      default: 1,
      min: 1
    },
    history: {
      type: [applicationHistoryEntrySchema],
      default: []
    }
  },
  {
    timestamps: true
  }
);

departmentEmployeeApplicationSchema.index({ status: 1, submittedAt: -1 });

departmentEmployeeApplicationSchema.methods.toJSON = function () {
  const obj = this.toObject();
  delete obj.__v;
  if (Array.isArray(obj.documents)) {
    obj.documents = obj.documents.map((doc) => {
      const sanitized = { ...doc };
      delete sanitized.storageKey;
      return sanitized;
    });
  }
  return obj;
};

const DepartmentEmployeeApplication = mongoose.model(
  'DepartmentEmployeeApplication',
  departmentEmployeeApplicationSchema
);

module.exports = {
  DepartmentEmployeeApplication,
  ApplicationStatus,
  DocumentTypes
};
