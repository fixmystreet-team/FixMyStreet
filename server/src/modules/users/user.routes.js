const express = require('express');
const userController = require('./user.controller');
const validate = require('../../shared/middleware/validate.middleware');
const { authenticate } = require('../../shared/middleware/auth.middleware');
const { handleAvatarUpload } = require('../../shared/middleware/upload.middleware');
const {
  passwordChangeLimiter,
  avatarUploadLimiter
} = require('../../shared/middleware/rate-limit.middleware');
const {
  updateProfileSchema,
  changePasswordSchema
} = require('./user.validation');

const router = express.Router();

// All user profile management routes require authenticated identity from server-side JWT context
router.use(authenticate);

router.get('/me', userController.getMe);
router.patch('/me', validate(updateProfileSchema), userController.updateMe);
router.post('/me/avatar', avatarUploadLimiter, handleAvatarUpload, userController.uploadAvatar);
router.delete('/me/avatar', userController.removeAvatar);
router.patch('/me/password', passwordChangeLimiter, validate(changePasswordSchema), userController.changePassword);

module.exports = router;
