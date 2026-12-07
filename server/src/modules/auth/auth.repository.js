const { User } = require('../users/user.model');

class AuthRepository {
  async findByEmail(email) {
    return User.findOne({ email: email.toLowerCase() }).populate('department', 'name code');
  }

  async findById(id) {
    return User.findById(id).populate('department', 'name code');
  }

  async createUser(userData) {
    const user = new User(userData);
    return user.save();
  }
}

module.exports = new AuthRepository();
