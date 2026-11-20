const express = require('express');
const { z } = require('zod');
const notificationService = require('./notification.service');
const { authenticate } = require('../../shared/middleware/auth.middleware');
const validate = require('../../shared/middleware/validate.middleware');

const listNotificationsQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(50).default(10)
});

const router = express.Router();

router.get('/', authenticate, validate(listNotificationsQuerySchema, 'query'), async (req, res, next) => {
  try {
    const result = await notificationService.getNotificationsForUser(req.user.id, req.query);
    res.status(200).json({
      success: true,
      count: result.notifications.length,
      pagination: result.pagination,
      data: {
        notifications: result.notifications,
        pagination: result.pagination
      }
    });
  } catch (error) {
    next(error);
  }
});

router.patch('/:id/read', authenticate, async (req, res, next) => {
  try {
    const notification = await notificationService.markAsRead(req.params.id, req.user.id);
    res.status(200).json({
      success: true,
      message: 'Notification marked as read',
      data: { notification }
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
