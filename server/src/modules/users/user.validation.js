const { z } = require('zod');

const updateProfileSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Name must be at least 2 characters')
      .max(100, 'Name cannot exceed 100 characters')
      .optional(),
    phone: z
      .string()
      .trim()
      .max(20, 'Phone number cannot exceed 20 characters')
      .refine(
        (val) => val === '' || /^\+?[0-9\s\-()]{7,20}$/.test(val),
        'Please enter a valid phone number (7–20 digits)'
      )
      .optional(),
    preferences: z
      .object({
        inAppNotifications: z.boolean()
      })
      .strict()
      .optional()
  })
  .strict();

const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required'),
    newPassword: z
      .string()
      .min(8, 'New password must be at least 8 characters')
      .max(128, 'Password cannot exceed 128 characters'),
    confirmNewPassword: z.string().min(1, 'Please confirm your new password')
  })
  .strict()
  .refine((data) => data.newPassword === data.confirmNewPassword, {
    message: 'New password and confirmation do not match',
    path: ['confirmNewPassword']
  });

module.exports = {
  updateProfileSchema,
  changePasswordSchema
};
