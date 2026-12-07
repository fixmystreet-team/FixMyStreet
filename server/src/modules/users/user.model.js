const mongoose = require('mongoose');

const UserRoles = {
  CITIZEN: 'CITIZEN',
  ADMIN: 'ADMIN',
  DEPARTMENT_EMPLOYEE: 'DEPARTMENT_EMPLOYEE'
};

const EmployeeAccountStatuses = {
  NONE: 'NONE',
  PENDING: 'PENDING',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  SUSPENDED: 'SUSPENDED'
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
        values: [UserRoles.CITIZEN, UserRoles.ADMIN, UserRoles.DEPARTMENT_EMPLOYEE],
        message: '{VALUE} is not a valid user role'
      },
      default: UserRoles.CITIZEN
    },
    department: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Department',
      default: null,
      index: true
    },
    employeeId: {
      type: String,
      trim: true,
      default: null
    },
    designation: {
      type: String,
      trim: true,
      default: null
    },
    employeeStatus: {
      type: String,
      enum: Object.values(EmployeeAccountStatuses),
      default: EmployeeAccountStatuses.NONE,
      index: true
    },
    isActive: {
      type: Boolean,
      default: true
    },
    phone: {
      type: String,
      trim: true,
      default: '',
      maxlength: [20, 'Phone number cannot exceed 20 characters']
    },
    avatarUrl: {
      type: String,
      default: null
    },
    avatarPublicId: {
      type: String,
      default: null
    },
    preferences: {
      inAppNotifications: {
        type: Boolean,
        default: true
      }
    },
    tokenVersion: {
      type: Number,
      default: 0
    }
  },
  {
    timestamps: true
  }
);

// Never return sensitive internal fields in toJSON transformations
userSchema.methods.toJSON = function () {
  const user = this.toObject();
  delete user.password;
  delete user.__v;
  delete user.tokenVersion;
  delete user.avatarPublicId;
  return user;
};

userSchema.pre('validate', function (next) {
  if (this.role === UserRoles.CITIZEN || this.role === UserRoles.ADMIN) {
    this.department = null;
  }
  if (
    this.role === UserRoles.DEPARTMENT_EMPLOYEE &&
    this.employeeStatus === EmployeeAccountStatuses.APPROVED &&
    !this.department
  ) {
    return next(new Error('Approved department employees must belong to a valid department'));
  }
  return next();
});

const User = mongoose.model('User', userSchema);

module.exports = {
  User,
  UserRoles,
  EmployeeAccountStatuses
};
