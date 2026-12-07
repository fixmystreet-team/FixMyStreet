const mongoose = require('mongoose');

const NotificationEvents = {
  REPORT_SUBMITTED: 'REPORT_SUBMITTED',
  REPORT_VERIFIED: 'REPORT_VERIFIED',
  REPORT_REJECTED: 'REPORT_REJECTED',
  REPORT_ASSIGNED: 'REPORT_ASSIGNED',
  WORK_STARTED: 'WORK_STARTED',
  REPORT_RESOLVED: 'REPORT_RESOLVED',
  SLA_AT_RISK: 'SLA_AT_RISK',
  SLA_ESCALATED: 'SLA_ESCALATED',
  COMMENT_ADDED: 'COMMENT_ADDED',
  ADMIN_REPLY_ADDED: 'ADMIN_REPLY_ADDED',
  EVIDENCE_UPLOADED: 'EVIDENCE_UPLOADED',
  EMPLOYEE_APPLICATION_SUBMITTED: 'EMPLOYEE_APPLICATION_SUBMITTED',
  EMPLOYEE_APPLICATION_RESUBMITTED: 'EMPLOYEE_APPLICATION_RESUBMITTED',
  EMPLOYEE_APPLICATION_APPROVED: 'EMPLOYEE_APPLICATION_APPROVED',
  EMPLOYEE_APPLICATION_REJECTED: 'EMPLOYEE_APPLICATION_REJECTED'
};

const notificationSchema = new mongoose.Schema(
  {
    recipient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Notification recipient is required'],
      index: true
    },
    report: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'IssueReport',
      default: null
    },
    application: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DepartmentEmployeeApplication',
      default: null
    },
    event: {
      type: String,
      enum: Object.values(NotificationEvents),
      required: [true, 'Notification event type is required']
    },
    title: {
      type: String,
      required: [true, 'Notification title is required'],
      trim: true
    },
    message: {
      type: String,
      required: [true, 'Notification message is required'],
      trim: true
    },
    isRead: {
      type: Boolean,
      default: false
    }
  },
  {
    timestamps: true
  }
);

const Notification = mongoose.model('Notification', notificationSchema);

module.exports = {
  Notification,
  NotificationEvents
};
