const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const authRepository = require('./auth.repository');
const {
  ConflictError,
  UnauthorizedError,
  NotFoundError,
  ForbiddenError
} = require('../../shared/errors/app-error');
const env = require('../../config/env');

class AuthService {
  constructor(repository = authRepository) {
    this.repository = repository;
  }

  generateToken(user) {
    const deptId = user.department?._id ? user.department._id.toString() : user.department?.toString() || null;
    return jwt.sign(
      {
        id: user._id.toString(),
        email: user.email,
        role: user.role,
        department: deptId,
        employeeStatus: user.employeeStatus || 'NONE',
        tokenVersion: user.tokenVersion || 0
      },
      env.jwtSecret,
      { algorithm: 'HS256', expiresIn: env.jwtExpiresIn }
    );
  }

  async registerUser({ name, email, password }) {
    const normalizedEmail = email.toLowerCase().trim();
    const existingUser = await this.repository.findByEmail(normalizedEmail);
    if (existingUser) {
      throw new ConflictError('A user with this email address already exists');
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    // Defense-in-depth: Force CITIZEN role regardless of input to eliminate privilege escalation
    const newUser = await this.repository.createUser({
      name: name.trim(),
      email: normalizedEmail,
      password: hashedPassword,
      role: 'CITIZEN'
    });

    const token = this.generateToken(newUser);
    return {
      user: newUser.toJSON(),
      token
    };
  }

  async loginUser({ email, password }) {
    const normalizedEmail = email.toLowerCase().trim();
    const user = await this.repository.findByEmail(normalizedEmail);
    if (!user) {
      throw new UnauthorizedError('Invalid email or password');
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      throw new UnauthorizedError('Invalid email or password');
    }

    if (user.isActive === false) {
      throw new ForbiddenError('Account deactivated. Please contact municipal administration.');
    }

    const token = this.generateToken(user);
    return {
      user: user.toJSON(),
      token
    };
  }

  async getCurrentUser(userId) {
    const user = await this.repository.findById(userId);
    if (!user) {
      throw new NotFoundError('User not found');
    }
    return user.toJSON();
  }
}

module.exports = new AuthService();
module.exports.AuthService = AuthService;
