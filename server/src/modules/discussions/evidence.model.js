const mongoose = require('mongoose');

const EvidenceTypes = {
  BEFORE: 'BEFORE',
  AFTER: 'AFTER',
  COMPLETION: 'COMPLETION',
  OTHER: 'OTHER'
};

const EvidenceVisibility = {
  PUBLIC: 'PUBLIC',
  INTERNAL: 'INTERNAL'
};

const resolutionEvidenceSchema = new mongoose.Schema(
  {
    report: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'IssueReport',
      required: [true, 'Related report ID is required'],
      index: true
    },
    uploadedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Uploader is required']
    },
    url: {
      type: String,
      required: [true, 'Evidence image URL is required'],
      trim: true
    },
    publicId: {
      type: String,
      required: [true, 'Cloudinary public ID is required'],
      trim: true
    },
    caption: {
      type: String,
      trim: true,
      default: '',
      maxlength: [500, 'Caption cannot exceed 500 characters']
    },
    evidenceType: {
      type: String,
      enum: Object.values(EvidenceTypes),
      default: EvidenceTypes.COMPLETION
    },
    visibility: {
      type: String,
      enum: Object.values(EvidenceVisibility),
      default: EvidenceVisibility.PUBLIC,
      index: true
    },
    mimeType: {
      type: String,
      trim: true,
      default: null
    },
    fileSizeBytes: {
      type: Number,
      default: null
    },
    originalFilename: {
      type: String,
      trim: true,
      default: null
    }
  },
  {
    timestamps: true
  }
);

resolutionEvidenceSchema.index({ report: 1, visibility: 1, createdAt: 1 });

resolutionEvidenceSchema.methods.toJSON = function () {
  const obj = this.toObject();
  delete obj.publicId;
  delete obj.__v;
  return obj;
};

const ResolutionEvidence = mongoose.model('ResolutionEvidence', resolutionEvidenceSchema);

module.exports = {
  ResolutionEvidence,
  EvidenceTypes,
  EvidenceVisibility
};
