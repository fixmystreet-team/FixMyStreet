const bcrypt = require('bcryptjs');
const userRepository = require('./user.repository');
const authService = require('../auth/auth.service');
const cloudinaryService = require('../../config/cloudinary');
const {
  AppError,
  NotFoundError,
  ValidationError
} = require('../../shared/errors/app-error');

class UserService {
  constructor(repository = userRepository, cloudService = cloudinaryService) {
    this.repository = repository;
    this.cloudService = cloudService;
  }

  /**
   * Retrieve sanitized profile for the authenticated user.
   * @param {string} userId
   */
  async getProfile(userId) {
    const user = await this.repository.findById(userId);
    if (!user) {
      throw new NotFoundError('User not found');
    }
    return user.toJSON();
  }

  /**
   * Update permitted profile attributes (name, phone, notification preferences).
   * Email and role cannot be modified through profile updates.
   * @param {string} userId
   * @param {Object} input
   */
  async updateProfile(userId, input) {
    const user = await this.repository.findById(userId);
    if (!user) {
      throw new NotFoundError('User not found');
    }

    if (input.name !== undefined) {
      user.name = input.name.trim();
    }
    if (input.phone !== undefined) {
      user.phone = input.phone.trim();
    }
    if (input.preferences && typeof input.preferences.inAppNotifications === 'boolean') {
      user.preferences = {
        ...(user.preferences ? user.preferences.toObject?.() || user.preferences : {}),
        inAppNotifications: input.preferences.inAppNotifications
      };
    }

    const updatedUser = await this.repository.save(user);
    return updatedUser.toJSON();
  }

  /**
   * Upload or replace the authenticated user's avatar in Cloudinary.
   * Cleans up newly uploaded asset if DB save fails, and deletes previous asset after replacement.
   * @param {string} userId
   * @param {Object} file
   */
  async uploadAvatar(userId, file) {
    if (!file || !file.buffer) {
      throw new ValidationError('Please select an image file to upload');
    }

    const user = await this.repository.findById(userId);
    if (!user) {
      throw new NotFoundError('User not found');
    }

    let uploadedAsset;
    try {
      uploadedAsset = await this.cloudService.uploadImageStream(file.buffer, {
        folder: 'fixmystreet/avatars'
      });
    } catch (err) {
      if (err instanceof AppError) {
        throw err;
      }
      throw new AppError(
        `Cloudinary upload failed: ${err.message || 'Service unavailable'}`,
        502
      );
    }

    const previousPublicId = user.avatarPublicId;
    user.avatarUrl = uploadedAsset.secure_url;
    user.avatarPublicId = uploadedAsset.public_id;

    let savedUser;
    try {
      savedUser = await this.repository.save(user);
    } catch (dbError) {
      if (uploadedAsset && uploadedAsset.public_id) {
        try {
          await this.cloudService.deleteImage(uploadedAsset.public_id);
        } catch (cleanupError) {
          console.error('[Cloudinary] Avatar cleanup failed after DB error:', cleanupError.message);
        }
      }
      throw dbError;
    }

    // Best-effort cleanup of old avatar after successful replacement
    if (previousPublicId && previousPublicId !== uploadedAsset.public_id) {
      try {
        await this.cloudService.deleteImage(previousPublicId);
      } catch (cleanupError) {
        console.error('[Cloudinary] Old avatar cleanup failed:', cleanupError.message);
      }
    }

    return savedUser.toJSON();
  }

  /**
   * Remove the authenticated user's avatar and restore default avatar state.
   * @param {string} userId
   */
  async removeAvatar(userId) {
    const user = await this.repository.findById(userId);
    if (!user) {
      throw new NotFoundError('User not found');
    }

    const previousPublicId = user.avatarPublicId;
    user.avatarUrl = null;
    user.avatarPublicId = null;

    const savedUser = await this.repository.save(user);

    if (previousPublicId) {
      try {
        await this.cloudService.deleteImage(previousPublicId);
      } catch (cleanupError) {
        console.error('[Cloudinary] Avatar deletion cleanup failed:', cleanupError.message);
      }
    }

    return savedUser.toJSON();
  }

  /**
   * Change password after verifying current password.
   * Increments tokenVersion to invalidate older sessions and issues a fresh JWT.
   * @param {string} userId
   * @param {{ currentPassword: string, newPassword: string }} input
   */
  async changePassword(userId, { currentPassword, newPassword }) {
    const user = await this.repository.findById(userId);
    if (!user) {
      throw new NotFoundError('User not found');
    }

    const isMatch = await bcrypt.compare(currentPassword, user.password);
    if (!isMatch) {
      throw new ValidationError('Current password is incorrect');
    }

    if (newPassword === currentPassword) {
      throw new ValidationError('New password must be different from your current password');
    }

    const salt = await bcrypt.genSalt(10);
    user.password = await bcrypt.hash(newPassword, salt);
    user.tokenVersion = (user.tokenVersion || 0) + 1;

    const updatedUser = await this.repository.save(user);
    const token = authService.generateToken(updatedUser);

    return {
      user: updatedUser.toJSON(),
      token
    };
  }
}

module.exports = new UserService();
module.exports.UserService = UserService;
