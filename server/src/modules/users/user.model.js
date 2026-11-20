const mongoose = require('mongoose');

const UserRoles = {
  CITIZEN: 'CITIZEN',
  ADMIN: 'ADMIN'
};

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Name is required'],
      trim: true,
      minlength: [2, 'Name must be at least 2 characters'],
      maxlength: [100, 'Name cannot exceed 100 characters']
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^\S+@\S+\.\S+$/, 'Please enter a valid email address']
    },
    password: {
      type: String,
      required: [true, 'Password is required'],
      minlength: [8, 'Password must be at least 8 characters']
    },
    role: {
      type: String,
      enum: {
        values: [UserRoles.CITIZEN, UserRoles.ADMIN],
        message: '{VALUE} is not a valid user role'
      },
      default: UserRoles.CITIZEN
    }
  },
  {
    timestamps: true
  }
);

// Never return the password field in toJSON transformations
userSchema.methods.toJSON = function () {
  const user = this.toObject();
  delete user.password;
  delete user.__v;
  return user;
};

const User = mongoose.model('User', userSchema);

module.exports = {
  User,
  UserRoles
};
