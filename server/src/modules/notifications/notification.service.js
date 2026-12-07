const { Notification, NotificationEvents } = require('./notification.model');
const { User, UserRoles, EmployeeAccountStatuses } = require('../users/user.model');
const { NotFoundError, ForbiddenError } = require('../../shared/errors/app-error');

class NotificationService {
  async notifyCitizen({ recipientId, reportId = null, applicationId = null, event, title, message }) {
    const recipient = await User.findById(recipientId).select('preferences');
    if (recipient?.preferences?.inAppNotifications === false) {
      return null;
    }

    const notification = new Notification({
      recipient: recipientId,
      report: reportId || null,
      application: applicationId || null,
      event,
      title,
      message
    });
    return notification.save();
  }

  async notifyUser({ recipientId, reportId = null, applicationId = null, event, title, message }) {
    return this.notifyCitizen({ recipientId, reportId, applicationId, event, title, message });
  }

  async notifyAdmins({ reportId = null, applicationId = null, event, title, message, excludeUserId = null }) {
    const admins = await User.find({ role: UserRoles.ADMIN, isActive: { $ne: false } }).select('_id preferences');
    const excluded = excludeUserId ? excludeUserId.toString() : null;
    const eligibleAdmins = admins.filter(
      (a) =>
        a.preferences?.inAppNotifications !== false &&
        (!excluded || a._id.toString() !== excluded)
    );
    if (eligibleAdmins.length === 0) {
      return [];
    }

    const docs = eligibleAdmins.map((admin) => ({
      recipient: admin._id,
      report: reportId || null,
      application: applicationId || null,
      event,
      title,
      message
    }));
    return Notification.insertMany(docs);
  }

  async notifyDepartmentEmployees({
    departmentId,
    assignedEmployeeId = null,
    reportId = null,
    event,
    title,
    message,
    excludeUserId = null
  }) {
    if (!departmentId && !assignedEmployeeId) {
      return [];
    }

    const query = {
      role: UserRoles.DEPARTMENT_EMPLOYEE,
      employeeStatus: EmployeeAccountStatuses.APPROVED,
      isActive: { $ne: false }
    };

    if (assignedEmployeeId) {
      query._id = assignedEmployeeId;
    } else {
      query.department = departmentId;
    }

    const employees = await User.find(query).select('_id preferences');
    const excluded = excludeUserId ? excludeUserId.toString() : null;
    const eligible = employees.filter(
      (emp) =>
        emp.preferences?.inAppNotifications !== false &&
        (!excluded || emp._id.toString() !== excluded)
    );

    if (eligible.length === 0) {
      return [];
    }

    const docs = eligible.map((emp) => ({
      recipient: emp._id,
      report: reportId || null,
      event,
      title,
      message
    }));
    return Notification.insertMany(docs);
  }

  async getNotificationsForUser(userId, { page = 1, limit = 10 } = {}) {
    const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 10, 1), 50);
    const safePage = Math.max(parseInt(page, 10) || 1, 1);
    const skip = (safePage - 1) * safeLimit;

    const [notifications, totalCount] = await Promise.all([
      Notification.find({ recipient: userId })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(safeLimit)
        .populate('report', 'title status category'),
      Notification.countDocuments({ recipient: userId })
    ]);

    return {
      notifications,
      pagination: {
        page: safePage,
        limit: safeLimit,
        totalCount,
        totalPages: Math.ceil(totalCount / safeLimit) || 1
      }
    };
  }

  async markAsRead(notificationId, userId) {
    const notification = await Notification.findById(notificationId);
    if (!notification) {
      throw new NotFoundError('Notification not found');
    }
    if (notification.recipient.toString() !== userId.toString()) {
      throw new ForbiddenError('Access forbidden: you cannot modify another citizen’s notifications');
    }
    notification.isRead = true;
    return notification.save();
  }
}

module.exports = new NotificationService();
module.exports.NotificationService = NotificationService;
module.exports.NotificationEvents = NotificationEvents;
