const { Notification, NotificationEvents } = require('./notification.model');
const { User, UserRoles } = require('../users/user.model');
const { NotFoundError, ForbiddenError } = require('../../shared/errors/app-error');

class NotificationService {
  async notifyCitizen({ recipientId, reportId, event, title, message }) {
    const recipient = await User.findById(recipientId).select('preferences');
    if (recipient?.preferences?.inAppNotifications === false) {
      return null;
    }

    const notification = new Notification({
      recipient: recipientId,
      report: reportId,
      event,
      title,
      message
    });
    return notification.save();
  }

  async notifyAdmins({ reportId, event, title, message, excludeUserId = null }) {
    const admins = await User.find({ role: UserRoles.ADMIN }).select('_id preferences');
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
      report: reportId,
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
