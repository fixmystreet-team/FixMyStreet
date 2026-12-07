const rateLimit = require('express-rate-limit');

/**
 * Factory helper for standard JSON rate-limiting responses
 */
const createLimiter = (options) => {
  return rateLimit({
    standardHeaders: true, // Draft-6/7 combined `RateLimit` header
    legacyHeaders: false, // Disable X-RateLimit-* headers
    handler: (req, res) => {
      res.status(429).json({
        success: false,
        message: options.message || 'Too many requests. Please try again later.'
      });
    },
    ...options
  });
};

// Global API rate limiter: protects entire API from automated floods
const globalLimiter = createLimiter({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: process.env.NODE_ENV === 'test' ? 10000 : 300,
  message: 'Too many requests from this IP address. Please try again after 15 minutes.'
});

// Brute-force protection for login endpoint: 5 failed attempts per 15-minute window per IP
// Successful logins do not count against the failure quota (skipSuccessfulRequests: true)
const loginLimiter = createLimiter({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: process.env.NODE_ENV === 'test' ? 1000 : 5,
  skipSuccessfulRequests: true,
  message: 'Too many failed login attempts. Please wait 15 minutes before trying again.'
});

// Account creation flood protection
const registerLimiter = createLimiter({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: process.env.NODE_ENV === 'test' ? 1000 : 10,
  message: 'Too many account registrations from this IP. Please try again later.'
});

// Report submission & upload abuse protection
const reportLimiter = createLimiter({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: process.env.NODE_ENV === 'test' ? 1000 : 25,
  message: 'Report submission rate limit reached. Please wait before submitting more reports.'
});

// Password change brute-force protection
const passwordChangeLimiter = createLimiter({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: process.env.NODE_ENV === 'test' ? 1000 : 10,
  message: 'Too many password change attempts. Please wait 15 minutes before trying again.'
});

// Avatar upload abuse protection
const avatarUploadLimiter = createLimiter({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: process.env.NODE_ENV === 'test' ? 1000 : 15,
  message: 'Too many profile picture uploads. Please wait before trying again.'
});

module.exports = {
  createLimiter,
  globalLimiter,
  loginLimiter,
  registerLimiter,
  reportLimiter,
  passwordChangeLimiter,
  avatarUploadLimiter
};
