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
    const user = await User.findById(decoded.id).select(
      '_id email role department employeeStatus isActive tokenVersion'
    );
    if (!user) {
      return next(new UnauthorizedError('User account not found'));
    }

    if (user.isActive === false) {
      return next(
        new UnauthorizedError('Account deactivated. Please contact municipal administration.')
      );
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
      role: user.role,
      department: user.department ? user.department.toString() : null,
      employeeStatus: user.employeeStatus || 'NONE',
      isActive: user.isActive !== false
    };
    next();
  } catch (dbError) {
    next(dbError);
  }
}

function isApprovedEmployee(user) {
  return Boolean(
    user &&
      user.role === 'DEPARTMENT_EMPLOYEE' &&
      user.employeeStatus === 'APPROVED' &&
      user.department &&
      user.isActive !== false
  );
}

function isPendingOrRejectedApplicant(user) {
  return Boolean(
    user &&
      user.role !== 'ADMIN' &&
      (user.employeeStatus === 'PENDING' ||
        user.employeeStatus === 'REJECTED' ||
        user.employeeStatus === 'SUSPENDED')
  );
}

/**
 * Middleware factory to enforce specific roles (e.g. 'ADMIN', 'CITIZEN', 'DEPARTMENT_EMPLOYEE')
 * Also ensures pending/rejected/suspended employee applicants never gain operational access.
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

    if (req.user.role === 'DEPARTMENT_EMPLOYEE' && !isApprovedEmployee(req.user)) {
      return next(
        new ForbiddenError('Access forbidden: department employee account is not approved or active')
      );
    }

    if (req.user.role === 'CITIZEN' && isPendingOrRejectedApplicant(req.user)) {
      return next(
        new ForbiddenError(
          'Access forbidden: pending or rejected department employee applications do not grant operational access'
        )
      );
    }

    next();
  };
}

const requireAdmin = requireRole('ADMIN');
const requireCitizen = requireRole('CITIZEN');
const requireEmployee = requireRole('DEPARTMENT_EMPLOYEE');
const requireStaff = requireRole('ADMIN', 'DEPARTMENT_EMPLOYEE');
const requireOperationalUser = requireRole('CITIZEN', 'ADMIN', 'DEPARTMENT_EMPLOYEE');

module.exports = {
  authenticate,
  requireRole,
  requireAdmin,
  requireCitizen,
  requireEmployee,
  requireStaff,
  requireOperationalUser,
  isApprovedEmployee,
  isPendingOrRejectedApplicant
};
