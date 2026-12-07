const mongoose = require('mongoose');

const CommentVisibility = {
  PUBLIC: 'PUBLIC',
  INTERNAL: 'INTERNAL'
};

const reportCommentSchema = new mongoose.Schema(
  {
    report: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'IssueReport',
      required: [true, 'Related report ID is required'],
      index: true
    },
    author: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Comment author is required']
    },
    authorRole: {
      type: String,
      enum: ['CITIZEN', 'ADMIN', 'DEPARTMENT_EMPLOYEE'],
      required: true
    },
    body: {
      type: String,
      required: [true, 'Comment text is required'],
      trim: true,
      minlength: [1, 'Comment cannot be empty'],
      maxlength: [2000, 'Comment cannot exceed 2000 characters']
    },
    visibility: {
      type: String,
      enum: Object.values(CommentVisibility),
      default: CommentVisibility.PUBLIC,
      index: true
    },
    isEdited: {
      type: Boolean,
      default: false
    },
    editedAt: {
      type: Date,
      default: null
    }
  },
  {
    timestamps: true
  }
);

reportCommentSchema.index({ report: 1, visibility: 1, createdAt: 1 });

reportCommentSchema.methods.toJSON = function () {
  const obj = this.toObject();
  delete obj.__v;
  return obj;
};

const ReportComment = mongoose.model('ReportComment', reportCommentSchema);

module.exports = {
  ReportComment,
  CommentVisibility
};
