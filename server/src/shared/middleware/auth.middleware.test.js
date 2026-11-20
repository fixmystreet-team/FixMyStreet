const jwt = require('jsonwebtoken');
const env = require('../../config/env');
const { User } = require('../../modules/users/user.model');
const {
  authenticate,
  requireRole,
  requireAdmin,
  requireCitizen
} = require('./auth.middleware');
const { UnauthorizedError, ForbiddenError } = require('../errors/app-error');

describe('Auth Middleware — Unit Tests', () => {
  let mockReq;
  let mockRes;
  let nextFn;

  beforeEach(() => {
    mockReq = {
      headers: {}
    };
    mockRes = {};
    nextFn = jest.fn();
    jest.clearAllMocks();
  });

  test('authenticate_with_valid_bearer_token_attaches_user_to_request', async () => {
    // Arrange
    const payload = { id: 'user_1', email: 'citizen@example.com', role: 'CITIZEN' };
    const token = jwt.sign(payload, env.jwtSecret);
    mockReq.headers.authorization = `Bearer ${token}`;

    jest.spyOn(User, 'findById').mockReturnValue({
      select: jest.fn().mockResolvedValue({
        _id: 'user_1',
        email: 'citizen@example.com',
        role: 'CITIZEN'
      })
    });

    // Act
    await authenticate(mockReq, mockRes, nextFn);

    // Assert
    expect(nextFn).toHaveBeenCalledWith();
    expect(mockReq.user).toMatchObject({
      id: 'user_1',
      email: 'citizen@example.com',
      role: 'CITIZEN'
    });
  });

  test('authenticate_when_user_is_deleted_rejects_with_unauthorized_error', async () => {
    const payload = { id: 'deleted_user', email: 'gone@example.com', role: 'CITIZEN' };
    const token = jwt.sign(payload, env.jwtSecret);
    mockReq.headers.authorization = `Bearer ${token}`;

    jest.spyOn(User, 'findById').mockReturnValue({
      select: jest.fn().mockResolvedValue(null)
    });

    await authenticate(mockReq, mockRes, nextFn);

    expect(nextFn).toHaveBeenCalledWith(expect.any(UnauthorizedError));
  });

  test('authenticate_without_authorization_header_calls_next_with_unauthorized_error', () => {
    // Arrange
    mockReq.headers.authorization = undefined;

    // Act
    authenticate(mockReq, mockRes, nextFn);

    // Assert
    expect(nextFn).toHaveBeenCalledWith(expect.any(UnauthorizedError));
  });

  test('authenticate_with_malformed_token_calls_next_with_unauthorized_error', () => {
    // Arrange
    mockReq.headers.authorization = 'Bearer invalid.jwt.token';

    // Act
    authenticate(mockReq, mockRes, nextFn);

    // Assert
    expect(nextFn).toHaveBeenCalledWith(expect.any(UnauthorizedError));
  });

  test('require_admin_allows_admin_user', () => {
    // Arrange
    mockReq.user = { id: 'admin_1', role: 'ADMIN' };

    // Act
    requireAdmin(mockReq, mockRes, nextFn);

    // Assert
    expect(nextFn).toHaveBeenCalledWith();
  });

  test('require_admin_rejects_citizen_with_forbidden_error', () => {
    // Arrange
    mockReq.user = { id: 'citizen_1', role: 'CITIZEN' };

    // Act
    requireAdmin(mockReq, mockRes, nextFn);

    // Assert
    expect(nextFn).toHaveBeenCalledWith(expect.any(ForbiddenError));
  });

  test('require_citizen_allows_citizen_user', () => {
    // Arrange
    mockReq.user = { id: 'citizen_1', role: 'CITIZEN' };

    // Act
    requireCitizen(mockReq, mockRes, nextFn);

    // Assert
    expect(nextFn).toHaveBeenCalledWith();
  });
});
