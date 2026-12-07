const { User } = require('./user.model');

class UserRepository {
  async findById(id) {
    return User.findById(id).populate('department', 'name code');
  }

  async save(user) {
    return user.save();
  }
}

module.exports = new UserRepository();
module.exports.UserRepository = UserRepository;
