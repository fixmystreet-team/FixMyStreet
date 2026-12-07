const jwt = require('jsonwebtoken');
const env = require('../../config/env');
const { User } = require('../../modules/users/user.model');
const { UnauthorizedError, ForbiddenError } = require('../errors/app-error');

/**
 * Authentication middleware.
 * Verifies JWT signature and explicitly checks database account state
 * so deleted or demoted users cannot access resources.
 */
async function authenticate(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return next(new UnauthorizedError('Authentication token missing or invalid format'));
  }

  const token = authHeader.split(' ')[1];
  let decoded;
  try {
    // Explicitly restrict algorithm to HS256 to prevent algorithm confusion attacks
    decoded = jwt.verify(token, env.jwtSecret, { algorithms: ['HS256'] });
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      return next(new UnauthorizedError('Authentication token has expired'));
    }
    return next(new UnauthorizedError('Invalid authentication token'));
  }

  // Account validity check against database
  try {
    const user = await User.findById(decoded.id).select('_id email role tokenVersion');
    if (!user) {
      return next(new UnauthorizedError('User account not found'));
    }

    if (
      typeof user.tokenVersion === 'number' &&
      user.tokenVersion > 0 &&
      decoded.tokenVersion !== user.tokenVersion
    ) {
      return next(new UnauthorizedError('Session invalidated due to password change. Please sign in again.'));
    }

    req.user = {
      id: user._id.toString(),
      email: user.email,
      role: user.role
    };
    next();
  } catch (dbError) {
    next(dbError);
  }
}

/**
 * Middleware factory to enforce specific roles (e.g. 'ADMIN' or 'CITIZEN')
 * @param {...string} allowedRoles 
 */
function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return next(new UnauthorizedError('Authentication required'));
    }

    if (!allowedRoles.includes(req.user.role)) {
      return next(
        new ForbiddenError(
          `Access forbidden: required role ${allowedRoles.join(' or ')}, but current role is ${req.user.role}`
        )
      );
    }

    next();
  };
}

const requireAdmin = requireRole('ADMIN');
const requireCitizen = requireRole('CITIZEN');

module.exports = {
  authenticate,
  requireRole,
  requireAdmin,
  requireCitizen
};
