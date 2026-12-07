const mongoose = require('mongoose');

const schedulerLockSchema = new mongoose.Schema(
  {
    _id: {
      type: String,
      required: true
    },
    lockedBy: {
      type: String,
      required: true
    },
    lockedUntil: {
      type: Date,
      required: true
    }
  },
  {
    timestamps: true
  }
);

const SchedulerLock = mongoose.model('SchedulerLock', schedulerLockSchema);

module.exports = {
  SchedulerLock
};
